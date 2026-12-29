'use strict';
/* Home / Shelf (PC folders + Smart folders + Multi-select + File Move/Delete) / Settings */

const relTime=t=>{if(!t)return'';const d=(Date.now()-t)/1000;if(d<3600)return`${Math.max(1,Math.round(d/60))}分前`;if(d<86400)return`${Math.round(d/3600)}時間前`;if(d<86400*7)return`${Math.round(d/86400)}日前`;return fmtDate(t).split(' ')[0]};
const thumbCache=new Map();
const bookThumbs=new Map();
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

function joinDirPath(root,dir){
  if(!dir)return root;
  const sep=root.includes('\\')?'\\':'/';
  const r=root.endsWith('\\')||root.endsWith('/')?root.slice(0,-1):root;
  return r+sep+dir.split('/').join(sep);
}

/* ---------- home ---------- */
let homeObs=null;
function openBookAt(key,m,pos){
  if(App.cur&&App.cur.key===key){
    showView('reader');
    if(pos!=null){
      const r=App.cur.reader;
      if(typeof pos==='number'&&r.kind==='pages')r.goto(pos);
      else if(pos&&typeof pos==='object'&&r.kind==='reflow')r.load(clamp(pos.c,0,r.chap.length-1),{f:pos.f||0});
    }
    return;
  }
  App.pendingBm=pos!=null?{key,pos}:null;
  const se=Shelf.entries.find(e=>!e.missing&&entryKey(e)===key);
  if(se)openEntry(se);else reopenBook(key,m);
}
function renderHome(){
  const allEntries=Object.entries(Store.data.books);
  const books=allEntries.filter(([k,m])=>m&&m.t).sort((a,b)=>(b[1].t||0)-(a[1].t||0));
  const pins=allEntries.filter(([k,m])=>m&&(m.pin||m.fav)).sort((a,b)=>((b[1].pin||b[1].fav)||0)-((a[1].pin||a[1].fav)||0));
  const noted=allEntries.filter(([k,m])=>m&&m.lastNote&&m.lastNote.t).sort((a,b)=>(b[1].lastNote.t||0)-(a[1].lastNote.t||0));
  const shelfByKey=new Map();
  for(const e of Shelf.entries)if(!e.missing)shelfByKey.set(entryKey(e),e);
  homeObs&&homeObs.disconnect();
  homeObs=new IntersectionObserver(es=>{for(const en of es)if(en.isIntersecting){homeObs.unobserve(en.target);loadCover(en.target._e,en.target)}},{root:$('#home'),rootMargin:'200px'});

  $('#drop').hidden=books.length>0||pins.length>0;

  // 1. pinned books
  const pinBox=$('#homeFav');
  if(!pins.length){
    pinBox.replaceChildren(h('div',{class:'empty'},'ピン留めはまだありません。本棚の表紙や、開いている本のタブの 📌 からホームに固定できます。'));
  }else{
    pinBox.replaceChildren(...pins.slice(0,12).map(([key,m])=>{
      const pr=Math.round((m.progress||0)*100);
      const se=shelfByKey.get(key);
      let cv;
      if(se){
        cv=h('div',{class:'cv'},h('span',{},'…'),h('span',{class:'kd'},se.kind==='images'?`画像 ${se.count}`:(KIND_LABEL[se.kind]||se.kind)),m.t?h('div',{class:'pr'},h('i',{style:`width:${pr}%`})):null);
        cv._e=se;homeObs.observe(cv);
      }else{
        cv=h('div',{class:'cv'},setThumb(h('img',{alt:'',draggable:'false'}),key,m),h('span',{class:'kd'},m.type||''),m.t?h('div',{class:'pr'},h('i',{style:`width:${pr}%`})):null);
      }
      return h('div',{class:'book',title:m.name,onclick:()=>openBookAt(key,m,null)},
        cv,h('div',{class:'bt'},m.name||'(無題)'),h('div',{class:'meta2'},m.t?`${pr}%・${relTime(m.t)}`:`📌 ${relTime(m.pin||m.fav)}`));
    }));
  }

  // 2. continue reading
  const cont=$('#continue');
  if(!books.length)cont.replaceChildren(h('div',{class:'empty'},'まだありません。本を開くとここに表示され、次は続きから読めます。'));
  else cont.replaceChildren(...books.slice(0,6).map(([key,m])=>{
    const pr=Math.round((m.progress||0)*100);
    return h('div',{class:'book',title:m.name,onclick:()=>openBookAt(key,m,null)},
      h('div',{class:'cv'},setThumb(h('img',{alt:'',draggable:'false'}),key,m),h('span',{class:'kd'},m.type||''),h('div',{class:'pr'},h('i',{style:`width:${pr}%`}))),
      h('div',{class:'bt'},m.name||'(無題)'),h('div',{class:'meta2'},`${pr}%・${relTime(m.t)}`));
  }));

  // 3. recent memos & red-sheets
  const notesBox=$('#homeNotes');
  if(!noted.length){
    notesBox.replaceChildren(h('div',{class:'empty'},'メモや暗記シートはまだありません。本を読みながら右パネルでメモを書くか、H キーで暗記シートを貼るとここに表示されます。'));
  }else{
    notesBox.replaceChildren(...noted.slice(0,6).map(([key,m])=>{
      const ln=m.lastNote;
      return h('div',{class:'mk',title:`${m.name||'(無題)'}（${ln.label}）を開く`,onclick:()=>openBookAt(key,m,ln.pos)},
        setThumb(h('div',{class:'th0'}),key,m,true),
        h('div',{class:'tx'},
          h('b',{},m.name||'(無題)'),
          h('div',{class:'tags'},
            h('span',{},ln.label),
            ln.memo?h('span',{class:'tag memo'},'メモ'):null,
            ln.nh?h('span',{class:'tag hide'},`暗記 ${ln.nh}`):null,
            h('span',{style:'margin-left:auto;font-size:11px;color:var(--muted)'},relTime(ln.t))),
          ln.memo?h('span',{},ln.memo):null));
    }));
  }
}

/* ---------- UI themes ---------- */
const UI_THEMES={
  dark: {name:'ダーク', color:'#1a1a1d'},
  light:{name:'ライト', color:'#f4f4f6'},
  sepia:{name:'セピア', color:'#f3ead8'},
  slate:{name:'スレート', color:'#1b232e'},
};
function applyUiTheme(){
  const t=Store.data.prefs.uiTheme;
  if(t&&UI_THEMES[t]&&t!=='dark')document.body.dataset.uiTheme=t;
  else delete document.body.dataset.uiTheme;
}

