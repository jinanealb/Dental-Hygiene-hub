/* ---------- 🎧 Listen: flashcards read out loud (server/tts.go) ----------
   Her ElevenLabs voice: the server makes one clip per question/answer (once, then nightly for new or edited cards)
   and joins the chosen cards into ONE mp3 (question · pause · answer · gap), so it keeps playing on a locked iPhone
   and the lock-screen / AirPods ⏭ jumps to the next card. Cards without a clip are read by the iPhone voice at the
   end (screen must stay on for that part). Listening never changes the review schedule. */
let TTS=null,ttsAt=0,ttsPollT=0,LS=null;
const lsnAudio=new Audio();lsnAudio.preload='auto';lsnAudio.setAttribute('playsinline','');
const lsnPrefs=()=>{try{return{pause:8,...JSON.parse(localStorage.getItem('cs-listen')||'{}')}}catch(e){return{pause:8}}};
const lsnSetPref=p=>{try{localStorage.setItem('cs-listen',JSON.stringify({...lsnPrefs(),...p}))}catch(e){}};
const lsnSpeakable=n=>n&&(!n.type||n.type==='basic'||n.type==='cloze');
async function lsnPost(url,body){const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body||{})});if(!r.ok)throw new Error('The server answered '+r.status);return r.json()}

function ttsRefresh(sub){
  ttsAt=Date.now();
  return fetch('/api/tts/status'+(sub?'?sub=1':''),{cache:'no-store'}).then(r=>r.ok?r.json():null).then(j=>{
    if(j){TTS={...(TTS||{}),...j};if(j.making&&j.making.running)ttsPoll();if(route().startsWith('cards')&&!RV)render()}return j},()=>null);
}
function ttsPoll(){clearTimeout(ttsPollT);ttsPollT=setTimeout(()=>ttsRefresh(),2000)}

/* ---- Cards tab section ---- */
function lsnSection(set){
  if(Date.now()-ttsAt>60000)ttsRefresh();
  const st=TTS,m=st&&st.making,p=lsnPrefs();
  let voice;
  if(!st)voice='';
  else if(!st.key)voice=`<span class="sub">Voice: iPhone (keep the screen on).</span> <button class="linkbtn" data-ttskey>Add your ElevenLabs voice</button>`;
  else{
    const name=st.voiceName?esc(st.voiceName):'<b style="color:var(--bad)">no voice picked</b>';
    voice=`<span class="sub">Voice: ${name} · audio ready for <b class="num">${st.have}</b> of ${st.cards} card${st.cards===1?'':'s'}</span>`;
    if(m&&m.running)voice+=`<div class="lsnmk"><i style="width:${m.total?Math.round(m.done/m.total*100):3}%"></i></div><span class="sub num">Making audio… ${m.done} of ${m.total} clips</span>`;
    else if(st.voice&&st.need)voice+=` <button class="btn" data-ttsmake>Make audio for ${st.need} card${st.need===1?'':'s'}</button>`;
    if(m&&!m.running&&m.err)voice+=`<div class="sub" style="color:var(--bad)">${esc(m.err)}</div>`;
    voice+=`<div class="sub lsnlinks"><button class="linkbtn" data-ttsvoice>Change voice</button> · <label><input type="checkbox" data-ttsauto ${st.auto?'checked':''}> New cards get audio every night</label> · <button class="linkbtn" data-ttskeydel>Remove key</button></div>`;
  }
  return `<section class="block"><h2><i class="ic ic-phones"></i> Listen</h2><div class="pcard lsncard">
    ${set?`<div class="sub">Hear the question, answer out loud, hear the answer. Start it from a class page with Listen.</div>`:`<div class="lsnrow"><div><b>Hands-free review</b><div class="sub">Hear the question, answer out loud, hear the answer. Keeps playing with the phone locked. Doesn’t change your review schedule.</div></div><button class="btn primary" data-lsn>Listen</button></div>`}
    <div class="lsnvoice">${voice}</div>
    <label class="sub lsnpause">Pause before the answer <select data-lsnpause>${[3,5,8,10,12,15].map(v=>`<option value="${v}" ${v===+p.pause?'selected':''}>${v} s</option>`).join('')}</select></label></div></section>`;
}

