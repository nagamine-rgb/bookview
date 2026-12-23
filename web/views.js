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
  const favs=allEntries.filter(([k,m])=>m&&m.fav).sort((a,b)=>(b[1].fav||0)-(a[1].fav||0));
  const noted=allEntries.filter(([k,m])=>m&&m.lastNote&&m.lastNote.t).sort((a,b)=>(b[1].lastNote.t||0)-(a[1].lastNote.t||0));
  const shelfByKey=new Map();
  for(const e of Shelf.entries)if(!e.missing)shelfByKey.set(entryKey(e),e);
  homeObs&&homeObs.disconnect();
  homeObs=new IntersectionObserver(es=>{for(const en of es)if(en.isIntersecting){homeObs.unobserve(en.target);loadCover(en.target._e,en.target)}},{root:$('#home'),rootMargin:'200px'});

  // show the drop zone only when the user has no reading history and no favorites yet
  $('#drop').hidden=books.length>0||favs.length>0;

  // 1. continue reading
  const cont=$('#continue');
  if(!books.length)cont.replaceChildren(h('div',{class:'empty'},'まだありません。本を開くとここに表示され、次は続きから読めます。'));
  else cont.replaceChildren(...books.slice(0,6).map(([key,m])=>{
    const pr=Math.round((m.progress||0)*100);
    return h('div',{class:'book',title:m.name,onclick:()=>openBookAt(key,m,null)},
      h('div',{class:'cv'},setThumb(h('img',{alt:'',draggable:'false'}),key,m),h('span',{class:'kd'},m.type||''),h('div',{class:'pr'},h('i',{style:`width:${pr}%`}))),
      h('div',{class:'bt'},m.name||'(無題)'),h('div',{class:'meta2'},`${pr}%・${relTime(m.t)}`));
  }));

  // 2. recently added favorites
  const favBox=$('#homeFav');
  if(!favs.length){
    favBox.replaceChildren(h('div',{class:'empty'},'お気に入りはまだありません。本棚の表紙や、開いている本のタブの ☆ から追加できます。'));
  }else{
    favBox.replaceChildren(...favs.slice(0,6).map(([key,m])=>{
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
        cv,h('div',{class:'bt'},m.name||'(無題)'),h('div',{class:'meta2'},m.t?`${pr}%・${relTime(m.t)}`:`★ ${relTime(m.fav)}`));
    }));
  }

  // 3. recent memos & red-sheets
  const notesBox=$('#homeNotes');
  if(!noted.length){
    notesBox.replaceChildren(h('div',{class:'empty'},'メモや赤シートはまだありません。本を読みながら右パネルでメモを書くか、H キーで赤シートを貼るとここに表示されます。'));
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
            ln.nh?h('span',{class:'tag hide'},`赤シート ${ln.nh}`):null,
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

/* ---------- favorites (multi-folder tags) & book detail panel ---------- */
function getFavFolders(m){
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
function toggleFavorite(key,info){
  const books=Store.data.books;
  let m=books[key];
  if(m&&m.fav){
    delete m.fav;delete m.favFolder;delete m.favFolders;
    Store.saveSoon([key]);
    toast('お気に入りから外しました',1400);
  }else{
    m=ensureBookMeta(key,info);
    m.fav=Date.now();
    if(!Array.isArray(m.favFolders))m.favFolders=[];
    Store.saveSoon([key]);
    toast('★ お気に入りに追加しました',1400);
  }
  window.renderTabs&&renderTabs();
  const v=document.body.dataset.view;
  if(v==='shelf'){renderShelf();renderDetailPane('shelf')}
  else if(v==='fav'){renderFavView();renderDetailPane('fav')}
  else if(v==='home')renderHome();
  return !!(books[key]&&books[key].fav);
}
function setBookFavFolder(key,folderId,on,info){
  const m=ensureBookMeta(key,info);
  const cur=getFavFolders(m);
  if(on){
    if(!m.fav)m.fav=Date.now();
    if(!cur.includes(folderId))cur.push(folderId);
    m.favFolders=cur;
  }else{
    m.favFolders=cur.filter(id=>id!==folderId);
  }
  Store.saveSoon([key]);
  window.renderTabs&&renderTabs();
  const v=document.body.dataset.view;
  if(v==='shelf'){renderShelf();renderDetailPane('shelf')}
  else if(v==='fav'){renderFavView();renderDetailPane('fav')}
}
window.toggleFavorite=toggleFavorite;

const SEL={shelf:null,fav:null};
function wireDetailResize(rzId,panelId){
  const rz=$(rzId),el=$(panelId);if(!rz||!el)return;
  const w=Store.data.prefs.detailWidth;if(w)el.style.width=w+'px';
  let st=null;
  rz.addEventListener('pointerdown',e=>{st={x:e.clientX,w:el.offsetWidth};rz.setPointerCapture(e.pointerId)});
  rz.addEventListener('pointermove',e=>{
    if(!st)return;
    const nw=clamp(st.w-(e.clientX-st.x),220,Math.min(560,innerWidth-360));
    $('#shelfDetail').style.width=nw+'px';$('#favDetail').style.width=nw+'px';
  });
  rz.addEventListener('pointerup',()=>{if(!st)return;st=null;Store.data.prefs.detailWidth=el.offsetWidth;Store.saveSoon()});
}
function selectBook(view,item){
  SEL[view]=item;
  const grid=view==='shelf'?$('#shelf'):$('#favGrid');
  if(grid)grid.querySelectorAll('.book').forEach(el=>el.classList.toggle('sel',el.dataset.key===item.key));
  renderDetailPane(view);
}
function renderDetailPane(view){
  const pane=view==='shelf'?$('#shelfDetail'):$('#favDetail');if(!pane)return;
  const item=SEL[view];
  if(!item){
    pane.replaceChildren(h('div',{class:'dempty'},'本をクリックして選択すると、',h('br'),'ここにメモ・感想やフォルダ設定が表示されます。',h('br'),h('br'),'ダブルクリックで本を開きます。'));
    return;
  }
  const key=item.key,info=item.info,se=item.se||Shelf.entries.find(e=>!e.missing&&entryKey(e)===key);
  const m=Store.data.books[key];
  const isFav=!!(m&&m.fav);
  const pr=m&&m.t?Math.round((m.progress||0)*100):null;
  const title=(m&&m.name)||(info&&info.name)||'(無題)';
  const type=(m&&m.type)||(info&&info.type)||'';
  const openFn=()=>{App.pendingBm=null;if(App.cur&&App.cur.key===key)showView('reader');else if(se)openEntry(se);else if(m)reopenBook(key,m)};

  const cv=h('div',{class:'dcv'},h('span',{},'…'));
  if(se)loadCover(se,cv);
  else if(m)cv.replaceChildren(setThumb(h('img',{alt:'',draggable:'false'}),key,m));

  const favBtn=h('button',{class:isFav?'on':null,onclick:()=>{toggleFavorite(key,info)}},h('span',{style:'display:inline-flex',html:svg(isFav?'staron':'star')}),isFav?'お気に入り済み':'お気に入り');

  // multi-folder tag checkboxes
  const folders=Folders.list().slice().sort((a,b)=>natSort(Folders.path(a.id),Folders.path(b.id)));
  const curFolders=new Set(getFavFolders(m));
  const tagList=h('div',{class:'dtags'},
    folders.length
      ?folders.map(f=>{
        const cb=h('input',{type:'checkbox'});cb.checked=curFolders.has(f.id);
        cb.addEventListener('change',()=>{setBookFavFolder(key,f.id,cb.checked,info)});
        return h('label',{title:Folders.path(f.id)},cb,h('span',{},Folders.path(f.id)));
      })
      :[h('div',{class:'hint',style:'padding:2px'},'フォルダがありません。「＋ 作成」で作ると、1冊の本を複数フォルダへ分類できます。')]);

  // book-level memo / review
  const ta=h('textarea',{class:'dmemo',placeholder:'この本のメモや感想を自由に書けます（自動保存）','aria-label':'この本のメモ・感想'});
  ta.value=(m&&m.bookMemo)||'';
  ta.addEventListener('input',()=>{
    const bm=ensureBookMeta(key,info);
    bm.bookMemo=ta.value;
    Store.saveSoon([key]);
  });
  ta.addEventListener('keydown',e=>{e.stopPropagation()});

  pane.replaceChildren(
    h('div',{class:'dtop'},cv,h('div',{class:'dinfo'},
      h('div',{class:'dtitle'},title),
      h('div',{class:'dmeta'},[type,pr!=null?`${pr}% 読了`:'未読'].filter(Boolean).join(' ・ ')))),
    h('div',{class:'dacts'},
      h('button',{class:'primary',onclick:openFn},'本を開く'),
      favBtn),
    h('div',{class:'dsec'},
      h('h3',{},h('span',{},'お気に入りフォルダ（複数選択可）'),h('button',{onclick:async()=>{if(await createFolder(null)){renderDetailPane(view);if(document.body.dataset.view==='fav')renderFavView()}}},'＋ 作成')),
      tagList),
    h('div',{class:'dsec grow'},
      h('h3',{},h('span',{},'この本のメモ・感想'),h('span',{style:'font-weight:400;font-size:11px'},'自動保存')),
      ta));
}

/* ---------- shelf ---------- */
function shelfCard(e,obs){
  const key=entryKey(e),m=Store.data.books[key];const pr=m?Math.round((m.progress||0)*100):0;
  const isFav=!!(m&&m.fav);
  const info={name:e.kind==='images'?e.name:stripExt(e.name),type:e.kind==='images'?'フォルダ':(KIND_LABEL[e.kind]||e.kind),path:e.path||''};
  const favB=h('button',{class:'favbtn'+(isFav?' on':''),title:isFav?'お気に入りから外す':'お気に入りに追加',html:svg(isFav?'staron':'star'),onclick:ev=>{
    ev.stopPropagation();
    const on=toggleFavorite(key,info);
    favB.classList.toggle('on',on);favB.innerHTML=svg(on?'staron':'star');favB.title=on?'お気に入りから外す':'お気に入りに追加';
  }});
  const cv=h('div',{class:'cv'},h('span',{},'…'),h('span',{class:'kd'},e.kind==='images'?`画像 ${e.count}`:(KIND_LABEL[e.kind]||e.kind)),favB,m&&m.t?h('div',{class:'pr'},h('i',{style:`width:${pr}%`})):null);
  cv._e=e;obs.observe(cv);
  const sel=SEL.shelf&&SEL.shelf.key===key;
  return h('div',{class:'book'+(sel?' sel':''),'data-key':key,'data-path':e.path||'',title:(e.dir?e.dir+'/':'')+e.name+(m&&m.t?`\n${pr}% 読了`:'')+'\nクリックで選択・ダブルクリックで開く',
    onclick:()=>selectBook('shelf',{key,info,se:e}),
    ondblclick:()=>openEntry(e)},cv,h('div',{class:'bt'},info.name));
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
  // size, sort, filter (migrate legacy unread/reading sort values cleanly)
  const size=P.shelfSize||140;$('#shelfSize').value=size;$('#shelfSizeV').textContent=size+'px';
  $('#shelf').style.setProperty('--cs',size+'px');
  if(P.shelfSort==='unread'||P.shelfSort==='reading'){if(!P.shelfFilter)P.shelfFilter=P.shelfSort;P.shelfSort='name'}
  const validSort=['name','recent','new'].includes(P.shelfSort)?P.shelfSort:'name';
  $('#shelfSort').value=validSort;
  const flt=['all','unread','reading','done'].includes(P.shelfFilter)?P.shelfFilter:'all';
  $$('#shelfFilter [data-f]').forEach(b=>b.classList.toggle('on',b.dataset.f===flt));
  // items
  const q=($('#shelfQ').value||'').trim().toLowerCase();
  const sort=$('#shelfSort').value;
  const books=Store.data.books;
  let ents=Shelf.entries.filter(e=>!e.missing);
  if(sel)ents=ents.filter(e=>e.root===sel.root&&(!sel.dir||e.dir===sel.dir||e.dir.startsWith(sel.dir+'/')));
  if(q)ents=ents.filter(e=>(e.name+' '+e.dir).toLowerCase().includes(q));
  const prog=e=>books[entryKey(e)]?.progress||0;
  const hasRead=e=>!!(books[entryKey(e)]&&books[entryKey(e)].t);
  if(flt==='unread')ents=ents.filter(e=>!hasRead(e));
  else if(flt==='reading')ents=ents.filter(e=>hasRead(e)&&prog(e)<0.98);
  else if(flt==='done')ents=ents.filter(e=>hasRead(e)&&prog(e)>=0.98);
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
    const key=sort==='recent'?(e=>books[entryKey(e)]?.t||0):(e=>e.mtime||0);
    out.push(h('div',{class:'shelf'},ents.sort((a,b)=>key(b)-key(a)).map(e=>shelfCard(e,shelfObs))));
  }
  box.replaceChildren(...shelfWarn(),...out);
  renderDetailPane('shelf');
}
{let t=0;$('#shelfQ').addEventListener('input',()=>{clearTimeout(t);t=setTimeout(renderShelf,180)})}
$('#shelfSort').addEventListener('change',()=>{Store.data.prefs.shelfSort=$('#shelfSort').value;Store.saveSoon();renderShelf()});
$$('#shelfFilter [data-f]').forEach(b=>b.addEventListener('click',()=>{Store.data.prefs.shelfFilter=b.dataset.f;Store.saveSoon();renderShelf()}));
function setShelfSize(v){
  v=clamp(Math.round(v/10)*10,90,280);const P=Store.data.prefs;if(P.shelfSize===v)return;P.shelfSize=v;Store.saveSoon();
  $('#shelf').style.setProperty('--cs',v+'px');$('#shelfSize').value=v;$('#shelfSizeV').textContent=v+'px';
  const fg=$('#favGrid');if(fg)fg.style.setProperty('--cs',v+'px');
  const fs=$('#favSize'),fv=$('#favSizeV');if(fs)fs.value=v;if(fv)fv.textContent=v+'px';
}
$('#shelfSize').addEventListener('input',e=>setShelfSize(+e.target.value));
$('#shelfPane').addEventListener('wheel',e=>{if(!e.ctrlKey)return;e.preventDefault();setShelfSize((Store.data.prefs.shelfSize||140)+(e.deltaY<0?10:-10))},{passive:false});
// web: after picking a folder for the shelf, show the shelf screen
{const o=ACTIONS.shelfAdd;ACTIONS.shelfAdd=async()=>{await o();if(document.body.dataset.view!=='shelf')showView('shelf')}}

/* ---------- favorites view (virtual folders + cover thumbnails) ---------- */
let favDrag=null,favObs=null;
function favBooks(){
  return Object.entries(Store.data.books).filter(([k,m])=>m&&m.fav).map(([key,meta])=>({key,meta}));
}
function renderFavView(){
  const P=Store.data.prefs;const sel=P.favSel||'all';
  const collapsed=P.collapsed||(P.collapsed={});
  const items=favBooks();
  const inFolder=(it,id)=>{
    const fs=getFavFolders(it.meta);
    if(id==='all')return true;
    if(id==='none')return !fs.length;
    return fs.some(f=>f===id||Folders.isInside(f,id));
  };
  const dropZone=(el,target,label)=>{
    el.addEventListener('dragover',e=>{if(!favDrag)return;e.preventDefault();el.classList.add('over')});
    el.addEventListener('dragleave',()=>el.classList.remove('over'));
    el.addEventListener('drop',e=>{
      if(!favDrag)return;e.preventDefault();e.stopPropagation();el.classList.remove('over');const d=favDrag;favDrag=null;
      if(d.type==='book'){
        if(!target){d.it.meta.favFolders=[];Store.saveSoon([d.it.key]);toast('すべてのフォルダから外しました（未分類）')}
        else{
          const fs=getFavFolders(d.it.meta);
          if(!fs.includes(target)){fs.push(target);d.it.meta.favFolders=fs;Store.saveSoon([d.it.key]);toast(`「${label}」に追加しました`)}
          else toast(`すでに「${label}」に入っています`);
        }
      }
      else if(d.type==='folder'){const f=Folders.get(d.id);if(!f||f.id===target||(target&&Folders.isInside(target,f.id)))return;f.parent=target||null;Store.saveSoon();toast(`「${f.name}」を「${label}」に移動しました`)}
      renderFavView();
    });
  };
  const nav=[];
  const top=(id,name,icon)=>{
    const el=h('div',{class:'tn'+(sel===id?' on':''),onclick:()=>{P.favSel=id;Store.saveSoon();renderFavView()}},
      h('span',{class:'car'}),h('span',{class:'fi',html:svg(icon)}),h('span',{class:'nm'},name),h('span',{class:'c'},items.filter(it=>inFolder(it,id)).length||''));
    if(id==='none')dropZone(el,null,'未分類');
    nav.push(el);
  };
  top('all','すべてのお気に入り','staron');top('none','未分類','inbox');
  const walk=(f,depth)=>{
    const kids=Folders.children(f.id);const isC=!!collapsed[f.id];
    const act=(label,title,fn)=>h('button',{title,onclick:async e=>{e.stopPropagation();if(await fn())renderFavView()}},label);
    const el=h('div',{class:'tn'+(sel===f.id?' on':''),draggable:'true',title:Folders.path(f.id),style:`padding-left:${8+depth*14}px`,onclick:()=>{P.favSel=f.id;Store.saveSoon();renderFavView()}},
      h('span',{class:'car',onclick:e=>{if(!kids.length)return;e.stopPropagation();collapsed[f.id]=!isC;Store.saveSoon();renderFavView()}},kids.length?(isC?'▸':'▾'):''),
      h('span',{class:'fi',html:svg('folder')}),h('span',{class:'nm'},f.name),h('span',{class:'c'},items.filter(it=>inFolder(it,f.id)).length||''),
      h('span',{class:'ac'},act('＋','中にフォルダを作成',()=>createFolder(f.id)),act('✎','名前を変更',()=>renameFolder(f)),act('✕','フォルダを削除',async()=>{const ok=await deleteFolder(f);if(ok&&P.favSel===f.id)P.favSel='all';return ok})));
    el.addEventListener('dragstart',e=>{favDrag={type:'folder',id:f.id};e.dataTransfer.setData('text/plain',f.name);e.dataTransfer.effectAllowed='move'});
    el.addEventListener('dragend',()=>setTimeout(()=>favDrag=null,0));
    dropZone(el,f.id,f.name);nav.push(el);
    if(!isC)for(const c of kids)walk(c,depth+1);
  };
  for(const f of Folders.children(null))walk(f,0);
  $('#favTree').replaceChildren(...nav);

  // size & sort
  const size=P.shelfSize||140;$('#favSize').value=size;$('#favSizeV').textContent=size+'px';
  $('#favGrid').style.setProperty('--cs',size+'px');
  if(P.favSort)$('#favSort').value=P.favSort;

  const q=($('#favQ').value||'').trim().toLowerCase();
  const sort=$('#favSort').value;
  let list=items.filter(it=>inFolder(it,sel));
  if(q)list=list.filter(it=>(it.meta.name||'').toLowerCase().includes(q));
  if(sort==='name')list.sort((a,b)=>natSort(a.meta.name||'',b.meta.name||''));
  else if(sort==='recent')list.sort((a,b)=>(b.meta.t||0)-(a.meta.t||0));
  else list.sort((a,b)=>(b.meta.fav||0)-(a.meta.fav||0));

  $('#favTitle').textContent=sel==='all'?'すべてのお気に入り':sel==='none'?'未分類':(Folders.get(sel)?Folders.path(sel):'すべてのお気に入り');
  $('#fcnt').textContent=`${list.length}冊`;

  favObs&&favObs.disconnect();
  favObs=new IntersectionObserver(es=>{for(const en of es)if(en.isIntersecting){favObs.unobserve(en.target);loadCover(en.target._e,en.target)}},{root:$('#favPane'),rootMargin:'600px'});
  const shelfByKey=new Map();
  for(const e of Shelf.entries)if(!e.missing)shelfByKey.set(entryKey(e),e);

  const box=$('#favGrid');
  if(!list.length){
    box.replaceChildren(h('div',{class:'empty'},q?'見つかりませんでした。':'お気に入りの本はまだありません。本棚の表紙や、開いている本のタブの ☆ を押すと追加できます。'));
    return;
  }
  const cards=list.map(it=>{
    const m=it.meta,pr=Math.round((m.progress||0)*100);
    const se=shelfByKey.get(it.key);
    const info={name:m.name||'(無題)',type:m.type||'',path:m.path||''};
    const favB=h('button',{class:'favbtn on',title:'お気に入りから外す',html:svg('staron'),onclick:ev=>{ev.stopPropagation();toggleFavorite(it.key)}});
    let cv;
    if(se){
      cv=h('div',{class:'cv'},h('span',{},'…'),h('span',{class:'kd'},se.kind==='images'?`画像 ${se.count}`:(KIND_LABEL[se.kind]||se.kind)),favB,m.t?h('div',{class:'pr'},h('i',{style:`width:${pr}%`})):null);
      cv._e=se;favObs.observe(cv);
    }else{
      cv=h('div',{class:'cv'},setThumb(h('img',{alt:'',draggable:'false'}),it.key,m),h('span',{class:'kd'},m.type||''),favB,m.t?h('div',{class:'pr'},h('i',{style:`width:${pr}%`})):null);
    }
    const isSel=SEL.fav&&SEL.fav.key===it.key;
    const card=h('div',{class:'book'+(isSel?' sel':''),'data-key':it.key,draggable:'true',title:(m.name||'(無題)')+(m.t?`\n${pr}% 読了`:'')+'\nクリックで選択・ダブルクリックで開く',
      onclick:()=>selectBook('fav',{key:it.key,info,se}),
      ondblclick:()=>{App.pendingBm=null;if(App.cur&&App.cur.key===it.key)showView('reader');else if(se)openEntry(se);else reopenBook(it.key,m)}},cv,h('div',{class:'bt'},m.name||'(無題)'));
    card.addEventListener('dragstart',e=>{favDrag={type:'book',it};e.dataTransfer.setData('text/plain',m.name||'');e.dataTransfer.effectAllowed='move';card.classList.add('dragging')});
    card.addEventListener('dragend',()=>{card.classList.remove('dragging');setTimeout(()=>favDrag=null,0)});
    return card;
  });
  box.replaceChildren(h('div',{class:'shelf'},cards));
  renderDetailPane('fav');
}
{let t=0;$('#favQ').addEventListener('input',()=>{clearTimeout(t);t=setTimeout(renderFavView,180)})}
$('#favSort').addEventListener('change',()=>{Store.data.prefs.favSort=$('#favSort').value;Store.saveSoon();renderFavView()});
$('#favSize').addEventListener('input',e=>setShelfSize(+e.target.value));
$('#favPane').addEventListener('wheel',e=>{if(!e.ctrlKey)return;e.preventDefault();setShelfSize((Store.data.prefs.shelfSize||140)+(e.deltaY<0?10:-10))},{passive:false});

/* ---------- settings, history, reset ---------- */
ACTIONS.settings=()=>{
  const row=(title,desc,btn)=>h('div',{class:'setrow'},h('div',{},h('b',{},title),h('span',{},desc)),btn);
  const act=(label,fn,cls)=>h('button',{class:cls||null,onclick:()=>{closeModal(null);setTimeout(fn,0)}},label);
  const nBooks=Object.values(Store.data.books).filter(m=>m.t).length;

  // UI theme picker
  const curUi=Store.data.prefs.uiTheme||'dark';
  const uiRow=h('div',{class:'swrow'});
  for(const[k,t]of Object.entries(UI_THEMES)){
    const b=h('button',{class:k===curUi?'on':null,onclick:()=>{
      Store.data.prefs.uiTheme=k;Store.saveSoon();applyUiTheme();
      uiRow.querySelectorAll('button').forEach(x=>x.classList.remove('on'));b.classList.add('on');
    }},h('span',{class:'swdot',style:`background:${t.color}`}),t.name);
    uiRow.append(b);
  }

  // Hide-sheet color picker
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

  // Slideshow seconds
  const ssInp=h('input',{type:'number',min:1,max:600,step:1,value:window.ssSec?ssSec():5,style:'width:80px;text-align:right'});
  ssInp.addEventListener('change',()=>{if(window.ssSetSec)ssInp.value=ssSetSec(ssInp.value)});

  const body=h('div',{},
    h('div',{class:'setrow',style:'flex-direction:column;align-items:stretch'},h('div',{},h('b',{},'画面の配色（UIテーマ）'),h('span',{},'アプリ全体の明るさ・色調を切り替えます')),uiRow),
    h('div',{class:'setrow',style:'flex-direction:column;align-items:stretch'},h('div',{},h('b',{},'暗記フィルターの色'),h('span',{},'作成済みのフィルターも含めて一括で色が変わります（OFF時は点線枠を表示）')),hideRow),
    row('自動送りの秒数','スライドショーで次のページへ進む間隔（1〜600秒）',h('div',{style:'display:flex;align-items:center;gap:6px'},ssInp,h('span',{style:'font-size:12px;color:var(--muted)'},'秒'))),
    row('読んだ本の履歴を消去',`「続きを読む」と読んだ位置を消します（今 ${nBooks}冊）`,act('履歴を消去…',()=>ACTIONS.clearHistory())),
    row('データのバックアップ','読書記録・お気に入り・設定をテキストとしてコピーします',act('データをコピー',()=>exportData())),
    row('データの復元','コピーしておいたテキストから読書記録・お気に入り・設定を戻します',act('データを復元…',()=>importData())),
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
  const nRead=all.filter(([k,m])=>m.t).length,nFav=all.filter(([k,m])=>m.fav).length;
  const keepFav=h('input',{type:'checkbox'});keepFav.checked=true;
  const body=h('div',{class:'mbody'},
    h('div',{},`次の記録を消します（${nRead}冊）。`),
    h('ul',{class:'setlist'},h('li',{},'ホームの「続きを読む」と「読書の記録」'),h('li',{},'本ごとの読んだ位置・進み具合・表紙の控え'),h('li',{},'本棚の「最近読んだ順」の並びと読了の帯')),
    nFav?h('label',{class:'chk',style:'margin-top:10px'},keepFav,` お気に入り（${nFav}冊）は残す`):null,
    h('div',{class:'hint',style:'margin-top:8px'},'本のファイル、本棚に登録したフォルダ、設定は消えません。この操作は元に戻せません。'));
  const ok=await modal({title:'読んだ本の履歴を消去',body,buttons:[{label:'キャンセル',value:null},{label:'消去する',danger:true,value:true}]});
  if(!ok)return;
  forgetOpenBook();
  const keep=nFav&&keepFav.checked;
  for(const[k,m]of all){
    if(isNative)invoke('thumb_del',{key:'bk'+fnv(k)}).catch(()=>{});
    if(keep&&m.fav){
      Store.data.books[k]={name:m.name,type:m.type,opts:m.opts||{},path:m.path,fav:m.fav,favFolders:getFavFolders(m),bookMemo:m.bookMemo||''};
    }else delete Store.data.books[k];
  }
  Store.save();showView('home');
  toast(keep?'履歴を消去しました（お気に入りは残しています）':'履歴を消去しました',3500);
};
ACTIONS.resetAll=async()=>{
  const inp=h('input',{type:'text',placeholder:'ここに「初期化」と入力',autocomplete:'off'});
  const body=h('div',{class:'mbody'},
    h('div',{},'次のものをすべて消して、インストール直後の状態に戻します。'),
    h('ul',{class:'setlist'},h('li',{},'本棚に登録したフォルダと、表紙の控え'),h('li',{},'読書記録・読んだ位置'),h('li',{},'本のメモと暗記モードの赤シート'),h('li',{},'表示の設定（文字サイズ・背景色・表紙サイズなど）')),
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
  applyUiTheme();
  if(window.applyHideColor)applyHideColor();
  wireDetailResize('#shelfDetailResize','#shelfDetail');
  wireDetailResize('#favDetailResize','#favDetail');
  if(['name','recent','new'].includes(Store.data.prefs.shelfSort))$('#shelfSort').value=Store.data.prefs.shelfSort;
  try{showView('home')}catch(e){console.error(e);reportError(e)}
  if(isNative){
    scanShelf();
    await tabsBoot();
    if(MyLabel==='main')try{const files=await invoke('initial_files');if(files&&files.length)openPath(files[0])}catch(e){}
    try{TAURI.event.listen('open-files',ev=>{const p=ev.payload||{};if(p._to!==MyLabel)return;const f=p.files;if(f&&f.length)openPath(f[0])})}catch(e){}
  }
})();
