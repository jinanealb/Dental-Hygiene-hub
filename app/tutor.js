/* ================= Tutor: chat with Claude about a class or a lecture (her API key, Sonnet 5.5, $5/month cap) =================
   Panel on the right (#tutor). Open from a lecture notebook ("✦ Ask") or a class folder in Notes ("✦ Ask the tutor").
   Chats are docs data/users/<uid>/tutor/<id> {code,cname,lec,lecTitle,title,msgs:[{r,t,at,usd}],usd,err,createdAt,updatedAt},
   written by the server (/api/tutor/ask streams the answer as NDJSON). History lists the chats of the class. */
let TCONV={},TUT={open:false,view:'chat',id:'',code:'',lec:'',lecTitle:'',live:'',busy:false,err:''},TST=null,tstAt=0;
const tutorEl=document.createElement('aside');tutorEl.id='tutor';tutorEl.hidden=true;document.body.append(tutorEl);
function tutorInit(){
  if(!S.db||!S.uid)return;
  S.db.collection(`data/users/${S.uid}/tutor`).onSnapshot(s=>{TCONV={};for(const d of s.docs)TCONV[d.id]=d.data();
    if(TUT.open&&!TUT.busy)tutorPaint();if(route().startsWith('notes-'))render()},()=>{});
}
function tutorStatus(force){
  if(!force&&Date.now()-tstAt<60000)return TST;tstAt=Date.now();
  fetch('/api/tutor/status',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(j=>{if(j){TST=j;if(TUT.open&&!TUT.busy)tutorPaint()}},()=>{});
  return TST;
}
const tutorName=code=>(C[code]&&C[code].name)||code;
const tutorChats=code=>Object.entries(TCONV).filter(([,c])=>!code||c.code===code).sort((a,b)=>(b[1].updatedAt||0)-(a[1].updatedAt||0));
const tutorAgo=t=>{const d=new Date(t),n=new Date();return d.toDateString()===n.toDateString()?d.toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}):d.toLocaleDateString(undefined,{month:'short',day:'numeric'})};

function tutorOpen(o){
  if(TUT.busy&&o.id!==TUT.id){toast('Wait for the answer to finish first.');return}
  const c=o.id&&TCONV[o.id];
  Object.assign(TUT,{open:true,view:'chat',id:o.id||'',code:c?c.code:o.code,lec:c?(c.lec||''):(o.lec||''),lecTitle:c?(c.lecTitle||''):(o.lecTitle||''),live:'',err:''});
  tutorEl.hidden=false;document.body.classList.add('tutoring');tutorStatus(true);tutorPaint();
  setTimeout(()=>{const t=tutorEl.querySelector('textarea');if(t&&!('ontouchstart' in window))t.focus()},60);
}
function tutorClose(){TUT.open=false;tutorEl.hidden=true;document.body.classList.remove('tutoring')}

