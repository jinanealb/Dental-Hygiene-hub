/* ---------- Picture cards: "What is this?" with an arrow on a slide / book page / photo ----------
   Note {type:'occl', img: blob of the picture, ar: height/width, hide: [[x0,y0,x1,y1]…] label covers (0–1),
         masks: [{o, a: name, p: [x,y] arrow tip (0–1), l: [indexes in hide that name it]}]}  → one card per mask.
   Every label stays covered while a card is asked (harder, like the exam); the answer uncovers its own label.
   Claude makes them (server/pic.go, job kind "pic"); they go straight into the deck; ✎ opens the editor. */
function picArrow(p,H,sel){
  const T=[p[0]*1000,p[1]*H];let d=[T[0]-500,T[1]-H/2],L=Math.hypot(d[0],d[1]);if(L<1){d=[-1,-1];L=Math.SQRT2}
  let u=[d[0]/L,d[1]/L],S=[T[0]+u[0]*150,T[1]+u[1]*150];
  if(S[0]<8||S[0]>992||S[1]<8||S[1]>H-8){u=[-u[0],-u[1]];S=[T[0]+u[0]*150,T[1]+u[1]*150]}   // no room outside: come from the inside
  const v=[-u[0],-u[1]],n=[-v[1],v[0]],B=[T[0]-v[0]*30,T[1]-v[1]*30];
  const head=`${T[0]},${T[1]} ${B[0]+n[0]*13},${B[1]+n[1]*13} ${B[0]-n[0]*13},${B[1]-n[1]*13}`;
  return `<g class="pcarrow${sel?' sel':''}"><line x1="${S[0]}" y1="${S[1]}" x2="${B[0]}" y2="${B[1]}" class="h"/><polygon points="${head}" class="h"/><line x1="${S[0]}" y1="${S[1]}" x2="${B[0]}" y2="${B[1]}"/><polygon points="${head}"/></g>`;
}
function picSvg(n,spot,reveal,o={}){
  const ar=n.ar||0.75,H=Math.round(1000*ar);
  const covers=(n.hide||[]).map((b,i)=>reveal&&spot&&(spot.l||[]).includes(i)?'':`<rect x="${b[0]*1000}" y="${b[1]*H}" width="${Math.max(4,(b[2]-b[0])*1000)}" height="${Math.max(4,(b[3]-b[1])*H)}" class="pccov" data-cov="${i}"/>`).join('');
  const arrows=o.all?(n.masks||[]).filter(m=>m.p).map(m=>picArrow(m.p,H,spot&&m.o===spot.o)).join(''):spot&&spot.p?picArrow(spot.p,H,true):'';
  return `<div class="pcwrap"><img src="${blobUrl(n.img)}" alt="" draggable="false"><svg viewBox="0 0 1000 ${H}" preserveAspectRatio="none">${covers}${arrows}${o.extra||''}</svg></div>`;
}
function picFaces(c,n){
  const m=(n.masks||[]).find(x=>+x.o===+c.o)||{};
  return{front:picSvg(n,m,false)+'<div class="pcq">What is this?</div>',back:picSvg(n,m,true)+`<div class="pca">${esc(m.a||'')}</div>`+(m.x?`<div class="fcx">${fcPlain(m.x)}</div>`:'')+(n.x?`<div class="fcx">${fcPlain(n.x)}</div>`:'')};
}

