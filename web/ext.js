'use strict';
/* BookView extensions: Windows app integration, bookshelf, AI chat */

/* ========== native (Tauri) layer ========== */
const TAURI=window.__TAURI__;
const isNative=!!(TAURI&&TAURI.core&&TAURI.core.invoke);
const invoke=(c,a)=>TAURI.core.invoke(c,a);
const pbase=p=>(p||'').split(/[\\/]/).pop();
async function nativeRead(path){
  const r=await invoke('read_file',{path});
  if(r instanceof ArrayBuffer)return new Uint8Array(r);
  if(ArrayBuffer.isView(r))return new Uint8Array(r.buffer,r.byteOffset,r.byteLength);
  return Uint8Array.from(r);
}
async function nativeFile(path){const u=await nativeRead(path);const f=new File([u],pbase(path));f.relPath=f.name;return f}
function openExternal(url){
  if(isNative)return invoke('open_url',{url}).catch(e=>toast('開けませんでした: '+e));
  const a=h('a',{href:url,target:'_blank',rel:'noopener'});document.body.append(a);a.click();a.remove();
}

async function openNativeImageDir(dir){
  const list=(await invoke('list_images',{dir})).sort((a,b)=>natSort(a.name,b.name));
  if(!list.length)throw new Error('このフォルダには画像がありません');
  const size=list.reduce((a,f)=>a+f.size,0);
  const entries=list.map(f=>({name:f.name,getBlob:async()=>new Blob([await nativeRead(f.path)],{type:MIME[extOf(f.name)]||''})}));
  App.openingPath=dir;
  return startReader({key:`img:${dir}:${list.length}:${size}`,name:pbase(dir),type:'フォルダ',defaults:{dir:'rtl',spread:innerWidth>=1000&&list.length>1},
    create:(st,o)=>new PageReader(new ImageSource(entries),st,o)});
}
async function openPath(path,isDir){
  try{
    if(isDir==null){const st=await invoke('stat_path',{path});if(!st.exists)throw new Error('見つかりません: '+path);isDir=st.is_dir}
    if(isDir){busy('読み込み中…');try{await openNativeImageDir(path)}finally{busy(false)}return}
    busy('読み込み中…');
    let f;try{f=await nativeFile(path)}finally{busy(false)}
    App.openingPath=path;
    await openFile(f);
    App.openingPath=null;
  }catch(e){busy(false);App.openingPath=null;errorModal(e)}
}
function reopenBook(key,m,bm){
  if(isNative&&m.path){openPath(m.path,key.startsWith('img:'));return}
  reopenHint(key,m,bm);
}
if(isNative){
  ACTIONS.open=async()=>{
    const paths=await invoke('pick_files');
    if(!paths.length)return;
    if(paths.length===1)return openPath(paths[0],false);
    busy('読み込み中…');
    try{const files=[];for(const p of paths)files.push(await nativeFile(p));busy(false);handleFiles(files,false)}catch(e){busy(false);errorModal(e)}
  };
  ACTIONS.folder=async()=>{
    const dir=await invoke('pick_folder');if(!dir)return;
    busy('フォルダを確認中…');
    let ents;try{ents=await invoke('scan_library',{root:dir})}catch(e){busy(false);return errorModal(e)}
    busy(false);
    if(!ents.length)return modal({title:'開ける本がありません',body:'このフォルダには PDF・EPUB・ZIP・画像が見つかりませんでした。'});
    if(ents.length===1)return openEntry(ents[0]);
    ents.sort((a,b)=>natSort(a.dir+'/'+a.name,b.dir+'/'+b.name));
    const list=h('div',{class:'choose'},ents.slice(0,500).map(e=>h('button',{onclick:()=>closeModal(e)},`${e.kind==='images'?'🖼':'📄'} ${e.dir?e.dir+'/':''}${e.name}${e.kind==='images'?`（${e.count}枚）`:''}`)));
    const pick=await modal({title:'どれを開きますか？',body:h('div',{},list,h('div',{class:'hint',style:'margin-top:8px'},'このフォルダを本棚に登録すると、次からは一覧から選べます。')),wide:true,
      buttons:[{label:'本棚に登録',value:'shelf'},{label:'キャンセル',value:null}]});
    if(pick==='shelf'){addShelfRoot(dir);return}
    if(pick)openEntry(pick);
  };
}

