'use strict';
/* Home / Shelf / Bookmarks screens */

const relTime=t=>{if(!t)return'';const d=(Date.now()-t)/1000;if(d<3600)return`${Math.max(1,Math.round(d/60))}分前`;if(d<86400)return`${Math.round(d/3600)}時間前`;if(d<86400*7)return`${Math.round(d/86400)}日前`;return fmtDate(t).split(' ')[0]};
const thumbCache=new Map();
const bookThumbs=new Map();
// fills an <img> (or a background) with a book's small cover; on the app it is read from the cover cache
function setThumb(el,key,m,bg){
  const put=u=>{if(bg)el.style.backgroundImage=`url("${u}")`;else el.src=u};
  put(thumbOf(m));
  if(!isNative||!m.hasThumb)return el;
  if(!bookThumbs.has(key))bookThumbs.set(key,invoke('thumb_get',{key:'bk'+fnv(key)}).then(b=>b?URL.createObjectURL(new Blob([b64u8(b)],{type:'image/jpeg'})):null).catch(()=>null));
  bookThumbs.get(key).then(u=>{if(u)put(u)});
  return el;
}
function thumbOf(m){
  if(m.thumb)return m.thumb;
  const k=m.name||'';if(!thumbCache.has(k))thumbCache.set(k,textCover(k).toDataURL('image/jpeg',0.8));
  return thumbCache.get(k);
}
const KIND_LABEL={pdf:'PDF',epub:'EPUB',zip:'ZIP',txt:'テキスト'};

/* ---------- home ---------- */
function renderHome(){
  const books=Object.entries(Store.data.books).filter(([k,m])=>m.t).sort((a,b)=>(b[1].t||0)-(a[1].t||0));
  // continue reading
  const cont=$('#continue');
  if(!books.length)cont.replaceChildren(h('div',{class:'empty'},'まだありません。本を開くとここに表示され、次は続きから読めます。'));
  else cont.replaceChildren(...books.slice(0,6).map(([key,m])=>{
    const pr=Math.round((m.progress||0)*100);
    return h('div',{class:'book',title:m.name,onclick:()=>{App.pendingBm=null;if(App.cur&&App.cur.key===key)showView('reader');else reopenBook(key,m)}},
      h('div',{class:'cv'},setThumb(h('img',{alt:'',draggable:'false'}),key,m),h('span',{class:'kd'},m.type||''),h('div',{class:'pr'},h('i',{style:`width:${pr}%`}))),
      h('div',{class:'bt'},m.name||'(無題)'),h('div',{class:'meta2'},`${pr}%・${relTime(m.t)}`));
  }));
  // newest on the shelf
  const nw=$('#homeNew');
  const ents=Shelf.entries.filter(e=>!e.missing).sort((a,b)=>(b.mtime||0)-(a.mtime||0)).slice(0,8);
  if(!ents.length)nw.replaceChildren(h('div',{class:'empty'},isNative?'本棚にフォルダを登録すると、新しく追加された本がここに出ます。':'本棚にフォルダを選ぶと、ここにも本が並びます。'),h('button',{class:'primary',style:'margin-top:8px',onclick:()=>{showView('shelf');ACTIONS.shelfAdd()}},'＋ 本棚にフォルダを追加'));
  else{
    const obs=new IntersectionObserver(es=>{for(const en of es)if(en.isIntersecting){obs.unobserve(en.target);loadCover(en.target._e,en.target)}},{root:$('#home'),rootMargin:'200px'});
    nw.replaceChildren(h('div',{class:'shelf'},ents.map(e=>shelfCard(e,obs))));
  }
  // latest bookmarks
  const mk=$('#homeMarks');
  const marks=allBookmarks().sort((a,b)=>(b.b.t||0)-(a.b.t||0)).slice(0,5);
  if(!marks.length)mk.replaceChildren(h('div',{class:'empty'},'しおりはまだありません。本を読みながら B キーで追加できます。'));
  else mk.replaceChildren(...marks.map(it=>h('div',{class:'mk',onclick:()=>openBookmarkItem(it)},
    setThumb(h('div',{class:'th0'}),it.key,it.meta,true),
    h('div',{class:'tx'},h('b',{},it.b.label),h('span',{},(Folders.get(it.b.folder)?Folders.path(it.b.folder):'未分類')+(it.b.note?'　'+it.b.note:''))))));
  // records
  const box=$('#recent');
  $('#rcnt').textContent=books.length?`${books.length}冊`:'';
  box.replaceChildren(...books.slice(0,200).map(([key,m])=>h('div',{class:'card',title:m.name,onclick:()=>{App.pendingBm=null;reopenBook(key,m)}},
    h('div',{class:'nm'},m.name||'(無題)'),
    h('div',{class:'meta'},h('span',{class:'badge'},m.type||''),h('span',{},`${Math.round((m.progress||0)*100)}%`),m.bookmarks&&m.bookmarks.length?h('span',{},`しおり ${m.bookmarks.length}`):null,h('span',{style:'margin-left:auto'},m.t?fmtDate(m.t):'')),
    h('div',{class:'bar-p'},h('i',{style:`width:${Math.round((m.progress||0)*100)}%`})),
    h('button',{class:'x',title:'記録を削除',onclick:async e=>{e.stopPropagation();const ok=await modal({title:'記録を削除',body:h('div',{class:'mbody'},`「${m.name}」の読書位置としおりを削除します。ファイル自体は消えません。`),buttons:[{label:'キャンセル',value:null},{label:'削除',primary:true,value:true}]});if(ok){delete Store.data.books[key];Store.save();renderHome()}}},'✕'))));
}