/* ---- ElevenLabs key + voice ---- */
function ttsKeySheet(){
  const inp=h('input',{type:'password',placeholder:'sk_…',autocomplete:'off',spellcheck:'false',style:{width:'100%'}});
  const msg=h('p',{class:'small muted'},'On elevenlabs.io: your profile (bottom left) → API Keys → Create. Leave it unrestricted, or turn on Text to Speech, Speech to Text (for talking blank pages), Voices (read) and User (read). It’s saved on your server only.');
  const go=h('button',{class:'btn primary',onclick:async()=>{go.disabled=true;go.textContent='Checking…';
    try{const j=await lsnPost('/api/tts/key',{key:inp.value});
      if(j.ok){inp.value='';closeSheet();await ttsRefresh(true);if(j.voice)toast(`Key saved. Using your voice “${j.voiceName}”.`,3500);else ttsVoiceSheet(j.voices)}
      else{msg.textContent=j.error;msg.style.color='var(--bad)'}}
    catch(e){msg.textContent='Couldn’t reach the server.'}
    go.disabled=false;go.textContent='Save key'}},'Save key');
  openSheet(h('h3',{},'ElevenLabs API key'),msg,inp,h('div',{class:'row end'},h('button',{class:'btn',onclick:closeSheet},'Cancel'),go));
}
async function ttsVoiceSheet(voices){
  if(!voices){openSheet(h('h3',{},'Your voices'),h('p',{class:'sub'},'Loading…'));
    try{const j=await (await fetch('/api/tts/voices',{cache:'no-store'})).json();if(!j.ok){openSheet(h('h3',{},'Your voices'),h('p',{class:'sub'},j.error),h('div',{class:'row end'},h('button',{class:'btn',onclick:closeSheet},'OK')));return}voices=j.voices}
    catch(e){toast('Couldn’t reach the server.');closeSheet();return}}
  const cat={cloned:'Your clone',professional:'Your voice',generated:'Your voice',premade:'ElevenLabs'};
  const list=h('div',{class:'pickList'});
  for(const v of voices)list.append(h('button',{class:'pickI'+(TTS&&TTS.voice===v.id?' on':''),onclick:async()=>{
    if(TTS&&TTS.have&&TTS.voice&&TTS.voice!==v.id&&!confirm('A new voice means making the audio again (uses ElevenLabs credits). Switch?'))return;
    await lsnPost('/api/tts/voice',{id:v.id,name:v.name}).catch(()=>{});closeSheet();toast(`Voice: ${v.name}`);ttsRefresh()}},
    h('i',{style:{background:v.category==='cloned'?'var(--accent)':'#8b8a99'}}),h('span',{},h('b',{},v.name),h('small',{},cat[v.category]||v.category||''))));
  openSheet(h('h3',{},'Which voice reads your cards?'),list,h('div',{class:'row end'},h('button',{class:'btn',onclick:closeSheet},'Cancel')));
}
async function ttsMakeAll(){
  const st=await ttsRefresh(true);if(!st)return;
  const s=st.sub,left=s&&s.limit?Math.max(0,s.limit-s.used):null;
  if(!confirm(`Make audio for ${st.need} card${st.need===1?'':'s'}?\n\nUses about ${st.credits.toLocaleString()} ElevenLabs credits${left!=null?` (you have ${Math.round(left).toLocaleString()} left this month)`:''}. Done once: after that only new or edited cards use credits.`))return;
  try{const j=await lsnPost('/api/tts/make',{});if(!j.ok){toast(j.error,4000);return}toast('Making audio… you can keep using the app.',3000);ttsRefresh()}catch(e){toast('Couldn’t reach the server.')}
}

/* ---- what to listen to ---- */
const lsnShuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
const lsnOk=c=>!c.sus&&lsnSpeakable(c.note);
function lsnLecTitle(id){const n=typeof NBS!=='undefined'&&NBS[id];if(n&&n.title)return n.title;
  try{const f=lecList().find(f=>'cv'+f.id===id);if(f)return lecName(f.name)}catch(e){}return 'Lecture'}