/* ========== bookshelf ========== */
const Shelf={entries:[],scanning:false,web:false};
const coverCache=new Map();
function fnv(s){let h1=0x811c9dc5,h2=0x01000193;for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);h1=Math.imul(h1^c,16777619)>>>0;h2=Math.imul(h2^c,2246822519)>>>0}return h1.toString(36)+h2.toString(36)}
function entryKey(e){
  if(e.kind==='images')return `img:${e.path}:${e.count}:${e.size}`;
  return `${e.kind==='epub'?'epub':e.kind==='pdf'?'pdf':'zip'}:${e.name}:${e.size}`;
}
function openEntry(e){
  if(e.open)return e.open();
  return openPath(e.path,e.kind==='images');
}
function shelfRoots(){return Store.data.prefs.shelfRoots||(Store.data.prefs.shelfRoots=[])}
async function addShelfRoot(dir){
  if(!shelfRoots().includes(dir))shelfRoots().push(dir);
  Store.save();await scanShelf();toast('本棚に追加しました');
}
ACTIONS.shelfAdd=async()=>{
  if(isNative){const dir=await invoke('pick_folder');if(dir)addShelfRoot(dir);return}
  Shelf.pickForWeb=true;$('#dirIn').click();
};
ACTIONS.shelfRescan=()=>{if(isNative)scanShelf();else ACTIONS.shelfAdd()};
async function scanShelf(){
  if(!isNative){renderShelf();return}
  Shelf.scanning=true;renderShelf();
  const all=[];
  for(const root of shelfRoots()){
    try{const ents=await invoke('scan_library',{root});for(const e of ents){e.root=root;all.push(e)}}
    catch(err){all.push({root,missing:true,err:String(err)})}
  }
  Shelf.entries=all;Shelf.scanning=false;renderShelf();
}
// web: a picked folder becomes a session-only shelf
$('#dirIn').addEventListener('change',e=>{
  if(!Shelf.pickForWeb)return;
  Shelf.pickForWeb=false;e.stopImmediatePropagation();
  const fs=[...e.target.files];e.target.value='';
  for(const f of fs)f.relPath=f.webkitRelativePath||f.name;
  const cands=analyzeFiles(fs).filter(c=>!(c.kind==='images'&&c.dir&&c.dir.endsWith('/*')));
  const root=(fs[0]?.relPath||'').split('/')[0];
  Shelf.web=true;
  Shelf.entries=cands.map(c=>c.kind==='file'
    ?{web:true,root,kind:({cbz:'zip'})[extOf(c.file.name)]||extOf(c.file.name),name:c.file.name,dir:dirName(c.file.relPath).split('/').slice(1).join('/'),size:c.file.size,mtime:c.file.lastModified,path:c.file.relPath,file:c.file,open:()=>openFile(c.file)}
    :{web:true,root,kind:'images',name:c.name,dir:dirName(c.dir).split('/').slice(1).join('/'),size:c.files.reduce((a,f)=>a+f.size,0),count:c.files.length,mtime:Math.max(...c.files.map(f=>f.lastModified||0)),path:c.dir,files:c.files,open:()=>openImages(c.files,c.name,c.dir)});
  renderShelf();
},true);

let shelfObs=null;
function renderShelf(){
  const sec=$('#shelfSec');if(!sec)return;
  const box=$('#shelf'),roots=$('#shelfRoots');
  $('#b-rescan').textContent=isNative?(Shelf.scanning?'読み込み中…':'↻ 再読み込み'):'↻ フォルダを選び直す';
  roots.replaceChildren(...(isNative?shelfRoots():Shelf.web&&Shelf.entries[0]?[Shelf.entries[0].root]:[]).map(r=>h('div',{class:'root',title:r},h('span',{},'📁 '+r),
    isNative?h('button',{title:'本棚から外す（ファイルは消えません）',onclick:()=>{Store.data.prefs.shelfRoots=shelfRoots().filter(x=>x!==r);Store.save();Shelf.entries=Shelf.entries.filter(e=>e.root!==r);renderShelf()}},'✕'):null)));
  const q=($('#shelfQ').value||'').trim().toLowerCase();
  const sort=$('#shelfSort').value;
  const books=Store.data.books;
  let ents=Shelf.entries.filter(e=>!e.missing&&(!q||(e.name+' '+e.dir).toLowerCase().includes(q)));
  const miss=Shelf.entries.filter(e=>e.missing);
  $('#scnt').textContent=ents.length?`${ents.length}冊`:'';
  document.body.classList.toggle('hasShelf',Shelf.entries.length>0);
  shelfObs&&shelfObs.disconnect();
  shelfObs=new IntersectionObserver(es=>{for(const en of es)if(en.isIntersecting){shelfObs.unobserve(en.target);loadCover(en.target._e,en.target)}},{rootMargin:'400px'});
  if(!ents.length){
    box.replaceChildren(h('div',{class:'empty'},
      Shelf.scanning?'フォルダを読み込んでいます…':
      q?'見つかりませんでした。':
      isNative?(shelfRoots().length?'本が見つかりませんでした。':'「＋ 本棚にフォルダを追加」で本のフォルダを選ぶと、中の本が表紙付きで並びます。次からは起動するだけで表示されます。')
      :'「＋ 本棚にフォルダを追加」で本のフォルダを選ぶと、中の本が表紙付きで並びます。（Web版ではページを開くたびに選び直しが必要です。Windowsアプリ版なら記憶されます）'),
      ...miss.map(m=>h('div',{class:'hint'},'⚠ '+m.err)));
    return;
  }
  const card=e=>{
    const m=books[entryKey(e)];const pr=m?Math.round((m.progress||0)*100):0;
    const cv=h('div',{class:'cv'},h('span',{},'…'),h('span',{class:'kd'},{pdf:'PDF',epub:'EPUB',zip:'ZIP',images:`画像 ${e.count}`}[e.kind]||e.kind),m?h('div',{class:'pr'},h('i',{style:`width:${pr}%`})):null);
    cv._e=e;shelfObs.observe(cv);
    return h('div',{class:'book',title:(e.dir?e.dir+'/':'')+e.name+(m?`\n${pr}% 読了`:''),onclick:()=>openEntry(e)},cv,h('div',{class:'bt'},e.kind==='images'?e.name:stripExt(e.name)));
  };
  const nodes=[];
  if(sort==='name'){
    const groups=new Map();
    for(const e of ents){const g=(shelfRoots().length>1?pbase(e.root)+(e.dir?'/':''):'')+e.dir;if(!groups.has(g))groups.set(g,[]);groups.get(g).push(e)}
    for(const g of [...groups.keys()].sort(natSort)){
      if(g||groups.size>1)nodes.push(h('div',{class:'sgroup'},'📁 '+(g||'（直下）')));
      nodes.push(h('div',{class:'shelf'},groups.get(g).sort((a,b)=>natSort(a.name,b.name)).map(card)));
    }
  }else{
    const key=sort==='recent'?(e=>books[entryKey(e)]?.t||0):(e=>e.mtime||0);
    nodes.push(h('div',{class:'shelf'},ents.sort((a,b)=>key(b)-key(a)).map(card)));
  }
  box.replaceChildren(...nodes,...miss.map(m=>h('div',{class:'hint'},'⚠ '+m.err)));
}
$('#shelfQ').addEventListener('input',()=>renderShelf());
$('#shelfSort').addEventListener('change',()=>{Store.data.prefs.shelfSort=$('#shelfSort').value;Store.saveSoon();renderShelf()});