/* ---------- shelf ---------- */
function shelfCard(e,obs){
  const m=Store.data.books[entryKey(e)];const pr=m?Math.round((m.progress||0)*100):0;
  const cv=h('div',{class:'cv'},h('span',{},'…'),h('span',{class:'kd'},e.kind==='images'?`画像 ${e.count}`:(KIND_LABEL[e.kind]||e.kind)),m?h('div',{class:'pr'},h('i',{style:`width:${pr}%`})):null);
  cv._e=e;obs.observe(cv);
  return h('div',{class:'book','data-path':e.path||'',title:(e.dir?e.dir+'/':'')+e.name+(m?`\n${pr}% 読了`:''),onclick:()=>openEntry(e)},cv,h('div',{class:'bt'},e.kind==='images'?e.name:stripExt(e.name)));
}
function shelfRootsShown(){return isNative?shelfRoots():[...new Set(Shelf.entries.map(e=>e.root))]}
function shelfTree(){
  const roots=new Map();
  for(const r of shelfRootsShown())roots.set(r,{root:r,dir:'',name:pbase(r)||r,count:0,kids:new Map()});
  for(const e of Shelf.entries){
    if(e.missing)continue;
    const rn=roots.get(e.root);if(!rn)continue;rn.count++;
    let n=rn,path='';
    for(const part of (e.dir?e.dir.split('/'):[])){
      path=path?path+'/'+part:part;
      if(!n.kids.has(part))n.kids.set(part,{root:e.root,dir:path,name:part,count:0,kids:new Map()});
      n=n.kids.get(part);n.count++;
    }
  }
  return roots;
}
let shelfObs=null;
// a folder that could not be read: say so where the books should be, keep the last known list, offer a retry
function shelfWarn(){
  const miss=Shelf.entries.filter(e=>e.missing);if(!miss.length)return[];
  return[h('div',{class:'shelfwarn'},h('div',{},...miss.map(m=>h('div',{},'⚠ '+(m.err||'フォルダを読み込めませんでした')))),
    h('div',{class:'hint'},Shelf.entries.some(e=>e.cached)?'前回読み込んだときの一覧を表示しています。':'ドライブがつながっているか、フォルダの場所が変わっていないか確認してください。'),
    h('button',{onclick:()=>scanShelf()},'もう一度読み込む'))];
}
function renderShelf(){
  const P=Store.data.prefs;
  const sel=P.shelfSel||null;
  const collapsed=P.shelfCollapsed||(P.shelfCollapsed={});
  // tree
  const tree=shelfTree();
  const nodes=[];
  const total=Shelf.entries.filter(e=>!e.missing).length;
  const isSel=(root,dir)=>sel&&sel.root===root&&sel.dir===dir;
  nodes.push(h('div',{class:'tn'+(!sel?' on':''),onclick:()=>{P.shelfSel=null;Store.saveSoon();renderShelf()}},h('span',{class:'car'}),h('span',{class:'fi',html:svg('shelf')}),h('span',{class:'nm'},'すべての本'),h('span',{class:'c'},total||'')));
  const walk=(n,depth)=>{
    const k=n.root+'\u0001'+n.dir;const kids=[...n.kids.values()].sort((a,b)=>natSort(a.name,b.name));const isC=!!collapsed[k];
    const el=h('div',{class:'tn'+(isSel(n.root,n.dir)?' on':''),title:n.dir?n.dir:n.root,style:`padding-left:${8+depth*14}px`,onclick:()=>{P.shelfSel={root:n.root,dir:n.dir};Store.saveSoon();renderShelf()}},
      h('span',{class:'car',onclick:ev=>{if(!kids.length)return;ev.stopPropagation();collapsed[k]=!isC;Store.saveSoon();renderShelf()}},kids.length?(isC?'▸':'▾'):''),
      h('span',{class:'fi',html:svg('folder')}),h('span',{class:'nm'},n.name),h('span',{class:'c'},n.count||''),
      !n.dir&&isNative?h('span',{class:'ac'},h('button',{title:'本棚から外す（ファイルは消えません）',onclick:ev=>{ev.stopPropagation();P.shelfRoots=shelfRoots().filter(x=>x!==n.root);if(sel&&sel.root===n.root)P.shelfSel=null;Store.save();Shelf.entries=Shelf.entries.filter(e=>e.root!==n.root);renderShelf()}},'✕')):null);
    nodes.push(el);
    if(!isC)for(const c of kids)walk(c,depth+1);
  };
  for(const r of tree.values())walk(r,0);
  $('#shelfTree').replaceChildren(...nodes);
  const miss=Shelf.entries.filter(e=>e.missing);
  $('#shelfFoot').replaceChildren(...miss.map(m=>h('div',{style:'color:#f0a49a'},'⚠ '+m.err)),h('div',{},isNative?'表紙は初回だけ作成してPCに保存します。2回目からはすぐ表示されます。':'Web版では、ページを開くたびにフォルダを選び直す必要があります。'));
  $('#b-rescan').textContent=Shelf.scanning?'読み込み中…':'↻';
  // size
  const size=P.shelfSize||140;$('#shelfSize').value=size;$('#shelfSizeV').textContent=size+'px';
  $('#shelf').style.setProperty('--cs',size+'px');
  if(P.shelfSort)$('#shelfSort').value=P.shelfSort;
  // items
  const q=($('#shelfQ').value||'').trim().toLowerCase();
  const sort=$('#shelfSort').value;
  const books=Store.data.books;
  let ents=Shelf.entries.filter(e=>!e.missing);
  if(sel)ents=ents.filter(e=>e.root===sel.root&&(!sel.dir||e.dir===sel.dir||e.dir.startsWith(sel.dir+'/')));
  if(q)ents=ents.filter(e=>(e.name+' '+e.dir).toLowerCase().includes(q));
  const prog=e=>books[entryKey(e)]?.progress||0;
  if(sort==='unread')ents=ents.filter(e=>!books[entryKey(e)]);
  if(sort==='reading')ents=ents.filter(e=>{const p=prog(e);return books[entryKey(e)]&&p<0.98});
  $('#shelfTitle').textContent=sel?(sel.dir?pbase(sel.dir):pbase(sel.root)||sel.root):'すべての本';
  $('#scnt').textContent=`${ents.length}冊`;
  shelfObs&&shelfObs.disconnect();
  shelfObs=new IntersectionObserver(es=>{for(const en of es)if(en.isIntersecting){shelfObs.unobserve(en.target);loadCover(en.target._e,en.target)}},{root:$('#shelfPane'),rootMargin:'600px'});
  const box=$('#shelf');
  if(!ents.length){
    box.replaceChildren(...shelfWarn(),h('div',{class:'empty'},Shelf.scanning?'フォルダを読み込んでいます…':q?'見つかりませんでした。':!shelfRootsShown().length?'左の「＋ 追加」で本のフォルダを選ぶと、中の本が表紙付きで並びます。':'該当する本がありません。'));
    return;
  }
  const out=[];
  if(sort==='name'){
    const base=sel?sel.dir:'';const groups=new Map();
    for(const e of ents){
      let g=e.dir;if(base)g=g===base?'':g.slice(base.length+1);
      if(!sel&&shelfRootsShown().length>1)g=pbase(e.root)+(g?'/'+g:'');
      if(!groups.has(g))groups.set(g,[]);groups.get(g).push(e);
    }
    for(const g of [...groups.keys()].sort(natSort)){
      if(groups.size>1||g)out.push(h('div',{class:'sgroup'},g||'（このフォルダの直下）'));
      out.push(h('div',{class:'shelf'},groups.get(g).sort((a,b)=>natSort(a.name,b.name)).map(e=>shelfCard(e,shelfObs))));
    }
  }else{
    const key=sort==='recent'||sort==='reading'?(e=>books[entryKey(e)]?.t||0):(e=>e.mtime||0);
    out.push(h('div',{class:'shelf'},ents.sort((a,b)=>key(b)-key(a)).map(e=>shelfCard(e,shelfObs))));
  }
  box.replaceChildren(...shelfWarn(),...out);
}
{let t=0;$('#shelfQ').addEventListener('input',()=>{clearTimeout(t);t=setTimeout(renderShelf,180)})}
$('#shelfSort').addEventListener('change',()=>{Store.data.prefs.shelfSort=$('#shelfSort').value;Store.saveSoon();renderShelf()});
function setShelfSize(v){
  v=clamp(Math.round(v/10)*10,90,280);const P=Store.data.prefs;if(P.shelfSize===v)return;P.shelfSize=v;Store.saveSoon();
  $('#shelf').style.setProperty('--cs',v+'px');$('#shelfSize').value=v;$('#shelfSizeV').textContent=v+'px';
}
$('#shelfSize').addEventListener('input',e=>setShelfSize(+e.target.value));
$('#shelfPane').addEventListener('wheel',e=>{if(!e.ctrlKey)return;e.preventDefault();setShelfSize((Store.data.prefs.shelfSize||140)+(e.deltaY<0?10:-10))},{passive:false});
// web: after picking a folder for the shelf, show the shelf screen
{const o=ACTIONS.shelfAdd;ACTIONS.shelfAdd=async()=>{await o();if(document.body.dataset.view!=='shelf')showView('shelf')}}