function lsnPicker(){
  const q=FC.queue({},fcNewPerDay()),today=[...q.learn,...q.review,...q.fresh].filter(lsnOk);
  const all=FC.list({inbox:false}).filter(lsnOk),by={};for(const c of all)(by[c.note.code||'']||(by[c.note.code||'']=[])).push(c);
  const list=h('div',{class:'pickList'});
  if(today.length)list.append(h('button',{class:'pickI',onclick:()=>lsnStart(today,'Today’s cards')},h('i',{style:{background:'var(--accent)'}}),h('span',{},h('b',{},'Today’s cards'),h('small',{},`${today.length} card${today.length===1?'':'s'}: due + new, in study order`))));
  for(const code of [...COURSES.map(c=>c.code),''].filter(c=>by[c]))
    list.append(h('button',{class:'pickI',onclick:()=>lsnClassSheet(code,by[code])},h('i',{style:{background:C[code]?C[code].color:'#8b8a99'}}),h('span',{},h('b',{},fcClassName(code)),h('small',{},`${by[code].length} card${by[code].length===1?'':'s'}`))));
  openSheet(h('h3',{},h('i',{class:'ic ic-phones'}),' What do you want to hear?'),all.length?list:h('p',{class:'sub'},'No cards to listen to yet (picture cards can’t be read out loud).'),
    h('div',{class:'row end'},h('button',{class:'btn',onclick:closeSheet},'Cancel')));
}
function lsnClassSheet(code,cards,solo){
  const lec={};for(const c of cards){const s=c.note.src;if(s&&s.id&&(s.k==='slide'||s.k==='blank'))(lec[s.id]||(lec[s.id]=[])).push(c)}
  const list=h('div',{class:'pickList'});
  list.append(h('button',{class:'pickI',onclick:()=>lsnStart(lsnShuffle(cards.slice()),fcClassName(code))},h('i',{style:{background:C[code]?C[code].color:'#8b8a99'}}),h('span',{},h('b',{},`All ${cards.length} cards`),h('small',{},'Shuffled'))));
  for(const [id,cs] of Object.entries(lec).sort((a,b)=>lsnLecTitle(a[0]).localeCompare(lsnLecTitle(b[0]),undefined,{numeric:true}))){
    cs.sort((a,b)=>(a.note.src.p||0)-(b.note.src.p||0)||(a.note.ca||0)-(b.note.ca||0));
    list.append(h('button',{class:'pickI',onclick:()=>lsnStart(cs,lsnLecTitle(id))},h('i',{}),h('span',{},h('b',{},lsnLecTitle(id)),h('small',{},`${cs.length} card${cs.length===1?'':'s'} · slide order`))));
  }
  openSheet(h('h3',{},fcClassName(code)),list,h('div',{class:'row end'},solo?'':h('button',{class:'btn',onclick:lsnPicker},'Back'),h('button',{class:'btn',onclick:closeSheet},'Cancel')));
}

