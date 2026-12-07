/* ---------- Flashcards: Cards tab, review screen, "Flashcards" card on Coming up (data: app/cards.js FC) ---------- */
FC.planDoc=()=>P;FC.chapterRange=(b,n)=>chapterRange(b,n);
const fcNewPerDay=()=>Math.max(0,+(S.settings.fcNew??20));
const fcClassName=code=>code&&C[code]?C[code].name:'No class';
const fcChip=code=>code&&C[code]?chip(code):'<span class="cchip" style="--c:#8b8a99">Other</span>';
const fcPlain=t=>esc(t||'').replace(/\n/g,'<br>');
/* cloze: {{c1::answer}} or {{c1::answer::hint}}. The card's own gap is hidden on the front, the others show as text. */
function fcCloze(text,ord,back){
  return esc(text||'').replace(/\{\{c(\d+)::([\s\S]*?)(?:::([\s\S]*?))?\}\}/g,(m,n,a,hint)=>+n!==+ord?a:back?`<b class="fcgap on">${a}</b>`:`<b class="fcgap">[${hint||'…'}]</b>`).replace(/\n/g,'<br>');
}
function fcFaces(c){
  const n=c.note||FC.note(c.n)||{};
  if(n.type==='occl')return picFaces(c,n);
  if(n.type==='cloze')return{front:fcCloze(n.f,c.o,false),back:fcCloze(n.f,c.o,true)+(n.x?`<div class="fcx">${fcPlain(n.x)}</div>`:'')};
  return{front:fcPlain(n.f),back:fcPlain(n.f)+`<hr>`+fcPlain(n.b)+(n.x?`<div class="fcx">${fcPlain(n.x)}</div>`:'')};
}
function fcSource(n){
  const s=n&&n.src;if(!s||!s.id)return '';
  if(s.k==='book'){const b=S.books.find(x=>x.id===s.id);return `<button class="linkbtn" data-fcsrc="${esc(s.id)}" data-pg="${s.p||''}">${esc(b?b.title:'Book')}${s.p?` · p. ${s.p}`:''}</button>`}
  return '';
}
const fcIvl=ms=>{const m=ms/6e4;if(m<60)return Math.max(1,Math.round(m))+'m';const h=m/60;if(h<24)return Math.round(h)+'h';const d=h/24;if(d<30)return Math.round(d)+'d';if(d<365)return +(d/30.4).toFixed(1)+'mo';return +(d/365).toFixed(1)+'y'};

/* old per-book cards not copied over yet (the library loads them into S.cardsByBook) */
function fcOldLeft(){let n=0;for(const[bid,arr]of Object.entries(S.cardsByBook||{}))for(const c of arr||[])if((c.front||c.back)&&!FC.note(FC.oldId(bid,c.id)))n++;return n}

