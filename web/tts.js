'use strict';
/* Read aloud with Gemini TTS (no local voices) */
const TTS_DEFAULT_MODELS=['gemini-3.8-flash-tts','gemini-3.8-flash-lite-tts','gemini-3.1-flash-tts-preview','gemini-2.5-flash-preview-tts','gemini-2.5-pro-preview-tts'];
const TTS_VOICES=[
  ['Kore','女性','しっかり'],['Zephyr','女性','明るい'],['Leda','女性','若々しい'],['Aoede','女性','軽やか'],['Callirrhoe','女性','おおらか'],
  ['Autonoe','女性','明るい'],['Despina','女性','なめらか'],['Erinome','女性','はっきり'],['Laomedeia','女性','元気'],['Achernar','女性','やわらか'],
  ['Gacrux','女性','大人っぽい'],['Pulcherrima','女性','前向き'],['Vindemiatrix','女性','おだやか'],['Sulafat','女性','あたたかい'],
  ['Puck','男性','元気'],['Charon','男性','知的'],['Fenrir','男性','活発'],['Orus','男性','しっかり'],['Enceladus','男性','息まじり'],
  ['Iapetus','男性','はっきり'],['Umbriel','男性','おおらか'],['Algieba','男性','なめらか'],['Algenib','男性','低めのかすれ声'],['Rasalgethi','男性','知的'],
  ['Alnilam','男性','しっかり'],['Schedar','男性','落ち着いた'],['Achird','男性','親しみやすい'],['Zubenelgenubi','男性','気さく'],['Sadachbia','男性','いきいき'],
  ['Sadaltager','男性','物知り'],
];
const TTS_RATES=[0.6,0.75,0.9,1,1.15,1.3,1.5];
function ttsCfg(){const P=Store.data.prefs;const t=P.tts||(P.tts={});if(!t.voice)t.voice='Kore';if(!t.rate)t.rate=1;return t}
function ttsModels(){const a=aiCfg();const extra=(a.extra||'').split(/[\s,]+/).filter(x=>/tts/i.test(x));return[...new Set([...extra,...(a.ttsModels&&a.ttsModels.length?a.ttsModels:TTS_DEFAULT_MODELS)])]}
function ttsModel(){const t=ttsCfg(),ms=ttsModels();return t.model&&ms.includes(t.model)?t.model:ms[0]}
// USD per 1M tokens [text in, audio out]
const ttsPrice=m=>/2\.5-flash/.test(m)?[0.5,10]:[1,20];
Gemini.listTts=async function(key){
  const r=await fetch(`${GEM}/models?pageSize=1000`,{headers:{'x-goog-api-key':key}});const j=await jsonOrThrow(r);
  return(j.models||[]).filter(m=>(m.supportedGenerationMethods||[]).includes('generateContent')).map(m=>m.name.replace(/^models\//,'')).filter(n=>/^gemini/.test(n)&&/tts/i.test(n)).sort().reverse();
};

/* ---- text ---- */
function ttsClean(s){
  return String(s||'').replace(/\r/g,'').replace(/[ \t　]+/g,' ')
    .replace(/([^\n])\n(?!\n)/g,(m,a)=>/[。．.！？!?」』）)：:]/.test(a)?a+'\n':/[　-鿿＀-￯]/.test(a)?a:a+' ')
    .replace(/\n{2,}/g,'\n').trim();
}
function ttsChunks(text){
  const sents=ttsClean(text).split(/(?<=[。！？!?](?:[」』）)"'])*)\s*|(?<=[.;:](?:["')])*)\s+|\n+/).map(s=>s.trim()).filter(Boolean);
  const out=[];let cur='';
  const lim=()=>out.length?700:160;
  const push=()=>{if(cur.trim())out.push(cur.trim());cur=''};
  for(let s of sents){
    while(s.length>lim()){
      if(cur)push();
      let cut=Math.max(s.lastIndexOf('、',lim()),s.lastIndexOf(', ',lim()),s.lastIndexOf(' ',lim()));
      if(cut<lim()*0.4)cut=lim();
      out.push(s.slice(0,cut+1).trim());s=s.slice(cut+1);
    }
    const sep=cur&&/[A-Za-z0-9.,;:!?'")]$/.test(cur)?' ':'';
    if((cur+sep+s).length>lim())push();
    cur+=(cur&&/[A-Za-z0-9.,;:!?'")]$/.test(cur)?' ':'')+s;
  }
  push();
  return out;
}
function mdPlain(s){return String(s||'').replace(/```[\s\S]*?```/g,'').replace(/`([^`]+)`/g,'$1').replace(/\*\*([^*]+)\*\*/g,'$1').replace(/(^|\s)[*_]([^*_\n]+)[*_]/g,'$1$2').replace(/^\s*#{1,6}\s+/gm,'').replace(/^\s*[-*・]\s+/gm,'').replace(/^\s*(-{3,}|\*{3,})\s*$/gm,'')}

/* image-only pages: let the chat model transcribe them first */
const OCR_PROMPT='この画像は本の1ページです。読み上げに使うので、本文を読む順番どおりにそのまま書き起こしてください。縦書きなら右の行から順に読んでください。ルビ（ふりがな）・ページ番号・柱（欄外の見出し）は除き、説明や前置きは付けず、書き起こした文字だけを出力してください。文字がなければ「（文字なし）」とだけ出力してください。';
const ocrCache=new Map();
async function ttsOcr(c,p,signal){
  const k=c.key+'|'+p;if(ocrCache.has(k))return ocrCache.get(k);
  const a=aiCfg();const img=await c.reader.src.pageImage(p,1600);
  const r=await fetch(`${GEM}/models/${encodeURIComponent(aiModel())}:generateContent`,{method:'POST',signal,headers:Gemini.hdr(a.key),body:JSON.stringify({contents:[{role:'user',parts:[{inlineData:{mimeType:'image/jpeg',data:img}},{text:OCR_PROMPT}]}],generationConfig:{maxOutputTokens:4096}})});
  const j=await jsonOrThrow(r);
  let t=(j.candidates?.[0]?.content?.parts||[]).filter(x=>!x.thought).map(x=>x.text||'').join('').trim();
  if(/^（?文字なし）?$/.test(t))t='';
  ocrCache.set(k,t);if(ocrCache.size>200)ocrCache.delete(ocrCache.keys().next().value);
  return t;
}

/* ---- audio ---- */
function wavBlob(pcm,rate){
  const b=new ArrayBuffer(44),v=new DataView(b);const W=(o,s)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i))};
  W(0,'RIFF');v.setUint32(4,36+pcm.length,true);W(8,'WAVE');W(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);
  v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);W(36,'data');v.setUint32(40,pcm.length,true);
  return new Blob([b,pcm],{type:'audio/wav'});
}

// Gemini 3.8+ TTS reads the text verbatim; the reading style goes into speech_metadata (Interactions API)
const newTtsApi=m=>{const v=/gemini-(\d+)\.(\d+)/.exec(m);return!!v&&(+v[1]>3||(+v[1]===3&&+v[2]>=8))};
const fetchRetry=async(url,init)=>{let tries=0;for(;;){const r=await fetch(url,init);try{return await jsonOrThrow(r)}catch(e){if(e.status>=500&&tries++<1)continue;throw e}}};
function audioBlob(bytes,mime){
  if(bytes.length>12&&String.fromCharCode(...bytes.subarray(0,4))==='RIFF')return{blob:new Blob([bytes],{type:'audio/wav'}),sec:Math.max(0,bytes.length-44)/48000};
  if(/mpeg|mp3|ogg/.test(mime||''))return{blob:new Blob([bytes],{type:mime.split(';')[0]}),sec:bytes.length/16000};
  const rate=+((/rate=(\d+)/.exec(mime||'')||[])[1])||24000;
  return{blob:wavBlob(bytes,rate),sec:bytes.length/(rate*2)};
}
async function ttsInteractions(key,model,voice,style,text,signal){
  const item={type:'text',text};if(style)item.annotations=[{type:'speech_metadata',style}];
  const j=await fetchRetry(`${GEM}/interactions`,{method:'POST',signal,headers:Gemini.hdr(key),body:JSON.stringify({model,input:[{type:'user_input',content:[item]}],response_format:{type:'audio'},generation_config:{speech_config:[{voice}]}})});
  const blocks=(j.steps||[]).filter(s=>s.type==='model_output').flatMap(s=>s.content||[]).filter(c=>c.type==='audio'&&c.data);
  const au=blocks[blocks.length-1]||j.output_audio;
  if(!au||!au.data)throw new Error('音声が返ってきませんでした');
  const r=audioBlob(b64u8(au.data),au.mime_type||au.mimeType);
  const u=j.usage||j.usage_metadata||{};
  r.inTok=u.total_input_tokens||u.input_tokens||0;r.outTok=u.total_output_tokens||u.output_tokens||0;
  return r;
}
async function ttsGenerate(key,model,voice,style,text,signal){
  // older TTS models take the direction in the prompt; mark the transcript clearly so only it is spoken
  const prompt=style?`Synthesize speech for the transcript below. The notes are direction only: do NOT speak them. Speak ONLY the text under #### TRANSCRIPT.\n\n### DIRECTOR'S NOTES\n${style}\n\n#### TRANSCRIPT\n${text}`:text;
  const j=await fetchRetry(`${GEM}/models/${encodeURIComponent(model)}:generateContent`,{method:'POST',signal,headers:Gemini.hdr(key),body:JSON.stringify({contents:[{role:'user',parts:[{text:prompt}]}],generationConfig:{responseModalities:['AUDIO'],speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:voice}}}}})});
  const part=(j.candidates?.[0]?.content?.parts||[]).find(x=>x.inlineData&&x.inlineData.data);
  if(!part){const fr=j.candidates?.[0]?.finishReason||j.promptFeedback?.blockReason;throw new Error('音声が返ってきませんでした'+(fr?`（${fr}）`:''))}
  const r=audioBlob(b64u8(part.inlineData.data),part.inlineData.mimeType);
  const u=j.usageMetadata||{};r.inTok=u.promptTokenCount||0;r.outTok=u.candidatesTokenCount||0;
  return r;
}
const ttsAudioCache=new Map();
async function ttsSynth(text,signal){
  const t=ttsCfg(),a=aiCfg(),model=ttsModel();const style=(t.style||'').trim();
  const ck=[model,t.voice,style,text].join('\u0001');
  if(ttsAudioCache.has(ck)){const v=ttsAudioCache.get(ck);ttsAudioCache.delete(ck);ttsAudioCache.set(ck,v);return Object.assign({},v,{hit:true})}
  let res;
  if(newTtsApi(model)){
    try{res=await ttsInteractions(a.key,model,t.voice,style,text,signal)}
    catch(e){if(e.name==='AbortError'||!(e.status===404||e.status===400))throw e;console.warn('interactions',e);res=await ttsGenerate(a.key,model,t.voice,style,text,signal)}
  }else res=await ttsGenerate(a.key,model,t.voice,style,text,signal);
  const[pi,po]=ttsPrice(model);
  const outTok=res.outTok||Math.round(res.sec*25),inTok=res.inTok||Math.round(text.length*(/[　-鿿]/.test(text)?1:0.3)+style.length/3);
  const v={url:URL.createObjectURL(res.blob),cost:(inTok*pi+outTok*po)/1e6*USDJPY};
  ttsAudioCache.set(ck,v);
  while(ttsAudioCache.size>60){const[k0,o]=ttsAudioCache.entries().next().value;ttsAudioCache.delete(k0);URL.revokeObjectURL(o.url)}
  return v;
}

/* ---- player ---- */
const TTS={audio:new Audio(),items:[],idx:0,gen:0,ctrl:null,state:'idle',label:'',src:null,posKey:null,spent:0,sel:''};
TTS.audio.preservesPitch=true;
const posKeyOf=c=>c?c.key+'|'+JSON.stringify(c.reader.getPos()):'';
function ttsSelection(){
  let s='';try{s=String(window.getSelection()||'')}catch(e){}
  const r=App.cur&&App.cur.reader;
  if(!s.trim()&&r&&r.doc){try{s=String(r.doc.getSelection()||'')}catch(e){}}
  return s.trim();
}
async function ttsPageText(c,signal,onStep){
  const r=c.reader;
  if(r.kind==='reflow'){const ctx=await r.pageContext();return{label:ctx.label||'このページ',text:ctx.text}}
  const g=r.spreads[r.si];const out=[];
  for(const p of g){
    let t=r.src.pageText?await r.src.pageText(p).catch(()=>''):'';
    if(t.replace(/\s/g,'').length<15){onStep&&onStep(`p.${p+1} の文字を読み取っています…`);t=await ttsOcr(c,p,signal)}
    if(t)out.push(t);
  }
  return{label:g.length>1?`p.${g[0]+1}-${g[g.length-1]+1}`:`p.${g[0]+1}`,text:out.join('\n')};
}
const monthKey=()=>{const d=new Date();return`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`};
function ttsMonth(){const t=ttsCfg();if(!t.spend||t.spend.m!==monthKey())t.spend={m:monthKey(),yen:0};return t.spend}
function ttsAddSpend(y){TTS.spent+=y;const sp=ttsMonth();sp.yen=Math.round((sp.yen+y)*100)/100;Store.saveSoon()}
const yenTxt=v=>v<1?'1円未満':'約'+Math.round(v)+'円';
function ttsStatus(msg,cls){const el=$('#ttsMsg');if(!el)return;el.textContent=msg;el.className=cls||'';const sp=$('#ttsCost');if(sp){const mo=ttsMonth().yen;sp.textContent=TTS.spent||mo?`起動後 ${yenTxt(TTS.spent)}・今月 ${yenTxt(mo)}`:''}}
function ttsButtons(){
  const pb=$('#ttsPlay');if(!pb)return;
  pb.innerHTML=TTS.state==='playing'||TTS.state==='loading'?TTS_IC.pause:TTS_IC.play;
  pb.title=TTS.state==='playing'?'一時停止':TTS.state==='paused'?'再開':'読み上げる（選択した文字があればそこだけ）';
  $('#b-tts')&&$('#b-tts').classList.toggle('on',!$('#ttsBar').hidden);
}
function ttsStop(keepBar){
  TTS.gen++;if(TTS.ctrl)TTS.ctrl.abort();TTS.ctrl=null;
  TTS.audio.pause();TTS.audio.removeAttribute('src');TTS.items=[];TTS.state='idle';
  if(!keepBar){$('#ttsBar').hidden=true}
  ttsStatus('');ttsButtons();
}
function ttsReady(){
  if(!isNative){toast('読み上げはWindowsアプリ版で使えます',3000);return false}
  if(!aiCfg().key){ACTIONS.aiSettings();return false}
  return true;
}
async function ttsSpeak(text,label,src){
  if(!ttsReady())return;
  ttsStop(true);$('#ttsBar').hidden=false;
  const chunks=ttsChunks(text);
  if(!chunks.length){ttsStatus('読み上げる文字がありません','warn');ttsButtons();return}
  const gen=TTS.gen;TTS.ctrl=new AbortController();
  TTS.items=chunks.map(t=>({text:t,p:null}));TTS.idx=0;TTS.label=label;TTS.src=src||'text';
  ttsPlayIdx(0,gen);
}
window.ttsSpeak=ttsSpeak;
const ttsGet=(i,gen)=>{const it=TTS.items[i];if(!it)return null;if(!it.p){it.p=ttsSynth(it.text,TTS.ctrl.signal).then(v=>{if(!v.hit)ttsAddSpend(v.cost);return v});it.p.catch(()=>{})}return it.p};
async function ttsPlayIdx(i,gen){
  if(gen!==TTS.gen)return;
  TTS.idx=i;TTS.state='loading';ttsButtons();
  const n=TTS.items.length;const tag=n>1?` ${i+1}/${n}`:'';
  ttsStatus(`${TTS.label}${tag}：音声を作っています…`);
  let v;
  try{v=await ttsGet(i,gen)}catch(e){if(gen!==TTS.gen||e.name==='AbortError')return;TTS.state='idle';ttsButtons();ttsStatus('読み上げできませんでした: '+(e.message||e)+hintFor(e).replace(/\n+/g,' '),'warn');return}
  if(gen!==TTS.gen)return;
  ttsGet(i+1,gen);
  const au=TTS.audio;au.src=v.url;au.playbackRate=ttsCfg().rate;
  try{await au.play()}catch(e){console.warn("play",e.name,e.message);if(gen!==TTS.gen)return;TTS.state='paused';ttsButtons();ttsStatus(`${TTS.label}${tag}：▶ を押すと再生します`);return}
  if(gen!==TTS.gen){au.pause();return}
  TTS.state='playing';ttsButtons();ttsStatus(`${TTS.label}${tag} を読み上げ中`);
}
TTS.audio.addEventListener('ended',()=>{
  if(TTS.state!=='playing')return;const gen=TTS.gen;
  if(TTS.idx+1<TTS.items.length){ttsPlayIdx(TTS.idx+1,gen);return}
  ttsFinished(gen);
});
async function ttsFinished(gen){
  TTS.state='idle';ttsButtons();
  if(TTS.src==='page'&&ttsCfg().cont&&App.cur){
    const c=App.cur;
    if(posKeyOf(c)===TTS.posKey){
      const before=posKeyOf(c);
      try{const p=c.reader.next();if(p&&p.then)await p}catch(e){}
      await new Promise(r=>setTimeout(r,120));
      if(gen!==TTS.gen)return;
      if(posKeyOf(App.cur)===before){ttsStatus('最後まで読みました');return}
    }
    ttsReadPage();return;
  }
  ttsStatus(`${TTS.label}：読み終わりました（⟲ でもう一度・無料）`);
}
async function ttsReadPage(){
  const c=App.cur;if(!c||!ttsReady())return;
  ttsStop(true);$('#ttsBar').hidden=false;
  const gen=TTS.gen;TTS.ctrl=new AbortController();TTS.state='loading';ttsButtons();
  ttsStatus('ページの文字を取り出しています…');
  let pt;
  try{pt=await ttsPageText(c,TTS.ctrl.signal,m=>gen===TTS.gen&&ttsStatus(m))}
  catch(e){if(gen!==TTS.gen||e.name==='AbortError')return;TTS.state='idle';ttsButtons();ttsStatus('文字を取り出せませんでした: '+(e.message||e),'warn');return}
  if(gen!==TTS.gen)return;
  const chunks=ttsChunks(pt.text);
  if(!chunks.length){
    TTS.state='idle';ttsButtons();
    if(ttsCfg().cont){TTS.posKey=posKeyOf(c);TTS.src='page';ttsStatus(`${pt.label}：文字がないので次へ`);TTS.label=pt.label;return ttsFinished(gen)}
    ttsStatus(`${pt.label}：読み上げる文字がありません`,'warn');return;
  }
  TTS.items=chunks.map(t=>({text:t,p:null}));TTS.idx=0;TTS.label=pt.label;TTS.src='page';TTS.posKey=posKeyOf(c);
  ttsPlayIdx(0,gen);
}
function ttsStart(){
  const s=TTS.sel||ttsSelection();TTS.sel='';
  if(s){ttsSpeak(s,'選択した文字','sel');return}
  ttsReadPage();
}
function ttsToggle(){
  if(TTS.state==='playing'){TTS.audio.pause();TTS.state='paused';ttsButtons();ttsStatus(`${TTS.label}：一時停止中`);return}
  if(TTS.state==='paused'&&TTS.audio.src){TTS.audio.play().then(()=>{TTS.state='playing';ttsButtons();ttsStatus(`${TTS.label}${TTS.items.length>1?` ${TTS.idx+1}/${TTS.items.length}`:''} を読み上げ中`)}).catch(()=>{});return}
  if(TTS.state==='loading'){ttsStop(true);ttsStatus('止めました');return}
  ttsStart();
}
function ttsReplay(){
  if(!TTS.items.length){ttsStart();return}
  const items=TTS.items.map(x=>({text:x.text,p:null}));const label=TTS.label,src=TTS.src,pk=TTS.posKey;
  ttsStop(true);TTS.ctrl=new AbortController();TTS.items=items;TTS.label=label;TTS.src=src;TTS.posKey=pk;
  ttsPlayIdx(0,TTS.gen);
}
ACTIONS.tts=()=>{
  if(!$('#ttsBar').hidden&&TTS.state!=='idle'){ttsStop();return}
  if(!$('#ttsBar').hidden&&TTS.state==='idle'&&!TTS.sel&&!ttsSelection()){ttsStop();return}
  ttsStart();
};


/* draggable floating bars (position kept per bar, relative to the reading area) */
function makeFloatDraggable(el,key){
  const reader=$('#reader');
  const place=(x,y)=>Object.assign(el.style,{left:x+'px',top:y+'px',bottom:'auto',right:'auto',transform:'none'});
  const apply=()=>{
    const p=(Store.data.prefs.floatPos||{})[key];if(!p||el.hidden)return;
    const rr=reader.getBoundingClientRect();
    place(clamp(p.x*rr.width,0,Math.max(0,rr.width-el.offsetWidth)),clamp(p.y*rr.height,0,Math.max(0,rr.height-el.offsetHeight)));
  };
  el.addEventListener('pointerdown',e=>{
    if(e.button!==0||e.target.closest('button,select,input,label,textarea,a'))return;
    e.preventDefault();
    const rr=reader.getBoundingClientRect(),er=el.getBoundingClientRect();const dx=e.clientX-er.left,dy=e.clientY-er.top;
    el.setPointerCapture(e.pointerId);el.classList.add('dragging');
    const mv=ev=>place(clamp(ev.clientX-rr.left-dx,0,Math.max(0,rr.width-er.width)),clamp(ev.clientY-rr.top-dy,0,Math.max(0,rr.height-er.height)));
    const up=()=>{
      el.removeEventListener('pointermove',mv);el.removeEventListener('pointerup',up);el.removeEventListener('pointercancel',up);el.classList.remove('dragging');
      const P=Store.data.prefs;P.floatPos=Object.assign({},P.floatPos||{},{[key]:{x:(parseFloat(el.style.left)||0)/rr.width,y:(parseFloat(el.style.top)||0)/rr.height}});Store.saveSoon();
    };
    el.addEventListener('pointermove',mv);el.addEventListener('pointerup',up);el.addEventListener('pointercancel',up);
  });
  el.addEventListener('dblclick',e=>{
    if(e.target.closest('button,select,input,label,textarea'))return;
    const P=Store.data.prefs;if(P.floatPos){const o=Object.assign({},P.floatPos);delete o[key];P.floatPos=o;Store.saveSoon()}
    Object.assign(el.style,{left:'',top:'',bottom:'',right:'',transform:''});
  });
  new ResizeObserver(()=>requestAnimationFrame(apply)).observe(reader);
  new MutationObserver(()=>requestAnimationFrame(apply)).observe(el,{attributes:true,attributeFilter:['hidden']});
  el.title=el.title||'ドラッグで移動（ダブルクリックで元の位置）';
  return apply;
}

/* ---- UI ---- */
const TTS_IC={
  spk:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>',
  play:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5v14l12-7z"/></svg>',
  pause:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
  stop:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h12v12H6z"/></svg>',
  again:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5"/><path d="M4 3.5v5h5"/></svg>',
};
{
  document.head.append(h('style',{},`
#ttsBar{position:absolute;left:50%;bottom:14px;transform:translateX(-50%);z-index:8;background:rgba(24,24,28,.96);border:1px solid var(--line);border-radius:12px;box-shadow:0 6px 24px #0008;padding:7px 9px;display:flex;flex-direction:column;gap:6px;width:min(620px,calc(100% - 24px));font-size:12px}
#ttsBar .r1,#ttsBar .r2{display:flex;align-items:center;gap:5px;min-width:0}
#ttsBar .r2{flex-wrap:wrap}
#ttsBar button{padding:3px 7px;font-size:12px;border-color:var(--line)}
#ttsBar .ic{width:30px;height:28px;padding:0;display:inline-flex;align-items:center;justify-content:center}
#ttsBar .ic svg{width:15px;height:15px}
#ttsPlay{background:var(--accent);color:#1a1510;border-color:var(--accent)!important}
#ttsMsg{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#d6d2c9}
#ttsMsg.warn{color:#f0a49a;white-space:normal}
#ttsCost{color:var(--muted);flex:none}
#ttsBar select{width:auto;flex:none;padding:3px 5px;font-size:12px;max-width:210px}
#ttsBar input[type=text]{flex:1;min-width:120px;padding:3px 7px;font-size:12px}
#ttsBar label{display:flex;align-items:center;gap:4px;color:var(--muted);white-space:nowrap}
body.immersive #ttsBar{opacity:.35}body.immersive #ttsBar:hover{opacity:1}
.floatbar{cursor:move;user-select:none}.floatbar button,.floatbar select,.floatbar input,.floatbar label{cursor:auto}.floatbar input[type=text]{cursor:text}.floatbar.dragging{opacity:.85;box-shadow:0 10px 32px #000a}
.floatbar .grip{flex:none;width:10px;height:22px;opacity:.45;background:radial-gradient(circle,#aaa 1.2px,transparent 1.4px) 0 0/5px 5px}
`));
  const t=ttsCfg();
  const mSel=h('select',{class:'sel',id:'ttsModel',title:'読み上げに使うモデル'});
  const fillModels=()=>{mSel.replaceChildren(...ttsModels().map(m=>h('option',{value:m},m.replace(/^gemini-/,''))));mSel.value=ttsModel()};
  fillModels();
  mSel.addEventListener('change',()=>{ttsCfg().model=mSel.value;Store.saveSoon()});
  const vSel=h('select',{class:'sel',id:'ttsVoice',title:'声'},TTS_VOICES.map(([n,g,d])=>h('option',{value:n},`${n}（${g}・${d}）`)));vSel.value=t.voice;
  vSel.addEventListener('change',()=>{ttsCfg().voice=vSel.value;Store.saveSoon()});
  const rSel=h('select',{class:'sel',id:'ttsRate',title:'再生の速さ（料金は変わりません）'},TTS_RATES.map(x=>h('option',{value:x},`×${x}`)));rSel.value=String(t.rate);
  rSel.addEventListener('change',()=>{ttsCfg().rate=+rSel.value;TTS.audio.playbackRate=+rSel.value;Store.saveSoon()});
  const style=h('input',{type:'text',id:'ttsStyle',placeholder:'読み方の指示（例：ゆっくり、はっきり／イギリス英語の発音で）',title:'Geminiに伝える読み方の指示。空欄なら普通に読みます'});style.value=t.style||'';
  style.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Enter')style.blur()});
  style.addEventListener('change',()=>{ttsCfg().style=style.value.trim();Store.saveSoon()});
  const cont=h('input',{type:'checkbox',id:'ttsCont'});cont.checked=!!t.cont;
  cont.addEventListener('change',()=>{ttsCfg().cont=cont.checked;Store.saveSoon()});
  const bar=h('div',{id:'ttsBar',class:'floatbar',hidden:true,title:'ドラッグで移動（ダブルクリックで元の位置）'},
    h('div',{class:'r1'},h('span',{class:'grip'}),
      h('button',{class:'ic',id:'ttsPlay',onclick:ttsToggle,html:TTS_IC.play}),
      h('button',{class:'ic',title:'最初からもう一度（作った音声を使うので無料）',onclick:ttsReplay,html:TTS_IC.again}),
      h('button',{class:'ic',title:'止める',onclick:()=>{ttsStop(true);ttsStatus('止めました')},html:TTS_IC.stop}),
      h('span',{id:'ttsMsg'}),h('span',{id:'ttsCost',title:'読み上げ料金の目安。起動後＝アプリを起動してから（閉じると0）、今月＝毎月1日に0に戻ります。⟲（もう一度）は無料。画像ページの文字読み取り代は含みません。正確な請求額は Google AI Studio で確認できます'}),
      h('button',{title:'閉じる',onclick:()=>ttsStop()},'✕')),
    h('div',{class:'r2'},mSel,vSel,rSel,h('label',{title:'ページを読み終えたら次のページへ進んで読み続けます'},cont,'続けて読む')),
    h('div',{class:'r2'},style));
  bar.addEventListener('keydown',e=>{if(e.target.tagName==='SELECT')e.stopPropagation()});
  $('#reader').append(bar);makeFloatDraggable(bar,'tts');
  const btn=h('button',{'data-act':'tts',id:'b-tts',title:'読み上げ（R）：選んだ文字、なければ表示中のページをGeminiの声で読みます',html:TTS_IC.spk});
  btn.addEventListener('pointerdown',()=>{TTS.sel=ttsSelection()});
  ($('#b-pn')||$('#b-bm')).before(btn);
  window.ttsFillModels=fillModels;

  {const kf=e=>{
    if(e.key!=='r'&&e.key!=='R')return;
    if(document.body.dataset.view!=='reader'||!$('#modal').hidden||e.ctrlKey||e.metaKey||e.altKey||e.isComposing)return;
    const tg=e.target;if(tg&&((tg.tagName==='INPUT'&&tg.type!=='range')||tg.tagName==='TEXTAREA'||tg.tagName==='SELECT'))return;
    e.preventDefault();TTS.sel=ttsSelection();ACTIONS.tts();
  };document.addEventListener('keydown',kf);extraKeys.push(kf)}
  KEYS.push(['R','読み上げ（選んだ文字、なければ表示中のページ）・止める']);

  // stop when the book goes away or another tab comes forward
  const origClose=closeReader;closeReader=function(tb){if(!tb||tb===App.cur)ttsStop();origClose(tb)};
  const origAct=window.onTabActivated;window.onTabActivated=function(){if(TTS.state!=='idle'||!$('#ttsBar').hidden)ttsStop();origAct&&origAct.apply(this,arguments)};
  if(typeof showView==='function'){const sv=showView;showView=function(v){if(v!=='reader'&&TTS.state!=='idle')ttsStop();return sv.apply(this,arguments)}}
}
