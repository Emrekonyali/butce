import {initializeApp,getAuth,onAuthStateChanged,signInWithEmailAndPassword,createUserWithEmailAndPassword,signOut,sendPasswordResetEmail,updateProfile,initializeFirestore,persistentLocalCache,persistentMultipleTabManager,collection,doc,setDoc,deleteDoc,onSnapshot,query,where} from './firebase.js';
import {firebaseConfig} from './config.js';

const CATS={gider:['Market','Fatura','Kira / Aidat','Kredi / Borç','Ulaşım','Yeme-içme','Sağlık','Giyim','Çocuk','Eğitim','Eğlence','Ev eşyası','Diğer'],gelir:['Maaş','Ek gelir','Kira geliri','Diğer']};
const QUICK=[['Kira','Kira / Aidat'],['Aidat','Kira / Aidat'],['Elektrik','Fatura'],['Doğalgaz','Fatura'],['Su','Fatura'],['İnternet','Fatura'],['Telefon','Fatura'],['Kredi kartı','Kredi / Borç']];
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nf0=new Intl.NumberFormat('tr-TR',{style:'currency',currency:'TRY',maximumFractionDigits:0}),nf2=new Intl.NumberFormat('tr-TR',{style:'currency',currency:'TRY',minimumFractionDigits:2,maximumFractionDigits:2});
const fmt=n=>{n=Math.round((n||0)*100)/100;return(n%1?nf2:nf0).format(n)};
const pad=n=>String(n).padStart(2,'0');
const now=new Date();
const today=`${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}`;
let ym=today.slice(0,7);
const shift=(m,d)=>{let[y,mo]=m.split('-').map(Number);mo+=d;while(mo<1){mo+=12;y--}while(mo>12){mo-=12;y++}return `${y}-${pad(mo)}`};
const mName=m=>{const[y,mo]=m.split('-').map(Number);return new Date(y,mo-1,1).toLocaleDateString('tr-TR',{month:'long',year:'numeric'})};
const parseAmt=s=>{s=String(s).trim().replace(/\s|₺|TL/gi,'');if(!s)return NaN;if(s.includes(','))s=s.replace(/\./g,'').replace(',','.');else if(/^\d{1,3}(\.\d{3})+$/.test(s))s=s.replace(/\./g,'');return Number(s)};

const S={tx:[],rec:[],paid:{},bud:{},names:{},me:null,myName:'',tab:'tx'};