/* ---------- Pin & Smart Folders (independent of Pin) ---------- */
function getSmartFolders(m){
  if(!m)return[];
  if(!Array.isArray(m.favFolders)){
    m.favFolders=(m.favFolder&&Folders.get(m.favFolder))?[m.favFolder]:[];
    delete m.favFolder;
  }
  return m.favFolders.filter(id=>Folders.get(id));
}
function ensureBookMeta(key,info){
  const books=Store.data.books;
  let m=books[key];
  if(!m)m=books[key]={name:(info&&info.name)||'(無題)',type:(info&&info.type)||'',path:(info&&info.path)||'',opts:{}};
  else if(info){if(!m.name&&info.name)m.name=info.name;if(!m.type&&info.type)m.type=info.type;if(!m.path&&info.path)m.path=info.path}
  return m;
}
function togglePin(key,info,force,silent){
  const books=Store.data.books;
  let m=books[key];
  const was=!!(m&&(m.pin||m.fav));
  const next=typeof force==='boolean'?force:!was;
  if(!next){
    if(m){delete m.pin;delete m.fav;Store.saveSoon([key])}
    if(!silent)toast('ピン留めを外しました',1400);
  }else{
    m=ensureBookMeta(key,info);
    m.pin=Date.now();delete m.fav;
    Store.saveSoon([key]);
    if(!silent)toast('📌 ホームにピン留めしました',1400);
  }
  if(!silent){
    window.renderTabs&&renderTabs();
    const v=document.body.dataset.view;
    if(v==='shelf')renderShelf();
    else if(v==='home')renderHome();
  }
  return next;
}
function setBookSmartFolder(key,folderId,on,info,silent){
  const m=ensureBookMeta(key,info);
  const cur=getSmartFolders(m);
  if(on){
    if(!cur.includes(folderId))cur.push(folderId);
    m.favFolders=cur;
  }else{
    m.favFolders=cur.filter(id=>id!==folderId);
  }
  Store.saveSoon([key]);
  if(!silent){
    const v=document.body.dataset.view;
    if(v==='shelf')renderShelf();
  }
}
window.togglePin=togglePin;
window.toggleFavorite=togglePin;

/* ---------- Physical File Move & Delete (Native) ---------- */
function closeTabsForKeys(keys){
  const set=new Set(keys);
  for(const t of App.tabs.slice()){
    if(set.has(t.key))closeTabUI(t);
  }
}

async function moveBooksToDir(items,destDir,destLabel){
  if(!isNative)return toast('ファイルの移動はデスクトップアプリ版で利用できます',2500);
  const targets=items.filter(it=>it&&it.path);
  if(!targets.length)return toast('移動できるファイルが見つかりません',2000);
  const names=targets.slice(0,6).map(x=>x.name||pbase(x.path));
  const body=h('div',{class:'mbody'},
    h('div',{},`${targets.length}冊のファイルを「${destLabel||destDir}」へ移動しますか？`),
    h('ul',{class:'setlist'},...names.map(n=>h('li',{},n)),targets.length>6?h('li',{},`…ほか ${targets.length-6}冊`):null),
    h('div',{class:'hint',style:'margin-top:8px'},'PC上の実ファイルを移動します。メモ・暗記シート・仮想フォルダ・ピン留めはそのまま引き継がれます。'));
  const ok=await modal({title:'ファイルを別のフォルダへ移動',body,buttons:[{label:'キャンセル',value:null},{label:'移動する',primary:true,value:true}]});
  if(!ok)return;

  closeTabsForKeys(targets.map(x=>x.key));
  busy(`ファイルを移動しています（${targets.length}冊）…`);
  let moved=0;const errs=[];
  try{
    for(const it of targets){
      try{
        const newPath=await invoke('move_file',{src:it.path,destDir});
        const m=Store.data.books[it.key];
        if(m){m.path=newPath;Store.saveSoon([it.key])}
        moved++;
      }catch(e){errs.push(`${it.name||pbase(it.path)}: ${e}`)}
    }
    if(moved>0){
      SEL_KEYS.clear();SEL_ANCHOR=null;
      await scanShelf();
    }
  }finally{busy(false)}
  if(errs.length){
    toast(`${moved}冊を移動しました（${errs.length}件失敗）`,3500);
    console.warn('move_file errors:',errs);
  }else if(moved>0){
    toast(`${moved}冊を「${destLabel||pbase(destDir)}」へ移動しました`,2500);
  }
}

async function promptMoveBooks(items){
  if(!isNative)return toast('ファイルの移動はデスクトップアプリ版で利用できます',2500);
  const dirs=[];
  const walk=(n,depth)=>{
    const full=joinDirPath(n.root,n.dir);
    dirs.push({full,label:(depth?`${'　'.repeat(depth)}└ `:'')+n.name,short:n.dir?`${pbase(n.root)}/${n.dir}`:(pbase(n.root)||n.root)});
    for(const c of [...n.kids.values()].sort((a,b)=>natSort(a.name,b.name)))walk(c,depth+1);
  };
  for(const r of shelfTree().values())walk(r,0);
  const sel=h('select',{style:'width:100%;padding:7px 9px;border-radius:7px;background:var(--panel2);border:1px solid var(--line);color:var(--ink)'},
    ...dirs.map(d=>h('option',{value:d.full},d.label)));
  const body=h('div',{class:'mbody'},
    h('div',{},`${items.length}冊の移動先フォルダを選んでください。`),
    dirs.length?sel:h('div',{class:'hint'},'登録フォルダがありません。下の「PCからフォルダを選ぶ…」を使ってください。'));
  const choice=await modal({title:'移動先フォルダを選択',body,buttons:[
    {label:'キャンセル',value:null},
    {label:'PCからフォルダを選ぶ…',value:'pick'},
    ...(dirs.length?[{label:'ここへ移動',primary:true,value:()=>sel.value}]:[]),
  ]});
  if(!choice)return;
  let dest=choice;
  if(choice==='pick'){
    dest=await invoke('pick_folder').catch(()=>null);
    if(!dest)return;
  }
  const found=dirs.find(d=>d.full===dest);
  await moveBooksToDir(items,dest,found?found.short:pbase(dest)||dest);
}

async function deleteBooksFromDisk(items){
  if(!isNative)return toast('ファイルの削除はデスクトップアプリ版で利用できます',2500);
  const targets=items.filter(it=>it&&it.path);
  if(!targets.length)return toast('削除できるファイルが見つかりません',2000);
  const names=targets.slice(0,6).map(x=>x.name||pbase(x.path));
  const body=h('div',{class:'mbody'},
    h('div',{},`${targets.length}冊のファイルを Windows のゴミ箱へ移動しますか？`),
    h('ul',{class:'setlist'},...names.map(n=>h('li',{},n)),targets.length>6?h('li',{},`…ほか ${targets.length-6}冊`):null),
    h('div',{class:'hint',style:'margin-top:8px'},'※ PC上の実ファイルがゴミ箱へ移動されます（必要に応じてWindowsのゴミ箱から復元できます）。'));
  const ok=await modal({title:'ファイルをゴミ箱へ削除',body,buttons:[{label:'キャンセル',value:null},{label:'ゴミ箱へ移動',danger:true,value:true}]});
  if(!ok)return;

  closeTabsForKeys(targets.map(x=>x.key));
  busy(`ファイルを削除しています（${targets.length}冊）…`);
  let deleted=0;const errs=[];
  const delPaths=new Set();
  try{
    for(const it of targets){
      try{
        await invoke('delete_path',{path:it.path});
        delPaths.add(it.path);
        deleted++;
      }catch(e){errs.push(`${it.name||pbase(it.path)}: ${e}`)}
    }
    if(deleted>0){
      Shelf.entries=Shelf.entries.filter(e=>!delPaths.has(e.path));
      SEL_KEYS.clear();SEL_ANCHOR=null;
      renderShelf();
    }
  }finally{busy(false)}
  if(errs.length){
    toast(`${deleted}冊を削除しました（${errs.length}件失敗）`,3500);
    console.warn('delete_path errors:',errs);
  }else if(deleted>0){
    toast(`${deleted}冊をゴミ箱へ移動しました`,2500);
  }
}

/* ---------- Detail Panel (Single & Multi-select) ---------- */
const SEL_KEYS=new Set();
let SEL_ANCHOR=null;
let CUR_SHELF_ITEMS=[];