/* ---------- bookmarks ---------- */
function renderBmView(){
  const P=Store.data.prefs;const sel=P.bmSel||'all';
  const collapsed=P.collapsed||(P.collapsed={});
  const items=allBookmarks();
  const inFolder=(it,id)=>{const f=it.b.folder&&Folders.get(it.b.folder)?it.b.folder:null;if(id==='all')return true;if(id==='none')return!f;return f===id||(f&&Folders.isInside(f,id))};
  const dropZone=(el,target,label)=>{
    el.addEventListener('dragover',e=>{if(!bmDrag)return;e.preventDefault();el.classList.add('over')});
    el.addEventListener('dragleave',()=>el.classList.remove('over'));
    el.addEventListener('drop',e=>{
      if(!bmDrag)return;e.preventDefault();e.stopPropagation();el.classList.remove('over');const d=bmDrag;bmDrag=null;
      if(d.type==='bm'){d.it.b.folder=target||null;toast(`「${label}」に移動しました`)}
      else if(d.type==='folder'){const f=Folders.get(d.id);if(!f||f.id===target||(target&&Folders.isInside(target,f.id)))return;f.parent=target||null;toast(`「${f.name}」を「${label}」に移動しました`)}
      Store.saveSoon();renderBmView();
    });
  };
  const nav=[];
  const top=(id,name,icon)=>{const el=h('div',{class:'tn'+(sel===id?' on':''),onclick:()=>{P.bmSel=id;Store.saveSoon();renderBmView()}},h('span',{class:'car'}),h('span',{class:'fi',html:svg(icon)}),h('span',{class:'nm'},name),h('span',{class:'c'},items.filter(it=>inFolder(it,id)).length||''));if(id==='none')dropZone(el,null,'未分類');nav.push(el)};
  top('all','すべてのしおり','bmk');top('none','未分類','inbox');
  const walk=(f,depth)=>{
    const kids=Folders.children(f.id);const isC=!!collapsed[f.id];
    const act=(label,title,fn)=>h('button',{title,onclick:async e=>{e.stopPropagation();if(await fn())renderBmView()}},label);
    const el=h('div',{class:'tn'+(sel===f.id?' on':''),draggable:'true',title:Folders.path(f.id),style:`padding-left:${8+depth*14}px`,onclick:()=>{P.bmSel=f.id;Store.saveSoon();renderBmView()}},
      h('span',{class:'car',onclick:e=>{if(!kids.length)return;e.stopPropagation();collapsed[f.id]=!isC;Store.saveSoon();renderBmView()}},kids.length?(isC?'▸':'▾'):''),
      h('span',{class:'fi',html:svg('folder')}),h('span',{class:'nm'},f.name),h('span',{class:'c'},items.filter(it=>inFolder(it,f.id)).length||''),
      h('span',{class:'ac'},act('＋','中にフォルダを作成',()=>createFolder(f.id)),act('✎','名前を変更',()=>renameFolder(f)),act('✕','フォルダを削除',async()=>{const ok=await deleteFolder(f);if(ok&&P.bmSel===f.id)P.bmSel='all';return ok})));
    el.addEventListener('dragstart',e=>{bmDrag={type:'folder',id:f.id};e.dataTransfer.setData('text/plain',f.name);e.dataTransfer.effectAllowed='move'});
    el.addEventListener('dragend',()=>setTimeout(()=>bmDrag=null,0));
    dropZone(el,f.id,f.name);nav.push(el);
    if(!isC)for(const c of kids)walk(c,depth+1);
  };
  for(const f of Folders.children(null))walk(f,0);
  $('#bmTreeNav').replaceChildren(...nav);
  // list
  const q=(homeQuery||'').trim().toLowerCase();
  let list=items.filter(it=>inFolder(it,sel));
  if(q)list=list.filter(it=>[it.b.label,it.b.note,it.b.snippet,it.meta.name].some(s=>(s||'').toLowerCase().includes(q)));
  $('#bmTitle').textContent=sel==='all'?'すべてのしおり':sel==='none'?'未分類':(Folders.get(sel)?Folders.path(sel):'すべてのしおり');
  $('#bcnt').textContent=`${list.length}件`;
  const itemEl=(it,showBook)=>{
    const b=it.b;const fp=Folders.get(b.folder)?Folders.path(b.folder):'';
    const el=h('div',{class:'bm',draggable:'true',onclick:()=>openBookmarkItem(it)},
      h('div',{class:'l'},b.label),showBook?h('div',{class:'bk'},it.meta.name||''):null,
      fp&&sel!==b.folder?h('div',{class:'fp'},'📁 '+fp):null,
      b.snippet?h('div',{class:'s'},b.snippet):null,b.note?h('div',{class:'n'},b.note):null,
      h('div',{class:'a'},h('span',{style:'flex:1;font-size:11px;color:var(--muted);align-self:center'},fmtDate(b.t)),
        h('button',{onclick:async e=>{e.stopPropagation();await editBookmark(b,it.meta)}},'編集'),
        h('button',{class:'danger',onclick:e=>{e.stopPropagation();deleteBookmark(b,it.meta)}},'削除')));
    el.addEventListener('dragstart',e=>{bmDrag={type:'bm',it};e.dataTransfer.setData('text/plain',b.label);e.dataTransfer.effectAllowed='move';el.classList.add('dragging')});
    el.addEventListener('dragend',()=>{el.classList.remove('dragging');setTimeout(()=>bmDrag=null,0)});
    return el;
  };
  const box=$('#bmList');
  if(!list.length){box.replaceChildren(h('div',{class:'empty'},q?'見つかりませんでした。':'このフォルダにしおりはありません。本を読みながら B キーで追加できます。'));return}
  if($('#bmGroup').value==='date'){box.replaceChildren(...list.sort((a,b)=>(b.b.t||0)-(a.b.t||0)).map(it=>itemEl(it,true)));return}
  const groups=new Map();
  for(const it of list){if(!groups.has(it.key))groups.set(it.key,[]);groups.get(it.key).push(it)}
  box.replaceChildren(...[...groups.values()].sort((a,b)=>natSort(a[0].meta.name||'',b[0].meta.name||'')).map(g=>h('div',{class:'bmg'},
    h('div',{class:'gh',title:'この本を開く',onclick:()=>{App.pendingBm=null;if(App.cur&&App.cur.key===g[0].key)showView('reader');else reopenBook(g[0].key,g[0].meta)}},setThumb(h('div',{class:'th0'}),g[0].key,g[0].meta,true),h('b',{},g[0].meta.name||'(無題)'),h('span',{},`${g.length}件`)),
    ...g.sort((a,b)=>posKey(a.b.pos)-posKey(b.b.pos)).map(it=>itemEl(it,false)))));
}
$('#homeQ').addEventListener('input',e=>{homeQuery=e.target.value;renderBmView()});
$('#bmGroup').addEventListener('change',()=>renderBmView());