// ---- covers ----
const coverQ=[];let coverActive=0;
function loadCover(e,el){
  const ck=fnv(`${e.kind}|${e.path}|${e.size}|${e.mtime}`);
  const show=url=>{if(!url){el.firstChild.textContent='表紙なし';return}el.firstChild.replaceWith(h('img',{src:url,alt:'',loading:'lazy',draggable:'false'}))};
  if(coverCache.has(ck)){coverCache.get(ck).then(show);return}
  const p=new Promise(res=>{coverQ.push({e,ck,res});pumpCovers()});
  coverCache.set(ck,p);p.then(show);
}
function pumpCovers(){
  while(coverActive<2&&coverQ.length){
    const job=coverQ.shift();coverActive++;
    makeCover(job.e,job.ck).catch(err=>{console.warn('cover',job.e.name,err);return null}).then(u=>{coverActive--;job.res(u);pumpCovers()});
  }
}
async function makeCover(e,ck){
  if(isNative){try{const b64=await invoke('thumb_get',{key:ck});if(b64)return URL.createObjectURL(new Blob([b64u8(b64)],{type:'image/jpeg'}))}catch(_){}}
  const bytes=async()=>e.file?new Uint8Array(await e.file.arrayBuffer()):nativeRead(e.path);
  let src=null;
  if(e.kind==='images'){
    if(e.files)src=e.files[0];
    else{const l=(await invoke('list_images',{dir:e.path})).sort((a,b)=>natSort(a.name,b.name));if(l[0])src=new Blob([await nativeRead(l[0].path)])}
  }else if(e.kind==='pdf'){
    const pdf=await pdfjsLib.getDocument({data:await bytes(),cMapUrl:'packed/',cMapPacked:true,standardFontDataUrl:'packed/',CMapReaderFactory:PackCMapFactory,StandardFontDataFactory:PackFontFactory,useWorkerFetch:false,isEvalSupported:false}).promise;
    try{const pg=await pdf.getPage(1);const v=pg.getViewport({scale:1});const vp=pg.getViewport({scale:320/v.width});const c=document.createElement('canvas');c.width=Math.floor(vp.width);c.height=Math.floor(vp.height);const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);await pg.render({canvasContext:ctx,viewport:vp}).promise;src=c}
    finally{pdf.destroy()}
  }else{
    const zip=await JSZip.loadAsync(await bytes(),{decodeFileName});
    const isEpub=e.kind==='epub'||!!zip.file('META-INF/container.xml');
    const z=isEpub?await epubCoverEntry(zip):Object.values(zip.files).filter(z=>!z.dir&&isImg(z.name)&&!z.name.includes('__MACOSX')&&!baseName(z.name).startsWith('.')).sort((a,b)=>natSort(a.name,b.name))[0];
    if(z)src=new Blob([await z.async('arraybuffer')],{type:MIME[extOf(z.name)]||''});
  }
  if(!src)return null;
  const blob=await toThumb(src);if(!blob)return null;
  if(isNative){try{const b64=await blobB64(blob);invoke('thumb_put',{key:ck,b64}).catch(()=>{})}catch(_){}}
  return URL.createObjectURL(blob);
}
async function toThumb(src){
  let img=src,close=()=>{};
  if(src instanceof Blob){try{img=await createImageBitmap(src);close=()=>img.close()}catch(e){const u=URL.createObjectURL(src);const im=new Image();im.src=u;try{await im.decode()}catch(_){return null}img=im;close=()=>URL.revokeObjectURL(u)}}
  const w=img.width||img.naturalWidth,hh=img.height||img.naturalHeight;if(!w)return null;
  const s=Math.min(1,320/w);const c=document.createElement('canvas');c.width=Math.round(w*s);c.height=Math.round(hh*s);
  c.getContext('2d').drawImage(img,0,0,c.width,c.height);close();
  return new Promise(r=>c.toBlob(r,'image/jpeg',0.82));
}
function blobB64(blob){return new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(String(r.result).split(',')[1]);r.onerror=rej;r.readAsDataURL(blob)})}
async function epubCoverEntry(zip){
  const get=p=>p&&(zip.file(p)||Object.values(zip.files).find(z=>z.name.toLowerCase()===p.toLowerCase()));
  try{
    const xml=s=>new DOMParser().parseFromString(s,'application/xml');
    const opfPath=xml(await get('META-INF/container.xml').async('string')).getElementsByTagNameNS('*','rootfile')[0].getAttribute('full-path');
    const opf=xml(await get(opfPath).async('string'));const base=dirName(opfPath);
    const items=[...opf.getElementsByTagNameNS('*','item')].map(i=>({id:i.getAttribute('id'),path:resolvePath(base,i.getAttribute('href')||'').path,mt:i.getAttribute('media-type')||'',props:i.getAttribute('properties')||''}));
    let it=items.find(i=>/\bcover-image\b/.test(i.props));
    if(!it){const m=[...opf.getElementsByTagNameNS('*','meta')].find(m=>m.getAttribute('name')==='cover');if(m)it=items.find(i=>i.id===m.getAttribute('content'))}
    if(!it)it=items.find(i=>i.mt.startsWith('image/')&&/cover/i.test(i.id+i.path));
    if(!it){
      const first=opf.getElementsByTagNameNS('*','itemref')[0];const doc=first&&items.find(i=>i.id===first.getAttribute('idref'));
      if(doc){const d=parseDoc(await get(doc.path).async('string'));const im=d.getElementsByTagName('img')[0];const si=d.getElementsByTagNameNS(SVGNS,'image')[0];
        const s=im?im.getAttribute('src'):si?(si.getAttributeNS(XLINK,'href')||si.getAttribute('href')):null;if(s){const z=get(resolvePath(dirName(doc.path),s).path);if(z)return z}}
    }
    if(!it)it=items.find(i=>i.mt.startsWith('image/'));
    return it?get(it.path):null;
  }catch(e){return null}
}