function wireDetailResize(rzId,panelId){
  const rz=$(rzId),el=$(panelId);if(!rz||!el)return;
  const w=Store.data.prefs.detailWidth;if(w)el.style.width=w+'px';
  let st=null;
  rz.addEventListener('pointerdown',e=>{st={x:e.clientX,w:el.offsetWidth};rz.setPointerCapture(e.pointerId)});
  rz.addEventListener('pointermove',e=>{
    if(!st)return;
    const nw=clamp(st.w-(e.clientX-st.x),220,Math.min(560,innerWidth-360));
    el.style.width=nw+'px';
  });
  rz.addEventListener('pointerup',()=>{if(!st)return;st=null;Store.data.prefs.detailWidth=el.offsetWidth;Store.saveSoon()});
}

function updateShelfSelectionUI(){
  const grid=$('#shelf');
  if(grid)grid.querySelectorAll('.book').forEach(el=>el.classList.toggle('sel',SEL_KEYS.has(el.dataset.key)));
  const selList=CUR_SHELF_ITEMS.filter(x=>SEL_KEYS.has(x.key));
  if(selList.length>1)renderMultiDetailPane(selList);
  else renderDetailPane(selList[0]||null);
}

function renderDetailPane(item){
  const pane=$('#shelfDetail');if(!pane)return;
  if(!item){
    pane.replaceChildren(h('div',{class:'dempty'},
      '本をクリックして選択すると、',h('br'),'ここにメモ・感想や仮想フォルダ設定が表示されます。',h('br'),h('br'),
      'ダブルクリックで開く ／ Shift・Ctrlクリックで複数選択 ／ 左ツリーへドラッグで分類・移動できます。'));
    return;
  }
  const key=item.key,info=item.info,se=item.se||Shelf.entries.find(e=>!e.missing&&entryKey(e)===key);
  const m=Store.data.books[key];
  const isPin=!!(m&&(m.pin||m.fav));
  const pr=m&&m.t?Math.round((m.progress||0)*100):null;
  const title=(m&&m.name)||(info&&info.name)||'(無題)';
  const type=(m&&m.type)||(info&&info.type)||'';
  const filePath=(se&&se.path)||(m&&m.path)||(info&&info.path)||'';
  const openFn=()=>{App.pendingBm=null;if(App.cur&&App.cur.key===key)showView('reader');else if(se)openEntry(se);else if(m)reopenBook(key,m)};

  const cv=h('div',{class:'dcv'},h('span',{},'…'));
  if(se)loadCover(se,cv);
  else if(m)cv.replaceChildren(setThumb(h('img',{alt:'',draggable:'false'}),key,m));

  const pinBtn=h('button',{class:isPin?'on':null,onclick:()=>{togglePin(key,info)}},
    h('span',{style:'display:inline-flex',html:svg(isPin?'pinon':'pin')}),isPin?'ピン留め済':'ピン留め');

  const folders=Folders.list().slice().sort((a,b)=>natSort(Folders.path(a.id),Folders.path(b.id)));
  const curFolders=new Set(getSmartFolders(m));
  const tagList=h('div',{class:'dtags'},
    folders.length
      ?folders.map(f=>{
        const cb=h('input',{type:'checkbox'});cb.checked=curFolders.has(f.id);
        cb.addEventListener('change',()=>{setBookSmartFolder(key,f.id,cb.checked,info)});
        return h('label',{title:Folders.path(f.id)},cb,h('span',{},Folders.path(f.id)));
      })
      :[h('div',{class:'hint',style:'padding:2px'},'仮想フォルダがありません。「＋ 作成」で作ると、1冊の本を複数ジャンルへ分類できます。')]);

  const ta=h('textarea',{class:'dmemo',placeholder:'この本のメモや感想を自由に書けます（自動保存）','aria-label':'この本のメモ・感想'});
  ta.value=(m&&m.bookMemo)||'';
  ta.addEventListener('input',()=>{
    const bm=ensureBookMeta(key,info);
    bm.bookMemo=ta.value;
    Store.saveSoon([key]);
  });
  ta.addEventListener('keydown',e=>{e.stopPropagation()});

  const isZipFile=isNative&&filePath&&['zip','cbz'].includes(extOf(filePath));
  const fileActs=isNative&&filePath?h('div',{class:'dacts'},
    isZipFile?h('button',{title:'Bandizipなどの解凍アプリで開く',onclick:async()=>{
      try{const appName=await invoke('open_with_archiver',{path:filePath});toast(`${appName} で開きました`,2200)}
      catch(e){toast('解凍アプリで開けませんでした: '+e,3000)}
    }},'解凍アプリで開く'):null,
    h('button',{onclick:()=>promptMoveBooks([{key,path:filePath,name:title}])},'フォルダへ移動…'),
    h('button',{class:'danger',onclick:()=>deleteBooksFromDisk([{key,path:filePath,name:title}])},'ゴミ箱へ削除')):null;

  pane.replaceChildren(
    h('div',{class:'dtop'},cv,h('div',{class:'dinfo'},
      h('div',{class:'dtitle'},title),
      h('div',{class:'dmeta'},[type,pr!=null?`${pr}% 読了`:'未読'].filter(Boolean).join(' ・ ')))),
    h('div',{class:'dacts'},
      h('button',{class:'primary',onclick:openFn},'本を開く'),
      pinBtn),
    fileActs,
    h('div',{class:'dsec'},
      h('h3',{},h('span',{},'仮想フォルダ（複数選択可）'),h('button',{onclick:async()=>{if(await createFolder(null))renderShelf()}},'＋ 作成')),
      tagList),
    h('div',{class:'dsec grow'},
      h('h3',{},h('span',{},'この本のメモ・感想'),h('span',{style:'font-weight:400;font-size:11px'},'自動保存')),
      ta));
}

function renderMultiDetailPane(items){
  const pane=$('#shelfDetail');if(!pane)return;
  const count=items.length;
  const allPinned=items.every(x=>{const m=Store.data.books[x.key];return !!(m&&(m.pin||m.fav))});
  const fileTargets=items.map(x=>({key:x.key,path:(x.se&&x.se.path)||(Store.data.books[x.key]&&Store.data.books[x.key].path)||'',name:x.info.name})).filter(x=>x.path);

  const folders=Folders.list().slice().sort((a,b)=>natSort(Folders.path(a.id),Folders.path(b.id)));
  const tagList=h('div',{class:'dtags'},
    folders.length
      ?folders.map(f=>{
        const inCnt=items.filter(x=>getSmartFolders(Store.data.books[x.key]).includes(f.id)).length;
        const cb=h('input',{type:'checkbox'});
        cb.checked=inCnt===count;
        cb.indeterminate=inCnt>0&&inCnt<count;
        cb.addEventListener('change',()=>{
          const on=cb.checked;
          for(const x of items)setBookSmartFolder(x.key,f.id,on,x.info,true);
          toast(on?`「${f.name}」に ${count}冊を追加しました`:`「${f.name}」から ${count}冊を外しました`,1800);
          renderShelf();
        });
        return h('label',{title:Folders.path(f.id)},cb,h('span',{style:'flex:1'},Folders.path(f.id)),h('span',{style:'font-size:11px;color:var(--muted)'},`${inCnt}/${count}`));
      })
      :[h('div',{class:'hint',style:'padding:2px'},'仮想フォルダがありません。「＋ 作成」で作ってまとめて分類できます。')]);

  pane.replaceChildren(
    h('div',{style:'display:flex;align-items:center;justify-content:space-between;gap:8px'},
      h('div',{class:'dtitle'},`${count}冊を選択中`),
      h('button',{onclick:()=>{SEL_KEYS.clear();SEL_ANCHOR=null;updateShelfSelectionUI()}},'選択解除')),
    h('div',{class:'hint'},'左の仮想フォルダへドラッグすると一括分類、PCフォルダへドラッグすると実ファイルを一括移動できます。'),
    h('div',{class:'dacts'},
      h('button',{class:allPinned?'on':null,onclick:()=>{
        const next=!allPinned;
        for(const x of items)togglePin(x.key,x.info,next,true);
        window.renderTabs&&renderTabs();
        toast(next?`📌 ${count}冊をピン留めしました`:`${count}冊のピン留めを外しました`,1800);
        renderShelf();
      }},allPinned?'📌 まとめてピン留め解除':'📌 まとめてピン留め')),
    isNative&&fileTargets.length?h('div',{class:'dacts'},
      h('button',{onclick:()=>promptMoveBooks(fileTargets)},`${fileTargets.length}冊をフォルダへ移動…`),
      h('button',{class:'danger',onclick:()=>deleteBooksFromDisk(fileTargets)},`${fileTargets.length}冊をゴミ箱へ削除`)):null,
    h('div',{class:'dsec'},
      h('h3',{},h('span',{},'仮想フォルダ（一括分類）'),h('button',{onclick:async()=>{
        const f=await createFolder(null);
        if(f){
          for(const x of items)setBookSmartFolder(x.key,f.id,true,x.info,true);
          toast(`「${f.name}」を作成し ${count}冊を追加しました`,1800);
          renderShelf();
        }
      }},'＋ 作成')),
      tagList));
}