/* ---------- settings, history, reset ---------- */
ACTIONS.settings=()=>{
  const row=(title,desc,btn)=>h('div',{class:'setrow'},h('div',{},h('b',{},title),h('span',{},desc)),btn);
  const act=(label,fn,cls)=>h('button',{class:cls||null,onclick:()=>{closeModal(null);setTimeout(fn,0)}},label);
  const nBooks=Object.values(Store.data.books).filter(m=>m.t).length;
  const body=h('div',{},
    row('読んだ本の履歴を消去',`「続きを読む」「読書の記録」と読んだ位置を消します（今 ${nBooks}冊）。しおりを残すか選べます`,act('履歴を消去…',()=>ACTIONS.clearHistory())),
    row('データのバックアップ','読書記録・しおり・設定をテキストとしてコピーします',act('データをコピー',()=>exportData())),
    row('データの復元','コピーしておいたテキストから読書記録・しおりを戻します',act('データを復元…',()=>importData())),
    h('details',{class:'danger-zone'},h('summary',{},'詳細設定（初期化）'),
      row('すべてを初期状態に戻す','本棚の登録、読書記録、しおりとフォルダを全部消して、インストール直後の状態にします。本のファイル自体は消えません',act('初期化…',()=>ACTIONS.resetAll(),'danger'))));
  modal({title:'設定',body,wide:true,buttons:[{label:'閉じる',value:null}]});
};
exportData=async function(){
  const d=JSON.parse(JSON.stringify(Store.data));
  if(d.prefs){delete d.prefs.ai;delete d.prefs.tts}
  for(const m of Object.values(d.books)){delete m.thumb;delete m.ai}
  const txt=JSON.stringify(d);
  try{await navigator.clipboard.writeText(txt);toast('読書記録・しおり・設定をコピーしました。メモ帳などに貼り付けて保存してください',4000)}
  catch(e){const ta=h('textarea',{rows:8,readonly:true});ta.value=txt;modal({title:'データ',body:h('div',{class:'form'},h('div',{class:'hint'},'下のテキストをすべて選んでコピーし、保存してください。'),ta),wide:true})}
};
function forgetOpenBook(){
  closeAllTabs();
  bookThumbs.clear();thumbCache.clear();
}
ACTIONS.clearHistory=async()=>{
  const all=Object.entries(Store.data.books);
  const nRead=all.filter(([k,m])=>m.t).length,nMarks=all.reduce((a,[k,m])=>a+(m.bookmarks||[]).length,0);
  const keepBm=h('input',{type:'checkbox'});keepBm.checked=true;
  const body=h('div',{class:'mbody'},
    h('div',{},`次の記録を消します（${nRead}冊）。`),
    h('ul',{class:'setlist'},h('li',{},'ホームの「続きを読む」と「読書の記録」'),h('li',{},'本ごとの読んだ位置・進み具合・表紙の控え'),h('li',{},'本棚の「最近読んだ順」の並びと読了の帯')),
    nMarks?h('label',{class:'chk',style:'margin-top:10px'},keepBm,` しおり（${nMarks}件）は残す`):null,
    h('div',{class:'hint',style:'margin-top:8px'},'本のファイル、本棚に登録したフォルダ、設定は消えません。この操作は元に戻せません。'));
  const ok=await modal({title:'読んだ本の履歴を消去',body,buttons:[{label:'キャンセル',value:null},{label:'消去する',danger:true,value:true}]});
  if(!ok)return;
  forgetOpenBook();
  const keep=nMarks&&keepBm.checked;
  for(const[k,m]of all){
    if(isNative)invoke('thumb_del',{key:'bk'+fnv(k)}).catch(()=>{});
    if(keep&&m.bookmarks&&m.bookmarks.length){
      Store.data.books[k]={name:m.name,type:m.type,bookmarks:m.bookmarks,opts:m.opts||{},path:m.path};
    }else delete Store.data.books[k];
  }
  if(!keep){Store.data.folders=Store.data.folders||[]}
  Store.save();showView('home');
  toast(keep?'履歴を消去しました（しおりは残しています）':'履歴としおりを消去しました',3500);
};
ACTIONS.resetAll=async()=>{
  const inp=h('input',{type:'text',placeholder:'ここに「初期化」と入力',autocomplete:'off'});
  const body=h('div',{class:'mbody'},
    h('div',{},'次のものをすべて消して、インストール直後の状態に戻します。'),
    h('ul',{class:'setlist'},h('li',{},'本棚に登録したフォルダと、表紙の控え'),h('li',{},'読書記録・読んだ位置'),h('li',{},'しおりとしおりのフォルダ'),h('li',{},'本に書き込んだ付箋と手書きのメモ'),h('li',{},'表示の設定（文字サイズ・背景色・表紙サイズなど）')),
    h('div',{class:'hint',style:'margin:8px 0'},'本のファイル自体は消えません。この操作は元に戻せません。必要なら先に「データをコピー」で控えを取ってください。'),
    h('label',{style:'display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--muted)'},'確認のため「初期化」と入力してください',inp));
  const p=modal({title:'すべてを初期状態に戻す',body,buttons:[{label:'キャンセル',value:null},{label:'初期化する',danger:true,value:()=>inp.value.trim()==='初期化'?true:(toast('「初期化」と入力してください'),false)}]});
  const btn=$('#modal .mbtns .danger');if(btn){btn.classList.add('dangerbtn');btn.disabled=true;inp.addEventListener('input',()=>{btn.disabled=inp.value.trim()!=='初期化'})}
  if(!await p)return;
  busy('初期化しています…');
  try{
    forgetOpenBook();
    if(isNative)await invoke('thumbs_clear',{prefix:''}).catch(()=>{});
    if(isNative)await invoke('notes_clear').catch(()=>{});else try{for(const k of Object.keys(localStorage))if(k.startsWith('bv-notes-'))localStorage.removeItem(k)}catch(e){}
    if(typeof AN!=='undefined'){AN.data.clear();AN.undo.clear();AN.redo.clear();for(const t of AN.saveT.values())clearTimeout(t);AN.saveT.clear()}
    Store.data={books:{},prefs:{},folders:[]};
    Shelf.entries=[];Shelf.web=false;
    try{localStorage.removeItem('bookview-data')}catch(e){}
    await Store.save();
  }finally{busy(false)}
  location.reload();
};