/* ---- the player ---- */
const lsnEl=h('div',{id:'lsn',hidden:true});document.body.append(lsnEl);
function lsnStart(cards,label){
  closeSheet();
  // unlock audio + speech inside the tap (the iPhone only lets a page start sound from a tap)
  try{lsnAudio.src='/api/listen/silence.mp3';lsnAudio.play().catch(()=>{})}catch(e){}
  try{speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(' ');u.volume=0;speechSynthesis.speak(u)}catch(e){}
  LS={label,ids:cards.slice(0,200).map(c=>c.id),items:[],missing:[],i:-1,si:0,phase:'q',state:'prep',msg:'Getting your cards ready…',timers:[]};
  lsnEl.hidden=false;document.body.classList.add('fcopen');lsnPaint();lsnPrepare();
}
async function lsnPrepare(){
  const me=LS;const alive=()=>LS===me;
  try{
    const st=TTS&&Date.now()-ttsAt<30000?TTS:(await ttsRefresh())||{};
    const pause=+lsnPrefs().pause||8;
    let s=await lsnPost('/api/listen/session',{cards:me.ids,pause});if(!alive())return;
    if(s.missing.length&&st.key&&st.voice){
      me.msg=`Making audio for ${s.missing.length} card${s.missing.length===1?'':'s'}…`;lsnPaint();
      const j=await lsnPost('/api/tts/make',{cards:s.missing.map(m=>m.id)});
      if(j.ok){const t0=Date.now();let err='';
        while(alive()&&Date.now()-t0<180000){await new Promise(r=>setTimeout(r,1500));
          const x=await ttsRefresh();if(!x||!x.making)break;const mk=x.making;
          if(mk.total){me.msg=`Making audio… ${mk.done} of ${mk.total} clips`;lsnPaint()}
          if(!mk.running){err=mk.err||'';break}}
        if(!alive())return;
        if(err)toast('ElevenLabs: '+err+' Those cards use the iPhone voice.',5000);
        s=await lsnPost('/api/listen/session',{cards:me.ids,pause});if(!alive())return}
    }
    me.items=s.items||[];me.missing=s.missing||[];me.dur=s.dur||0;
    if(me.items.length){me.state='play';me.i=0;lsnAudio.src=s.url;lsnMedia();lsnAudio.play().catch(()=>{me.state='tap';lsnPaint()})}
    else if(me.missing.length){me.state='speech';lsnSpeech()}
    else{me.state='err';me.msg='Nothing to listen to here (picture cards can’t be read out loud).'}
  }catch(e){if(alive()){me.state='err';me.msg='Couldn’t get the audio. Check your connection and try again.'}}
  if(alive())lsnPaint();
}
const lsnCur=()=>{if(!LS||!LS.items.length)return -1;const t=lsnAudio.currentTime+0.05;let i=0;for(let k=0;k<LS.items.length;k++)if(LS.items[k].t0<=t)i=k;return i};
lsnAudio.addEventListener('timeupdate',()=>{
  if(!LS||LS.state!=='play'&&LS.state!=='paused')return;
  const i=lsnCur(),ph=lsnAudio.currentTime>=LS.items[i].ta-0.05?'a':'q';
  if(i!==LS.i||ph!==LS.phase){LS.i=i;LS.phase=ph;lsnPaint();lsnMeta()}
  const b=lsnEl.querySelector('.lsnbar i');if(b&&LS.dur)b.style.width=(lsnAudio.currentTime/LS.dur*100).toFixed(1)+'%';
});
lsnAudio.addEventListener('play',()=>{if(LS&&(LS.state==='paused'||LS.state==='tap')){LS.state='play';lsnPaint()}});
lsnAudio.addEventListener('pause',()=>{if(LS&&LS.state==='play'&&!lsnAudio.ended){LS.state='paused';lsnPaint()}});
lsnAudio.addEventListener('ended',()=>{if(!LS||LS.state==='prep')return;if(LS.missing.length){LS.state='speech';LS.si=0;lsnSpeech()}else{LS.state='done';lsnPaint()}});

function lsnMedia(){
  if(!('mediaSession' in navigator))return;const ms=navigator.mediaSession;
  const set=(a,f)=>{try{ms.setActionHandler(a,f)}catch(e){}};
  set('play',()=>lsnToggle(true));set('pause',()=>lsnToggle(false));set('previoustrack',lsnPrev);set('nexttrack',lsnNext);
  set('seekbackward',null);set('seekforward',null);   // so the lock screen shows ⏮ ⏭ (= previous / next card)
  lsnMeta();
}
function lsnMeta(){
  if(!('mediaSession' in navigator)||!LS)return;
  const n=LS.state==='speech'?LS.missing.length:LS.items.length,i=LS.state==='speech'?LS.si:LS.i;
  try{navigator.mediaSession.metadata=new MediaMetadata({title:`Card ${Math.min(i+1,n)} of ${n}`,artist:'Chairside Study · Listen',album:LS.label,artwork:[{src:'/icon-512.png',sizes:'512x512',type:'image/png'}]})}catch(e){}
}
function lsnToggle(on){
  if(!LS)return;
  if(LS.state==='speech'||LS.state==='speechPaused'){if(on===false||(on==null&&LS.state==='speech')){LS.state='speechPaused';lsnStopSpeech()}else{LS.state='speech';lsnSpeech()}lsnPaint();return}
  if(on==null)on=lsnAudio.paused;
  if(on){lsnAudio.play().catch(()=>{});LS.state='play'}else{lsnAudio.pause();LS.state='paused'}
  lsnPaint();
}
function lsnPrev(){
  if(!LS)return;
  if(LS.state==='speech'||LS.state==='speechPaused'){lsnStopSpeech();LS.si=Math.max(0,LS.si-1);LS.state='speech';lsnSpeech();return}
  const i=lsnCur();if(i<0)return;const it=LS.items[i];
  lsnAudio.currentTime=lsnAudio.currentTime-it.t0>2||i===0?it.t0:LS.items[i-1].t0;
}
function lsnNext(){
  if(!LS)return;
  if(LS.state==='speech'||LS.state==='speechPaused'){lsnStopSpeech();LS.si++;LS.state='speech';lsnSpeech();return}
  const i=lsnCur();if(i<0)return;
  if(i+1<LS.items.length)lsnAudio.currentTime=LS.items[i+1].t0;else lsnAudio.currentTime=Math.max(0,(LS.dur||lsnAudio.duration)-0.1);
}

