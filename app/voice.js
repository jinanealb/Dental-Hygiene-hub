/* ---------- Voice blank pages (Dec 8): talk instead of (or as well as) writing ----------
   A blank-page notebook can hold one "Said out loud" page (page key 'v1'). Each recording becomes an editable text
   block in doc.said = [{id, at, t, src:'rec'|'typed', sec}]. Recording → /api/tts/stt (ElevenLabs speech to text,
   her Listen key); without a key, or when it fails, she types or uses the keyboard mic. Claude's blank-page check
   reads the text together with her handwritten pages (server/ai.go aiBlankInput). The audio itself is not kept. */
const VREC={V:null,on:false,busy:false,mr:null,stream:null,chunks:[],mime:'',t0:0,tick:0,wake:null,failed:null,err:''};
const VMAX=20*60;   // seconds: one recording at most 20 min
const saidKey=V=>(V.keys||nbKeys(V)).find(k=>k[0]==='v');
const saidList=V=>Array.isArray(V.doc.said)?V.doc.said:[];
function saidSave(V,list){nbSave({said:list},V);NBS[V.id]={...(NBS[V.id]||V.doc),said:list}}
function saidRepaint(V){const k=V&&V.els&&saidKey(V),el=k&&V.els.get(k);if(el&&el._paint)el._paint()}
const vClock=s=>`${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`;
const vHasKey=()=>typeof TTS!=='undefined'&&TTS&&TTS.key;

/* the page itself (built by nbLayout for keys starting with 'v') */
function saidPage(V,k,W){
  const el=h('div',{class:'nbp said','data-k':k,style:{width:W+'px',minHeight:Math.round(W*0.6)+'px'}});
  el._paint=()=>saidPaint(V,el);el._paint();
  if(typeof ttsRefresh==='function'&&typeof TTS!=='undefined'&&!TTS)ttsRefresh().then(()=>saidRepaint(V));
  return el;
}
function saidPaint(V,el){
  const L=saidList(V),me=VREC.V===V;
  const items=L.map(x=>{
    const ta=h('textarea',{rows:Math.min(14,Math.max(2,Math.ceil((x.t||'').length/62))),spellcheck:'true','aria-label':'What you said'});ta.value=x.t||'';
    ta.onchange=()=>{const list=saidList(V).map(y=>y.id===x.id?{...y,t:ta.value.trim()}:y);saidSave(V,list)};
    return h('div',{class:'sdItem'},
      h('div',{class:'sdMeta'},h('span',{class:'num'},new Date(x.at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})+(x.sec?` · ${vClock(x.sec)}`:'')+(x.src==='typed'?' · typed':'')),
        h('button',{class:'linkbtn',onclick:()=>{if(!confirm('Delete this part?'))return;saidSave(V,saidList(V).filter(y=>y.id!==x.id));saidRepaint(V)}},'Delete')),ta)});
  let rec;
  if(me&&VREC.on)rec=h('div',{class:'sdRec on'},h('span',{class:'sdDot'}),h('b',{class:'num sdClock'},vClock((Date.now()-VREC.t0)/1000)),h('span',{class:'sub'},'Recording… say everything you remember'),h('button',{class:'btn primary',onclick:()=>vrecStop()},'Stop'));
  else if(me&&VREC.busy)rec=h('div',{class:'sdRec'},h('i',{class:'run'}),h('span',{class:'sub'},'Writing out what you said…'));
  else rec=h('div',{class:'sdRec'},
    h('button',{class:'btn primary sdGo',onclick:()=>vrecStart(V)},h('i',{class:'ic ic-mic'}),L.length?' Record more':' Record'),
    me&&VREC.failed?h('button',{class:'btn',onclick:()=>vrecUpload(V,VREC.failed)},'Try sending again'):null,
    h('span',{class:'sub'},vHasKey()?'Talk, then tap Stop. It turns into text you can fix.':'Add your ElevenLabs key (Cards → ⚙ Settings) to record. For now, type or use the keyboard mic below.'));
  const typed=h('textarea',{rows:3,placeholder:'Type here, or tap the 🎤 on the keyboard and talk',spellcheck:'true'});
  const typeBox=h('details',{class:'sdType',...(vHasKey()?{}:{open:true})},h('summary',{},'Type instead (or use the keyboard mic)'),typed,
    h('div',{class:'row end'},h('button',{class:'btn',onclick:()=>{const t=typed.value.trim();if(!t){toast('Type something first.');return}
      saidSave(V,[...saidList(V),{id:uidc('s'),at:Date.now(),t,src:'typed'}]);saidRepaint(V)}},'Add')));
  el.replaceChildren(
    h('div',{class:'sdHead'},h('b',{},h('i',{class:'ic ic-mic'}),' Said out loud'),h('span',{class:'sub'},'Claude reads this together with your written pages.')),
    ...(me&&VREC.err?[h('p',{class:'sdErr'},VREC.err)]:[]),
    ...(items.length?items:[h('p',{class:'sub sdEmpty'},'Nothing yet. Say everything you remember from the lecture, like you’re explaining it to a classmate. Use the real terms.')]),
    rec,typeBox);
}

/* add the page if the notebook doesn't have it yet (at the top), then go to it */
function saidEnsure(V){
  let k=saidKey(V);
  if(!k){k='v1';nbSave({pages:['v1',...nbKeys(V)]},V);nbLayout(V)}
  const el=V.els.get(k);if(el)V.scroll.scrollTo({top:el.offsetTop-12,behavior:'smooth'});
  return k;
}
function saidTalkButton(V){
  if(typeof TTS!=='undefined'&&!TTS&&typeof ttsRefresh==='function')ttsRefresh();   // know early whether recording is possible
  return h('button',{class:'tbBtn talkB',title:'Say your blank page out loud',onclick:e=>{e.stopPropagation();saidEnsure(V);if(!(VREC.on||VREC.busy))vrecStart(V)}},h('i',{class:'ic ic-mic'}),h('span',{class:'tbl'},' Talk'));
}

