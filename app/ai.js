/* ================= Claude (her own API key, on the server) =================
   - Blank-page sessions: a blank notebook tied to a lecture (doc.bp = {lec}); opens with the slides beside it.
     "Check with Claude" → score, what she got, what she missed (tap → that slide), mistakes, cards for the gaps.
   - Cards from a lecture: slides + everything she wrote on them + her reading highlights → cards to review, then add.
   - Mock exams: chosen lectures + readings → multiple choice, listed with the other mock exams (mock.js).
   Jobs run on the server one at a time; each is a doc data/users/<uid>/ai/<id> {kind,status,step,result,usd}. */
let AIJ={},AIST=null,aiStAt=0,aiSeen=new Set(JSON.parse(localStorage.getItem('cs-ai-seen')||'[]'));
const aiDoc=id=>S.db.doc(`data/users/${S.uid}/ai/${id}`);
function aiInit(){
  if(!S.db||!S.uid)return;
  S.db.collection(`data/users/${S.uid}/ai`).onSnapshot(s=>{
    const prev=AIJ;AIJ={};for(const d of s.docs)AIJ[d.id]=d.data();
    for(const [id,j] of Object.entries(AIJ)){const was=prev[id];
      if(was&&was.status!==j.status&&j.status==='done'&&!aiSeen.has(id)&&j.kind!=='pic')toast(j.kind==='mock'?'Your mock exam is ready':j.kind==='blank'?'Claude checked your blank page':'Your new cards are ready to review',3500);
      if(was&&was.status!==j.status&&j.status==='failed')toast('Claude: '+(j.error||'that didn’t work'),5000)}
    for(const [id,j] of Object.entries(AIJ))if(j.kind==='pic'&&j.status==='done'&&j.added==null)picAdd(id);
    aiPaint();const r=route();if(r.startsWith('cards')||r==='today'||r.startsWith('notes'))render()},()=>{});
}
function aiStatus(force){
  if(!force&&Date.now()-aiStAt<60000)return AIST;aiStAt=Date.now();
  fetch('/api/ai/key',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(j=>{if(j){AIST=j;if(route().startsWith('cards'))render()}},()=>{});
  return AIST;
}
const aiReady=()=>!!(AIST&&AIST.key);
const aiJobs=()=>Object.entries(AIJ).map(([id,j])=>({id,...j})).sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
const aiBusy=()=>aiJobs().filter(j=>j.status==='running'||j.status==='waiting');
const aiMarkSeen=id=>{aiSeen.add(id);try{localStorage.setItem('cs-ai-seen',JSON.stringify([...aiSeen].slice(-200)))}catch(e){}aiPaint()};

/* ---- what to send: readings of a class up to today, cards she already has ---- */
function aiReads(code){
  const out=[],seen=new Set();
  try{for(const x of readingsIn('2000-01-01',iso(new Date())).filter(x=>x.r.c===code))for(const l of rowLines(x.r,x.id)){
    if(!l.b||!l.range||l.opt)continue;const k=l.b.id+':'+l.range[0];if(seen.has(k))continue;seen.add(k);
    out.push({book:l.b.id,p1:l.range[0],p2:l.range[1]||l.range[0],label:l.lab})}}catch(e){console.warn(e)}
  return out.slice(-30);
}
const aiHave=code=>[...FC.notes.values()].filter(n=>n.code===code&&n.status!=='deleted').map(n=>n.f).filter(Boolean).slice(-300);

async function aiRun(p){
  if(!aiReady()){aiKeySheet();return null}
  try{const r=await fetch('/api/ai/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(p)});const j=await r.json();
    if(!j.ok){toast(j.error||'Couldn’t start that.',4500);return null}
    AIJ[j.id]={...p,status:'waiting',step:'Starting…',createdAt:Date.now()};aiPaint();return j.id}
  catch(e){toast('Couldn’t reach the server. Check your connection.');return null}
}

/* ---- bottom bar: jobs in progress / ready ---- */
const aiBar=h('div',{id:'aiBar',hidden:true});document.body.append(aiBar);
setInterval(()=>{if(!aiBar.hidden)aiPaint()},1000);
function aiLabel(j){return j.kind==='pic'?'Picture cards'+(j.title?' · '+j.title:''):j.kind==='mock'?(j.title||'Mock exam'):j.kind==='blank'?'Blank-page check'+(j.title?' · '+j.title:''):'Cards'+(j.title?' · '+j.title:'')}
function aiPaint(){
  const L=aiJobs().filter(j=>j.status==='running'||j.status==='waiting'||(j.status==='done'&&!aiSeen.has(j.id)&&Date.now()-(j.endedAt||0)<6*3600e3));
  aiBar.hidden=!L.length;
  aiBar.replaceChildren(...L.slice(0,3).map(j=>{const sec=Math.max(0,Math.round((Date.now()-(j.createdAt||Date.now()))/1000));
    return h('div',{class:'imp ai'+(j.status==='done'?' ok':'')},
      h('div',{class:'impT'},h('b',{},h('i',{class:'ic ic-spark'}),' '+aiLabel(j)),h('span',{},j.status==='done'?'Ready':`${j.step||'Working…'} · ${Math.floor(sec/60)}:${String(sec%60).padStart(2,'0')}`)),
      j.status==='done'?h('span',{class:'impA'},h('button',{class:'btn primary',onclick:()=>aiOpen(j.id)},'Open'),h('button',{class:'linkbtn',onclick:()=>aiMarkSeen(j.id)},'Later'))
        :h('div',{class:'impP'},h('i',{class:'run'})))}));
}
function aiOpen(id){const j=AIJ[id];if(!j)return;aiMarkSeen(id);
  if(j.status==='failed'){toast(j.error||'That didn’t work.',4000);return}
  if(j.status!=='done'){toast('Still working on it…');return}
  if(j.kind==='mock'){closeSheet();if(!route().startsWith('cards'))location.hash='#cards'+(j.code?'-'+j.code:'');setTimeout(()=>mkStart('ai'+id),50);return}
  if(j.kind==='pic'){picAdd(id);fcListSheet(j.code||'');return}
  if(j.kind==='blank')aiBlankSheet(id);else aiCardsSheet(id)}

/* ---- key ---- */
function aiKeySheet(){
  const inp=h('input',{type:'password',placeholder:'sk-ant-…',autocomplete:'off',spellcheck:'false',style:{width:'100%'}});
  const msg=h('p',{class:'small muted'},'From console.anthropic.com → API keys. It’s saved on your server only and never shown again.');
  const go=h('button',{class:'btn primary',onclick:async()=>{go.disabled=true;go.textContent='Checking…';
    try{const r=await fetch('/api/ai/key',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:inp.value})});const j=await r.json();
      if(j.ok){inp.value='';closeSheet();toast('Key saved. Claude is ready.',3000);aiStatus(true)}else{msg.textContent=j.error;msg.style.color='var(--bad)'}}
    catch(e){msg.textContent='Couldn’t reach the server.'}
    go.disabled=false;go.textContent='Save key'}},'Save key');
  openSheet(h('h3',{},'Claude API key'),msg,inp,h('div',{class:'row end'},h('button',{class:'btn',onclick:closeSheet},'Cancel'),go));
}