/* ---------- shelf (PC folders + Smart folders + Multi-select + Drag & Drop) ---------- */
let shelfDrag=null;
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
function shelfWarn(){
  const miss=Shelf.entries.filter(e=>e.missing);if(!miss.length)return[];
  return[h('div',{class:'shelfwarn'},h('div',{},...miss.map(m=>h('div',{},'⚠ '+(m.err||'フォルダを読み込めませんでした')))),
    h('div',{class:'hint'},Shelf.entries.some(e=>e.cached)?'前回読み込んだときの一覧を表示しています。':'ドライブがつながっているか、フォルダの場所が変わっていないか確認してください。'),
    h('button',{onclick:()=>scanShelf()},'もう一度読み込む'))];
}

function getAllShelfMerged(){
  const byKey=new Map();
  for(const e of Shelf.entries){
    if(e.missing)continue;
    const key=entryKey(e);
    const info={name:e.kind==='images'?e.name:stripExt(e.name),type:e.kind==='images'?'フォルダ':(KIND_LABEL[e.kind]||e.kind),path:e.path||''};
    byKey.set(key,{key,info,se:e,meta:Store.data.books[key]||null});
  }
  // Include pinned or smart-folder books even if outside scanned roots
  for(const[key,m]of Object.entries(Store.data.books)){
    if(!m||byKey.has(key))continue;
    if(m.pin||m.fav||getSmartFolders(m).length){
      byKey.set(key,{key,info:{name:m.name||'(無題)',type:m.type||'',path:m.path||''},se:null,meta:m});
    }
  }
  return [...byKey.values()];
}

function makeShelfCard(item,idx,obs){
  const {key,info,se}=item;
  const m=Store.data.books[key];
  const pr=m?Math.round((m.progress||0)*100):0;
  const isPin=!!(m&&(m.pin||m.fav));
  const pinB=h('button',{class:'favbtn'+(isPin?' on':''),title:isPin?'ピン留めを外す':'ホームにピン留め',html:svg(isPin?'pinon':'pin'),onclick:ev=>{
    ev.stopPropagation();
    togglePin(key,info);
  }});
  let cv;
  if(se){
    cv=h('div',{class:'cv'},h('span',{},'…'),h('span',{class:'kd'},se.kind==='images'?`画像 ${se.count}`:(KIND_LABEL[se.kind]||se.kind)),pinB,m&&m.t?h('div',{class:'pr'},h('i',{style:`width:${pr}%`})):null);
    cv._e=se;obs.observe(cv);
  }else{
    cv=h('div',{class:'cv'},setThumb(h('img',{alt:'',draggable:'false'}),key,m||info),h('span',{class:'kd'},info.type||''),pinB,m&&m.t?h('div',{class:'pr'},h('i',{style:`width:${pr}%`})):null);
  }
  const sel=SEL_KEYS.has(key);
  const tip=((se&&se.dir)?se.dir+'/':'')+(se?se.name:info.name)+(m&&m.t?`\n${pr}% 読了`:'')+'\nクリックで選択（Shift/Ctrlで複数選択）・ダブルクリックで開く';
  const card=h('div',{class:'book'+(sel?' sel':''),'data-key':key,'data-path':(se&&se.path)||info.path||'',draggable:'true',title:tip,
    onclick:ev=>{
      if(ev.shiftKey&&SEL_ANCHOR){
        const aIdx=CUR_SHELF_ITEMS.findIndex(x=>x.key===SEL_ANCHOR);
        if(aIdx>=0){
          if(!ev.ctrlKey&&!ev.metaKey)SEL_KEYS.clear();
          const lo=Math.min(aIdx,idx),hi=Math.max(aIdx,idx);
          for(let k=lo;k<=hi;k++)SEL_KEYS.add(CUR_SHELF_ITEMS[k].key);
        }else{SEL_KEYS.clear();SEL_KEYS.add(key);SEL_ANCHOR=key}
      }else if(ev.ctrlKey||ev.metaKey){
        if(SEL_KEYS.has(key))SEL_KEYS.delete(key);else SEL_KEYS.add(key);
        SEL_ANCHOR=key;
      }else{
        SEL_KEYS.clear();SEL_KEYS.add(key);SEL_ANCHOR=key;
      }
      updateShelfSelectionUI();
    },
    ondblclick:()=>{App.pendingBm=null;if(App.cur&&App.cur.key===key)showView('reader');else if(se)openEntry(se);else if(m)reopenBook(key,m)}},cv,h('div',{class:'bt'},info.name));

  card.addEventListener('dragstart',e=>{
    const items=SEL_KEYS.has(key)&&SEL_KEYS.size>1
      ?CUR_SHELF_ITEMS.filter(x=>SEL_KEYS.has(x.key))
      :[item];
    shelfDrag={type:'books',items};
    e.dataTransfer.setData('text/plain',items.length>1?`${items.length}冊`:info.name);
    e.dataTransfer.effectAllowed='copyMove';
    card.classList.add('dragging');
  });
  card.addEventListener('dragend',()=>{card.classList.remove('dragging');setTimeout(()=>shelfDrag=null,0)});
  return card;
}

