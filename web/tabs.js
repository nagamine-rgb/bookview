'use strict';
/* Book tabs, Chrome-style windows, and keeping data in sync between windows */

let MyLabel='main';

/* ---------- data sync: each window sends only what changed; the app keeps the single copy ---------- */
const Sync={snap:null};
function snapOf(d){
  const o={books:{},prefs:{},folders:JSON.stringify(d.folders||[])};
  for(const[k,v]of Object.entries(d.books||{}))o.books[k]=JSON.stringify(v);
  for(const[k,v]of Object.entries(d.prefs||{}))o.prefs[k]=JSON.stringify(v);
  return o;
}
function syncInit(){Sync.snap=snapOf(Store.data)}
// keys: only compare these books (page turns); without it every book is compared
Store.saveSoon=function(keys){
  if(!keys)this._keys=null;else if(this._t&&this._keys===null){}else this._keys=[...new Set([...(this._keys||[]),...keys])];
  clearTimeout(this._t);this._t=setTimeout(()=>{const k=this._keys;this._keys=undefined;this._t=0;this.save(k||undefined)},1500);
};
Store.save=function(onlyKeys){
  if(!onlyKeys){clearTimeout(this._t);this._t=0;this._keys=undefined}
  if(!isNative){try{localStorage.setItem('bookview-data',JSON.stringify(this.data))}catch(e){}return Promise.resolve()}
  if(!Sync.snap)syncInit();
  const old=Sync.snap,ops=[];
  if(onlyKeys){
    for(const k of onlyKeys){const v=this.data.books[k];if(!v){if(k in old.books){ops.push({op:'del',path:['books',k]});delete old.books[k]}continue}const j=JSON.stringify(v);if(old.books[k]!==j){ops.push({op:'set',path:['books',k],value:v});old.books[k]=j}}
    for(const[k,v]of Object.entries(this.data.prefs||{})){const j=JSON.stringify(v);if(old.prefs[k]!==j){ops.push({op:'set',path:['prefs',k],value:v});old.prefs[k]=j}}
    return ops.length?invoke('store_patch',{ops}).catch(e=>console.warn('store',e)):Promise.resolve();
  }
  const now=snapOf(this.data);
  for(const top of['books','prefs']){
    for(const[k,v]of Object.entries(now[top]))if(old[top][k]!==v)ops.push({op:'set',path:[top,k],value:this.data[top][k]});
    for(const k of Object.keys(old[top]))if(!(k in now[top]))ops.push({op:'del',path:[top,k]});
  }
  if(now.folders!==old.folders)ops.push({op:'set',path:['folders'],value:this.data.folders||[]});
  Sync.snap=now;
  if(!ops.length)return Promise.resolve();
  return invoke('store_patch',{ops}).catch(e=>console.warn('store',e));
};
function replaceInPlace(obj,val){for(const k of Object.keys(obj))delete obj[k];Object.assign(obj,val)}
let syncRefreshT=0;
function applyRemoteOps(ops){
  if(!Sync.snap)syncInit();
  for(const op of ops){
    if(op.path.length===1){if(op.path[0]==='folders'){Store.data.folders=op.value||[];Sync.snap.folders=JSON.stringify(Store.data.folders)}continue}
    const[top,k]=op.path;const tgt=Store.data[top]||(Store.data[top]={});
    if(op.op==='del'){delete tgt[k];delete Sync.snap[top][k];continue}
    const cur=tgt[k];
    if(top==='books'&&cur&&App.tabs.some(t=>t.meta===cur)){
      // this window has the book open: keep the reading position here, take the rest (e.g. bookmarks edited elsewhere)
      const keep={pos:cur.pos,progress:cur.progress,t:cur.t,opts:cur.opts};replaceInPlace(cur,Object.assign({},op.value,keep));
    }else tgt[k]=op.value;
    Sync.snap[top][k]=JSON.stringify(tgt[k]);
  }
  clearTimeout(syncRefreshT);
  syncRefreshT=setTimeout(()=>{
    const v=document.body.dataset.view;
    if(v==='home')renderHome();else if(v==='shelf')renderShelf();else if(v==='fav'&&window.renderFavView)renderFavView();
    window.renderTabs&&renderTabs();
  },150);
}