/* ---- Cards tab section ---- */
function aiJobRows(jobs){return jobs.length?`<div class="list aijobs">${jobs.map(j=>`<button class="fcrow" data-aiopen="${esc(j.id)}">${fcChip(j.code||'')}<div class="fcrn"><b>${esc(aiLabel(j))}</b><span class="sub">${j.status==='done'?aiDoneText(j):j.status==='failed'?'<span style="color:var(--bad)">'+esc(j.error||'Failed')+'</span>':esc(j.step||'Working…')}</span></div><span class="sub num">${j.usd!=null?'$'+j.usd.toFixed(2):''}</span></button>`).join('')}</div>`:''}
/* ✦ Claude tools inside one class's Cards page */
function aiSection(code){
  const st=aiStatus();
  if(!st)return '';
  if(!st.key)return `<section class="block"><h2><i class="ic ic-spark"></i> Claude</h2><div class="pcard aicard"><div><b>Make cards and mock exams from your own notes</b><div class="sub">Claude reads your slides, everything you wrote on them, your blank pages and your reading highlights.</div></div><button class="btn primary" data-aikey>Add API key</button></div></section>`;
  const jobs=aiJobs().filter(j=>(j.code||'')===code).slice(0,5);
  return `<section class="block"><h2><i class="ic ic-spark"></i> Claude for this class</h2>
    <div class="aiacts"><button class="pcard aiact" data-aicards="${code}"><b>Cards from a lecture</b><span class="sub">Uses your notes and highlights · about $0.10</span></button>
      <button class="pcard aiact" data-aipic="${code}"><b><i class="ic ic-pic"></i> Picture cards</b><span class="sub">Arrow on a diagram: “What is this?” From slides, book pages or photos · about $0.03–0.25</span></button>
      <button class="pcard aiact" data-aiblank="${code}"><b>Blank-page session</b><span class="sub">Write what you remember, slides beside you · about $0.10</span></button>
      <button class="pcard aiact" data-aimock="${code}"><b>New mock exam</b><span class="sub">Pick lectures, get exam-style questions · about $0.20–0.60</span></button></div>
    ${aiJobRows(jobs)}</section>`;
}
/* key, spend and every recent job: on the ⚙ settings page */
function aiSettings(){
  const st=aiStatus();
  if(!st)return '';
  if(!st.key)return `<section class="block"><h2><i class="ic ic-spark"></i> Claude</h2><div class="pcard aicard"><div><b>No Claude key yet</b><div class="sub">Needed for cards, mock exams, blank-page checks and picture cards made by Claude.</div></div><button class="btn primary" data-aikey>Add API key</button></div></section>`;
  return `<section class="block"><div class="row-head"><h2><i class="ic ic-spark"></i> Claude</h2><span class="sub num">This month: $${(st.month.usd||0).toFixed(2)} · ${st.month.runs} run${st.month.runs===1?'':'s'}</span></div>
    <div class="sub">Model: Claude Opus 5.5 · <button class="linkbtn" data-aikey>Change key</button> · <button class="linkbtn" data-aikeydel>Remove key</button></div>
    ${aiJobs().length?`<h3 style="margin:12px 0 6px;font-size:13px">Recent jobs</h3>`:''}${aiJobRows(aiJobs().slice(0,8))}</section>`;
}
function aiDoneText(j){const r=j.result||{};
  if(j.kind==='pic')return j.added!=null?`${j.added} picture card${j.added===1?'':'s'} added · tap to see them`:'Adding…';
  if(j.kind==='mock')return `${(r.qs||[]).length} questions · ready`;
  if(j.kind==='blank')return `Score ${r.score}% · ${(r.missed||[]).length} missed point${(r.missed||[]).length===1?'':'s'}${j.added?' · cards added':''}`;
  return `${(r.cards||[]).length} cards${j.added?` · ${j.added} added`:' · tap to review'}`}