function tutorPaint(){
  if(!TUT.open)return;
  const st=TST,c=TUT.id&&TCONV[TUT.id],msgs=c?(c.msgs||[]).slice():[];
  const sub=TUT.lecTitle?`${esc(tutorName(TUT.code))} · ${esc(TUT.lecTitle)}`:`${esc(tutorName(TUT.code))} · whole class`;
  const spend=st?`This month: $${(st.month||0).toFixed(2)} of $${st.cap}`:'';
  const head=`<div class="tuHead" style="--c:${C[TUT.code]?C[TUT.code].color:'#7c3aed'}"><div class="tuT"><b><i class="ic ic-spark"></i> Tutor</b><span>${sub}</span></div>
    <div class="tuA"><button class="btn" data-tu="hist">${TUT.view==='hist'?'Back':'History'}</button><button class="btn" data-tu="new">New</button><button class="btn" data-tu="close" aria-label="Close">✕</button></div></div>`;
  if(TUT.view==='hist'){
    const list=tutorChats(TUT.code);
    tutorEl.innerHTML=head+`<div class="tuBody"><h4>Chats for ${esc(tutorName(TUT.code))}</h4>${list.length?list.map(([id,x])=>`<div class="tuRow"><button class="tuOpen" data-tuopen="${esc(id)}"><b>${esc(x.title||'Chat')}</b><span class="sub">${esc(x.lecTitle||'Whole class')} · ${tutorAgo(x.updatedAt||x.createdAt)} · ${Math.ceil((x.msgs||[]).length/2)} question${(x.msgs||[]).length>2?'s':''} · $${(x.usd||0).toFixed(2)}</span></button><button class="linkbtn" data-tudel="${esc(id)}">Delete</button></div>`).join(''):'<p class="sub">No chats yet.</p>'}</div><div class="tuFoot sub">${spend}</div>`;
    return;
  }
  if(TUT.busy&&msgs.length&&msgs[msgs.length-1].r==='a')msgs.pop();
  let body=msgs.map(m=>m.r==='u'?`<div class="tuMsg u">${esc(m.t)}</div>`:`<div class="tuMsg a xplBody">${mdLite(m.t)}</div>`).join('');
  if(TUT.busy)body+=`<div class="tuMsg a xplBody live">${TUT.live?mdLite(TUT.live):'<span class="tuDots"><i></i><i></i><i></i></span>'}</div>`;
  const err=TUT.err||(c&&c.err&&!TUT.busy?c.err:'');
  if(err)body+=`<div class="tuErr">${esc(err)}</div>`;
  if(!msgs.length&&!TUT.busy){
    const ex=TUT.lec?['Explain this lecture simply, from zero','What did I mark as important here?','What are the easy-to-mix ideas in this lecture?']:['What is this class about, in simple words?','I don’t understand something from class, can you explain?'];
    body=`<div class="tuHello"><b>Ask anything about ${TUT.lec?'this lecture':esc(tutorName(TUT.code))}.</b><span class="sub">${TUT.lec?'I can see the slides and what you wrote on them.':'Open the tutor from a lecture so I can see its slides and your notes.'}</span>
      <div class="tuEx">${ex.map(q=>`<button class="xplChip big" data-tuq="${esc(q)}">${esc(q)}</button>`).join('')}</div></div>`+body;
  }
  const noKey=st&&!st.key,capped=st&&st.month>=st.cap;
  tutorEl.innerHTML=head+`<div class="tuBody" id="tuBody">${body}</div>
    <form class="tuIn" data-tuform><textarea rows="2" placeholder="${noKey?'Add your Claude API key first (Cards → ⚙ Settings)':capped?'Monthly limit reached: back on the 1st':'Ask a question…'}" ${noKey||capped?'disabled':''} maxlength="4000"></textarea>
    <button class="btn primary" type="submit" ${TUT.busy||noKey||capped?'disabled':''}>${TUT.busy?'…':'Send'}</button></form>
    <div class="tuFoot sub">${spend}${c&&c.usd?` · this chat $${c.usd.toFixed(2)}`:''}</div>`;
  const b=tutorEl.querySelector('#tuBody');if(b)b.scrollTop=b.scrollHeight;
}