function renderShelf(){
  const P=Store.data.prefs;
  const sel=P.shelfSel||null; // null | {kind:'pinned'} | {kind:'unfiled'} | {kind:'smart',id} | {root,dir}
  const collapsed=P.shelfCollapsed||(P.shelfCollapsed={});
  const sfCollapsed=P.collapsed||(P.collapsed={});
  const allMerged=getAllShelfMerged();

  const isPcSel=(root,dir)=>sel&&!sel.kind&&sel.root===root&&sel.dir===dir;
  const isKindSel=(k)=>sel&&sel.kind===k;
  const isSmartSel=(id)=>sel&&sel.kind==='smart'&&sel.id===id;
  const inSmart=(it,id)=>{
    const fs=getSmartFolders(Store.data.books[it.key]);
    return fs.some(f=>f===id||Folders.isInside(f,id));
  };

  // ---- Build Left Tree: All, Pinned, PC Folders, Smart Folders ----
  const nodes=[];
  const pinCnt=allMerged.filter(x=>{const m=Store.data.books[x.key];return !!(m&&(m.pin||m.fav))}).length;
  const unfiledCnt=allMerged.filter(x=>!getSmartFolders(Store.data.books[x.key]).length).length;

  nodes.push(h('div',{class:'tn'+(!sel?' on':''),onclick:()=>{P.shelfSel=null;Store.saveSoon();renderShelf()}},
    h('span',{class:'car'}),h('span',{class:'fi',html:svg('shelf')}),h('span',{class:'nm'},'すべての本'),h('span',{class:'c'},allMerged.length||'')));

  nodes.push(h('div',{class:'tn'+(isKindSel('pinned')?' on':''),onclick:()=>{P.shelfSel={kind:'pinned'};Store.saveSoon();renderShelf()}},
    h('span',{class:'car'}),h('span',{class:'fi',html:svg('pinon')}),h('span',{class:'nm'},'ピン留め'),h('span',{class:'c'},pinCnt||'')));

  // Section 1: PC Folders (drop = move physical files!)
  nodes.push(h('div',{class:'tsec'},h('span',{},'登録フォルダ（ドロップで実移動）'),h('button',{title:'PCフォルダを追加',onclick:()=>ACTIONS.shelfAdd()},'＋')));
  const tree=shelfTree();
  const wirePcDrop=(el,destDir,destLabel)=>{
    if(!isNative)return;
    const normD=p=>String(p||'').replace(/[\\/]+$/,'').replace(/\\/g,'/').toLowerCase();
    const isMovable=()=>shelfDrag&&shelfDrag.type==='books'&&shelfDrag.items.some(x=>{
      const fp=(x.se&&x.se.path)||x.info.path||'';
      if(!fp)return false;
      const curDir=fp.slice(0,Math.max(fp.lastIndexOf('\\'),fp.lastIndexOf('/')));
      return normD(curDir)!==normD(destDir);
    });
    el.addEventListener('dragover',e=>{if(!isMovable())return;e.preventDefault();el.classList.add('over')});
    el.addEventListener('dragleave',e=>{if(e.relatedTarget&&el.contains(e.relatedTarget))return;el.classList.remove('over')});
    el.addEventListener('drop',e=>{
      if(!isMovable())return;
      e.preventDefault();e.stopPropagation();el.classList.remove('over');
      const items=shelfDrag.items;shelfDrag=null;
      const targets=items.map(x=>({key:x.key,path:(x.se&&x.se.path)||x.info.path||'',name:x.info.name})).filter(x=>{
        if(!x.path)return false;
        const curDir=x.path.slice(0,Math.max(x.path.lastIndexOf('\\'),x.path.lastIndexOf('/')));
        return normD(curDir)!==normD(destDir);
      });
      if(targets.length)moveBooksToDir(targets,destDir,destLabel);
    });
  };
  const walkPc=(n,depth)=>{
    const k=n.root+'\u0001'+n.dir;const kids=[...n.kids.values()].sort((a,b)=>natSort(a.name,b.name));const isC=!!collapsed[k];
    const fullDir=joinDirPath(n.root,n.dir);
    const el=h('div',{class:'tn'+(isPcSel(n.root,n.dir)?' on':''),title:fullDir,style:`padding-left:${8+depth*14}px`,onclick:()=>{P.shelfSel={root:n.root,dir:n.dir};Store.saveSoon();renderShelf()}},
      h('span',{class:'car',onclick:ev=>{if(!kids.length)return;ev.stopPropagation();collapsed[k]=!isC;Store.saveSoon();renderShelf()}},kids.length?(isC?'▸':'▾'):''),
      h('span',{class:'fi',html:svg('folder')}),h('span',{class:'nm'},n.name),h('span',{class:'c'},n.count||''),
      !n.dir&&isNative?h('span',{class:'ac'},h('button',{title:'本棚から外す（ファイルは消えません）',onclick:ev=>{ev.stopPropagation();P.shelfRoots=shelfRoots().filter(x=>x!==n.root);if(sel&&!sel.kind&&sel.root===n.root)P.shelfSel=null;Store.save();Shelf.entries=Shelf.entries.filter(e=>e.root!==n.root);renderShelf()}},'✕')):null);
    wirePcDrop(el,fullDir,n.dir?`${pbase(n.root)}/${n.dir}`:(pbase(n.root)||n.root));
    nodes.push(el);
    if(!isC)for(const c of kids)walkPc(c,depth+1);
  };
  for(const r of tree.values())walkPc(r,0);

  // Section 2: Smart Folders (drop = add to smart folder, multi-tag!)
  nodes.push(h('div',{class:'tsec'},h('span',{},'仮想フォルダ（ドロップで分類）'),h('button',{title:'仮想フォルダを作成',onclick:async()=>{if(await createFolder(null))renderShelf()}},'＋')));
  const wireSmartDrop=(el,targetId,label)=>{
    el.addEventListener('dragover',e=>{if(!shelfDrag)return;e.preventDefault();el.classList.add('over')});
    el.addEventListener('dragleave',()=>el.classList.remove('over'));
    el.addEventListener('drop',e=>{
      if(!shelfDrag)return;e.preventDefault();e.stopPropagation();el.classList.remove('over');
      const d=shelfDrag;shelfDrag=null;
      if(d.type==='books'){
        if(!targetId){
          for(const x of d.items){const m=Store.data.books[x.key];if(m){m.favFolders=[];Store.saveSoon([x.key])}}
          toast(d.items.length>1?`${d.items.length}冊を未分類にしました`:'仮想フォルダから外しました（未分類）',1800);
        }else{
          for(const x of d.items)setBookSmartFolder(x.key,targetId,true,x.info,true);
          toast(d.items.length>1?`「${label}」に ${d.items.length}冊を追加しました`:`「${label}」に追加しました`,1800);
        }
        renderShelf();
      }else if(d.type==='sfolder'){
        const f=Folders.get(d.id);
        if(!f||f.id===targetId||(targetId&&Folders.isInside(targetId,f.id)))return;
        f.parent=targetId||null;Store.saveSoon();
        toast(`「${f.name}」を「${label}」に移動しました`,1800);
        renderShelf();
      }
    });
  };
  const unfEl=h('div',{class:'tn'+(isKindSel('unfiled')?' on':''),onclick:()=>{P.shelfSel={kind:'unfiled'};Store.saveSoon();renderShelf()}},
    h('span',{class:'car'}),h('span',{class:'fi',html:svg('inbox')}),h('span',{class:'nm'},'未分類'),h('span',{class:'c'},unfiledCnt||''));
  wireSmartDrop(unfEl,null,'未分類');
  nodes.push(unfEl);

  const walkSf=(f,depth)=>{
    const kids=Folders.children(f.id);const isC=!!sfCollapsed[f.id];
    const act=(label,title,fn)=>h('button',{title,onclick:async e=>{e.stopPropagation();if(await fn())renderShelf()}},label);
    const cnt=allMerged.filter(it=>inSmart(it,f.id)).length;
    const el=h('div',{class:'tn'+(isSmartSel(f.id)?' on':''),draggable:'true',title:Folders.path(f.id),style:`padding-left:${8+depth*14}px`,onclick:()=>{P.shelfSel={kind:'smart',id:f.id};Store.saveSoon();renderShelf()}},
      h('span',{class:'car',onclick:e=>{if(!kids.length)return;e.stopPropagation();sfCollapsed[f.id]=!isC;Store.saveSoon();renderShelf()}},kids.length?(isC?'▸':'▾'):''),
      h('span',{class:'fi',html:svg('tag')}),h('span',{class:'nm'},f.name),h('span',{class:'c'},cnt||''),
      h('span',{class:'ac'},act('＋','中にフォルダを作成',()=>createFolder(f.id)),act('✎','名前を変更',()=>renameFolder(f)),act('✕','フォルダを削除',async()=>{const ok=await deleteFolder(f);if(ok&&isSmartSel(f.id))P.shelfSel=null;return ok})));
    el.addEventListener('dragstart',e=>{shelfDrag={type:'sfolder',id:f.id};e.dataTransfer.setData('text/plain',f.name);e.dataTransfer.effectAllowed='move'});
    el.addEventListener('dragend',()=>setTimeout(()=>shelfDrag=null,0));
    wireSmartDrop(el,f.id,f.name);
    nodes.push(el);
    if(!isC)for(const c of kids)walkSf(c,depth+1);
  };
  for(const f of Folders.children(null))walkSf(f,0);

  $('#shelfTree').replaceChildren(...nodes);
  const miss=Shelf.entries.filter(e=>e.missing);
  $('#shelfFoot').replaceChildren(...miss.map(m=>h('div',{style:'color:#f0a49a'},'⚠ '+m.err)),h('div',{},isNative?'Shift/Ctrlクリックで複数選択。仮想フォルダへD&Dで分類、登録フォルダへD&Dで実ファイルを移動できます。':'Web版では、ページを開くたびにフォルダを選び直す必要があります。'));
  $('#b-rescan').textContent=Shelf.scanning?'読み込み中…':'↻';

  // size, sort, filter
  const size=P.shelfSize||140;$('#shelfSize').value=size;$('#shelfSizeV').textContent=size+'px';
  $('#shelf').style.setProperty('--cs',size+'px');
  if(P.shelfSort==='unread'||P.shelfSort==='reading'){if(!P.shelfFilter)P.shelfFilter=P.shelfSort;P.shelfSort='name'}
  const validSort=['name','recent','new'].includes(P.shelfSort)?P.shelfSort:'name';
  $('#shelfSort').value=validSort;
  const flt=['all','unread','reading','done'].includes(P.shelfFilter)?P.shelfFilter:'all';
  $$('#shelfFilter [data-f]').forEach(b=>b.classList.toggle('on',b.dataset.f===flt));

  // filter items
  const q=($('#shelfQ').value||'').trim().toLowerCase();
  const sort=$('#shelfSort').value;
  const books=Store.data.books;
  let items=allMerged;
  if(isKindSel('pinned')){
    items=items.filter(x=>{const m=books[x.key];return !!(m&&(m.pin||m.fav))});
  }else if(isKindSel('unfiled')){
    items=items.filter(x=>!getSmartFolders(books[x.key]).length);
  }else if(sel&&sel.kind==='smart'){
    items=items.filter(x=>inSmart(x,sel.id));
  }else if(sel&&sel.root){
    items=items.filter(x=>x.se&&x.se.root===sel.root&&(!sel.dir||x.se.dir===sel.dir||x.se.dir.startsWith(sel.dir+'/')));
  }

  if(q)items=items.filter(x=>((x.info.name||'')+' '+((x.se&&x.se.dir)||'')+' '+((books[x.key]&&books[x.key].bookMemo)||'')).toLowerCase().includes(q));
  const prog=x=>books[x.key]?.progress||0;
  const hasRead=x=>!!(books[x.key]&&books[x.key].t);
  if(flt==='unread')items=items.filter(x=>!hasRead(x));
  else if(flt==='reading')items=items.filter(x=>hasRead(x)&&prog(x)<0.98);
  else if(flt==='done')items=items.filter(x=>hasRead(x)&&prog(x)>=0.98);

  let title='すべての本';
  if(isKindSel('pinned'))title='📌 ピン留め';
  else if(isKindSel('unfiled'))title='未分類';
  else if(sel&&sel.kind==='smart')title=Folders.get(sel.id)?Folders.path(sel.id):'仮想フォルダ';
  else if(sel&&sel.root)title=sel.dir?pbase(sel.dir):pbase(sel.root)||sel.root;
  $('#shelfTitle').textContent=title;
  $('#scnt').textContent=`${items.length}冊`;

  shelfObs&&shelfObs.disconnect();
  shelfObs=new IntersectionObserver(es=>{for(const en of es)if(en.isIntersecting){shelfObs.unobserve(en.target);loadCover(en.target._e,en.target)}},{root:$('#shelfPane'),rootMargin:'600px'});
  const box=$('#shelf');
  if(!items.length){
    CUR_SHELF_ITEMS=[];
    box.replaceChildren(...shelfWarn(),h('div',{class:'empty'},Shelf.scanning?'フォルダを読み込んでいます…':q?'見つかりませんでした。':!shelfRootsShown().length&&!sel?'左の「＋ 追加」で本のフォルダを選ぶと、中の本が表紙付きで並びます。':'該当する本がありません。'));
    updateShelfSelectionUI();
    return;
  }

  const out=[];
  const ordered=[];
  if(sort==='name'&&sel&&sel.root){
    const base=sel&&sel.root?sel.dir:'';const groups=new Map();
    const grpCol=P.groupCollapsed||(P.groupCollapsed={});
    const scopeKey=(sel&&sel.root?sel.root:'__all__')+'\u0001'+base;
    for(const it of items){
      let g=it.se?it.se.dir:'';if(base&&g)g=g===base?'':g.slice(base.length+1);
      if(!sel&&shelfRootsShown().length>1&&it.se)g=pbase(it.se.root)+(g?'/'+g:'');
      if(!groups.has(g))groups.set(g,[]);groups.get(g).push(it);
    }
    const gKeys=[...groups.keys()].sort(natSort);
    if(gKeys.length>1){
      out.push(h('div',{class:'sg-bar'},
        h('button',{onclick:()=>{for(const g of gKeys)grpCol[scopeKey+'\u0001'+g]=true;Store.saveSoon();renderShelf()}},'▸ すべて閉じる'),
        h('button',{onclick:()=>{for(const g of gKeys)delete grpCol[scopeKey+'\u0001'+g];Store.saveSoon();renderShelf()}},'▾ すべて開く')));
    }
    for(const g of gKeys){
      const arr=groups.get(g);
      const hasHdr=groups.size>1||!!g;
      const gk=scopeKey+'\u0001'+g;
      const isCol=hasHdr&&!!grpCol[gk];
      const fullSub=base?(g?`${base}/${g}`:base):g;
      const destDir=joinDirPath(sel.root,fullSub);
      const destLabel=fullSub?`${pbase(sel.root)}/${fullSub}`:(pbase(sel.root)||sel.root);
      const box=h('div',{class:'sgroup-box'});
      if(hasHdr){
        const hdr=h('div',{class:'sgroup'+(isCol?' col':''),title:(isCol?'クリックして開く':'クリックして閉じる')+(isNative?' ／ エリア内にファイルをドロップして移動':''),onclick:()=>{
          if(grpCol[gk])delete grpCol[gk];else grpCol[gk]=true;
          Store.saveSoon();renderShelf();
        }},h('span',{class:'sg-car'},isCol?'▸':'▾'),'📂 ',g||'（このフォルダの直下）',h('span',{class:'sg-cnt'},`${arr.length}冊`));
        box.append(hdr);
      }
      if(!isCol){
        const sortedG=arr.sort((a,b)=>natSort(a.info.name,b.info.name));
        const cards=sortedG.map(it=>{const idx=ordered.length;ordered.push(it);return makeShelfCard(it,idx,shelfObs)});
        box.append(h('div',{class:'shelf'},cards));
      }
      wirePcDrop(box,destDir,destLabel);
      out.push(box);
    }
  }else{
    if(sort==='name')items.sort((a,b)=>natSort(a.info.name,b.info.name));
    else if(sort==='recent')items.sort((a,b)=>(books[b.key]?.t||0)-(books[a.key]?.t||0));
    else items.sort((a,b)=>((b.se&&b.se.mtime)||0)-((a.se&&a.se.mtime)||0));
    const cards=items.map(it=>{const idx=ordered.length;ordered.push(it);return makeShelfCard(it,idx,shelfObs)});
    out.push(h('div',{class:'shelf'},cards));
  }
  CUR_SHELF_ITEMS=ordered;
  box.replaceChildren(...shelfWarn(),...out);
  updateShelfSelectionUI();
}
{let t=0;$('#shelfQ').addEventListener('input',()=>{clearTimeout(t);t=setTimeout(renderShelf,180)})}
$('#shelfSort').addEventListener('change',()=>{Store.data.prefs.shelfSort=$('#shelfSort').value;Store.saveSoon();renderShelf()});
$$('#shelfFilter [data-f]').forEach(b=>b.addEventListener('click',()=>{Store.data.prefs.shelfFilter=b.dataset.f;Store.saveSoon();renderShelf()}));
function setShelfSize(v){
  v=clamp(Math.round(v/10)*10,90,280);const P=Store.data.prefs;if(P.shelfSize===v)return;P.shelfSize=v;Store.saveSoon();
  $('#shelf').style.setProperty('--cs',v+'px');$('#shelfSize').value=v;$('#shelfSizeV').textContent=v+'px';
}
$('#shelfSize').addEventListener('input',e=>setShelfSize(+e.target.value));
$('#shelfPane').addEventListener('wheel',e=>{if(!e.ctrlKey)return;e.preventDefault();setShelfSize((Store.data.prefs.shelfSize||140)+(e.deltaY<0?10:-10))},{passive:false});
{const o=ACTIONS.shelfAdd;ACTIONS.shelfAdd=async()=>{await o();if(document.body.dataset.view!=='shelf')showView('shelf')}}

