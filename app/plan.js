"use strict";
/* ================= Semester planner (merged from "Dental Hygiene Semester 1") ================= */
{
/*DATA*/

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const C=Object.fromEntries(COURSES.map(c=>[c.code,c]));
const pd=s=>{const[y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)};
const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const addDays=(d,n)=>{const x=new Date(d);x.setDate(x.getDate()+n);return x};
const today0=()=>{const n=new Date();return new Date(n.getFullYear(),n.getMonth(),n.getDate())};
const daysUntil=s=>Math.round((pd(s)-today0())/864e5);
const DOW=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const MONL=['January','February','March','April','May','June','July','August','September','October','November','December'];
const fmtD=s=>{const d=pd(s);return `${DOW[d.getDay()]}, ${MON[d.getMonth()]} ${d.getDate()}`};
const fmtT=t=>{if(!t)return '';let[h,m]=t.split(':').map(Number);const ap=h>=12?'PM':'AM';h=h%12||12;return `${h}:${String(m).padStart(2,'0')} ${ap}`};
const fmtR=(s,e)=>s?(e?`${fmtT(s)} – ${fmtT(e)}`:fmtT(s)):'';
const fmtRc=(s,e)=>{if(!s)return '';const ap=t=>+t.split(':')[0]>=12?'PM':'AM';const f=t=>{let[h,m]=t.split(':').map(Number);h=h%12||12;return m?`${h}:${String(m).padStart(2,'0')}`:`${h}`};if(!e)return f(s)+' '+ap(s);return ap(s)===ap(e)?`${f(s)}–${f(e)} ${ap(e)}`:`${f(s)} ${ap(s)}–${f(e)} ${ap(e)}`};
const fmtShort=(s,e)=>{const f=t=>{let[h,m]=t.split(':').map(Number);h=h%12||12;return m?`${h}:${String(m).padStart(2,'0')}`:`${h}`};return s?(e?`${f(s)}–${f(e)}`:f(s)):''};
const rel=s=>{const n=daysUntil(s);if(n===0)return 'Today';if(n===1)return 'Tomorrow';if(n===-1)return 'Yesterday';if(n<0)return `${-n} days ago`;if(n<31)return `in ${n} days`;if(n<60)return `in ${Math.round(n/7)} weeks`;return `in ${Math.round(n/30.4)} months`};
const chip=code=>`<span class="cchip" style="--c:${C[code].color}">${esc(C[code].short)}</span>`;
const KIND_LABEL={midterm:'Midterm',final:'Final exam',test:'Test',assignment:'Assignment',event:'Event',skill:'Clinic check'};
const kindClass=k=>(k==='midterm'||k==='final')?'exam':k;
const mondayOf=d=>{const x=new Date(d);return addDays(x,-((x.getDay()+6)%7))};
const toH=t=>{const[h,m]=t.split(':').map(Number);return h+m/60};
const CHECK='<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="square"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
const onCampus=r=>/on campus/i.test(r||'');
const SEM_START='2026-11-23';
const semMonday=()=>{const t=today0();return mondayOf(t<pd(SEM_START)?pd(SEM_START):t)};

/* ---------- state: one private doc per person, plus a copy in this browser ---------- */
const PASS=70;
let P={done:{},grades:{},read:{},dates:{},custom:{items:[],readings:[]},tomb:{read:{},done:{}},cv:{seen:'',news:'',dis:{}}};
const fixP=()=>{P.done=P.done||{};P.read=P.read||{};P.grades=P.grades||{};P.dates=P.dates||{};P.custom=P.custom||{};P.custom.items=P.custom.items||[];P.custom.readings=P.custom.readings||[];P.tomb=P.tomb||{};P.tomb.read=P.tomb.read||{};P.tomb.done=P.tomb.done||{};P.cv=P.cv||{};P.cv.dis=P.cv.dis||{};P.cv.seen=P.cv.seen||'';P.cv.news=P.cv.news||''};
let semRef=null,saveT=null,dirty=false,saving=false,exists=false,gen=0,errShown=false;
const syncLabel=()=>S.server?'Saved on your server':S.local?'Saved on your computer':'Synced to your account';
function setSync(t){const el=$('#sync');if(el)el.textContent=t}
function loadLocal(){try{const s=JSON.parse(localStorage.getItem('cs-sem')||'null');if(s)P={...P,...s}}catch(e){}fixP()}
function saveLocal(){try{localStorage.setItem('cs-sem',JSON.stringify(P))}catch(e){}}
/* checkmarks merge by time, so a phone and a laptop never undo each other's ticks */
const ts=v=>v===true?1:(+v||0);
function mergeTicks(L,R,LT,RT){const on={},off={};for(const k of new Set([...Object.keys(L||{}),...Object.keys(R||{}),...Object.keys(LT||{}),...Object.keys(RT||{})])){const a=Math.max(ts((L||{})[k]),ts((R||{})[k])),b=Math.max(ts((LT||{})[k]),ts((RT||{})[k]));if(a>b)on[k]=a;else if(b)off[k]=b}return [on,off]}
function norm(d){const x={done:d.done||{},grades:d.grades||{},read:d.read||{},dates:d.dates||{},custom:d.custom||{},tomb:d.tomb||{}};x.custom.items=x.custom.items||[];x.custom.readings=x.custom.readings||[];x.tomb.read=x.tomb.read||{};x.tomb.done=x.tomb.done||{};x.cv=d.cv||{};x.cv.dis=x.cv.dis||{};return x}
function mergeState(L,R){
  const [read,tr]=mergeTicks(L.read,R.read,L.tomb.read,R.tomb.read),[done,td]=mergeTicks(L.done,R.done,L.tomb.done,R.tomb.done);
  const mx=(a,b)=>((a||'')>(b||'')?a:b)||'';
  return {done,read,tomb:{read:tr,done:td},grades:R.grades,dates:R.dates,custom:R.custom,cv:{seen:mx(L.cv&&L.cv.seen,R.cv&&R.cv.seen),news:mx(L.cv&&L.cv.news,R.cv&&R.cv.news),dis:{...(L.cv&&L.cv.dis),...(R.cv&&R.cv.dis)}}};
}
const payload=()=>({done:P.done,grades:P.grades,read:P.read,dates:P.dates,custom:P.custom,tomb:P.tomb,cv:P.cv});
function save(){
  saveLocal();
  if(!semRef){setSync('Saved in this browser');return}
  dirty=true;gen++;clearTimeout(saveT);saveT=setTimeout(flush,400);
}
async function flush(){
  if(saving){clearTimeout(saveT);saveT=setTimeout(flush,300);return}
  saving=true;const g=gen,data=payload();
  try{
    if(exists){try{await semRef.update(data)}catch(e){await semRef.set(data)}}
    else{try{await semRef.set(data)}catch(e){await semRef.update(data)}}
    exists=true;if(g===gen)dirty=false;setSync(syncLabel());
  }catch(e){
    setSync('Not saved yet · kept on this device');console.warn('planner save failed',e);
    if(!errShown){errShown=true;toast(`Couldn’t save to your account${e&&e.code?` (${e.code})`:''}. Your checkmarks stay on this device and it keeps retrying.`,7000)}
    clearTimeout(saveT);saveT=setTimeout(flush,15000);
  }
  saving=false;
}
window.planStoreReady=function(){
  if(semRef)return;
  if(!S.db||!S.uid){setSync(S.offline?'Not signed in · saved in this browser':'Saved in this browser');return}
  semRef=S.db.doc(`data/users/${S.uid}/plan`);
  S.db.doc(`data/users/${S.uid}/canvas`).onSnapshot(s=>{CV=s.exists?s.data():null;rebuild();render()},()=>{});
  notesInit();if(typeof tutorInit==='function')tutorInit();if(typeof aiInit==='function'){aiInit();aiStatus(true)};if(typeof fcPacks==='function')fcPacks()
  let first=true;
  semRef.onSnapshot(async s=>{
    if(!s.exists){
      if(first){first=false;
        // first time: bring over what was saved by the earlier version
        try{const old=await S.db.doc(`data/users/${S.uid}/semester`).get();if(old.exists){P=mergeState(P,norm(old.data()||{}));fixP();saveLocal();rebuild();render()}}catch(e){}
        save();
      }
      return;
    }
    first=false;exists=true;
    if(dirty)return;
    const before=JSON.stringify(payload());
    P=mergeState(P,norm(s.data()||{}));fixP();saveLocal();rebuild();render();
    const srv=norm(s.data()||{});
    if(JSON.stringify(mergeState(srv,srv).read)!==JSON.stringify(P.read)||JSON.stringify(mergeState(srv,srv).done)!==JSON.stringify(P.done))save(); // this device had ticks the account didn't
    else setSync(syncLabel());
    void before;
  },()=>setSync('Offline · saved on this device'));
};
window.planGetState=()=>P;
window.planSetState=v=>{const mergeArr=(a,b)=>{const m=new Map((a||[]).map(x=>[x.id,x]));for(const x of (b||[]))m.set(x.id,x);return [...m.values()]};
  P={done:{...P.done,...(v.done||{})},grades:{...P.grades,...(v.grades||{})},read:{...P.read,...(v.read||{})},dates:{...P.dates,...(v.dates||{})},
     custom:{items:mergeArr(P.custom.items,v.custom&&v.custom.items),readings:mergeArr(P.custom.readings,v.custom&&v.custom.readings)},tomb:P.tomb};fixP();save();rebuild();render()};

/* ---------- Canvas: a read-only copy the server fetches every 30 min (doc data/users/<uid>/canvas) ----------
   Her own dates (P.dates) and marks (P.grades) always win. Nothing here is written back to Canvas. */
let CV=null,CVX={grade:{},undated:{},code:{}};
const TZF=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const tor=x=>{if(!x)return null;const t=new Date(x);if(isNaN(t))return null;const o={};for(const p of TZF.formatToParts(t))o[p.type]=p.value;return {d:`${o.year}-${o.month}-${o.day}`,t:`${o.hour==='24'?'00':o.hour}:${o.minute}`}};
const LOCKTXT=/\s*[-–:]?\s*requires\s+respondus\s+lockdown\s+browser\s*(\+|and)?\s*(webcam)?/i;
const cvName=n=>String(n||'').replace(LOCKTXT,'').trim();
const STOP=new Set('a an and the of on in for to with assignment assignments campus due submit exercise'.split(' '));
const words0=t=>String(t||'').toLowerCase().replace(LOCKTXT,' ').replace(/\d+(\.\d+)?\s*%/g,' ').replace(/[^a-z0-9]+/g,' ').split(' ').filter(Boolean).map(w=>w==='quiz'?'test':w).filter(w=>!STOP.has(w));
function cvScore(x,it,code){
  const cw=new Set(words0(C[code].name)),A=words0(x.name).filter(w=>!cw.has(w)),B=words0(it.title).filter(w=>!cw.has(w));
  const na=A.filter(w=>/^\d+$/.test(w)),nb=B.filter(w=>/^\d+$/.test(w));
  if(na.length&&nb.length&&na.join()!==nb.join())return -1;
  const tb=new Set(B.filter(w=>!/^\d+$/.test(w)));const common=[...new Set(A.filter(w=>!/^\d+$/.test(w)))].filter(w=>tb.has(w)).length;
  if(!common)return -1;
  return common+(na.length&&nb.length?1:0);
}
const cvDone=x=>!!x&&(x.submitted||x.state==='graded'||x.excused);
const isDone=it=>!!P.done[it.id]||cvDone(it.cv);
function cvTimes(x){
  const due=tor(x.dueAt);if(!due)return null;
  const un=tor(x.unlockAt);
  if(x.kind==='quiz'&&un&&un.d===due.d&&new Date(x.dueAt)-new Date(x.unlockAt)<=6*36e5)return {d:due.d,s:un.t,e:due.t};
  return {d:due.d,s:due.t,e:null};
}
function applyCanvas(){
  CVX={grade:{},undated:{},code:{}};
  if(!CV||!Array.isArray(CV.items))return;
  for(const c of (CV.courses||[]))if(c.mapped&&C[c.mapped])CVX.code[c.id]=c.mapped;
  const ov=P.dates||{};
  const xs=CV.items.filter(x=>CVX.code[x.cid]&&!x.ungraded);
  // pair Canvas items with planner items of the same class and kind (best word match, one to one)
  const pairs=[];
  for(const x of xs){if(!x.dueAt&&!cvDone(x)&&x.score==null)continue;const code=CVX.code[x.cid],quiz=x.kind==='quiz';
    for(const it of ITEMS){if(it.code!==code||it.canvas||it.custom||it.type==='event'||(quiz?!isTest(it):!isDeadline(it)))continue;
      const sc=cvScore(x,it,code);if(sc<=0)continue;
      const t=cvTimes(x),dist=t&&it.d?Math.abs(pd(t.d)-pd(it.d))/864e5:500;
      pairs.push({x,it,sc,dist})}}
  pairs.sort((a,b)=>b.sc-a.sc||a.dist-b.dist);
  const usedX=new Set(),usedI=new Set();
  for(const p of pairs){if(usedX.has(p.x)||usedI.has(p.it))continue;usedX.add(p.x);usedI.add(p.it);
    const it=p.it,x=p.x,t=cvTimes(x);it.cv=x;
    if(t){if(it.mine){if(t.d!==it.d)it.cvDiff=t.d}
      else{if(it.d&&it.d!==t.d)it.cvWas=it.d;Object.assign(it,{d:t.d,s:t.s,e:t.e,tent:false,cvDate:true})}}}
  for(const x of xs){if(usedX.has(x))continue;const code=CVX.code[x.cid],t=cvTimes(x);
    if(!t){(CVX.undated[code]=CVX.undated[code]||[]).push(x);continue}
    const id=`cv-${x.cid}-${x.id}`;
    const it={id,code,key:id,title:cvName(x.name),type:x.kind==='quiz'?'test':'assignment',w:null,d:t.d,s:t.s,e:t.e,room:null,note:'',tent:false,canvas:true,cvDate:true,cv:x};
    if(ov[id])Object.assign(it,{d:ov[id].d||it.d,s:ov[id].s||null,e:ov[id].e||null,note:ov[id].note||'',mine:true,cvDate:false});
    ITEMS.push(it)}
  for(const it of ITEMS){const x=it.cv;if(x&&x.score!=null&&x.points>0)CVX.grade[it.id]=Math.round(x.score/x.points*1000)/10}
}
const cvURL=u=>/^https:\/\//.test(u||'')?u:'';
function cvBits(it){
  const x=it.cv;let o='';
  if(it.cvDiff)o+=`<span class="pill warn">Canvas says ${esc(fmtD(it.cvDiff))}</span>`;
  if(!x)return o;
  if(it.cvWas)o+=`<span class="pill warn">Moved · was ${esc(fmtD(it.cvWas))}</span>`;
  if(it.canvas)o+='<span class="pill cvt">From Canvas</span>';
  const g=CVX.grade[it.id];
  if(g!=null)o+=`<span class="pill good num">Mark ${g}%</span>`;
  else if(x.excused)o+='<span class="pill">Excused</span>';
  else if(x.submitted)o+='<span class="pill good">Submitted ✓</span>';
  else if(x.missing)o+='<span class="pill bad">Missing</span>';
  else if(x.dueAt&&isDeadline(it)){const h=(new Date(x.dueAt)-Date.now())/36e5;if(h>0&&h<24)o+='<span class="pill bad">Not submitted</span>'}
  if(x.lockdown)o+='<span class="pill">LockDown + webcam</span>';
  if(x.timeLimit)o+=`<span class="pill num">${x.timeLimit} min</span>`;
  if(x.kind==='quiz'&&x.unlockAt){const u=tor(x.unlockAt);if(u&&u.d!==it.d&&new Date(x.unlockAt)>Date.now())o+=`<span class="pill num">Opens ${esc(fmtD(u.d))}</span>`}
  if(cvURL(x.url))o+=`<a class="linkbtn" href="${esc(x.url)}" target="_blank" rel="noopener">Open in Canvas ›</a>`;
  return o;
}
const cvAnns=()=>(CV&&CV.announcements||[]).filter(a=>CVX.code[a.cid]);
const cvNew=(k,since)=>{const v=CV&&CV.firstSeen&&CV.firstSeen[k];return !!v&&v!=='initial'&&v>(since||'')};
const cvAgo=s=>{const m=(Date.now()-new Date(s))/6e4;if(!(m>=0))return '';if(m<2)return 'just now';if(m<60)return `${Math.round(m)} min ago`;if(m<1440)return `${Math.round(m/60)} h ago`;return `${Math.round(m/1440)} days ago`};
function cvStatus(){
  if(!CV)return document.documentElement.classList.contains('server')?`<div class="cvstat sub">Canvas: not connected.</div>`:'';
  const bad=CV.ok===false;
  return `<div class="cvstat sub">${bad?`<span style="color:var(--bad)">Canvas: last sync failed ${esc(cvAgo(CV.failedAt))} (${esc(CV.error||'')}).</span> Showing data from ${esc(cvAgo(CV.syncedAt))}.`:`Canvas: synced ${esc(cvAgo(CV.syncedAt))}. Updates every 30 min.`}
    <button class="linkbtn" data-cvsync>Sync now</button></div>`;
}
/* Coming up "Today": today's classes, then due today/tomorrow, new marks, moved dates, announcements */
function cvTodayCard(){
  const t=iso(today0()),tm=iso(addDays(today0(),1)),ses=sessionsOn(t);
  const top=ses.length?`<div class="tdcls">${ses.map(sesRow).join('')}</div>`:`<div class="sub">${new Set(CAL.breaks).has(t)?'Break. No classes today.':'No classes today.'}</div>`;
  if(!CV||!Array.isArray(CV.items))return `<section class="pcard cvtoday"><div class="row-head"><h3>Today</h3><span class="sub">${esc(fmtD(t))}</span></div>${top}</section>`;
  const due=ITEMS.filter(i=>(i.d===t||i.d===tm)&&(isTest(i)||isDeadline(i))&&!isDone(i)).sort(byDate);
  const grades=ITEMS.filter(i=>i.cv&&CVX.grade[i.id]!=null&&cvNew(`g:${i.cv.cid}/${i.cv.id}`,P.cv.seen));
  const anns=cvAnns().filter(a=>cvNew('n:'+a.id,P.cv.news));
  const ch=(CV.changes||[]).filter(c=>CVX.code[c.cid]&&!P.cv.dis[`${c.cid}/${c.id}/${c.at}`]&&(Date.now()-new Date(c.at))<30*864e5);
  const row=(code,html)=>`<div class="cvl">${chip(code)}<div>${html}</div></div>`;
  return `<section class="pcard cvtoday"><div class="row-head"><h3>Today</h3><span class="sub">${esc(fmtD(t))}</span>${grades.length||ch.length?'<button class="linkbtn" data-cvseen style="margin-left:auto">Got it ✕</button>':''}</div>
    ${top}
    ${due.map(i=>{const late=i.cv&&isDeadline(i)&&!cvDone(i.cv);return row(i.code,`<b>${esc(i.title.replace(/^Assignment: /,''))}</b> <span class="sub num">${i.d===t?'today':'tomorrow'}${i.s?' · '+esc(fmtT(i.e||i.s)):''}</span> ${late?'<span class="pill bad">Not submitted</span>':''}`)}).join('')}
    ${grades.map(i=>row(i.code,`New mark: <b>${esc(i.title.replace(/^Assignment: /,''))}</b> <span class="pill good num">${CVX.grade[i.id]}%</span>`)).join('')}
    ${ch.map(c=>row(CVX.code[c.cid],`<b>${esc(cvName(c.name))}</b> moved${c.from?` from ${esc(fmtD(tor(c.from).d))}`:''} to ${c.to?esc(fmtD(tor(c.to).d)):'no date'} <button class="linkbtn" data-cvdis="${esc(c.cid+'/'+c.id+'/'+c.at)}" aria-label="Dismiss">✕</button>`)).join('')}
    ${anns.length?`<a class="cvl" href="#news" style="text-decoration:none"><span class="pill accent num">${anns.length}</span><div>new announcement${anns.length>1?'s':''} on Canvas ›</div></a>`:''}</section>`;
}
function annRow(a,showClass=true){
  const code=CVX.code[a.cid],nw=cvNew('n:'+a.id,P.cv.news),p=tor(a.postedAt);
  return `<details class="fold ann"><summary><span class="at">${showClass?chip(code)+' ':''}${nw?'<span class="pill accent">New</span> ':''}<b>${esc(a.title)}</b><span class="sub num">${p?esc(fmtD(p.d)):''}${a.author?' · '+esc(a.author):''}</span></span></summary>
    <div class="inner"><div class="atext">${esc(a.text||'')}</div>${cvURL(a.url)?`<a class="linkbtn" href="${esc(a.url)}" target="_blank" rel="noopener">Open in Canvas ›</a>`:''}</div></details>`;
}
let newsFilter='all';
function viewNews(){
  const all=cvAnns(),list=all.filter(a=>newsFilter==='all'||CVX.code[a.cid]===newsFilter);
  const html=`<div><a class="linkbtn" href="#classes">‹ Classes</a></div><div class="row-head"><h1>Announcements</h1><span class="sub">From Canvas</span></div>
    <div class="stick">${filterBar('nf',newsFilter,COURSES.filter(c=>all.some(a=>CVX.code[a.cid]===c.code)))}</div>
    ${list.length?`<div class="list">${list.map(a=>annRow(a,newsFilter==='all')).join('')}</div>`:'<div class="pcard sub">No announcements in the last 60 days.</div>'}
    ${cvStatus()}`;
  // opening this page marks them read
  const newest=all.reduce((m,a)=>{const v=CV.firstSeen&&CV.firstSeen['n:'+a.id];return v&&v!=='initial'&&v>m?v:m},'');
  if(newest&&newest>(P.cv.news||'')){P.cv.news=new Date().toISOString();save()}
  return html;
}
function cvClassBlock(code){
  if(!CV)return '';
  const cid=Object.keys(CVX.code).find(k=>CVX.code[k]===code);if(!cid)return '';
  const sc=CV.scores&&CV.scores[cid],anns=cvAnns().filter(a=>a.cid===cid).slice(0,5),und=CVX.undated[code]||[];
  return `<section class="block"><div class="row-head"><h2>Canvas</h2>${sc!=null?`<span class="sub">Canvas total: <b class="num">${sc}%</b></span>`:''}</div>
    ${und.length?`<div class="list">${und.map(x=>`<div class="todo nocb"><div class="body"><div class="line1"><span class="kind ${x.kind==='quiz'?'test':'assignment'}">${x.kind==='quiz'?'Test':'Assignment'}</span></div><div class="t">${esc(cvName(x.name))}</div><div class="line2"><span class="pill warn">No date on Canvas</span>${cvBits({cv:x,id:'',d:null})}</div></div></div>`).join('')}</div>`:''}
    ${anns.length?`<div class="list">${anns.map(a=>annRow(a,false)).join('')}</div><a class="linkbtn" href="#news">All announcements ›</a>`:'<div class="sub">No announcements.</div>'}</section>`;
}

/* ---------- items ---------- */
let ITEMS=[],SESS=[];
function rebuild(){
  SESS=CAL.sessions.map(s=>({...s,n:s.n&&(EVENT_NAMES[s.n]||s.n)}));
  const examOf=(code,k)=>SESS.find(s=>s.c===code&&s.k===k);
  const ov=P.dates||{};
  ITEMS=[];
  for(const c of COURSES){
    for(const g of c.grading){
      const id=`${c.code}-${g.k}`;
      const it={id,code:c.code,key:g.k,title:g.label,type:g.type,w:g.w,fmt:g.fmt,d:null,s:null,e:null,room:null,note:'',tent:false};
      if(g.type==='midterm'||g.type==='final'){const s=examOf(c.code,g.type);if(s)Object.assign(it,{d:s.d,s:s.s,e:s.e,room:s.r||null})}
      if(g.def&&!it.d)Object.assign(it,{d:g.def.d,s:g.def.s,e:g.def.e,tent:!!g.def.tent,note:g.def.note||''});
      if(ov[id])Object.assign(it,{d:ov[id].d||null,s:ov[id].s||null,e:ov[id].e||null,note:ov[id].note||it.note,tent:false,mine:true});
      ITEMS.push(it);
    }
    for(const x of P.custom.items.filter(x=>x.code===c.code)){
      ITEMS.push({id:x.id,code:c.code,key:x.id,title:x.title,type:x.type,w:x.w||null,d:x.d||null,s:x.s||null,e:x.e||null,room:null,note:x.note||'',tent:false,custom:true});
    }
    for(const sk of (c.skills||[])){
      const id=`${c.code}-${sk.k}`;
      const it={id,code:c.code,key:sk.k,title:sk.label,type:'skill',w:null,d:null,s:null,e:null,note:'',tent:false};
      if(sk.def)Object.assign(it,{d:sk.def.d,s:sk.def.s,e:sk.def.e,note:sk.def.note||''});
      if(ov[id])Object.assign(it,{d:ov[id].d||null,s:ov[id].s||null,e:ov[id].e||null,note:ov[id].note||it.note,mine:true});
      ITEMS.push(it);
    }
  }
  applyCanvas();
}
const isTest=it=>it.type==='test'||it.type==='midterm'||it.type==='final';
const isDeadline=it=>it.type==='assignment'||it.type==='skill';
const byDate=(a,b)=>((a.d||'9')+(a.s||'')).localeCompare((b.d||'9')+(b.s||''));
const dated=()=>ITEMS.filter(i=>i.d).sort(byDate);
const sessionsOn=ds=>SESS.filter(s=>s.d===ds&&s.k==='class').sort((a,b)=>(a.s||'').localeCompare(b.s||''));
const nextClassOf=code=>{const t=iso(today0());return SESS.find(s=>s.c===code&&s.k==='class'&&!s.x&&s.d>=t)};
const shortT=it=>it.type==='midterm'?'Midterm':it.type==='final'?'Final':it.type==='test'?it.title.replace(/\s*\(.*\)/,'').replace('Tooth ID bell-ringer','Bell ringer'):it.type==='skill'?'Clinic check':'Due';

/* readings: ids that survive date changes */
const hash=s=>{let h=5381;for(let i=0;i<s.length;i++)h=((h<<5)+h+s.charCodeAt(i))|0;return (h>>>0).toString(36)};
const RID=(()=>{const seen={};return RD.map(r=>{const b='r-'+r.c+'-'+hash(r.t);seen[b]=(seen[b]||0)+1;return seen[b]>1?b+'-'+seen[b]:b})})();
const readingsIn=(a,b)=>[...RD.map((r,i)=>({r,i,id:RID[i]})),
  ...P.custom.readings.filter(x=>C[x.c]).map(x=>({id:x.id,r:{d:x.d,e:0,c:x.c,n:C[x.c].name,col:C[x.c].color,t:x.t,s:[],g:[],pre:x.pre?1:0,custom:x}}))].filter(x=>x.r.d>=a&&x.r.d<=b);
/* page counts from each book's chapter list (PDF: exact; EPUB: estimated from the amount of text) */
const IDX={},TXL={},busy=new Set();let rrT=null;
function bookData(b){
  if(!b||!b.index)return null;
  if(b.id in IDX)return IDX[b.id];
  if(!busy.has(b.id)){busy.add(b.id);(async()=>{
    try{const r=await fetch(blobUrl(b.index));IDX[b.id]=r.ok?await r.json():null;
      const ol=IDX[b.id]&&IDX[b.id].outline;
      if(ol&&b.chapP)chapApplyPages(ol,b.chapP);
      const needP=ol&&!b.chapP&&b.text&&chapNeedsPages(ol),needA=ol&&!b.chapAdd&&b.text;
      if(ol&&b.chapAdd)chapMerge(ol,b.chapAdd);
      if(needP||(needA&&chapGaps(ol).length)){const t=await fetch(blobUrl(b.text));if(t.ok){const pages=(await t.json()).pages||[];
        if(needP){const arr=chapFillPages(ol,pages);chapApplyPages(ol,arr);shelfCol().doc(b.id).update({chapP:arr}).catch(()=>{})}
        if(needA&&chapGaps(ol).length){const add=chapFindGaps(ol,pages);chapMerge(ol,add);shelfCol().doc(b.id).update({chapAdd:add}).catch(()=>{})}}}
      if(IDX[b.id]&&b.kind==='epub'&&b.text){const t=await fetch(blobUrl(b.text));if(t.ok){const j=await t.json();TXL[b.id]=(j.pages||[]).map(x=>(x||'').length)}}}
    catch(e){IDX[b.id]=null}
    busy.delete(b.id);clearTimeout(rrT);rrT=setTimeout(()=>{const r=route();if(r==='readings'||r==='today')render()},200);
  })()}
  return undefined;
}
const RSTAT={};
function readStat(b){
  if(!b||!S.server)return null;const x=RSTAT[b.id];
  if((!x||Date.now()-x.at>20000)&&!(x&&x.busy)){RSTAT[b.id]={...(x||{}),at:Date.now(),busy:true};
    fetch('/api/readstat?book='+encodeURIComponent(b.id),{cache:'no-store'}).then(r=>r.ok?r.json():null).then(j=>{
      const pages=j?Object.keys(j.pages||{}).map(Number).filter(n=>n>0).sort((a,c)=>a-c):(x&&x.pages)||[];
      const changed=!x||!x.pages||x.pages.join()!==pages.join();RSTAT[b.id]={at:Date.now(),pages};
      if(changed){clearTimeout(rrT);rrT=setTimeout(()=>{const r=route();if(r==='readings'||r==='today')render()},150)}},()=>{RSTAT[b.id]={...(x||{}),at:Date.now(),busy:false}})}
  return x&&x.pages?x:null;
}
function chapterRange(b,n){const ix=bookData(b);if(!ix||!ix.outline)return null;const h=findChapter(ix.outline,n,b.pages||ix.n);return h?[h.p,Math.max(h.p,h.end-1)]:null}
// how far into a page range she is: the furthest page she highlighted or marked there (or where she last stopped)
function lineProgress(b,range){
  if(!b||!range)return null;const st=readStat(b);if(!st)return null;const [a,z]=range;
  let far=0;for(const p of st.pages)if(p>=a&&p<=z)far=p;
  if(b.lastPage>=a&&b.lastPage<=z&&b.lastPage>far)far=b.lastPage;
  if(!far)return {pct:0,at:0};
  return {pct:Math.max(1,Math.min(100,Math.round((far-a+1)/(z-a+1)*100))),at:far};
}
function chapterPages(b,n){
  const ix=bookData(b);if(!ix||!ix.outline)return null;
  const h=findChapter(ix.outline,n,b.pages||ix.n);if(!h)return null;
  if(b.kind==='epub'){const L=TXL[b.id];if(!L)return null;let c=0;for(let i=h.p;i<h.end;i++)c+=L[i-1]||0;return Math.max(1,Math.round(c/3000))}
  return Math.max(1,h.end-h.p);
}
function readingPages(r){
  let n=0,miss=false,est=false,any=false;
  const add=(b,ch)=>{const c=chapterPages(b,ch);if(c==null)miss=true;else{n+=c;any=true;if(b.kind==='epub')est=true}};
  if(r.custom){const x=r.custom,b=x.bid&&S.books.find(y=>y.id===x.bid);
    if(x.p1&&x.p2){n+=Math.max(1,x.p2-x.p1+1);any=true}
    else if(b&&x.chs&&x.chs.length)x.chs.forEach(ch=>add(b,ch));}
  else for(const [,key,chs] of r.s){if(!key||!chs.length)continue;const b=bookFor(key);if(!b){miss=true;continue}chs.forEach(ch=>add(b,ch))}
  return any?{n,partial:miss,est}:null;
}
const pgLabel=pg=>pg?`<span class="pgs">${pg.est?'≈ ':''}${pg.n}${pg.partial?'+':''} page${pg.n===1?'':'s'}</span>`:'';
function semWeekNo(mon){const breaks=new Set(CAL.breaks);let n=0;for(let d=pd(SEM_START);d<=mon;d=addDays(d,7)){if(![0,1,2,3,4].every(i=>breaks.has(iso(addDays(d,i)))))n++}return n}
const isBreakWeek=mon=>{const b=new Set(CAL.breaks);return [0,1,2,3,4].every(i=>b.has(iso(addDays(mon,i))))};

/* ---------- shared rows ---------- */
function evRow(it){
  const d=pd(it.d),n=daysUntil(it.d),c=C[it.code];
  const cls=['ev',kindClass(it.type)];if(n<0)cls.push('past');if(n>=0&&n<=3&&isTest(it))cls.push('soon');
  const meta=[fmtR(it.s,it.e),it.room,it.w?`${it.w}%`:null].filter(Boolean).join(' · ');
  return `<div class="${cls.join(' ')}" style="--c:${c.color}">
    <div class="day"><span>${MON[d.getMonth()]}</span><b class="num">${d.getDate()}</b><span>${DOW[d.getDay()]}</span></div>
    <div class="what"><div class="kind ${kindClass(it.type)}">${KIND_LABEL[it.type]||''}${it.tent?' · probably':''}</div><div class="t">${esc(c.short)} · ${esc(it.title)}</div>${meta?`<div class="m num">${esc(meta)}</div>`:''}${it.cv||it.cvDiff?`<div class="m cvm">${cvBits(it)}</div>`:''}</div>
    <div class="when">${isDone(it)?'<span class="pill good">Done</span>':esc(rel(it.d))}</div></div>`;
}
function sesRow(s){
  const c=C[s.c];
  if(s.x)return `<div class="ses cx" style="--c:${c.color}"><div class="tm num">${esc(fmtRc(s.s,s.e))}</div><div class="nm"><b>${esc(c.name)}</b><span>${esc(s.n||'Cancelled')}</span></div></div>`;
  return `<div class="ses" style="--c:${c.color}"><div class="tm num">${esc(fmtRc(s.s,s.e))}</div><div class="nm"><b>${esc(c.name)}</b>${s.r?`<span class="${onCampus(s.r)?'oc':''}">${esc(s.r.replace('📍 ',''))}</span>`:''}</div></div>`;
}
let editing=null;
function dateForm(it){
  if(editing!==it.id)return '';
  return `<form class="dateform" data-form="${it.id}">
    <label>Date<input type="date" id="f-d-${it.id}" value="${it.d||''}" required></label>
    <label>Start<input type="time" id="f-s-${it.id}" value="${it.s||''}"></label>
    <label>End<input type="time" id="f-e-${it.id}" value="${it.e||''}"></label>
    <label class="full">Note<input type="text" id="f-n-${it.id}" value="${esc(it.note||'')}" placeholder="Room, format, what to bring"></label>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn primary" type="submit">Save date</button><button class="btn" type="button" data-cancel>Cancel</button>${P.dates[it.id]?`<button class="btn" type="button" data-clear="${it.id}">Remove my date</button>`:''}</div></form>`;
}
function itemRow(it,{check=true,showClass=true}={}){
  const done=!!isDone(it),c=C[it.code];
  const n=it.d?daysUntil(it.d):null;
  const verb=isDeadline(it)?(it.type==='skill'?'On':'Due'):'';
  const due=it.d?`<span class="due num">${verb?verb+' ':''}${esc(fmtD(it.d))}${it.s?' · '+esc(fmtT(it.s)):''}</span><span class="pill ${done||n<0?'':n<=3?'bad':n<=10?'warn':''}">${esc(rel(it.d))}</span>${it.tent?'<span class="pill warn">probably</span>':''}`:'<span class="pill warn">Date TBA</span>';
  return `<div class="todo ${done?'done':''} ${check?'':'nocb'}">
    ${check?`<button class="cb" role="checkbox" aria-checked="${done}" aria-label="Mark ${esc(c.short+' '+it.title)} done" data-done="${it.id}">${CHECK}</button>`:''}
    <div class="body"><div class="line1">${showClass?chip(it.code):''}<span class="kind ${kindClass(it.type)}">${KIND_LABEL[it.type]}</span>${it.w?`<span class="pill num">${it.w}%</span>`:''}</div>
      <div class="t">${esc(it.title.replace(/^Assignment: /,''))}</div>
      <div class="line2">${due}${cvBits(it)}${it.custom?`<button class="linkbtn" data-iedit="${it.id}">Edit</button><span class="pill accent">Added by you</span>`:editing!==it.id?`<button class="linkbtn" data-edit="${it.id}">${it.d?'Change date':'Add date'}</button>`:''}</div>
      ${it.note&&editing!==it.id?`<div class="line2">${esc(it.note)}</div>`:''}
      ${dateForm(it)}</div></div>`;
}
const filterBar=(attr,cur,list,count)=>`<div class="filters" role="group" aria-label="Choose a class"><button aria-pressed="${cur==='all'}" data-${attr}="all">All${count?`<span class="n">${count('all')}</span>`:''}</button>${list.map(c=>`<button aria-pressed="${cur===c.code}" data-${attr}="${c.code}" data-c style="--c:${c.color}">${esc(c.short)}${count?`<span class="n">${count(c.code)}</span>`:''}</button>`).join('')}</div>`;

/* ---------- Coming up ---------- */
let calSel=null;
function viewToday(){
  const t=iso(today0());
  const all=dated();
  const nextExam=all.find(i=>isTest(i)&&i.d>=t);
  const hero=nextExam?`<a class="phero" href="#exams" style="text-decoration:none">
      <div><div class="eyebrow">Next ${nextExam.type==='test'?'test':'exam'}</div><h2>${esc(C[nextExam.code].name)}</h2><div style="font-size:12.5px;color:rgba(255,255,255,.85)">${esc(nextExam.title)}${nextExam.w?` · ${nextExam.w}%`:''}</div></div>
      <div class="count num">${Math.max(0,daysUntil(nextExam.d))}<small>${daysUntil(nextExam.d)===1?'day':'days'}</small></div>
      <div class="meta num"><span>${esc(fmtD(nextExam.d))}</span><span>${esc(fmtR(nextExam.s,nextExam.e))}</span>${nextExam.room?`<span>${esc(nextExam.room)}</span>`:''}</div></a>`:'';
  const wk=semMonday(),rs=readingsIn(iso(wk),iso(addDays(wk,6))),rd=rs.filter(x=>rowState(x).done).length;
  const in7=iso(addDays(today0(),7));
  const dl=ITEMS.filter(i=>isDeadline(i)&&i.d&&i.d>=t&&i.d<=in7&&!isDone(i));
  const ex21=all.filter(i=>isTest(i)&&i.d>=t&&i.d<=iso(addDays(today0(),21)));
  const pct=rs.length?Math.round(rd/rs.length*100):0;
  const tiles=`<div class="tiles">
    <a class="tile" href="#readings"><span class="k">Readings</span><span class="v num">${rd}<small> / ${rs.length}</small></span><div class="pbar ${rs.length&&rd===rs.length?'done':''}"><i style="width:${pct}%"></i></div><span class="s">This week</span></a>
    <a class="tile" href="#deadlines"><span class="k">Due soon</span><span class="v num">${dl.length}</span><span class="s">${dl.length?esc(C[dl[0].code].ab+' · '+fmtD(dl[0].d)):'Nothing in 7 days'}</span></a>
    <a class="tile" href="#exams"><span class="k">Tests</span><span class="v num">${ex21.length}</span><span class="s">${ex21.length?esc(ex21.map(i=>C[i.code].ab).filter((v,i,a)=>a.indexOf(v)===i).join(', ')):'None'} · 3 wks</span></a></div>`;
  const tba=ITEMS.filter(i=>!i.d&&(isDeadline(i)||isTest(i)));
  const missingCount=GLOBAL_MISSING.length+COURSES.reduce((a,c)=>a+c.missing.length,0);
  return `<div class="row-head"><h1>Coming up</h1></div>
    ${hero}${cvTodayCard()}${typeof bpTodayCard==='function'?bpTodayCard():''}${fcTodayCard()}${tiles}
    ${cal3()}
    <details class="fold"><summary><span>Still to find out <span class="pill warn">${missingCount+tba.length}</span></span></summary><div class="inner">
      ${tba.length?`<a href="#due" class="note miss" style="text-decoration:none"><span class="ic">?</span><div><b>${tba.length} tests and deadlines have no date yet.</b> Add each date in Due as soon as your profs announce it ›</div></a>`:''}
      ${GLOBAL_MISSING.map(m=>`<div class="note miss"><span class="ic">?</span><div>${esc(m)}</div></div>`).join('')}
      ${COURSES.filter(c=>c.missing.length).map(c=>c.missing.map(m=>`<div class="note miss"><span class="ic">?</span><div>${chip(c.code)} ${esc(m)}</div></div>`).join('')).join('')}
    </div></details>`;
}
function dayLines(ds){
  const its=ITEMS.filter(x=>x.d===ds).sort(byDate),ses=sessionsOn(ds);
  const tests=its.filter(isTest),other=its.filter(x=>!isTest(x));
  return [...tests.map(x=>({cls:'ex',c:x.code,txt:shortT(x)})),
    ...other.map(x=>({cls:'dl',c:x.code,txt:shortT(x)})),
    ...ses.filter(s=>!tests.some(x=>x.code===s.c)).map(s=>({cls:s.x?'cx':onCampus(s.r)?'oc':'',c:s.c,txt:s.x?'Cancelled':fmtShort(s.s,s.e)}))];
}
let calMode=(()=>{try{return localStorage.getItem('cs-calmode')||'3w'}catch(e){return '3w'}})(),calOff=0,calMonth=null;
function calCells(start,n,month){
  const t=iso(today0()),brk=new Set(CAL.breaks),max=month==null?4:3;let g='';
  for(let i=0;i<n;i++){
    const d=addDays(start,i),ds=iso(d),L=dayLines(ds);
    const cls=['mc'];if(ds===t)cls.push('today');if(ds<t)cls.push('past');if(ds===calSel)cls.push('sel');if(brk.has(ds)&&!sessionsOn(ds).length)cls.push('brk');if(month!=null&&d.getMonth()!==month)cls.push('mcout');
    g+=`<button class="${cls.join(' ')}" data-cday="${ds}" aria-label="${esc(fmtD(ds))}, ${L.length} items" aria-pressed="${ds===calSel}">
      <span class="dn">${(i===0||d.getDate()===1)?MON[d.getMonth()]+' ':''}${d.getDate()}</span>
      ${L.slice(0,L.length>max?max-1:max).map(l=>`<i class="${l.cls}" style="--c:${C[l.c].color}"><b>${esc(C[l.c].ab)}</b><span> ${esc(l.txt)}</span></i>`).join('')}
      ${L.length>max?`<em>+${L.length-max+1} more</em>`:''}</button>`;
  }
  return g;
}
function cal3(){
  const t=iso(today0()),brk=new Set(CAL.breaks);
  if(!calSel)calSel=t;
  const seg=`<div class="seg calseg" role="group" aria-label="Calendar view">${[['3w','3 weeks'],['month','Month'],['week','Week']].map(([k,l])=>`<button data-cmode="${k}" aria-pressed="${calMode===k}">${l}</button>`).join('')}</div>`;
  if(calMode==='week')return `<section class="block"><div class="row-head"><h2>Calendar</h2>${seg}</div>${weekBody()}</section>`;
  let start,n,month=null,label;
  if(calMode==='month'){
    if(!calMonth){const d=today0();calMonth=new Date(d.getFullYear(),d.getMonth(),1)}
    start=mondayOf(calMonth);const last=new Date(calMonth.getFullYear(),calMonth.getMonth()+1,0);
    n=Math.round((addDays(mondayOf(last),6)-start)/864e5)+1;month=calMonth.getMonth();label=`${MONL[month]} ${calMonth.getFullYear()}`;
  }else{
    start=addDays(mondayOf(today0()),7*calOff);n=21;const end=addDays(start,20);label=`${MON[start.getMonth()]} ${start.getDate()} – ${MON[end.getMonth()]} ${end.getDate()}`;
  }
  const g=`<div class="mcal ${calMode==='month'?'mcalm':''}" role="grid" aria-label="Calendar, ${esc(label)}">${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=>`<div class="mh">${d}</div>`).join('')}${calCells(start,n,month)}</div>`;
  const atNow=calMode==='month'?(calMonth.getMonth()===today0().getMonth()&&calMonth.getFullYear()===today0().getFullYear()):calOff===0;
  const nav=`<div class="weeknav"><button class="btn" data-cnav="-1" aria-label="Earlier">‹</button><div style="text-align:center"><b class="num">${esc(label)}</b><div><button class="linkbtn" data-cnav="0" ${atNow?'hidden':''}>Back to today</button></div></div><button class="btn" data-cnav="1" aria-label="Later">›</button></div>`;
  const its=ITEMS.filter(x=>x.d===calSel).sort(byDate),ses=sessionsOn(calSel);
  const agenda=`<div class="list agenda"><div class="ah"><b>${esc(fmtD(calSel))}</b><span class="sub">${esc(rel(calSel))}</span></div>
    ${its.map(evRow).join('')}${ses.map(sesRow).join('')}
    ${!its.length&&!ses.length?`<div class="ses" style="--c:transparent;grid-template-columns:1fr"><span class="sub">${brk.has(calSel)?'Break. No classes.':'Nothing scheduled.'}</span></div>`:''}</div>`;
  return `<section class="block"><div class="row-head"><h2>Calendar</h2>${seg}</div>
    ${nav}${g}
    <div class="legend"><span><i style="background:#e6ecfb;border-left:2px solid #2563eb"></i>Online class</span><span><i style="background:#cfdcf8;border-left:2px solid #2563eb"></i>On campus ●</span><span><i style="border:1px dashed #2563eb;border-left:2px solid #2563eb"></i>Deadline</span><span><i style="background:var(--exam)"></i>Test or exam</span><span>Tap a day for details</span></div>
    ${agenda}</section>`;
}

/* ---------- Due: tests + assignments + clinic checks in one list (Dec 7: replaced the Exams and Deadlines tabs) ---------- */
let dueKind='all',dlClass='all';
const topicsFor=it=>C[it.code].lessons.filter(l=>l.on&&l.on.includes(it.key));
function dueMore(it){
  let o='';
  if(isTest(it)){const topics=topicsFor(it),c=C[it.code];
    o+=`<div class="eyebrow">What’s on it</div>${it.fmt?`<div><span class="pill accent">${esc(it.fmt)}</span></div>`:''}`;
    if(it.note)o+=`<div class="r">${esc(it.note)}</div>`;
    if(topics.length)o+=`<ul>${topics.map(l=>`<li>${esc(l.t)}${l.r?`<div class="r">${esc(l.r)}</div>`:''}</li>`).join('')}</ul>`;
    else if(c.lessons.length&&!c.passFail)o+=`<div class="r">${esc(c.lessonNote)}</div><ul>${c.lessons.map(l=>`<li>${esc(l.t)}</li>`).join('')}</ul>`;
    else o+=`<div class="r">No topic list for this one.</div>`;
  }else if(it.note)o+=`<div class="r">${esc(it.note)}</div>`;
  o+=it.custom?`<div><button class="linkbtn" data-iedit="${it.id}">Edit</button> <span class="pill accent">Added by you</span></div>`
    :editing===it.id?dateForm(it):`<div class="row"><button class="linkbtn" data-edit="${it.id}">${it.d?'Change date':'Add date'}</button><a class="linkbtn" href="#class-${it.code}">Class page ›</a></div>`;
  return o;
}
function dueRow(it,sc=true){
  const c=C[it.code],test=isTest(it),done=!!isDone(it),n=it.d?daysUntil(it.d):null,d=it.d?pd(it.d):null;
  const day=d?`<div class="day"><span>${MON[d.getMonth()]}</span><b class="num">${d.getDate()}</b><span>${DOW[d.getDay()]}</span></div>`:`<div class="day tba"><b>TBA</b></div>`;
  const meta=[it.d?fmtR(it.s,it.e):'',it.room,it.w?`${it.w}%`:''].filter(Boolean).join(' · ');
  const when=done?'<span class="pill good">Done</span>':it.d?`<span class="pill ${n<0?'':n<=3?'bad':n<=10?'warn':''}">${esc(rel(it.d))}</span>`:'';
  const cv=cvBits(it);
  return `<details class="fold drow ${test?'test':''} ${done?'done':''}" style="--c:${c.color}" ${editing===it.id?'open':''}><summary>
    ${day}<div class="what"><div class="l1">${sc?chip(it.code):''}<span class="kind ${kindClass(it.type)}">${KIND_LABEL[it.type]||''}</span>${it.tent?'<span class="pill warn">probably</span>':''}</div>
      <div class="t">${esc(it.title.replace(/^Assignment: /,''))}</div>${meta?`<div class="m num">${esc(meta)}</div>`:''}${cv?`<div class="m cvm">${cv}</div>`:''}</div>
    <div class="when">${when}</div>
    ${test?'<span class="cb sp"></span>':`<button class="cb" role="checkbox" aria-checked="${done}" aria-label="Mark ${esc(c.short+' '+it.title)} done" data-done="${it.id}">${CHECK}</button>`}
    </summary><div class="topics">${dueMore(it)}</div></details>`;
}
function viewDue(){
  const t=iso(today0()),thisMon=iso(mondayOf(today0()));
  const all=ITEMS.filter(i=>isTest(i)||isDeadline(i));
  const inC=i=>dlClass==='all'||i.code===dlClass;
  const inK=i=>dueKind==='tests'?isTest(i):dueKind==='work'?isDeadline(i):true;
  const open=i=>isTest(i)?(!i.d||i.d>=t):!isDone(i);
  const cnt=code=>all.filter(i=>open(i)&&inK(i)&&(code==='all'||i.code===code)).length;
  const sc=dlClass==='all';
  let body='';
  if(dueKind!=='done'){
    const L=all.filter(i=>inC(i)&&inK(i)&&open(i)).sort(byDate),withDate=L.filter(i=>i.d),noDate=L.filter(i=>!i.d);
    const weeks=[];for(const it of withDate){const m=iso(mondayOf(pd(it.d)));let w=weeks.find(x=>x.m===m);if(!w){w={m,its:[]};weeks.push(w)}w.its.push(it)}
    const wLabel=m=>{const a=pd(m),b=addDays(a,6),r=`${MON[a.getMonth()]} ${a.getDate()} – ${MON[b.getMonth()]} ${b.getDate()}`;
      const diff=Math.round((a-pd(thisMon))/(7*864e5));return [diff<0?'Overdue':diff===0?'This week':diff===1?'Next week':`Week of ${MON[a.getMonth()]} ${a.getDate()}`,r]};
    if(weeks.length)body+=`<div class="list dlist">${weeks.map(w=>{const[l,r]=wLabel(w.m);return `<div class="wkh ${w.m===thisMon?'now':''}"><span>${esc(l)}</span><span class="num">${esc(r)}</span></div>${w.its.map(i=>dueRow(i,sc)).join('')}`}).join('')}</div>`;
    if(noDate.length)body+=`<section class="block"><div class="row-head"><h2>No date yet</h2><span class="pill warn">${noDate.length}</span></div><div class="list dlist">${noDate.map(i=>dueRow(i,sc)).join('')}</div></section>`;
    if(!L.length)body+='<div class="pcard sub">Nothing here.</div>';
  }else{
    const D=all.filter(i=>inC(i)&&(isTest(i)?i.d&&i.d<t:isDone(i))).sort(byDate).reverse();
    body=D.length?`<div class="list dlist">${D.map(i=>dueRow(i,sc)).join('')}</div>`:'<div class="pcard sub">Nothing done yet.</div>';
  }
  const kinds=[['all','All'],['tests','Tests'],['work','Assignments'],['done','Done']];
  return `<div class="row-head"><h1>Due</h1><span class="sub">Tests, assignments, clinic checks</span><span class="rh-act"><button class="btn" data-add="exam">+ Test</button><button class="btn" data-add="deadline">+ Assignment</button></span></div>
    <div class="stick"><div class="seg" role="group" aria-label="Show">${kinds.map(([k,l])=>`<button aria-pressed="${dueKind===k}" data-dk="${k}">${l}</button>`).join('')}</div>
    ${filterBar('tc',dlClass,COURSES.filter(c=>all.some(i=>i.code===c.code)),dueKind==='done'?null:cnt)}</div>
    ${!sc?`<div class="row-head"><h2>${esc(C[dlClass].name)}</h2><a class="linkbtn" href="#class-${dlClass}">Class page ›</a></div>`:''}
    ${body}
    <div class="sub">Tap a row for details and to change its date. Late work loses 15% a day and isn’t accepted after 3 days.</div>`;
}

/* ---------- Week grid ---------- */
let weekStart=null;
function lanes(bl){bl.sort((a,b)=>a.a-b.a||b.b-a.b);const ends=[];for(const x of bl){let l=ends.findIndex(e=>e<=x.a+1e-6);if(l<0){l=ends.length;ends.push(0)}ends[l]=x.b;x.lane=l}
  for(const x of bl){x.n=1+Math.max(...bl.filter(y=>y.a<x.b&&y.b>x.a).map(y=>y.lane))}return bl}
function viewWeek(){
  const body=weekBody(),end=addDays(weekStart,6);
  const dueList=ITEMS.filter(x=>x.d&&x.d>=iso(weekStart)&&x.d<=iso(end)).sort(byDate);
  return `<div class="row-head"><h1>Week</h1><span class="sub num">${weekMins?`${+(weekMins/60).toFixed(1)} h of class`:'No classes'}</span></div>
    ${body}
    ${dueList.length?`<section class="block"><h2>This week’s tests and deadlines</h2><div class="list">${dueList.map(evRow).join('')}</div></section>`:''}`;
}
let weekMins=0;
function weekBody(){
  if(!weekStart){const t=today0();const first=pd(SESS.filter(s=>s.k==='class')[0].d);weekStart=mondayOf(t<first?first:t)}
  const t=iso(today0()),breaks=new Set(CAL.breaks);
  const days=[];
  for(let i=0;i<7;i++){const d=addDays(weekStart,i),ds=iso(d);
    const ses=sessionsOn(ds),its=ITEMS.filter(x=>x.d===ds);
    if(i>=5&&!ses.length&&!its.length)continue;
    const timed=its.filter(x=>x.s);
    const bl=[...ses.filter(s=>!timed.some(x=>x.code===s.c&&toH(x.s)<toH(s.e)&&(x.e?toH(x.e):toH(x.s)+1)>toH(s.s))).map(s=>({a:toH(s.s),b:toH(s.e),code:s.c,lab:s.x?'Cancelled':fmtShort(s.s,s.e),cls:s.x?'cx':'',room:s.x?null:s.r})),
      ...timed.map(x=>({a:toH(x.s),b:x.e?toH(x.e):toH(x.s)+1,code:x.code,lab:shortT(x)==='Due'?x.title.replace('Assignment: ',''):shortT(x).toUpperCase(),cls:isTest(x)?'exam':'due',tm:fmtShort(x.s,x.e)}))];
    days.push({d,ds,bl:lanes(bl),allday:its.filter(x=>!x.s),brk:breaks.has(ds)});
  }
  let H0=9,H1=17;for(const d of days)for(const x of d.bl){H0=Math.min(H0,Math.floor(x.a));H1=Math.max(H1,Math.ceil(x.b))}
  const PH=34,hgt=(H1-H0)*PH,n=days.length;
  let html=`<div class="wgrid" style="grid-template-columns:34px repeat(${n},minmax(0,1fr));--ph:${PH}px"><div class="hd"></div>`;
  for(const d of days)html+=`<div class="hd ${d.ds===t?'today':''}">${DOW[d.d.getDay()]}<b class="num">${d.d.getDate()}</b></div>`;
  if(days.some(d=>d.allday.length)){html+=`<div class="axis" style="font-size:9px;padding-top:3px">due</div>`;for(const d of days)html+=`<div class="allday">${d.allday.map(x=>`<a class="adl" href="#${isTest(x)?'exams':'deadlines'}" style="--c:${C[x.code].color}">${esc(C[x.code].ab)}: ${esc(x.title.replace('Assignment: ',''))}</a>`).join('')}</div>`}
  html+=`<div class="axis" style="height:${hgt}px">${Array.from({length:H1-H0},(_,i)=>`<span style="top:${i*PH+(i?0:7)}px">${((H0+i)%12)||12}${H0+i<12?'a':'p'}</span>`).join('')}</div>`;
  for(const d of days){
    html+=`<div class="col ${d.ds===t?'today':''} ${d.brk?'brk':''}" style="height:${hgt}px">${d.brk&&!d.bl.length?'<div class="brklabel">Break</div>':''}${d.ds===t?`<div class="nowline" data-h0="${H0}" data-h1="${H1}" data-ph="${PH}" data-day="${t}" hidden></div>`:''}`;
    for(const x of d.bl){const c=C[x.code];const top=(x.a-H0)*PH,h=Math.max((x.b-x.a)*PH-2,16),w=100/x.n;
      html+=`<a class="blk ${x.cls}" href="#class-${x.code}" style="--c:${c.color};top:${top+1}px;height:${h}px;left:calc(${x.lane*w}% + 2px);width:calc(${w}% - 4px)" title="${esc(c.name)}"><b>${esc(x.cls?x.lab:c.ab)}</b>${x.cls?esc(c.ab)+' ':''}<span class="num">${esc(x.cls?(x.tm||''):x.lab)}</span>${x.room?`<br>${esc(x.room)}`:''}</a>`}
    html+=`</div>`;
  }
  html+=`</div>`;
  const end=addDays(weekStart,6);
  let mins=0;for(const d of days)for(const s of sessionsOn(d.ds).filter(s=>!s.x))mins+=(toH(s.e)-toH(s.s))*60;
  weekMins=mins;
  return `<div class="weeknav"><button class="btn" data-wk="-1" aria-label="Previous week">‹</button><div style="text-align:center"><b class="num">${MON[weekStart.getMonth()]} ${weekStart.getDate()} – ${MON[end.getMonth()]} ${end.getDate()}</b><div><button class="linkbtn" data-wk="0">This week</button></div></div><button class="btn" data-wk="1" aria-label="Next week">›</button></div>
    ${html}
    <div class="legend"><span><i style="background:#e6ecfb;border-left:3px solid #2563eb"></i>Class</span><span><i style="background:var(--exam)"></i>Test or exam</span><span><i style="border:1.5px dashed #2563eb"></i>Deadline</span><span>Tap a block to open the class</span></div>`;
}

/* red "now" line in today's column of the week grid; moves every 30 s without redrawing the page */
function nowLines(){const n=new Date(),h=n.getHours()+n.getMinutes()/60,t=iso(today0());
  for(const el of document.querySelectorAll('.wgrid .nowline')){const h0=+el.dataset.h0,h1=+el.dataset.h1;
    if(el.dataset.day!==t||h<h0||h>h1){el.hidden=true;continue}el.hidden=false;el.style.top=((h-h0)*+el.dataset.ph)+'px'}}
setInterval(nowLines,30000);

/* ---------- Readings (per week, with checkmarks) ---------- */
let readWeek=null;
/* each reading is a checklist: one line per chapter (or per handout / PowerPoint) */
const ABBR={CDHO:'CDHO Handbook',IPAC:'IPAC',DW:'D&W',FPI:'FPI',WILK:'Wilkins',BI:'Brand & Isselhard',FEHR:'Fehrenbach',HER:'Herlihy',SAM:'Samaranayake',DL:'Davies & Logan'};
function rowLines(r,id){
  const L=[];
  if(r.custom){const x=r.custom,b=x.bid&&S.books.find(y=>y.id===x.bid),bn=b?b.title:'';
    if(x.chs&&x.chs.length)x.chs.forEach(n=>L.push({k:`${id}:c${n}`,lab:`${bn?bn+' ':''}ch ${n}`,pages:b?chapterPages(b,n):null,est:!!b&&b.kind==='epub',open:b?{cbo:b.id,ch:n}:null,b,range:b?chapterRange(b,n):null}));
    else if(x.p1)L.push({k:`${id}:p`,lab:`${bn?bn+' ':''}pp. ${x.p1}${x.p2?'–'+x.p2:''}`,pages:x.p2?Math.max(1,x.p2-x.p1+1):null,open:b?{cbo:b.id,pg:x.p1}:null,b,range:b?[x.p1,x.p2||x.p1]:null});
    return L;}
  r.s.forEach(([label,key,chs,opt,pg],i)=>{
    if(!key){const m=label.match(/pp?\.?\s*(\d+)\s*[–—-]\s*(\d+)/),pp=label.match(/^PPT\s*(\d+)$/i);L.push({k:`${id}:t${i}`,lab:label,wide:true,pages:m?Math.max(1,+m[2]-+m[1]+1):null,ppt:pp?{code:r.c,n:+pp[1]}:null});return}
    const b=bookFor(key),ab=ABBR[key]||RD_BOOKS[key].n,ep=!!b&&b.kind==='epub';
    if(pg){L.push({k:`${id}:${key}p${pg[0]}`,lab:label,pages:pg[1]-pg[0]+1,open:{rdo:key,pg:pg[0]},b,range:b?[pg[0],pg[1]]:null});return}
    if(!chs.length&&!opt.length){L.push({k:`${id}:${key}`,lab:label.replace(/\s*·.*$/,'')||ab,open:{rdo:key,ch:''}});return}
    chs.forEach(n=>L.push({k:`${id}:${key}${n}`,lab:`${ab} ch ${n}`,pages:b?chapterPages(b,n):null,est:ep,open:{rdo:key,ch:n},b,range:b?chapterRange(b,n):null}));
    opt.forEach(n=>L.push({k:`${id}:${key}${n}`,lab:`${ab} ch ${n}`,opt:true,pages:b?chapterPages(b,n):null,est:ep,open:{rdo:key,ch:n},b,range:b?chapterRange(b,n):null}));
  });
  return L;
}
const lineOn=(id,l)=>!!(P.read[l.k]||P.read[id]);
function rowState(x){
  const L=rowLines(x.r,x.id),req=L.filter(l=>!l.opt);
  const done=req.length?req.every(l=>lineOn(x.id,l)):!!P.read[x.id];
  const left=req.filter(l=>!lineOn(x.id,l)&&l.pages!=null).reduce((a,l)=>{const pr=lineProgress(l.b,l.range);return a+Math.round(l.pages*(1-(pr?pr.pct:0)/100))},0),all=req.filter(l=>l.pages!=null).reduce((a,l)=>a+l.pages,0);
  return {L,req,done,n:req.filter(l=>lineOn(x.id,l)).length,left,all,est:req.some(l=>l.est&&l.pages!=null)};
}
const tickOn=k=>{P.read[k]=Date.now();delete P.tomb.read[k]};
const tickOff=k=>{if(P.read[k]){delete P.read[k];P.tomb.read[k]=Date.now()}};
let ROWS=new Map();
function chapterChips(r){
  if(r.custom){const x=r.custom,b=x.bid&&S.books.find(y=>y.id===x.bid);let out='';
    if(b)out+=`<span class="bk">${esc(b.title)}${x.chs&&x.chs.length?' ch':''}</span>`;
    if(b&&x.chs&&x.chs.length)out+=x.chs.map(n=>`<button class="ch" data-cbo="${esc(b.id)}" data-ch="${esc(n)}" title="Open ${esc(b.title)} at chapter ${esc(n)}">${esc(n)}</button>`).join('');
    if(x.p1)out+=`<span class="tx">pp. ${x.p1}${x.p2?'–'+x.p2:''}</span>${b?`<button class="ch" data-cbo="${esc(b.id)}" data-pg="${x.p1}">Open</button>`:''}`;
    if(x.note)out+=`<span class="tx">${esc(x.note)}</span>`;
    return out;}
  return r.s.map(([label,key,chs,opt])=>{
    if(!key)return `<span class="tx">${esc(label)}</span>`;
    const bk=RD_BOOKS[key],short=label.replace(/\s*ch.*$/i,'').replace(/\s*\(optional.*$/i,'').trim()||bk.n.replace(/\s*\(.*\)/,'');
    const has=!!bookFor(key);
    const btn=(n,o)=>`<button class="ch ${o?'opt':''}" data-rdo="${esc(key)}" data-ch="${esc(n)}" title="${esc(has?`Open ${bk.n} at chapter ${n}`:`Choose your copy of ${bk.n}`)}${o?' (optional)':''}">${esc(n)}${o?'?':''}</button>`;
    return `<span class="bk" title="${esc(bk.n)}">${esc(short)}${chs.length||opt.length?' ch':''}</span>${chs.length?chs.map(n=>btn(n,false)).join(''):`<button class="ch" data-rdo="${esc(key)}" data-ch="">Open</button>`}${opt.map(n=>btn(n,true)).join('')}`;
  }).join('');
}
function viewReadings(){
  if(!readWeek)readWeek=semMonday();
  const a=iso(readWeek),end=addDays(readWeek,6),b=iso(end),brk=isBreakWeek(readWeek);
  const rows=readingsIn(a,b).sort((x,y)=>x.r.d.localeCompare(y.r.d));
  ROWS=new Map(rows.map(x=>[x.id,x]));
  const ST=new Map(rows.map(x=>[x.id,rowState(x)]));
  const done=rows.filter(x=>ST.get(x.id).done).length;
  const pgAll=rows.reduce((a,x)=>a+ST.get(x.id).all,0),pgLeft=rows.reduce((a,x)=>a+ST.get(x.id).left,0);
  const pct=pgAll?Math.round((pgAll-pgLeft)/pgAll*100):rows.length?Math.round(done/rows.length*100):0;
  const tests=ITEMS.filter(i=>i.d&&i.d>=a&&i.d<=b&&isTest(i)).sort(byDate);
  const order=[];for(const x of rows)if(!order.includes(x.r.c))order.push(x.r.c);
  const cards=order.map(code=>{
    const rs=rows.filter(x=>x.r.c===code),c=C[code]||{color:rs[0].r.col,name:rs[0].r.n},n=rs.filter(x=>ST.get(x.id).done).length;
    return `<div class="list rcard" style="--c:${c.color}">
      <div class="rh"><h3>${esc(c.name)}</h3><span class="cnt ${n===rs.length?'all':''}">${n}/${rs.length}</span><a class="linkbtn" href="#class-${code}">Class ›</a></div>
      ${rs.map(({r,id})=>{const st=ST.get(id),ok=st.done;return `<div class="rrow ${ok?'done':''}">
        <button class="cb" role="checkbox" aria-checked="${ok}" aria-label="Mark the whole reading done: ${esc(r.t)}" data-rd="${id}">${CHECK}</button>
        <div class="rb"><span class="when">${r.pre?'READ BEFORE CLASS':'FOR CLASS'} · ${esc(fmtD(r.d).toUpperCase())}${r.e?' · ≈ ESTIMATED':''}</span>
          <span class="rt">${esc(r.t)}</span>
          ${st.L.length?`<div class="lines">${st.L.map(l=>{const on=lineOn(id,l);return `<div class="ln ${on?'on':''} ${l.wide?'wide':''} ${l.opt?'opt':''}">
            <button class="cb" role="checkbox" aria-checked="${on}" aria-label="${esc(l.lab)} done" data-rl="${esc(l.k)}" data-rid="${id}">${CHECK}</button>
            <button class="lt" data-rl="${esc(l.k)}" data-rid="${id}">${esc(l.lab)}${l.opt?' · optional':''}</button>
            ${l.pages!=null?`<span class="lp">${l.est?'≈':''}${l.pages} p</span>`:''}
            ${l.ppt?(()=>{const sl=slidesFor(l.ppt.code,l.ppt.n);return sl.length?sl.map(x=>`<button class="lo sl" data-nbopen="${esc(x.id)}" title="${esc(x.name)}" aria-label="Open the slides: ${esc(x.name)}">${sl.length>1?esc(x.name.replace(/\s*chapter[\s_]*\d+$/i,'')):'Open slides'}</button>`).join(''):'<span class="lp">Not on Canvas yet</span>'})():''}
            ${(()=>{if(!l.open)return '';const pr=on?null:lineProgress(l.b,l.range),cont=pr&&pr.at&&pr.pct<100,pg=cont?pr.at:l.open.pg;
              const attrs=l.open.rdo!==undefined?`data-rdo="${esc(l.open.rdo)}" ${pg?`data-pg="${pg}"`:`data-ch="${esc(l.open.ch)}"`}`:`data-cbo="${esc(l.open.cbo)}" ${pg?`data-pg="${pg}"`:`data-ch="${esc(l.open.ch)}"`}`;
              return `<button class="lo${cont?' cont':''}" ${attrs} aria-label="${cont?'Continue':'Open'} ${esc(l.lab)}">${cont?`Continue p. ${pr.at}`:'Open'}</button>`})()}
            ${(()=>{const pr=on?{pct:100}:lineProgress(l.b,l.range);return pr&&(pr.pct||on)?`<span class="lbar${on?' done':''}" title="${pr.pct}% read"><i style="width:${pr.pct}%"></i></span><span class="lpct">${pr.pct}%</span>`:''})()}</div>`}).join('')}</div>`:''}
          ${st.req.length>1||st.all?`<div class="rmeta">${st.req.length>1?`${st.n}/${st.req.length} done`:''}${st.req.length>1&&st.all?' · ':''}${st.all?`${st.left?`${st.est?'≈ ':''}${st.left} of ${st.all} pages left`:`all ${st.all} pages read`}`:''}</div>`:''}
          ${r.custom&&r.custom.note?`<div class="rmeta">${esc(r.custom.note)}</div>`:''}
          ${r.custom?`<div><button class="linkbtn" data-cedit="${id}">Edit</button></div>`:''}
          ${r.g.length?`<div class="rtags">${r.g.map(g=>`<span class="pill ${/midterm|final/i.test(g)?'bad':'warn'}">${esc(g)}</span>`).join('')}</div>`:''}</div></div>`}).join('')}
      ${RB[code]?`<div class="rfoot">${esc(RB[code])}</div>`:''}</div>`;
  }).join('');
  const wn=brk?null:semWeekNo(readWeek);
  return `<div class="row-head"><h1>Readings</h1><span style="display:flex;gap:10px;align-items:baseline"><span class="sub">${wn?`Week ${wn}`:brk?'Winter break':''}</span><button class="btn" data-add="reading">+ Add</button></span></div>
    <div class="weeknav"><button class="btn" data-rw="-1" aria-label="Previous week">‹</button><div style="text-align:center"><b class="num">${MON[readWeek.getMonth()]} ${readWeek.getDate()} – ${MON[end.getMonth()]} ${end.getDate()}</b><div><button class="linkbtn" data-rw="0">This week</button></div></div><button class="btn" data-rw="1" aria-label="Next week">›</button></div>
    ${rows.length?`<div class="pcard rprog"><div class="top"><b class="num">${done} of ${rows.length} readings done</b><span class="sub num">${pgAll?`${pgLeft} of ~${pgAll} pages left · `:''}${pct}%</span></div><div class="pbar ${done===rows.length?'done':''}"><i style="width:${pct}%"></i></div></div>`:''}
    ${tests.length?`<div class="banner"><b>Tests this week:</b> ${tests.map(i=>`${esc(C[i.code].short)} ${esc(i.title.replace(' exam',''))} (${DOW[pd(i.d).getDay()]})`).join(' · ')}</div>`:''}
    ${brk?'<div class="pcard sub">Winter break. No classes. A good time to catch up on readings for the January exams.</div>':''}
    ${cards||(!brk?'<div class="pcard sub">No readings with chapter numbers this week.</div>':'')}
    <div class="sub">Tick chapters one by one, or tick the big box to finish the whole reading. Open takes you to that chapter in your book. Page counts come from your own copy of each book (≈ = estimated for EPUB books), so they follow your edition. The date is the class where the lesson is taught. Histology says read before class; the others don’t say, so skim before and read properly after. ≈ estimated means the syllabus gives no dates, so the week comes from your schedule.</div>`;
}

/* ---------- Classes, class page, rules ---------- */
const SCALE=[[90,'A+'],[86,'A'],[80,'A-'],[77,'B+'],[73,'B'],[70,'B-'],[0,'F']];
const letter=v=>{const r=SCALE.find(x=>Math.round(v)>=x[0]);return r?r[1]:'F'};
const markOf=id=>P.grades[id]!==undefined&&P.grades[id]!==''?Number(P.grades[id]):CVX.grade[id];
function courseGrade(c){
  const g=c.grading.filter(x=>x.w&&markOf(`${c.code}-${x.k}`)!=null);
  if(!g.length)return null;
  const sw=g.reduce((a,x)=>a+x.w,0),sg=g.reduce((a,x)=>a+x.w*markOf(`${c.code}-${x.k}`),0);
  return {avg:sg/sw,earned:sg/100,doneW:sw};
}
/* ---------- shared class tile + class header (Dec 7: same look in Classes, Notes, Cards) ---------- */
function ctile(code,href,body,side=''){const c=C[code];
  return `<a class="ctile" href="${href}" style="--c:${c?c.color:'#8b8a99'}"><span class="ctn"><b>${esc(c?c.name:'No class')}</b>${side}</span>${body}</a>`}
const CSW=[['class','Info','#class-'],['notes','Notes','#notes-'],['cards','Cards','#cards-']];
function classHead(code,cur,sub='',acts=''){
  const c=C[code],back={class:['#classes','Classes'],notes:['#notes','Notes'],cards:['#cards','Cards']}[cur];
  return `<div class="chead" style="--c:${c?c.color:'#8b8a99'}"><a class="linkbtn" href="${back[0]}">‹ ${back[1]}</a>
    <div class="chtop"><h1>${esc(c?c.name:'No class')}</h1>${c?`<nav class="cswitch" aria-label="This class">${CSW.map(([k,l,h])=>`<a href="${h}${code}" ${k===cur?'aria-current="page"':''}>${l}</a>`).join('')}</nav>`:''}</div>
    ${sub?`<div class="sub chsub">${sub}</div>`:''}${acts?`<div class="chacts">${acts}</div>`:''}</div>`;
}
function viewClasses(){
  return `<h1>Classes</h1>
    ${CV?`<a class="pcard" href="#news" style="display:flex;justify-content:space-between;align-items:center;gap:10px"><div><h3>Announcements</h3><div class="sub">All your classes, from Canvas</div></div>${(()=>{const n=cvAnns().filter(a=>cvNew('n:'+a.id,P.cv.news)).length;return n?`<span class="pill accent num">${n} new</span>`:'<span class="linkbtn">Open ›</span>'})()}</a>`:''}
    <a class="pcard" href="#rules" style="display:flex;justify-content:space-between;align-items:center;gap:10px"><div><h3>Program rules</h3><div class="sub">Passing grade, missed exams, late work, online exams, contacts, handbook checklist</div></div><span class="linkbtn">Open ›</span></a>
    <div class="ctiles">${COURSES.map(c=>{const n=nextClassOf(c.code);const g=courseGrade(c);
      const nx=ITEMS.filter(i=>i.code===c.code&&isTest(i)&&i.d&&i.d>=iso(today0())).sort(byDate)[0];
      return ctile(c.code,'#class-'+c.code,`<span class="ctl">${esc(c.prof)}</span><span class="ctl num">${n?`Next class ${esc(fmtD(n.d))}, ${esc(fmtT(n.s))}`:'No more classes'}</span>${nx?fcTestLine(nx):''}`,
        g?`<span class="pill num ${g.avg>=70?'good':'bad'}">${g.avg.toFixed(1)}%</span>`:c.passFail?'<span class="pill">Pass/fail</span>':'')}).join('')}</div>
    ${cvStatus()}`;
}
function pattern(code){
  const m={};for(const s of SESS.filter(s=>s.c===code&&s.k==='class'&&!s.x)){const k=pd(s.d).getDay()+'|'+s.s+'|'+s.e;m[k]=(m[k]||0)+1}
  return Object.entries(m).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,4).map(([k,n])=>{const[d,s,e]=k.split('|');return `${DOW[d]} ${fmtR(s,e)} (${n}×)`});
}
function viewClass(code){
  const c=C[code];if(!c)return viewClasses();
  const cls=SESS.filter(s=>s.c===code&&s.k==='class'&&!s.x),first=cls[0],last=cls[cls.length-1];
  const g=courseGrade(c),totalW=c.grading.reduce((a,x)=>a+(x.w||0),0);
  let need='';
  if(g&&totalW){const remW=totalW-g.doneW;if(remW>0){const req=(PASS*totalW/100-g.earned)/remW*100;need=req<=0?`You’ve already secured ${PASS}%.`:req>100?`${PASS}% is out of reach. Talk to your prof.`:`To finish at ${PASS}%, average <b class="num">${req.toFixed(1)}%</b> on the remaining ${remW}%.`}else need=`Final mark: ${g.avg.toFixed(1)}%`}
  const gradeTable=c.passFail?`<div class="pcard sub">Pass or fail, so there’s nothing to calculate. Track your clinic checks in Deadlines.</div>`:
   `<div class="pcard" style="display:flex;flex-direction:column;gap:12px">
     <div style="overflow-x:auto"><table class="gt"><thead><tr><th>Item</th><th class="w">Weight</th><th class="g">Your mark</th></tr></thead><tbody>
     ${c.grading.filter(x=>x.type!=='event'||x.w).map(x=>{const id=`${c.code}-${x.k}`;return `<tr><td>${esc(x.label)}</td><td class="w num">${x.w==null?'?':x.w+'%'}</td><td class="g"><input inputmode="decimal" type="number" min="0" max="100" step="0.1" id="g-${id}" data-grade="${id}" value="${P.grades[id]??''}" placeholder="${CVX.grade[id]!=null?CVX.grade[id]:'%'}" aria-label="Mark for ${esc(x.label)}" ${x.w==null?'disabled':''}></td></tr>`}).join('')}
     </tbody></table></div>
     ${c.grading.some(x=>CVX.grade[`${c.code}-${x.k}`]!=null)?'<div class="sub">Grey marks come from Canvas. Type your own to replace one.</div>':''}
     ${c.grading.some(x=>x.w==null&&x.type!=='event')?'<div class="sub">Weights unknown until you get the course outline.</div>':''}
     <div class="gsum"><div class="stat"><b class="num">${g?g.avg.toFixed(1)+'%':'–'}${g?` <span class="pill ${g.avg>=70?'good':'bad'}">${letter(g.avg)}</span>`:''}</b><span>Current average (on ${g?g.doneW:0}% graded)</span></div>
     <div class="stat"><b class="num">${g?g.earned.toFixed(1):'–'}<small style="font-size:13px"> / ${totalW||'?'}</small></b><span>Points earned so far</span></div></div>
     ${need?`<div class="sub">${need}</div>`:''}
     <div class="sub">You need <b>70%</b> overall to pass every theory course. <a class="linkbtn" href="#rules">Grade scale</a></div></div>`;
  const its=ITEMS.filter(i=>i.code===code&&i.type!=='event').sort(byDate);
  return `${classHead(code,'class',`${c.code}${c.passFail?' · pass/fail':''}`)}
    <div class="dhead" style="--c:${c.color}">
      <dl class="kv"><dt>Prof</dt><dd>${esc(c.prof)}</dd>
      ${c.email?`<dt>Email</dt><dd><span class="num">${esc(c.email)}</span><button class="copy" data-copy="${esc(c.email)}">Copy</button></dd>`:''}
      ${c.office?`<dt>Office</dt><dd class="num">${esc(c.office)}</dd>`:''}
      <dt>Where</dt><dd>${esc(c.where)}</dd>
      <dt>Schedule</dt><dd class="num">${pattern(code).map(esc).join('<br>')||'–'}${first?`<br><span class="sub">${esc(fmtD(first.d))} to ${esc(fmtD(last.d))}</span>`:''}</dd>
      ${c.cite?`<dt>Citations</dt><dd>${esc(c.cite)} <span class="sub">(prof may say otherwise)</span></dd>`:''}
      <dt>Books</dt><dd>${c.books.map(esc).join('<br>')}</dd></dl></div>
    ${c.missing.length||c.notes.length?`<section class="block"><h2>Heads-up</h2><div class="list">
      ${c.notes.map(([k,t])=>`<div class="note ${k}"><span class="ic">${k==='conf'?'!':'i'}</span><div>${esc(t)}</div></div>`).join('')}
      ${c.missing.map(m=>`<div class="note miss"><span class="ic">?</span><div><b>Missing:</b> ${esc(m)}</div></div>`).join('')}</div></section>`:''}
    <section class="block"><div class="row-head"><h2>Tests and deadlines</h2><span style="display:flex;gap:12px"><button class="linkbtn" data-add="exam" data-code="${code}">+ Test</button><button class="linkbtn" data-add="deadline" data-code="${code}">+ Deadline</button></span></div><div class="list">${its.map(i=>isDeadline(i)?itemRow(i,{showClass:false}):(i.d&&editing!==i.id?evRow(i):itemRow(i,{check:false,showClass:false}))).join('')}</div></section>
    <section class="block"><h2>${c.passFail?'Skills':'Grades'}</h2>${gradeTable}</section>
    ${cvClassBlock(code)}
    ${classNotesBlock(code)}
    <section class="block"><h2>Topics and readings</h2><div class="sub">${esc(c.lessonNote||'')}</div><div class="list">
      ${c.lessons.map(l=>`<div class="lesson"><div class="t">${esc(l.t)}</div>${l.r?`<div class="r">${esc(l.r)}</div>`:''}${l.on&&l.on.length?`<div class="tags">${l.on.map(k=>{const gi=c.grading.find(x=>x.k===k);return gi?`<span class="pill ${gi.type==='test'?'warn':'bad'}">${esc(gi.label.replace(' exam',''))}</span>`:''}).join(' ')}</div>`:''}</div>`).join('')}
    </div></section>`;
}
function prepRow(p){const done=!!P.done[p.id];return `<div class="todo ${done?'done':''}"><button class="cb" role="checkbox" aria-checked="${done}" aria-label="${esc(p.t)}" data-done="${p.id}">${CHECK}</button><div class="body"><div class="t">${esc(p.t)}</div><div class="line2">${esc(p.d)}</div>${p.url?`<div class="line2"><a class="linkbtn" href="${p.url}" target="_blank" rel="noopener">Download link from the handbook ›</a></div>`:''}</div></div>`}
function viewRules(){
  return `<div><a class="linkbtn" href="#classes">‹ Classes</a></div><h1>Program rules</h1><div class="sub">From the Dental Hygiene Student Handbook, 2026/2027.</div>
  ${RULES.map(([hd,arr],i)=>`<details class="fold" ${i<2?'open':''}><summary>${esc(hd)}</summary><div class="inner"><ul style="margin:0;padding:8px 12px 10px 28px;display:flex;flex-direction:column;gap:5px;font-size:12.5px">${arr.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div></details>`).join('')}
  <details class="fold"><summary><span>Handbook checklist <span class="pill ${PREP.every(p=>P.done[p.id])?'good':''}">${PREP.filter(p=>P.done[p.id]).length}/${PREP.length}</span></span></summary><div class="inner">${PREP.map(prepRow).join('')}</div></details>
  <section class="block"><h2>Grade scale</h2><div class="pcard" style="overflow-x:auto"><table class="gt"><thead><tr><th>Mark</th><th>Letter</th><th class="w">GPA</th></tr></thead><tbody>
   ${[['90–100','A+','4.0'],['86–89','A','4.0'],['80–85','A-','3.7'],['77–79','B+','3.3'],['73–76','B','3.0'],['70–72','B-','2.7'],['69 or below','F','0.0']].map(r=>`<tr><td class="num">${r[0]}</td><td>${r[1]}</td><td class="w num">${r[2]}</td></tr>`).join('')}</tbody></table></div></section>
  <section class="block"><h2>Who to contact</h2><div class="pcard"><dl class="kv">${CONTACTS.map(c=>`<dt>${esc(c[0])}</dt><dd>${esc(c[1])}<br><span class="num">${esc(c[2])}</span><button class="copy" data-copy="${esc(c[2])}">Copy</button></dd>`).join('')}</dl></div></section>
  <section class="block"><h2>Citation styles</h2><div class="pcard sub">APA 7: English, Psychology, Professionalism.<br>AMA 11: Dental Anatomy, A&amp;P, Microbiology, Infection Control, Histology, Theory I.<br>Each instructor confirms which one they want.</div></section>`;
}

/* ---------- add / edit your own items ---------- */
const uidc=p=>p+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const classOpts=sel=>COURSES.map(c=>`<option value="${c.code}" ${c.code===sel?'selected':''}>${esc(c.name)}</option>`).join('');
function sheetForm(title,inner,onSave,onDelete){
  const el=document.createElement('form');el.className='cform';
  el.innerHTML=`<h3>${esc(title)}</h3>${inner}<div class="row end" style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap">${onDelete?'<button type="button" class="btn danger" data-x="del" style="margin-right:auto">Delete</button>':''}<button type="button" class="btn" data-x="cancel">Cancel</button><button type="submit" class="btn primary">Save</button></div>`;
  el.addEventListener('click',e=>{const b=e.target.closest('[data-x]');if(!b)return;if(b.dataset.x==='cancel')closeSheet();else if(b.dataset.x==='del'&&confirm('Delete this?')){onDelete();closeSheet()}});
  el.addEventListener('submit',e=>{e.preventDefault();const f=Object.fromEntries(new FormData(el));if(onSave(f,el)!==false)closeSheet()});
  openSheet(el);
  const first=el.querySelector('input[name=t]');if(first)setTimeout(()=>first.focus(),50);
}
function itemForm(kind,ex,code){
  const x=ex||{type:kind==='exam'?'test':'assignment',code:code||(dlClass!=='all'?dlClass:'')};
  const types=kind==='exam'?[['test','Test or quiz'],['midterm','Midterm'],['final','Final exam']]:[['assignment','Assignment or deadline'],['skill','Clinic check']];
  sheetForm(ex?'Edit':(kind==='exam'?'Add a test or exam':'Add a deadline'),`
    <label>Class<select name="code" required>${classOpts(x.code)}</select></label>
    <label>What<input name="t" type="text" required maxlength="120" value="${esc(x.title||'')}" placeholder="${kind==='exam'?'Quiz 3':'Case study'}"></label>
    <div class="two"><label>Type<select name="type">${types.map(([v,l])=>`<option value="${v}" ${x.type===v?'selected':''}>${l}</option>`).join('')}</select></label>
    <label>Weight %<input name="w" type="number" min="0" max="100" step="0.5" inputmode="decimal" value="${x.w??''}"></label></div>
    <div class="three"><label>${kind==='exam'?'Date':'Due'}<input name="d" type="date" required value="${x.d||''}"></label>
    <label>${kind==='exam'?'Start':'Time'}<input name="s" type="time" value="${x.s||''}"></label>
    ${kind==='exam'?`<label>End<input name="e" type="time" value="${x.e||''}"></label>`:''}</div>
    <label>Notes<textarea name="note" maxlength="600" placeholder="${kind==='exam'?'Topics, chapters, format':'How to hand it in, what to include'}">${esc(x.note||'')}</textarea></label>`,
    f=>{const v={id:x.id||uidc('u'),code:f.code,title:f.t.trim(),type:f.type,w:f.w===''?null:Math.max(0,Math.min(100,+f.w)),d:f.d,s:f.s||null,e:f.e||null,note:(f.note||'').trim()};
      if(!v.title||!v.d)return false;
      P.custom.items=[...P.custom.items.filter(y=>y.id!==v.id),v];save();rebuild();render();toast(ex?'Saved':'Added',1800)},
    ex?()=>{P.custom.items=P.custom.items.filter(y=>y.id!==x.id);delete P.done[x.id];save();rebuild();render();toast('Deleted',1800)}:null);
}
function readingForm(ex){
  const x=ex||{d:iso(today0()<readWeek?readWeek:today0())};
  const books=S.books||[];
  sheetForm(ex?'Edit reading':'Add a reading',`
    <label>Class<select name="c" required>${classOpts(x.c)}</select></label>
    <label>What to read<input name="t" type="text" required maxlength="140" value="${esc(x.t||'')}" placeholder="Periodontal probing"></label>
    <div class="two"><label>For class on<input name="d" type="date" required value="${x.d||''}"></label>
    <label class="chk"><input name="pre" type="checkbox" ${x.pre?'checked':''}> Read before class</label></div>
    <label>Book<select name="bid"><option value="">No book / other (PowerPoint, handout…)</option>${books.map(b=>`<option value="${esc(b.id)}" ${b.id===x.bid?'selected':''}>${esc(b.title)}</option>`).join('')}</select></label>
    <label>Chapters<input name="chs" type="text" value="${esc((x.chs||[]).join(', '))}" placeholder="e.g. 12, 14–16"></label>
    <div class="two"><label>Or pages from<input name="p1" type="number" min="1" inputmode="numeric" value="${x.p1||''}"></label><label>to<input name="p2" type="number" min="1" inputmode="numeric" value="${x.p2||''}"></label></div>
    <label>Notes<input name="note" type="text" maxlength="200" value="${esc(x.note||'')}" placeholder="PPT 4 on Canvas"></label>`,
    f=>{const chs=[];for(const part of (f.chs||'').split(/[,;\s]+/).filter(Boolean)){const m=part.match(/^(\d+)[–—-](\d+)$/);if(m){for(let k=+m[1];k<=+m[2]&&chs.length<60;k++)chs.push(k)}else if(/^\d+$/.test(part))chs.push(+part)}
      const v={id:x.id||uidc('ru'),c:f.c,t:f.t.trim(),d:f.d,pre:!!f.pre,bid:f.bid||null,chs,p1:f.p1?+f.p1:null,p2:f.p2?+f.p2:null,note:(f.note||'').trim()};
      if(!v.t||!v.d)return false;
      P.custom.readings=[...P.custom.readings.filter(y=>y.id!==v.id),v];readWeek=mondayOf(pd(v.d));save();render();toast(ex?'Saved':'Reading added',1800)},
    ex?()=>{P.custom.readings=P.custom.readings.filter(y=>y.id!==x.id);delete P.read[x.id];save();render();toast('Deleted',1800)}:null);
}
async function openOwnBook(bid,ch,pg){
  const b=S.books.find(y=>y.id===bid);if(!b){toast('That book isn\u2019t on your shelf anymore.');return}
  await openBook(b.id);S.backToReadings=true;
  setTimeout(()=>{if(pg)goto(+pg);else if(ch)rdJump(ch)},200);
}

/* ---------- router ---------- */
const TABS=['today','due','cards','readings','classes','notes','library'];
function route(){let r=(location.hash||'#today').slice(1);if(r==='todo'||r==='deadlines'||r==='exams')r='due';return r||'today'}
function render(){
  {const raw=(location.hash||'').slice(1);if(raw==='exams'||raw==='deadlines'||raw==='todo'){dueKind=raw==='exams'?'tests':'work';history.replaceState(null,'','#due')}}
  const r=route();
  let tab=r.startsWith('class-')||r==='rules'||r==='news'?'classes':r.startsWith('notes')||r.startsWith('nb-')?'notes':r.startsWith('cards-')?'cards':r==='week'?'today':r;
  if(r.startsWith('nb-')){if(!NBV||NBV.id!==r.slice(3)){const from=lastRoute&&!lastRoute.startsWith('nb-')?'#'+lastRoute:'#notes';openNotebook(r.slice(3)).then(()=>{if(NBV)NBV.from=from})}}
  else if(NBV)closeNotebook(true);
  if(!TABS.includes(tab))tab='today';
  $$('#appNav a').forEach(a=>{if(a.dataset.tab===tab)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});
  const t=iso(today0()),h7=iso(addDays(today0(),7));
  const urgent=ITEMS.filter(i=>isDeadline(i)&&!isDone(i)&&i.d&&i.d>=t&&i.d<=h7).length;
  const b=$('#dlBadge');if(b){b.hidden=!urgent;b.textContent=urgent}fcBadge();
  const lib=tab==='library';
  $('#libView').hidden=!lib;$('#planView').hidden=lib;
  if(lib)return;
  const html=r.startsWith('cards-')?viewCards(r.slice(6)):tab==='notes'?viewNotes(r.startsWith('notes-')?r.slice(6):null):r.startsWith('class-')?viewClass(r.slice(6)):r==='rules'?viewRules():r==='news'?viewNews():r==='week'?viewWeek():({cards:()=>viewCards(),today:viewToday,due:viewDue,week:viewWeek,readings:viewReadings,classes:viewClasses}[tab])();
  const v=$('#pv');
  const active=document.activeElement,aid=active&&active.id,sel=active&&active.selectionStart;
  v.innerHTML=html;nowLines();
  if(aid&&v.contains(document.getElementById(aid))){const el=document.getElementById(aid);el.focus();try{if(sel!=null)el.setSelectionRange(sel,sel)}catch(e){}}
}
window.planRender=render;
let lastRoute=null;
window.addEventListener('hashchange',()=>{editing=null;render();if(route()!==lastRoute)window.scrollTo(0,0);lastRoute=route()});

const pv=$('#pv');
pv.addEventListener('click',e=>{
  const t=e.target.closest('[data-rl],[data-add],[data-iedit],[data-cedit],[data-cbo],[data-done],[data-rd],[data-rdo],[data-cday],[data-edit],[data-cancel],[data-clear],[data-dk],[data-tc],[data-rw],[data-wk],[data-copy],[data-cmode],[data-cnav],[data-cvsync],[data-cvseen],[data-cvdis],[data-nf]');
  if(!t)return;
  if(t.closest('summary')&&(t.hasAttribute('data-done')))e.preventDefault();   // ticking a Due row doesn't open it
  const d=t.dataset;
  if(d.rl){const id=d.rid,x=ROWS.get(id);if(!x)return;const st=rowState(x),l=st.L.find(y=>y.k===d.rl);if(!l)return;
    if(lineOn(id,l)){if(P.read[id]){st.req.forEach(y=>{if(y.k!==l.k)tickOn(y.k)});tickOff(id)}tickOff(l.k)}
    else{tickOn(l.k)}
    save();render();return}
  if(d.add){if(d.add==='reading')readingForm();else itemForm(d.add,null,d.code)}
  else if(d.iedit){const x=P.custom.items.find(y=>y.id===d.iedit);if(x)itemForm(isTest(x)?'exam':'deadline',x)}
  else if(d.cedit){const x=P.custom.readings.find(y=>y.id===d.cedit);if(x)readingForm(x)}
  else if(d.cbo){openOwnBook(d.cbo,d.ch?+d.ch:null,d.pg)}
  else if(d.done&&!P.done[d.done]&&ITEMS.some(i=>i.id===d.done&&cvDone(i.cv))){toast('Canvas shows this as handed in.',2200)}
  else if(d.done){const id=d.done;if(P.done[id]){delete P.done[id];P.tomb.done[id]=Date.now()}else{P.done[id]=Date.now();delete P.tomb.done[id]}save();render();toast(P.done[id]?'Marked done':'Moved back to to do',1800)}
  else if(d.rd){const id=d.rd,x=ROWS.get(id);const st=x?rowState(x):{done:!!P.read[id],L:[]};if(st.done){tickOff(id);st.L.forEach(l=>tickOff(l.k))}else{tickOn(id);st.L.filter(l=>!l.opt).forEach(l=>tickOn(l.k))}save();render()}
  else if(d.rdo!==undefined&&d.pg){const b=bookFor(d.rdo);if(b)openOwnBook(b.id,null,+d.pg);else rdPick(d.rdo,null)}
  else if(d.rdo!==undefined){rdOpen(d.rdo,d.ch?(isNaN(+d.ch)?d.ch:+d.ch):null)}
  else if(d.cday){calSel=d.cday;render()}
  else if(d.cmode){calMode=d.cmode;try{localStorage.setItem('cs-calmode',calMode)}catch(e){}if(calMode==='month'){const s=pd(calSel);calMonth=new Date(s.getFullYear(),s.getMonth(),1)}render()}
  else if(d.cnav){const n=+d.cnav;if(calMode==='month'){const t=today0();calMonth=n===0?new Date(t.getFullYear(),t.getMonth(),1):new Date(calMonth.getFullYear(),calMonth.getMonth()+n,1)}else calOff=n===0?0:calOff+n;if(n===0)calSel=iso(today0());render()}
  else if(d.edit){editing=d.edit;render();const el=document.getElementById('f-d-'+editing);if(el)el.focus()}
  else if(t.hasAttribute('data-cancel')){editing=null;render()}
  else if(d.clear){const id=d.clear;editing=null;delete P.dates[id];save();rebuild();render();toast('Date removed',1800)}
  else if(d.dk){dueKind=d.dk;editing=null;render()}
  else if(d.tc){dlClass=d.tc;editing=null;render();window.scrollTo({top:0})}
  else if(d.rw){const n=+d.rw;readWeek=n===0?semMonday():addDays(readWeek,7*n);render();window.scrollTo({top:0})}
  
  else if(d.wk){const n=+d.wk;weekStart=n===0?mondayOf(today0()):addDays(weekStart,7*n);render()}
  else if(t.hasAttribute('data-cvsync')){t.disabled=true;t.textContent='Syncing…';fetch('/api/canvas/sync',{method:'POST'}).then(r=>r.json()).then(j=>{toast(j.ok?'Canvas synced':'Canvas sync failed: '+(j.error||''),3000);render()},()=>{toast('Couldn’t reach the server');render()})}
  else if(t.hasAttribute('data-cvseen')){P.cv.seen=new Date().toISOString();for(const c of (CV&&CV.changes||[]))P.cv.dis[`${c.cid}/${c.id}/${c.at}`]=1;save();render()}
  else if(d.cvdis){P.cv.dis[d.cvdis]=1;save();render()}
  else if(d.nf){newsFilter=d.nf;render()}
  else if(d.copy){const v=d.copy;navigator.clipboard?.writeText(v).then(()=>toast('Email copied',1800),()=>toast(v))}
});
pv.addEventListener('click',e=>{
  const t=e.target.closest('[data-tuclass],[data-tuchat],[data-xpl],[data-nbopen],[data-nbwait],[data-nbnew],[data-nbpdf],[data-nbseenall],[data-nf2]');if(!t)return;const d=t.dataset;
  if(d.tuclass)tutorOpen({code:d.tuclass});
  else if(d.tuchat)tutorOpen({id:d.tuchat});
  else if(d.xpl){e.preventDefault();openXpl(d.xpl)}
  else if(d.nbopen){if(d.pg){NBJUMP={id:d.nbopen,k:'p'+d.pg};if(NBV&&NBV.id===d.nbopen){nbJumpTo('p'+d.pg);NBJUMP=null}}location.hash='#nb-'+d.nbopen}
  else if(d.nbwait)toast(d.nbwait==='pdf'?'Still downloading from Canvas. Try again in a minute.':'PowerPoint and Word files will open once that support is added (next step).',3200);
  else if(d.nbnew)newNotebook(d.nbnew);
  else if(d.nbpdf){nbFile.dataset.code=d.nbpdf;nbFile.click()}
  else if(t.hasAttribute('data-nbseenall'))markSeen({all:new Date().toISOString()});
  else if(d.nf2){notesFilter=d.nf2;if(route()!=='notes')location.hash='#notes';else render();window.scrollTo({top:0})}
});
pv.addEventListener('submit',e=>{
  const f=e.target.closest('[data-form]');if(!f)return;e.preventDefault();
  const id=f.dataset.form,dv=$('#f-d-'+id).value;if(!dv)return;
  P.dates[id]={d:dv,s:$('#f-s-'+id).value||null,e:$('#f-e-'+id).value||null,note:$('#f-n-'+id).value.trim()};
  editing=null;save();rebuild();render();toast('Date saved',1800);
});
pv.addEventListener('change',e=>{
  const g=e.target.closest('[data-grade]');
  if(g){const v=g.value.trim();if(v==='')delete P.grades[g.dataset.grade];else P.grades[g.dataset.grade]=Math.max(0,Math.min(100,Number(v)));save();render()}
});

loadLocal();rebuild();render();lastRoute=route();
{const go=()=>{if(S.uid||S.offline){window.planStoreReady();return true}return false};if(!go()){const iv=setInterval(()=>{if(go())clearInterval(iv)},150)}}
}
