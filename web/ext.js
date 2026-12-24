'use strict';
/* BookView extensions: Windows app integration, bookshelf */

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
const toU8=r=>r instanceof ArrayBuffer?new Uint8Array(r):ArrayBuffer.isView(r)?new Uint8Array(r.buffer,r.byteOffset,r.byteLength):Uint8Array.from(r);
// A JSZip-compatible view of a ZIP/EPUB on disk: entries are read one at a time by the app, never the whole file
async function nativeZip(path){
  const list=await invoke('zip_list',{path});
  const files={};
  const u8b64=u=>{let s='';for(let i=0;i<u.length;i+=0x8000)s+=String.fromCharCode.apply(null,u.subarray(i,i+0x8000));return btoa(s)};
  for(const e of list){
    const read=async()=>toU8(await invoke('zip_read',{path,index:e.i}));
    files[e.name]={name:e.name,dir:e.dir,_data:{uncompressedSize:e.size},async:async type=>{
      const u=await read();
      if(type==='string')return new TextDecoder('utf-8').decode(u);
      if(type==='arraybuffer')return u.buffer.byteLength===u.byteLength?u.buffer:u.slice().buffer;
      if(type==='blob')return new Blob([u]);
      if(type==='base64')return u8b64(u);
      return u;
    }};
  }
  return{files,file(n){return files[n]||null},native:true};
}
// pdf.js reads only the byte ranges it needs
function nativePdfSource(path,size){
  class Range extends pdfjsLib.PDFDataRangeTransport{
    requestDataRange(begin,end){invoke('read_range',{path,offset:begin,length:end-begin}).then(b=>this.onDataRange(begin,toU8(b))).catch(e=>console.error('range',e))}
  }
  return{range:new Range(size,null),length:size,rangeChunkSize:512*1024,disableAutoFetch:true,disableStream:true};
}
async function nativeFile(path){const u=await nativeRead(path);const f=new File([u],pbase(path));f.relPath=f.name;return f}
function openExternal(url){
  if(isNative)return invoke('open_url',{url}).catch(e=>toast('開けませんでした: '+e));
  const a=h('a',{href:url,target:'_blank',rel:'noopener'});document.body.append(a);a.click();a.remove();
}

