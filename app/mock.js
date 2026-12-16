/* ---------- Mock exams in the Cards tab (data: mock-data.js) ----------
   One question at a time: tap an answer → right/wrong + why → Next. End: score, missed questions, "Retry missed".
   "Pick all that apply": a question with m:N has its N right options FIRST; tap to tick, then Check (all and only those = right).
   In-progress run: localStorage `cs-mock-v1` (per device). Finished scores: doc data/users/<uid>/mock {hist:{examId:[…]}} (all devices). */
const MKL='cs-mock-v1';
let MK=null,MKH={},mkF=false;   // MK = the run on screen; MKH = finished attempts per exam
const mkLoad=()=>{try{return JSON.parse(localStorage.getItem(MKL)||'{}')}catch(e){return{}}};
const mkSave=()=>{try{const all=mkLoad();if(MK&&!MK.done)all[MK.id]=MK;else if(MK)delete all[MK.id];localStorage.setItem(MKL,JSON.stringify(all))}catch(e){}};
const mkAll=()=>[...(typeof MOCKS!=='undefined'?MOCKS:[]),...(typeof aiMocks==='function'?aiMocks():[])];
const mkExam=id=>mkAll().find(x=>x.id===id);
const mkShuf=a=>{a=a.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
const mkRef=()=>S.db&&S.uid?S.db.doc(`data/users/${S.uid}/mock`):null;
function mkFetch(){const r=mkRef();if(!r||mkF)return;mkF=true;r.get().then(s=>{if(s.exists){MKH=(s.data()||{}).hist||{};if(route().startsWith('cards')&&!MK)render()}}).catch(()=>{})}
function mkSection(code){
  const ALL=mkAll().filter(x=>code==null||x.code===code);
  if(!ALL.length)return code&&typeof aiSection==='function'?`<section class="block"><h2>Mock exams</h2><div class="pcard sub">No mock exams for this class yet. ${typeof aiReady==='function'&&aiReady()?`<button class="linkbtn" data-aimock="${code}">Make one with Claude</button>`:''}</div></section>`:'';
  mkFetch();const run=mkLoad();
  return `<section class="block"><h2>Mock exams</h2><div class="list">${ALL.map(x=>{
    const h=MKH[x.id]||[],last=h[h.length-1],best=h.length?Math.max(...h.filter(a=>a.full).map(a=>a.pct),0):null,r=run[x.id];
    const info=r?`In progress · question ${Math.min(r.i+1,r.order.length)} of ${r.order.length}`:last?`Last: ${last.pct}%${best!=null&&h.some(a=>a.full)?` · best: ${best}%`:''} · ${h.length} attempt${h.length===1?'':'s'}`:`${x.qs.length} questions · not done yet`;
    const miss=last&&last.miss&&last.miss.length;
    return `<div class="fcrow mkrow">${code==null?fcChip(x.code):""}<div class="fcrn"><b>${esc(x.title)}</b><span class="sub">${esc(x.sub)}</span><span class="sub num">${info}</span></div>
      ${miss&&!r?`<button class="btn ghost" data-mkgo="${x.id}" data-mkmiss>Retry ${last.miss.length} missed</button>`:''}
      <button class="btn primary" data-mkgo="${x.id}">${r?'Continue':last?'Start again':'Start'}</button></div>`}).join('')}</div></section>`;
}
function mkStart(id,onlyMissed){
  const x=mkExam(id);if(!x)return;
  const run=mkLoad()[id];
  if(run&&!onlyMissed&&run.order.length&&run.n===x.qs.length)MK=run;
  else{
    let idx=x.qs.map((_,i)=>i);
    if(onlyMissed){const h=MKH[id]||[],last=h[h.length-1];idx=(last&&last.miss||[]).filter(i=>i<x.qs.length);if(!idx.length)return}
    const order=mkShuf(idx);
    MK={id,n:x.qs.length,full:!onlyMissed,order,opt:Object.fromEntries(order.map(i=>[i,mkShuf(x.qs[i].o.map((_,k)=>k))])),i:0,ans:{},t0:Date.now()};
  }
  let el=$('#mkx');if(!el){el=document.createElement('section');el.id='mkx';el.setAttribute('role','dialog');el.setAttribute('aria-label','Mock exam');document.body.appendChild(el);el.addEventListener('click',mkClick)}
  el.hidden=false;document.body.classList.add('fcopen');mkSave();mkRender();
}
const mkM=q=>q.m>1?q.m:0;   // multi-answer count (0 = one answer)
const mkRight=(q,k)=>k<(mkM(q)||1);
function mkScore(){let ok=0;const miss=[];for(const i of MK.order){if(MK.ans[i]===0)ok++;else miss.push(i)}return{ok,miss,pct:Math.round(ok/MK.order.length*100)}}
function mkRender(){
  const el=$('#mkx');if(!el||!MK)return;const x=mkExam(MK.id),N=MK.order.length;
  const top=`<div class="fctop"><button class="btn ghost" data-mkx="close" aria-label="Close">✕</button><div class="fcttl"><b>${esc(x.title)}${MK.full?'':' · missed only'}</b><span class="num">${MK.done?'Results':`Question ${MK.i+1} of ${N}`}</span></div><span class="num mksc">${Object.values(MK.ans).filter(v=>v===0).length} ✓</span></div>`;
  if(MK.done){
    const s=mkScore(),pass=s.pct>=70,mins=Math.max(1,Math.round((Date.now()-MK.t0)/6e4));
    el.innerHTML=top+`<div class="fcbody"><div class="mkres ${pass?'ok':'no'}"><div class="big num">${s.pct}%</div><div class="num">${s.ok} of ${N} right · ${mins} min</div><div class="sub">${pass?'Above the 70% pass mark.':'Below the 70% pass mark: go over the ones below, then retry them.'}</div></div>
      ${s.miss.length?`<h3 class="mkh">To review (${s.miss.length})</h3>${s.miss.map(i=>{const q=x.qs[i],mine=MK.ans[i];return `<div class="mkrev"><div class="mkq"><span class="pill">${esc(q.l)}</span> ${esc(q.q)}</div>${mkM(q)?`${MK.pick&&MK.pick[i]?`<div class="mkbad">✗ You: ${MK.pick[i].map(k=>esc(q.o[k])).join(' · ')||'nothing'}</div>`:''}<div class="mkgood">✓ ${q.o.slice(0,mkM(q)).map(esc).join(' · ')}</div>`:`${mine!=null&&mine!==0?`<div class="mkbad">✗ You: ${esc(q.o[mine])}</div>`:''}<div class="mkgood">✓ ${esc(q.o[0])}</div>`}<div class="mkwhy">${esc(q.w)}</div></div>`}).join('')}`:'<p class="sub">Perfect score. Nothing to review.</p>'}</div>
      <div class="fcbar mkbar">${s.miss.length?`<button class="btn primary" data-mkx="missed">Retry ${s.miss.length} missed</button>`:''}<button class="btn" data-mkx="again">Start again</button><button class="btn ghost" data-mkx="close">Close</button></div>`;
    return;
  }
  const qi=MK.order[MK.i],q=x.qs[qi],a=MK.ans[qi],got=a!=null,mm=mkM(q),sel=(MK.sel&&MK.sel[qi])||[],pk=(MK.pick&&MK.pick[qi])||[];
  const cls=k=>!got?(mm&&sel.includes(k)?'on':''):mm?(mkRight(q,k)?(pk.includes(k)?'right':'right miss'):pk.includes(k)?'wrong':'dim'):(k===0?'right':k===a?'wrong':'dim');
  el.innerHTML=top+`<div class="fcbody"><div class="fcmeta">${fcChip(x.code)}<span class="pill">${esc(q.l)}</span></div>
    <div class="mkq big">${esc(q.q)}</div>${mm&&!got?'<div class="sub mkall">Pick all that apply, then Check.</div>':''}${q.img?`<img class="mkimg" src="${esc(q.img)}" alt="">`:''}
    <div class="mkopts">${MK.opt[qi].map((k,j)=>`<button class="mko ${cls(k)}" data-mko="${k}" ${got?'disabled':''}><span class="mkl">${mm?(got?(mkRight(q,k)?'✓':'·'):(sel.includes(k)?'✓':j+1)):'ABCDE'[j]}</span><span>${esc(q.o[k])}</span></button>`).join('')}</div>
    ${got?`<div class="mkwhy ${a===0?'ok':'no'}"><b>${a===0?'Right!':'Not quite.'}</b> ${esc(q.w)}</div>`:''}</div>
    <div class="fcbar mkbar">${MK.i?`<button class="btn" data-mkx="prev">Back</button>`:''}${mm&&!got?`<button class="btn primary" data-mkx="check" ${sel.length?'':'disabled'}>Check</button>`:''}<button class="btn primary" data-mkx="next" ${got?'':'disabled'} ${mm&&!got?'hidden':''}>${MK.i+1<N?'Next':'See results'}</button></div>`;
  el.querySelector('.fcbody').scrollTop=0;
}
function mkPick(k){const qi=MK.order[MK.i];if(MK.done||MK.ans[qi]!=null)return;
  const q=mkExam(MK.id).qs[qi];
  if(mkM(q)){MK.sel=MK.sel||{};const s=MK.sel[qi]=MK.sel[qi]||[];const i=s.indexOf(k);if(i<0)s.push(k);else s.splice(i,1);mkSave();mkRender();return}
  MK.ans[qi]=k;mkSave();mkRender()}
function mkCheck(){const qi=MK.order[MK.i];if(MK.done||MK.ans[qi]!=null)return;const q=mkExam(MK.id).qs[qi],s=((MK.sel||{})[qi]||[]).slice().sort((a,b)=>a-b);if(!s.length)return;
  MK.pick=MK.pick||{};MK.pick[qi]=s;const m=mkM(q);MK.ans[qi]=s.length===m&&s.every((k,i)=>k===i)?0:1;mkSave();mkRender()}
function mkNext(){
  if(MK.ans[MK.order[MK.i]]==null)return;
  if(MK.i+1<MK.order.length){MK.i++;mkSave();mkRender();return}
  MK.done=true;const s=mkScore();
  const rec={t:Date.now(),pct:s.pct,ok:s.ok,n:MK.order.length,full:MK.full,miss:s.miss};
  (MKH[MK.id]=MKH[MK.id]||[]).push(rec);if(MKH[MK.id].length>30)MKH[MK.id]=MKH[MK.id].slice(-30);
  const r=mkRef();if(r)r.set({hist:MKH}).catch(()=>toast('Score saved on this device only (offline).',2200));
  mkSave();mkRender();
}
function mkClose(){const el=$('#mkx');if(el)el.hidden=true;document.body.classList.remove('fcopen');MK=null;render()}
function mkClick(e){
  const t=e.target.closest('[data-mko],[data-mkx]');if(!t||!MK)return;const d=t.dataset;
  if(d.mko!=null)mkPick(+d.mko);
  else if(d.mkx==='next')mkNext();
  else if(d.mkx==='check')mkCheck();
  else if(d.mkx==='prev'){if(MK.i){MK.i--;mkSave();mkRender()}}
  else if(d.mkx==='close')mkClose();
  else if(d.mkx==='missed'){const id=MK.id;MK=null;mkStart(id,true)}
  else if(d.mkx==='again'){const id=MK.id;MK=null;const all=mkLoad();delete all[id];try{localStorage.setItem(MKL,JSON.stringify(all))}catch(e){}mkStart(id)}
}
document.addEventListener('keydown',e=>{
  if(!MK||$('#mkx').hidden||e.target.matches('input,textarea,select'))return;
  if(e.key==='Escape'){mkClose();return}
  if(MK.done)return;
  const k=e.key.toLowerCase(),j='12345'.indexOf(k)>=0?'12345'.indexOf(k):'abcde'.indexOf(k);
  if(j>=0&&k.length===1){const qi=MK.order[MK.i];const o=MK.opt[qi];if(j<o.length){e.preventDefault();mkPick(o[j])}}
  else if(e.key==='Enter'||e.key===' '||e.key==='ArrowRight'){e.preventDefault();const qi=MK.order[MK.i];if(MK.ans[qi]==null&&mkM(mkExam(MK.id).qs[qi]))mkCheck();else mkNext()}
  else if(e.key==='ArrowLeft'&&MK.i){MK.i--;mkSave();mkRender()}
});
pv.addEventListener('click',e=>{const t=e.target.closest('[data-mkgo]');if(!t)return;mkStart(t.dataset.mkgo,t.hasAttribute('data-mkmiss'))});
mkFetch();