// Shelf keyboard shortcuts: Ctrl+A (select all), Esc (clear selection)
window.addEventListener('keydown',e=>{
  if(document.body.dataset.view!=='shelf')return;
  if(!$('#modal').hidden)return;
  const tag=(e.target&&e.target.tagName||'').toLowerCase();
  if(tag==='input'||tag==='textarea'||tag==='select')return;
  if((e.ctrlKey||e.metaKey)&&(e.key==='a'||e.key==='A')){
    e.preventDefault();
    SEL_KEYS.clear();
    for(const it of CUR_SHELF_ITEMS)SEL_KEYS.add(it.key);
    if(CUR_SHELF_ITEMS.length)SEL_ANCHOR=CUR_SHELF_ITEMS[0].key;
    updateShelfSelectionUI();
  }else if(e.key==='Escape'&&SEL_KEYS.size>0){
    SEL_KEYS.clear();SEL_ANCHOR=null;
    updateShelfSelectionUI();
  }
});

/* ---------- version & GitHub release update checker ---------- */
const AppMeta={version:'0.21.10',repo:'nagamine-rgb/bookview',latest:null,checking:false};
function cmpVer(a,b){
  const pa=String(a||'').replace(/^v/,'').split('.').map(n=>parseInt(n,10)||0);
  const pb=String(b||'').replace(/^v/,'').split('.').map(n=>parseInt(n,10)||0);
  for(let i=0;i<3;i++)if((pa[i]||0)!==(pb[i]||0))return (pa[i]||0)-(pb[i]||0);
  return 0;
}
async function checkAppUpdate(silent){
  if(AppMeta.checking)return AppMeta.latest;
  AppMeta.checking=true;
  try{
    const res=await fetch(`https://api.github.com/repos/${AppMeta.repo}/releases/latest`,{headers:{Accept:'application/vnd.github+json'}});
    if(!res.ok)throw new Error('HTTP '+res.status);
    const data=await res.json();
    const tag=String(data.tag_name||'').replace(/^v/,'');
    const exe=(data.assets||[]).find(a=>String(a.name||'').toLowerCase().endsWith('.exe'));
    const info={version:tag,url:data.html_url||`https://github.com/${AppMeta.repo}/releases`,exeUrl:exe?exe.browser_download_url:'',hasUpdate:!!tag&&cmpVer(tag,AppMeta.version)>0};
    AppMeta.latest=info;
    const sb=document.querySelector('[data-act="settings"]');
    if(sb)sb.classList.toggle('on',info.hasUpdate);
    if(!silent)toast(info.hasUpdate?`新バージョン v${info.version} があります`:`最新バージョン (v${AppMeta.version}) です`,2600);
    return info;
  }catch(e){
    if(!silent)toast('更新の確認に失敗しました',2400);
    return null;
  }finally{AppMeta.checking=false}
}
async function runAppUpdate(){
  const info=AppMeta.latest;
  if(!info||!info.hasUpdate)return;
  if(isNative&&info.exeUrl){
    toast(`v${info.version} をダウンロード中…`,5000);
    try{await invoke('download_and_run_installer',{url:info.exeUrl});toast('インストーラーを起動しました',3000);return}
    catch(e){toast('自動ダウンロードに失敗したため、ブラウザで開きます',3000)}
  }
  if(isNative)invoke('open_url',{url:info.url}).catch(()=>{});
  else window.open(info.url,'_blank');
}

