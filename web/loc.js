'use strict';
/* Next / previous book in the same folder, and "where is this book" (shown on the shelf). Windows app only. */
const BOOK_EXT=['pdf','epub','zip','cbz','txt'];
const NB={armed:null,cache:new Map(),timer:0};
const pdirOf=p=>p.replace(/[\\/][^\\/]*$/,'');
const psep=p=>p.includes('\\')?'\\':'/';
const isDirBook=c=>c.key.startsWith('img:');

async function siblingsOf(c){
  const path=c.meta&&c.meta.path;if(!isNative||!path)return null;
  const dir=pdirOf(path);const isDir=isDirBook(c);const ck=dir+'|'+isDir;
  const hit=NB.cache.get(ck);if(hit&&Date.now()-hit.t<30000)return hit.v;
  let ents;try{ents=await invoke('list_dir',{path:dir})}catch(e){return null}
  const list=ents.filter(e=>isDir?e.is_dir:(!e.is_dir&&BOOK_EXT.includes(extOf(e.name)))).map(e=>e.name).sort(natSort);
  const v={dir,isDir,list};NB.cache.set(ck,{t:Date.now(),v});return v;
}
async function siblingBook(c,step){
  const s=await siblingsOf(c);if(!s)return null;
  const me=pbase(c.meta.path);let i=s.list.indexOf(me);
  if(i<0){const lo=me.toLowerCase();i=s.list.findIndex(n=>n.toLowerCase()===lo)}
  if(i<0)return null;
  const n=s.list[i+step];if(!n)return null;
  return{name:n,path:s.dir+psep(c.meta.path)+n,isDir:s.isDir};
}
async function openSibling(c,t){
  nbHide();
  const idx=App.tabs.indexOf(c);
  closeReader(c);
  await openPath(t.path,t.isDir);
  const n=App.cur;
  if(n&&n!==c&&idx>=0){const i=App.tabs.indexOf(n);if(i>=0&&i!==idx){App.tabs.splice(i,1);App.tabs.splice(Math.min(idx,App.tabs.length),0,n);window.renderTabs&&renderTabs()}}
}