/* ---- editor: rename / move / add / delete spots, remove or draw label covers ---- */
function picEditor(nid,after){
  const n0=FC.note(nid);if(!n0)return;
  const n={...n0,masks:(n0.masks||[]).map(m=>({...m,l:(m.l||[]).slice()})),hide:(n0.hide||[]).map(b=>b.slice())};
  let sel=n.masks[0]?n.masks[0].o:0,mode='arrow',drag=null;
  const pic=h('div',{class:'pced'}),rows=h('div',{class:'pcrows'});
  const tabs=h('div',{class:'seg'});
  const setMode=m=>{mode=m;paint()};
  const paint=()=>{
    const spot=n.masks.find(m=>m.o===sel);
    const ex=drag?`<rect x="${Math.min(drag[0],drag[2])*1000}" y="${Math.min(drag[1],drag[3])*1000*(n.ar||.75)}" width="${Math.abs(drag[2]-drag[0])*1000}" height="${Math.abs(drag[3]-drag[1])*1000*(n.ar||.75)}" class="pcnew"/>`:'';
    pic.innerHTML=picSvg(n,spot,false,{all:true,extra:ex});
    tabs.replaceChildren(h('button',{class:mode==='arrow'?'on':'',onclick:()=>setMode('arrow')},'Move arrow'),h('button',{class:mode==='cover'?'on':'',onclick:()=>setMode('cover')},'Label covers'));
    rows.replaceChildren(...n.masks.map((m,i)=>{const inp=h('input',{value:m.a||'',placeholder:'Name of this part',oninput:()=>{m.a=inp.value}});inp.value=m.a||'';
      return h('div',{class:'pcrow'+(m.o===sel?' on':''),onclick:e=>{if(e.target.closest('button'))return;sel=m.o;mode='arrow';paint()}},h('b',{class:'num'},String(i+1)),inp,
        h('button',{class:'btn ghost',title:'Delete this spot',onclick:()=>{n.masks=n.masks.filter(x=>x!==m);if(sel===m.o)sel=n.masks[0]?n.masks[0].o:0;paint()}},'✕'))}),
      h('button',{class:'btn',onclick:()=>{const o=Math.max(0,...n.masks.map(m=>+m.o||0))+1;n.masks.push({o,a:'',p:null,l:[]});sel=o;mode='arrow';paint();toast('Tap the picture where the arrow should point.',2500)}},'+ Add a spot'));
    hint.textContent=mode==='arrow'?'Tap the picture to move the arrow of the selected spot.':'Tap a grey cover to remove it. Drag on the picture to cover a label.';
  };
  const hint=h('p',{class:'small muted',style:{margin:0}});
  const pt=e=>{const r=pic.querySelector('svg').getBoundingClientRect();return[Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))]};
  pic.addEventListener('pointerdown',e=>{
    if(mode==='arrow'){const m=n.masks.find(x=>x.o===sel);if(!m)return;m.p=pt(e);paint();return}
    const cov=e.target.closest('[data-cov]');
    if(cov){const i=+cov.dataset.cov;n.hide.splice(i,1);for(const m of n.masks)m.l=(m.l||[]).filter(k=>k!==i).map(k=>k>i?k-1:k);paint();return}
    const p=pt(e);drag=[p[0],p[1],p[0],p[1]];pic.setPointerCapture(e.pointerId);e.preventDefault();
  });
  pic.addEventListener('pointermove',e=>{if(!drag)return;const p=pt(e);drag[2]=p[0];drag[3]=p[1];paint()});
  pic.addEventListener('pointerup',()=>{if(!drag)return;const b=[Math.min(drag[0],drag[2]),Math.min(drag[1],drag[3]),Math.max(drag[0],drag[2]),Math.max(drag[1],drag[3])];drag=null;
    if(b[2]-b[0]>0.01&&b[3]-b[1]>0.01){n.hide.push(b);const m=n.masks.find(x=>x.o===sel);if(m)m.l.push(n.hide.length-1)}paint()});
  const done=()=>{closeSheet();after&&after()};
  const save=h('button',{class:'btn primary',onclick:()=>{
    const masks=n.masks.filter(m=>(m.a||'').trim()&&m.p);if(!masks.length){toast('Keep at least one spot with a name and an arrow.');return}
    FC.saveNote({...n0,masks:masks.map(m=>({...m,a:m.a.trim()})),hide:n.hide},nid);toast('Saved',1400);done()}},'Save');
  openSheet(h('h3',{},'Edit picture card'),tabs,pic,hint,rows,
    h('div',{class:'row fcedrow'},h('button',{class:'btn ghost',style:{color:'var(--bad)'},onclick:()=>{if(!confirm('Delete this picture and all its spots?'))return;FC.deleteNote(nid);toast('Deleted',1400);done()}},'Delete'),
      h('button',{class:'btn ghost',onclick:()=>{if(!confirm('Start these cards over as new?'))return;FC.resetNote(nid);toast('Starts over as new',1600)}},'Start over'),
      h('span',{style:{flex:1}}),h('button',{class:'btn',onclick:closeSheet},'Cancel'),save));
  paint();
}