/* ---- picking a lecture ---- */
function aiLectures(code){
  const L=lecList().filter(f=>f.code===code&&f.blob&&!PPT_SKIP.test(f.name)).sort(lecSort).map(f=>({id:'cv'+f.id,name:lecName(f.name),thumb:f.thumb,ink:!!INKLIST['cv'+f.id]}));
  for(const [id,n] of Object.entries(NBS))if(!id.startsWith('cv')&&n.kind==='pdf'&&n.code===code)L.push({id,name:n.title||'PDF',thumb:n.thumb,ink:!!INKLIST[id]});
  return L;
}
/* a class page's buttons skip the class picker; with no lecture file yet, say so instead of an empty list */
function aiNeedLec(code,next){if(!aiReady()){aiKeySheet();return}if(!aiLectures(code).length){toast(`No lecture files for ${C[code]?C[code].short:'this class'} yet.`,3000);return}next(code)}
function aiClassPicker(title,next){
  const list=h('div',{class:'pickList'});
  for(const c of COURSES){const n=aiLectures(c.code).length;if(!n)continue;
    list.append(h('button',{class:'pickI',onclick:()=>next(c.code)},h('i',{style:{background:c.color}}),h('span',{},h('b',{},c.name),h('small',{},`${n} lecture${n===1?'':'s'}`))))}
  openSheet(h('h3',{},title),list,h('div',{class:'row end'},h('button',{class:'btn',onclick:closeSheet},'Cancel')));
}
function aiLecturePicker(code,title,hint,next){
  const list=h('div',{class:'pickList'});
  for(const x of aiLectures(code))list.append(h('button',{class:'pickI',onclick:()=>next(x)},x.thumb?h('img',{src:blobUrl(x.thumb),alt:'',loading:'lazy'}):h('i',{}),h('span',{},h('b',{},x.name),h('small',{},x.ink?'✎ You wrote on it':'No notes on it yet'))));
  openSheet(h('h3',{},title),h('p',{class:'small muted',style:{margin:0}},hint),list,h('div',{class:'row end'},h('button',{class:'btn',onclick:closeSheet},'Cancel')));
}
function aiCardsFor(id){
  const d=nbDocFor(id);if(!d)return;
  if(!lecStops(d).length){closeSheet();aiCardsGo(id,null);return}   // no 🔖 bookmark: the whole lecture, as before
  bpPickPart(id,'Cards from which part?',r=>aiCardsGo(id,r),true);
}
async function aiCardsGo(id,r){
  const d=nbDocFor(id);if(!d)return;
  const jid=await aiRun({kind:'cards',nb:id,code:d.code,title:d.title+(r?' · '+bpLabel(r).toLowerCase():''),n:r?14:20,reads:aiReads(d.code),have:aiHave(d.code),...(r?{from:r.from,to:r.to}:{})});
  if(jid)toast('Claude is reading your notes. Keep studying, it’ll tell you when the cards are ready.',4000);
}

/* ---- mock exam builder ---- */
function aiMockSheet(code){
  const L=aiLectures(code),chk=new Map();
  const list=h('div',{class:'pickList'});
  const rng={};
  for(const x of L){const cb=h('input',{type:'checkbox',checked:true});chk.set(x.id,cb);const r=bpTaught(x.id);if(r)rng[x.id]=[r.from,r.to];
    list.append(h('label',{class:'pickI aichk'},cb,h('span',{},h('b',{},x.name),h('small',{},[r?'Bookmarked: '+bpLabel(r)+' (taught so far)':'',x.ink?'✎ You wrote on it':''].filter(Boolean).join(' · ')))))}
  const n=h('select',{},...[15,20,30,40,50].map(v=>h('option',{value:v,selected:v===30},v+' questions')));
  const go=h('button',{class:'btn primary',onclick:async()=>{const lecs=[...chk].filter(([,cb])=>cb.checked).map(([id])=>id);
    if(!lecs.length){toast('Pick at least one lecture.');return}if(lecs.length>12){toast('Pick 12 lectures or fewer.');return}
    closeSheet();const ranges={};for(const id of lecs)if(rng[id])ranges[id]=rng[id];
    const jid=await aiRun({kind:'mock',code,lecs,ranges,n:+n.value,reads:aiReads(code),title:`${C[code].short} · Claude mock exam`});
    if(jid)toast('Claude is writing your exam. It takes a few minutes.',4000)}},'Make the exam');
  openSheet(h('h3',{},`Mock exam · ${C[code].name}`),h('p',{class:'small muted',style:{margin:0}},'Questions come from these lectures, what you wrote on them, and your highlighted readings for this class.'),list,
    h('div',{class:'row end'},n,h('span',{class:'grow'}),h('button',{class:'btn',onclick:closeSheet},'Cancel'),go));
}
const aiMocks=()=>aiJobs().filter(j=>j.kind==='mock'&&j.status==='done'&&j.result&&(j.result.qs||[]).length)
  .map(j=>({id:'ai'+j.id,code:j.code,title:j.result.title||'Claude mock exam',sub:'Made by Claude from your notes · '+new Date(j.createdAt).toLocaleDateString(undefined,{month:'short',day:'numeric'}),qs:j.result.qs.filter(q=>Array.isArray(q.o)&&q.o.length>=2),ai:j.id}));