// ---------- data layer (Firebase, offline-first) ----------
const configured=firebaseConfig&&firebaseConfig.apiKey&&!String(firebaseConfig.apiKey).includes('BURAYA');
let fs=null,auth=null,unsub=[],unsubStatic=[];
const pend={tx:0,paid:0,rec:0};
const SRV={tx:[],paid:[],rec:[],bud:{}};
function derive(){S.tx=SRV.tx;S.rec=SRV.rec;S.bud=SRV.bud;S.paid={};SRV.paid.forEach(p=>S.paid[p.rid]=p)}
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
function wErr(e){if(e&&e.code==='permission-denied')showBanner('Bu hesabın bütçeye yazma izni yok. E-posta adresinin Firebase kurallarında ekli olduğundan emin olun.');else showBanner('Kayıt gönderilemedi: '+(e&&e.code||'bilinmeyen hata'))}
// setDoc resolves only when the server confirms; offline it waits, the write is already in the local cache.
async function put(col,id,data){setDoc(doc(fs,col,id),{...data,byName:S.myName||''}).catch(wErr)}
async function del(col,id){deleteDoc(doc(fs,col,id)).catch(wErr)}
const rows=s=>s.docs.map(d=>({...d.data(),id:d.id}));
const pcount=s=>s.docs.filter(d=>d.metadata.hasPendingWrites).length;
function subscribe(){
  unsub.forEach(u=>u());unsub=[];
  const m=ym,o={includeMetadataChanges:true};
  const fail=e=>showBanner(e&&e.code==='permission-denied'?'Bu hesap bütçeyi görüntüleyemiyor. E-posta adresinin Firebase kurallarına eklenmesi gerekiyor.':'Veriler okunamadı: '+(e&&e.code||''));
  unsub.push(onSnapshot(query(collection(fs,'tx'),where('ym','==',m)),o,s=>{SRV.tx=rows(s);pend.tx=pcount(s);names();render()},fail));
  unsub.push(onSnapshot(query(collection(fs,'paid'),where('ym','==',m)),o,s=>{SRV.paid=rows(s);pend.paid=pcount(s);render()},fail));
}
function subscribeStatic(){
  unsubStatic.forEach(u=>u());unsubStatic=[];
  unsubStatic.push(onSnapshot(collection(fs,'rec'),{includeMetadataChanges:true},s=>{SRV.rec=rows(s);pend.rec=pcount(s);render()},()=>{}));
  unsubStatic.push(onSnapshot(doc(fs,'settings','budgets'),s=>{SRV.bud=(s.exists()&&s.data().cats)||{};render()},()=>{}));
}
function names(){[...S.tx,...Object.values(S.paid),...S.rec].forEach(x=>{if(x.by&&x.byName)S.names[x.by]=x.byName})}
const who=id=>id?(id===S.me?'Sen':(S.names[id]||'')):'';
function showBanner(t){const b=$('banner');b.textContent=t;b.style.display='block'}
function hideBanner(){$('banner').style.display='none'}
function status(){
  const el=$('sync');if(!el)return;
  const off=navigator.onLine===false,n=pend.tx+pend.paid+pend.rec;
  let t,cls='';
  if(off){t=n?`Çevrimdışı · ${n} kayıt bağlantı gelince gönderilecek`:'Çevrimdışı · telefondaki son veriler gösteriliyor';cls='off'}
  else if(n){t=`${n} kayıt gönderiliyor…`;cls='off'}
  else t='Eşitlendi';
  el.textContent=t;el.className='sync '+cls;el.hidden=false;
}
window.addEventListener('online',()=>render());
window.addEventListener('offline',()=>render());
// ---------- computing ----------
const mdiff=(a,b)=>{const[y1,m1]=a.split('-').map(Number),[y2,m2]=b.split('-').map(Number);return(y2-y1)*12+(m2-m1)};
const activeRec=()=>S.rec.filter(r=>r.from<=ym&&(!r.to||ym<=r.to)).sort((a,b)=>(a.day||0)-(b.day||0));
function totals(){
  const rec=activeRec();
  const recIn=rec.filter(r=>r.kind==='gelir').reduce((a,r)=>a+r.amount,0);
  const fix=rec.filter(r=>r.kind==='gider').reduce((a,r)=>a+r.amount,0);
  const txIn=S.tx.filter(t=>t.kind==='gelir').reduce((a,t)=>a+t.amount,0);
  const vr=S.tx.filter(t=>t.kind==='gider').reduce((a,t)=>a+t.amount,0);
  const unpaid=rec.filter(r=>r.kind==='gider'&&!S.paid[r.id]);
  return{inc:recIn+txIn,fix,vr,left:recIn+txIn-fix-vr,unpaid};
}