/* ---------- tab bar ---------- */
const Drag={tab:null};
function renderTabs(){
  const box=$('#tabs');if(!box)return;
  const inReader=document.body.dataset.view==='reader';
  box.replaceChildren(...App.tabs.map(t=>{
    const isFav=!!(t.meta&&t.meta.fav);
    const el=h('div',{class:'btab'+(t===App.cur&&inReader?' on':'')+(t===App.cur?' cur':''),draggable:'true',title:t.name+(t.meta.path?'':'\n（ドラッグで開いた本は別のウィンドウに移せません）')},
      h('button',{class:'bfav'+(isFav?' on':''),title:isFav?'お気に入りから外す':'お気に入りに追加',html:svg(isFav?'staron':'star'),onclick:e=>{e.stopPropagation();window.toggleFavorite&&toggleFavorite(t.key,{name:t.name,type:t.meta.type,path:t.meta.path})}}),
      h('span',{class:'bn'},t.name),
      h('button',{class:'bx',title:'閉じる（中クリックでも閉じます）',onclick:e=>{e.stopPropagation();closeTabUI(t)}},'✕'));
    el.addEventListener('click',()=>activateTab(t));
    el.addEventListener('auxclick',e=>{if(e.button===1){e.preventDefault();closeTabUI(t)}});
    el.addEventListener('mousedown',e=>{if(e.button===1)e.preventDefault()});
    el.addEventListener('contextmenu',e=>{e.preventDefault();tabMenu(t,e.clientX,e.clientY)});
    el.addEventListener('dragstart',e=>{
      Drag.tab=t;
      try{t.meta.pos=t.reader.getPos();t.meta.progress=t.reader.progress()}catch(_){}
      Store.save();
      e.dataTransfer.setData('text/plain','bookview-tab:'+JSON.stringify({key:t.key,path:t.meta.path||null,name:t.name,from:MyLabel}));
      e.dataTransfer.effectAllowed='move';el.classList.add('dragging');
    });
    el.addEventListener('dragend',e=>{
      el.classList.remove('dragging');const t2=Drag.tab;Drag.tab=null;
      if(!t2||!isNative||e.dataTransfer.dropEffect!=='none')return;
      const out=e.screenX<window.screenX||e.screenX>window.screenX+window.outerWidth||e.screenY<window.screenY||e.screenY>window.screenY+window.outerHeight;
      if(out)detachTab(t2,e.screenX,e.screenY);
    });
    el.addEventListener('dragover',e=>{if(Drag.tab&&Drag.tab!==t){e.preventDefault();el.classList.add('over')}});
    el.addEventListener('dragleave',()=>el.classList.remove('over'));
    el.addEventListener('drop',e=>{
      el.classList.remove('over');
      if(Drag.tab&&Drag.tab!==t){e.preventDefault();e.stopPropagation();const a=App.tabs.indexOf(Drag.tab);App.tabs.splice(a,1);App.tabs.splice(App.tabs.indexOf(t),0,Drag.tab);renderTabs()}
    });
    return el;
  }));
  if(isNative)invoke('set_open_books',{keys:App.tabs.map(t=>t.key)}).catch(()=>{});
}
// a tab dragged in from another window
{
  // accept a tab from another window anywhere in this window (highlighted on the top bar)
  const bar=$('#bar');
  const isTabDrag=e=>!Drag.tab&&e.dataTransfer&&e.dataTransfer.types.includes('text/plain')&&!e.dataTransfer.types.includes('Files');
  document.addEventListener('dragover',e=>{if(isTabDrag(e)){e.preventDefault();e.dataTransfer.dropEffect='move';bar.classList.add('tabdrop')}});
  document.addEventListener('dragleave',e=>{if(!e.relatedTarget)bar.classList.remove('tabdrop')});
  document.addEventListener('drop',e=>{
    bar.classList.remove('tabdrop');
    if(Drag.tab)return;
    const s=e.dataTransfer.getData('text/plain')||'';
    if(!s.startsWith('bookview-tab:'))return;
    e.preventDefault();e.stopPropagation();
    let d;try{d=JSON.parse(s.slice(13))}catch(_){return}
    if(d.from===MyLabel)return;
    if(!d.path){toast('この本はファイルの場所がわからないため移せません');return}
    receiveTab(d);
  });
}
async function receiveTab(d){
  App.movingKey=d.key;
  try{await openPath(d.path)}finally{App.movingKey=null}
  if(App.tabs.some(t=>t.key===d.key))invoke('send_to_window',{label:d.from,event:'tab-moved',payload:{key:d.key}}).catch(()=>{});
}
async function closeTabUI(t){
  closeReader(t);
  if(App.cur){if(document.body.dataset.view==='reader')showView('reader')}
  else{
    if(isNative&&MyLabel!=='main'){await Store.save();invoke('close_self');return}
    if(document.body.dataset.view==='reader')showView('home');
  }
  renderTabs();
}
async function detachTab(t,x,y){
  if(!t.meta.path){toast('ドラッグで開いた本は、別のウィンドウに移せません。「開く」から開き直してください',4000);return}
  const lone=App.tabs.length===1&&MyLabel!=='main';
  if(lone){toast('このウィンドウにはこの本しかありません');return}
  const d={books:[{key:t.key,path:t.meta.path}]};
  closeReader(t);
  if(App.cur)showView('reader');else showView('home');
  renderTabs();
  await Store.save();
  try{await invoke('open_window',{open:d,x:x??null,y:y??null})}catch(e){toast('ウィンドウを開けませんでした: '+e)}
}
async function moveTabTo(t,label){
  if(!t.meta.path){toast('ドラッグで開いた本は、別のウィンドウに移せません');return}
  const path=t.meta.path,key=t.key;
  closeReader(t);
  if(App.cur)showView('reader');else if(MyLabel!=='main'){await Store.save();invoke('send_to_window',{label,event:'open-tab',payload:{key,path,from:MyLabel}});invoke('close_self');return}else showView('home');
  renderTabs();
  await Store.save();
  invoke('send_to_window',{label,event:'open-tab',payload:{key,path,from:MyLabel}}).catch(e=>toast('移せませんでした: '+e));
}
async function claimBookElsewhere(key){
  if(!isNative||App.movingKey===key)return false;
  let owner=null;try{owner=await invoke('find_book',{key})}catch(_){}
  if(!owner)return false;
  invoke('focus_window',{label:owner}).catch(()=>{});
  invoke('send_to_window',{label:owner,event:'focus-tab',payload:{key}}).catch(()=>{});
  toast('この本は別のウィンドウで開いています');
  return true;
}