/* ---- cards to review → add ---- */
function aiCardList(cards,code,src){
  const rows=cards.map((c,i)=>{const cb=h('input',{type:'checkbox',checked:true});
    return {c,cb,el:h('label',{class:'aicardrow'},cb,h('span',{},h('b',{},c.f),h('span',{},c.b),c.x?h('small',{},c.x):'',c.slide?h('small',{class:'muted'},'Slide '+c.slide):''))}});
  const add=async(jid)=>{const pick=rows.filter(r=>r.cb.checked);if(!pick.length){toast('Nothing picked.');return 0}
    for(const {c} of pick)FC.saveNote({type:'basic',f:c.f,b:c.b,x:c.x||'',code,wk:null,tags:['claude'],src:{k:'slide',id:src||'',p:c.slide||0},status:'active'});
    try{await aiDoc(jid).update({added:pick.length})}catch(e){}
    toast(`${pick.length} card${pick.length===1?'':'s'} added to ${C[code]?C[code].short:'your deck'}`,3000);return pick.length};
  return {el:h('div',{class:'aicards'},...rows.map(r=>r.el)),add,rows};
}
function aiCardsSheet(id){
  const j=AIJ[id],r=j.result||{},code=j.code||'';
  const L=aiCardList(r.cards||[],code,j.nb);
  const all=h('button',{class:'linkbtn',onclick:()=>{const on=!L.rows.every(x=>x.cb.checked);for(const x of L.rows)x.cb.checked=on}},'All / none');
  openSheet(h('h3',{},h('i',{class:'ic ic-spark'}),` ${(r.cards||[]).length} cards · ${j.title||''}`),h('p',{class:'small muted',style:{margin:0}},j.added?`You already added ${j.added} of these.`:'Untick the ones you don’t want, then add.'),all,L.el,
    h('div',{class:'row end'},h('button',{class:'btn',onclick:closeSheet},'Close'),h('button',{class:'btn primary',onclick:async()=>{if(await L.add(id))closeSheet()}},'Add to my cards')));
}

/* ---- class bookmarks: one lecture taught over several classes ----
   Lecture doc.stops = [{p:slide,at}] = "class ended on this slide" (🔖 in the lecture notebook).
   Blank page doc.bp = {lec,from,to}: the slides it covers (to 0 = to the end; no from = whole lecture, older pages).
   The server sends Claude only those slides, so a page about a third of the lecture isn't marked against all of it. */