/* iPhone voice for cards without ElevenLabs audio (only while the screen is on) */
let lsnWake=null;
function lsnVoice(){const vs=(speechSynthesis.getVoices()||[]).filter(v=>/^en/i.test(v.lang));
  const sc=v=>(/premium/i.test(v.name)?4:/enhanced/i.test(v.name)?2:0)+(/en-(US|CA)/i.test(v.lang)?1:0);return vs.sort((a,b)=>sc(b)-sc(a))[0]||null}
function lsnSay(t,done){const u=new SpeechSynthesisUtterance(t);const v=lsnVoice();if(v){u.voice=v;u.lang=v.lang}else u.lang='en-US';u.onend=done;u.onerror=done;speechSynthesis.speak(u)}
function lsnStopSpeech(){if(!LS)return;LS.timers.forEach(clearTimeout);LS.timers=[];LS.gen=(LS.gen||0)+1;try{speechSynthesis.cancel()}catch(e){}}
async function lsnSpeech(){
  if(!LS)return;const me=LS,gen=me.gen=(me.gen||0)+1,ok=()=>LS===me&&me.gen===gen&&me.state==='speech';
  try{if(!lsnWake&&navigator.wakeLock)lsnWake=await navigator.wakeLock.request('screen')}catch(e){}
  const m=me.missing[me.si];if(!m){me.state='done';lsnPaint();return}
  me.phase='q';lsnPaint();lsnMeta();
  lsnSay(m.q,()=>{if(!ok())return;me.timers.push(setTimeout(()=>{if(!ok())return;me.phase='a';lsnPaint();
    lsnSay(m.a,()=>{if(!ok())return;me.timers.push(setTimeout(()=>{if(!ok())return;me.si++;lsnSpeech()},2000))})},(+lsnPrefs().pause||8)*1000))});
}