// ---------- render ----------
function render(){
  if(!fs)return;derive();status();
  $('mlabel').textContent=mName(ym);
  const T=totals();
  $('left').textContent=fmt(T.left);$('left').classList.toggle('neg',T.left<0);
  $('leftlbl').textContent=T.left<0?'Bu ay bütçe aşıldı':'Bu ay kalan';
  $('gIn').textContent=fmt(T.inc);$('gFix').textContent=fmt(T.fix);$('gVar').textContent=fmt(T.vr);
  const base=Math.max(T.inc,T.fix+T.vr,1);
  $('sf').style.width=(T.fix/base*100)+'%';$('sv').style.width=(T.vr/base*100)+'%';
  const spent=T.fix+T.vr,pct=T.inc?Math.round(spent/T.inc*100):0;
  $('ticks').innerHTML=`<span style="left:0">₺0</span>${T.inc?`<span style="left:100%">Gelir ${esc(fmt(T.inc))}</span>`:''}`;
  $('scale').setAttribute('aria-label',`Gelirin yüzde ${pct}'i harcandı`);
  const un=T.unpaid.reduce((a,r)=>a+r.amount,0);
  $('gNote').textContent=T.inc?`Gelirin %${pct}'i harcandı.${T.unpaid.length?` Ödenmemiş ${T.unpaid.length} sabit gider: ${fmt(un)}.`:' Tüm sabit giderler ödendi.'}`:'Başlamak için maaşınızı "Sabit, her ay tekrarlanır" seçerek gelir olarak ekleyin.';
  document.querySelectorAll('.tabs button').forEach(b=>b.setAttribute('aria-selected',b.dataset.t===S.tab));
  $('view').innerHTML=S.tab==='tx'?vTx():S.tab==='rec'?vRec():vCat();
}
function vTx(){
  if(!S.tx.length)return `<div class="empty">${esc(mName(ym))} için henüz harcama ya da ek gelir yok.<br>Aşağıdaki <b>+ Ekle</b> ile market, yakıt gibi değişken giderleri girin.</div>`;
  const list=[...S.tx].sort((a,b)=>b.date.localeCompare(a.date)||(b.at||0)-(a.at||0));
  let out='',last='';
  for(const t of list){
    if(t.date!==last){last=t.date;const[y,m,d]=t.date.split('-').map(Number);out+=`<div class="day">${esc(new Date(y,m-1,d).toLocaleDateString('tr-TR',{weekday:'long',day:'numeric',month:'long'}))}</div>`}
    const w=who(t.by);
    out+=`<button class="row" data-ed="tx:${esc(t.id)}"><div class="t"><div>${esc(t.title||t.cat)}</div><div class="s">${esc(t.cat)}${w?' · '+esc(w):''}</div></div><span class="amt ${t.kind==='gelir'?'in':''}">${t.kind==='gelir'?'+':'−'}${esc(fmt(t.amount))}</span></button>`;
  }
  return out;
}
function vRec(){
  const rec=activeRec();
  const quick=`<div class="chips">${QUICK.filter(q=>!rec.some(r=>r.title===q[0])).map(q=>`<button class="chip" data-q="${esc(q[0])}|${esc(q[1])}">+ ${esc(q[0])}</button>`).join('')}</div>`;
  if(!rec.length)return `<div class="empty">Her ay tekrarlanan gelir ve giderler burada durur: maaş, kira, faturalar, kredi taksidi.<br>Hızlı ekleyin:${quick}</div>`;
  const row=r=>{const p=S.paid[r.id];const inc=r.kind==='gelir';
    return `<div class="row">${inc?'<span style="width:26px"></span>':`<button class="chk ${p?'on':''}" data-pay="${esc(r.id)}" aria-label="${p?'Ödenmedi olarak işaretle':'Ödendi olarak işaretle'}">${p?'✓':''}</button>`}
    <button class="t" data-ed="rec:${esc(r.id)}" style="border:0;background:none;text-align:left;padding:0"><div class="${p?'paidtxt':''}">${esc(r.title)}</div><div class="s">${r.inst?`Taksit ${mdiff(r.from,ym)+1}/${esc(r.n)} · `:''}Ayın ${esc(r.day||1)}. günü · ${esc(r.cat)}${p&&who(p.by)?' · ödeyen '+esc(who(p.by)):''}</div></button>
    <span class="amt ${inc?'in':''}">${inc?'+':''}${esc(fmt(r.amount))}</span></div>`};
  const inc=rec.filter(r=>r.kind==='gelir'),exp=rec.filter(r=>r.kind==='gider'&&!r.inst),ins=rec.filter(r=>r.inst);
  const rest=ins.reduce((a,r)=>a+r.amount*Math.max(0,r.n-(mdiff(r.from,ym)+1)),0);
  return (inc.length?`<div class="day">Düzenli gelirler</div>${inc.map(row).join('')}`:'')+(exp.length?`<div class="day">Sabit giderler · kutucuğa dokunup ödendi işaretleyin</div>${exp.map(row).join('')}`:'')+(ins.length?`<div class="day">Taksitler${rest?` · bu aydan sonra kalan ${esc(fmt(rest))}`:' · bu ay hepsinin son taksiti'}</div>${ins.map(row).join('')}`:'')+`<div style="padding:4px 12px 14px">${quick}</div>`;
}
function vCat(){
  const by={};S.tx.filter(t=>t.kind==='gider').forEach(t=>by[t.cat]=(by[t.cat]||0)+t.amount);
  activeRec().filter(r=>r.kind==='gider').forEach(r=>by[r.cat]=(by[r.cat]||0)+r.amount);
  const cats=CATS.gider.filter(c=>by[c]||S.bud[c]);
  if(!cats.length)return `<div class="empty">Gider ekledikçe kategorilere göre dağılım burada görünür. Bir kategoriye aylık limit koymak için harcama ekledikten sonra satırına dokunun.</div>`;
  const max=Math.max(...cats.map(c=>Math.max(by[c]||0,S.bud[c]||0)),1);
  cats.sort((a,b)=>(by[b]||0)-(by[a]||0));
  return `<div class="day">Bu ayki giderler · limit koymak için satıra dokunun</div>`+cats.map(c=>{const v=by[c]||0,l=S.bud[c];const w=l?Math.min(v/l*100,100):v/max*100;const over=l&&v>l;
    return `<button class="row" data-bud="${esc(c)}" style="display:block"><div style="display:flex;justify-content:space-between;gap:10px"><span>${esc(c)}</span><span class="amt">${esc(fmt(v))}${l?` <span class="s" style="font-weight:400">/ ${esc(fmt(l))}</span>`:''}</span></div><div class="bar"><i class="${over?'':'ok'}" style="width:${w}%"></i></div>${over?`<div class="s" style="color:var(--acc)">Limit ${esc(fmt(v-l))} aşıldı</div>`:l?`<div class="s">${esc(fmt(l-v))} kaldı</div>`:''}</button>`}).join('');
}