const lecStops=d=>[...new Set(((d&&d.stops)||[]).map(s=>s.p|0).filter(n=>n>0))].sort((a,b)=>a-b);
const lecN=d=>d&&Array.isArray(d.sizes)&&d.sizes.length>1?d.sizes.length/2:0;
const bpRange=b=>b&&b.from?{from:b.from|0,to:b.to|0}:null;
const bpLabel=r=>!r?'Whole lecture':r.to?(r.from===r.to?`Slide ${r.from}`:`Slides ${r.from}–${r.to}`):`Slide ${r.from} to the end`;
const bpCovers=(r,x)=>!r||(r.from<=x.from&&(r.to===0||(x.to!==0&&r.to>=x.to)));
function bpParts(lecId){
  const d=nbDocFor(lecId),N=lecN(d),out=[];let a=1;
  for(const s of lecStops(d)){if(s<a||(N&&s>N))continue;out.push({from:a,to:s,stop:true});a=s+1}
  if(out.length&&(!N||a<=N))out.push({from:a,to:0});
  const done=bpFor(lecId).filter(([,n])=>n.bp.from||n.bp.whole).map(([,n])=>bpRange(n.bp));  // older pages without a range don't count
  out.forEach((x,i)=>{x.n=i+1;x.done=done.some(r=>bpCovers(r,x))});
  return out;
}
// which slides this blank page covers: the class parts from the bookmarks, the whole lecture, or "up to slide N"
function bpPickPart(lecId,head,go,forCards,cur){
  const d=nbDocFor(lecId);if(!d){toast('Couldn’t find that lecture.');return}
  const parts=bpParts(lecId),N=lecN(d);
  const same=x=>cur&&!cur.whole&&cur.from===x.from&&cur.to===x.to;
  const def=cur?parts.find(same):forCards?[...parts].reverse().find(x=>x.stop):parts.find(x=>x.stop&&!x.done)||parts.find(x=>!x.done);
  const pick=r=>{closeSheet();go(r)};
  const upTo=h('input',{type:'number',min:1,max:N||999,inputmode:'numeric',placeholder:'slide',value:cur&&cur.from&&cur.to?String(cur.to):'',style:{width:'80px'}});
  const from=h('input',{type:'number',min:1,max:N||999,inputmode:'numeric',value:cur&&cur.from?String(cur.from):'1',style:{width:'70px'}});
  openSheet(h('h3',{},head),
    h('p',{class:'small muted',style:{margin:0}},parts.length?'Claude only checks the slides you pick.':'No “class ended” bookmark in this lecture yet. If the class didn’t finish it, pick where you stopped so Claude doesn’t check the rest.'),
    ...parts.map(x=>h('button',{class:'pcard aiact'+(x===def?' on':''),onclick:()=>pick({from:x.from,to:x.to})},
      h('b',{},`${x.stop?'Class '+x.n:'The rest'} · ${bpLabel(x)}`),h('span',{class:'sub'},same(x)?'What this page covers now':x.done&&!forCards&&!cur?'✓ You already did a blank page for this part':x.stop?'Ends at your bookmark':'Not taught yet, or taught after your last bookmark'))),
    h('button',{class:'pcard aiact'+((cur?cur.whole:!parts.length)?' on':''),onclick:()=>pick(null)},h('b',{},'Whole lecture'+(N?` · ${N} slides`:'')),h('span',{class:'sub'},cur&&cur.whole?'What this page covers now':'Every slide counts')),
    h('div',{class:'bpRange'},h('span',{},'Slides'),from,h('span',{},'to'),upTo,h('button',{class:'btn',onclick:()=>{const a=Math.max(1,from.value|0),b=upTo.value|0;if(!b||b<a){toast('Type the last slide you covered.');upTo.focus();return}pick({from:a,to:N?Math.min(b,N):b})}},'Use these')),
    h('div',{class:'row end'},h('button',{class:'btn',onclick:closeSheet},'Cancel')));
}
// slides taught so far: up to the last 🔖 (null = no bookmark, or the last one is on the final slide = whole lecture)
function bpTaught(lecId){const d=nbDocFor(lecId),st=lecStops(d);if(!st.length)return null;const last=st[st.length-1],N=lecN(d);return N&&last>=N?null:{from:1,to:last}}
// new cards made from slides after the last 🔖 wait until that part is taught (cards she already studied stay)
if(typeof FC!=='undefined')FC.held=n=>{const s=n&&n.src;if(!s||s.k!=='slide'||!s.id||!(s.p>0))return false;const r=bpTaught(s.id);return !!r&&s.p>r.to};
function bpStopToggle(V){
  const P=[ACT(),V].find(x=>x&&x.doc&&(x.doc.kind==='cv'||x.doc.kind==='pdf'));if(!P)return;
  let n=0;for(const k of P.keys){if(k[0]==='p')n=+k.slice(1);if(k===P.cur)break}
  if(!n){toast('Scroll to the last slide of today’s class first.');return}
  const had=(P.doc.stops||[]).some(s=>s.p===n);
  const stops=had?(P.doc.stops||[]).filter(s=>s.p!==n):[...(P.doc.stops||[]),{p:n,at:Date.now()}].sort((a,b)=>a.p-b.p);
  nbSave({stops},P);NBS[P.id]={...(NBS[P.id]||P.doc),stops};bpPaintStops(P);bpStopSync(P);
  toast(had?`Bookmark on slide ${n} removed`:`Class ended on slide ${n}. Your next blank page for this lecture will cover up to here.`,3500);
}
function bpStopButton(V){
  const d=V.doc;if(d.kind!=='cv'&&d.kind!=='pdf')return null;
  return h('button',{class:'tbBtn bpStopB',title:'Class ended on this slide (bookmark for blank pages)','aria-label':'Class ended on this slide',onclick:e=>{e.stopPropagation();bpStopToggle(V)}},h('i',{class:'ic ic-bm'}),h('span',{class:'tbl'},' Class ended'));
}
// the bookmark button by the page number is filled when the slide on screen is where a class ended
function bpStopSync(V){if(!V||!V.stopB)return;let n=0;for(const k of V.keys||[]){if(k[0]==='p')n=+k.slice(1);if(k===V.cur)break}V.stopB.classList.toggle('on',!!n&&lecStops(V.doc).includes(n))}
function bpPaintStops(V){
  if(!V||!V.els)return;const st=new Set(lecStops(V.doc));
  for(const [k,el] of V.els){const on=k[0]==='p'&&st.has(+k.slice(1)),r=el.querySelector('.nbStop');
    if(on&&!r)el.append(h('button',{class:'nbStop',title:'Remove this bookmark',onclick:ev=>{ev.stopPropagation();if(confirm('Remove the “class ended here” bookmark?')){V.cur=k;bpStopToggle(V)}}},h('i',{class:'ic ic-bm'}),' Class ended here'));else if(!on&&r)r.remove()}
}