async function tutorSend(q){
  q=(q||'').trim();if(!q||TUT.busy)return;
  TUT.busy=true;TUT.live='';TUT.err='';
  const c=TUT.id&&TCONV[TUT.id];if(c)c.msgs=[...(c.msgs||[]),{r:'u',t:q,at:Date.now()}];
  else{TUT.tmp='tmp';TCONV.tmp={code:TUT.code,lec:TUT.lec,lecTitle:TUT.lecTitle,title:q,msgs:[{r:'u',t:q,at:Date.now()}],createdAt:Date.now(),updatedAt:Date.now()};TUT.id='tmp'}
  tutorPaint();
  const body={q,code:TUT.code,cname:tutorName(TUT.code),lec:TUT.lec};if(TUT.id&&TUT.id!=='tmp')body.id=TUT.id;
  let paintT=0;const repaint=()=>{if(paintT)return;paintT=setTimeout(()=>{paintT=0;const el=tutorEl.querySelector('.tuMsg.live');if(el){el.innerHTML=mdLite(TUT.live);const b=tutorEl.querySelector('#tuBody');if(b&&b.scrollHeight-b.scrollTop-b.clientHeight<160)b.scrollTop=b.scrollHeight}else tutorPaint()},120)};
  try{
    const r=await fetch('/api/tutor/ask',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(!r.ok||!r.body)throw new Error('http');
    const rd=r.body.getReader(),dec=new TextDecoder();let buf='';
    for(;;){const {value,done}=await rd.read();if(done)break;buf+=dec.decode(value,{stream:true});let i;
      while((i=buf.indexOf('\n'))>=0){const ln=buf.slice(0,i);buf=buf.slice(i+1);if(!ln.trim())continue;let ev;try{ev=JSON.parse(ln)}catch(e){continue}
        if(ev.id){if(TUT.id==='tmp'){TCONV[ev.id]={...TCONV.tmp};delete TCONV.tmp}TUT.id=ev.id}
        else if(ev.d){TUT.live+=ev.d;repaint()}
        else if(ev.error){TUT.err=ev.error}
        else if(ev.done){const cc=TCONV[TUT.id];if(cc){cc.msgs=[...(cc.msgs||[]),{r:'a',t:TUT.live,at:Date.now(),usd:ev.usd}];cc.usd=(cc.usd||0)+(ev.usd||0)}if(TST)TST.month=ev.month}}}
  }catch(e){TUT.err=TUT.live?'The connection dropped. The full answer is saved: reopen this chat in a minute.':'Couldn’t reach the server. Check your connection.'}
  if(TUT.id==='tmp'){delete TCONV.tmp;TUT.id=''}
  clearTimeout(paintT);TUT.busy=false;TUT.live='';tutorPaint();tutorStatus(true);
}

tutorEl.addEventListener('click',e=>{
  const t=e.target.closest('[data-tu],[data-tuopen],[data-tudel],[data-tuq]');if(!t)return;const d=t.dataset;
  if(d.tu==='close')tutorClose();
  else if(d.tu==='hist'){TUT.view=TUT.view==='hist'?'chat':'hist';tutorPaint()}
  else if(d.tu==='new'){if(TUT.busy)return;Object.assign(TUT,{view:'chat',id:'',err:''});tutorPaint()}
  else if(d.tuopen){const c=TCONV[d.tuopen];if(c)tutorOpen({id:d.tuopen})}
  else if(d.tudel){if(TUT.busy&&TUT.id===d.tudel)return;if(!confirm('Delete this chat?'))return;
    S.db.doc(`data/users/${S.uid}/tutor/${d.tudel}`).delete().then(()=>{delete TCONV[d.tudel];if(TUT.id===d.tudel)TUT.id='';tutorPaint()}).catch(()=>toast('Couldn’t delete. Check your connection.'))}
  else if(d.tuq)tutorSend(d.tuq);
});
tutorEl.addEventListener('submit',e=>{e.preventDefault();const ta=tutorEl.querySelector('textarea');const q=ta.value;if(!q.trim())return;ta.value='';tutorSend(q)});
tutorEl.addEventListener('keydown',e=>{if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)&&e.target.tagName==='TEXTAREA'){e.preventDefault();tutorEl.querySelector('form').requestSubmit()}});

/* entry points used by notes.js */
function tutorNbButton(V){
  const d=V.doc||{};const lec=d.bp&&d.bp.lec?d.bp.lec:(d.kind==='cv'||d.kind==='pdf'?V.id:'');
  const code=d.code||(lec&&NBS[lec]&&NBS[lec].code)||'';if(!code)return null;
  const lt=lec&&lec!==V.id&&NBS[lec]?NBS[lec].title:d.title;
  return h('button',{class:'tbBtn tuB',title:'Ask the tutor about this lecture',onclick:e=>{e.stopPropagation();tutorOpen({code,lec,lecTitle:lec?(lt||''):''})}},h('i',{class:'ic ic-spark'}),' Ask');
}
function tutorClassBlock(code){
  const list=tutorChats(code).slice(0,4);if(!list.length)return '';
  return `<section class="block"><div class="row-head"><h2>Tutor chats</h2><button class="linkbtn" data-tuclass="${code}">New chat</button></div><div class="tuList">${list.map(([id,x])=>`<button class="pcard tuCard" data-tuchat="${esc(id)}"><b>${esc(x.title||'Chat')}</b><span class="sub">${esc(x.lecTitle||'Whole class')} · ${tutorAgo(x.updatedAt||x.createdAt)}</span></button>`).join('')}</div></section>`;
}