// ---------- form ----------
let F={mode:'tx',id:null,kind:'gider',delArm:false};
function fillCats(sel){$('f-cat').innerHTML=CATS[F.kind].map(c=>`<option ${c===sel?'selected':''}>${esc(c)}</option>`).join('')}
function setKind(k,sel){F.kind=k;if(k==='gelir'&&$('f-inst').checked)$('f-inst').checked=false;if($('instTog'))setTimeout(layout);document.querySelectorAll('#f-kind button').forEach(b=>b.classList.toggle('on',b.dataset.k===k));fillCats(sel);$('f-title').placeholder=k==='gelir'?'Örn. Maaş, prim':'Örn. Migros alışverişi'}
function setRec(on){$('f-rec').checked=on;if(on)$('f-inst').checked=false;layout()}
function setInst(on){$('f-inst').checked=on;if(on)$('f-rec').checked=false;layout()}
function layout(){const r=$('f-rec').checked,i=$('f-inst').checked;$('dateBox').hidden=r||i;$('dayBox').hidden=!(r||i);$('instBox').hidden=!i;$('instHint').hidden=!i;$('instTog').hidden=F.kind==='gelir';$('amtLbl').textContent=i?'Toplam tutar (₺)':'Tutar (₺)';hint()}
function hint(){if(!$('f-inst').checked)return;const t=parseAmt($('f-amt').value),n=parseInt($('f-n').value)||0,f=$('f-from').value||ym;$('instHint').textContent=t>0&&n>=2?`${n} taksit × ${fmt(Math.round(t/n*100)/100)} / ay · son taksit ${mName(shift(f,n-1))}`:'Toplam tutarı ve taksit sayısını girin.'}
function openForm(o={}){
  F={mode:o.mode||'tx',id:o.id||null,kind:o.kind||'gider',delArm:false};
  $('f-h').textContent=o.id?'Kaydı düzenle':'Yeni kayıt';
  setKind(F.kind,o.cat);
  const amt0=o.inst?o.total:o.amount;$('f-amt').value=amt0?String(amt0).replace('.',','):'';
  $('f-n').value=o.n||3;$('f-from').value=o.from||ym;
  $('f-title').value=o.title||'';
  $('f-date').value=o.date||(ym===today.slice(0,7)?today:ym+'-01');
  $('f-day').value=o.day||1;
  $('f-inst').checked=!!o.inst;$('f-rec').checked=F.mode==='rec'&&!o.inst;layout();$('f-rec').disabled=!!o.id;$('f-inst').disabled=!!o.id;
  $('f-del').hidden=!o.id;$('f-del').textContent='Sil';$('f-err').textContent='';
  $('ov').classList.add('open');
  if(!o.id&&!o.amount)setTimeout(()=>$('f-amt').focus(),50);
}
const closeForm=()=>$('ov').classList.remove('open');
$('f-kind').addEventListener('click',e=>{const b=e.target.closest('button');if(b)setKind(b.dataset.k)});
$('f-rec').addEventListener('change',e=>setRec(e.target.checked));
$('f-inst').addEventListener('change',e=>setInst(e.target.checked));
['f-amt','f-n','f-from'].forEach(id=>$(id).addEventListener('input',hint));
$('f-cancel').addEventListener('click',closeForm);
$('ov').addEventListener('click',e=>{if(e.target.id==='ov')closeForm()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){closeForm();$('ov2').classList.remove('open')}});
$('form').addEventListener('submit',async e=>{
  e.preventDefault();
  const amount=parseAmt($('f-amt').value);
  if(!(amount>0)){$('f-err').textContent='Geçerli bir tutar girin, örn. 1.250 veya 349,90';return}
  const rec=$('f-rec').checked,inst=$('f-inst').checked&&F.kind==='gider',cat=$('f-cat').value,title=$('f-title').value.trim()||cat;
  const n=parseInt($('f-n').value)||0,from=/^\d{4}-\d{2}$/.test($('f-from').value)?$('f-from').value:ym;
  if(inst&&!(n>=2&&n<=48)){$('f-err').textContent='Taksit sayısı 2 ile 48 arasında olmalı.';return}
  try{
    if(inst){
      const old=S.rec.find(r=>r.id===F.id);
      await put('rec',F.id||uid(),{kind:'gider',inst:true,total:amount,n,amount:Math.round(amount/n*100)/100,title,cat,day:Math.min(31,Math.max(1,parseInt($('f-day').value)||1)),from,to:shift(from,n-1),by:old?old.by:S.me,at:Date.now()});
    }else if(rec){
      const old=S.rec.find(r=>r.id===F.id);
      await put('rec',F.id||uid(),{kind:F.kind,amount,title,cat,day:Math.min(31,Math.max(1,parseInt($('f-day').value)||1)),from:old?old.from:ym,to:old&&old.to?old.to:null,by:S.me,at:Date.now()});
    }else{
      const date=$('f-date').value||today;
      const old=S.tx.find(t=>t.id===F.id);
      await put('tx',F.id||uid(),{kind:F.kind,amount,title,cat,date,ym:date.slice(0,7),by:old?old.by:S.me,at:old?old.at:Date.now()});
    }
    closeForm();
  }catch(err){$('f-err').textContent=err&&err.code==='invalid_argument'?'Kaydetme yetkiniz yok. Bütçe sahibinden sizi "Düzenleyen" olarak davet etmesini isteyin.':'Kaydedilemedi, tekrar deneyin.'}
});
$('f-del').addEventListener('click',async()=>{
  if(!F.delArm){F.delArm=true;$('f-del').textContent='Emin misiniz?';return}
  try{
    if(F.mode==='rec'){const r=S.rec.find(x=>x.id===F.id);
      if(r&&r.from<ym&&!r.inst){const{id,...rest}=r;await put('rec',id,{...rest,to:shift(ym,-1)})}else await del('rec',F.id);}
    else await del('tx',F.id);
    closeForm();
  }catch(err){$('f-err').textContent='Silinemedi, tekrar deneyin.'}
});

