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
  S.db.collection(`data/users/${S.uid}/nb`).onSnapshot(s=>{NBS={};for(const d of s.docs)NBS[d.id]=d.data();saveNC();if(route().startsWith('notes'))render();if(NBV&&NBS[NBV.id])NBV.doc={...NBS[NBV.id],...NBV.local}},()=>{});
  S.db.doc(`data/users/${S.uid}/nbseen`).onSnapshot(s=>{NBSEEN={all:'',ids:{},...(s.exists?s.data():{})};saveNC();if(route().startsWith('notes'))render()},()=>{});
}
function refreshInkList(){if(Date.now()-inkListAt<60000)return;inkListAt=Date.now();fetch('/api/ink/list',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(j=>{if(j){INKLIST=j.notebooks||{};if(route().startsWith('notes'))render()}},()=>{})}
const lecList=()=>Object.values((LEC&&LEC.files)||{}).filter(f=>!f.gone);
const lecSort=(a,b)=>(a.mpos||0)-(b.mpos||0)||String(a.module).localeCompare(String(b.module))||(a.pos||0)-(b.pos||0)||String(a.name).localeCompare(String(b.name));
const lecNew=f=>!NBS['cv'+f.id]&&!NBSEEN.ids[f.id]&&(f.firstSeen||'')>(NBSEEN.all||'');
const lecName=n=>String(n||'').replace(/\.(pdf|pptx?|docx?)$/i,'').replace(/[_]+/g,' ').trim();
const KINDTXT={pdf:'PDF',pptx:'PowerPoint',ppt:'PowerPoint',docx:'Word',doc:'Word'};
const thumbOf=f=>f&&f.thumb?`<img loading="lazy" decoding="async" src="${esc(blobUrl(f.thumb))}" alt="">`:'';
function lecCard(f){
  const id='cv'+f.id,nb=NBS[id],ink=INKLIST[id],ready=!!f.blob;
  const upd=nb&&f.blob&&nb.blob&&nb.blob!==f.blob;
  return `<button class="lec${ready?'':' off'}" ${ready?`data-nbopen="${id}"`:`data-nbwait="${esc(f.kind)}"`} style="--c:${C[f.code].color}">
    <span class="th">${thumbOf(f)||`<i class="ph">${KINDTXT[f.kind]||'File'}</i>`}<span class="flags">${lecNew(f)?'<span class="pill new">New</span>':''}${ink?'<span class="pill ink">✎</span>':''}</span></span>
    <span class="lt">${esc(lecName(f.name))}</span>
    <span class="lm"><span class="lk k-${esc(f.kind)}">${KINDTXT[f.kind]||'File'}</span>${upd?'<span class="pill">New version</span>':''}${!ready?`<span class="sub">${f.status==='failed'?'Couldn’t download yet':f.status==='convfailed'?'Couldn’t convert this file':f.kind==='pdf'?'Downloading…':'Converting to PDF…'}</span>`:''}</span>
  </button>`;
}
function ownCard(id,nb){
  const th=nb.kind==='blank'?'<i class="ph paper"></i>':nb.thumb?`<img loading="lazy" src="${esc(blobUrl(nb.thumb))}" alt="">`:'<i class="ph">PDF</i>';
  return `<button class="lec own" data-nbopen="${id}" style="--c:${C[nb.code]?C[nb.code].color:'#888'}"><span class="th">${th}<span class="flags">${INKLIST[id]?'<span class="pill ink">✎</span>':''}</span></span><span class="lt">${esc(nb.title||'Notebook')}</span><span class="lm"><span class="lk">${nb.kind==='blank'?'Notebook':'PDF'}</span></span></button>`;
}
function viewNotes(code){
  refreshInkList();
  const L=lecList(),own=Object.entries(NBS).filter(([id,nb])=>!id.startsWith('cv')&&nb.kind);
  const nNew=L.filter(lecNew).length;
  const sync=LEC&&LEC.syncedAt?`Lectures from Canvas · checked ${cvAgo(LEC.syncedAt)}`:'Lectures appear here once the server has read Canvas.';
  if(code&&C[code]){
    const c=code,fs=L.filter(f=>f.code===c).sort(lecSort),mine=own.filter(([,n])=>n.code===c);
    const mods=[];for(const f of fs){const m=f.module||'Files';let g=mods.find(x=>x.m===m);if(!g){g={m,fs:[]};mods.push(g)}g.fs.push(f)}
    const cn=fs.filter(lecNew).length;
    return `<div><a class="linkbtn" href="#notes">‹ All classes</a></div>
      <div class="nbHead" style="--c:${C[c].color}"><div>${chip(c)}<h1>${esc(C[c].name)}</h1><div class="sub">${fs.length} lecture${fs.length===1?'':'s'}${cn?` · <b>${cn} new</b>`:''}</div></div>
        <span class="acts"><button class="btn" data-nbnew="${c}">+ Notebook</button><button class="btn" data-nbpdf="${c}">+ PDF</button></span></div>
      ${mine.length?`<section class="block"><h2>My notebooks</h2><div class="lecs">${mine.map(([id,nb])=>ownCard(id,nb)).join('')}</div></section>`:''}
      ${mods.map(g=>`<section class="block"><h2 class="mod">${esc(g.m)}</h2><div class="lecs">${g.fs.map(lecCard).join('')}</div></section>`).join('')}
      ${!fs.length&&!mine.length?'<div class="pcard sub">Nothing on Canvas for this class yet. New lectures show up here by themselves within 30 minutes.</div>':''}`;
  }
  const recent=Object.entries(NBS).filter(([,n])=>n.openedAt).sort((a,b)=>b[1].openedAt-a[1].openedAt).slice(0,4);
  const folders=COURSES.map(c=>{
    const fs=L.filter(f=>f.code===c.code).sort(lecSort),mine=own.filter(([,n])=>n.code===c.code),n=fs.length+mine.length,nn=fs.filter(lecNew).length;
    const pv=fs.filter(f=>f.thumb).slice(-3).reverse();
    return `<a class="folder${n?'':' empty'}" href="#notes-${c.code}" style="--c:${c.color}">
      <span class="ftab"></span>
      <span class="fpv">${pv.map((f,i)=>`<img loading="lazy" src="${esc(blobUrl(f.thumb))}" alt="" style="--i:${i}">`).join('')}</span>
      <span class="fname">${esc(c.name)}</span>
      <span class="fmeta">${n?`${n} lecture${n===1?'':'s'}`:'Nothing yet'}${nn?` <span class="pill new">${nn} new</span>`:''}</span>
    </a>`}).join('');
  return `<h1>Notes</h1><div class="sub">${esc(sync)}${nNew?` · <b>${nNew} new</b> <button class="linkbtn" data-nbseenall>Mark all as seen</button>`:''}</div>
    ${recent.length?`<section class="block"><h2>Recently opened</h2><div class="lecs">${recent.map(([id,nb])=>id.startsWith('cv')&&LEC&&LEC.files[id.slice(2)]?lecCard(LEC.files[id.slice(2)]):ownCard(id,nb)).join('')}</div></section>`:''}
    <section class="block"><h2>Classes</h2><div class="folders">${folders}</div></section>`;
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
  let doc={title:'',code,kind:'blank',pages:['b1'],blank:{b1:{paper:'lined'}},aspect:1.294,createdAt:Date.now()};
  if(file){
    toast('Adding your PDF…');
    try{const r=await S.assets.upload(file,{type:'application/pdf'});doc={title:lecName(file.name),code,kind:'pdf',blob:r.id,pages:null,blank:{},createdAt:Date.now()}}
    catch(e){toast('Couldn’t upload that PDF.');return}
  }else{
    const t=prompt('Name this notebook',`${C[code].short} notes`);if(t===null)return;doc.title=t.trim()||`${C[code].short} notes`;
  }
  try{await nbDoc(id).set(doc)}catch(e){toast('Couldn’t save. Check your connection.');return}
  NBS[id]=doc;location.hash='#nb-'+id;
}

/* ---------- the notebook screen ---------- */
let NBV=null; // {id, doc, local, pdf, keys, sizes, els, input, tb, obs, zoom}
const nbView=h('section',{id:'nbView',hidden:true});document.body.append(nbView);
const nbPageAspect=k=>{if(!NBV)return 1.3;if(k[0]==='p'){const sz=NBV.sizes[+k.slice(1)-1];return sz?sz[1]/sz[0]:1.3}const b=(NBV.doc.blank||{})[k];return (b&&b.a)||NBV.doc.aspect||NBV.blankAspect||1.294};
async function fileBytes(url){
  let cache=null;try{cache=await caches.open('cs-files')}catch(e){}
  let r=cache&&await cache.match(url).catch(()=>null);
  if(!r){r=await fetch(url);if(!r.ok)throw new Error('HTTP '+r.status);if(cache)try{await cache.put(url,r.clone())}catch(e){}}
  return new Uint8Array(await r.arrayBuffer());
}
function nbSave(patch){if(!NBV)return;NBV.local={...NBV.local,...patch};NBV.doc={...NBV.doc,...patch};const id=NBV.id;clearTimeout(NBV.saveT);const all=NBV.local;NBV.saveT=setTimeout(()=>nbDoc(id).update(all).catch(()=>nbDoc(id).set(NBV&&NBV.id===id?NBV.doc:all).catch(()=>{})),600)}
async function openNotebook(id){
  if(NBV&&NBV.id===id)return;
  if(NBV)closeNotebook(true);
  let doc=NBS[id];
  if(!doc&&id.startsWith('cv')){
    const f=LEC&&LEC.files&&LEC.files[id.slice(2)];
    if(!f){if(!LEC){setTimeout(()=>{if(route()==='nb-'+id&&!NBV)openNotebook(id)},700)}else toast('That lecture isn’t here anymore.');return}
    doc={title:lecName(f.name),code:f.code,kind:'cv',cv:f.id,blob:f.blob,pages:null,blank:{},createdAt:Date.now()};
    nbDoc(id).set(doc).catch(()=>{});NBS[id]=doc;
  }
  if(!doc){toast('Notebook not found.');location.hash='#notes';return}
  const me=NBV={id,doc:{...doc},local:{},sizes:[],keys:[],els:new Map(),zoom:1,pdf:null,surf:new Map()};
  document.body.classList.add('noting');nbView.hidden=false;
  const nb=InkStore.nb(id);InkStore.open(id);
  const back=h('button',{class:'tbBtn back',onclick:()=>{location.hash=NBV&&NBV.from||'#notes'}},'‹ Notes');
  const title=h('div',{class:'nbTitle'},h('b',{},doc.title||'Notebook'),h('small',{},C[doc.code]?C[doc.code].name:''));
  const pgInfo=h('span',{class:'nbPg num'},'');
  const addPg=h('button',{class:'tbBtn',title:'Add a blank page after this one',onclick:e=>{e.stopPropagation();nbPaperMenu(e.currentTarget)}},'+ Page');
  const zoomOut=h('button',{class:'tbBtn zb',title:'Zoom out','aria-label':'Zoom out',onclick:()=>nbZoom(NBV.zoom/1.2)},'−');
  const zoomIn=h('button',{class:'tbBtn zb',title:'Zoom in','aria-label':'Zoom in',onclick:()=>nbZoom(NBV.zoom*1.2)},'+');
  const save=h('span',{class:'inkSave','data-s':InkStore.status},InkStore.status==='offline'?'Offline · saved on this iPad':'Saved');
  const scroll=h('div',{id:'nbScroll'}),pages=h('div',{id:'nbPages'});scroll.append(pages);
  NBV.scroll=scroll;NBV.pagesEl=pages;NBV.pgInfo=pgInfo;
  NBV.input=inkInput({el:pages,enabled:()=>!!NBV,resolve:e=>{const pg=e.target.closest&&e.target.closest('.nbp');if(!pg||!NBV)return null;return nbSurface(pg.dataset.k)},onChange:()=>inkToolbarSync()});
  NBV.tb=inkToolbar({nb:()=>nb,input:NBV.input});
  nbView.replaceChildren(h('div',{class:'nbTop'},back,title,h('span',{class:'grow'}),pgInfo,addPg,zoomOut,zoomIn,save),h('div',{class:'nbTools'},NBV.tb),scroll);
  pages.append(h('p',{class:'sub',style:{padding:'40px'}},'Opening…'));
  scroll.addEventListener('scroll',nbOnScroll,{passive:true});
  // pinch to zoom (Safari gestures) and ctrl+wheel / trackpad pinch on the laptop
  let g0=1;
  scroll.addEventListener('gesturestart',e=>{e.preventDefault();g0=NBV.zoom;pages.style.transformOrigin=`${scroll.scrollLeft+scroll.clientWidth/2}px ${scroll.scrollTop+scroll.clientHeight/2}px`});
  scroll.addEventListener('gesturechange',e=>{e.preventDefault();const z=Math.max(0.5,Math.min(3,g0*e.scale));pages.style.transform=`scale(${z/NBV.zoom})`});
  scroll.addEventListener('gestureend',e=>{e.preventDefault();pages.style.transform='';nbZoom(g0*e.scale)});
  scroll.addEventListener('wheel',e=>{if(!e.ctrlKey)return;e.preventDefault();nbZoom(NBV.zoom*Math.exp(-e.deltaY/200))},{passive:false});
  try{
    if(doc.blob){
      if(!(await setupPdf()))throw new Error('pdf');
      const data=await fileBytes(blobUrl(doc.blob));
      if(NBV!==me)return;
      const pdf=await pdfjsLib.getDocument({data,isEvalSupported:false}).promise;
      if(NBV!==me){pdf.destroy().catch(()=>{});return}
      me.pdf=pdf;const n=pdf.numPages;
      if(Array.isArray(doc.sizes)&&doc.sizes.length===n*2){for(let i=0;i<n;i++)me.sizes.push([doc.sizes[i*2],doc.sizes[i*2+1]])}
      else{for(let i=1;i<=n;i++){const p=await pdf.getPage(i);if(NBV!==me)return;const v=p.getViewport({scale:1});me.sizes.push([Math.round(v.width),Math.round(v.height)])}
        nbSave({sizes:me.sizes.flat()})}
      if(NBV!==me)return;
      me.blankAspect=me.sizes[0]?me.sizes[0][1]/me.sizes[0][0]:1.294;
    }
  }catch(e){console.warn(e);if(NBV===me)pages.replaceChildren(h('div',{class:'attach'},h('h2',{},'Couldn’t open this lecture'),h('p',{class:'muted'},navigator.onLine===false?'You’re offline and this file isn’t saved on this device yet. Open it once with internet and it will work offline after that.':'Check your connection and try again.'),h('button',{class:'btn primary',onclick:()=>{const i=NBV.id;closeNotebook(true);openNotebook(i)}},'Try again')));return}
  nbLayout();
  const last=NBV.doc.lastKey&&NBV.keys.indexOf(NBV.doc.lastKey);
  if(last>0)requestAnimationFrame(()=>{const el=NBV&&NBV.els.get(NBV.doc.lastKey);if(el)scroll.scrollTop=el.offsetTop-12});
  nbSave({openedAt:Date.now()});
  if(id.startsWith('cv')&&!NBSEEN.ids[id.slice(2)]&&(LEC&&LEC.files[id.slice(2)]||{}).firstSeen>(NBSEEN.all||''))markSeen({ids:{...NBSEEN.ids,[id.slice(2)]:1}});
}
function nbKeys(){const d=NBV.doc;if(Array.isArray(d.pages)&&d.pages.length)return d.pages.slice();const n=NBV.pdf?NBV.pdf.numPages:0;return Array.from({length:n},(_,i)=>'p'+(i+1))}
function nbWidth(){const cw=NBV.scroll.clientWidth||innerWidth;return Math.max(240,Math.min(cw-24,1100))*NBV.zoom}
function nbLayout(){
  const keep=NBV.scroll.scrollTop/(NBV.pagesEl.scrollHeight||1);
  for(const sf of NBV.surf.values())sf.release();NBV.surf.clear();
  if(NBV.obs)NBV.obs.disconnect();
  NBV.keys=nbKeys();NBV.els=new Map();
  const W=nbWidth(),frag=[];let bi=0;
  NBV.keys.forEach((k,i)=>{
    const blank=k[0]==='b',paper=blank?(((NBV.doc.blank||{})[k]||{}).paper||'lined'):'';
    const el=h('div',{class:'nbp'+(blank?' blank '+paper:''),'data-k':k,style:{width:W+'px',height:Math.round(W*nbPageAspect(k))+'px'}},
      h('div',{class:'inkHost'}),h('span',{class:'pgNo'},blank?`+${++bi}`:String(i+1-bi)),
      blank?h('button',{class:'pgDel',title:'Remove this blank page','aria-label':'Remove this blank page',onclick:ev=>{ev.stopPropagation();nbDelPage(k)}},'×'):null);
    NBV.els.set(k,el);frag.push(el);
  });
  NBV.pagesEl.replaceChildren(...frag);
  NBV.obs=new IntersectionObserver(es=>{for(const e of es){const k=e.target.dataset.k;if(e.isIntersecting)nbShow(k);else nbHide(k)}},{root:NBV.scroll,rootMargin:'120% 0px'});
  for(const el of NBV.els.values())NBV.obs.observe(el);
  NBV.scroll.scrollTop=keep*NBV.pagesEl.scrollHeight;
  nbOnScroll();
}
function nbSurface(k){
  let sf=NBV.surf.get(k);if(sf&&sf.cv.isConnected)return sf;
  const el=NBV.els.get(k);if(!el)return null;
  sf=new InkSurface(InkStore.nb(NBV.id),k,el.querySelector('.inkHost'),nbPageAspect(k));NBV.surf.set(k,sf);return sf;
}
async function nbShow(k){
  const el=NBV.els.get(k);if(!el)return;
  nbSurface(k);
  if(k[0]!=='p'||!NBV.pdf||el.querySelector('canvas.pdfC'))return;
  const id=NBV.id,gen=NBV.gen=(NBV.gen||0);
  try{
    const page=await NBV.pdf.getPage(+k.slice(1));if(!NBV||NBV.id!==id||!el.isConnected)return;
    const W=el.clientWidth,v1=page.getViewport({scale:1});
    let dpr=Math.min(devicePixelRatio||1,2);const H=W*v1.height/v1.width,max=IS_IOS?3.6e6:9e6;if(W*H*dpr*dpr>max)dpr=Math.sqrt(max/(W*H));
    const vp=page.getViewport({scale:W*dpr/v1.width});
    const c=document.createElement('canvas');c.className='pdfC';c.width=Math.floor(vp.width);c.height=Math.floor(vp.height);
    await page.render({canvasContext:c.getContext('2d',{alpha:false}),viewport:vp}).promise;
    if(!NBV||NBV.id!==id||!el.isConnected||gen!==NBV.gen)return;
    el.querySelector('canvas.pdfC')?.remove();el.prepend(c);
  }catch(e){console.warn('page',k,e)}
}
function nbHide(k){const el=NBV&&NBV.els.get(k);if(!el)return;const c=el.querySelector('canvas.pdfC');if(c){c.width=c.height=0;c.remove()}const sf=NBV.surf.get(k);if(sf){sf.release();NBV.surf.delete(k)}}
let nbScrollRaf=0;
function nbOnScroll(){if(nbScrollRaf)return;nbScrollRaf=requestAnimationFrame(()=>{nbScrollRaf=0;if(!NBV)return;const mid=NBV.scroll.scrollTop+NBV.scroll.clientHeight/2;let cur=NBV.keys[0],i0=0;
  NBV.keys.forEach((k,i)=>{const el=NBV.els.get(k);if(el&&el.offsetTop<=mid){cur=k;i0=i}});NBV.cur=cur;NBV.pgInfo.textContent=NBV.keys.length?`${i0+1} / ${NBV.keys.length}`:'';
  clearTimeout(NBV.lastT);NBV.lastT=setTimeout(()=>{if(NBV&&NBV.doc.lastKey!==cur)nbSave({lastKey:cur})},1500)})}
function nbZoom(z){
  if(!NBV)return;z=Math.max(0.5,Math.min(3,z));if(Math.abs(z-NBV.zoom)<0.01)return;
  const s=NBV.scroll,r=z/NBV.zoom,cx=s.scrollLeft+s.clientWidth/2,cy=s.scrollTop+s.clientHeight/2;
  NBV.zoom=z;NBV.gen=(NBV.gen||0)+1;
  const W=nbWidth();for(const [k,el] of NBV.els){el.style.width=W+'px';el.style.height=Math.round(W*nbPageAspect(k))+'px';const c=el.querySelector('canvas.pdfC');if(c){c.width=c.height=0;c.remove()}}
  s.scrollLeft=cx*r-s.clientWidth/2;s.scrollTop=cy*r-s.clientHeight/2;
  for(const sf of NBV.surf.values())sf.resize();
  for(const [k,el] of NBV.els){const b=el.getBoundingClientRect(),sr=s.getBoundingClientRect();if(b.bottom>sr.top-sr.height&&b.top<sr.bottom+sr.height)nbShow(k)}
}
const PAPERS=[['lined','Lined'],['grid','Grid'],['dots','Dots'],['plain','Plain']];
function nbPaperMenu(anchor){
  document.querySelector('.pgMenu')?.remove();
  const m=h('div',{class:'inkPop pgMenu',onclick:e=>e.stopPropagation()},h('small',{style:{width:'auto'}},'Add a page after this one'),
    h('div',{class:'row'},...PAPERS.map(([k,n])=>h('button',{onclick:()=>{m.remove();INKP.paper=k;saveInkPrefs();nbAddPage(k)}},h('i',{class:'nbp blank '+k,style:{position:'relative',boxShadow:'none'}}),n))));
  document.body.append(m);const r=anchor.getBoundingClientRect();m.style.top=r.bottom+8+'px';m.style.left=Math.max(8,Math.min(innerWidth-m.offsetWidth-8,r.right-m.offsetWidth))+'px';
  setTimeout(()=>document.addEventListener('click',()=>m.remove(),{once:true}),0);
}
function nbAddPage(paper){
  if(!NBV)return;const keys=nbKeys(),at=Math.max(0,keys.indexOf(NBV.cur||keys[0]));
  const k='b'+Date.now().toString(36);keys.splice(at+1,0,k);
  nbSave({pages:keys,blank:{...(NBV.doc.blank||{}),[k]:{paper:paper||INKP.paper||'lined',a:+nbPageAspect(NBV.cur||keys[0]).toFixed(4)}}});
  nbLayout();const el=NBV.els.get(k);if(el)NBV.scroll.scrollTo({top:el.offsetTop-12,behavior:'smooth'});toast('Blank page added',1500);
}
function nbDelPage(k){
  const nb=InkStore.nb(NBV.id),has=(nb.pages.get(k)||[]).length;
  if(has&&!confirm('Remove this page and what you wrote on it?'))return;
  const keys=nbKeys().filter(x=>x!==k);if(!keys.length){toast('A notebook needs at least one page.');return}
  nbSave({pages:keys});nbLayout();
}
function closeNotebook(silent){
  if(!NBV)return;
  if(NBV.obs)NBV.obs.disconnect();for(const sf of NBV.surf.values())sf.release();
  for(const el of NBV.els.values()){const c=el.querySelector('canvas.pdfC');if(c)c.width=c.height=0}
  if(NBV.pdf)NBV.pdf.destroy().catch(()=>{});
  const sv=NBV.saveT,id=NBV.id,all=NBV.local;if(sv){clearTimeout(sv);nbDoc(id).update(all).catch(()=>{})}
  InkStore.kick(0);NBV=null;nbView.hidden=true;nbView.replaceChildren();document.body.classList.remove('noting');
  if(!silent&&window.planRender)planRender();
}
addEventListener('resize',()=>{if(NBV&&NBV.keys.length){clearTimeout(NBV.rsT);NBV.rsT=setTimeout(()=>{if(NBV){NBV.gen=(NBV.gen||0)+1;for(const el of NBV.els.values()){const c=el.querySelector('canvas.pdfC');if(c){c.width=c.height=0;c.remove()}}nbLayout()}},200)}});
const nbFile=h('input',{type:'file',accept:'application/pdf,.pdf',hidden:true});document.body.append(nbFile);
nbFile.addEventListener('change',()=>{const f=nbFile.files[0];nbFile.value='';if(f&&nbFile.dataset.code)newNotebook(nbFile.dataset.code,f)});