async function openNativeImageDir(dir,startName){
  const list=(await invoke('list_images',{dir})).sort((a,b)=>natSort(a.name,b.name));
  if(!list.length)throw new Error('このフォルダには画像がありません');
  const size=list.reduce((a,f)=>a+f.size,0);
  const entries=list.map(f=>({name:f.name,getBlob:async()=>new Blob([await nativeRead(f.path)],{type:MIME[extOf(f.name)]||''})}));
  App.openingPath=dir;
  return startReader({key:`img:${dir}:${list.length}:${size}`,name:pbase(dir),type:'フォルダ',defaults:{dir:'rtl',spread:innerWidth>=1000&&list.length>1},
    create:(st,o)=>new PageReader(new ImageSource(entries),st,o)}).then(r=>{
      // opened by clicking one picture: start at that picture
      if(startName&&App.cur){const i=list.findIndex(f=>f.name===startName);if(i>=0)App.cur.reader.goto(i)}
      return r;
    });
}
async function openPath(path,isDir){
  try{
    if(isDir==null){const st=await invoke('stat_path',{path});if(!st.exists)throw new Error('見つかりません: '+path);isDir=st.is_dir}
    if(isDir){busy('読み込み中…');try{await openNativeImageDir(path)}finally{busy(false)}return}
    const ext=extOf(path),name=pbase(path);
    // a single picture opens its whole folder as one book, at that picture
    if(IMG_EXTS.has(ext)){busy('読み込み中…');try{await openNativeImageDir(path.replace(/[\\/][^\\/]*$/,''),name)}finally{busy(false)}return}
    if(['pdf','zip','cbz','epub'].includes(ext)){
      busy('読み込み中…');
      try{
        const st=await invoke('stat_path',{path});
        const pf={name,size:st.size};
        App.openingPath=path;
        if(ext==='pdf')await openPdf(pf,nativePdfSource(path,st.size));
        else{const z=await nativeZip(path);if(ext==='epub')await openEpub(pf,z);else await openZip(pf,z)}
      }finally{busy(false);App.openingPath=null}
      return;
    }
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
  if(e.kind==='txt')return `txt:${e.name}:${e.size}`;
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
// the last good list of each shelf folder is kept on disk, so the shelf shows at once on start
// and does not go empty when a folder can't be read for a moment (drive not ready, network, …)
const shelfCacheKey=r=>'sc'+fnv(r);
async function shelfCacheLoad(root){try{const s=await invoke('note_get',{key:shelfCacheKey(root)});return s?JSON.parse(s):null}catch(e){return null}}
function shelfCacheSave(root,ents){invoke('note_put',{key:shelfCacheKey(root),json:JSON.stringify(ents.map(e=>{const o=Object.assign({},e);delete o.root;delete o.cached;return o}))}).catch(()=>{})}
let scanGen=0;
async function scanShelf(retry=0){
  if(!isNative){renderShelf();return}
  const gen=++scanGen;const roots=[...shelfRoots()];
  const refresh=()=>{renderShelf();if(document.body.dataset.view==='home')renderHome()};
  if(!Shelf.entries.length&&roots.length){
    const all=[];for(const root of roots){const c=await shelfCacheLoad(root);if(c)for(const e of c){e.root=root;e.cached=true;all.push(e)}}
    if(gen!==scanGen)return;
    if(all.length){Shelf.entries=all;refresh()}
  }
  Shelf.scanning=true;renderShelf();
  const all=[];let failed=false;
  for(const root of roots){
    try{const ents=await invoke('scan_library',{root});for(const e of ents)e.root=root;all.push(...ents);shelfCacheSave(root,ents)}
    catch(err){
      failed=true;console.warn('scan',root,err);
      all.push(...Shelf.entries.filter(e=>e.root===root&&!e.missing));
      if(!all.some(e=>e.root===root&&!e.missing)){const c=await shelfCacheLoad(root);if(c)for(const e of c){e.root=root;e.cached=true;all.push(e)}}
      all.push({root,missing:true,err:`「${pbase(root)||root}」を読み込めませんでした: ${err}`});
    }
  }
  if(gen!==scanGen)return;
  Shelf.entries=all;Shelf.scanning=false;refresh();
  if(failed&&retry<2)setTimeout(()=>{if(gen===scanGen)scanShelf(retry+1)},retry?20000:5000);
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

// ---- covers (fast disk cache + background prewarm) ----
const coverQ=[];let coverActive=0;
function loadCover(e,el){
  const ck=fnv(`${e.kind}|${e.path}|${e.size}|${e.mtime}`);
  const show=url=>{if(!url){el.firstChild.textContent='表紙なし';return}el.firstChild.replaceWith(h('img',{src:url,alt:'',loading:'lazy',draggable:'false'}))};
  if(coverCache.has(ck)){coverCache.get(ck).then(show);return}
  const p=(async()=>{
    if(isNative){
      try{
        const b64=await invoke('thumb_get',{key:ck});
        if(b64)return URL.createObjectURL(new Blob([b64u8(b64)],{type:'image/jpeg'}));
      }catch(_){}
    }
    return new Promise(res=>{coverQ.push({e,ck,res});pumpCovers()});
  })();
  coverCache.set(ck,p);p.then(show);
}
function pumpCovers(){
  while(coverActive<2&&coverQ.length){
    const job=coverQ.shift();coverActive++;
    makeCover(job.e,job.ck).catch(err=>{console.warn('cover',job.e.name,err);return null}).then(u=>{coverActive--;job.res(u);pumpCovers()});
  }
}
let coverPrewarmTok=0;
async function prewarmCovers(){
  if(!isNative||!Shelf.entries.length)return;
  const tok=++coverPrewarmTok;
  const list=Shelf.entries.filter(e=>!e.missing);
  for(const e of list){
    if(tok!==coverPrewarmTok)return;
    const ck=fnv(`${e.kind}|${e.path}|${e.size}|${e.mtime}`);
    if(coverCache.has(ck))continue;
    while(coverActive>0||coverQ.length>0){
      if(tok!==coverPrewarmTok)return;
      await new Promise(r=>setTimeout(r,250));
    }
    try{
      const b64=await invoke('thumb_get',{key:ck});
      if(b64){
        coverCache.set(ck,Promise.resolve(URL.createObjectURL(new Blob([b64u8(b64)],{type:'image/jpeg'}))));
        continue;
      }
    }catch(_){}
    const p=makeCover(e,ck).catch(()=>null);
    coverCache.set(ck,p);
    await p;
    await new Promise(r=>setTimeout(r,120));
  }
}
window.prewarmCovers=prewarmCovers;
async function makeCover(e,ck){
  if(isNative){try{const b64=await invoke('thumb_get',{key:ck});if(b64)return URL.createObjectURL(new Blob([b64u8(b64)],{type:'image/jpeg'}))}catch(_){}}
  const bytes=async()=>e.file?new Uint8Array(await e.file.arrayBuffer()):nativeRead(e.path);
  let src=null;
  if(e.kind==='txt'){src=textCover(stripExt(e.name))}
  else if(e.kind==='images'){
    if(e.files)src=e.files[0];
    else{const l=(await invoke('list_images',{dir:e.path})).sort((a,b)=>natSort(a.name,b.name));if(l[0])src=new Blob([await nativeRead(l[0].path)])}
  }else if(e.kind==='pdf'){
    const pdf=await pdfjsLib.getDocument({...(e.file?{data:await bytes()}:nativePdfSource(e.path,e.size)),cMapUrl:'packed/',cMapPacked:true,standardFontDataUrl:'packed/',CMapReaderFactory:PackCMapFactory,StandardFontDataFactory:PackFontFactory,useWorkerFetch:false,isEvalSupported:false}).promise;
    try{const pg=await pdf.getPage(1);const v=pg.getViewport({scale:1});const vp=pg.getViewport({scale:320/v.width});const c=document.createElement('canvas');c.width=Math.floor(vp.width);c.height=Math.floor(vp.height);const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);await pg.render({canvasContext:ctx,viewport:vp}).promise;src=c}
    finally{pdf.destroy()}
  }else{
    const zip=e.file?await JSZip.loadAsync(await bytes(),{decodeFileName}):await nativeZip(e.path);
    const isEpub=e.kind==='epub'||!!zip.file('META-INF/container.xml');
    const txt=Object.values(zip.files).filter(z=>!z.dir&&extOf(z.name)==='txt').sort((a,b)=>(b._data?.uncompressedSize||0)-(a._data?.uncompressedSize||0))[0];
    const nImg=Object.values(zip.files).filter(z=>!z.dir&&isImg(z.name)).length;
    if(!isEpub&&txt&&((txt._data?.uncompressedSize||0)>=2000&&nImg<=60||!nImg)){src=textCover(stripExt(e.name))}else{
    const z=isEpub?await epubCoverEntry(zip):Object.values(zip.files).filter(z=>!z.dir&&isImg(z.name)&&!z.name.includes('__MACOSX')&&!baseName(z.name).startsWith('.')).sort((a,b)=>natSort(a.name,b.name))[0];
    if(z)src=new Blob([await z.async('arraybuffer')],{type:MIME[extOf(z.name)]||''});
    }
  }
  if(!src)return null;
  const blob=await toThumb(src);if(!blob)return null;
  if(isNative){try{const b64=await blobB64(blob);invoke('thumb_put',{key:ck,b64}).catch(()=>{})}catch(_){}}
  return URL.createObjectURL(blob);
}
async function toThumb(src,maxW=320){
  let img=src,close=()=>{};
  if(src instanceof Blob){try{img=await createImageBitmap(src);close=()=>img.close()}catch(e){const u=URL.createObjectURL(src);const im=new Image();im.src=u;try{await im.decode()}catch(_){return null}img=im;close=()=>URL.revokeObjectURL(u)}}
  const w=img.width||img.naturalWidth,hh=img.height||img.naturalHeight;if(!w)return null;
  const s=Math.min(1,maxW/w);const c=document.createElement('canvas');c.width=Math.round(w*s);c.height=Math.round(hh*s);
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