// budget sheet
let budCat=null;
function setBudget(cat){budCat=cat;$('b-h').textContent=cat+' için aylık limit';const cur=S.bud[cat];$('b-amt').value=cur?String(cur).replace('.',','):'';$('ov2').classList.add('open');setTimeout(()=>$('b-amt').focus(),50)}
const closeBud=()=>$('ov2').classList.remove('open');
$('b-x').onclick=closeBud;
$('ov2').addEventListener('click',e=>{if(e.target.id==='ov2')closeBud()});
$('bform').addEventListener('submit',async e=>{e.preventDefault();const v=parseAmt($('b-amt').value);const cats={...S.bud};if(v>0)cats[budCat]=v;else delete cats[budCat];try{await put('settings','budgets',{cats});closeBud()}catch(err){$('b-err').textContent='Kaydedilemedi.'}});

// ---------- events ----------
$('prev').onclick=()=>{ym=shift(ym,-1);subscribe();render()};
$('next').onclick=()=>{ym=shift(ym,1);subscribe();render()};
document.querySelector('.tabs').addEventListener('click',e=>{const b=e.target.closest('button');if(b){S.tab=b.dataset.t;render()}});
$('fab').onclick=()=>openForm({mode:S.tab==='rec'?'rec':'tx'});
$('view').addEventListener('click',async e=>{
  const ed=e.target.closest('[data-ed]'),pay=e.target.closest('[data-pay]'),q=e.target.closest('[data-q]'),bd=e.target.closest('[data-bud]');
  if(pay){const rid=pay.dataset.pay,p=S.paid[rid];try{if(p)await del('paid',p.id||`${ym}_${rid}`);else await put('paid',`${ym}_${rid}`,{ym,rid,by:S.me,at:Date.now()})}catch(err){showBanner('Kaydedilemedi. Yazma yetkiniz olduğundan emin olun.')}return}
  if(ed){const[col,id]=ed.dataset.ed.split(':');const o=(col==='tx'?S.tx:S.rec).find(x=>x.id===id);if(o)openForm({...o,mode:col});return}
  if(q){const[t,c]=q.dataset.q.split('|');openForm({mode:'rec',kind:'gider',title:t,cat:c});setTimeout(()=>$('f-amt').focus(),50);return}
  if(bd)setBudget(bd.dataset.bud);
});