/* ---------- review session ---------- */
let RV=null;
// noLimit: every new card waiting (a class picked on purpose, or "study them now"), not just today's share
function fcStudy(filter={},label='All classes',noLimit=false){
  const q=FC.queue(filter,noLimit?1e9:fcNewPerDay());
  const rev=q.review.map(c=>c.id),fresh=q.fresh.map(c=>c.id),mix=[];
  while(rev.length||fresh.length){for(let i=0;i<4&&rev.length;i++)mix.push(rev.shift());if(fresh.length)mix.push(fresh.shift())}   // a new card every ~4 reviews
  const list=[...q.learn.map(c=>c.id),...mix];
  if(!list.length){if(fcOldLeft())fcMigrateSheet();else toast('Nothing to study here right now.',2200);return}
  RV={filter,label,list,later:[],cur:null,revealed:false,undo:[],n:0,again:0,t0:Date.now(),shown:0};
  let el=$('#fcRev');if(!el){el=document.createElement('section');el.id='fcRev';el.setAttribute('role','dialog');el.setAttribute('aria-label','Study cards');document.body.appendChild(el);el.addEventListener('click',fcRevClick)}
  el.hidden=false;document.body.classList.add('fcopen');
  fcNext();
}
function fcNext(){
  const now=Date.now();
  RV.later.sort((a,b)=>(FC.card(a)?.due||0)-(FC.card(b)?.due||0));
  let id=null;
  if(RV.later.length&&(FC.card(RV.later[0])?.due||0)<=now)id=RV.later.shift();
  while(!id&&RV.list.length){const x=RV.list.shift();if(FC.card(x))id=x}
  if(!id&&RV.later.length)id=RV.later.shift();   // only learning steps left: show the next one a little early
  RV.cur=id;RV.revealed=false;RV.shown=Date.now();
  fcRevRender();
}
function fcLeft(){return RV.list.length+RV.later.length+(RV.cur?1:0)}
function fcRevRender(){
  const el=$('#fcRev');if(!el||!RV)return;
  const top=`<div class="fctop"><button class="btn ghost" data-fcx="close" aria-label="Close">✕</button><div class="fcttl"><b>${esc(RV.label)}</b><span class="num">${fcLeft()} left</span></div><button class="btn ghost" data-fcx="edit" ${RV.cur?'':'disabled'} aria-label="Edit this card">✎</button><button class="btn ghost" data-fcx="undo" ${RV.undo.length?'':'disabled'} aria-label="Undo last answer">Undo</button></div>`;
  if(!RV.cur){
    const mins=Math.max(1,Math.round((Date.now()-RV.t0)/6e4)),ok=RV.n?Math.round((RV.n-RV.again)/RV.n*100):0;
    const tom=FC.list({inbox:false}).filter(c=>!c.sus&&c.st!==0&&c.due<FC.F.endOfDay(Date.now())+864e5).length;
    el.innerHTML=top+`<div class="fcdone"><h2>All done for now</h2><p class="num">${RV.n} answer${RV.n===1?'':'s'} · ${ok}% remembered · ${mins} min</p><p class="sub">${tom?`About ${tom} card${tom===1?'':'s'} due by tomorrow.`:'Nothing else due by tomorrow.'}</p><button class="btn primary" data-fcx="close">Close</button></div>`;
    return;
  }
  const c={id:RV.cur,...FC.card(RV.cur)},n=FC.note(c.n)||{},f=fcFaces({...c,note:n});
  const p=FC.F.preview(c,Date.now()),now=Date.now();
  const tag=c.st===0?'<span class="pill">New</span>':FC.F.isLearning(c)?'<span class="pill warn">Learning</span>':'';
  el.innerHTML=top+`<div class="fcbody"><div class="fcmeta">${fcChip(n.code)}${tag}${fcSource(n)}</div>
    <div class="fccard" data-fcx="flip">${RV.revealed?f.back:f.front}</div></div>
    <div class="fcbar">${RV.revealed?[[1,'Again'],[2,'Hard'],[3,'Good'],[4,'Easy']].map(([g,l])=>`<button class="fcg g${g}" data-fcg="${g}"><b>${l}</b><span class="num">${fcIvl(p[g].due-now)}</span></button>`).join('')
      :`<button class="btn primary fcshow" data-fcx="flip">Show answer</button>`}</div>`;
}
function fcGrade(g){
  if(!RV||!RV.cur||!RV.revealed)return;
  const id=RV.cur,tok=FC.answer(id,g,Date.now()-RV.shown);if(!tok)return fcNext();
  RV.undo.push({tok,list:RV.list.slice(),later:RV.later.slice(),n:RV.n,again:RV.again});
  RV.n++;if(g===1)RV.again++;
  const c=FC.card(id);if(c&&FC.F.isLearning(c)&&c.due<FC.F.endOfDay(Date.now()))RV.later.push(id);
  fcNext();
}
function fcUndo(){
  const u=RV&&RV.undo.pop();if(!u)return;
  FC.undo(u.tok);Object.assign(RV,{list:u.list,later:u.later,n:u.n,again:u.again,cur:u.tok.cid,revealed:true,shown:Date.now()});
  fcRevRender();
}
function fcClose(){const el=$('#fcRev');if(el)el.hidden=true;document.body.classList.remove('fcopen');RV=null;render()}
function fcRevClick(e){
  const t=e.target.closest('[data-fcx],[data-fcg],[data-fcsrc]');if(!t)return;const d=t.dataset;
  if(d.fcg)fcGrade(+d.fcg);
  else if(d.fcx==='flip'){if(!RV.revealed){RV.revealed=true;fcRevRender()}}
  else if(d.fcx==='close')fcClose();
  else if(d.fcx==='undo')fcUndo();
  else if(d.fcx==='edit'&&RV.cur){const c=FC.card(RV.cur);if(c)fcEditSheet(c.n,()=>{if(!RV)return;if(!FC.card(RV.cur))fcNext();else fcRevRender()})}
  else if(d.fcsrc){const bid=d.fcsrc,pg=d.pg;fcClose();openOwnBook(bid,null,pg?+pg:undefined)}
}
document.addEventListener('keydown',e=>{
  if(!RV||$('#fcRev').hidden||e.target.matches('input,textarea,select'))return;
  if(e.key==='Escape'){fcClose();return}
  if(!RV.revealed&&(e.key===' '||e.key==='Enter')){e.preventDefault();RV.revealed=true;fcRevRender();return}
  if(RV.revealed&&/^[1-4]$/.test(e.key)){e.preventDefault();fcGrade(+e.key)}
  else if(e.key==='z'||e.key==='Backspace'){e.preventDefault();fcUndo()}
  else if(e.key==='e'&&RV.cur){e.preventDefault();const c=FC.card(RV.cur);if(c)fcEditSheet(c.n,()=>{if(!RV)return;if(!FC.card(RV.cur))fcNext();else fcRevRender()})}
});