/* ---- making them with Claude ---- */
function picStart(p){aiRun({kind:'pic',...p}).then(id=>{if(id){closeSheet();toast('Claude is looking at your pictures… they’ll go straight into your cards.',3500)}})}
function picNeedKey(){if(!aiReady()){aiKeySheet();return true}return false}
function picPages(s){const out=new Set();for(const part of String(s||'').split(/[,\s]+/)){const m=part.match(/^(\d+)(?:-(\d+))?$/);if(!m)continue;const a=+m[1],b=+(m[2]||m[1]);for(let k=Math.min(a,b);k<=Math.max(a,b)&&out.size<30;k++)out.add(k)}return [...out].slice(0,12)}
function picSheet(code){
  if(picNeedKey())return;
  openSheet(h('h3',{},h('i',{class:'ic ic-pic'}),' Picture cards'),h('p',{class:'small muted',style:{margin:0}},'Claude finds labelled diagrams, covers every label and points an arrow at each part: “What is this?”. They go straight into your cards; ✎ fixes a wrong arrow.'),
    h('button',{class:'pcard aiact',onclick:()=>{const go=code=>aiLecturePicker(code,'From which lecture?','Next: let Claude pick the diagram slides, or choose slides yourself.',x=>picLectureSheet(code,x));code?aiNeedLec(code,go):aiClassPicker('Which class?',go)}},h('b',{},'From lecture slides'),h('span',{class:'sub'},'Claude picks the slides with labelled diagrams · about $0.10–0.25 a lecture')),
    h('button',{class:'pcard aiact',onclick:()=>picBookSheet(code)},h('b',{},'From a textbook page'),h('span',{class:'sub'},'A figure in one of your books · about $0.03 a page')),
    h('button',{class:'pcard aiact',onclick:()=>picPhotoSheet(code)},h('b',{},'From a photo'),h('span',{class:'sub'},'Typodont, skull, handout… · about $0.03')),
    h('div',{class:'row end'},h('button',{class:'btn',onclick:closeSheet},'Cancel')));
}
function picLectureSheet(code,x,page){
  const inp=h('input',{placeholder:'e.g. 12, 15-18',inputmode:'numeric',style:{width:'100%'}});if(page)inp.value=page;
  openSheet(h('h3',{},h('i',{class:'ic ic-pic'}),' '+x.name),
    h('button',{class:'pcard aiact',onclick:()=>picStart({code,title:x.name,src:[{k:'slide',id:x.id,all:true}]})},h('b',{},'Let Claude pick the diagram slides'),h('span',{class:'sub'},'Up to 12 slides')),
    h('div',{class:'pcard'},h('b',{},'Only these slides'),inp,h('div',{class:'row end'},h('button',{class:'btn primary',onclick:()=>{const p=picPages(inp.value);if(!p.length){toast('Type slide numbers, e.g. 12, 15-18');return}picStart({code,title:x.name,src:[{k:'slide',id:x.id,pages:p}]})}},'Make cards'))),
    h('div',{class:'row end'},h('button',{class:'btn',onclick:closeSheet},'Cancel')));
}
function picCodeSelect(pre){const s=h('select',{},...COURSES.map(c=>h('option',{value:c.code},c.name)));s.value=pre&&C[pre]?pre:COURSES.some(c=>c.code==='DH133')?'DH133':COURSES[0].code;return s}
function picBookSheet(pre){
  const books=(S.books||[]).slice();
  const bs=h('select',{},...books.map(b=>h('option',{value:b.id},b.title||'Book')));
  const pg=h('input',{placeholder:'Page numbers, e.g. 214 or 214-216',inputmode:'numeric',style:{width:'100%'}}),code=picCodeSelect(pre);
  openSheet(h('h3',{},h('i',{class:'ic ic-pic'}),' From a textbook page'),h('label',{class:'fcedl'},h('span',{},'Book'),bs),h('label',{class:'fcedl'},h('span',{},'Page (as the reader shows it)'),pg),h('label',{class:'fcedl'},h('span',{},'Class'),code),
    h('div',{class:'row end'},h('button',{class:'btn',onclick:closeSheet},'Cancel'),h('button',{class:'btn primary',onclick:()=>{const p=picPages(pg.value);if(!p.length){toast('Type a page number.');return}
      const b=books.find(x=>x.id===bs.value);picStart({code:code.value,title:(b&&b.title||'Book')+' p. '+p.join(', '),src:[{k:'book',id:bs.value,pages:p}]})}},'Make cards')));
}
function picPhotoSheet(pre){
  const file=h('input',{type:'file',accept:'image/*'}),code=picCodeSelect(pre),msg=h('p',{class:'small muted',style:{margin:0}},'Take a photo or pick one. It’s shrunk before upload.');
  const go=h('button',{class:'btn primary',onclick:async()=>{const f=file.files&&file.files[0];if(!f){toast('Pick a photo first.');return}
    go.disabled=true;go.textContent='Uploading…';
    try{const blob=await picShrink(f,1600);const r=await fetch('/api/assets',{method:'POST',headers:{'Content-Type':'image/jpeg'},body:blob});const j=await r.json();
      picStart({code:code.value,title:'Photo',src:[{k:'photo',blob:j.id}]})}
    catch(e){msg.textContent='Couldn’t read or upload that photo.';msg.style.color='var(--bad)';go.disabled=false;go.textContent='Make cards'}}},'Make cards');
  openSheet(h('h3',{},h('i',{class:'ic ic-pic'}),' From a photo'),msg,file,h('label',{class:'fcedl'},h('span',{},'Class'),code),h('div',{class:'row end'},h('button',{class:'btn',onclick:closeSheet},'Cancel'),go));
}
function picShrink(file,max){return new Promise((res,rej)=>{const img=new Image(),url=URL.createObjectURL(file);
  img.onload=()=>{const k=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight)),c=document.createElement('canvas');c.width=Math.round(img.naturalWidth*k);c.height=Math.round(img.naturalHeight*k);
    c.getContext('2d').drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(url);c.toBlob(b=>b?res(b):rej(new Error('jpeg')),'image/jpeg',0.86)};
  img.onerror=()=>{URL.revokeObjectURL(url);rej(new Error('image'))};img.src=url})}

/* a finished job → cards (ids come from the job, so a second device adding them changes nothing) */
function picAdd(jid){
  const j=AIJ[jid];if(!j||j.kind!=='pic'||j.status!=='done'||j.added!=null)return;
  let k=0;
  (j.result&&j.result.pictures||[]).forEach((pc,i)=>{const spots=(pc.spots||[]).filter(s=>s.a&&s.p);if(!spots.length||!pc.img)return;
    const nid=`pic_${jid}_${i}`;k+=spots.length;if(FC.note(nid))return;
    FC.saveNote({type:'occl',f:'',b:'',x:'',img:pc.img,ar:pc.ar,hide:pc.hide||[],masks:spots.map((s,m)=>({o:m+1,a:s.a,p:s.p,l:s.l||[]})),
      code:j.code||'',tags:['claude','picture'],src:pc.src||null,status:'active'},nid)});
  j.added=k;aiDoc(jid).update({added:k}).catch(()=>{});
  if(Date.now()-(j.endedAt||0)<10*60e3)toast(k?`${k} picture card${k===1?'':'s'} added to ${fcClassName(j.code||'')}.`:'Claude found no labelled diagram there.',4000);
}