// ---------- boot ----------
const show=w=>['appWrap','loginWrap','setupWrap'].forEach(id=>$(id).hidden=id!==w);
let signup=false;
function setMode(up){signup=up;$('l-nameBox').hidden=!up;$('l-go').textContent=up?'Hesap oluştur':'Giriş yap';$('l-switch').textContent=up?'Zaten hesabım var, giriş yap':'Hesabım yok, oluştur';$('l-pass').autocomplete=up?'new-password':'current-password';$('l-err').textContent=''}
const AERR={'auth/invalid-credential':'E-posta ya da şifre hatalı.','auth/wrong-password':'E-posta ya da şifre hatalı.','auth/user-not-found':'Bu e-postayla hesap yok. "Hesabım yok, oluştur"a dokunun.','auth/email-already-in-use':'Bu e-postayla zaten hesap var, giriş yapın.','auth/weak-password':'Şifre en az 6 karakter olmalı.','auth/invalid-email':'E-posta adresi geçersiz.','auth/network-request-failed':'İnternet bağlantısı yok. İlk giriş için internet gerekir.','auth/too-many-requests':'Çok fazla deneme yapıldı, biraz sonra tekrar deneyin.'};
if(!configured){show('setupWrap')}else{
  const app=initializeApp(firebaseConfig);
  fs=initializeFirestore(app,{localCache:persistentLocalCache({tabManager:persistentMultipleTabManager()})});
  auth=getAuth(app);
  $('l-switch').onclick=()=>setMode(!signup);
  $('l-reset').onclick=async()=>{const e=$('l-email').value.trim();if(!e){$('l-err').textContent='Önce e-posta adresinizi yazın.';return}try{await sendPasswordResetEmail(auth,e);$('l-err').textContent='Şifre sıfırlama e-postası gönderildi.'}catch(err){$('l-err').textContent=AERR[err.code]||'Gönderilemedi.'}};
  $('lform').addEventListener('submit',async e=>{e.preventDefault();$('l-err').textContent='';const em=$('l-email').value.trim(),pw=$('l-pass').value;
    try{if(signup){const name=$('l-name').value.trim();if(!name){$('l-err').textContent='Adınızı yazın.';return}const c=await createUserWithEmailAndPassword(auth,em,pw);await updateProfile(c.user,{displayName:name});S.myName=name}else await signInWithEmailAndPassword(auth,em,pw)}
    catch(err){$('l-err').textContent=AERR[err.code]||('Giriş yapılamadı: '+err.code)}});
  $('logout').onclick=()=>{unsub.forEach(u=>u());unsubStatic.forEach(u=>u());unsub=[];unsubStatic=[];signOut(auth)};
  onAuthStateChanged(auth,u=>{
    if(!u){show('loginWrap');$('fab').hidden=true;return}
    S.me=u.uid;S.myName=S.myName||u.displayName||(u.email||'').split('@')[0];
    show('appWrap');$('fab').hidden=false;
    render();subscribe();subscribeStatic();
  });
}
if('serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));