/* ---------- bringing the old cards over ---------- */
async function fcMigrateSheet(){
  const el=document.createElement('div');el.className='cform';el.innerHTML='<h3>Bring over your old cards</h3><p class="sub">Checking your books…</p>';
  openSheet(el,{noFocus:true});
  let r;try{r=await FC.migrate({dry:true})}catch(e){el.innerHTML='<h3>Couldn’t check your cards</h3><p class="sub">Check your connection and try again.</p>';return}
  if(!r.added){el.innerHTML=`<h3>All your cards are here</h3><p class="sub">${r.already} old card${r.already===1?' is':'s are'} already in Cards.</p><div class="row end"><button class="btn primary" data-x="ok">OK</button></div>`;el.querySelector('[data-x]').onclick=()=>closeSheet();return}
  const need=r.books.filter(b=>!b.code);
  const opts=(b)=>{const first=b.choices.filter(c=>C[c]),rest=COURSES.map(c=>c.code).filter(c=>!first.includes(c));
    return `<option value="">No class</option>${first.map(c=>`<option value="${c}">${esc(C[c].name)}</option>`).join('')}${first.length&&rest.length?'<option disabled>──────</option>':''}${rest.map(c=>`<option value="${c}">${esc(C[c].name)}</option>`).join('')}`};
  el.innerHTML=`<h3>Bring over your old cards</h3>
    <p>${r.added} card${r.added===1?'':'s'} from ${r.books.length} book${r.books.length===1?'':'s'} will move to the new Cards, with the same next-review dates.${r.inbox?` ${r.inbox} that were waiting for your OK go to “To sort”.`:''} Your old cards stay saved too.</p>
    ${need.length?`<p class="sub">These books aren’t in your Readings, so the class can’t be found from them. Pick the class for their cards:</p>${need.map(b=>`<label>${esc(b.title)} · ${b.count} card${b.count===1?'':'s'}<select data-bk="${esc(b.id)}">${opts(b)}</select></label>`).join('')}`:''}
    <div class="row end" style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" data-x="cancel">Not now</button><button type="button" class="btn primary" data-x="go">Move ${r.added} card${r.added===1?'':'s'}</button></div>`;
  el.querySelector('[data-x=cancel]').onclick=()=>closeSheet();
  el.querySelector('[data-x=go]').onclick=async e=>{
    e.target.disabled=true;e.target.textContent='Moving…';
    const pick={};el.querySelectorAll('select[data-bk]').forEach(s=>{if(s.value)pick[s.dataset.bk]=s.value});
    try{const res=await FC.migrate({dry:false,pick});closeSheet();toast(res.unsent?`Moved ${res.added} cards. ${res.unsent} still sending…`:`Moved ${res.added} cards.`,3000);render()}
    catch(err){e.target.disabled=false;e.target.textContent='Try again';toast('Couldn’t make the safety copy first, so nothing moved. Check your connection.',4000)}
  };
}

