'use strict';
/* AI chat (Google Gemini) */

const GEM='https://generativelanguage.googleapis.com/v1beta';
const GEM_DEFAULT_MODELS=['gemini-3.5-flash-lite','gemini-3.1-flash-lite','gemini-3.5-flash','gemini-3.6-flash','gemini-3.8-flash','gemini-3.1-pro-preview'];
const KEY_URL='https://aistudio.google.com/apikey';
function aiCfg(){
  const P=Store.data.prefs;
  if(!P.ai)P.ai={};
  const a=P.ai;
  if(a.providers&&a.providers.gemini&&!a.key){a.key=a.providers.gemini.key||'';a.models=a.providers.gemini.models||[];a.extra=a.providers.gemini.extra||''}
  if(a.active&&!a.model&&a.active.startsWith('gemini|'))a.model=a.active.slice(7);
  delete a.providers;delete a.active;
  if(a.cache==null)a.cache=true;
  if(!a.ttl)a.ttl=60;
  return a;
}
function aiModels(){const a=aiCfg();const extra=(a.extra||'').split(/[\s,]+/).filter(x=>x&&!/tts/i.test(x));return[...new Set([...extra,...(a.models&&a.models.length?a.models:GEM_DEFAULT_MODELS)])]}
function aiModel(){const a=aiCfg();const ms=aiModels();return a.model&&ms.includes(a.model)?a.model:ms[0]}
function fillModelSelect(){
  const sel=$('#aiModel');const a=aiCfg();sel.replaceChildren();
  if(!a.key){sel.append(h('option',{value:''},'未接続 — ⚙ でGeminiを設定'));return}
  for(const m of aiModels())sel.append(h('option',{value:m},m));
  sel.value=aiModel();
}
$('#aiModel').addEventListener('change',()=>{
  aiCfg().model=$('#aiModel').value;Store.saveSoon();
  const b=bookAi();
  if(b&&b.rangeCache&&b.rangeCache.model!==aiModel()){const old=b.rangeCache;b.rangeCache=null;Gemini.deleteCache(aiCfg().key,old.name).catch(()=>{})}
  if(b&&b.cache&&b.cache.model!==aiModel()){const old=b.cache;b.cache=null;Store.saveSoon();Gemini.deleteCache(aiCfg().key,old.name).then(()=>toast('モデルを変えたので、前のモデル用に保存した本文を削除しました',3500)).catch(()=>{})}
  updatePreview();
});
// storage price for cached tokens (USD per 1M tokens per hour)
const storageRate=m=>/pro/.test(m)?4.5:1.0;
const USDJPY=150;

