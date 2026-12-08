/* ================= Notes: lecture notebooks (GoodNotes-style) =================
   Lectures come from Canvas (server doc "lectures"); each one opens as a notebook you write on with the Pencil.
   Notebook settings live in docs data/users/<uid>/nb/<id> (title, class, file, page list, blank pages).
   Ink lives in the ink store (see app/ink.js), notebook id = doc id. */
let LEC=null,NBS={},NBSEEN={all:'',ids:{}},INKLIST={},inkListAt=0,notesFilter='all';
const nbDoc=id=>S.db.doc(`data/users/${S.uid}/nb/${id}`);
const NCACHE='cs-notes-cache';
try{const c=JSON.parse(localStorage.getItem(NCACHE)||'null');if(c){LEC=c.LEC||null;NBS=c.NBS||{};NBSEEN={all:'',ids:{},...(c.NBSEEN||{})}}}catch(e){}
let ncT=0;const saveNC=()=>{clearTimeout(ncT);ncT=setTimeout(()=>{try{localStorage.setItem(NCACHE,JSON.stringify({LEC,NBS,NBSEEN}))}catch(e){}},500)};
function notesInit(){
  if(!S.db||!S.uid)return;
  S.db.doc(`data/users/${S.uid}/lectures`).onSnapshot(s=>{LEC=s.exists?s.data():null;saveNC();if(route().startsWith('notes'))render()},()=>{});
  S.db.collection(`data/users/${S.uid}/nb`).onSnapshot(s=>{NBS={};for(const d of s.docs)NBS[d.id]=d.data();saveNC();if(route().startsWith('notes'))render();for(const P of [NBV,NB2])if(P&&NBS[P.id])P.doc={...NBS[P.id],...P.local}},()=>{});
  S.db.doc(`data/users/${S.uid}/nbseen`).onSnapshot(s=>{NBSEEN={all:'',ids:{},...(s.exists?s.data():{})};saveNC();if(route().startsWith('notes'))render()},()=>{});
}
function refreshInkList(){if(Date.now()-inkListAt<60000)return;inkListAt=Date.now();fetch('/api/ink/list',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(j=>{if(j){INKLIST=j.notebooks||{};if(route().startsWith('notes'))render()}},()=>{})}
const lecList=()=>Object.values((LEC&&LEC.files)||{}).filter(f=>!f.gone);
const lecSort=(a,b)=>(a.mpos||0)-(b.mpos||0)||String(a.module).localeCompare(String(b.module))||(a.pos||0)-(b.pos||0)||String(a.name).localeCompare(String(b.name));
const lecNew=f=>!NBS['cv'+f.id]&&!NBSEEN.ids[f.id]&&(f.firstSeen||'')>(NBSEEN.all||'');
const lecName=n=>String(n||'').replace(/\.(pdf|pptx?|docx?)$/i,'').replace(/[_]+/g,' ').trim();
const KINDTXT={pdf:'PDF',pptx:'PowerPoint',ppt:'PowerPoint',docx:'Word',doc:'Word'};
/* ---- Explanations: plain-language notes Claude writes in a chat session (no API key, no cost per use).
   Files: repo explain/ (index.json + <file>.md). deploy.sh copies them to /opt/chairside/vendor/explain/.
   /vendor is cache-first in the service worker, so URLs carry ?b=<app build> (every deploy = fresh copy, offline after). */
let XPL=null,xplAt=0;
try{XPL=JSON.parse(localStorage.getItem('cs-xpl')||'null')}catch(e){}
const xplUrl=f=>'/vendor/explain/'+encodeURIComponent(f)+'?b='+encodeURIComponent((window.__LOCAL__&&window.__LOCAL__.build)||'');
function loadXpl(){if(Date.now()-xplAt<300000)return;xplAt=Date.now();fetch(xplUrl('index.json')).then(r=>r.ok?r.json():null).then(j=>{if(!Array.isArray(j))return;const t=JSON.stringify(j);if(t===JSON.stringify(XPL))return;XPL=j;try{localStorage.setItem('cs-xpl',t)}catch(e){}if(route().startsWith('notes'))render()},()=>{})}
const xplOf=code=>(XPL||[]).filter(x=>x&&x.code===code&&x.file);
const xplFor=f=>xplOf(f.code).find(x=>{if(!x.match)return false;try{return new RegExp(x.match,'i').test(lecName(f.name))}catch(e){return false}});
function mdLite(src){
  src=String(src).replace(/^---\n[\s\S]*?\n---\n/,'');
  const inl=t=>esc(t).replace(/\*\*(.+?)\*\*/g,'<b>$1</b>').replace(/(^|[^*\w])\*([^*\s][^*]*?)\*/g,'$1<i>$2</i>').replace(/`([^`]+)`/g,'<code>$1</code>');
  let out='',list=null,para=[];
  const fp=()=>{if(para.length){out+=`<p>${inl(para.join(' '))}</p>`;para=[]}},cl=()=>{if(list){out+=`</${list}>`;list=null}};
  for(const raw of src.split('\n')){
    const ln=raw.replace(/\s+$/,'');let m;
    if(!ln.trim()){fp();cl();continue}
    if(m=ln.match(/^(#{1,4})\s+(.*)/)){fp();cl();const n=Math.min(m[1].length+1,5);out+=`<h${n}>${inl(m[2])}</h${n}>`;continue}
    if(m=ln.match(/^(\s*)[-*]\s+(.*)/)){fp();if(list!=='ul'){cl();out+='<ul>';list='ul'}out+=`<li${m[1].length>=2?' class="in"':''}>${inl(m[2])}</li>`;continue}
    if(m=ln.match(/^\s*\d+[.)]\s+(.*)/)){fp();if(list!=='ol'){cl();out+='<ol>';list='ol'}out+=`<li>${inl(m[1])}</li>`;continue}
    if(m=ln.match(/^>\s?(.*)/)){fp();cl();out+=`<blockquote>${inl(m[1])}</blockquote>`;continue}
    cl();para.push(ln.trim());
  }
  fp();cl();return out;
}
async function openXpl(file){
  const x=(XPL||[]).find(e=>e&&e.file===file)||{title:'Explanation'};
  const el=document.createElement('div');el.className='xplDoc';
  el.innerHTML=`<div class="xplTop"><h3>${esc(x.title||'Explanation')}</h3><button type="button" class="btn" data-x="close">Close</button></div><div class="xplBody sub">Loading…</div>`;
  el.addEventListener('click',e=>{if(e.target.closest('[data-x=close]'))closeSheet()});
  openSheet(el);
  const body=el.querySelector('.xplBody');
  try{const r=await fetch(xplUrl(file));if(!r.ok)throw 0;body.className='xplBody';body.innerHTML=mdLite(await r.text())}
  catch(e){body.textContent='Couldn’t load this explanation. Check your connection.'}
}
const thumbOf=f=>f&&f.thumb?`<img loading="lazy" decoding="async" src="${esc(blobUrl(f.thumb))}" alt="">`:'';
function lecCard(f){
  const id='cv'+f.id,nb=NBS[id],ink=INKLIST[id],ready=!!f.blob;
  const upd=nb&&f.blob&&nb.blob&&nb.blob!==f.blob;
  return `<button class="lec${ready?'':' off'}" ${ready?`data-nbopen="${id}"`:`data-nbwait="${esc(f.kind)}"`} style="--c:${C[f.code].color}">
    <span class="th">${thumbOf(f)||`<i class="ph">${KINDTXT[f.kind]||'File'}</i>`}<span class="flags">${lecNew(f)?'<span class="pill new">New</span>':''}${ink?'<span class="pill ink">✎</span>':''}</span></span>
    <span class="lt">${esc(lecName(f.name))}</span>
    <span class="lm"><span class="lk k-${esc(f.kind)}">${KINDTXT[f.kind]||'File'}</span>${upd?'<span class="pill">New version</span>':''}${xplFor(f)?`<span class="xplChip" data-xpl="${esc(xplFor(f).file)}">Explain</span>`:''}${!ready?`<span class="sub">${f.status==='failed'?'Couldn’t download yet':f.status==='convfailed'?'Couldn’t convert this file':f.kind==='pdf'?'Downloading…':'Converting to PDF…'}</span>`:''}</span>
  </button>`;
}
function ownCard(id,nb){
  const th=nb.kind==='blank'?'<i class="ph paper"></i>':nb.thumb?`<img decoding="async" src="${esc(blobUrl(nb.thumb))}" alt="">`:'<i class="ph">PDF</i>';
  return `<button class="lec own" data-nbopen="${id}" style="--c:${C[nb.code]?C[nb.code].color:'#888'}"><span class="th">${th}<span class="flags">${INKLIST[id]?'<span class="pill ink">✎</span>':''}</span></span><span class="lt">${esc(nb.title||'Notebook')}</span><span class="lm"><span class="lk">${nb.kind==='blank'?'Notebook':'PDF'}</span></span></button>`;
}
function viewNotes(code){
  refreshInkList();loadXpl();setTimeout(backfillThumbs,0);
  const L=lecList(),own=Object.entries(NBS).filter(([id,nb])=>!id.startsWith('cv')&&nb.kind);
  const nNew=L.filter(lecNew).length;
  const sync=LEC&&LEC.syncedAt?`Lectures from Canvas · checked ${cvAgo(LEC.syncedAt)}`:'Lectures appear here once the server has read Canvas.';
  if(code&&C[code]){
    const c=code,fs=L.filter(f=>f.code===c).sort(lecSort),mine=own.filter(([,n])=>n.code===c);
    const mods=[];for(const f of fs){const m=f.module||'Files';let g=mods.find(x=>x.m===m);if(!g){g={m,fs:[]};mods.push(g)}g.fs.push(f)}
    const cn=fs.filter(lecNew).length;
    return `${classHead(c,'notes',`${fs.length} lecture${fs.length===1?'':'s'}${cn?` · <b>${cn} new</b>`:''}`,
        `${nbSyncBtn(true)}<button class="btn tuAsk" data-tuclass="${c}"><i class="ic ic-spark"></i> Ask the tutor</button><button class="btn" data-nbnew="${c}">+ Notebook</button><button class="btn" data-nbpdf="${c}">+ PDF</button>`)}
      ${notesSearchBox(c)}
      ${xplOf(c).length?`<section class="block"><h2>Explanations</h2><div class="xplList">${xplOf(c).map(x=>`<button class="xplChip big" data-xpl="${esc(x.file)}">${esc(x.title||x.file)}</button>`).join('')}</div></section>`:''}
      ${typeof tutorClassBlock==='function'?tutorClassBlock(c):''}
      <section class="block"><h2>My notebooks</h2><div class="lecs">${Object.entries(IMPORTS).filter(([,x])=>x.code===c).map(([k,x])=>impCard(k,x)).join('')}${mine.sort((a,b)=>(b[1].openedAt||b[1].createdAt||0)-(a[1].openedAt||a[1].createdAt||0)).map(([id,nb])=>ownCard(id,nb)).join('')}
        <button class="lec newnb" data-nbnew="${c}" style="--c:${C[c].color}"><span class="th"><i class="ph plus">+</i></span><span class="lt">New notebook</span><span class="lm"><span class="sub">Blank pages for your own notes</span></span></button></div></section>
      ${fs.length?'<h2 class="secT">Lectures from Canvas</h2>':''}
      ${mods.map(g=>`<section class="block"><h2 class="mod">${esc(g.m)}</h2><div class="lecs">${g.fs.map(lecCard).join('')}</div></section>`).join('')}
      ${!fs.length&&!mine.length?'<div class="pcard sub">Nothing on Canvas for this class yet. New lectures show up here by themselves within 30 minutes.</div>':''}`;
  }
  const recent=Object.entries(NBS).filter(([,n])=>n.openedAt).sort((a,b)=>b[1].openedAt-a[1].openedAt).slice(0,4);
  const folders=COURSES.map(c=>{
    const fs=L.filter(f=>f.code===c.code).sort(lecSort),mine=own.filter(([,n])=>n.code===c.code),n=fs.length+mine.length,nn=fs.filter(lecNew).length;
    const pv=[...fs.filter(f=>f.thumb),...mine.map(([,n])=>n).filter(n=>n.thumb).sort((a,b)=>(a.createdAt||0)-(b.createdAt||0))].slice(-3).reverse();
    return ctile(c.code,'#notes-'+c.code,`<span class="ctl">${n?`${n} lecture${n===1?'':'s'}`:'Nothing yet'}</span>${pv.length?`<span class="cthumbs">${pv.map(f=>`<img loading="lazy" src="${esc(blobUrl(f.thumb))}" alt="">`).join('')}</span>`:''}`,nn?`<span class="pill new">${nn} new</span>`:'')}).join('');
  return `<h1>Notes</h1><div class="sub">${esc(sync)} ${nbSyncBtn()}${nNew?` · <b>${nNew} new</b> <button class="linkbtn" data-nbseenall>Mark all as seen</button>`:''}</div>
    ${notesSearchBox('')}
    ${recent.length?`<section class="block"><h2>Recently opened</h2><div class="lecs">${recent.map(([id,nb])=>id.startsWith('cv')&&LEC&&LEC.files[id.slice(2)]?lecCard(LEC.files[id.slice(2)]):ownCard(id,nb)).join('')}</div></section>`:''}
    <section class="block"><h2>Classes</h2><div class="ctiles">${folders}</div></section>`;
}
function classNotesBlock(code){
  const fs=lecList().filter(f=>f.code===code).sort(lecSort),own=Object.entries(NBS).filter(([id,nb])=>!id.startsWith('cv')&&nb.code===code);
  if(!fs.length&&!own.length)return `<section class="block"><div class="row-head"><h2>Lecture notes</h2><a class="linkbtn" href="#notes-${code}">Open Notes ›</a></div><div class="sub">No lectures on Canvas yet.</div></section>`;
  const recent=[...fs].sort((a,b)=>((NBS['cv'+b.id]||{}).openedAt||0)-((NBS['cv'+a.id]||{}).openedAt||0)||lecSort(b,a)).slice(0,6);
  return `<section class="block"><div class="row-head"><h2>Lecture notes</h2><a class="linkbtn" href="#notes-${code}">All ${fs.length+own.length} ›</a></div><div class="lecs">${recent.map(lecCard).join('')}</div></section>`;
}
async function markSeen(patch){try{await S.db.doc(`data/users/${S.uid}/nbseen`).set({...NBSEEN,...patch})}catch(e){toast('Couldn’t save. Check your connection.')}}
async function newNotebook(code,file){
  const id=uidc('nb').toLowerCase().replace(/[^a-z0-9]/g,'');
  let doc={title:'',code,kind:'blank',pages:['b1'],blank:{b1:{paper:INKP.paper||'lined'}},aspect:1.294,createdAt:Date.now()};
  if(file)return importPdf(code,file);
  {
    const t=prompt('Name this notebook',`${C[code].short} notes`);if(t===null)return;doc.title=t.trim()||`${C[code].short} notes`;
  }
  try{await nbDoc(id).set(doc)}catch(e){toast('Couldn’t save. Check your connection.');return}
  NBS[id]=doc;location.hash='#nb-'+id;
}

/* ---------- importing her own PDFs: visible progress, preview, instant open ---------- */
// IMPORTS[key] = {code,name,size,pct,stage:'up'|'thumb'|'save'|'fail',err,file}; shown as a tile in the class folder
// and as a bar at the bottom of every screen until it's done.
const IMPORTS={};let impSeq=0;
const impBar=h('div',{id:'impBar',hidden:true});document.body.append(impBar);
const mb=n=>n>=1048576?(n/1048576).toFixed(n>=10485760?0:1)+' MB':Math.max(1,Math.round(n/1024))+' KB';
function impText(x){
  if(x.stage==='fail')return x.err||'Couldn’t add this PDF';
  if(x.stage==='up')return x.pct<100?`Uploading ${x.pct}% · ${mb(x.size*x.pct/100)} of ${mb(x.size)}`:'Uploaded · finishing…';
  if(x.stage==='thumb')return 'Making the preview…';
  return 'Saving…';
}
function impPaint(){
  const L=Object.entries(IMPORTS);
  impBar.hidden=!L.length;
  impBar.replaceChildren(...L.map(([k,x])=>h('div',{class:'imp'+(x.stage==='fail'?' fail':''),style:'--c:'+(C[x.code]?C[x.code].color:'#888')},
    h('div',{class:'impT'},h('b',{},x.name),h('span',{},impText(x))),
    x.stage==='fail'?h('span',{class:'impA'},h('button',{class:'btn',onclick:()=>{delete IMPORTS[k];importPdf(x.code,x.file)}},'Try again'),h('button',{class:'linkbtn',onclick:()=>{delete IMPORTS[k];impPaint()}},'Dismiss'))
      :h('div',{class:'impP'},h('i',{style:{width:(x.stage==='up'?Math.max(3,x.pct*0.85):x.stage==='thumb'?92:97)+'%'}})))));
  // the tiles in an open class folder update in place (no full re-render while bytes are moving)
  for(const el of document.querySelectorAll('[data-imp]')){const x=IMPORTS[el.dataset.imp];if(!x)continue;
    const t=el.querySelector('.sub');if(t)t.textContent=impText(x);const b=el.querySelector('.impP i');if(b)b.style.width=(x.stage==='up'?Math.max(3,x.pct*0.85):x.stage==='thumb'?92:97)+'%';el.classList.toggle('fail',x.stage==='fail')}
}
function impCard(k,x){
  return `<div class="lec own importing${x.stage==='fail'?' fail':''}" data-imp="${k}" style="--c:${C[x.code]?C[x.code].color:'#888'}"><span class="th"><i class="ph">PDF</i><span class="impP"><i style="width:3%"></i></span></span><span class="lt">${esc(x.name)}</span><span class="lm"><span class="sub">${esc(impText(x))}</span></span></div>`;
}
function uploadWithProgress(file,onPct){
  return new Promise((res,rej)=>{
    const x=new XMLHttpRequest();x.open('POST','/api/assets');x.setRequestHeader('Content-Type','application/pdf');
    x.upload.onprogress=e=>{if(e.lengthComputable)onPct(Math.min(100,Math.round(e.loaded/e.total*100)))};
    x.onload=()=>{if(x.status>=200&&x.status<300){try{res(JSON.parse(x.responseText))}catch(e){rej(new Error('bad reply'))}}else rej(new Error(x.status===413?'That PDF is too big (max 200 MB).':x.status===401?'Signed out. Log in again, then retry.':'The server said no ('+x.status+').'))};
    x.onerror=()=>rej(new Error(navigator.onLine===false?'You’re offline. Try again with internet.':'Connection dropped while uploading.'));
    x.send(file);
  });
}
async function makeThumb(blob){
  const r=await fetch('/api/thumb?blob='+encodeURIComponent(blob),{method:'POST'});
  if(!r.ok)throw new Error('thumb '+r.status);return (await r.json()).id;
}
async function importPdf(code,file){
  const k='i'+(++impSeq),name=lecName(file.name)||'PDF',x=IMPORTS[k]={code,name,size:file.size||1,pct:0,stage:'up',file};
  const from=location.hash;impPaint();if(route()==='notes-'+code)render();
  try{
    const r=await uploadWithProgress(file,p=>{x.pct=p;impPaint()});
    // keep the bytes on this device so the notebook opens right away (no second download)
    try{const c=await caches.open('cs-files');await c.put(blobUrl(r.id),new Response(file,{headers:{'Content-Type':'application/pdf'}}))}catch(e){}
    x.stage='thumb';impPaint();
    let thumb=null;try{thumb=await makeThumb(r.id)}catch(e){console.warn(e)}
    x.stage='save';impPaint();
    const id=uidc('nb').toLowerCase().replace(/[^a-z0-9]/g,'');
    const doc={title:name,code,kind:'pdf',blob:r.id,pages:null,blank:{},createdAt:Date.now(),...(thumb?{thumb}:{})};
    try{await nbDoc(id).set(doc)}catch(e){throw new Error('Uploaded, but couldn’t save. Check your connection.')}
    NBS[id]=doc;delete IMPORTS[k];impPaint();
    // open it if she's still waiting on the same screen; otherwise just tell her it's there
    if(location.hash===from&&!NBV)location.hash='#nb-'+id;
    else{toast(`“${name}” added to ${C[code]?C[code].short:'Notes'}`,3200);if(route().startsWith('notes'))render()}
  }catch(e){
    x.stage='fail';x.err=e&&e.message&&!/^thumb|bad reply/.test(e.message)?e.message:'Couldn’t add this PDF.';impPaint();
  }
}
// PDFs added before previews existed (or whose preview failed) get one the next time their folder is shown
const thumbTried=new Set();
function backfillThumbs(){
  for(const [id,nb] of Object.entries(NBS)){
    if(id.startsWith('cv')||nb.kind!=='pdf'||!nb.blob||nb.thumb||thumbTried.has(id))continue;
    thumbTried.add(id);
    makeThumb(nb.blob).then(t=>nbDoc(id).update({thumb:t}).then(()=>{NBS[id]={...NBS[id],thumb:t};if(route().startsWith('notes'))render()})).catch(e=>console.warn('thumb',id,e));
  }
}

/* ---------- readings that are lecture slides ("PPT 3") → open that lecture ---------- */
// Micro, Stats and A&P list "PPT n" as a reading. Lecture n = a file named "Lecture n" / "Lec n" / "L n", or one in
// "Module n" (A&P). Canvas files and PDFs she imported both count; the same lecture twice (Canvas + her import,
// PDF + PowerPoint) shows once: the copy she wrote on, else the Canvas one, else the newest.
const pptNum=(name,module)=>{let m=String(name||'').match(/\b(?:lecture|lect|lec|ppt|l)\s*[-_#]?\s*(\d+)/i);if(m)return +m[1];m=String(module||'').match(/\b(?:module|lecture|lec)\s*[-_#]?\s*(\d+)/i);return m?+m[1]:null};
const PPT_SKIP=/syllabus|outline|exercise|answers|worksheet|template/i;
function slidesFor(code,n){
  const out=[];
  for(const f of lecList())if(f.code===code&&f.blob&&!PPT_SKIP.test(f.name)&&pptNum(f.name,f.module)===n)out.push({id:'cv'+f.id,name:lecName(f.name),cv:1,ink:!!INKLIST['cv'+f.id],t:Date.parse(f.updatedAt)||0});
  for(const [id,nb] of Object.entries(NBS))if(!id.startsWith('cv')&&nb.kind==='pdf'&&nb.code===code&&!PPT_SKIP.test(nb.title||'')&&pptNum(nb.title,'')===n)out.push({id,name:nb.title||'PDF',cv:0,ink:!!INKLIST[id],t:nb.createdAt||0});
  out.sort((a,b)=>(b.ink-a.ink)||(b.cv-a.cv)||b.t-a.t);
  const seen=new Set(),key=x=>x.name.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  return out.filter(x=>{const k=key(x);if(seen.has(k))return false;seen.add(k);return true});
}

/* ---------- the notebook screen ---------- */
/* A notebook screen can show one or two documents ("panes"): NBV is the main one (in the address), NB2 the one opened
   beside it. Pens, zoom, find, pages and Save as PDF act on the pane you last touched (ACT()). */
let NBV=null,NB2=null,NBACT=null;
const ACT=()=>NBACT&&(NBACT===NBV||NBACT===NB2)?NBACT:NBV;
const nbView=h('section',{id:'nbView',hidden:true});document.body.append(nbView);
const nbPageAspect=(k,V=ACT())=>{if(!V)return 1.3;if(k[0]==='p'){const sz=V.sizes[+k.slice(1)-1];return sz?sz[1]/sz[0]:1.3}const b=(V.doc.blank||{})[k];return (b&&b.a)||V.doc.aspect||V.blankAspect||1.294};
async function fileBytes(url){
  let cache=null;try{cache=await caches.open('cs-files')}catch(e){}
  let r=cache&&await cache.match(url).catch(()=>null);
  if(!r){r=await fetch(url);if(!r.ok)throw new Error('HTTP '+r.status);if(cache)try{await cache.put(url,r.clone())}catch(e){}}
  return new Uint8Array(await r.arrayBuffer());
}
function nbSave(patch,V=ACT()){if(!V)return;V.local={...V.local,...patch};V.doc={...V.doc,...patch};const id=V.id,all=V.local;clearTimeout(V.saveT);V.saveT=setTimeout(()=>{V.saveT=0;nbDoc(id).update(all).catch(()=>nbDoc(id).set({...V.doc}).catch(()=>{}))},600)}
// the stored settings of a notebook; a Canvas lecture gets them the first time it's opened
function nbDocFor(id){
  let doc=NBS[id];
  if(!doc&&id.startsWith('cv')){const f=LEC&&LEC.files&&LEC.files[id.slice(2)];if(!f)return null;
    doc={title:lecName(f.name),code:f.code,kind:'cv',cv:f.id,blob:f.blob,pages:null,blank:{},createdAt:Date.now()};nbDoc(id).set(doc).catch(()=>{});NBS[id]=doc}
  return doc||null;
}
const nbIcon=(label,svg,fn)=>h('button',{class:'tbBtn ib2',title:label,'aria-label':label,onclick:e=>{e.stopPropagation();fn(e.currentTarget)},html:svg});
const ICON_FIND='<svg viewBox="0 0 24 24" class="icon"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>';
const ICON_GRID='<svg viewBox="0 0 24 24" class="icon"><rect x="4" y="4" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1"/></svg>';
const ICON_SPLIT='<svg viewBox="0 0 24 24" class="icon"><rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M12 5v14"/></svg>';
function nbActivate(V){
  if(!V||ACT()===V)return;const prev=ACT();if(prev&&prev.input)prev.input.clearSel();
  NBACT=V;for(const P of [NBV,NB2])if(P&&P.wrap)P.wrap.classList.toggle('act',P===V);inkToolbarSync();
}
function makePane(id,doc){
  const V={id,doc:{...doc},local:{},sizes:[],keys:[],els:new Map(),zoom:1,pdf:null,surf:new Map()};
  const scroll=h('div',{class:'nbScroll'}),pages=h('div',{class:'nbPages'});scroll.append(pages);
  V.scroll=scroll;V.pagesEl=pages;V.pgInfo=h('span',{class:'nbPg num'},'');
  V.head=h('div',{class:'paneHead'},h('b',{},doc.title||'Notebook'),h('span',{class:'grow'}),V.pgInfo);
  V.wrap=h('div',{class:'nbPane'},V.head,scroll);
  V.wrap.addEventListener('pointerdown',()=>nbActivate(V),true);
  V.input=inkInput({el:pages,enabled:()=>V===NBV||V===NB2,resolve:e=>{const pg=e.target.closest&&e.target.closest('.nbp');if(!pg||V.els.get(pg.dataset.k)!==pg)return null;return nbSurface(pg.dataset.k,V)},onChange:()=>inkToolbarSync()});
  scroll.addEventListener('scroll',()=>nbOnScroll(V),{passive:true});
  // pinch to zoom (Safari gestures) and ctrl+wheel / trackpad pinch on the laptop
  let g0=1;
  scroll.addEventListener('gesturestart',e=>{e.preventDefault();nbActivate(V);g0=V.zoom;pages.style.transformOrigin=`${scroll.scrollLeft+scroll.clientWidth/2}px ${scroll.scrollTop+scroll.clientHeight/2}px`});
  scroll.addEventListener('gesturechange',e=>{e.preventDefault();const z=Math.max(0.5,Math.min(3,g0*e.scale));pages.style.transform=`scale(${z/V.zoom})`});
  scroll.addEventListener('gestureend',e=>{e.preventDefault();pages.style.transform='';nbZoom(g0*e.scale,V)});
  scroll.addEventListener('wheel',e=>{if(!e.ctrlKey)return;e.preventDefault();nbZoom(V.zoom*Math.exp(-e.deltaY/200),V)},{passive:false});
  pages.append(h('p',{class:'sub',style:{padding:'40px'}},'Opening…'));
  return V;
}
const alive=V=>V===NBV||V===NB2;
async function paneLoad(V,jump){
  const doc=V.doc;
  try{
    if(doc.blob){
      if(!(await setupPdf()))throw new Error('pdf');
      const data=await fileBytes(blobUrl(doc.blob));if(!alive(V))return;
      const pdf=await pdfjsLib.getDocument({data,isEvalSupported:false}).promise;
      if(!alive(V)){pdf.destroy().catch(()=>{});return}
      V.pdf=pdf;const n=pdf.numPages;
      if(Array.isArray(doc.sizes)&&doc.sizes.length===n*2){for(let i=0;i<n;i++)V.sizes.push([doc.sizes[i*2],doc.sizes[i*2+1]])}
      else{for(let i=1;i<=n;i++){const p=await pdf.getPage(i);if(!alive(V))return;const v=p.getViewport({scale:1});V.sizes.push([Math.round(v.width),Math.round(v.height)])}
        nbSave({sizes:V.sizes.flat()},V)}
      if(!alive(V))return;
      V.blankAspect=V.sizes[0]?V.sizes[0][1]/V.sizes[0][0]:1.294;
    }
  }catch(e){console.warn(e);if(alive(V))V.pagesEl.replaceChildren(h('div',{class:'attach'},h('h2',{},'Couldn’t open this file'),h('p',{class:'muted'},navigator.onLine===false?'You’re offline and this file isn’t saved on this device yet. Open it once with internet and it will work offline after that.':'Check your connection and try again.'),h('button',{class:'btn primary',onclick:()=>{const id=NBV.id;closeNotebook(true);openNotebook(id)}},'Try again')));return}
  nbLayout(V);
  const last=V.doc.lastKey&&V.keys.indexOf(V.doc.lastKey);
  if(jump)requestAnimationFrame(()=>nbJumpTo(jump,V));
  else if(last>0)requestAnimationFrame(()=>{const el=V.els.get(V.doc.lastKey);if(el)V.scroll.scrollTop=el.offsetTop-12});
  nbSave({openedAt:Date.now()},V);
  const id=V.id;if(id.startsWith('cv')&&!NBSEEN.ids[id.slice(2)]&&(LEC&&LEC.files[id.slice(2)]||{}).firstSeen>(NBSEEN.all||''))markSeen({ids:{...NBSEEN.ids,[id.slice(2)]:1}});
}
async function openNotebook(id){
  if(NBV&&NBV.id===id)return;
  if(NBV)closeNotebook(true);
  const doc=nbDocFor(id);
  if(!doc){if(!LEC&&id.startsWith('cv')){setTimeout(()=>{if(route()==='nb-'+id&&!NBV)openNotebook(id)},700);return}toast(id.startsWith('cv')?'That lecture isn’t here anymore.':'Notebook not found.');location.hash='#notes';return}
  const V=NBV=makePane(id,doc);NBACT=V;
  document.body.classList.add('noting');nbView.hidden=false;InkStore.open(id);
  const back=h('button',{class:'tbBtn back',onclick:()=>{location.hash=NBV&&NBV.from||'#notes'}},'‹ Notes');
  const title=h('div',{class:'nbTitle'},h('b',{},doc.title||'Notebook'),h('small',{},C[doc.code]?C[doc.code].name:''));
  const addPg=h('button',{class:'tbBtn',title:'Add a blank page after this one',onclick:e=>{e.stopPropagation();nbPaperMenu(e.currentTarget)}},'+ Page');
  const zoomOut=h('button',{class:'tbBtn zb',title:'Zoom out','aria-label':'Zoom out',onclick:()=>nbZoom(ACT().zoom/1.2)},'−');
  const zoomIn=h('button',{class:'tbBtn zb',title:'Zoom in','aria-label':'Zoom in',onclick:()=>nbZoom(ACT().zoom*1.2)},'+');
  const save=h('span',{class:'inkSave','data-s':InkStore.status},InkStore.status==='offline'?'Offline · saved on this iPad':'Saved');
  const findB=nbIcon('Find in this lecture',ICON_FIND,nbFind),gridB=nbIcon('All pages',ICON_GRID,nbGrid);
  const pdfB=nbIcon('Save as PDF (with your writing)','<svg viewBox="0 0 24 24" class="icon"><path d="M12 3v12M7.5 10.5 12 15l4.5-4.5"/><path d="M5 15v4.5h14V15"/></svg>',nbExport);
  const splitB=h('button',{class:'tbBtn split',title:'Open another document beside this one',onclick:e=>{e.stopPropagation();if(NB2)closeSecond();else nbPickSecond()},html:ICON_SPLIT+'<span>Side by side</span>'});
  V.splitB=splitB;
  const inputProxy={get sel(){return ACT().input.sel},clearSel:()=>ACT()&&ACT().input.clearSel(),deleteSel:()=>ACT().input.deleteSel(),recolorSel:c=>ACT().input.recolorSel(c),retoolSel:t=>ACT().input.retoolSel(t)};
  V.tb=inkToolbar({nb:()=>InkStore.nb(ACT().id),input:inputProxy});
  V.panes=h('div',{class:'nbPanes'},V.wrap);
  V.topPg=h('span',{class:'nbPg num top'},'');
  // Dec 8: one Claude menu for lectures (Ask the tutor is inside it), Talk + Check on blank pages, bookmark by the page number
  const isLec=V.doc.kind==='cv'||V.doc.kind==='pdf';
  const aiB=isLec||V.doc.bp?(typeof aiNbButton==='function'?aiNbButton(V):null):(typeof tutorNbButton==='function'?tutorNbButton(V):null);
  const talkB=V.doc.bp&&typeof saidTalkButton==='function'?saidTalkButton(V):null;
  const bpB=V.doc.bp&&typeof bpChip==='function'?bpChip(V):null;
  const stopB=V.stopB=typeof bpStopButton==='function'?bpStopButton(V):null;
  nbView.replaceChildren(h('div',{class:'nbTop'},back,title,h('span',{class:'grow'}),bpB,talkB,aiB,V.topPg,stopB,findB,gridB,pdfB,splitB,addPg,zoomOut,zoomIn,save),h('div',{class:'nbTools'},V.tb),V.panes);
  nbView.classList.remove('split');
  const jump=NBJUMP&&NBJUMP.id===id?NBJUMP.k:null;NBJUMP=null;
  await paneLoad(V,jump);
  if(doc.bp&&doc.bp.lec&&NBV===V&&!NB2)openSecond(doc.bp.lec,doc.bp.from>1?'p'+doc.bp.from:null);
}
/* ---------- a second document beside the first ---------- */
function nbPickSecond(){
  const cur=NBV;if(!cur)return;const code=cur.doc.code;
  const items=[...Object.entries(NBS).filter(([id,n])=>!id.startsWith('cv')&&n.kind).map(([id,n])=>({id,code:n.code,name:n.title||'Notebook',kind:n.kind==='blank'?'Notebook':'PDF',thumb:n.thumb,blank:n.kind==='blank'})),
    ...lecList().filter(f=>f.blob).sort(lecSort).map(f=>({id:'cv'+f.id,code:f.code,name:lecName(f.name),kind:KINDTXT[f.kind]||'PDF',thumb:f.thumb,module:f.module}))].filter(x=>x.id!==cur.id);
  items.sort((a,b)=>(a.code===code?0:1)-(b.code===code?0:1)||COURSES.findIndex(c=>c.code===a.code)-COURSES.findIndex(c=>c.code===b.code));
  const list=h('div',{class:'pickList'}),q=h('input',{type:'search',placeholder:'Search lectures and notebooks',autocomplete:'off'});
  const draw=()=>{const t=q.value.trim().toLowerCase();let last='';const out=[];
    for(const x of items.filter(x=>!t||x.name.toLowerCase().includes(t)||String(x.module||'').toLowerCase().includes(t)).slice(0,120)){
      if(x.code!==last){last=x.code;out.push(h('div',{class:'pickH',style:{'--c':C[x.code]?C[x.code].color:'#888'}},C[x.code]?C[x.code].name:'Other'))}
      out.push(h('button',{class:'pickI',onclick:()=>{closeSheet();openSecond(x.id)}},x.thumb?h('img',{src:blobUrl(x.thumb),alt:'',loading:'lazy'}):h('i',{class:x.blank?'paper':''}),h('span',{},h('b',{},x.name),h('small',{},x.kind+(x.module?' · '+x.module:'')))))}
    list.replaceChildren(...(out.length?out:[h('p',{class:'sub'},'Nothing matches.')]))};
  q.addEventListener('input',draw);draw();
  openSheet(h('h3',{},'Open beside this one'),h('p',{class:'small muted',style:{margin:0}},'Pick the other document, like the answer key for a practice paper.'),q,list,h('div',{class:'row end'},h('button',{class:'btn',onclick:closeSheet},'Cancel')));
  setTimeout(()=>q.focus(),60);
}
let SPLIT=0.5;try{SPLIT=Math.min(0.8,Math.max(0.2,+localStorage.getItem('cs-split')||0.5))}catch(e){}
function applySplit(){if(NBV&&NB2){NBV.wrap.style.flex=`${SPLIT} 1 0`;NB2.wrap.style.flex=`${1-SPLIT} 1 0`}else if(NBV)NBV.wrap.style.flex=''}
async function openSecond(id,jump){
  if(!NBV)return;if(id===NBV.id){toast('That one is already open.');return}
  if(NB2)closePane(NB2);
  const doc=nbDocFor(id);if(!doc){toast('Couldn’t find that document.');return}
  InkStore.open(id);
  const V=NB2=makePane(id,doc);
  const close=h('button',{class:'tbBtn ib2',title:'Close this side','aria-label':'Close this side',onclick:e=>{e.stopPropagation();closeSecond()}},'×');
  V.head.append(close);
  const div=h('div',{class:'nbDiv',title:'Drag to resize'});
  div.addEventListener('pointerdown',e=>{e.preventDefault();div.setPointerCapture(e.pointerId);const box=NBV.panes.getBoundingClientRect(),col=getComputedStyle(NBV.panes).flexDirection==='column';
    const mv=ev=>{SPLIT=Math.min(0.8,Math.max(0.2,col?(ev.clientY-box.top)/box.height:(ev.clientX-box.left)/box.width));applySplit()};
    const up=()=>{div.removeEventListener('pointermove',mv);div.removeEventListener('pointerup',up);try{localStorage.setItem('cs-split',SPLIT)}catch(err){}relayoutAll()};
    div.addEventListener('pointermove',mv);div.addEventListener('pointerup',up)});
  NBV.panes.append(div,V.wrap);nbView.classList.add('split');NBV.splitB.classList.add('on');applySplit();
  nbActivate(V);relayoutAll();
  await paneLoad(V,jump||null);
}
function closePane(V){
  if(!V)return;
  if(V.obs)V.obs.disconnect();for(const sf of V.surf.values())sf.release();
  for(const el of V.els.values()){const c=el.querySelector('canvas.pdfC');if(c)c.width=c.height=0}
  if(V.pdf)V.pdf.destroy().catch(()=>{});
  if(V.saveT){clearTimeout(V.saveT);nbDoc(V.id).update(V.local).catch(()=>{})}
  if(V.input)V.input.clearSel();
}
function closeSecond(){
  if(!NB2)return;const V=NB2;closePane(V);NB2=null;
  if(NBV){const d=NBV.panes.querySelector('.nbDiv');if(d)d.remove();V.wrap.remove();nbView.classList.remove('split');NBV.splitB.classList.remove('on');NBACT=NBV;NBV.wrap.classList.remove('act');applySplit();relayoutAll();inkToolbarSync()}
}
function relayoutAll(){for(const V of [NBV,NB2])if(V&&V.keys.length){V.gen=(V.gen||0)+1;nbLayout(V)}}
/* ---------- pages ---------- */
function nbKeys(V=ACT()){const d=V.doc;if(Array.isArray(d.pages)&&d.pages.length)return d.pages.slice();const n=V.pdf?V.pdf.numPages:0;return Array.from({length:n},(_,i)=>'p'+(i+1))}
function nbWidth(V){const cw=V.scroll.clientWidth||innerWidth;return Math.max(200,Math.min(cw-24,1100))*V.zoom}
function nbLayout(V=ACT()){
  const keep=V.scroll.scrollTop/(V.pagesEl.scrollHeight||1);
  for(const sf of V.surf.values())sf.release();V.surf.clear();
  if(V.obs)V.obs.disconnect();
  // keep the slide pictures already drawn: they stretch to the new size until the sharp ones replace them (no blank flash)
  const oldC=new Map();for(const [k,el] of V.els){const c=el.querySelector('canvas.pdfC');if(c)oldC.set(k,c)}
  V.keys=nbKeys(V);V.els=new Map();
  const W=nbWidth(V),frag=[];let bi=0;
  V.keys.forEach((k,i)=>{
    if(k[0]==='v'){const el=typeof saidPage==='function'?saidPage(V,k,W):h('div',{class:'nbp','data-k':k});V.els.set(k,el);frag.push(el);return}
    const blank=k[0]==='b',paper=blank?(((V.doc.blank||{})[k]||{}).paper||'lined'):'';
    const el=h('div',{class:'nbp'+(blank?' blank '+paper:''),'data-k':k,style:{width:W+'px',height:Math.round(W*nbPageAspect(k,V))+'px'}},
      h('div',{class:'inkHost'}),h('span',{class:'pgNo'},blank?`+${++bi}`:k.slice(1)),
      blank?h('button',{class:'pgDel',title:'Remove this blank page','aria-label':'Remove this blank page',onclick:ev=>{ev.stopPropagation();nbDelPage(k,V)}},'×'):null);
    const oc=oldC.get(k);if(oc)el.prepend(oc);
    V.els.set(k,el);frag.push(el);
  });
  V.pagesEl.replaceChildren(...frag);
  V.obs=new IntersectionObserver(es=>{for(const e of es){const k=e.target.dataset.k;if(e.isIntersecting)nbShow(k,V);else nbHide(k,V)}},{root:V.scroll,rootMargin:'120% 0px'});
  for(const el of V.els.values())V.obs.observe(el);
  V.scroll.scrollTop=keep*V.pagesEl.scrollHeight;
  if(typeof bpPaintStops==='function')bpPaintStops(V);
  nbOnScroll(V);
}
function nbSurface(k,V=ACT()){
  let sf=V.surf.get(k);if(sf&&sf.cv.isConnected)return sf;
  const el=V.els.get(k);if(!el||!el.querySelector('.inkHost'))return null;
  sf=new InkSurface(InkStore.nb(V.id),k,el.querySelector('.inkHost'),nbPageAspect(k,V));V.surf.set(k,sf);return sf;
}
/* Slides are drawn one at a time, always the one closest to the middle of the screen first
   (before: every slide near the screen started at once, so the one you look at came last). */
const NBQ={busy:0,list:[]};
function nbShow(k,V){
  const el=V.els.get(k);if(!el)return;
  el._vis=true;if(k[0]==='v')return;nbSurface(k,V);
  if(k[0]!=='p'||!V.pdf)return;
  if(!NBQ.list.some(x=>x.V===V&&x.k===k))NBQ.list.push({V,k});
  nbPump();
}
async function nbPump(){
  if(NBQ.busy>=2)return;   // two at a time: one draws while the next one is being read
  let best=-1,bd=Infinity;
  NBQ.list=NBQ.list.filter(x=>{const el=alive(x.V)&&x.V.els.get(x.k);return el&&el._vis&&el.isConnected});
  NBQ.list.forEach((x,i)=>{const el=x.V.els.get(x.k),s=x.V.scroll,d=Math.abs(el.offsetTop+el.offsetHeight/2-(s.scrollTop+s.clientHeight/2))+(x.V===ACT()?0:1);if(d<bd){bd=d;best=i}});
  if(best<0)return;
  const [x]=NBQ.list.splice(best,1);NBQ.busy++;nbPump();
  try{await nbDraw(x.k,x.V)}finally{NBQ.busy--;nbPump()}
}
async function nbDraw(k,V){
  const el=V.els.get(k);if(!el||!el._vis)return;
  const gen=V.gen||0,old=el.querySelector('canvas.pdfC');if(old&&old._gen===gen)return;
  if(el._rg===gen)return;el._rg=gen;
  try{
    const page=await V.pdf.getPage(+k.slice(1));if(!alive(V)||!el.isConnected)return;
    const W=el.clientWidth,v1=page.getViewport({scale:1});
    let dpr=Math.min(devicePixelRatio||1,2);const H=W*v1.height/v1.width,max=IS_IOS?(NB2?2.6e6:3.6e6):9e6;if(W*H*dpr*dpr>max)dpr=Math.sqrt(max/(W*H));
    const vp=page.getViewport({scale:W*dpr/v1.width});
    const c=document.createElement('canvas');c.className='pdfC';c._gen=gen;c.width=Math.floor(vp.width);c.height=Math.floor(vp.height);
    const task=page.render({canvasContext:c.getContext('2d',{alpha:false}),viewport:vp});task.onContinue=inkPauseRender;await task.promise;
    if(!alive(V)||!el.isConnected||gen!==(V.gen||0)||!el._vis){c.width=c.height=0;return}  // scrolled away meanwhile: don't keep it
    el.querySelector('canvas.pdfC')?.remove();el.prepend(c);
  }catch(e){console.warn('page',k,e)}finally{if(el._rg===gen)el._rg=null}
}
function nbHide(k,V){const el=V.els.get(k);if(!el)return;el._vis=false;const c=el.querySelector('canvas.pdfC');if(c){c.width=c.height=0;c.remove()}const sf=V.surf.get(k);if(sf){sf.release();V.surf.delete(k)}}
function nbOnScroll(V){if(!V||V.sraf)return;V.sraf=requestAnimationFrame(()=>{V.sraf=0;if(!alive(V))return;const mid=V.scroll.scrollTop+V.scroll.clientHeight/2;let cur=V.keys[0],i0=0;
  V.keys.forEach((k,i)=>{const el=V.els.get(k);if(el&&el.offsetTop<=mid){cur=k;i0=i}});V.cur=cur;V.pgInfo.textContent=V.keys.length?`${i0+1} / ${V.keys.length}`:'';if(V.topPg)V.topPg.textContent=V.pgInfo.textContent;if(typeof bpStopSync==='function')bpStopSync(V);
  clearTimeout(V.lastT);V.lastT=setTimeout(()=>{if(alive(V)&&V.doc.lastKey!==cur)nbSave({lastKey:cur},V)},1500)})}
function nbZoom(z,V=ACT()){
  if(!V)return;z=Math.max(0.5,Math.min(3,z));if(Math.abs(z-V.zoom)<0.01)return;
  const s=V.scroll,r=z/V.zoom,cx=s.scrollLeft+s.clientWidth/2,cy=s.scrollTop+s.clientHeight/2;
  V.zoom=z;V.gen=(V.gen||0)+1;
  const W=nbWidth(V);for(const [k,el] of V.els){el.style.width=W+'px';if(k[0]==='v')el.style.minHeight=Math.round(W*0.6)+'px';else el.style.height=Math.round(W*nbPageAspect(k,V))+'px'}
  s.scrollLeft=cx*r-s.clientWidth/2;s.scrollTop=cy*r-s.clientHeight/2;
  for(const sf of V.surf.values())sf.resize();
  for(const [k,el] of V.els){const b=el.getBoundingClientRect(),sr=s.getBoundingClientRect();if(b.bottom>sr.top-sr.height&&b.top<sr.bottom+sr.height)nbShow(k,V)}
}
const PAPERS=[['lined','Lined'],['grid','Grid'],['dots','Dots'],['plain','Plain']];
function nbPaperMenu(anchor){
  document.querySelector('.pgMenu')?.remove();const V=ACT();
  const m=h('div',{class:'inkPop pgMenu',onclick:e=>e.stopPropagation()},h('small',{style:{width:'auto'}},NB2?`Add a page in “${V.doc.title||'Notebook'}”`:'Add a page after this one'),
    h('div',{class:'row'},...PAPERS.map(([k,n])=>h('button',{onclick:()=>{m.remove();INKP.paper=k;saveInkPrefs();nbAddPage(k,V)}},h('i',{class:'nbp blank '+k,style:{position:'relative',boxShadow:'none'}}),n))));
  document.body.append(m);const r=anchor.getBoundingClientRect();m.style.top=r.bottom+8+'px';m.style.left=Math.max(8,Math.min(innerWidth-m.offsetWidth-8,r.right-m.offsetWidth))+'px';
  setTimeout(()=>document.addEventListener('click',()=>m.remove(),{once:true}),0);
}
function nbAddPage(paper,V=ACT()){
  if(!V)return;const keys=nbKeys(V),at=Math.max(0,keys.indexOf(V.cur||keys[0]));
  const k='b'+Date.now().toString(36);keys.splice(at+1,0,k);
  nbSave({pages:keys,blank:{...(V.doc.blank||{}),[k]:{paper:paper||INKP.paper||'lined',a:+nbPageAspect(V.cur||keys[0],V).toFixed(4)}}},V);
  nbLayout(V);const el=V.els.get(k);if(el)V.scroll.scrollTo({top:el.offsetTop-12,behavior:'smooth'});toast('Blank page added',1500);
}
function nbDelPage(k,V=ACT()){
  const nb=InkStore.nb(V.id),has=(nb.pages.get(k)||[]).length;
  if(has&&!confirm('Remove this page and what you wrote on it?'))return;
  const keys=nbKeys(V).filter(x=>x!==k);if(!keys.length){toast('A notebook needs at least one page.');return}
  nbSave({pages:keys},V);nbLayout(V);
}
function closeNotebook(silent){
  if(!NBV)return;
  closePane(NB2);NB2=null;closePane(NBV);
  InkStore.kick(0);NBV=null;NBACT=null;nbView.hidden=true;nbView.replaceChildren();nbView.classList.remove('split');document.body.classList.remove('noting');
  if(!silent&&window.planRender)planRender();
}
addEventListener('resize',()=>{if(!NBV)return;clearTimeout(nbView.rsT);nbView.rsT=setTimeout(relayoutAll,200)});
const nbFile=h('input',{type:'file',accept:'application/pdf,.pdf',multiple:true,hidden:true});document.body.append(nbFile);
nbFile.addEventListener('change',()=>{const fs=[...nbFile.files];nbFile.value='';if(nbFile.dataset.code)for(const f of fs)importPdf(nbFile.dataset.code,f)});

/* ---------- step 3: search, page grid, save as PDF ---------- */
let NSEARCH={q:'',code:'',res:null,busy:false,t:0},NBJUMP=null;
function notesSearchBox(code){
  const s=NSEARCH.code===(code||'')?NSEARCH:{q:'',res:null};
  const res=s.res&&s.q?(s.res.length?`<div class="sres">${s.res.map(r=>{const id='cv'+r.id,i=r.snip.toLowerCase().indexOf(s.q.toLowerCase());
      const snip=i<0?esc(r.snip):esc(r.snip.slice(0,i))+'<mark>'+esc(r.snip.slice(i,i+s.q.length))+'</mark>'+esc(r.snip.slice(i+s.q.length));
      return `<button class="sr" data-nbopen="${id}" data-pg="${r.page}" style="--c:${C[r.code]?C[r.code].color:'#888'}">${r.thumb?`<img loading="lazy" src="${esc(blobUrl(r.thumb))}" alt="">`:'<i></i>'}<span><b>${esc(lecName(r.name))}</b><small>${C[r.code]?esc(C[r.code].short):''} · slide ${r.page}</small><span class="snip">${r.pre?'… ':''}${snip}${r.post?' …':''}</span></span></button>`}).join('')}</div>${s.total>s.res.length?`<div class="sub">Showing ${s.res.length} of ${s.total} slides. Add another word to narrow it down.</div>`:''}`
      :`<div class="sub">No slides mention “${esc(s.q)}”.${code?' Try All classes.':''}</div>`):'';
  return `<div class="nsearch"><input id="nbq" type="search" placeholder="Search ${code?'this class’s':'all'} lecture slides" value="${esc(s.q)}" autocomplete="off" data-code="${code||''}">${s.busy?'<span class="sub">Searching…</span>':''}</div>${res}`;
}
pv.addEventListener('input',e=>{
  if(e.target.id!=='nbq')return;const q=e.target.value.trim(),code=e.target.dataset.code||'';
  NSEARCH={...NSEARCH,q,code};clearTimeout(NSEARCH.t);
  if(q.length<2){NSEARCH.res=null;NSEARCH.busy=false;render();return}
  NSEARCH.t=setTimeout(async()=>{NSEARCH.busy=true;try{const r=await fetch(`/api/lectures/search?q=${encodeURIComponent(q)}&code=${encodeURIComponent(code)}`,{cache:'no-store'});const j=await r.json();if(NSEARCH.q===q){NSEARCH.res=j.results||[];NSEARCH.total=j.total||0}}catch(err){if(NSEARCH.q===q){NSEARCH.res=[];toast('Search needs internet.')}}NSEARCH.busy=false;if(route().startsWith('notes'))render()},280);
});
function nbJumpTo(k,V=ACT()){if(!V)return;const el=V.els.get(k);if(el){V.scroll.scrollTop=el.offsetTop-12;nbOnScroll(V)}}

// page grid: every page as a small picture (slide + your writing); tap one to go there
async function nbGrid(){
  const me=ACT();if(!me)return;
  const close=()=>{obs.disconnect();for(const c of grid.querySelectorAll('canvas'))c.width=c.height=0;grid.remove()};
  const grid=h('div',{class:'nbGrid'},h('div',{class:'gTop'},h('b',{},'Pages'),h('span',{class:'grow'}),h('button',{class:'tbBtn',onclick:close},'Done')));
  const tiles=h('div',{class:'gTiles'});grid.append(tiles);
  me.keys.forEach((k,i)=>{if(k[0]==='v')return;const blank=k[0]==='b',paper=blank?(((me.doc.blank||{})[k]||{}).paper||'lined'):'';
    const t=h('button',{class:'gTile'+(k===me.cur?' on':''),'data-k':k,onclick:()=>{close();nbJumpTo(k,me)}},h('span',{class:'gPg'+(blank?' nbp blank '+paper:''),style:{aspectRatio:String(1/nbPageAspect(k,me))}},h('canvas',{})),h('small',{},blank?'+ page':String(i+1)));
    tiles.append(t)});
  nbView.append(grid);
  const queue=[];let running=false;
  const pump=async()=>{if(running)return;running=true;while(queue.length&&grid.isConnected){await drawTile(queue.shift())}running=false};
  const obs=new IntersectionObserver(es=>{for(const e of es)if(e.isIntersecting){obs.unobserve(e.target);queue.push(e.target)}pump()},{root:tiles,rootMargin:'200px'});
  tiles.querySelectorAll('.gTile').forEach(t=>obs.observe(t));
  const cur=tiles.querySelector('.gTile.on');if(cur)cur.scrollIntoView({block:'center'});
  async function drawTile(t){
    const k=t.dataset.k,c=t.querySelector('canvas'),box=t.querySelector('.gPg'),W=Math.round(box.clientWidth*Math.min(devicePixelRatio||1,2)),H=Math.round(W*nbPageAspect(k,me));
    c.width=W;c.height=H;const ctx=c.getContext('2d');
    try{if(k[0]==='p'&&me.pdf){const pg=await me.pdf.getPage(+k.slice(1));const v1=pg.getViewport({scale:1});await pg.render({canvasContext:ctx,viewport:pg.getViewport({scale:W/v1.width})}).promise}}catch(e){}
    if(!c.isConnected)return;const K=W/10000;for(const s of (InkStore.nb(me.id).pages.get(k)||[]))drawStroke(ctx,s,K);
  }
}

// find a word in this lecture
function nbFind(anchor){
  const me=ACT();if(!me)return;if(!me.id.startsWith('cv')){toast('Find works in Canvas lectures.');return}document.querySelector('.nbFind')?.remove();
  const list=h('div',{class:'fRes'}),inp=h('input',{type:'search',placeholder:'Find in this lecture',autocomplete:'off'});
  const box=h('div',{class:'inkPop nbFind',onclick:e=>e.stopPropagation()},inp,list);let t=0;
  inp.addEventListener('input',()=>{clearTimeout(t);const q=inp.value.trim();if(q.length<2){list.replaceChildren();return}
    t=setTimeout(async()=>{try{const j=await (await fetch(`/api/lectures/search?q=${encodeURIComponent(q)}&id=${encodeURIComponent(me.id.slice(2))}`,{cache:'no-store'})).json();
      list.replaceChildren(...(j.results.length?j.results.map(r=>h('button',{onclick:()=>{box.remove();nbJumpTo('p'+r.page,me)}},h('b',{},'Slide '+r.page),h('span',{},(r.pre?'… ':'')+r.snip+(r.post?' …':'')))):[h('span',{class:'sub'},'Not found in this lecture.')]))}catch(e){list.replaceChildren(h('span',{class:'sub'},'Search needs internet.'))}},250)});
  document.body.append(box);const r=anchor.getBoundingClientRect();box.style.top=r.bottom+8+'px';box.style.left=Math.max(8,Math.min(innerWidth-box.offsetWidth-8,r.right-box.offsetWidth))+'px';inp.focus();
  setTimeout(()=>document.addEventListener('click',()=>box.remove(),{once:true}),0);
}

// save the notebook as one PDF: the slides with your writing, stickers and tape on top
async function nbExport(){
  const me=ACT();if(!me)return;constname=(me.doc.title||'Notebook').replace(/[\\/:*?"<>|]+/g,' ').trim()||'Notebook';
  toast('Making your PDF…',2500);
  try{
    if(!window.PDFLib)await loadScript(PDFLIB);
    const {PDFDocument,rgb}=PDFLib,out=await PDFDocument.create();
    const src=me.doc.blob?await PDFDocument.load(await fileBytes(blobUrl(me.doc.blob)),{ignoreEncryption:true}):null;
    await InkStore.open(me.id);const nb=InkStore.nb(me.id);let ref=null;
    // copy all slides in one go, so fonts and pictures they share are stored once
    const want=src?me.keys.filter(k=>k[0]==='p').map(k=>+k.slice(1)-1):[],copied=want.length?await out.copyPages(src,want):[],byIdx=new Map(want.map((n,i)=>[n,copied[i]]));
    for(const k of me.keys){
      if(k[0]==='v'){if(typeof saidPdf==='function'&&(me.doc.said||[]).length)await saidPdf(out,me.doc,ref);continue}
      let page;
      if(k[0]==='p'&&src){page=out.addPage(byIdx.get(+k.slice(1)-1))}
      else{const W=ref?ref[0]:612,H=Math.round(W*nbPageAspect(k,me));page=out.addPage([W,H]);const paper=((me.doc.blank||{})[k]||{}).paper||'lined',line=rgb(0.875,0.906,0.953),step=H*0.036;
        if(paper==='lined'){for(let y=H-H*0.06;y>0;y-=step)page.drawLine({start:{x:0,y},end:{x:W,y},thickness:0.6,color:line});page.drawLine({start:{x:W*0.08,y:0},end:{x:W*0.08,y:H},thickness:0.6,color:rgb(0.965,0.757,0.812)})}
        else if(paper==='grid'){for(let y=H;y>0;y-=step)page.drawLine({start:{x:0,y},end:{x:W,y},thickness:0.5,color:line});for(let x=0;x<W;x+=W*0.036)page.drawLine({start:{x,y:0},end:{x,y:H},thickness:0.5,color:line})}
        else if(paper==='dots'){for(let y=H;y>0;y-=step)for(let x=0;x<W;x+=W*0.036)page.drawCircle({x,y,size:0.7,color:rgb(0.81,0.84,0.89)})}}
      const box=page.getCropBox?page.getCropBox():{x:0,y:0,...page.getSize()};if(!ref)ref=[box.width,box.height];
      const strokes=nb.pages.get(k)||[];if(!strokes.length)continue;
      const cw=Math.min(2000,Math.round(box.width*2.5)),c=document.createElement('canvas');c.width=cw;c.height=Math.round(cw*box.height/box.width);
      const ctx=c.getContext('2d'),K=cw/10000;for(const s of strokes)drawStroke(ctx,s,K);
      let png;try{png=await new Promise((res,rej)=>c.toBlob(b=>b?res(b):rej(new Error('blob')),'image/png'))}catch(e){ctx.clearRect(0,0,c.width,c.height);for(const s of strokes)if(s.t!=='stk')drawStroke(ctx,s,K);png=await new Promise(res=>c.toBlob(res,'image/png'))}
      const img=await out.embedPng(await png.arrayBuffer());c.width=c.height=0;
      page.drawImage(img,{x:box.x,y:box.y,width:box.width,height:box.height});
    }
    const bytes=await out.save(),file=new File([bytes],name+'.pdf',{type:'application/pdf'});
    if(navigator.canShare&&navigator.canShare({files:[file]})){try{await navigator.share({files:[file],title:name})}catch(e){if(e.name!=='AbortError')throw e}}
    else{const a=h('a',{href:URL.createObjectURL(file),download:name+'.pdf'});document.body.append(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},4000)}
  }catch(e){console.warn(e);toast('Couldn’t make the PDF. Try again with internet.',4000)}
}

/* ---------- "Sync now": ask Canvas right away (teachers post slides mid-class) ---------- */
let NSYNC=null; // null | 'busy'
const nbSyncBtn=big=>NSYNC==='busy'?`<button class="${big?'btn':'linkbtn'}" disabled>Checking Canvas…</button>`:`<button class="${big?'btn':'linkbtn'}" data-nbsync>↻ Sync now</button>`;
async function nbSyncNow(){
  if(NSYNC)return;NSYNC='busy';render();
  try{const r=await fetch('/api/canvas/sync?wait=1',{method:'POST'}),j=await r.json();
    if(!j.ok)toast('Canvas sync failed: '+(j.error||''),4500);
    else toast(j.newFiles>0?`${j.newFiles} new file${j.newFiles===1?'':'s'} from Canvas`:'Up to date. Nothing new on Canvas.',3500);
  }catch(e){toast('Couldn’t reach the server.')}
  NSYNC=null;render();
}
pv.addEventListener('click',e=>{if(e.target.closest('[data-nbsync]'))nbSyncNow()});