/* ---- at the last / first page: first press shows the next book, second press opens it ---- */
function nbHide(){clearTimeout(NB.timer);NB.shown=null;const b=$('#nbBar');if(b)b.hidden=true}
function nbShow(msg,prev,next,step){
  const b=$('#nbBar');clearTimeout(NB.timer);
  const lab=t=>t.isDir?t.name:t.name;
  const row=(t,dir)=>t?h('button',{class:'nbrow',onclick:()=>{const c=App.cur;if(c)openSibling(c,t)}},
      h('span',{class:'nbk'},dir<0?'前の本':'次の本',h('kbd',{},dir<0?'[':']')),h('span',{class:'nbn'},lab(t)),(dir===step?h('span',{class:'nbh'},dir>0?'もう一度「次へ」でも開きます':'もう一度「前へ」でも開きます'):null))
    :h('div',{class:'nbrow off'},h('span',{class:'nbk'},dir<0?'前の本':'次の本'),h('span',{class:'nbn'},dir<0?'（このフォルダの最初の本です）':'（このフォルダの最後の本です）'));
  const kids=[h('div',{class:'nbt'},h('span',{class:'ic'},'✓'),msg,h('button',{class:'x',title:'閉じる（Esc）',onclick:()=>{NB.armed=null;nbHide()}},'✕'))];
  if(prev||next)kids.push(row(prev,-1),row(next,1));
  b.replaceChildren(...kids);
  NB.shown={prev,next};
  b.hidden=false;NB.timer=setTimeout(()=>{NB.armed=null;nbHide()},12000);
}
async function nbBoundary(step){
  const c=App.cur;if(!c)return;const now=Date.now();const a=NB.armed;
  if(a&&a.step===step&&a.key===c.key){
    if(now-a.t<700)return; // a burst of wheel/key events: wait for a real second press
    if(a.target){openSibling(c,a.target);return}
  }
  NB.armed={step,key:c.key,t:now,target:null};
  const msg=step>0?'最後のページです。':'最初のページです。';
  const[prev,next]=await Promise.all([siblingBook(c,-1),siblingBook(c,1)]);
  if(App.cur!==c||!NB.armed||NB.armed.key!==c.key)return;
  NB.armed.target=step>0?next:prev;
  nbShow(msg,prev,next,step);
}
{
  const atEnd=(r,step)=>r.kind==='pages'?(step>0?r.si>=r.spreads.length-1:r.si<=0)
    :(!r.loading&&(step>0?(r.page>=r.pages-1&&r.ci>=r.chap.length-1):(r.page<=0&&r.ci<=0)));
  for(const C of[PageReader,ReflowReader]){
    const on=C.prototype.next,op=C.prototype.prev;
    C.prototype.next=function(){if(App.cur&&this===App.cur.reader&&atEnd(this,1)){nbBoundary(1);return}return on.apply(this,arguments)};
    C.prototype.prev=function(){if(App.cur&&this===App.cur.reader&&atEnd(this,-1)){nbBoundary(-1);return}return op.apply(this,arguments)};
  }
  const origNav=afterNav;afterNav=function(){origNav();const c=App.cur;if(c&&!$('#panel').hidden&&$('#locBar')._key!==c.key)renderLoc();if(NB.armed&&(!c||c.key!==NB.armed.key||!atEnd(c.reader,NB.armed.step))){NB.armed=null;nbHide()}};
  const origAct=window.onTabActivated;window.onTabActivated=function(){NB.armed=null;nbHide();origAct&&origAct.apply(this,arguments)};
  const sv=showView;showView=function(v){if(v!=='reader'){NB.armed=null;nbHide()}return sv.apply(this,arguments)};
  document.head.append(h('style',{},`
#nbBar{position:absolute;left:50%;bottom:22px;transform:translateX(-50%);z-index:9;background:rgba(30,34,42,.97);border:1px solid #3d5a80;border-radius:12px;box-shadow:0 8px 28px #000a;padding:10px;display:flex;flex-direction:column;gap:7px;font-size:13px;color:#e8e4dc;width:min(560px,calc(100% - 28px))}
#nbBar .nbt{display:flex;align-items:center;gap:8px;padding:0 2px 2px}
#nbBar .nbt .ic{width:18px;height:18px;border-radius:50%;background:#4a90d9;color:#fff;font-size:11px;display:inline-flex;align-items:center;justify-content:center;flex:none}
#nbBar .nbt .x{margin-left:auto;padding:1px 8px;font-size:12px;border-color:var(--line)}
#nbBar .nbrow{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:9px 12px;border-radius:8px;background:#ffffff0d;border:1px solid #ffffff14;cursor:pointer}
#nbBar .nbrow:hover{background:#ffffff1a;border-color:#4a90d9}
#nbBar .nbrow.off{cursor:default;opacity:.55}
#nbBar .nbk{font-weight:700;white-space:nowrap;display:flex;align-items:center;gap:6px}
#nbBar .nbk kbd{font:11px/1 ui-monospace,monospace;border:1px solid #556;border-radius:4px;padding:2px 5px;color:#cfd6e0;font-weight:400}
#nbBar .nbn{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#nbBar .nbh{width:100%;font-size:11px;color:var(--muted);margin-top:-4px}
#locBar{display:flex;flex-direction:column;gap:6px;padding:8px 10px;border-bottom:1px solid var(--line);font-size:12px;color:var(--muted)}
#locBar .lp{display:flex;align-items:center;gap:6px;min-width:0}
#locBar .lp span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#d6d2c9}
#locBar .lp i{flex:none;width:15px;height:15px;opacity:.75}
#locBar .lb{display:flex;gap:5px;flex-wrap:wrap}
#locBar button{font-size:11.5px;padding:3px 8px;border-color:var(--line)}
#locBar button:disabled{opacity:.35}
.book.flash .cv{outline:3px solid var(--accent);outline-offset:3px;transition:outline-color .3s}
`));
  $('#reader').append(h('div',{id:'nbBar',hidden:true}));
  const kf=e=>{
    if(!NB.shown||document.body.dataset.view!=='reader'||!$('#modal').hidden||e.ctrlKey||e.metaKey||e.altKey)return;
    const t=e.target;if(t&&(t.tagName==='INPUT'||t.tagName==='TEXTAREA'||t.tagName==='SELECT'))return;
    const c=App.cur;if(!c)return;
    if(e.key==='['&&NB.shown.prev){e.preventDefault();openSibling(c,NB.shown.prev)}
    else if(e.key===']'&&NB.shown.next){e.preventDefault();openSibling(c,NB.shown.next)}
    else if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();NB.armed=null;nbHide()}
  };
  document.addEventListener('keydown',kf,true);extraKeys.push(kf);
}