/* ---------- Coming up: today's cards ---------- */
function fcTodayCard(){
  if(!FC.cards.size){const old=fcOldLeft();return old?`<button class="pcard fcday" data-fcmig style="text-align:left;width:100%"><h3>Flashcards</h3><div class="sub">${old} old card${old===1?'':'s'} to bring over to the new Cards. Tap to start.</div></button>`:''}
  const k=FC.counts(fcNewPerDay()),all=k._all;
  const codes=Object.keys(k).filter(c=>!c.startsWith('_')&&(k[c].due||k[c].fresh)).sort((a,b)=>k[b].due-k[a].due);
  if(!all.total)return `<a class="pcard fcday done" href="#cards"><h3>Flashcards</h3><div class="sub">Nothing due today. ${FC.cards.size} cards in your deck.</div></a>`;
  return `<div class="pcard fcday"><div class="fch"><div><h3>Flashcards</h3><div class="sub num">${all.due} due · ${all.fresh} new today</div></div><button class="btn primary" data-fcstudy="*">Study ${all.total}</button></div>
    <div class="fcchips">${codes.map(c=>`<button class="fcc" data-fcstudy="${c||'-'}" style="--c:${C[c]?C[c].color:'#8b8a99'}"><b>${esc(C[c]?C[c].ab:'No class')}</b><span class="num">${k[c].due}${k[c].fresh?`<small> +${Math.min(k[c].fresh,all.fresh)}</small>`:''}</span></button>`).join('')}</div></div>`;
}
function fcStudyCode(v){if(v==='*')fcStudy({},'All classes');else if(v==='+')fcStudy({},'All new cards',true);else{const code=v==='-'?'':v;fcStudy({code},fcClassName(code),true)}}
const fcFreshAll=f=>FC.queue(f,1e9).fresh.length;

