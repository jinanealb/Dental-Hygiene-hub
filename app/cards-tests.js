/* ---------- Cards by test: Cards → class → "By test" → Study / Cram one test's cards (Dec 15 2026, her ask) ----------
   Which test a card belongs to, without her sorting anything:
   1. its tags: a test name ("Test 1", "Quiz 1", "Midterm", "Final") → that test;
      a lesson ("L1", "Module 2", "M5", "1a", "Day 3") → every test that lesson is on (COURSES lessons[].on);
   2. its lecture (note.src.id): the lecture's number (Lec 2 / L2, else the Canvas module number) or its words
      → the matching lesson → that lesson's tests. A lecture/module named after a test ("Test 1 Review") → that test.
   Midterms/finals follow the syllabus, so they also hold the earlier tests' cards (her choice).
   She can fix the lectures of a test in its sheet: S.settings.fcTestLecs {"CODE:key":[lecture ids]} replaces the guess
   for lecture-based cards of that test (tag-based cards always count). Cards written in Claude Code (packs) should carry
   the test tag ("Test 1") and the lesson tag ("Module 2"), so they land in the right place. */
const FCT_STOP=new Set('with from that this their your about into what when which part chapter lecture lesson module notes note slide slides review intro introduction basic pdf docx pptx and the for are other types type day'.split(' '));
const fctWords=s=>String(s||'').toLowerCase().match(/[a-z]{4,}/g)?.map(w=>w.replace(/(?<=[a-z]{4})(es|s)$/,'')).filter(w=>!FCT_STOP.has(w))||[];
/* "1 · Dentitions…" → {keys:['1'],day:false}; "L3–4 · …" → ['3','4']; "M6 · …" → ['6']; "1a · …" → ['1a']; "Day 2 · …" → day; "Nov 23 · …" → none */
function fctLessonKeys(t){
  const lab=String(t||'').split(' · ')[0].trim();if(lab===t)return {keys:[],day:false};
  let m=lab.match(/^day\s*(\d+)$/i);if(m)return {keys:[m[1]],day:true};
  m=lab.match(/^(?:L|M|Module\s*)?(\d+)([a-z]?)(?:\s*[–-]\s*(\d+))?$/i);if(!m)return {keys:[],day:false};
  if(m[3]){const k=[];for(let i=+m[1];i<=+m[3]&&k.length<10;i++)k.push(String(i));return {keys:k,day:false}}
  return {keys:[m[1]+(m[2]||'').toLowerCase()],day:false};
}
/* test kind + number from a label or tag: "Quiz 1" → {k:'test',n:'1'}; "Midterm exam" → {k:'midterm'}; "Test (open book)" → {k:'test'} */
function fctKind(s){
  const t=String(s||'').toLowerCase().replace(/\(.*?\)/g,' ');
  const k=/\bmid-?term/.test(t)?'midterm':/\bfinal\b/.test(t)?'final':/\bbell/.test(t)?'bell':/\b(test|quiz|exam)\b/.test(t)?'test':'';
  if(!k)return null;const n=(t.match(/\b(?:test|quiz|exam|midterm|final)\s*#?\s*(\d+)\b/)||[])[1]||'';return {k,n};
}
const FCT={v:null};   // cache, rebuilt when cards, lectures or her picks change
FC.onChange(()=>{FCT.v=null});
function fctTests(code){
  return ITEMS.filter(i=>i.code===code&&isTest(i)).map(it=>({it,kind:it.type==='midterm'?{k:'midterm',n:''}:it.type==='final'?{k:'final',n:''}:fctKind(it.title)||{k:'x'+it.key,n:''}}));
}
/* tests a piece of text names (a tag, a lecture name) */
function fctNamed(text,tests){
  const w=fctKind(text);if(!w)return [];
  if(!/^(test|quiz|exam|midterm|final|bell)/i.test(String(text).trim())&&!/\b(test|quiz)\s*#?\s*\d/i.test(text))return [];   // "Test 1 Review", not "tested on…"
  const same=tests.filter(t=>t.kind.k===w.k);
  return same.filter(t=>t.kind.n===w.n||(same.length===1&&(!t.kind.n||!w.n||w.n==='1'))).map(t=>t.it.key);
}
/* the lesson(s) a tag points at: "L1", "Module 2", "M5", "1a", "Day 3", "Lec 4" */
function fctTagLessons(tag,lessons){
  const m=String(tag).trim().match(/^(?:l|lec|lecture|m|module|day|lesson)?\s*#?\s*(\d+[a-z]?)$/i);if(!m)return [];
  const k=m[1].toLowerCase();return lessons.filter(l=>l.k.keys.includes(k));
}
function fctLecInfo(id){
  const f=id.startsWith('cv')&&LEC&&LEC.files&&LEC.files[id.slice(2)];
  const name=typeof lsnLecTitle==='function'?lsnLecTitle(id):(NBS[id]&&NBS[id].title)||'Lecture';
  return {id,name,module:f?String(f.module||''):''};
}
/* best lesson for a lecture: its "Lec 2"/"L2" number → its words → its Canvas module number */
function fctLecLessons(L,lessons){
  const numbered=lessons.filter(l=>l.k.keys.length&&!l.k.day);
  if(numbered.length){
    const ns=[...L.name.matchAll(/\b(?:lec(?:ture)?|l)\s*[-#.]?\s*(\d+)\b/gi)].map(m=>m[1]);
    const hit=numbered.filter(l=>ns.some(n=>l.k.keys.includes(n)));if(hit.length)return hit;
  }
  const df={};for(const l of lessons)for(const w of new Set(l.w))df[w]=(df[w]||0)+1;
  const lw=new Set(fctWords(L.name+' '+L.module.replace(/^module\s*\d+[a-z]?/i,'')));
  const sc=lessons.map(l=>({l,s:[...new Set(l.w)].filter(w=>lw.has(w)).reduce((a,w)=>a+1/df[w],0)})).sort((a,b)=>b.s-a.s);
  if(sc[0]&&sc[0].s>=1&&(!sc[1]||sc[0].s>sc[1].s))return [sc[0].l];
  if(numbered.length){const m=L.module.match(/module\s*(\d+[a-z]?)/i)||L.name.match(/module\s*(\d+[a-z]?)/i);
    if(m){const hit=numbered.filter(l=>l.k.keys.includes(m[1].toLowerCase()));if(hit.length)return hit}}
  return [];
}
/* {byTest:{key:Set(note ids)}, lecGuess:{key:Set(lecture ids)}, lecs:[{id,name}], none:n} for one class */
function fctIndex(code){
  const sig=JSON.stringify((S.settings||{}).fcTestLecs||{})+':'+Object.keys((LEC&&LEC.files)||{}).length+':'+ITEMS.length+':'+Object.keys(NBS).length;
  if(FCT.v&&FCT.v.code===code&&FCT.v.sig===sig)return FCT.v.r;
  const c=C[code]||{lessons:[]},tests=fctTests(code);
  const lessons=(c.lessons||[]).map(l=>({l,k:fctLessonKeys(l.t),w:fctWords(l.t.split(' · ').slice(-1)[0]),on:l.on||[]}));
  const picks=((S.settings||{}).fcTestLecs)||{};
  const lecMap=new Map();
  const addLec=id=>{if(!lecMap.has(id))lecMap.set(id,fctLecInfo(id))};
  if(typeof aiLectures==='function')for(const x of aiLectures(code))addLec(x.id);
  const notes=[...FC.notes].filter(([,n])=>(n.code||'')===code&&n.status!=='inbox');
  for(const [,n] of notes){const s=n.src;if(s&&s.id&&(s.k==='slide'||s.k==='blank'))addLec(s.id)}
  const lecGuess={};for(const t of tests)lecGuess[t.it.key]=new Set();
  const lecTests=new Map();
  for(const [id,L] of lecMap){
    const ks=new Set(fctNamed(L.name,tests).concat(fctNamed(L.module.replace(/^module\s*\d+[a-z]?\s*[_:-]?\s*/i,''),tests)));
    for(const l of fctLecLessons(L,lessons))for(const k of l.on)ks.add(k);
    for(const k of ks)if(lecGuess[k])lecGuess[k].add(id);
  }
  for(const t of tests){const k=t.it.key,p=picks[code+':'+k];
    for(const id of (p?new Set(p):lecGuess[k])){if(!lecTests.has(id))lecTests.set(id,new Set());lecTests.get(id).add(k)}}
  const byTest={};for(const t of tests)byTest[t.it.key]=new Set();
  let none=0;
  for(const [nid,n] of notes){
    const ks=new Set();
    for(const tag of n.tags||[]){for(const k of fctNamed(tag,tests))ks.add(k);for(const l of fctTagLessons(tag,lessons))for(const k of l.on)ks.add(k)}
    const s=n.src;if(s&&s.id&&lecTests.has(s.id))for(const k of lecTests.get(s.id))ks.add(k);
    let any=false;for(const k of ks)if(byTest[k]){byTest[k].add(nid);any=true}
    if(!any)none++;
  }
  /* midterm/final follow the syllabus: they also hold the cards of tests whose lessons they cover */
  for(const t of tests)if(t.kind.k==='midterm'||t.kind.k==='final'){
    for(const o of tests)if(o!==t&&o.kind.k!=='midterm'&&o.kind.k!=='final'&&lessons.some(l=>l.on.includes(o.it.key))&&lessons.filter(l=>l.on.includes(o.it.key)).every(l=>l.on.includes(t.it.key)))
      for(const nid of byTest[o.it.key])byTest[t.it.key].add(nid);
  }
  const r={tests,byTest,lecGuess,lecs:[...lecMap.values()],none};
  FCT.v={code,sig,r};return r;
}
function fctCards(code,key){const ix=fctIndex(code),s=ix.byTest[key];return s?FC.list({code,inbox:false,nids:s}).filter(c=>!c.sus):[]}
/* "By test" section on the class page */
function fcTestSection(code){
  if(!code||!C[code])return '';
  const ix=fctIndex(code);if(!ix.tests.length)return '';
  const t0=iso(today0()),now=Date.now();
  const rows=ix.tests.slice().sort((a,b)=>{const pa=a.it.d&&a.it.d<t0?2:a.it.d?0:1,pb=b.it.d&&b.it.d<t0?2:b.it.d?0:1;return pa-pb||byDate(a.it,b.it)}).map(({it})=>{
    const cs=fctCards(code,it.key),due=cs.filter(c=>c.st!==FSRS.State.New&&FC.F.isDue(c,now)).length,fresh=cs.filter(c=>c.st===FSRS.State.New).length;
    const past=it.d&&it.d<t0;
    const when=it.d?`${esc(fmtD(it.d))}${past?' · done':(()=>{const n=daysUntil(it.d);return ` · <span class="${n<=7?'soon':''}">${n===0?'today':n===1?'tomorrow':`in ${n} days`}</span>`})()}`:'Date not set';
    return `<button class="fctrow${past?' past':''}" data-fctest="${esc(code)}:${esc(it.key)}"><span class="fcrn"><b>${esc(shortT(it))}</b><span class="sub">${when}</span></span>
      <span class="fcdue num">${cs.length?`${cs.length} card${cs.length===1?'':'s'}${due?` · <b>${due}</b> due`:''}${fresh?` · ${fresh} new`:''}`:'No cards yet'}</span></button>`}).join('');
  return `<section class="block"><h2>By test</h2><div class="list">${rows}</div>
    ${ix.none?`<div class="sub" style="margin-top:6px">${ix.none} card${ix.none===1?' isn’t':'s aren’t'} linked to a test yet (no test tag and no lecture). They’re still in Study and Cram above.</div>`:''}</section>`;
}
function fcTestSheet(code,key){
  const ix=fctIndex(code),t=ix.tests.find(x=>x.it.key===key);if(!t){toast('That test is gone.');return}
  const it=t.it,cs=fctCards(code,key),label=`${shortT(it)} · ${C[code].short}`,now=Date.now();
  const due=cs.filter(c=>c.st!==FSRS.State.New&&FC.F.isDue(c,now)).length,fresh=FC.queue({code,nids:ix.byTest[key]},1e9).fresh.length;
  const study=h('button',{class:'btn primary',disabled:!(due+fresh),onclick:()=>{closeSheet();fcStudy({code,nids:ix.byTest[key]},label,true)}},`Study${due+fresh?' '+(due+fresh):''}`);
  const cram=h('button',{class:'btn',disabled:!cs.length,onclick:()=>{closeSheet();fcCram(cs,label)}},`Cram all ${cs.length}`);
  /* lectures on this test: her picks, else the guess */
  const p=((S.settings||{}).fcTestLecs||{})[code+':'+key],cur=new Set(p||ix.lecGuess[key]||[]);
  const chk=new Map(),list=h('div',{class:'pickList'});
  for(const L of ix.lecs.slice().sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}))){
    const n=FC.list({code,inbox:false}).filter(c=>c.note.src&&c.note.src.id===L.id).length;
    const cb=h('input',{type:'checkbox',checked:cur.has(L.id)});chk.set(L.id,cb);
    list.append(h('label',{class:'pickI aichk'},cb,h('span',{},h('b',{},L.name),h('small',{},n?`${n} card${n===1?'':'s'} from it`:'No cards from it yet'))));
  }
  const save=h('button',{class:'btn',onclick:()=>{const ids=[...chk].filter(([,c])=>c.checked).map(([id])=>id);
    const all=S.settings.fcTestLecs={...(S.settings.fcTestLecs||{})};all[code+':'+key]=ids;settingsDoc().set({...S.settings}).catch(()=>{});
    closeSheet();toast('Saved',1400);render()}},'Save lectures');
  const reset=p?h('button',{class:'btn ghost',onclick:()=>{const all=S.settings.fcTestLecs={...(S.settings.fcTestLecs||{})};delete all[code+':'+key];
    settingsDoc().set({...S.settings}).catch(()=>{});closeSheet();toast('Back to the automatic guess',1600);render()}},'Undo my changes'):'';
  openSheet(h('h3',{},label),
    h('p',{class:'small muted',style:{margin:0}},[it.d?fmtD(it.d):'Date not set',it.note||''].filter(Boolean).join(' · ')),
    h('div',{class:'row'},study,cram),
    h('p',{class:'small muted',style:{margin:0}},'Study = due + new cards for this test (keeps your schedule). Cram = all of them shuffled; your schedule doesn’t change.'),
    ix.lecs.length?h('details',{class:'fctlecs'},h('summary',{},'Which lectures are on this test?'),
      h('p',{class:'small muted',style:{margin:'4px 0'}},`Cards from the ticked lectures count for this test, plus cards tagged “${shortT(it)}”.${p?' (You changed this list.)':' (Guessed from the syllabus.)'}`),
      list,h('div',{class:'row end'},reset,save)):'',
    h('div',{class:'row end'},h('button',{class:'btn',onclick:closeSheet},'Close')));
}
pv.addEventListener('click',e=>{const t=e.target.closest('[data-fctest]');if(!t)return;const [code,...k]=t.dataset.fctest.split(':');fcTestSheet(code,k.join(':'))});