/* ---- side panel: where this book lives ---- */
function shelfLoc(path){
  const norm=s=>s.replace(/\\/g,'/').replace(/\/+$/,'').toLowerCase();const p=norm(path);
  let best=null;
  for(const r of shelfRoots()){const rn=norm(r);if(p.startsWith(rn+'/')&&(!best||rn.length>best.n)){const rel=path.replace(/\\/g,'/').slice(rn.length+1);best={root:r,dir:rel.includes('/')?rel.slice(0,rel.lastIndexOf('/')):'',n:rn.length}}}
  return best;
}
function revealInShelf(path){
  const loc=shelfLoc(path);if(!loc)return;
  Store.data.prefs.shelfSel={root:loc.root,dir:loc.dir};Store.saveSoon();
  showView('shelf');
  const want=path.replace(/\\/g,'/').toLowerCase();let tries=0;
  const find=()=>{
    const el=[...$$('#shelf .book')].find(b=>(b.dataset.path||'').replace(/\\/g,'/').toLowerCase()===want);
    if(el){el.scrollIntoView({block:'center',behavior:'smooth'});el.classList.add('flash');setTimeout(()=>el.classList.remove('flash'),2500);return}
    if(++tries<25)setTimeout(find,200);
  };
  if(!Shelf.entries.length&&!Shelf.scanning)scanShelf();
  setTimeout(find,80);
}
let locTok=0;
async function renderLoc(){
  const bar=$('#locBar');if(!bar)return;
  const c=App.cur;const path=c&&c.meta&&c.meta.path;
  if(!c||!isNative||!path){bar.hidden=true;return}
  bar.hidden=false;bar._key=c.key;const tok=++locTok;
  const dir=pdirOf(path);const loc=shelfLoc(path);
  const prevB=h('button',{disabled:true,title:'同じフォルダの前の本'},'← 前の本'),nextB=h('button',{disabled:true,title:'同じフォルダの次の本'},'次の本 →');
  bar.replaceChildren(
    h('div',{class:'lp',title:dir},h('i',{html:svg('folder')}),h('span',{},pbase(dir)||dir)),
    h('div',{class:'lb'},
      loc?h('button',{title:'本棚でこの本の入っているフォルダを開きます',onclick:()=>revealInShelf(path)},'本棚で場所を表示')
         :h('button',{title:'この本のフォルダを本棚に登録します（中の本が表紙付きで並びます）',onclick:async()=>{await addShelfRoot(dir);renderLoc();revealInShelf(path)}},'このフォルダを本棚に追加'),
      prevB,nextB));
  const[p,n]=await Promise.all([siblingBook(c,-1),siblingBook(c,1)]);
  if(tok!==locTok||App.cur!==c)return;
  const lab=t=>t.isDir?t.name:stripExt(t.name);
  if(p){prevB.disabled=false;prevB.title='前の本：'+lab(p);prevB.onclick=()=>openSibling(c,p)}
  if(n){nextB.disabled=false;nextB.title='次の本：'+lab(n);nextB.onclick=()=>openSibling(c,n)}
}
{
  $('#panel .tabs').after(h('div',{id:'locBar',hidden:true}));
  const origRP=renderPanel;renderPanel=function(){renderLoc();return origRP.apply(this,arguments)};
}