/* ========== AI ========== */
const PROVIDERS={
  gemini:{name:'Google Gemini',models:['gemini-3.5-flash-lite','gemini-3.1-flash-lite','gemini-3.5-flash','gemini-3.6-flash','gemini-3.8-flash','gemini-3.1-pro-preview'],keyUrl:'https://aistudio.google.com/apikey',bookCap:900000},
  anthropic:{name:'Anthropic Claude',models:['claude-haiku-5-5','claude-sonnet-5-5','claude-opus-5-5'],keyUrl:'https://console.anthropic.com/settings/keys',bookCap:400000},
  openai:{name:'OpenAI',models:[],keyUrl:'https://platform.openai.com/api-keys',bookCap:300000},
  custom:{name:'OpenAI互換（LM Studio・Ollama など）',models:[],needsBase:true,bookCap:100000},
};
function aiCfg(){const P=Store.data.prefs;const a=P.ai||(P.ai={providers:{},active:''});a.providers=a.providers||{};for(const k in PROVIDERS)a.providers[k]=a.providers[k]||{key:'',models:[],extra:''};return a}
function provReady(k){const c=aiCfg().providers[k];return k==='custom'?!!c.base:!!c.key}
function provModels(k){
  const c=aiCfg().providers[k];
  let list=c.models&&c.models.length?c.models:PROVIDERS[k].models;
  const extra=(c.extra||'').split(/[\s,]+/).filter(Boolean);
  return [...new Set([...extra,...list])];
}
function fillModelSelect(){
  const sel=$('#aiModel');const a=aiCfg();sel.replaceChildren();
  let any=false;
  for(const k in PROVIDERS){
    if(!provReady(k))continue;
    const ms=provModels(k);if(!ms.length)continue;any=true;
    sel.append(h('optgroup',{label:PROVIDERS[k].name},ms.map(m=>h('option',{value:`${k}|${m}`},m))));
  }
  if(!any)sel.append(h('option',{value:''},'未接続 — ⚙ でAIを設定'));
  if(a.active&&[...sel.options].some(o=>o.value===a.active))sel.value=a.active;
  else if(any){a.active=sel.value}
}
$('#aiModel').addEventListener('change',()=>{aiCfg().active=$('#aiModel').value;Store.saveSoon()});