async function jsonOrThrow(r){
  let j=null;try{j=await r.json()}catch(e){}
  if(!r.ok){const m=j&&(j.error?.message||j.message);const e=new Error(`${r.status} ${m||r.statusText||'エラー'}`);e.status=r.status;throw e}
  return j||{};
}
async function* sse(resp){
  const rd=resp.body.getReader(),dec=new TextDecoder();let buf='';
  const take=function*(final){
    let m;
    while((m=/\r?\n\r?\n/.exec(buf))){const chunk=buf.slice(0,m.index);buf=buf.slice(m.index+m[0].length);const d=chunk.split(/\r?\n/).filter(l=>l.startsWith('data:')).map(l=>l.slice(5).replace(/^ /,'')).join('\n');if(d)yield d}
    if(final&&buf.trim()){const d=buf.split(/\r?\n/).filter(l=>l.startsWith('data:')).map(l=>l.slice(5).replace(/^ /,'')).join('\n');buf='';if(d)yield d}
  };
  for(;;){const{value,done}=await rd.read();if(done)break;buf+=dec.decode(value,{stream:true});yield*take(false)}
  yield*take(true);
}
const gemParts=parts=>parts.map(p=>p.type==='image'?{inlineData:{mimeType:p.mime,data:p.data}}:p.type==='file'?{fileData:{mimeType:p.mime,fileUri:p.uri}}:{text:p.text});
const Gemini={
  hdr(key){return{'content-type':'application/json','x-goog-api-key':key}},
  async list(key){
    const r=await fetch(`${GEM}/models?pageSize=1000`,{headers:{'x-goog-api-key':key}});const j=await jsonOrThrow(r);
    return(j.models||[]).filter(m=>(m.supportedGenerationMethods||[]).includes('generateContent')).map(m=>m.name.replace(/^models\//,''))
      .filter(n=>/^gemini/.test(n)&&!/(embedding|tts|image|live|transcribe|robotics|computer-use|native-audio|translate)/i.test(n)).sort().reverse();
  },
  async *stream(key,model,body,signal){
    const r=await fetch(`${GEM}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,{method:'POST',signal,headers:this.hdr(key),body:JSON.stringify(Object.assign({generationConfig:{maxOutputTokens:8192}},body))});
    if(!r.ok)await jsonOrThrow(r);
    for await(const d of sse(r)){
      let j;try{j=JSON.parse(d)}catch(e){continue}
      if(j.error)throw new Error(j.error.message);
      const t=(j.candidates?.[0]?.content?.parts||[]).filter(p=>!p.thought).map(p=>p.text||'').join('');
      if(t)yield{text:t};
      if(j.usageMetadata)yield{usage:{in:j.usageMetadata.promptTokenCount,out:j.usageMetadata.candidatesTokenCount,cached:j.usageMetadata.cachedContentTokenCount}};
      const fr=j.candidates?.[0]?.finishReason;if(fr&&!['STOP','MAX_TOKENS'].includes(fr))yield{text:`\n\n（応答が途中で止まりました: ${fr}）`};
    }
  },
  async createCache(key,model,system,parts,ttlMin,label,info){
    const r=await fetch(`${GEM}/cachedContents`,{method:'POST',headers:this.hdr(key),body:JSON.stringify({model:`models/${model}`,displayName:('BookView '+label).slice(0,120),systemInstruction:{parts:[{text:system}]},contents:[{role:'user',parts:gemParts(parts)}],ttl:`${ttlMin*60}s`})});
    const j=await jsonOrThrow(r);
    return Object.assign({name:j.name,model,expire:Date.parse(j.expireTime)||Date.now()+ttlMin*60000,tokens:j.usageMetadata?.totalTokenCount||null},info);
  },
  async deleteFile(key,name){try{await fetch(`${GEM}/${name}`,{method:'DELETE',headers:{'x-goog-api-key':key}})}catch(e){}},
  async extendCache(key,name,ttlMin){
    const r=await fetch(`${GEM}/${name}?updateMask=ttl`,{method:'PATCH',headers:this.hdr(key),body:JSON.stringify({ttl:`${ttlMin*60}s`})});
    const j=await jsonOrThrow(r);return Date.parse(j.expireTime)||Date.now()+ttlMin*60000;
  },
  async deleteCache(key,name){const r=await fetch(`${GEM}/${name}`,{method:'DELETE',headers:{'x-goog-api-key':key}});if(!r.ok&&r.status!==404)await jsonOrThrow(r)},
};

/* ---- page / book content ---- */
function stampLabel(ctx,w,label){
  if(!label)return;const fs=Math.max(14,Math.round(w/28));ctx.font=`700 ${fs}px sans-serif`;const tw=ctx.measureText(label).width;
  ctx.fillStyle='rgba(200,30,30,.88)';ctx.fillRect(0,0,tw+fs,fs*1.6);ctx.fillStyle='#fff';ctx.textBaseline='middle';ctx.fillText(label,fs/2,fs*0.82);
}
function canvasB64(c,max=1600,label){
  const w=c.naturalWidth||c.width,hh=c.naturalHeight||c.height;const s=Math.min(1,max/Math.max(w,hh));
  const o=document.createElement('canvas');o.width=Math.round(w*s);o.height=Math.round(hh*s);
  const ctx=o.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,o.width,o.height);ctx.drawImage(c,0,0,o.width,o.height);stampLabel(ctx,o.width,label);
  return o.toDataURL('image/jpeg',0.85).split(',')[1];
}
ImageSource.prototype.pageImage=async function(i,max=1600,label){
  const blob=await this.e[i].getBlob();let src,close=()=>{};
  try{src=await createImageBitmap(blob);close=()=>src.close()}catch(e){const u=URL.createObjectURL(blob);src=new Image();src.src=u;await src.decode();close=()=>URL.revokeObjectURL(u)}
  const d=canvasB64(src,max,label);close();return d;
};
PdfSource.prototype.pageImage=async function(i,max=1600,label){
  const pg=await this.page(i);const v=pg.getViewport({scale:1});const vp=pg.getViewport({scale:max/Math.max(v.width,v.height)});
  const c=document.createElement('canvas');c.width=Math.floor(vp.width);c.height=Math.floor(vp.height);
  const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);await pg.render({canvasContext:ctx,viewport:vp}).promise;stampLabel(ctx,c.width,label);
  return c.toDataURL('image/jpeg',0.85).split(',')[1];
};
PdfSource.prototype.pageText=async function(i){
  const pg=await this.page(i);const tc=await pg.getTextContent();
  return tc.items.map(it=>(it.str||'')+(it.hasEOL?'\n':'')).join('').replace(/[ \t]+\n/g,'\n').trim();
};
PageReader.prototype.pageContext=async function(){
  const g=this.spreads[this.si];const images=[];const texts=[];
  for(const p of g){
    images.push({type:'text',text:`[p.${p+1}]`},{type:'image',mime:'image/jpeg',data:await this.src.pageImage(p,1600,`p.${p+1}`)});
    if(this.src.pageText){const t=await this.src.pageText(p).catch(()=>'');if(t)texts.push(`[p.${p+1}]\n${t}`)}
  }
  return{label:g.length>1?`p.${g[0]+1}-${g[1]+1}`:`p.${g[0]+1}`,text:texts.join('\n\n'),images};
};
PageReader.prototype.bookText=async function(onProg){
  if(!this.src.pageText)return null;
  if(this._bookText!==undefined)return this._bookText;
  const out=[];
  for(let i=0;i<this.n;i++){out.push(`[p.${i+1}]\n`+(await this.src.pageText(i).catch(()=>'')));if(i%10===0)onProg&&onProg(i/this.n)}
  const t=out.join('\n\n');
  return this._bookText=t.replace(/\[p\.\d+\]/g,'').replace(/\s/g,'').length<50?null:t;
};
function domText(root){
  const out=[];const BLOCK=/^(p|div|h[1-6]|li|blockquote|tr|section|article|br|hr|dt|dd|figcaption|pre)$/i;
  const walk=n=>{
    if(n.nodeType===3){out.push(n.data);return}
    if(n.nodeType!==1)return;
    const ln=n.localName;if(ln==='rt'||ln==='rp'||ln==='script'||ln==='style')return;
    for(const c of n.childNodes)walk(c);
    if(BLOCK.test(ln))out.push('\n');
  };
  walk(root);
  return out.join('').replace(/[ \t　]*\n[ \t]*/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
}
ReflowReader.prototype.pageContext=async function(){
  const d=this.doc;if(!d)return{label:'',text:'',images:[]};
  const W=this.m.W,H=this.m.H,out=[];let last=null;
  const w=d.createTreeWalker(d.body,NodeFilter.SHOW_TEXT),r=d.createRange();
  while(w.nextNode()){
    const n=w.currentNode;if(!n.data.trim()||n.parentElement.closest('rt,rp'))continue;
    r.selectNodeContents(n);let vis=false;
    for(const rc of r.getClientRects())if(rc.right>0&&rc.left<W&&rc.bottom>0&&rc.top<H){vis=true;break}
    if(!vis)continue;
    const blk=n.parentElement.closest('p,div,h1,h2,h3,h4,h5,h6,li,blockquote,td')||n.parentElement;
    if(last&&blk!==last)out.push('\n');out.push(n.data);last=blk;
  }
  const images=[];
  for(const img of d.images){const rc=img.getBoundingClientRect();if(rc.right>0&&rc.left<W&&rc.bottom>0&&rc.top<H&&img.naturalWidth>120&&images.length<2){try{images.push({type:'image',mime:'image/jpeg',data:canvasB64(img)})}catch(e){}}}
  const lab=this.chapterLabel();
  return{label:`${lab?lab+' ':''}${Math.round(this.progress()*100)}%`,text:out.join('').replace(/\n{3,}/g,'\n\n').trim(),images};
};
ReflowReader.prototype.bookText=async function(onProg){
  if(this._bookText!==undefined)return this._bookText;
  const out=[];
  for(let i=0;i<this.chap.length;i++){
    try{const d=parseDoc(await this.ep.text(this.chap[i].path));const b=d.body||d.getElementsByTagName('body')[0];if(b){const t=domText(b);if(t)out.push(t)}}catch(e){}
    onProg&&onProg(i/this.chap.length);
  }
  return this._bookText=out.join('\n\n────\n\n')||null;
};
PageReader.prototype.hasText=function(){return!!this.src.pageText};
ReflowReader.prototype.hasText=function(){return true};

/* ---- whole-book payload: text for EPUB/text books, the PDF itself or a PDF built from page images otherwise ---- */
const MAX_UPLOAD=50*1024*1024,MAX_PAGES=1000;
let pdfLibP=null;
function loadPdfLib(){return pdfLibP||(pdfLibP=new Promise((res,rej)=>{const sc=document.createElement('script');sc.src='lib/pdf-lib.min.js';sc.onload=()=>res(window.PDFLib);sc.onerror=()=>{pdfLibP=null;rej(new Error('PDF作成ライブラリを読み込めませんでした'))};document.head.append(sc)}))}
function bookMode(r){return r.kind==='reflow'?'text':r.src instanceof PdfSource?'pdf':'images'}
async function imagesToPdf(src,n,onProg){
  const{PDFDocument}=await loadPdfLib();
  for(const[maxPx,q]of[[1400,0.75],[1100,0.62],[850,0.5]]){
    const doc=await PDFDocument.create();let total=0,over=false;
    for(let i=0;i<n;i++){
      const blob=await src.e[i].getBlob();
      let bmp;try{bmp=await createImageBitmap(blob)}catch(e){continue}
      const sc=Math.min(1,maxPx/Math.max(bmp.width,bmp.height));const cv=document.createElement('canvas');cv.width=Math.round(bmp.width*sc);cv.height=Math.round(bmp.height*sc);
      const ctx=cv.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,cv.width,cv.height);ctx.drawImage(bmp,0,0,cv.width,cv.height);bmp.close();
      const jb=await new Promise(r=>cv.toBlob(r,'image/jpeg',q));const ab=await jb.arrayBuffer();
      total+=ab.byteLength;if(total>MAX_UPLOAD*0.96){over=true;break}
      const img=await doc.embedJpg(ab);const pg=doc.addPage([cv.width,cv.height]);pg.drawImage(img,{x:0,y:0,width:cv.width,height:cv.height});
      if(i%5===0)onProg&&onProg(i/n,maxPx);
    }
    if(!over)return await doc.save();
  }
  throw new Error('画像が多すぎて50MBに収まりませんでした。「このページ」を使ってください。');
}
async function uploadGemini(key,{path,bytes,name}){
  const headers={'x-key':key,'x-mime':'application/pdf','x-name':encodeURIComponent(name)};
  if(path)headers['x-path']=encodeURIComponent(path);
  return invoke('gemini_upload',path?new Uint8Array([0]):bytes,{headers});
}
// returns uploaded file parts for a page-based book (reused for 47 hours, also across models)
async function bookFiles(c,onProg){
  const ba=c.meta.ai||(c.meta.ai={});const r=c.reader,key=aiCfg().key;
  if(ba.files&&ba.files.exp>Date.now()+10*60000)return ba.files;
  if(r.n>MAX_PAGES)throw new Error(`この本は${r.n}ページあり、Geminiが一度に読める${MAX_PAGES}ページを超えています。「このページ」を使ってください。`);
  let file;
  if(bookMode(r)==='pdf'){
    let size=null;
    if(c.meta.path){try{size=(await invoke('stat_path',{path:c.meta.path})).size}catch(e){}}
    if(size!=null&&size>MAX_UPLOAD)throw new Error(`このPDFは約${Math.round(size/1048576)}MBあり、Geminiに送れる50MBを超えています。「このページ」を使ってください。`);
    onProg&&onProg('PDFをGoogleに送っています…');
    if(c.meta.path&&size!=null)file=await uploadGemini(key,{path:c.meta.path,name:c.name});
    else{const data=await r.src.pdf.getData();if(data.byteLength>MAX_UPLOAD)throw new Error('このPDFは50MBを超えているため送れません。「このページ」を使ってください。');file=await uploadGemini(key,{bytes:data,name:c.name})}
  }else{
    const pdf=await imagesToPdf(r.src,r.n,(f)=>onProg&&onProg(`ページ画像をまとめています… ${Math.round(f*100)}%`));
    onProg&&onProg(`ページ画像（約${Math.round(pdf.byteLength/1048576)}MB）をGoogleに送っています…`);
    file=await uploadGemini(key,{bytes:pdf,name:c.name});
  }
  if(ba.files)for(const f of ba.files.parts)Gemini.deleteFile(key,f.name);
  ba.files={parts:[{uri:file.uri,mime:file.mimeType||'application/pdf',name:file.name}],pages:r.n,exp:Date.now()+47*3600000};
  Store.save();
  return ba.files;
}
const tokRange=n=>[n*258,n*560];

/* ---- page / chapter range ---- */
const RANGE_MAX=60;
function chapterList(r){
  return r.chap.map((ch,i)=>{const t=r.flat.find(x=>x.ci===i);return t?t.label:`第${i+1}部分`});
}
function getRange(){
  const c=App.cur;if(!c)return null;const r=c.reader;const b=bookAi();
  if(r.kind==='pages'){
    let{from,to}=(b.range&&b.range.unit==='p')?b.range:{from:r.getPos()+1,to:Math.min(r.n,r.getPos()+6)};
    from=clamp(from|0,1,r.n);to=clamp(to|0,from,r.n);
    return{unit:'p',from,to,count:to-from+1,label:`p.${from}〜${to}`,key:`p:${from}-${to}`,tooMany:to-from+1>RANGE_MAX};
  }
  const names=chapterList(r);
  let{from,to}=(b.range&&b.range.unit==='c')?b.range:{from:r.ci+1,to:r.ci+1};
  from=clamp(from|0,1,names.length);to=clamp(to|0,from,names.length);
  const short=s=>s.length>14?s.slice(0,14)+'…':s;
  return{unit:'c',from,to,count:to-from+1,label:from===to?`「${short(names[from-1])}」`:`「${short(names[from-1])}」〜「${short(names[to-1])}」`,key:`c:${from}-${to}`,tooMany:false};
}
function setRange(from,to,keepUI){const b=bookAi();const r=App.cur.reader;b.range={unit:r.kind==='pages'?'p':'c',from,to};Store.saveSoon();if(keepUI){const bd=$('#aiRange .badge2');const ok=!!validRangeCache(getRange().key);if(bd)bd.hidden=!ok}else renderRangeUI();updatePreview()}
function validRangeCache(rk){const b=bookAi();const c=b&&b.rangeCache;return c&&c.rk===rk&&c.model===aiModel()&&c.expire>Date.now()+60000?c:null}
async function deleteRangeCache(){
  const b=bookAi();if(!b||!b.rangeCache)return;
  try{await Gemini.deleteCache(aiCfg().key,b.rangeCache.name)}catch(e){}
  b.rangeCache=null;Store.saveSoon();renderRangeUI();updatePreview();toast('保存した範囲を削除しました');
}
function renderRangeUI(){
  const box=$('#aiRange');if(!box)return;
  const c=App.cur;
  if(!c||aiScope()!=='range'){box.hidden=true;return}
  box.hidden=false;const r=c.reader;const rg=getRange();
  const cached=validRangeCache(rg.key);
  if(r.kind==='pages'){
    const f=h('input',{type:'number',min:1,max:r.n,value:rg.from,'aria-label':'開始ページ'}),t=h('input',{type:'number',min:1,max:r.n,value:rg.to,'aria-label':'終了ページ'});
    const apply=()=>{let a=+f.value||1,b=+t.value||a;if(b<a)[a,b]=[b,a];setRange(a,b,true)};
    f.addEventListener('change',apply);t.addEventListener('change',apply);
    [f,t].forEach(x=>x.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();apply()}}));
    const here=()=>{const g=r.spreads[r.si];setRange(g[0]+1,g[g.length-1]+1)};
    box.replaceChildren(h('span',{},'範囲 p.'),f,h('span',{},'〜'),t,h('span',{},`／${r.n}`),
      h('button',{onclick:here,title:'表示中のページを範囲にする'},'今のページ'),
      h('button',{onclick:()=>{const g=r.spreads[r.si];setRange(rg.from,Math.max(rg.from,g[g.length-1]+1))},title:'終わりを表示中のページにする'},'ここまで'),
      Object.assign(h('span',{class:'badge2'},'✓ キャッシュ中'),{hidden:!cached}));
  }else{
    const names=chapterList(r);
    const mk=v=>{const s=h('select',{class:'sel'},names.map((n,i)=>h('option',{value:i+1},`${i+1}. ${n.length>16?n.slice(0,16)+'…':n}`)));s.value=String(v);return s};
    const f=mk(rg.from),t=mk(rg.to);
    const apply=()=>{let a=+f.value,b=+t.value;if(b<a)[a,b]=[b,a];setRange(a,b,true)};
    f.addEventListener('change',apply);t.addEventListener('change',apply);
    box.replaceChildren(h('span',{},'範囲'),f,h('span',{},'〜'),t,h('button',{onclick:()=>setRange(r.ci+1,r.ci+1),title:'いま読んでいる章にする'},'今の章'),Object.assign(h('span',{class:'badge2'},'✓ キャッシュ中'),{hidden:!cached}));
  }
}
async function rangeParts(c,rg,onProg){
  const r=c.reader;const parts=[{type:'text',text:`【本『${c.name}』の ${rg.label}】`}];
  if(rg.unit==='p'){
    const max=rg.count>20?1100:1600;
    for(let p=rg.from-1;p<rg.to;p++){
      const txt=r.src.pageText?await r.src.pageText(p).catch(()=>''):'';
      parts.push({type:'text',text:`[p.${p+1}]${txt?'\n'+txt:''}`},{type:'image',mime:'image/jpeg',data:await r.src.pageImage(p,max,`p.${p+1}`)});
      onProg&&onProg((p-rg.from+2)/rg.count);
    }
  }else{
    const names=chapterList(r);
    for(let i=rg.from-1;i<rg.to;i++){
      const d=parseDoc(await r.ep.text(r.chap[i].path));const b=d.body||d.getElementsByTagName('body')[0];
      parts.push({type:'text',text:`[${names[i]}]\n${b?domText(b):''}`});
      onProg&&onProg((i-rg.from+2)/rg.count);
    }
  }
  return parts;
}

/* ---- chat summary ---- */
async function summarizeOld(){
  const a=aiCfg();if(!a.key||Chat.summarizing)return;
  const keep=8;if(Chat.msgs.length-(Chat.sumUpto||0)<=keep*2)return;
  let cut=Chat.msgs.length-keep;while(cut<Chat.msgs.length&&Chat.msgs[cut].role!=='user')cut++;
  if(cut<=(Chat.sumUpto||0))return;
  const key=Chat.key;Chat.summarizing=true;
  try{
    const lines=Chat.msgs.slice(Chat.sumUpto||0,cut).map(m=>(m.role==='user'?'読者: ':'AI: ')+(m.chip?`（${m.chip}）`:'')+(m.text||'').slice(0,4000)).join('\n\n');
    const prompt=`次は電子書籍の読者とAIの会話です。${Chat.summary?'これまでの要約と、その続きの会話です。':''}あとで会話を続けられるように、話題・読者の関心・AIが説明した要点・未解決の質問を、日本語で800字以内に要約してください。\n\n${Chat.summary?'【これまでの要約】\n'+Chat.summary+'\n\n【続きの会話】\n':''}${lines}`;
    const r=await fetch(`${GEM}/models/${encodeURIComponent(aiModel())}:generateContent`,{method:'POST',headers:Gemini.hdr(a.key),body:JSON.stringify({contents:[{role:'user',parts:[{text:prompt}]}],generationConfig:{maxOutputTokens:2048}})});
    const j=await jsonOrThrow(r);
    const t=(j.candidates?.[0]?.content?.parts||[]).filter(p=>!p.thought).map(p=>p.text||'').join('').trim();
    if(t&&Chat.key===key){Chat.summary=t;Chat.sumUpto=cut;saveChat()}
  }catch(e){console.warn('summary',e)}finally{Chat.summarizing=false}
}

/* ---- chat state ---- */
const Chat={key:null,msgs:[],bookSent:false,busy:false,ctrl:null};
function bookAi(){const c=App.cur;if(!c)return null;return c.meta.ai||(c.meta.ai={})}
function userParts(m){return[{type:'text',text:(m.chip?`（このとき添付したもの：${m.chip.replace(/^\S+\s*/,'')}）\n`:'')+m.text}]}
function saveChat(){
  const c=App.cur;if(!c||Chat.key!==c.key)return;const ba=c.meta.ai||(c.meta.ai={});
  let msgs=Chat.msgs.map(m=>({role:m.role,text:m.text||'',chip:m.chip||'',t:m.t||Date.now()}));
  let cut=Math.max(0,msgs.length-80);if(cut%2)cut++;
  ba.chat=msgs.slice(cut);ba.summary=Chat.summary||'';ba.sumUpto=Math.max(0,(Chat.sumUpto||0)-cut);
  if(cut){Chat.msgs=Chat.msgs.slice(cut);Chat.sumUpto=ba.sumUpto}
  Store.saveSoon();
}
function chatReset(clear){
  const c=App.cur;Chat.key=c?c.key:null;Chat.bookSent=false;Chat.rangeSent=null;
  const ba=c&&(c.meta.ai||(c.meta.ai={}));
  if(clear&&ba){ba.chat=[];ba.summary='';ba.sumUpto=0;Store.saveSoon()}
  Chat.msgs=ba&&ba.chat?ba.chat.map(m=>({role:m.role,text:m.text,chip:m.chip,t:m.t,parts:m.role==='user'?userParts(m):[{type:'text',text:m.text}]})):[];
  Chat.summary=ba&&ba.summary||'';Chat.sumUpto=ba&&ba.sumUpto||0;
  renderChatEmpty();
  if(Chat.msgs.length){
    $('#aiLog').replaceChildren(h('div',{class:'aidiv'},`前回までの会話（${Chat.msgs.length}件）`));
    for(const m of Chat.msgs){if(m.role==='user')addMsg('u',m.text,m.chip);else{const el=addMsg('a',md(m.text));if(window.ttsSpeak)el.append(h('div',{class:'meta'},h('button',{title:'この返答を読み上げます',onclick:()=>ttsSpeak(mdPlain(m.text),'AIの返答','text')},'🔊 読み上げ')))}}
  }
  renderRangeUI();updatePreview();updateMemoBtn();
}
function aiScope(){const b=bookAi();const s=(b&&b.scope)||Store.data.prefs.aiScope||'page';return s==='book'?'range':s}
function setScope(s){const b=bookAi();if(b)b.scope=s;Store.data.prefs.aiScope=s;Store.saveSoon();$$('.aiscope [data-scope]').forEach(x=>x.classList.toggle('on',x.dataset.scope===s));renderRangeUI();updatePreview()}
$$('.aiscope [data-scope]').forEach(b=>b.addEventListener('click',()=>setScope(b.dataset.scope)));
function validCache(){const b=bookAi();const c=b&&b.cache;return c&&c.model===aiModel()&&c.expire>Date.now()+60000?c:null}
const TONES={
  polite:{name:'丁寧',text:'丁寧語（です・ます）で、落ち着いた口調で話してください。'},
  friendly:{name:'フレンドリー',text:'Geminiアプリで話すときのように、親しみやすく明るい口調で話してください。「〜だね」「〜だよ」のような柔らかい言い方や、ひとことの共感・感想を交えてかまいません。ただし説明は要点をおさえて、長くなりすぎないようにしてください。'},
  casual:{name:'くだけた',text:'友だちと本の話をしているような、くだけた口調（タメ口）で話してください。'},
  custom:{name:'自由入力',text:''},
};
function toneText(){const a=aiCfg();const t=a.tone||'friendly';return t==='custom'?(a.toneCustom||'').trim():TONES[t]?.text||''}
function extraInstr(){
  const out=[];const tt=toneText();if(tt)out.push('話し方：'+tt);
  const memo=App.cur&&App.cur.meta.ai&&App.cur.meta.ai.memo;if(memo&&memo.trim())out.push('この本について読者が書いた覚え書き（いつも考慮してください）：\n'+memo.trim());
  return out.join('\n\n');
}
function systemPrompt(){return `あなたは電子書籍リーダー「BookView」に組み込まれた読書アシスタントです。読者は『${App.cur.name}』を読んでいます。添付されたページや本文をもとに、日本語でわかりやすく正確に答えてください。本文に書かれていないことを答えるときは、推測や一般知識であることを明記してください。ページ番号は、このアプリが付けた番号（[p.12] のように示し、画像の左上にも赤く書き込んであります）だけを使ってください。画像の中に印刷されている本のページ番号は使わないでください。`}
const fmtN=n=>n==null?'-':n>=10000?(n/10000).toFixed(1)+'万':String(n);
const yen=v=>v<1?'1円未満':`約${Math.round(v)}円`;
const yenRange=(a,b)=>b<1?'1円未満':a<1?`1円未満〜約${Math.round(b)}円`:`約${Math.round(a)}〜${Math.round(b)}円`;

function updatePreview(){
  const el=$('#aiPrev');if(!el)return;
  const c=App.cur;
  if(!c||!isNative){el.hidden=true;renderRangeUI();return}
  el.hidden=false;
  const s=aiScope(),r=c.reader,a=aiCfg();
  if(s==='none'){el.replaceChildren(h('span',{},'本の内容は送りません（会話だけ）'));return}
  if(s==='range'){
    const rg=getRange();if(!rg){el.replaceChildren(h('span',{class:'warn'},'範囲を指定してください'));return}
    const rc=validRangeCache(rg.key);
    if(rc){
      const min=Math.max(1,Math.round((rc.expire-Date.now())/60000));
      el.replaceChildren(h('span',{class:'cached'},`✓ ${rg.label} をキャッシュ中`),h('span',{},`（Googleに保存済み・あと${min}分。続けて質問しても範囲は送り直しません）`),h('button',{onclick:deleteRangeCache},'保存を削除'));
      return;
    }
    if(Chat.rangeSent===rg.key){el.replaceChildren(h('span',{},`${rg.label}：この会話で送信済み（キャッシュなし）`));return}
    const est=rg.unit==='p'?`約${(rg.count*1100/10000).toFixed(1)}万トークン`:'';
    el.replaceChildren(h('span',{class:rg.tooMany?'warn':''},rg.tooMany?`${rg.label} は${rg.count}ページあり多すぎます（${RANGE_MAX}ページまで）`:`${rg.label}（${rg.count}${rg.unit==='p'?'ページ':'章'}）を次の質問で送ります${est?'・'+est:''}${a.cache?`。Googleに${a.ttl}分保存します`:''}`));
    return;
  }
  if(s==='page'){
    const lab=r.kind==='pages'?r.posLabel().split(' / ')[0]:'';
    el.replaceChildren(h('span',{},r.kind==='pages'?`送る内容：p.${lab}（ページ画像${r.spreads[r.si].length}枚${r.hasText()?'＋文字':''}）`:'送る内容：いま表示している本文'));
    return;
  }
  const cache=validCache();
  if(cache){
    const min=Math.max(1,Math.round((cache.expire-Date.now())/60000));
    el.replaceChildren(h('span',{},`本全体：Googleに保存済み（${cache.pages?cache.pages+'ページ':'約'+Math.round((cache.chars||0)/1000)+'千字'}・あと${min}分） `),h('button',{onclick:deleteBookCache},'保存を削除'));
    return;
  }
  if(Chat.bookSent&&!a.cache){el.replaceChildren(h('span',{},'本全体：この会話で送信済み（続けて質問すると割引が効きます）'));return}
  if(r.kind==='pages'){
    if(r.n>MAX_PAGES){el.replaceChildren(h('span',{class:'warn'},`${r.n}ページあり、Geminiが一度に読める${MAX_PAGES}ページを超えるため「本全体」は送れません`));return}
    const[t1,t2]=tokRange(r.n);const m=aiModel();
    const st=a.cache?`、Googleに${a.ttl}分保存（保存料 1時間あたり${yenRange(t1/1e6*storageRate(m)*USDJPY,t2/1e6*storageRate(m)*USDJPY)}）`:'';
    const up=c.meta.ai&&c.meta.ai.files&&c.meta.ai.files.exp>Date.now()?'（ファイルは送信済み）':'';
    el.replaceChildren(h('span',{},`本全体：${bookMode(r)==='pdf'?'PDFをそのまま':'ページ画像をPDFにまとめて'}送ります${up}（${r.n}ページ・約${(t1/10000).toFixed(1)}〜${(t2/10000).toFixed(1)}万トークン${st}）。50MBまで`));
    return;
  }
  const chars=r._bookText?r._bookText.length:null;
  const size=chars?`約${Math.round(chars/1000)}千字`:'全文';
  const store=a.cache&&chars?`、Googleに${a.ttl}分保存（保存料 1時間あたり${yen(chars*0.9/1e6*storageRate(aiModel())*USDJPY)}）`:a.cache?`、Googleに${a.ttl}分保存`:'';
  el.replaceChildren(h('span',{},`本全体：次の質問で${size}を送ります${store}`));
  if(!chars&&!r._bookTextLoading){r._bookTextLoading=true;r.bookText().then(()=>{r._bookTextLoading=false;if(App.cur&&App.cur.reader===r)updatePreview()})}
}
setInterval(()=>{if(!$('#ai').hidden)updatePreview()},60000);
async function deleteBookCache(){
  const b=bookAi();if(!b||!b.cache)return;
  try{await Gemini.deleteCache(aiCfg().key,b.cache.name)}catch(e){toast('削除できませんでした: '+e.message)}
  b.cache=null;if(b.files){for(const f of b.files.parts)Gemini.deleteFile(aiCfg().key,f.name);b.files=null}Store.saveSoon();updatePreview();toast('Googleに保存した本文を削除しました');
}

function renderChatEmpty(){
  const log=$('#aiLog');
  log.replaceChildren(h('div',{class:'aiempty',html:
    !isNative?'<b>AIチャットはWindowsアプリ版で使えます。</b><br>Web版ではブラウザの制限でAIに接続できません。「画像検索」と「NotebookLM」はここからも使えます。'
    :!aiCfg().key?'<b>Geminiが未接続です。</b><br>右上の ⚙ からAPIキーを登録すると使えます。'
    :'質問を入力するか、上のボタンを押してください。<br><br><b>送る内容</b><br>・このページ … 今見ているページ（画像と文字）を毎回送ります<br>・範囲 … 「p.13〜18」のようにページ（EPUB・テキストは章）を指定して送ります。送った範囲はGoogleに一時保存（キャッシュ）され、続けて質問しても送り直しません<br>・なし … 本の内容を送らずに会話します<br><br>ボタン（要約・翻訳・解説・絵・図の説明）は、選んでいる送る内容（このページ／範囲）に対して実行します。'}));
}
function md(src){
  const esc=s=>s.replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const parts=src.split(/```/);let html='';
  parts.forEach((seg,i)=>{
    if(i%2){html+='<pre><code>'+esc(seg.replace(/^[a-z0-9]*\n/i,''))+'</code></pre>';return}
    const lines=esc(seg).split('\n');let list=null,para=[];
    const flush=()=>{if(para.length){html+='<p>'+para.join('<br>')+'</p>';para=[]}};
    const closeList=()=>{if(list){html+=`</${list}>`;list=null}};
    for(let ln of lines){
      ln=ln.replace(/`([^`]+)`/g,'<code>$1</code>').replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>').replace(/(^|[^*\w])\*(?!\s)([^*\n]+?)\*(?![*\w])/g,'$1<i>$2</i>').replace(/(^|[^_\w])_(?!\s)([^_\n]+?)_(?![_\w])/g,'$1<i>$2</i>');
      let m;
      if(/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(ln)){flush();closeList();html+='<hr>'}
      else if((m=/^\s*#{1,6}\s+(.*)/.exec(ln))){flush();closeList();html+=`<h4>${m[1]}</h4>`}
      else if((m=/^\s*[-*・]\s+(.*)/.exec(ln))){flush();if(list!=='ul'){closeList();html+='<ul>';list='ul'}html+=`<li>${m[1]}</li>`}
      else if((m=/^\s*\d+[.)]\s+(.*)/.exec(ln))){flush();if(list!=='ol'){closeList();html+='<ol>';list='ol'}html+=`<li>${m[1]}</li>`}
      else if(!ln.trim()){flush();closeList()}
      else{closeList();para.push(ln)}
    }
    flush();closeList();
  });
  return html;
}
function addMsg(cls,content,chip){
  const log=$('#aiLog');if(log.querySelector('.aiempty'))log.replaceChildren();
  const el=h('div',{class:'msg '+cls});
  if(chip)el.append(h('div',{class:'chip'},chip),h('br'));
  const body=h('div',{class:'body'});
  if(cls==='u')body.textContent=content;else body.innerHTML=content;
  el.append(body);log.append(el);log.scrollTop=log.scrollHeight;
  return el;
}
const QUICK={
  sum:{range:'指定した範囲の内容を要約してください。要点は箇条書きでまとめてください。',page:'このページの内容を要約してください。',book:'この本全体の内容を要約してください。章ごとの要点も箇条書きでまとめてください。',none:'この本について知っていることをもとに、内容を要約してください。'},
  exp:{range:'指定した範囲に出てくる難しい言葉・人物・背景知識を、わかりやすく解説してください。',page:'このページに出てくる難しい言葉・人物・背景知識を、わかりやすく解説してください。',book:'この本を理解するうえで大切な用語・人物・背景知識を、わかりやすく解説してください。',none:'この本を読むうえで役立つ背景知識を解説してください。'},
  tr:{range:'指定した範囲の文章を翻訳してください（日本語の文章なら英語に、それ以外なら日本語に）。ページや段落の区切りは保ってください。',page:'このページの文章を翻訳してください（日本語の文章なら英語に、それ以外なら日本語に）。段落の区切りは保ってください。'},
  img:{range:'指定した範囲の絵・図・写真に何が描かれているか、ページごとに説明してください。',page:'このページの絵・図・写真に何が描かれているか、詳しく説明してください。'},
};
$$('.aiquick [data-q]').forEach(b=>b.addEventListener('click',()=>{
  const q=QUICK[b.dataset.q];const s=aiScope();
  if(q[s])sendChat(q[s],s);else sendChat(q.page,'page');
}));
$('#aiSend').addEventListener('click',()=>{if(Chat.busy){Chat.ctrl&&Chat.ctrl.abort();return}const t=$('#aiText').value.trim();if(t){$('#aiText').value='';sendChat(t)}});
$('#aiText').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('#aiSend').click()}e.stopPropagation()});

function hintFor(err){
  const m=String(err.message||err);
  if(/^(400|401|403)/.test(m)&&/key|API_KEY|permission|PERMISSION/i.test(m))return '\n\n→ APIキーが正しいか、⚙ の設定を確認してください。';
  if(/^404/.test(m)||/not found|is not supported/i.test(m))return '\n\n→ このモデル名が使えない可能性があります。⚙ で「一覧を取得」して選び直してください。';
  if(/^429/.test(m)||/quota|rate|exhausted/i.test(m))return '\n\n→ 利用上限に達しました。少し待つか、料金プランを確認してください。';
  if(/Failed to fetch|NetworkError|Load failed/i.test(m))return '\n\n→ インターネットに接続できませんでした。';
  return '';
}
function setPending(el,html){el.querySelector('.body').innerHTML=`<span style="color:var(--muted)">${html}</span>`}

async function sendChat(text,forceScope){
  const c=App.cur;if(!c||Chat.busy)return;
  if(!isNative){toast('AIチャットはWindowsアプリ版で使えます',3000);return}
  const a=aiCfg();if(!a.key){ACTIONS.aiSettings();return}
  const model=aiModel();
  if(Chat.key!==c.key)chatReset();
  const scope=forceScope||aiScope(),r=c.reader,ba=bookAi();
  const parts=[];let chip='',cache=null,created=false;
  const pending=addMsg('a','');setPending(pending,'準備中…');
  try{
    if(scope==='book'){
      cache=a.cache?validCache():null;
      if(!cache&&!(Chat.bookSent&&!a.cache)&&r.kind==='pages'){
        const fl=await bookFiles(c,msg=>setPending(pending,msg));
        const fparts=[...fl.parts.map(f=>({type:'file',uri:f.uri,mime:f.mime})),{type:'text',text:`【上のPDFは本『${c.name}』の全${fl.pages}ページです。ページ順に並んでいます】`}];
        const[t1]=tokRange(fl.pages);
        if(a.cache){
          setPending(pending,'Googleに保存しています…');
          try{cache=await Gemini.createCache(a.key,model,systemPrompt(),fparts,a.ttl,c.name,{pages:fl.pages,chars:t1});created=true;ba.cache=cache;Store.save();chip=`📚 本全体（${fl.pages}ページ）をGoogleに保存して送信`}
          catch(err){console.warn('cache',err);cache=null;toast('保存（キャッシュ）ができなかったため、通常の方法で送ります',4000)}
        }
        if(!cache){fparts.forEach(p=>p.book=true);parts.push(...fparts);Chat.bookSent=true;chip=`📚 本全体（${fl.pages}ページ）を送信`}
      }else if(!cache&&!(Chat.bookSent&&!a.cache)){
        setPending(pending,'本文を取り出しています…');
        let t=await r.bookText(f=>setPending(pending,`本文を取り出しています… ${Math.round(f*100)}%`));
        if(!t)throw new Error('この本からは文字を取り出せませんでした（スキャンしたPDFなど）。「このページ」に切り替えると、表示中のページを画像で送れます。');
        if(t.length>900000)t=t.slice(0,900000);
        const bookPart=`【本の全文：『${c.name}』】\n\n${t}`;
        if(a.cache){
          setPending(pending,`本文（約${Math.round(t.length/1000)}千字）をGoogleに保存しています…`);
          try{cache=await Gemini.createCache(a.key,model,systemPrompt(),[{type:'text',text:bookPart}],a.ttl,c.name,{chars:t.length});created=true;ba.cache=cache;Store.save();chip=`📚 本全体（約${Math.round(t.length/1000)}千字）をGoogleに保存して送信`}
          catch(err){console.warn('cache',err);cache=null;toast('本文の保存（キャッシュ）ができなかったため、通常の方法で送ります',4000)}
        }
        if(!cache){parts.push({type:'text',text:bookPart,book:true});Chat.bookSent=true;chip=`📚 本全体（約${Math.round(t.length/1000)}千字）を送信`}
      }
      if(!chip)chip=cache?`📚 本全体（Googleに保存済み・あと${Math.max(1,Math.round((cache.expire-Date.now())/60000))}分）`:'📚 本全体（この会話で送信済み）';
      parts.push({type:'text',text:`（読者がいま読んでいる位置: ${r.posLabel()}）`,meta:true});
    }else if(scope==='range'){
      const rg=getRange();
      if(!rg)throw new Error('範囲を指定してください。');
      if(rg.tooMany)throw new Error(`一度に送れるのは${RANGE_MAX}ページまでです。範囲を狭めてください。`);
      let rc=a.cache?validRangeCache(rg.key):null;cache=rc;
      if(!rc&&Chat.rangeSent!==rg.key){
        setPending(pending,`${rg.label} を読み取っています…`);
        const rp=await rangeParts(c,rg,f=>setPending(pending,`${rg.label} を読み取っています… ${Math.round(f*100)}%`));
        if(a.cache){
          setPending(pending,`${rg.label} をGoogleに保存しています…`);
          try{
            rc=await Gemini.createCache(a.key,model,systemPrompt(),rp,a.ttl,c.name+' '+rg.label,{rk:rg.key,label:rg.label});
            if(ba.rangeCache)Gemini.deleteCache(a.key,ba.rangeCache.name).catch(()=>{});
            ba.rangeCache=rc;cache=rc;created=true;Store.save();chip=`📑 ${rg.label} を送信してキャッシュ`;
          }catch(err){console.warn('range cache',err);toast(/min|too small|minimum/i.test(String(err.message))?'範囲が短いためキャッシュできませんでした。通常の方法で送ります':'キャッシュできなかったため、通常の方法で送ります',4000)}
        }
        if(!cache){rp.forEach(p=>p.book=true);parts.push(...rp);Chat.rangeSent=rg.key;chip=`📑 ${rg.label} を送信`}
      }
      if(!chip)chip=cache?`📑 ${rg.label}（キャッシュ中・あと${Math.max(1,Math.round((cache.expire-Date.now())/60000))}分）`:`📑 ${rg.label}（この会話で送信済み）`;
      parts.push({type:'text',text:`（質問の対象は ${rg.label} です）`,meta:true});
    }else if(scope==='page'){
      setPending(pending,'ページを読み取っています…');
      const ctx=await r.pageContext();
      parts.push({type:'text',text:`【いま表示しているページ（${ctx.label}）】\n${ctx.text||'（文字情報なし。添付画像を見てください）'}`,meta:true},...ctx.images);
      chip=`📄 ${ctx.label} を添付`;
    }
  }catch(err){pending.remove();addMsg('a err',md(String(err.message||err)));return}
  parts.push({type:'text',text});
  pending.remove();
  addMsg('u',text,chip);
  Chat.msgs.push({role:'user',parts,text,chip,t:Date.now()});
  const out=addMsg('a','');const body=out.querySelector('.body');
  let acc='',usage=null,raf=0;
  Chat.busy=true;Chat.ctrl=new AbortController();$('#aiSend').textContent='停止';
  const build=useCache=>{
    let seen=0;
    const hist=Chat.msgs.slice(Chat.sumUpto||0).reverse().map(m=>{
      if(m.role!=='user')return m;seen++;
      let ps=m.parts;
      if(useCache)ps=ps.filter(p=>!p.book);
      if(seen>3)ps=ps.map(p=>p.type==='image'?{type:'text',text:'（以前のページ画像は省略）'}:p);
      return{role:'user',parts:ps};
    }).reverse();
    const contents=hist.map(m=>({role:m.role==='assistant'?'model':'user',parts:gemParts(m.parts)}));
    if(Chat.summary&&(Chat.sumUpto||0)>0&&contents[0])contents[0].parts.unshift({text:`【これまでの会話の要約】\n${Chat.summary}`});
    const ins=extraInstr();
    if(useCache){const last=contents[contents.length-1];if(ins&&last)last.parts.unshift({text:`【指示】\n${ins}`});return{cachedContent:cache.name,contents}}
    return{systemInstruction:{parts:[{text:systemPrompt()+(ins?'\n\n'+ins:'')}]},contents};
  };
  const run=async useCache=>{
    for await(const ev of Gemini.stream(a.key,model,build(useCache),Chat.ctrl.signal)){
      if(ev.text){acc+=ev.text;if(!raf)raf=requestAnimationFrame(()=>{raf=0;body.innerHTML=md(acc);const lg=$('#aiLog');if(lg.scrollHeight-lg.scrollTop-lg.clientHeight<120)lg.scrollTop=lg.scrollHeight})}
      if(ev.usage)usage=ev.usage;
    }
  };
  try{
    try{await run(!!cache)}
    catch(err){
      // the saved book text expired or was removed: fall back to sending it inline
      if(cache&&!acc&&err.name!=='AbortError'&&/cache|CachedContent|404|403/i.test(String(err.message))){
        if(scope!=='range')ba.cache=null;cache=null;Store.save();
        const last=Chat.msgs[Chat.msgs.length-1];
        if(scope==='range'){ba.rangeCache=null;const rg=getRange();const rp=await rangeParts(c,rg);rp.forEach(p=>p.book=true);last.parts.unshift(...rp);Chat.rangeSent=rg.key}
        else if(r.kind==='pages'){const fl=await bookFiles(c);last.parts.unshift(...fl.parts.map(f=>({type:'file',uri:f.uri,mime:f.mime,book:true})))}
        else{const t=await r.bookText();last.parts.unshift({type:'text',text:`【本の全文：『${c.name}』】\n\n${t}`,book:true})}
        Chat.bookSent=true;
        await run(false);
      }else throw err;
    }
    if(!acc)acc='（応答が空でした）';
    if(cache&&!created){Gemini.extendCache(a.key,cache.name,a.ttl).then(exp=>{cache.expire=exp;Store.saveSoon();updatePreview()}).catch(()=>{})}
  }catch(err){
    if(err.name==='AbortError')acc+=acc?'\n\n（停止しました）':'（停止しました）';
    else{out.classList.add('err');acc+=(acc?'\n\n':'')+'エラー: '+(err.message||err)+hintFor(err)}
  }finally{
    cancelAnimationFrame(raf);body.innerHTML=md(acc);
    Chat.busy=false;Chat.ctrl=null;$('#aiSend').textContent='送信';
    Chat.msgs.push({role:'assistant',parts:[{type:'text',text:acc}],text:acc,t:Date.now()});
    saveChat();summarizeOld();
    const meta=h('div',{class:'meta'},h('span',{},model),usage?h('span',{},`入力 ${fmtN(usage.in)}${usage.cached?`（保存分 ${fmtN(usage.cached)}）`:''} / 出力 ${fmtN(usage.out)}`):null,
      h('button',{onclick:()=>{navigator.clipboard.writeText(acc).then(()=>toast('コピーしました'),()=>toast('コピーできませんでした'))}},'コピー'),
      window.ttsSpeak&&!out.classList.contains('err')?h('button',{title:'この返答をGeminiの声で読み上げます（文字を選んでから押すと、その部分だけ）',onclick:()=>{const sel=String(getSelection()||'').trim();const inMsg=sel&&out.contains(getSelection().anchorNode);ttsSpeak(inMsg?sel:mdPlain(acc),inMsg?'選択した文字':'AIの返答','text')}},'🔊 読み上げ'):null);
    out.append(meta);$('#aiLog').scrollTop=$('#aiLog').scrollHeight;
    if(!$('#aiRange').contains(document.activeElement))renderRangeUI();updatePreview();
  }
}

function toggleAI(force){
  const el=$('#ai');const show=force!=null?force:el.hidden;
  el.hidden=!show;$('#aiResize').hidden=!show;$('#b-ai').classList.toggle('on',show);
  if(show){
    const w=Store.data.prefs.aiWidth;if(w)el.style.width=w+'px';
    fillModelSelect();
    if(!App.cur||Chat.key!==App.cur.key)chatReset();
    setScope(aiScope());
    setTimeout(()=>$('#aiText').focus(),30);
  }
}
ACTIONS.ai=()=>toggleAI();
ACTIONS.aiClear=async()=>{
  if(!App.cur)return;
  if(Chat.msgs.length){const ok=await modal({title:'AIとの会話を消去',body:h('div',{class:'mbody'},'この本のAIとの会話をすべて消します。消した会話は、これからAIに送りません。範囲のキャッシュとメモは残ります。'),buttons:[{label:'キャンセル',value:null},{label:'消去する',danger:true,value:true}]});if(!ok)return}
  chatReset(true);toast('会話を消去しました');
};
function updateMemoBtn(){const b=$('#b-memo');if(!b)return;const m=App.cur&&App.cur.meta.ai&&App.cur.meta.ai.memo;b.classList.toggle('on',!!(m&&m.trim()));b.title=m&&m.trim()?'この本のメモ（AIにいつも伝えます）：'+m.trim().slice(0,60):'この本のメモ（AIにいつも伝えること）'}
ACTIONS.aiMemo=async()=>{
  const c=App.cur;if(!c)return;const ba=c.meta.ai||(c.meta.ai={});
  const ta=h('textarea',{rows:6,placeholder:'例：資格試験の勉強用に読んでいます。用語は試験でよく出る順に教えて。\n例：主人公は「ドロシー」、恋人は「バド」。'});ta.value=ba.memo||'';
  const v=await modal({title:'この本のメモ',wide:true,body:h('div',{class:'form'},h('div',{class:'hint'},'ここに書いたことは、この本でAIに質問するたびに一緒に伝えます。'),ta),buttons:[{label:'キャンセル',value:null},{label:'保存',primary:true,value:()=>ta.value}]});
  if(v==null)return;ba.memo=v.trim();Store.saveSoon();updateMemoBtn();toast(ba.memo?'メモを保存しました':'メモを消しました');
};
{
  const rz=$('#aiResize');let st=null;
  rz.addEventListener('pointerdown',e=>{st={x:e.clientX,w:$('#ai').offsetWidth};rz.setPointerCapture(e.pointerId)});
  rz.addEventListener('pointermove',e=>{if(!st)return;$('#ai').style.width=clamp(st.w-(e.clientX-st.x),280,Math.min(900,innerWidth-300))+'px'});
  rz.addEventListener('pointerup',()=>{if(!st)return;st=null;Store.data.prefs.aiWidth=$('#ai').offsetWidth;Store.saveSoon()});
}
// hooks: new book -> new chat; page turn -> refresh preview; remember a small cover for the home screen
{
  const orig=startReader;
  startReader=async function(o){
    const r=await orig(o);
    const c=App.cur;
    if(c&&Chat.key!==c.key){chatReset();if(!$('#ai').hidden){fillModelSelect();setScope(aiScope())}}
    if(c&&!c.meta.thumb&&!c.meta.hasThumb)makeBookThumb(c).catch(()=>{});
    return r;
  };
  const origClose=closeReader;closeReader=function(t){if(Chat.ctrl&&(!t||t===App.cur))Chat.ctrl.abort();origClose(t);if(!App.cur)Chat.key=null};
  window.onTabActivated=()=>{if(Chat.ctrl)Chat.ctrl.abort();if(App.cur&&Chat.key!==App.cur.key){chatReset();if(!$('#ai').hidden){fillModelSelect();setScope(aiScope())}}};
  const origNav=afterNav;
  afterNav=function(){origNav();if(!$('#ai').hidden){if(!$('#aiRange').contains(document.activeElement))renderRangeUI();updatePreview()}};
}
async function makeBookThumb(c){
  const r=c.reader;let src=null;
  if(r.kind==='pages')src=await r.src.thumb(0,110);
  else if(r.ep.isText)src=textCover(c.name,r.ep.author);
  else if(r.ep.zip){const z=await epubCoverEntry(r.ep.zip);if(z)src=new Blob([await z.async('arraybuffer')],{type:MIME[extOf(z.name)]||''})}
  if(!src)src=textCover(c.name);
  const blob=await toThumb(src,120);if(!blob)return;
  const b64=await blobB64(blob);
  if(isNative){await invoke('thumb_put',{key:'bk'+fnv(c.key),b64});c.meta.hasThumb=true;bookThumbs.set(c.key,Promise.resolve(URL.createObjectURL(blob)))}
  else c.meta.thumb='data:image/jpeg;base64,'+b64;
  Store.saveSoon();
}

/* ---- settings (Gemini only) ---- */
ACTIONS.aiSettings=async()=>{
  const a=aiCfg();
  const key=h('input',{type:'password',value:a.key||'',placeholder:'Gemini APIキー',autocomplete:'off'});
  const showKey=h('button',{onclick:()=>{key.type=key.type==='password'?'text':'password';showKey.textContent=key.type==='password'?'表示':'隠す'}},'表示');
  const extra=h('input',{type:'text',value:a.extra||'',placeholder:'モデル名を直接追加（カンマ区切り・任意）'});
  const st=h('div',{class:'st'},a.models&&a.models.length?`モデル ${a.models.length}件を取得済み`:`標準のモデル: ${GEM_DEFAULT_MODELS.join(', ')}`);
  let models=a.models||[],ttsList=null;
  const fetchList=h('button',{onclick:async()=>{st.className='st';st.textContent='取得中…';try{models=await Gemini.list(key.value.trim());try{ttsList=await Gemini.listTts(key.value.trim())}catch(e){}st.className='st ok';st.textContent=`モデル ${models.length}件${ttsList&&ttsList.length?`・読み上げ用 ${ttsList.length}件`:''}を取得しました`}catch(e){st.className='st ng';st.textContent='取得できませんでした: '+(e.message||e)+hintFor(e)}}},'一覧を取得');
  const test=h('button',{onclick:async()=>{
    st.className='st';st.textContent='接続テスト中…';
    const m=(extra.value.split(/[\s,]+/).filter(Boolean)[0])||aiModel();
    try{let t='';for await(const ev of Gemini.stream(key.value.trim(),m,{systemInstruction:{parts:[{text:'短く答えてください。'}]},contents:[{role:'user',parts:[{text:'「接続OK」とだけ返してください。'}]}]}))if(ev.text)t+=ev.text;
      st.className='st ok';st.textContent=`✓ ${m} に接続できました（応答: ${t.trim().slice(0,30)}）`}
    catch(e){st.className='st ng';st.textContent='✕ '+(e.message||e)+hintFor(e)}
  }},'接続テスト');
  const toneSel=h('select',{class:'sel'},Object.entries(TONES).map(([k,t])=>h('option',{value:k},t.name)));toneSel.value=a.tone||'friendly';
  const toneTa=h('textarea',{rows:2,placeholder:'例：関西弁で話して ／ 先生のように丁寧に教えて ／ 短く端的に'});toneTa.value=a.toneCustom||'';toneTa.hidden=toneSel.value!=='custom';
  const toneDesc=h('div',{class:'st'});const showTone=()=>{toneTa.hidden=toneSel.value!=='custom';toneDesc.textContent=toneSel.value==='custom'?'好きな話し方やキャラクターを書いてください。':TONES[toneSel.value].text};showTone();toneSel.addEventListener('change',showTone);
  const cacheOn=h('input',{type:'checkbox'});cacheOn.checked=!!a.cache;
  const ttl=h('select',{class:'sel'},[15,30,60,120,240].map(m=>h('option',{value:m},m>=60?`${m/60}時間`:`${m}分`)));ttl.value=String(a.ttl);
  const box=h('div',{},
    !isNative?h('div',{class:'hint',style:'margin-bottom:10px;color:#e9c48a'},'※ Web版ではAIに接続できません。設定はWindowsアプリ版で行ってください。'):null,
    h('div',{class:'prov'},h('h3',{},'Google Gemini',h('a',{href:KEY_URL,onclick:e=>{e.preventDefault();openExternal(KEY_URL)}},'APIキーを取得 ↗')),
      h('div',{class:'row'},key,showKey),h('div',{class:'row'},extra,fetchList,test),st),
    h('div',{class:'prov'},h('h3',{},'AIの話し方'),h('div',{class:'row'},toneSel),toneTa,toneDesc,h('div',{class:'st'},'推測は推測と言う・ページ番号はアプリの番号を使う、という指示はどの話し方でも守らせます。')),
    h('div',{class:'prov'},h('h3',{},'範囲を送るときの保存（キャッシュ）'),
      h('label',{class:'chk'},cacheOn,' 本の全文をGoogleに一時保存して、続く質問の料金を下げる'),
      h('div',{class:'row'},h('span',{style:'flex:none;font-size:12px;color:var(--muted)'},'保存しておく時間'),ttl),
      h('div',{class:'st'},'保存中は1時間ごとに保存料がかかります（Flash系：100万トークンあたり1時間 約150円、1冊なら1時間 約15〜30円）。質問するたびに保存時間は延長され、時間がたつと自動で消えます。アプリを閉じても、時間内なら次回も使えます。')),
    h('div',{class:'hint'},'APIキーはこのPCの中にだけ保存され、Google以外には送られません。'));
  const ok=await modal({title:'AI（Gemini）の設定',body:box,wide:true,buttons:[{label:'キャンセル',value:null},{label:'保存',primary:true,value:true}]});
  if(!ok)return;
  a.key=key.value.trim();a.extra=extra.value.trim();a.models=models;if(ttsList&&ttsList.length)a.ttsModels=ttsList;window.ttsFillModels&&ttsFillModels();a.cache=cacheOn.checked;a.ttl=+ttl.value;a.tone=toneSel.value;a.toneCustom=toneTa.value.trim();
  Store.save();fillModelSelect();if(!$('#ai').hidden){if(!Chat.msgs.length)renderChatEmpty();updatePreview()}
  toast('保存しました');
};

/* ---- image search / NotebookLM ---- */
async function currentPageBlob(){
  const r=App.cur&&App.cur.reader;if(!r)return null;
  const ctx=await r.pageContext();const im=ctx.images.find(x=>x.type==='image');if(!im)return null;
  const bmp=await createImageBitmap(new Blob([b64u8(im.data)],{type:'image/jpeg'}));
  const cv=document.createElement('canvas');cv.width=bmp.width;cv.height=bmp.height;cv.getContext('2d').drawImage(bmp,0,0);bmp.close();
  return new Promise(res=>cv.toBlob(res,'image/png'));
}
ACTIONS.lens=async()=>{
  if(!App.cur)return;
  try{
    const b=await currentPageBlob();
    if(!b){toast('このページには画像がありません');return}
    await navigator.clipboard.write([new ClipboardItem({'image/png':b})]);
    toast('ページ画像をコピーしました。Google レンズが開いたら Ctrl+V で貼り付けてください',5000);
  }catch(e){toast('画像をコピーできませんでした。Google レンズを開きます',4000)}
  openExternal('https://lens.google.com/');
};
ACTIONS.nblm=async()=>{
  const c=App.cur;if(!c)return;
  const path=c.meta.path;
  const conv=Chat.msgs.map(m=>(m.role==='user'?'Q: ':'A: ')+m.parts.filter(p=>p.type==='text'&&!p.book&&!p.meta).map(p=>p.text).join('\n')).join('\n\n');
  const v=await modal({title:'NotebookLM に渡す',wide:true,body:h('div',{class:'mbody'},
    'NotebookLM には外部から直接送る方法（公開API）がないため、次の手順で渡します。',
    h('ol',{style:'margin:8px 0 0;padding-left:1.4em'},
      h('li',{},'「NotebookLMを開く」でノートブックを作成し、「ソースを追加」を押す'),
      h('li',{},isNative&&path?'「ファイルの場所を開く」で表示されたこの本のファイルを、NotebookLM にドラッグ':'この本のファイル（PDFなど）を NotebookLM にアップロード'),
      h('li',{},'ここでの会話も資料にしたい場合は「会話をコピー」して、NotebookLM の「コピーしたテキスト」に貼り付け'))),
    buttons:[{label:'閉じる',value:null},conv?{label:'会話をコピー',value:'copy'}:null,isNative&&path?{label:'ファイルの場所を開く',value:'reveal'}:null,{label:'NotebookLMを開く',primary:true,value:'open'}].filter(Boolean)});
  if(v==='copy')navigator.clipboard.writeText(`『${c.name}』についての会話\n\n${conv}`).then(()=>toast('会話をコピーしました'),()=>toast('コピーできませんでした'));
  if(v==='reveal')invoke('reveal_path',{path}).catch(e=>toast('開けませんでした: '+e));
  if(v==='open'||v==='reveal')openExternal('https://notebooklm.google.com/');
};