/* ---------- settings, history, reset ---------- */
ACTIONS.settings=()=>{
  const row=(title,desc,btn)=>h('div',{class:'setrow'},h('div',{},h('b',{},title),h('span',{},desc)),btn);
  const act=(label,fn,cls)=>h('button',{class:cls||null,onclick:()=>{closeModal(null);setTimeout(fn,0)}},label);
  const nBooks=Object.values(Store.data.books).filter(m=>m.t).length;

  const upd=AppMeta.latest;
  const updDesc=h('span',{},upd?(upd.hasUpdate?`新しいバージョン v${upd.version} が公開されています`:'最新バージョンです'):'GitHub Releases から最新バージョンを確認します');
  const runUpdBtn=h('button',{class:'primary',style:upd&&upd.hasUpdate?'':'display:none',onclick:()=>runAppUpdate()},`⬇ v${upd?upd.version:''} に更新`);
  const chkUpdBtn=h('button',{onclick:async()=>{
    chkUpdBtn.disabled=true;chkUpdBtn.textContent='確認中…';
    const info=await checkAppUpdate(false);
    chkUpdBtn.disabled=false;chkUpdBtn.textContent='🔄 更新を確認';
    if(info){
      updDesc.textContent=info.hasUpdate?`新しいバージョン v${info.version} が公開されています`:'最新バージョンです';
      runUpdBtn.style.display=info.hasUpdate?'':'none';
      runUpdBtn.textContent=`⬇ v${info.version} に更新`;
    }
  }},'🔄 更新を確認');
  const verRow=h('div',{class:'setrow'},h('div',{},h('b',{},`BookView v${AppMeta.version}`),updDesc),h('div',{style:'display:flex;gap:6px'},chkUpdBtn,runUpdBtn));

  const curUi=Store.data.prefs.uiTheme||'dark';
  const uiRow=h('div',{class:'swrow'});
  for(const[k,t]of Object.entries(UI_THEMES)){
    const b=h('button',{class:k===curUi?'on':null,onclick:()=>{
      Store.data.prefs.uiTheme=k;Store.saveSoon();applyUiTheme();
      uiRow.querySelectorAll('button').forEach(x=>x.classList.remove('on'));b.classList.add('on');
    }},h('span',{class:'swdot',style:`background:${t.color}`}),t.name);
    uiRow.append(b);
  }

  const curHide=typeof hideColorKey==='function'?hideColorKey():'red';
  const hideRow=h('div',{class:'swrow'});
  if(window.HIDE_COLORS){
    for(const[k,c]of Object.entries(window.HIDE_COLORS)){
      const b=h('button',{class:k===curHide?'on':null,onclick:()=>{
        Store.data.prefs.hideColor=k;Store.saveSoon();window.applyHideColor&&applyHideColor();
        hideRow.querySelectorAll('button').forEach(x=>x.classList.remove('on'));b.classList.add('on');
      }},h('span',{class:'swdot',style:`background:${c.bg}`}),c.name);
      hideRow.append(b);
    }
  }

  const ssInp=h('input',{type:'number',min:1,max:600,step:1,value:window.ssSec?ssSec():5,style:'width:80px;text-align:right'});
  ssInp.addEventListener('change',()=>{if(window.ssSetSec)ssInp.value=ssSetSec(ssInp.value)});

  const body=h('div',{},
    verRow,
    h('div',{class:'setrow',style:'flex-direction:column;align-items:stretch'},h('div',{},h('b',{},'画面の配色（UIテーマ）'),h('span',{},'アプリ全体の明るさ・色調を切り替えます')),uiRow),
    h('div',{class:'setrow',style:'flex-direction:column;align-items:stretch'},h('div',{},h('b',{},'暗記フィルターの色'),h('span',{},'作成済みのフィルターも含めて一括で色が変わります（OFF時は点線枠を表示）')),hideRow),
    row('自動送りの秒数','スライドショーで次のページへ進む間隔（1〜600秒）',h('div',{style:'display:flex;align-items:center;gap:6px'},ssInp,h('span',{style:'font-size:12px;color:var(--muted)'},'秒'))),
    row('読んだ本の履歴を消去',`「続きを読む」と読んだ位置を消します（今 ${nBooks}冊）`,act('履歴を消去…',()=>ACTIONS.clearHistory())),
    row('データのバックアップ','読書記録・ピン留め・仮想フォルダ・設定をテキストとしてコピーします',act('データをコピー',()=>exportData())),
    row('データの復元','コピーしておいたテキストから読書記録・設定を戻します',act('データを復元…',()=>importData())),
    h('details',{class:'danger-zone'},h('summary',{},'詳細設定（初期化）'),
      row('すべてを初期状態に戻す','本棚の登録、読書記録、メモ・暗記フィルター、フォルダを全部消して、インストール直後の状態にします。本のファイル自体は消えません',act('初期化…',()=>ACTIONS.resetAll(),'danger'))));
  modal({title:'設定',body,wide:true,buttons:[{label:'閉じる',value:null}]});
};
exportData=async function(){
  const d=JSON.parse(JSON.stringify(Store.data));
  if(d.prefs){delete d.prefs.ai;delete d.prefs.tts}
  for(const m of Object.values(d.books)){delete m.thumb;delete m.ai}
  const txt=JSON.stringify(d);
  try{await navigator.clipboard.writeText(txt);toast('読書記録・設定をコピーしました。メモ帳などに貼り付けて保存してください',4000)}
  catch(e){const ta=h('textarea',{rows:8,readonly:true});ta.value=txt;modal({title:'データ',body:h('div',{class:'form'},h('div',{class:'hint'},'下のテキストをすべて選んでコピーし、保存してください。'),ta),wide:true})}
};
function forgetOpenBook(){
  closeAllTabs();
  bookThumbs.clear();thumbCache.clear();
}
ACTIONS.clearHistory=async()=>{
  const all=Object.entries(Store.data.books);
  const nRead=all.filter(([k,m])=>m.t).length,nKeep=all.filter(([k,m])=>m.pin||m.fav||getSmartFolders(m).length||m.bookMemo).length;
  const keepChk=h('input',{type:'checkbox'});keepChk.checked=true;
  const body=h('div',{class:'mbody'},
    h('div',{},`次の記録を消します（${nRead}冊）。`),
    h('ul',{class:'setlist'},h('li',{},'ホームの「続きを読む」'),h('li',{},'本ごとの読んだ位置・進み具合・表紙の控え'),h('li',{},'本棚の「最近読んだ順」の並びと読了の帯')),
    nKeep?h('label',{class:'chk',style:'margin-top:10px'},keepChk,` ピン留め・仮想フォルダ・本メモ（${nKeep}冊）は残す`):null,
    h('div',{class:'hint',style:'margin-top:8px'},'本のファイル、本棚に登録したフォルダ、設定は消えません。この操作は元に戻せません。'));
  const ok=await modal({title:'読んだ本の履歴を消去',body,buttons:[{label:'キャンセル',value:null},{label:'消去する',danger:true,value:true}]});
  if(!ok)return;
  forgetOpenBook();
  const keep=nKeep&&keepChk.checked;
  for(const[k,m]of all){
    if(isNative)invoke('thumb_del',{key:'bk'+fnv(k)}).catch(()=>{});
    if(keep&&(m.pin||m.fav||getSmartFolders(m).length||m.bookMemo)){
      Store.data.books[k]={name:m.name,type:m.type,opts:m.opts||{},path:m.path,pin:m.pin||m.fav||undefined,favFolders:getSmartFolders(m),bookMemo:m.bookMemo||''};
    }else delete Store.data.books[k];
  }
  Store.save();showView('home');
  toast(keep?'履歴を消去しました（ピン留め・分類・メモは残しています）':'履歴を消去しました',3500);
};
ACTIONS.resetAll=async()=>{
  const inp=h('input',{type:'text',placeholder:'ここに「初期化」と入力',autocomplete:'off'});
  const body=h('div',{class:'mbody'},
    h('div',{},'次のものをすべて消して、インストール直後の状態に戻します。'),
    h('ul',{class:'setlist'},h('li',{},'本棚に登録したフォルダと、表紙の控え'),h('li',{},'読書記録・読んだ位置'),h('li',{},'本のメモと暗記モードのシート'),h('li',{},'表示の設定（文字サイズ・背景色・表紙サイズなど）')),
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
    // Migrate legacy fav -> pin
    for(const m of Object.values(Store.data.books)){
      if(m&&m.fav&&!m.pin){m.pin=m.fav;delete m.fav}
    }
    syncInit();
    document.body.classList.add('native');
    for(const[k,m]of Object.entries(Store.data.books))if(m.thumb&&m.thumb.startsWith('data:')){const b64=m.thumb.split(',')[1];delete m.thumb;m.hasThumb=true;invoke('thumb_put',{key:'bk'+fnv(k),b64}).catch(()=>{})}
    Store.saveSoon();
  }
  applyUiTheme();
  if(window.applyHideColor)applyHideColor();
  wireDetailResize('#shelfDetailResize','#shelfDetail');
  if(['name','recent','new'].includes(Store.data.prefs.shelfSort))$('#shelfSort').value=Store.data.prefs.shelfSort;
  try{showView('home')}catch(e){console.error(e);reportError(e)}
  if(isNative){
    invoke('app_version').then(v=>{if(v)AppMeta.version=v}).catch(()=>{});
    setTimeout(()=>checkAppUpdate(true),2500);
    Promise.resolve(scanShelf()).then(()=>{setTimeout(()=>window.prewarmCovers&&prewarmCovers(),1500)});
    await tabsBoot();
    if(MyLabel==='main')try{const files=await invoke('initial_files');if(files&&files.length)openPath(files[0])}catch(e){}
    try{TAURI.event.listen('open-files',ev=>{const p=ev.payload||{};if(p._to!==MyLabel)return;const f=p.files;if(f&&f.length)openPath(f[0])})}catch(e){}
  }
})();