function lsnClose(){
  if(LS)lsnStopSpeech();LS=null;
  try{lsnAudio.pause();lsnAudio.removeAttribute('src');lsnAudio.load()}catch(e){}
  if(lsnWake){lsnWake.release().catch(()=>{});lsnWake=null}
  if('mediaSession' in navigator){for(const a of ['play','pause','previoustrack','nexttrack'])try{navigator.mediaSession.setActionHandler(a,null)}catch(e){}try{navigator.mediaSession.metadata=null}catch(e){}}
  lsnEl.hidden=true;document.body.classList.remove('fcopen');render();
}
function lsnFaces(id,fb){const c=FC.card(id);if(!c)return fb?{front:fcPlain(fb.q),back:fcPlain(fb.a)}:{front:'',back:''};return fcFaces({...c,id,note:FC.note(c.n)})}
function lsnPaint(){
  if(!LS)return;const s=LS.state,sp=s==='speech'||s==='speechPaused';
  const n=sp?LS.missing.length:LS.items.length,i=sp?LS.si:LS.i;
  const top=`<div class="fctop"><button class="btn ghost" data-lsx="close" aria-label="Close">✕</button><div class="fcttl"><b>${esc(LS.label)}</b><span class="num">${n&&i>=0&&s!=='done'?`Card ${Math.min(i+1,n)} of ${n}`:''}</span></div><span style="min-width:40px"></span></div>`;
  let body;
  if(s==='prep')body=`<div class="lsnmid"><i class="run"></i><p class="sub">${esc(LS.msg)}</p></div>`;
  else if(s==='err')body=`<div class="lsnmid"><p>${esc(LS.msg)}</p><button class="btn primary" data-lsx="close">Close</button></div>`;
  else if(s==='done')body=`<div class="lsnmid"><h2>Done</h2><p class="sub num">${LS.items.length+LS.missing.length} card${LS.items.length+LS.missing.length===1?'':'s'} heard.</p><div class="row"><button class="btn" data-lsx="again">Again</button><button class="btn primary" data-lsx="close">Close</button></div></div>`;
  else{
    const id=sp?(LS.missing[i]||{}).id:(LS.items[i]||{}).id,f=lsnFaces(id,sp?LS.missing[i]:null);
    body=`<div class="lsnbody"><div class="lsnq">${f.front}</div>${LS.phase==='a'?`<div class="lsna">${f.back}</div>`:'<div class="lsnwait sub">Say your answer out loud…</div>'}</div>
      ${s==='tap'?'<p class="sub" style="text-align:center">Tap ▶ to start.</p>':''}
      ${sp?'':'<div class="lsnbar"><i></i></div>'}
      <div class="lsnctl"><button class="btn" data-lsx="prev" aria-label="Previous card">⏮</button><button class="btn primary lsnplay" data-lsx="toggle" aria-label="Play or pause">${s==='play'||s==='speech'?'❚❚':'▶'}</button><button class="btn" data-lsx="next" aria-label="Next card">⏭</button></div>
      <p class="sub lsnfoot">${sp?'These cards have no ElevenLabs audio yet: iPhone voice, keep the screen on.':'You can lock the phone: it keeps playing. ⏭ on the lock screen or AirPods = next card.'}${!sp&&LS.missing.length?` ${LS.missing.length} card${LS.missing.length===1?'':'s'} without audio come at the end (iPhone voice).`:''}</p>`;
  }
  lsnEl.innerHTML=top+body;
}
lsnEl.addEventListener('click',e=>{const t=e.target.closest('[data-lsx]');if(!t)return;const a=t.dataset.lsx;
  if(a==='close')lsnClose();else if(a==='toggle')lsnToggle();else if(a==='prev')lsnPrev();else if(a==='next')lsnNext();
  else if(a==='again'){if(LS.items.length){LS.state='play';LS.i=0;LS.si=0;lsnAudio.currentTime=0;lsnAudio.play().catch(()=>{});lsnPaint()}else{LS.si=0;LS.state='speech';lsnSpeech()}}});
document.addEventListener('keydown',e=>{if(!LS||lsnEl.hidden||e.target.matches('input,textarea,select'))return;
  if(e.key==='Escape')lsnClose();else if(e.key===' '){e.preventDefault();lsnToggle()}else if(e.key==='ArrowRight')lsnNext();else if(e.key==='ArrowLeft')lsnPrev()});

pv.addEventListener('click',e=>{
  const t=e.target.closest('[data-lsn],[data-lsncls],[data-ttskey],[data-ttskeydel],[data-ttsvoice],[data-ttsmake]');if(!t)return;
  if(t.hasAttribute('data-lsncls')){const code=t.dataset.lsncls==='-'?'':t.dataset.lsncls,cs=FC.list({code,inbox:false}).filter(lsnOk);if(!cs.length)toast('No cards to read out loud here (picture cards can’t be).');else lsnClassSheet(code,cs,true)}
  else if(t.hasAttribute('data-lsn'))lsnPicker();
  else if(t.hasAttribute('data-ttskey'))ttsKeySheet();
  else if(t.hasAttribute('data-ttsvoice'))ttsVoiceSheet();
  else if(t.hasAttribute('data-ttsmake'))ttsMakeAll();
  else if(t.hasAttribute('data-ttskeydel')){if(confirm('Remove your ElevenLabs key from the server? Audio already made stays.'))fetch('/api/tts/key',{method:'DELETE'}).then(()=>{toast('Key removed');ttsRefresh()})}
});
pv.addEventListener('change',e=>{
  const p=e.target.closest('[data-lsnpause]');if(p){lsnSetPref({pause:+p.value});return}
  const a=e.target.closest('[data-ttsauto]');if(a)lsnPost('/api/tts/auto',{on:a.checked}).then(()=>ttsRefresh()).catch(()=>{});
});