/* ---- blank-page sessions ---- */
function aiStartBlank(lecId,o={}){
  const ld=nbDocFor(lecId);if(!ld){toast('Couldn’t find that lecture.');return}
  bpPickPart(lecId,'Blank page · which part?',r=>aiMakeBlank(lecId,r,o));
}
async function aiMakeBlank(lecId,r,o={}){
  const ld=nbDocFor(lecId);if(!ld)return;
  const id=uidc('nb').toLowerCase().replace(/[^a-z0-9]/g,'');
  const doc={title:`Blank page · ${ld.title||'Lecture'}${r?' · '+bpLabel(r).toLowerCase():''}`,code:ld.code,kind:'blank',pages:o.voice?['v1','b1']:['b1'],blank:{b1:{paper:'plain'}},aspect:1.294,createdAt:Date.now(),bp:r?{lec:lecId,from:r.from,to:r.to}:{lec:lecId,whole:1}};
  try{await nbDoc(id).set(doc)}catch(e){toast('Couldn’t save. Check your connection.');return}
  NBS[id]=doc;closeSheet();location.hash='#nb-'+id;
}
const bpFor=lecId=>Object.entries(NBS).filter(([,n])=>n.bp&&n.bp.lec===lecId).sort((a,b)=>(b[1].createdAt||0)-(a[1].createdAt||0));
async function aiCheckBlank(bpId,o={}){
  const P=[NBV,NB2].find(x=>x&&x.id===bpId);
  const d=P?P.doc:NBS[bpId];if(!d||!d.bp)return;
  // older blank pages have no range: ask which part, so Claude doesn't mark it against the whole lecture
  if(!d.bp.from&&!d.bp.whole){bpPickPart(d.bp.lec,'Which slides does this page cover?',r=>{
    const bp=r?{lec:d.bp.lec,from:r.from,to:r.to}:{lec:d.bp.lec,whole:1};
    bpSetRange(bpId,r,{quiet:1}).then(ok=>{if(ok)aiCheckBlank(bpId,{go:1})})});return}
  // Dec 8: say which slides Claude will use, with a way to change them, before anything is sent
  if(!o.go){const lt=(nbDocFor(d.bp.lec)||{}).title||'the lecture';
    openSheet(h('h3',{},h('i',{class:'ic ic-spark'}),' Check with Claude'),
      h('p',{style:{margin:0}},'Claude will compare your page with ',h('b',{},bpChipText(d.bp).toLowerCase()),' of ',h('b',{},lt),'.'),
      h('div',{class:'row end'},h('button',{class:'btn',onclick:closeSheet},'Cancel'),h('span',{class:'grow'}),
        h('button',{class:'btn',onclick:()=>{closeSheet();bpChange(bpId,()=>aiCheckBlank(bpId,{go:1}))}},'Change slides'),
        h('button',{class:'btn primary',onclick:()=>{closeSheet();aiCheckBlank(bpId,{go:1})}},'Check')));
    return}
  try{await InkStore.flush&&InkStore.flush()}catch(e){}
  const rg=bpRange(d.bp);
  const jid=await aiRun({kind:'blank',bp:bpId,lec:d.bp.lec,code:d.code,title:(d.title||'').replace(/^Blank page · /,'')+(rg&&!/slide/i.test(d.title||'')?' · '+bpLabel(rg).toLowerCase():'')});
  if(jid){nbDoc(bpId).update({bpJob:jid}).catch(()=>{});toast('Claude is reading your page. Takes about a minute.',3500)}
}
function aiBlankSheet(id){
  const j=AIJ[id],r=j.result||{},code=j.code||'',lec=(j.p&&j.p.lec)||'';
  const jump=n=>{closeSheet();if(NBV&&NB2&&NB2.id===lec)nbJumpTo('p'+n,NB2);else if(NBV&&NBV.id===lec)nbJumpTo('p'+n,NBV);else{NBJUMP={id:lec,k:'p'+n};location.hash='#nb-'+lec}};
  const L=aiCardList(r.cards||[],code,lec);
  const sc=Math.max(0,Math.min(100,r.score|0));
  openSheet(h('h3',{},h('i',{class:'ic ic-spark'}),' Blank page · '+(j.title||'')),
    h('div',{class:'aiscore'},h('b',{class:'num',style:{color:sc>=80?'var(--ok,#15803d)':sc>=60?'#b45309':'var(--bad)'}},sc+'%'),h('span',{},r.summary||'')),
    (r.missed||[]).length?h('div',{class:'aisec'},h('h4',{},`Missed (${r.missed.length})`),...r.missed.map(m=>h('div',{class:'aimiss'},h('span',{},m.point),m.slide?h('button',{class:'linkbtn',onclick:()=>jump(m.slide)},'Slide '+m.slide):''))):'',
    (r.wrong||[]).length?h('div',{class:'aisec'},h('h4',{},'Mixed up'),...r.wrong.map(w=>h('div',{class:'aiwrong'},h('s',{},w.wrote),h('span',{},'→ '+w.fix)))):'',
    (r.covered||[]).length?h('details',{class:'aisec'},h('summary',{},`You got (${r.covered.length})`),h('ul',{},...r.covered.map(c=>h('li',{},c)))):'',
    (r.cards||[]).length?h('div',{class:'aisec'},h('h4',{},`Cards for what you missed (${r.cards.length})`),j.added?h('p',{class:'small muted'},`Added ${j.added} already.`):'',L.el):'',
    h('div',{class:'row end'},h('button',{class:'btn',onclick:closeSheet},'Close'),(r.cards||[]).length?h('button',{class:'btn primary',onclick:async()=>{if(await L.add(id))closeSheet()}},'Add these cards'):''));
}
// lectures she opened in the last 2 weeks with no blank-page session yet (classes that have started)
function bpDue(){
  const cut=Date.now()-14*864e5,out=[];
  for(const [id,n] of Object.entries(NBS)){
    if(!(n.kind==='cv'||n.kind==='pdf')||!n.openedAt||n.openedAt<cut||PPT_SKIP.test(n.title||'')||/syllabus|cue cards|numbering|paper|article|rubric|assignment|template|guide/i.test(n.title||''))continue;
    const parts=bpParts(id),open=parts.filter(x=>x.stop&&!x.done),lastStop=Math.max(0,...(n.stops||[]).map(s=>s.at||0));
    if(parts.length?!open.length:bpFor(id).length)continue;
    if(n.bpSkip&&n.bpSkip>lastStop)continue;
    out.push({id,...n,part:open[0]||null});
  }
  return out.sort((a,b)=>b.openedAt-a.openedAt);
}
function bpTodayCard(){
  if(!aiReady())return '';
  const L=bpDue();if(!L.length)return '';
  return `<div class="pcard bpday"><div class="fch"><div><h3>Blank pages to do</h3><div class="sub">Write or say what you remember from each lecture, slides beside you. Claude checks it.</div></div></div>
    <div class="list">${L.slice(0,4).map(n=>`<div class="fcrow">${fcChip(n.code)}<div class="fcrn"><b>${esc(n.title||'Lecture')}</b><span class="sub">${n.part?esc(bpLabel(n.part))+' · ':''}Opened ${esc(cvAgo(new Date(n.openedAt).toISOString()))}</span></div><button class="btn" data-bptalk="${esc(n.id)}" title="Say it out loud"><i class="ic ic-mic"></i> Talk</button><button class="btn primary" data-bpstart="${esc(n.id)}">Write</button><button class="linkbtn" data-bpskip="${esc(n.id)}">Skip</button></div>`).join('')}</div>
    ${L.length>4?`<div class="sub">+ ${L.length-4} more</div>`:''}</div>`;
}