/* ---------- right-click menu on a tab ---------- */
let menuEl=null;
function closeMenu(){if(menuEl){menuEl.remove();menuEl=null}}
addEventListener('mousedown',e=>{if(menuEl&&!menuEl.contains(e.target))closeMenu()},true);
addEventListener('blur',closeMenu);
async function tabMenu(t,x,y){
  closeMenu();
  const item=(label,fn,dis)=>h('button',{disabled:dis||null,onclick:()=>{closeMenu();fn()}},label);
  const items=[];
  if(isNative){
    items.push(item('新しいウィンドウで開く',()=>detachTab(t),!t.meta.path||(App.tabs.length===1&&MyLabel!=='main')));
    let wins=[];try{wins=await invoke('list_windows')}catch(_){}
    for(const w of wins)items.push(item(`「${(w.title||w.label).replace(/ - BookView$/,'').slice(0,24)}」のウィンドウへ移動`,()=>moveTabTo(t,w.label),!t.meta.path));
    items.push(h('hr'));
  }
  items.push(item('このタブを閉じる',()=>closeTabUI(t)));
  items.push(item('ほかのタブを閉じる',()=>{for(const o of [...App.tabs])if(o!==t)closeReader(o);activateTab(t)},App.tabs.length<2));
  menuEl=h('div',{class:'ctxmenu',style:`left:${Math.min(x,innerWidth-260)}px;top:${y}px`},items);
  document.body.append(menuEl);
}

/* ---------- hooks ---------- */
{
  const origShow=showView;
  showView=function(v){origShow(v);renderTabs();if(v==='reader'&&App.cur)document.title=App.cur.name+' - BookView'};
}
async function tabsBoot(){
  if(!isNative)return;
  try{MyLabel=await invoke('my_label')}catch(_){}
  TAURI.event.listen('store-changed',ev=>{const p=ev.payload;if(p&&p.from!==MyLabel)applyRemoteOps(p.ops||[])});
  TAURI.event.listen('focus-tab',ev=>{if(!ev.payload||ev.payload._to!==MyLabel)return;const t=App.tabs.find(x=>x.key===ev.payload.key);if(t)activateTab(t)});
  TAURI.event.listen('tab-moved',ev=>{if(!ev.payload||ev.payload._to!==MyLabel)return;const t=App.tabs.find(x=>x.key===ev.payload.key);if(t)closeTabUI(t)});
  TAURI.event.listen('open-tab',async ev=>{if(!ev.payload||ev.payload._to!==MyLabel)return;const d=ev.payload;invoke('focus_window',{label:MyLabel}).catch(()=>{});App.movingKey=d.key;try{await openPath(d.path)}finally{App.movingKey=null}});
  addEventListener('beforeunload',()=>{Store.save()});
  // a window opened by dragging a tab out: open its books
  const q=new URLSearchParams(location.search).get('open');
  if(q){try{const d=JSON.parse(q);for(const b of d.books||[]){App.movingKey=b.key;try{await openPath(b.path)}finally{App.movingKey=null}}}catch(e){console.warn(e)}}
}