/* ---------- Cards tab ---------- */
function viewCards(){
  const k=FC.counts(fcNewPerDay()),all=k._all,old=fcOldLeft();
  const byCode={};for(const c of FC.list({inbox:false})){const x=byCode[c.note.code||'']||(byCode[c.note.code||'']={n:0,m:0});x.n++;if(FC.F.mastered(c))x.m++}
  const codes=[...COURSES.map(c=>c.code),''].filter(c=>byCode[c]);
  const inbox=FC.list({inbox:true});
  return `<div class="row-head"><h1>Cards</h1><span class="sub num">${FC.cards.size} card${FC.cards.size===1?'':'s'}${FC.pending()?` · ${FC.pending()} waiting to send`:''}</span></div>
    ${old?`<button class="pcard fcmig" data-fcmig><b>${old} old card${old===1?'':'s'} to bring over</b><span class="sub">Same next-review dates. Your old cards stay saved too.</span></button>`:''}
    <div class="fchero"><div><div class="eyebrow">Today</div><div class="big num">${all.total}<small> card${all.total===1?'':'s'}</small></div><div class="sub num">${all.due} due · ${all.fresh} new (of ${fcNewPerDay()} a day)</div></div>
      <button class="btn primary" data-fcstudy="*" ${all.total?'':'disabled'}>Study now</button></div>
    ${(()=>{const w=fcFreshAll({})-all.fresh;return w>0?`<div class="pcard fcmore"><span><b class="num">${w}</b> more new card${w===1?'':'s'} waiting after today’s ${fcNewPerDay()}.</span><button class="btn" data-fcstudy="+">Study them now</button></div>`:''})()}
    ${typeof lsnSection==='function'?lsnSection():''}
    ${typeof aiSection==='function'?aiSection():''}
    ${typeof mkSection==='function'?mkSection():''}
    ${codes.length?`<section class="block"><h2>By class</h2><div class="list">${codes.map(c=>{const x=byCode[c],q=k[c]||{due:0,fresh:0},fr=fcFreshAll({code:c}),n=q.due+fr;
      return `<div class="fcrow">${fcChip(c)}<div class="fcrn"><b>${esc(fcClassName(c))}</b><span class="sub num">${x.n} card${x.n===1?'':'s'} · ${x.m} mastered</span></div><span class="num fcdue ${q.due?'on':''}">${q.due} due${fr?` · ${fr} new`:''}</span><button class="btn ghost" data-fclist="${c||'-'}">Cards</button><button class="btn" data-fcstudy="${c||'-'}" ${n?'':'disabled'}>Study</button></div>`}).join('')}</div></section>`
      :`<div class="pcard"><h3>No cards yet</h3><div class="sub">Soon you’ll make cards from highlights and notes in your books and slides. ${old?'Bring your old cards over above to start.':''}</div></div>`}
    ${inbox.length?`<section class="block"><h2>To sort <span class="pill warn">${inbox.length}</span></h2><div class="sub" style="margin-bottom:6px">Suggested cards waiting for your OK. Keep the good ones.</div><div class="list">${inbox.slice(0,50).map(c=>`<div class="fcrow">${fcChip(c.note.code)}<div class="fcrn"><b>${esc(c.note.f||'')}</b><span class="sub">${esc(c.note.b||'')}</span></div><button class="btn ghost" data-fcedit="${esc(c.nid)}">✎</button><button class="btn" data-fckeep="${esc(c.nid)}">Keep</button><button class="btn ghost" data-fcdel="${esc(c.nid)}">Delete</button></div>`).join('')}</div></section>`:''}
    <section class="block"><h2>Settings</h2><div class="pcard fcset"><label>New cards a day <select data-fcnew>${[0,5,10,15,20,25,30,40,50,100,999].map(v=>`<option value="${v}" ${v===fcNewPerDay()?'selected':''}>${v===999?'All':v}</option>`).join('')}</select></label><span class="sub">Fewer new cards = fewer reviews later. 20 is a good pace for a semester. Tapping Study on one class always gives you all its new cards.</span></div></section>`;
}
pv.addEventListener('click',e=>{
  const t=e.target.closest('[data-fcstudy],[data-fcmig],[data-fckeep],[data-fcdel],[data-fclist],[data-fcedit]');if(!t)return;const d=t.dataset;
  if(d.fcstudy)fcStudyCode(d.fcstudy);
  else if(d.fclist)fcListSheet(d.fclist==='-'?'':d.fclist);
  else if(d.fcedit)fcEditSheet(d.fcedit);
  else if(t.hasAttribute('data-fcmig'))fcMigrateSheet();
  else if(d.fckeep){FC.saveNote({...FC.note(d.fckeep),status:'active'},d.fckeep);toast('Kept',1400)}
  else if(d.fcdel){if(confirm('Delete this card?')){FC.deleteNote(d.fcdel);toast('Deleted',1400)}}
});
pv.addEventListener('change',e=>{
  const s=e.target.closest('[data-fcnew]');if(!s)return;
  S.settings.fcNew=+s.value;settingsDoc().set({...S.settings}).catch(()=>{});render();
});
function fcBadge(){const b=$('#fcBadge');if(!b)return;const k=FC.cards.size?FC.counts(fcNewPerDay())._all:{due:0};b.hidden=!k.due;b.textContent=k.due>99?'99+':k.due}
FC.onChange(()=>{fcBadge();if(RV)return;const r=route();if(r==='cards'||r==='today')render()});
FC.start();

/* the library's old "Review" buttons and due box now use the new cards */
startReview=bookId=>{if(fcOldLeft()){fcMigrateSheet();return}const b=bookId&&S.books.find(x=>x.id===bookId);fcStudy(bookId?{book:bookId}:{},b?b.title:'All classes')};
{const orig=renderLibrary;renderLibrary=function(...a){const r=orig.apply(this,a);try{if(FC.cards.size){const k=FC.counts(fcNewPerDay())._all;const big=$('#dueBig'),sub=$('#dueSub'),go=$('#dueGo');
  if(big)big.textContent=k.total;if(sub)sub.textContent=`${k.due} due · ${k.fresh} new today`;if(go){go.disabled=!k.total;go.onclick=()=>fcStudy({},'All classes')}
  const all=$('#btnReviewAll');if(all){all.disabled=false;all.onclick=()=>{location.hash='#cards'}}}
  const rt=route();if(!RV&&(rt==='today'||rt==='cards'))render()}catch(e){}return r}}   // old cards just loaded: show the "bring over" prompt