/* remember a small cover for the home screen */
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
{
  const orig=startReader;
  startReader=async function(o){
    const r=await orig(o);
    const c=App.cur;
    if(c&&!c.meta.thumb&&!c.meta.hasThumb)makeBookThumb(c).catch(()=>{});
    return r;
  };
}

/* ========== boot ========== */
(async()=>{
  if(isNative){
    try{const s=await invoke('store_load');if(s){const d=JSON.parse(s);Store.data={books:d.books||{},prefs:d.prefs||{},folders:d.folders||[]}}}catch(e){console.warn(e)}
    syncInit();
    document.body.classList.add('native');
    for(const[k,m]of Object.entries(Store.data.books))if(m.thumb&&m.thumb.startsWith('data:')){const b64=m.thumb.split(',')[1];delete m.thumb;m.hasThumb=true;invoke('thumb_put',{key:'bk'+fnv(k),b64}).catch(()=>{})}
    Store.saveSoon();
  }
  if(Store.data.prefs.shelfSort)$('#shelfSort').value=Store.data.prefs.shelfSort;
  try{showView('home')}catch(e){console.error(e);reportError(e)}
  if(isNative){
    scanShelf();
    await tabsBoot();
    if(MyLabel==='main')try{const files=await invoke('initial_files');if(files&&files.length)openPath(files[0])}catch(e){}
    try{TAURI.event.listen('open-files',ev=>{const p=ev.payload||{};if(p._to!==MyLabel)return;const f=p.files;if(f&&f.length)openPath(f[0])})}catch(e){}
  }
})();