/* ---- which slides a blank page covers: see and change them after it's made (Dec 8, her ask) ----
   Top-bar chip "Slides 5–12" → Show these slides / Change slides. Changing renames the page, moves the slides
   beside it, and never touches the class bookmarks. An old Claude result stays; she re-checks when she wants. */
const bpChipText=bp=>bp.whole?'Whole lecture':bp.from?bpLabel(bpRange(bp)):'Which slides?';
function bpChip(V){
  const d=V.doc;if(!d.bp||!d.bp.lec)return null;
  const b=V.bpB=h('button',{class:'tbBtn bpRangeB',title:'Slides this blank page is about',onclick:e=>{e.stopPropagation();bpChipSheet(V.id)}},h('span',{class:'num'},bpChipText(d.bp)),' ▾');
  return b;
}
function bpChipSheet(bpId){
  const P=[NBV,NB2].find(x=>x&&x.id===bpId),d=P?P.doc:NBS[bpId];if(!d||!d.bp)return;
  const lt=(nbDocFor(d.bp.lec)||{}).title||'Lecture';
  openSheet(h('h3',{},'This blank page is about'),h('p',{class:'small muted',style:{margin:0}},`${lt} · ${bpChipText(d.bp)}`),
    h('button',{class:'pcard aiact',onclick:()=>{closeSheet();bpShowSlides(d.bp)}},h('b',{},'Show these slides'),h('span',{class:'sub'},'Opens them beside your page, at the first one')),
    h('button',{class:'pcard aiact',onclick:()=>{closeSheet();bpChange(bpId)}},h('b',{},'Change slides'),h('span',{class:'sub'},'Picked the wrong ones? Claude will only check the new ones.')),
    h('div',{class:'row end'},h('button',{class:'btn',onclick:closeSheet},'Close')));
}
function bpShowSlides(bp){
  const k='p'+Math.max(1,bp.from|0);
  if(NB2&&NB2.id===bp.lec){nbJumpTo(k,NB2);return}
  if(NBV&&NBV.id===bp.lec){nbJumpTo(k,NBV);return}
  if(NBV)openSecond(bp.lec,k);
}
function bpChange(bpId,then){
  const P=[NBV,NB2].find(x=>x&&x.id===bpId),d=P?P.doc:NBS[bpId];if(!d||!d.bp)return;
  bpPickPart(d.bp.lec,'Which slides is this page about?',r=>bpSetRange(bpId,r).then(ok=>{if(ok&&then)then()}),false,d.bp.whole?{whole:1}:bpRange(d.bp));
}
async function bpSetRange(bpId,r,o={}){
  const P=[NBV,NB2].find(x=>x&&x.id===bpId),d=P?P.doc:NBS[bpId];if(!d||!d.bp)return false;
  const lec=d.bp.lec,bp=r?{lec,from:r.from,to:r.to}:{lec,whole:1};
  const base=(d.title||'Blank page').replace(/ · (slides? \d+.*|whole lecture)$/i,'');
  const title=r?`${base} · ${bpLabel(r).toLowerCase()}`:base;
  try{await nbDoc(bpId).update({bp,title})}catch(e){toast('Couldn’t save. Check your connection.');return false}
  NBS[bpId]={...(NBS[bpId]||d),bp,title};
  if(P){P.doc={...P.doc,bp,title};if(P.local&&('bp' in P.local||'title' in P.local))P.local={...P.local,bp,title};
    if(P===NBV){const t=nbView.querySelector('.nbTitle b');if(t)t.textContent=title}
    if(P.bpB)P.bpB.firstChild.textContent=bpChipText(bp);
    const hb=P.head&&P.head.querySelector('b');if(hb)hb.textContent=title}
  if(!o.quiet){bpShowSlides(bp);toast(`This page is now about ${bpChipText(bp).toLowerCase()}.${d.bpJob?' Tap Check with Claude to check it again.':''}`,3500)}
  return true;
}

