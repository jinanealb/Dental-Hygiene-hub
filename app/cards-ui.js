/* ---------- Flashcards: Cards tab, review screen, "Flashcards" card on Coming up (data: app/cards.js FC) ---------- */
FC.planDoc=()=>P;FC.chapterRange=(b,n)=>chapterRange(b,n);
const fcNewPerDay=()=>Math.max(0,+(S.settings.fcNew??20));
/* Classes left out of the daily cards (Study everything, Coming up, the badge, Listen "today"): their cards are only
   studied from the class's own page. settings.fcSkip; never set = HS121 (Dec 13: the class ends Fri Dec 18 and its
   101-card pack made the daily pile too big). */
const fcSkip=()=>new Set(Array.isArray(S.settings.fcSkip)?S.settings.fcSkip:['HS121']);
FC.skip=code=>!!code&&fcSkip().has(code);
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
  const im=n.type==='image'&&n.img?`<img class="fcimg" src="${esc(/^\//.test(n.img)?n.img:blobUrl(n.img))}" alt="">`:'';
  return{front:im+fcPlain(n.f),back:im+fcPlain(n.f)+`<hr>`+fcPlain(n.b)+(n.x?`<div class="fcx">${fcPlain(n.x)}</div>`:'')};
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
  if(!RV.cur&&RV.cram){
    const mins=Math.max(1,Math.round((Date.now()-RV.t0)/6e4));
    el.innerHTML=top+`<div class="fcdone"><h2>Cram done</h2><p class="num">${RV.first.size} of ${RV.total} right the first time · ${mins} min</p><p class="sub">${RV.miss.size?`${RV.miss.size} card${RV.miss.size===1?'':'s'} took more than one try.`:'Every card right the first time!'} Your review schedule didn’t change.</p><button class="btn primary" data-fcx="close">Close</button></div>`;
    return;
  }
  if(!RV.cur){
    const mins=Math.max(1,Math.round((Date.now()-RV.t0)/6e4)),ok=RV.n?Math.round((RV.n-RV.again)/RV.n*100):0;
    const tom=FC.list({inbox:false}).filter(c=>!c.sus&&c.st!==0&&c.due<FC.F.endOfDay(Date.now())+864e5).length;
    el.innerHTML=top+`<div class="fcdone"><h2>All done for now</h2><p class="num">${RV.n} answer${RV.n===1?'':'s'} · ${ok}% remembered · ${mins} min</p><p class="sub">${tom?`About ${tom} card${tom===1?'':'s'} due by tomorrow.`:'Nothing else due by tomorrow.'}</p><button class="btn primary" data-fcx="close">Close</button></div>`;
    return;
  }
  const c={id:RV.cur,...FC.card(RV.cur)},n=FC.note(c.n)||{},f=fcFaces({...c,note:n});
  const p=FC.F.preview(c,Date.now()),now=Date.now();
  const tag=RV.cram?(RV.miss.has(c.id)?'<span class="pill warn">Again</span>':''):c.st===0?'<span class="pill">New</span>':FC.F.isLearning(c)?'<span class="pill warn">Learning</span>':'';
  el.innerHTML=top+`<div class="fcbody"><div class="fcmeta">${fcChip(n.code)}${tag}${fcSource(n)}</div>
    <div class="fccard" data-fcx="flip">${RV.revealed?f.back:f.front}</div></div>
    <div class="fcbar">${RV.revealed&&RV.cram?`<button class="fcg g1" data-fccr="0"><b>Missed it</b><span class="num">again soon</span></button><button class="fcg g3" data-fccr="1"><b>Got it</b><span class="num">${fcLeft()-1} left</span></button>`:RV.revealed?[[1,'Again'],[2,'Hard'],[3,'Good'],[4,'Easy']].map(([g,l])=>`<button class="fcg g${g}" data-fcg="${g}"><b>${l}</b><span class="num">${fcIvl(p[g].due-now)}</span></button>`).join('')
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
  if(RV.cram){Object.assign(RV,{list:u.list,n:u.n,again:u.again,miss:u.miss,first:u.first,cur:u.cid,revealed:true,shown:Date.now()});fcRevRender();return}
  FC.undo(u.tok);Object.assign(RV,{list:u.list,later:u.later,n:u.n,again:u.again,cur:u.tok.cid,revealed:true,shown:Date.now()});
  fcRevRender();
}
function fcClose(){const el=$('#fcRev');if(el)el.hidden=true;document.body.classList.remove('fcopen');RV=null;render()}
function fcRevClick(e){
  const t=e.target.closest('[data-fcx],[data-fcg],[data-fccr],[data-fcsrc]');if(!t)return;const d=t.dataset;
  if(d.fccr)fcCramAnswer(d.fccr==='1');
  else if(d.fcg)fcGrade(+d.fcg);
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
  if(RV.revealed&&RV.cram&&/^[1-4]$/.test(e.key)){e.preventDefault();fcCramAnswer(e.key!=='1')}
  else if(RV.revealed&&/^[1-4]$/.test(e.key)){e.preventDefault();fcGrade(+e.key)}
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
  const codes=Object.keys(k).filter(c=>!c.startsWith('_')&&!FC.skip(c)&&(k[c].due||k[c].fresh)).sort((a,b)=>k[b].due-k[a].due);
  if(!all.total)return `<a class="pcard fcday done" href="#cards"><h3>Flashcards</h3><div class="sub">Nothing due today. ${FC.cards.size} cards in your deck.</div></a>`;
  return `<div class="pcard fcday"><div class="fch"><div><h3>Flashcards</h3><div class="sub num">${all.due} due · ${all.fresh} new today</div></div><button class="btn primary" data-fcstudy="*">Study ${all.total}</button></div>
    <div class="fcchips">${codes.map(c=>`<button class="fcc" data-fcstudy="${c||'-'}" style="--c:${C[c]?C[c].color:'#8b8a99'}"><b>${esc(C[c]?C[c].ab:'No class')}</b><span class="num">${k[c].due}${k[c].fresh?`<small> +${Math.min(k[c].fresh,all.fresh)}</small>`:''}</span></button>`).join('')}</div></div>`;
}
function fcStudyCode(v){if(v==='*')fcStudy({},'All classes');else if(v==='+')fcStudy({},'All new cards',true);else{const code=v==='-'?'':v;fcStudy({code},fcClassName(code),true)}}
const fcFreshAll=f=>FC.queue(f,1e9).fresh.length;

/* ---------- Cards tab: class tiles → one page per class (#cards-CODE), ⚙ settings page (#cards-set) ---------- */
const fcCodeOf=r=>r==='-'?'':r;
function fcNextTest(code){const t=iso(today0());return dated().find(i=>isTest(i)&&i.code===code&&i.d>=t&&!isDone(i))||null}
function fcTestLine(it){if(!it)return '';const n=daysUntil(it.d),when=n===0?'today':n===1?'tomorrow':`in ${n} days`;
  return `<span class="fctest ${n<=7?'soon':''}">${esc(shortT(it))} ${when}</span>`}
function viewCards(arg){
  if(arg==='set')return viewCardsSet();
  if(arg!=null)return viewCardsClass(fcCodeOf(arg));
  const k=FC.counts(fcNewPerDay()),all=k._all,old=fcOldLeft();
  const by={};for(const c of FC.list({})){const x=by[c.note.code||'']||(by[c.note.code||'']={n:0,box:0});if(c.note.status==='inbox')x.box++;else x.n++}
  const codes=[...COURSES.map(c=>c.code),...(by['']?['']:[])];
  const tile=c=>{const x=by[c]||{n:0,box:0},q=k[c]||{due:0,fresh:0},t=c?fcNextTest(c):null;
    const out=FC.skip(c);
    return ctile(c,`#cards-${c||'-'}`,`<span class="ctl num">${x.n?`<b class="${q.due&&!out?'on':''}">${q.due}</b> due · ${out?fcFreshAll({code:c}):Math.min(q.fresh,all.fresh)} new`:'No cards yet'}</span>${fcTestLine(t)}`,(x.box?`<span class="pill warn">${x.box} to sort</span>`:'')+(out&&x.n?`<span class="pill">Not in daily</span>`:''))};
  return `<div class="row-head"><h1>Cards</h1><span class="sub num">${FC.cards.size} card${FC.cards.size===1?'':'s'}${FC.pending()?` · ${FC.pending()} waiting to send`:''}</span><a class="btn ghost fcgear" href="#cards-set" aria-label="Settings"><i class="ic ic-gear"></i></a></div>
    ${old?`<button class="pcard fcmig" data-fcmig><b>${old} old card${old===1?'':'s'} to bring over</b><span class="sub">Same next-review dates. Your old cards stay saved too.</span></button>`:''}
    <div class="fchero"><div><div class="eyebrow">Study everything</div><div class="big num">${all.total}<small> card${all.total===1?'':'s'}</small></div><div class="sub num">${all.due} due · ${all.fresh} new (of ${fcNewPerDay()} a day) · ${(()=>{const o=[...fcSkip()].filter(c=>by[c]&&by[c].n);return o.length?'all classes except '+o.map(c=>esc(C[c]?C[c].ab:c)).join(', '):'all classes'})()}</div></div>
      <button class="btn primary" data-fcstudy="*" ${all.total?'':'disabled'}>Study now</button></div>
    ${(()=>{const w=fcFreshAll({})-all.fresh;return w>0?`<div class="pcard fcmore"><span><b class="num">${w}</b> more new card${w===1?'':'s'} waiting after today’s ${fcNewPerDay()}.</span><button class="btn" data-fcstudy="+">Study them now</button></div>`:''})()}
    <div class="ctiles">${codes.map(tile).join('')}</div>`;
}
function viewCardsClass(code){
  const name=fcClassName(code),k=FC.counts(fcNewPerDay()),q=k[code]||{due:0,fresh:0};
  const mine=FC.list({code}),cards=mine.filter(c=>c.note.status!=='inbox'),inbox=mine.filter(c=>c.note.status==='inbox');
  const m=cards.filter(c=>FC.F.mastered(c)).length,fr=fcFreshAll({code}),n=q.due+fr,t=code?fcNextTest(code):null;
  const notes=new Set(cards.map(c=>c.nid)).size,sus=cards.filter(c=>!c.sus).length;
  return `${classHead(code,'cards',t?`${fcTestLine(t)} · ${esc(fmtD(t.d))}`:'')}
    <section class="block"><h2>Flashcards</h2><div class="pcard fccls">
      <div class="num">${cards.length?`<b>${q.due}</b> due · <b>${fr}</b> new · ${cards.length} card${cards.length===1?'':'s'} · ${m} mastered`:'No cards for this class yet. Make some with Claude below.'}</div>
      <div class="fcbtns"><button class="btn primary" data-fcstudy="${code||'-'}" ${n?'':'disabled'}>Study${n?` ${n}`:''}</button>
        <button class="btn" data-fccram="${code||'-'}" ${sus?'':'disabled'}>Cram</button>
        <button class="btn" data-lsncls="${code||'-'}" ${sus?'':'disabled'}><i class="ic ic-phones"></i> Listen</button>
        <button class="btn ghost" data-fclist="${code||'-'}" ${notes?'':'disabled'}>See / edit cards</button></div>
      <div class="sub">Study = your review schedule. Cram = every card (or one lecture), shuffled, as many times as you like; it doesn’t change the schedule.</div>
      ${code&&cards.length?`<label class="fcskip"><input type="checkbox" data-fcskip="${code}" ${FC.skip(code)?'':'checked'}> In my daily cards <span class="sub">${FC.skip(code)?'Off: these cards only come up when you study them here.':'On: they come up in Study everything and on Coming up.'}</span></label>`:''}</div></section>
    ${typeof fcTestSection==='function'?fcTestSection(code):''}
    ${inbox.length?`<section class="block"><h2>To sort <span class="pill warn">${inbox.length}</span></h2><div class="sub" style="margin-bottom:6px">Suggested cards waiting for your OK. Keep the good ones.</div><div class="list">${inbox.slice(0,50).map(c=>`<div class="fcrow"><div class="fcrn"><b>${esc(c.note.f||'')}</b><span class="sub">${esc(c.note.b||'')}</span></div><button class="btn ghost" data-fcedit="${esc(c.nid)}">✎</button><button class="btn" data-fckeep="${esc(c.nid)}">Keep</button><button class="btn ghost" data-fcdel="${esc(c.nid)}">Delete</button></div>`).join('')}</div></section>`:''}
    ${typeof mkSection==='function'?mkSection(code):''}
    ${code&&typeof aiSection==='function'?aiSection(code):''}`;
}
function viewCardsSet(){
  return `<div><a class="linkbtn" href="#cards">‹ Cards</a></div><div class="row-head"><h1>Card settings</h1></div>
    <section class="block"><h2>New cards</h2><div class="pcard fcset"><label>New cards a day <select data-fcnew>${[0,5,10,15,20,25,30,40,50,100,999].map(v=>`<option value="${v}" ${v===fcNewPerDay()?'selected':''}>${v===999?'All':v}</option>`).join('')}</select></label><span class="sub">Fewer new cards = fewer reviews later. 20 is a good pace for a semester. Tapping Study inside one class always gives you all its new cards.</span></div></section>
    ${typeof lsnSection==='function'?lsnSection(true):''}
    ${typeof aiSettings==='function'?aiSettings():''}
    <section class="block"><h2>Cloud access key</h2><div class="pcard fcset" id="ckBox"><span class="sub">Loading…</span></div></section>${(setTimeout(ckLoad,0),'')}`;
}
/* Cloud access key (Dec 18): lets Claude in a cloud (claude.ai/code) session READ the hub (cards, progress, notes,
   ink) through a DuckDNS address. Server: server/cloudkey.go. Shown once; only a hash is kept on the server. */