/* ---- recording ---- */
async function vrecStart(V){
  if(VREC.on||VREC.busy){toast('Already recording.');return}
  if(typeof TTS!=='undefined'&&!TTS&&typeof ttsRefresh==='function'){try{await ttsRefresh()}catch(e){}}   // key status not loaded yet
  if(!vHasKey()){toast('Add your ElevenLabs key first, or type below.',3000);saidRepaint(V);return}
  if(!navigator.mediaDevices||!window.MediaRecorder){toast('This browser can’t record. Type instead.');return}
  let stream;
  try{stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}})}
  catch(e){toast('The microphone is blocked. Allow it for this site in Settings → Safari, or type instead.',4500);return}
  const mime=['audio/mp4','audio/webm;codecs=opus','audio/webm'].find(m=>MediaRecorder.isTypeSupported(m))||'';
  let mr;try{mr=new MediaRecorder(stream,mime?{mimeType:mime,audioBitsPerSecond:64000}:{})}catch(e){mr=new MediaRecorder(stream)}
  Object.assign(VREC,{V,on:true,busy:false,mr,stream,chunks:[],mime:mr.mimeType||mime||'audio/mp4',t0:Date.now(),failed:null,err:''});
  mr.ondataavailable=e=>{if(e.data&&e.data.size)VREC.chunks.push(e.data)};
  mr.start(1000);
  try{VREC.wake=await navigator.wakeLock.request('screen')}catch(e){VREC.wake=null}   // the screen must stay on while recording
  clearInterval(VREC.tick);VREC.tick=setInterval(()=>{if(!VREC.on)return;const s=(Date.now()-VREC.t0)/1000;
    const k=saidKey(V),c=k&&V.els.get(k)&&V.els.get(k).querySelector('.sdClock');if(c)c.textContent=vClock(s);if(s>=VMAX)vrecStop()},500);
  saidRepaint(V);
}
async function vrecStop(){
  if(!VREC.on)return;const V=VREC.V,mr=VREC.mr,sec=Math.round((Date.now()-VREC.t0)/1000);
  VREC.on=false;VREC.busy=true;clearInterval(VREC.tick);saidRepaint(V);
  await new Promise(res=>{mr.onstop=res;try{mr.stop()}catch(e){res()}});
  for(const t of VREC.stream.getTracks())t.stop();
  try{VREC.wake&&VREC.wake.release()}catch(e){}VREC.wake=null;
  const blob=new Blob(VREC.chunks,{type:VREC.mime});VREC.chunks=[];
  if(sec<2||blob.size<1500){VREC.busy=false;VREC.err='That was too short. Tap Record and talk a bit longer.';saidRepaint(V);return}
  await vrecUpload(V,{blob,sec});
}
async function vrecUpload(V,rec){
  VREC.V=V;VREC.busy=true;VREC.err='';saidRepaint(V);
  try{
    const r=await fetch('/api/tts/stt',{method:'POST',headers:{'Content-Type':rec.blob.type||'audio/mp4'},body:rec.blob});
    const j=await r.json();
    if(!j.ok)throw new Error(j.error||'Couldn’t turn that into text.');
    saidSave(V,[...saidList(V),{id:uidc('s'),at:Date.now(),t:j.text,src:'rec',sec:rec.sec}]);
    VREC.failed=null;toast('Got it. Fix any wrong word, then keep going or check with Claude.',3000);
  }catch(e){VREC.failed=rec;VREC.err=(e&&e.message&&!/fetch|network|load/i.test(e.message)?e.message:'No internet right now.')+' Your recording is kept until you leave this page: tap “Try sending again”.'}
  VREC.busy=false;saidRepaint(V);
}
// leaving the notebook mid-recording: stop and send what was said
window.addEventListener('hashchange',()=>{if(VREC.on&&!(NBV&&VREC.V===NBV)&&!(NB2&&VREC.V===NB2))vrecStop()});

/* ---- Save as PDF: the "Said out loud" page as typed text ---- */
async function saidPdf(out,doc,ref){
  const {StandardFonts,rgb}=PDFLib,font=await out.embedFont(StandardFonts.Helvetica),bold=await out.embedFont(StandardFonts.HelveticaBold);
  const W=ref?ref[0]:612,H=Math.round(W*1.294),M=W*0.08,fs=W*0.019,lh=fs*1.45;
  const safe=s=>String(s||'').replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g,'-').replace(/…/g,'...').replace(/[^\x0A\x20-\x7E\xA0-\xFF]/g,'');
  let page=out.addPage([W,H]),y=H-M;
  const line=(t,f,c)=>{if(y<M){page=out.addPage([W,H]);y=H-M}page.drawText(t,{x:M,y,size:fs,font:f,color:c||rgb(0.12,0.16,0.27)});y-=lh};
  line('Said out loud',bold);y-=lh*0.3;
  for(const x of (doc.said||[])){
    line(new Date(x.at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})+(x.src==='typed'?' (typed)':''),font,rgb(0.5,0.5,0.56));
    for(const para of safe(x.t).split('\n')){let cur='';for(const w of para.split(/\s+/)){const t=cur?cur+' '+w:w;if(font.widthOfTextAtSize(t,fs)>W-2*M&&cur){line(cur,font);cur=w}else cur=t}if(cur)line(cur,font)}
    y-=lh*0.5;
  }
}