/* ---- the notebook's ✦ button ---- */
function aiNbButton(V){
  const d=V.doc;
  if(d.bp)return h('button',{class:'tbBtn primary aiChk',title:'Check this blank page with Claude',onclick:e=>{e.stopPropagation();aiCheckBlank(V.id)}},h('i',{class:'ic ic-spark'}),' Check with Claude');
  if(d.kind!=='cv'&&d.kind!=='pdf')return null;
  return h('button',{class:'tbBtn aiB',title:'Claude',onclick:e=>{e.stopPropagation();aiNbSheet(V.id)}},h('i',{class:'ic ic-spark'}),' Claude');
}
function aiNbSheet(id){
  const d=nbDocFor(id);if(!d)return;const past=bpFor(id);
  const st=lecStops(d);
  openSheet(h('h3',{},h('i',{class:'ic ic-spark'}),' '+(d.title||'Lecture')),
    st.length?h('p',{class:'small muted',style:{margin:0}},`Classes ended on slide ${st.join(', ')}.`):'',
    typeof tutorOpen==='function'&&d.code?h('button',{class:'pcard aiact',onclick:()=>{closeSheet();tutorOpen({code:d.code,lec:id,lecTitle:d.title||''})}},h('b',{},'Ask the tutor'),h('span',{class:'sub'},'Chat about this lecture: explain a slide, quiz you, compare two things.')):'',
    h('button',{class:'pcard aiact',onclick:()=>aiStartBlank(id)},h('b',{},'Blank page (write or talk)'),h('span',{class:'sub'},'A blank page opens with these slides beside it. Write, draw or say everything you remember, then tap “Check with Claude”.')),
    h('button',{class:'pcard aiact',onclick:()=>{if(!aiReady()){aiKeySheet();return}aiCardsFor(id)}},h('b',{},'Make cards from this lecture'),h('span',{class:'sub'},'Uses the slides, everything you wrote on them and your highlighted readings. You pick which to keep.')),
    h('button',{class:'pcard aiact',onclick:()=>{if(picNeedKey())return;const V=[NBV,NB2].find(P=>P&&P.id===id),m=V&&/^p(\d+)$/.exec(V.cur||'');picLectureSheet(d.code||'',{id,name:d.title||'Lecture'},m?m[1]:'')}},h('b',{},h('i',{class:'ic ic-pic'}),' Picture cards'),h('span',{class:'sub'},'Claude covers the labels and points an arrow at each part: “What is this?”. Straight into your cards.')),
    past.length?h('div',{class:'aisec'},h('h4',{},'Your blank pages for this lecture'),...past.map(([bid,n])=>{const j=n.bpJob&&AIJ[n.bpJob];
      return h('div',{class:'aimiss'},h('a',{href:'#nb-'+bid,onclick:closeSheet},new Date(n.createdAt).toLocaleDateString(undefined,{month:'short',day:'numeric'})+(bpRange(n.bp)?' · '+bpLabel(bpRange(n.bp)):'')),h('span',{class:'sub'},j&&j.status==='done'?`Score ${j.result.score}%`:'Not checked yet'),j&&j.status==='done'?h('button',{class:'linkbtn',onclick:()=>aiBlankSheet(n.bpJob)},'See feedback'):'')})):'',
    h('div',{class:'row end'},h('button',{class:'btn',onclick:closeSheet},'Close')));
}

/* ---- clicks on the planner/cards screens ---- */
pv.addEventListener('click',e=>{
  const t=e.target.closest('[data-aikey],[data-aikeydel],[data-aicards],[data-aimock],[data-aiblank],[data-aiopen],[data-bpstart],[data-bptalk],[data-bpskip],[data-aipic]');if(!t)return;const d=t.dataset;
  if(t.hasAttribute('data-aikey'))aiKeySheet();
  else if(t.hasAttribute('data-aikeydel')){if(confirm('Remove your Claude API key from the server?'))fetch('/api/ai/key',{method:'DELETE'}).then(()=>{toast('Key removed');aiStatus(true)})}
  else if(t.hasAttribute('data-aicards')){const go=code=>aiLecturePicker(code,'Cards from which lecture?','Claude writes up to 20 cards; you pick which to keep.',x=>aiCardsFor(x.id));d.aicards?aiNeedLec(d.aicards,go):aiClassPicker('Cards from which class?',go)}
  else if(t.hasAttribute('data-aimock')){if(d.aimock)aiNeedLec(d.aimock,aiMockSheet);else aiClassPicker('Mock exam for which class?',code=>aiMockSheet(code))}
  else if(t.hasAttribute('data-aiblank')){const go=code=>aiLecturePicker(code,'Which lecture?','A blank page opens with the slides beside it.',x=>aiStartBlank(x.id));d.aiblank?aiNeedLec(d.aiblank,go):aiClassPicker('Blank page for which class?',go)}
  else if(t.hasAttribute('data-aipic'))picSheet(d.aipic||null);
  else if(d.aiopen)aiOpen(d.aiopen);
  else if(d.bpstart)aiStartBlank(d.bpstart);
  else if(d.bptalk)aiStartBlank(d.bptalk,{voice:1});
  else if(d.bpskip)nbDoc(d.bpskip).update({bpSkip:Date.now()}).then(()=>{NBS[d.bpskip]={...NBS[d.bpskip],bpSkip:Date.now()};render()}).catch(()=>{});
});