async function ckLoad(key){
  const box=$('#ckBox');if(!box)return;
  let st=null;try{st=await fetch('/api/cloudkey').then(r=>r.ok?r.json():null)}catch(e){}
  if(!st){box.innerHTML='<span class="sub">Can\'t reach the server right now.</span>';return}
  const when=t=>new Date(t).toLocaleString('en-CA',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
  box.innerHTML=(key?`<span class="sub"><b>Your new key (shown only once):</b></span>
      <div class="row" style="gap:6px"><input readonly value="${key}" style="flex:1;font:13px ui-monospace,monospace;user-select:text;-webkit-user-select:text" data-ckval><button class="btn" data-ck="copy">Copy</button></div>
      <span class="sub">Paste it in the form Claude shows you in the cloud session (it's a “Bearer” token). Don't paste it in the chat.</span>`:'')
    +(st.on?`<span class="sub">On since ${when(st.at)} · last used by Claude: ${st.used?when(st.used):'never'}. It can only <b>read</b>: nothing can be changed, added or deleted with it.</span>
      <div class="row" style="gap:6px"><button class="btn" data-ck="new">Make a new key</button><button class="btn ghost" data-ck="off">Turn off</button></div>`
    :`<span class="sub">Off. A key lets Claude in a cloud session <b>read</b> your cards, progress and notes (never change them).</span>
      <div class="row"><button class="btn" data-ck="new">Make a key</button></div>`);
}
pv.addEventListener('click',async e=>{
  const t=e.target.closest('[data-ck]');if(!t)return;const a=t.dataset.ck;
  if(a==='copy'){const i=$('[data-ckval]');if(i){i.select();try{await navigator.clipboard.writeText(i.value)}catch(_){document.execCommand('copy')}toast('Copied',1400)}return}
  if(a==='new'){if(t.textContent.includes('new')&&!confirm('Make a new key? The old one stops working.'))return;
    const j=await fetch('/api/cloudkey',{method:'POST'}).then(r=>r.ok?r.json():null).catch(()=>null);
    if(!j){toast('Could not make a key');return}ckLoad(j.key);return}
  if(a==='off'){if(!confirm('Turn off the cloud key? Claude in cloud sessions can no longer read the hub.'))return;
    await fetch('/api/cloudkey',{method:'DELETE'}).catch(()=>{});ckLoad()}
});

/* ---------- Cram: every card of a class (or one lecture), shuffled; Missed / Got it never touches the schedule ---------- */
function fcCramSheet(code){
  const cards=FC.list({code,inbox:false}).filter(c=>!c.sus);
  if(!cards.length){toast('No cards in this class yet.');return}
  const lec={};for(const c of cards){const s=c.note.src;if(s&&s.id&&(s.k==='slide'||s.k==='blank'))(lec[s.id]||(lec[s.id]=[])).push(c)}
  const ttl=id=>typeof lsnLecTitle==='function'?lsnLecTitle(id):(NBS[id]&&NBS[id].title)||'Lecture';
  const list=h('div',{class:'pickList'});
  list.append(h('button',{class:'pickI',onclick:()=>{closeSheet();fcCram(cards,fcClassName(code))}},h('i',{style:{background:C[code]?C[code].color:'#8b8a99'}}),h('span',{},h('b',{},`All ${cards.length} cards`),h('small',{},'Shuffled'))));
  for(const [id,cs] of Object.entries(lec).sort((a,b)=>ttl(a[0]).localeCompare(ttl(b[0]),undefined,{numeric:true})))
    list.append(h('button',{class:'pickI',onclick:()=>{closeSheet();fcCram(cs,ttl(id))}},h('i',{}),h('span',{},h('b',{},ttl(id)),h('small',{},`${cs.length} card${cs.length===1?'':'s'} · shuffled`))));
  openSheet(h('h3',{},'Cram · '+fcClassName(code)),h('p',{class:'small muted',style:{margin:0}},'Goes through every card, shuffled. Missed ones come back a few cards later. Your review schedule doesn’t change.'),list,h('div',{class:'row end'},h('button',{class:'btn',onclick:closeSheet},'Cancel')));
}
function fcCram(cards,label){
  const ids=cards.map(c=>c.id);for(let i=ids.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[ids[i],ids[j]]=[ids[j],ids[i]]}
  RV={cram:true,label:'Cram · '+label,list:ids,later:[],cur:null,revealed:false,undo:[],n:0,again:0,first:new Set(),miss:new Set(),total:ids.length,t0:Date.now(),shown:0};
  let el=$('#fcRev');if(!el){el=document.createElement('section');el.id='fcRev';el.setAttribute('role','dialog');el.setAttribute('aria-label','Study cards');document.body.appendChild(el);el.addEventListener('click',fcRevClick)}
  el.hidden=false;document.body.classList.add('fcopen');
  fcNext();
}
function fcCramAnswer(ok){
  if(!RV||!RV.cram||!RV.cur||!RV.revealed)return;
  const id=RV.cur;RV.undo.push({cid:id,list:RV.list.slice(),n:RV.n,again:RV.again,miss:new Set(RV.miss),first:new Set(RV.first)});
  RV.n++;
  if(ok){if(!RV.miss.has(id))RV.first.add(id)}
  else{RV.again++;RV.miss.add(id);RV.list.splice(Math.min(RV.list.length,4),0,id)}   // missed: back in ~4 cards
  fcNext();
}
pv.addEventListener('click',e=>{
  const t=e.target.closest('[data-fcstudy],[data-fcmig],[data-fckeep],[data-fcdel],[data-fclist],[data-fcedit],[data-fccram]');if(!t)return;const d=t.dataset;
  if(d.fcstudy)fcStudyCode(d.fcstudy);
  else if(d.fccram)fcCramSheet(fcCodeOf(d.fccram));
  else if(d.fclist)fcListSheet(d.fclist==='-'?'':d.fclist);
  else if(d.fcedit)fcEditSheet(d.fcedit);
  else if(t.hasAttribute('data-fcmig'))fcMigrateSheet();
  else if(d.fckeep){FC.saveNote({...FC.note(d.fckeep),status:'active'},d.fckeep);toast('Kept',1400)}
  else if(d.fcdel){if(confirm('Delete this card?')){FC.deleteNote(d.fcdel);toast('Deleted',1400)}}
});
pv.addEventListener('change',e=>{
  const k=e.target.closest('[data-fcskip]');
  if(k){const set=fcSkip(),c=k.dataset.fcskip;if(k.checked)set.delete(c);else set.add(c);
    S.settings.fcSkip=[...set];settingsDoc().set({...S.settings}).catch(()=>{});fcBadge();render();return}
  const s=e.target.closest('[data-fcnew]');if(!s)return;
  S.settings.fcNew=+s.value;settingsDoc().set({...S.settings}).catch(()=>{});render();
});
function fcBadge(){const b=$('#fcBadge');if(!b)return;const k=FC.cards.size?FC.counts(fcNewPerDay())._all:{due:0};b.hidden=!k.due;b.textContent=k.due>99?'99+':k.due}
FC.onChange(()=>{fcBadge();if(RV)return;const r=route();if(r.startsWith('cards')||r==='today')render()});
FC.start();

/* Card packs written in Claude chats: packs/<file>.json in the repo, served at /vendor/packs/ (deploy.sh).
   The list lives here (the app page is always fetched fresh; /vendor/ is cached forever by the service worker,
   so a pack file never changes: new cards = a new pack). Each pack is added once, recorded in data/users/<uid>/packs
   (synced, so a card she deletes doesn't come back on another device); note ids are fixed, so nothing is doubled. */
/* A pack can also list "drop": ids of older pack cards it replaces (deleted once, when the pack is added). */
const FC_PACKS=[{id:'hs121-quiz1',file:'hs121-quiz1.json'},{id:'hs121-whmis',file:'hs121-whmis.json'},{id:'ge120-test-l1-slides',file:'ge120-test-l1-slides.json'},{id:'dh133-test1-slides',file:'dh133-test1-slides.json'},{id:'ge120-test-l1-barriers',file:'ge120-test-l1-barriers.json'},{id:'sr134-test1-review',file:'sr134-test1-review.json'},{id:'hs121-final',file:'hs121-final.json'},{id:'dh150-quiz2-slides',file:'dh150-quiz2-slides.json'}];
async function fcPacks(){
  if(!S.db||!S.uid||!FC_PACKS.length)return;
  try{
    const ref=S.db.doc(`data/users/${S.uid}/packs`);const s=await ref.get();const done=s.exists?{...(s.data()||{})}:{};
    const todo=FC_PACKS.filter(p=>!done[p.id]);if(!todo.length)return;
    await FC.start();let n=0;
    for(const p of todo){
      const j=await fetch('/vendor/packs/'+p.file).then(r=>r.ok?r.json():null).catch(()=>null);
      if(!j||!Array.isArray(j.notes))continue;
      for(const d of j.drop||[])if(FC.note(d))FC.deleteNote(d);
      for(const x of j.notes){if(!x.id||FC.note(x.id))continue;const{id,...v}=x;
        FC.saveNote({type:'basic',wk:null,src:{k:'slide',id:'',p:null},status:'active',...v},id);n++}
      done[p.id]=Date.now();await ref.set(done);
    }
    if(n){await FC.flush();toast(`${n} new flashcards added`,4000)}
  }catch(e){console.warn('card packs',e)}
}

/* the library's old "Review" buttons and due box now use the new cards */
startReview=bookId=>{if(fcOldLeft()){fcMigrateSheet();return}const b=bookId&&S.books.find(x=>x.id===bookId);fcStudy(bookId?{book:bookId}:{},b?b.title:'All classes')};
{const orig=renderLibrary;renderLibrary=function(...a){const r=orig.apply(this,a);try{if(FC.cards.size){const k=FC.counts(fcNewPerDay())._all;const big=$('#dueBig'),sub=$('#dueSub'),go=$('#dueGo');
  if(big)big.textContent=k.total;if(sub)sub.textContent=`${k.due} due · ${k.fresh} new today`;if(go){go.disabled=!k.total;go.onclick=()=>fcStudy({},'All classes')}
  const all=$('#btnReviewAll');if(all){all.disabled=false;all.onclick=()=>{location.hash='#cards'}}}
  const rt=route();if(!RV&&(rt==='today'||rt.startsWith('cards')))render()}catch(e){}return r}}   // old cards just loaded: show the "bring over" prompt
