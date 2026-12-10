/* ---------- Editing cards: ✎ in the review screen, "Cards" list per class (search, edit, delete) ----------
   Editing keeps the review schedule (a typo fix shouldn't reset it); "Start over" makes it new again.
   Picture cards open the picture editor (pic.js). */
function fcEditSheet(nid,after){
  const n=FC.note(nid);if(!n){toast('That card is gone.');return}
  if(n.type==='occl'){picEditor(nid,after);return}
  const cl=n.type==='cloze';
  const ta=(v,rows,ph)=>{const t=h('textarea',{rows,placeholder:ph||'',spellcheck:'true'});t.value=v||'';return t};
  const f=ta(n.f,cl?5:3,cl?'Text with gaps: {{c1::answer}}':'Question'),b=cl?null:ta(n.b,4,'Answer'),x=ta(n.x,2,'Optional: why, a memory hook…');
  const code=h('select',{},...[...COURSES.map(c=>h('option',{value:c.code},c.name)),h('option',{value:''},'No class')]);code.value=n.code||'';
  const done=()=>{closeSheet();after&&after()};
  const save=h('button',{class:'btn primary',onclick:()=>{
    if(!f.value.trim()||(b&&!b.value.trim())){toast('The question and the answer can’t be empty.');return}
    if(cl&&!/\{\{c\d+::/.test(f.value)){toast('A gap card needs at least one {{c1::…}}.');return}
    FC.saveNote({...n,f:f.value.trim(),...(b?{b:b.value.trim()}:{}),x:x.value.trim(),code:code.value},nid);toast('Saved',1400);done()}},'Save');
  const del=h('button',{class:'btn ghost',style:{color:'var(--bad)'},onclick:()=>{if(!confirm('Delete this card for good?'))return;FC.deleteNote(nid);toast('Deleted',1400);done()}},'Delete');
  const reset=h('button',{class:'btn ghost',onclick:()=>{if(!confirm('Start this card over as a new card? (Use this if you changed what it means.)'))return;
    FC.saveNote({...n,f:f.value.trim()||n.f,...(b?{b:b.value.trim()||n.b}:{}),x:x.value.trim(),code:code.value},nid);FC.resetNote(nid);toast('Saved · starts over as new',2000);done()}},'Start over');
  const lab=(t,el)=>h('label',{class:'fcedl'},h('span',{},t),el);
  openSheet(h('h3',{},'Edit card'),lab(cl?'Text (gaps in {{c1::…}})':'Question',f),b?lab('Answer',b):'',lab('Extra note',x),lab('Class',code),
    h('p',{class:'small muted',style:{margin:0}},'Saving keeps its review schedule. The audio for Listen is remade tonight.'),
    h('div',{class:'row fcedrow'},del,reset,h('span',{style:{flex:1}}),h('button',{class:'btn',onclick:closeSheet},'Cancel'),save));
  setTimeout(()=>f.focus(),50);
}

/* the cards of one class, newest first, with a search box */
function fcListSheet(code,query=''){
  const notes=[...FC.notes].filter(([id,n])=>(n.code||'')===code&&n.status!=='inbox').sort((a,b)=>(b[1].ca||0)-(a[1].ca||0));
  const q=h('input',{type:'search',placeholder:`Search ${notes.length} card${notes.length===1?'':'s'}…`,style:{width:'100%'}});q.value=query;
  const list=h('div',{class:'list fcedlist'});
  const txt=n=>n.type==='occl'?(n.masks||[]).map(m=>m.a).join(' · '):String(n.f||'').replace(/\{\{c\d+::(.*?)(::.*?)?\}\}/g,'$1');
  const paint=()=>{const s=q.value.trim().toLowerCase();list.replaceChildren();let k=0;
    for(const [id,n] of notes){const t=txt(n),bk=n.type==='occl'?'':String(n.b||'');
      if(s&&!(t+' '+bk+' '+(n.x||'')).toLowerCase().includes(s))continue;if(++k>200)break;
      list.append(h('button',{class:'fcrow fcedit',onclick:()=>fcEditSheet(id,()=>fcListSheet(code,q.value))},
        (n.type==='occl'||n.type==='image')&&n.img?h('img',{class:'fcthumb',src:/^\//.test(n.img)?n.img:blobUrl(n.img),alt:'',loading:'lazy'}):'',
        h('div',{class:'fcrn'},h('b',{},n.type==='occl'?h('i',{class:'ic ic-pic'}):'',n.type==='occl'?` ${(n.masks||[]).length} spot${(n.masks||[]).length===1?'':'s'}`:t),h('span',{class:'sub'},n.type==='occl'?t:bk)),h('span',{class:'sub'},'✎')))}
    if(!k)list.append(h('p',{class:'sub'},'No card matches.'))};
  q.oninput=paint;paint();
  openSheet(h('h3',{},`${fcClassName(code)} · cards`),q,list,h('div',{class:'row end'},h('button',{class:'btn',onclick:closeSheet},'Close')));
}