const AIH={
  gemini:{
    async list(c){const r=await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',{headers:{'x-goog-api-key':c.key}});const j=await jsonOrThrow(r);
      return (j.models||[]).filter(m=>(m.supportedGenerationMethods||[]).includes('generateContent')).map(m=>m.name.replace(/^models\//,'')).filter(n=>!/(embedding|tts|image|live|transcribe|robotics|aqa|imagen|veo|lyria|computer-use|native-audio|learnlm)/i.test(n)).sort().reverse()},
    async *stream(c,model,system,msgs,signal){
      const body={systemInstruction:{parts:[{text:system}]},contents:msgs.map(m=>({role:m.role==='assistant'?'model':'user',parts:m.parts.map(p=>p.type==='image'?{inlineData:{mimeType:p.mime,data:p.data}}:{text:p.text})})),generationConfig:{maxOutputTokens:8192}};
      const r=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,{method:'POST',signal,headers:{'content-type':'application/json','x-goog-api-key':c.key},body:JSON.stringify(body)});
      if(!r.ok)await jsonOrThrow(r);
      for await(const d of sse(r)){let j;try{j=JSON.parse(d)}catch(e){continue}
        if(j.error)throw new Error(j.error.message);
        const t=(j.candidates?.[0]?.content?.parts||[]).filter(p=>!p.thought).map(p=>p.text||'').join('');
        if(t)yield{text:t};
        if(j.usageMetadata)yield{usage:{in:j.usageMetadata.promptTokenCount,out:j.usageMetadata.candidatesTokenCount,cached:j.usageMetadata.cachedContentTokenCount}};
        const fr=j.candidates?.[0]?.finishReason;if(fr&&!['STOP','MAX_TOKENS'].includes(fr))yield{text:`\n\n（応答が途中で止まりました: ${fr}）`};
      }
    }
  },
  anthropic:{
    hdr(c){return{'x-api-key':c.key,'anthropic-version':'2023-06-01','anthropic-dangerous-direct-browser-access':'true'}},
    async list(c){const r=await fetch('https://api.anthropic.com/v1/models?limit=100',{headers:this.hdr(c)});const j=await jsonOrThrow(r);return (j.data||[]).map(m=>m.id)},
    async *stream(c,model,system,msgs,signal){
      const body={model,max_tokens:8192,system,stream:true,messages:msgs.map(m=>({role:m.role,content:m.parts.map(p=>p.type==='image'?{type:'image',source:{type:'base64',media_type:p.mime,data:p.data}}:Object.assign({type:'text',text:p.text},p.cache?{cache_control:{type:'ephemeral'}}:{}))}))};
      const r=await fetch('https://api.anthropic.com/v1/messages',{method:'POST',signal,headers:Object.assign({'content-type':'application/json'},this.hdr(c)),body:JSON.stringify(body)});
      if(!r.ok)await jsonOrThrow(r);
      const u={};
      for await(const d of sse(r)){let j;try{j=JSON.parse(d)}catch(e){continue}
        if(j.type==='error')throw new Error(j.error?.message||'error');
        if(j.type==='content_block_delta'&&j.delta?.type==='text_delta')yield{text:j.delta.text};
        if(j.type==='message_start'&&j.message?.usage){u.in=(j.message.usage.input_tokens||0)+(j.message.usage.cache_read_input_tokens||0)+(j.message.usage.cache_creation_input_tokens||0);u.cached=j.message.usage.cache_read_input_tokens}
        if(j.type==='message_delta'&&j.usage){u.out=j.usage.output_tokens;yield{usage:u}}
      }
    }
  },
  openai:{
    base(c,k){return k==='custom'?(c.base||'').replace(/\/+$/,''):'https://api.openai.com/v1'},
    hdr(c){return c.key?{Authorization:'Bearer '+c.key}:{}},
    async list(c,k){const r=await fetch(this.base(c,k)+'/models',{headers:this.hdr(c)});const j=await jsonOrThrow(r);let l=(j.data||j.models||[]).map(m=>m.id||m.name);if(k!=='custom')l=l.filter(n=>/^(gpt|o\d|chatgpt)/i.test(n)&&!/(audio|realtime|transcribe|tts|image|search|embedding|moderation)/i.test(n));return l.sort().reverse()},
    async *stream(c,model,system,msgs,signal,k){
      const body={model,stream:true,messages:[{role:'system',content:system},...msgs.map(m=>m.role==='assistant'?{role:'assistant',content:m.parts.map(p=>p.text||'').join('')}:{role:'user',content:m.parts.map(p=>p.type==='image'?{type:'image_url',image_url:{url:`data:${p.mime};base64,${p.data}`}}:{type:'text',text:p.text})})]};
      if(k!=='custom')body.stream_options={include_usage:true};
      const r=await fetch(this.base(c,k)+'/chat/completions',{method:'POST',signal,headers:Object.assign({'content-type':'application/json'},this.hdr(c)),body:JSON.stringify(body)});
      if(!r.ok)await jsonOrThrow(r);
      for await(const d of sse(r)){if(d.trim()==='[DONE]')break;let j;try{j=JSON.parse(d)}catch(e){continue}
        if(j.error)throw new Error(j.error.message||'error');
        const t=j.choices?.[0]?.delta?.content;if(t)yield{text:t};
        if(j.usage)yield{usage:{in:j.usage.prompt_tokens,out:j.usage.completion_tokens,cached:j.usage.prompt_tokens_details?.cached_tokens}};
      }
    }
  },
};
AIH.custom=AIH.openai;
async function jsonOrThrow(r){
  let j=null;try{j=await r.json()}catch(e){}
  if(!r.ok){const m=j&&(j.error?.message||j.message||(typeof j.error==='string'?j.error:''));throw new Error(`${r.status} ${m||r.statusText||'エラー'}`)}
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

// ---- page / book context ----
function canvasB64(c,max=1600){
  const w=c.naturalWidth||c.width,hh=c.naturalHeight||c.height;const s=Math.min(1,max/Math.max(w,hh));
  const o=document.createElement('canvas');o.width=Math.round(w*s);o.height=Math.round(hh*s);
  const ctx=o.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,o.width,o.height);ctx.drawImage(c,0,0,o.width,o.height);
  return o.toDataURL('image/jpeg',0.85).split(',')[1];
}
ImageSource.prototype.pageImage=async function(i){
  const blob=await this.e[i].getBlob();let src,close=()=>{};
  try{src=await createImageBitmap(blob);close=()=>src.close()}catch(e){const u=URL.createObjectURL(blob);src=new Image();src.src=u;await src.decode();close=()=>URL.revokeObjectURL(u)}
  const d=canvasB64(src);close();return d;
};
PdfSource.prototype.pageImage=async function(i){
  const pg=await this.page(i);const v=pg.getViewport({scale:1});const vp=pg.getViewport({scale:1600/Math.max(v.width,v.height)});
  const c=document.createElement('canvas');c.width=Math.floor(vp.width);c.height=Math.floor(vp.height);
  const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);await pg.render({canvasContext:ctx,viewport:vp}).promise;
  return c.toDataURL('image/jpeg',0.85).split(',')[1];
};
PdfSource.prototype.pageText=async function(i){
  const pg=await this.page(i);const tc=await pg.getTextContent();
  return tc.items.map(it=>(it.str||'')+(it.hasEOL?'\n':'')).join('').replace(/[ \t]+\n/g,'\n').trim();
};
PageReader.prototype.pageContext=async function(){
  const g=this.spreads[this.si];const images=[];const texts=[];
  for(const p of g){
    images.push({type:'image',mime:'image/jpeg',data:await this.src.pageImage(p)});
    if(this.src.pageText){const t=await this.src.pageText(p).catch(()=>'');if(t)texts.push(`[p.${p+1}]\n${t}`)}
  }
  return{label:g.length>1?`p.${g[0]+1}-${g[1]+1}`:`p.${g[0]+1}`,text:texts.join('\n\n'),images};
};
PageReader.prototype.bookText=async function(onProg){
  if(!this.src.pageText)return null;
  if(this._bookText)return this._bookText;
  const out=[];
  for(let i=0;i<this.n;i++){out.push(`[p.${i+1}]\n`+(await this.src.pageText(i).catch(()=>'')));if(i%10===0)onProg&&onProg(i/this.n)}
  const t=out.join('\n\n');
  if(t.replace(/\[p\.\d+\]/g,'').replace(/\s/g,'').length<50)return null;
  return this._bookText=t;
};
function domText(root){
  const out=[];
  const BLOCK=/^(p|div|h[1-6]|li|blockquote|tr|section|article|br|hr|dt|dd|figcaption|pre)$/i;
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
  if(this._bookText)return this._bookText;
  const out=[];
  for(let i=0;i<this.chap.length;i++){
    try{const d=parseDoc(await this.ep.text(this.chap[i].path));const b=d.body||d.getElementsByTagName('body')[0];if(b){const t=domText(b);if(t)out.push(t)}}catch(e){}
    onProg&&onProg(i/this.chap.length);
  }
  return this._bookText=out.join('\n\n────\n\n');
};

// ---- chat UI ----
const Chat={key:null,msgs:[],bookSent:false,busy:false,ctrl:null};
function chatReset(){Chat.key=App.cur?App.cur.key:null;Chat.msgs=[];Chat.bookSent=false;renderChatEmpty()}
function aiScope(){return Store.data.prefs.aiScope||'page'}
function setScope(s){Store.data.prefs.aiScope=s;Store.saveSoon();$$('.aiscope [data-scope]').forEach(b=>b.classList.toggle('on',b.dataset.scope===s))}
$$('.aiscope [data-scope]').forEach(b=>b.addEventListener('click',()=>setScope(b.dataset.scope)));
function renderChatEmpty(){
  const log=$('#aiLog');
  const ready=Object.keys(PROVIDERS).some(provReady);
  log.replaceChildren(h('div',{class:'aiempty',html:
    !isNative?'<b>AIチャットはWindowsアプリ版で使えます。</b><br>Web版ではブラウザの制限でAIサービスに接続できません。「画像検索」と「NotebookLM」はここからも使えます。'
    :!ready?'<b>AIが未接続です。</b><br>右上の ⚙ から、Gemini・Claude・OpenAI などのAPIキーを登録すると使えます。'
    :'表示中のページについて質問したり、上のボタンで要約・翻訳・解説ができます。<br><br><b>送る内容</b><br>・このページ … 今見ているページ（画像と文字）を毎回添付<br>・本全体 … 最初の質問で本の全文を送り、以降は続けて質問（EPUB・文字のあるPDF）<br>・なし … 本の内容を送らずに会話'}));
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
      ln=ln.replace(/`([^`]+)`/g,'<code>$1</code>').replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>');
      let m;
      if((m=/^\s*#{1,6}\s+(.*)/.exec(ln))){flush();closeList();html+=`<h4>${m[1]}</h4>`}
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
  sum:'このページの内容を要約してください。',
  tr:'このページの文章を翻訳してください（日本語の文章なら英語に、それ以外なら日本語に）。段落の区切りは保ってください。',
  exp:'このページに出てくる難しい言葉・人物・背景知識を、わかりやすく解説してください。',
  img:'このページの絵・図・写真に何が描かれているか、詳しく説明してください。',
};
$$('.aiquick [data-q]').forEach(b=>b.addEventListener('click',()=>sendChat(QUICK[b.dataset.q],'page')));
$('#aiSend').addEventListener('click',()=>{if(Chat.busy){Chat.ctrl&&Chat.ctrl.abort();return}const t=$('#aiText').value.trim();if(t){$('#aiText').value='';sendChat(t)}});
$('#aiText').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('#aiSend').click()}e.stopPropagation()});

async function sendChat(text,forceScope){
  const c=App.cur;if(!c||Chat.busy)return;
  if(!isNative){toast('AIチャットはWindowsアプリ版で使えます',3000);return}
  const sel=aiCfg().active;
  if(!sel){ACTIONS.aiSettings();return}
  const[pk,model]=[sel.slice(0,sel.indexOf('|')),sel.slice(sel.indexOf('|')+1)];
  const cfg=aiCfg().providers[pk];
  if(Chat.key!==c.key)chatReset();
  const scope=forceScope||aiScope();
  const parts=[];let chip='';
  const r=c.reader;
  const pending=addMsg('a','<span style="color:var(--muted)">準備中…</span>');
  try{
    if(scope==='book'&&!Chat.bookSent){
      pending.querySelector('.body').innerHTML='<span style="color:var(--muted)">本文を取り出しています…</span>';
      let t=r.bookText?await r.bookText(f=>{pending.querySelector('.body').innerHTML=`<span style="color:var(--muted)">本文を取り出しています… ${Math.round(f*100)}%</span>`}):null;
      if(!t){pending.remove();addMsg('a err',md('この本からは文字を取り出せませんでした（画像だけの本やスキャンしたPDFなど）。「このページ」に切り替えると、表示中のページを画像で送れます。'));return}
      const cap=PROVIDERS[pk].bookCap;let note='';
      if(t.length>cap){t=t.slice(0,cap);note=`\n（長いため先頭の約${Math.round(cap/10000)}万字のみ）`}
      parts.push({type:'text',text:`【本の全文：『${c.name}』】${note}\n\n${t}`,cache:true});
      Chat.bookSent=true;chip=`📚 本全体（約${Math.round(t.length/1000)}千字）を添付`;
    }
    if(scope==='page'){
      pending.querySelector('.body').innerHTML='<span style="color:var(--muted)">ページを読み取っています…</span>';
      const ctx=await r.pageContext();
      parts.push({type:'text',text:`【いま表示しているページ（${ctx.label}）】\n${ctx.text||'（文字情報なし。添付画像を見てください）'}`},...ctx.images);
      chip=`📄 ${ctx.label} を添付`;
    }else if(scope==='book'){
      parts.push({type:'text',text:`（読者がいま読んでいる位置: ${r.posLabel()}）`});
      if(!chip)chip='📚 本全体（送信済み）';
    }
  }catch(err){pending.remove();addMsg('a err',md('ページの取得に失敗しました: '+(err.message||err)));return}
  parts.push({type:'text',text});
  pending.remove();
  addMsg('u',text,chip);
  Chat.msgs.push({role:'user',parts});
  // keep images only in the latest 3 user turns to limit cost
  let seen=0;
  const req=[...Chat.msgs].reverse().map(m=>{if(m.role!=='user')return m;seen++;if(seen<=3)return m;return{role:'user',parts:m.parts.map(p=>p.type==='image'?{type:'text',text:'（以前のページ画像は省略）'}:p)}}).reverse();
  const system=`あなたは電子書籍リーダー「BookView」に組み込まれた読書アシスタントです。読者は『${c.name}』を読んでいます。添付されたページや本文をもとに、日本語でわかりやすく正確に答えてください。本文に書かれていないことを答えるときは、推測や一般知識であることを明記してください。`;
  const out=addMsg('a','');const body=out.querySelector('.body');
  let acc='',usage=null,raf=0;
  Chat.busy=true;Chat.ctrl=new AbortController();$('#aiSend').textContent='停止';
  try{
    for await(const ev of AIH[pk].stream(cfg,model,system,req,Chat.ctrl.signal,pk)){
      if(ev.text){acc+=ev.text;if(!raf)raf=requestAnimationFrame(()=>{raf=0;body.innerHTML=md(acc);const lg=$('#aiLog');if(lg.scrollHeight-lg.scrollTop-lg.clientHeight<120)lg.scrollTop=lg.scrollHeight})}
      if(ev.usage)usage=ev.usage;
    }
    if(!acc)acc='（応答が空でした）';
  }catch(err){
    if(err.name==='AbortError')acc+=acc?'\n\n（停止しました）':'（停止しました）';
    else{out.classList.add('err');acc+=(acc?'\n\n':'')+'エラー: '+(err.message||err)+hintFor(err)}
  }finally{
    cancelAnimationFrame(raf);
    body.innerHTML=md(acc);
    Chat.busy=false;Chat.ctrl=null;$('#aiSend').textContent='送信';
    Chat.msgs.push({role:'assistant',parts:[{type:'text',text:acc}]});
    const meta=h('div',{class:'meta'},h('span',{},model),usage?h('span',{},`入力 ${fmtN(usage.in)}${usage.cached?`（キャッシュ ${fmtN(usage.cached)}）`:''} / 出力 ${fmtN(usage.out)}`):null,
      h('button',{onclick:()=>{navigator.clipboard.writeText(acc).then(()=>toast('コピーしました'),()=>toast('コピーできませんでした'))}},'コピー'));
    out.append(meta);$('#aiLog').scrollTop=$('#aiLog').scrollHeight;
  }
}
const fmtN=n=>n==null?'-':n>=10000?(n/10000).toFixed(1)+'万':String(n);
function hintFor(err){
  const m=String(err.message||err);
  if(/^(401|403)/.test(m)||/api key|API_KEY|permission/i.test(m))return '\n\n→ APIキーが正しいか、⚙ の設定を確認してください。';
  if(/^404/.test(m)||/not found|does not exist/i.test(m))return '\n\n→ このモデル名が使えない可能性があります。⚙ で「一覧を取得」して選び直してください。';
  if(/^429/.test(m)||/quota|rate/i.test(m))return '\n\n→ 利用上限に達しました。少し待つか、料金プランを確認してください。';
  if(/Failed to fetch|NetworkError|Load failed/i.test(m))return '\n\n→ ネットワークに接続できませんでした。OpenAI互換サーバーの場合は、アドレスと起動状態を確認してください。';
  return '';
}

function toggleAI(force){
  const a=$('#ai');const show=force!=null?force:a.hidden;
  a.hidden=!show;$('#aiResize').hidden=!show;$('#b-ai').classList.toggle('on',show);
  if(show){
    const w=Store.data.prefs.aiWidth;if(w)a.style.width=w+'px';
    fillModelSelect();setScope(aiScope());
    if(!App.cur||Chat.key!==App.cur.key)chatReset();
    setTimeout(()=>$('#aiText').focus(),30);
  }
}
ACTIONS.ai=()=>toggleAI();
ACTIONS.aiClear=()=>{chatReset();toast('会話をリセットしました')};
{
  const rz=$('#aiResize');let st=null;
  rz.addEventListener('pointerdown',e=>{st={x:e.clientX,w:$('#ai').offsetWidth};rz.setPointerCapture(e.pointerId)});
  rz.addEventListener('pointermove',e=>{if(!st)return;const w=clamp(st.w-(e.clientX-st.x),280,Math.min(900,innerWidth-300));$('#ai').style.width=w+'px'});
  rz.addEventListener('pointerup',()=>{if(!st)return;st=null;Store.data.prefs.aiWidth=$('#ai').offsetWidth;Store.saveSoon()});
}
// reset the chat when a different book is opened
{
  const orig=startReader;
  startReader=async function(o){const r=await orig(o);if(App.cur&&Chat.key!==App.cur.key){chatReset();if(!$('#ai').hidden)fillModelSelect()}return r};
}

// ---- settings ----
ACTIONS.aiSettings=async()=>{
  const a=aiCfg();const rows={};
  const box=h('div',{});
  if(!isNative)box.append(h('div',{class:'hint',style:'margin-bottom:10px;color:#e9c48a'},'※ Web版ではAIに接続できません。ここで設定した内容はWindowsアプリ版には引き継がれません。'));
  box.append(h('div',{class:'hint',style:'margin-bottom:10px'},'使いたいサービスのAPIキーを入れて「接続テスト」を押してください。キーはこのPCの中にだけ保存され、AIサービス以外には送られません。'));
  for(const k in PROVIDERS){
    const P=PROVIDERS[k],c=a.providers[k];
    const key=h('input',{type:'password',value:c.key||'',placeholder:k==='custom'?'APIキー（不要なら空欄）':'APIキー',autocomplete:'off'});
    const base=P.needsBase?h('input',{type:'text',value:c.base||'',placeholder:'サーバーのアドレス 例: http://localhost:1234/v1'}):null;
    const extra=h('input',{type:'text',value:c.extra||'',placeholder:'モデル名を直接追加（カンマ区切り・任意）'});
    const st=h('div',{class:'st'},c.models&&c.models.length?`モデル ${c.models.length}件を取得済み`:(P.models.length?`標準のモデル: ${P.models.join(', ')}`:'「一覧を取得」でモデルを読み込みます'));
    const cur=()=>({key:key.value.trim(),base:base?base.value.trim():'',models:c.models,extra:extra.value});
    const fetchList=h('button',{onclick:async()=>{st.className='st';st.textContent='取得中…';try{const l=await AIH[k].list(cur(),k);c.models=l;st.className='st ok';st.textContent=`モデル ${l.length}件を取得しました`}catch(e){st.className='st ng';st.textContent='取得できませんでした: '+(e.message||e)+hintFor(e)}}},'一覧を取得');
    const test=h('button',{onclick:async()=>{
      st.className='st';st.textContent='接続テスト中…';
      const cc=cur();const m=(cc.extra||'').split(/[\s,]+/).filter(Boolean)[0]||(c.models&&c.models[0])||P.models[0];
      if(!m){st.className='st ng';st.textContent='先に「一覧を取得」するか、モデル名を入力してください';return}
      try{let t='';for await(const ev of AIH[k].stream(cc,m,'短く答えてください。',[{role:'user',parts:[{type:'text',text:'「接続OK」とだけ返してください。'}]}],undefined,k))if(ev.text)t+=ev.text;
        st.className='st ok';st.textContent=`✓ ${m} に接続できました（応答: ${t.trim().slice(0,30)}）`}
      catch(e){st.className='st ng';st.textContent='✕ '+(e.message||e)+hintFor(e)}
    }},'接続テスト');
    rows[k]={key,base,extra};
    box.append(h('div',{class:'prov'},h('h3',{},P.name,P.keyUrl?h('a',{href:P.keyUrl,onclick:e=>{e.preventDefault();openExternal(P.keyUrl)}},'APIキーを取得 ↗'):null),
      base?h('div',{class:'row'},base):null,h('div',{class:'row'},key),h('div',{class:'row'},extra,fetchList,test),st));
  }
  const ok=await modal({title:'AIの接続設定',body:box,wide:true,buttons:[{label:'キャンセル',value:null},{label:'保存',primary:true,value:true}]});
  if(!ok)return;
  for(const k in rows){const c=a.providers[k];c.key=rows[k].key.value.trim();c.extra=rows[k].extra.value.trim();if(rows[k].base)c.base=rows[k].base.value.trim()}
  Store.save();fillModelSelect();if(!$('#ai').hidden&&!Chat.msgs.length)renderChatEmpty();
  toast('保存しました');
};

// ---- image search / NotebookLM ----
async function currentPageBlob(){
  const r=App.cur&&App.cur.reader;if(!r)return null;
  const ctx=await r.pageContext();const im=ctx.images[0];
  if(!im){return null}
  const jpg=new Blob([b64u8(im.data)],{type:'image/jpeg'});
  const bmp=await createImageBitmap(jpg);const c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;c.getContext('2d').drawImage(bmp,0,0);bmp.close();
  return new Promise(res=>c.toBlob(res,'image/png'));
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
  const conv=Chat.msgs.filter(m=>m.role==='assistant'||m.parts).map(m=>(m.role==='user'?'Q: ':'A: ')+m.parts.filter(p=>p.type==='text'&&!p.cache&&!/^[【（]/.test(p.text)).map(p=>p.text).join('\n')).join('\n\n');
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

/* ========== boot ========== */
(async()=>{
  if(isNative){
    try{const s=await invoke('store_load');if(s){const d=JSON.parse(s);Store.data={books:d.books||{},prefs:d.prefs||{},folders:d.folders||[]}}}catch(e){console.warn(e)}
    document.body.classList.add('native');
  }
  if(Store.data.prefs.shelfSort)$('#shelfSort').value=Store.data.prefs.shelfSort;
  showView('home');
  if(isNative){
    scanShelf();
    try{const files=await invoke('initial_files');if(files&&files.length)openPath(files[0])}catch(e){}
    try{TAURI.event.listen('open-files',ev=>{const f=ev.payload;if(f&&f.length)openPath(f[0])})}catch(e){}
  }
})();
