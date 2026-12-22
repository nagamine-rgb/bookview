'use strict';
/* Side panels (see docs/左右パネル案.md)
   left  = getting around: 本棚 / サムネイル / 目次
   right = your own work:  しおり / メモ */
const SIDE={rtab:null,sel:null,selKey:null,open:new Set()};
const P_=()=>Store.data.prefs;

/* ---------------- left panel ---------------- */
function pickLeftTab(){
  const r=App.cur&&App.cur.reader;let t=panelTab||P_().leftTab;
  if(!t||t==='bms'||t==='notes')t=r&&r.toc&&r.toc.length?'toc':(r&&r.kind==='pages'?'thumbs':'shelf');
  if(t==='thumbs'&&r&&r.kind!=='pages')t='toc';
  return t;
}
const KIND_BADGE={pdf:'PDF',epub:'EPUB',zip:'ZIP',txt:'TXT',images:'画像'};
const EX_IC={
  fold:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h7l2 2h9v11H3z"/></svg>',
  open:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h18v11H3zM3 8l2-2h6l2 2"/></svg>',
  file:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/></svg>',
  imgs:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 8"/></svg>',
  locate:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>',
  collapse:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4l5 5 5-5M7 20l5-5 5 5"/></svg>',
};
const exNorm=s=>(s||'').replace(/\\/g,'/').toLowerCase();
// open a book from the explorer in the current tab (a book already open elsewhere just comes forward)
function exOpen(e){
  const c=App.cur;const p=exNorm(e.path);
  if(!c||App.tabs.some(t=>exNorm(t.meta&&t.meta.path)===p))return openEntry(e);
  return openSibling(c,{path:e.path,name:e.name,isDir:e.kind==='images'});
}
function exExpandTo(root,dir){
  SIDE.open.add(root+'\u0001');let d='';
  for(const part of(dir||'').split('/').filter(Boolean)){d=d?d+'/'+part:part;SIDE.open.add(root+'\u0001'+d)}
}
function renderShelfTab(body){
  const c=App.cur;if(!c)return;
  if(!isNative){body.replaceChildren(h('div',{class:'hint'},'本棚はWindowsアプリ版で使えます。'));return}
  const roots=shelfRoots();const path=c.meta.path;const here=path?shelfLoc(path):null;
  if(roots.length&&!Shelf.entries.length&&!Shelf.scanning)scanShelf();
  const fresh=SIDE.selKey!==c.key;
  if(fresh){SIDE.selKey=c.key;SIDE.q='';if(!SIDE.openInit){SIDE.open=new Set();SIDE.openInit=true}if(here)exExpandTo(here.root,here.dir);SIDE.scroll=null}
  const me=exNorm(path);
  const openPaths=new Set(App.tabs.map(t=>exNorm(t.meta&&t.meta.path)).filter(Boolean));
  const books=Store.data.books;
  const fileRow=(e,depth,showDir)=>{
    const m=books[entryKey(e)];const pr=m?(m.progress||0):null;
    const cur=exNorm(e.path)===me;
    const st=pr==null?'':pr>=0.98?'✓ 読了':Math.max(1,Math.round(pr*100))+'%';
    return h('button',{class:'exr file'+(cur?' cur':''),style:`padding-left:${4+depth*14}px`,title:(e.dir?e.dir+'/':'')+e.name+(cur?'\n（読んでいる本）':'\nクリックで開く'),onclick:()=>{if(!cur)exOpen(e)}},
      h('span',{class:'car'},openPaths.has(exNorm(e.path))?h('i',{class:'dot'}):''),
      h('span',{class:'ic',html:e.kind==='images'?EX_IC.imgs:EX_IC.file}),
      h('span',{class:'nm'},e.kind==='images'?e.name:stripExt(e.name),showDir&&e.dir?h('small',{},'　'+e.dir):null),
      h('span',{class:'kd'},KIND_BADGE[e.kind]||e.kind),
      h('span',{class:'st'+(pr!=null&&pr>=0.98?' done':'')},st));
  };
  // the list (folders and the books in them, one tree)
  const list=h('div',{class:'exlist'});
  const drawList=()=>{
    const q=(SIDE.q||'').trim().toLowerCase();const rows=[];
    if(!roots.length){list.replaceChildren(h('div',{class:'hint',style:'padding:10px 6px'},'本棚にフォルダがまだありません。下の「このフォルダを本棚に追加」か、本棚の画面の「＋ 追加」で登録すると、ここに一覧が出ます。'));return}
    if(q){
      const hits=Shelf.entries.filter(e=>!e.missing&&(e.name+' '+e.dir).toLowerCase().includes(q)).sort((a,b)=>natSort(a.dir+'/'+a.name,b.dir+'/'+b.name));
      for(const e of hits.slice(0,400))rows.push(fileRow(e,0,true));
      list.replaceChildren(...(rows.length?rows:[h('div',{class:'hint',style:'padding:10px 6px'},'見つかりませんでした。')]),hits.length>400?h('div',{class:'hint',style:'padding:6px'},`ほか ${hits.length-400} 冊（もう少し絞り込んでください）`):'');
      return;
    }
    const byDir=new Map();
    for(const e of Shelf.entries){if(e.missing)continue;const k=e.root+'\u0001'+e.dir;(byDir.get(k)||byDir.set(k,[]).get(k)).push(e)}
    const tree=shelfTree();
    const walk=(n,depth)=>{
      const k=n.root+'\u0001'+n.dir;const open=SIDE.open.has(k);
      const kids=[...n.kids.values()].sort((a,b)=>natSort(a.name,b.name));const files=(byDir.get(k)||[]).slice().sort((a,b)=>natSort(a.name,b.name));
      const onPath=here&&here.root===n.root&&(n.dir===''||here.dir===n.dir||here.dir.startsWith(n.dir+'/'));
      rows.push(h('button',{class:'exr dir'+(onPath?' path':''),style:`padding-left:${4+depth*14}px`,title:n.dir||n.root,onclick:()=>{open?SIDE.open.delete(k):SIDE.open.add(k);drawList()}},
        h('span',{class:'car'},(kids.length||files.length)?(open?'▾':'▸'):''),h('span',{class:'ic',html:open?EX_IC.open:EX_IC.fold}),h('span',{class:'nm'},n.name),h('span',{class:'ct'},n.count||'')));
      if(!open)return;
      for(const ch of kids)walk(ch,depth+1);
      for(const e of files)rows.push(fileRow(e,depth+1));
    };
    for(const r of tree.values())walk(r,0);
    const st=list.scrollTop;
    list.replaceChildren(...rows);
    if(Shelf.scanning&&!Shelf.entries.length)list.append(h('div',{class:'hint',style:'padding:8px 6px'},'フォルダを読み込んでいます…'));
    list.scrollTop=st;
  };
  const inp=h('input',{class:'exflt',type:'text',placeholder:'名前で絞り込み','aria-label':'本棚を名前で絞り込み',value:SIDE.q||''});
  inp.addEventListener('input',()=>{SIDE.q=inp.value;drawList()});
  inp.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Escape'){inp.value='';SIDE.q='';drawList();inp.blur()}});
  const locate=()=>{if(!here){toast('この本のフォルダは本棚に登録されていません',2500);return}SIDE.q='';inp.value='';exExpandTo(here.root,here.dir);drawList();scrollCur()};
  const scrollCur=()=>requestAnimationFrame(()=>{const el=list.querySelector('.exr.cur');if(el)el.scrollIntoView({block:'center'})});
  const tools=h('div',{class:'extools'},inp,
    h('button',{class:'exib',title:'今の本の場所へ','aria-label':'今の本の場所へ',html:EX_IC.locate,onclick:locate}),
    h('button',{class:'exib',title:'すべて折りたたむ','aria-label':'すべて折りたたむ',html:EX_IC.collapse,onclick:()=>{SIDE.open=new Set();drawList()}}));
  const dirPath=path?pdirOf(path):'';
  const crumb=h('div',{class:'excrumb',title:dirPath},...(here?[pbase(here.root)||here.root,...here.dir.split('/').filter(Boolean)]:[pbase(dirPath)||'（場所が分かりません）']).flatMap((p,i,a)=>[i?h('span',{class:'sep'},' › '):null,i===a.length-1?h('b',{},p):p]));
  const prevB=h('button',{disabled:true,title:'同じフォルダの前の本'},'← 前の本'),nextB=h('button',{disabled:true,title:'同じフォルダの次の本'},'次の本 →');
  const shelfB=here?h('button',{title:'本棚の画面でこのフォルダを開く',onclick:()=>revealInShelf(path)},'本棚で開く')
    :path?h('button',{title:'この本のフォルダを本棚に登録します',onclick:async()=>{await addShelfRoot(dirPath);SIDE.selKey=null;renderPanel()}},'このフォルダを本棚に追加'):null;
  body.replaceChildren(h('div',{class:'explorer'},tools,crumb,list,h('div',{class:'exfoot'},prevB,nextB,shelfB)));
  drawList();
  if(fresh)scrollCur();
  Promise.all([siblingBook(c,-1),siblingBook(c,1)]).then(([p,n])=>{
    if(App.cur!==c)return;const lab=t=>t.isDir?t.name:stripExt(t.name);
    if(p){prevB.disabled=false;prevB.title='前の本：'+lab(p);prevB.onclick=()=>openSibling(c,p)}
    if(n){nextB.disabled=false;nextB.title='次の本：'+lab(n);nextB.onclick=()=>openSibling(c,n)}
  });
  SIDE.drawList=drawList;
}
{
  // tabs: 本棚 / サムネイル / 目次
  const tabs=$('#panel .tabs');
  tabs.replaceChildren(...[['shelf','本棚',''],['thumbs','サムネイル','only-pages'],['toc','目次','']].map(([t,l,cl])=>
    h('button',{'data-tab':t,class:cl||null,onclick:()=>{panelTab=t;P_().leftTab=t;Store.saveSoon();renderPanel()}},l)));
  const oRP=renderPanel;
  renderPanel=function(tab=panelTab,body=$('#pbody')){
    const c=App.cur;
    if(body&&body.id==='pbody'){
      if(!tab||tab==='bms'||tab==='notes'||(tab==='thumbs'&&c&&c.reader.kind!=='pages')){panelTab=tab=pickLeftTab()}
      if(tab==='shelf'){
        $$('#panel .tabs button').forEach(b=>b.classList.toggle('on',b.dataset.tab==='shelf'));
        thumbObs&&thumbObs.disconnect();thumbObs=null;
        return renderShelfTab(body);
      }
    }
    return oRP.call(this,tab,body);
  };
  togglePanel=function(force){
    const p=$('#panel');const show=force!=null?force:p.hidden;
    p.hidden=!show;$('#panelResize').hidden=!show;
    if(show){const w=P_().panelWidth;if(w)p.style.width=w+'px';panelTab=pickLeftTab();renderPanel()}
    refreshToolbar();
  };
  // left resize handle
  const rz=h('div',{id:'panelResize',hidden:true});$('#panel').after(rz);let st=null;
  rz.addEventListener('pointerdown',e=>{st={x:e.clientX,w:$('#panel').offsetWidth};rz.setPointerCapture(e.pointerId)});
  rz.addEventListener('pointermove',e=>{if(!st)return;$('#panel').style.width=clamp(st.w+(e.clientX-st.x),200,Math.min(560,innerWidth-360))+'px'});
  rz.addEventListener('pointerup',()=>{if(!st)return;st=null;P_().panelWidth=$('#panel').offsetWidth;Store.saveSoon()});
  // shelf list finished loading -> refresh the tab
  const oRS=renderShelf;renderShelf=function(){oRS.apply(this,arguments);if(App.cur&&!$('#panel').hidden&&panelTab==='shelf'&&SIDE.drawList&&$('#pbody .explorer'))SIDE.drawList()};
}

/* ---------------- right panel ---------------- */
const pickRightTab=t=>(t==='bms'||t==='notes')?t:'bms';
function toggleRightPanel(force){
  const el=$('#rpanel');const show=force!=null?force:el.hidden;
  el.hidden=!show;$('#rpanelResize').hidden=!show;
  $('#b-rpanel')&&$('#b-rpanel').classList.toggle('on',show);
  if(show){
    const w=P_().rightWidth||P_().aiWidth;if(w)el.style.width=w+'px';
    setRightTab(pickRightTab(SIDE.rtab||P_().rightTab));
  }
}
function setRightTab(t){
  t=pickRightTab(t);
  SIDE.rtab=t;P_().rightTab=t;Store.saveSoon();
  $$('#rpanel .rtabs [data-rt]').forEach(b=>b.classList.toggle('on',b.dataset.rt===t));
  $('#b-rpanel')&&$('#b-rpanel').classList.toggle('on',!$('#rpanel').hidden);
  if(App.cur)renderPanel(t,$('#rbody'));
}
function rightOpen(t){if($('#rpanel').hidden){toggleRightPanel(true)}setRightTab(t)}
function rightClose(){toggleRightPanel(false)}
function refreshSide(tab){
  if(!App.cur)return;
  if(!$('#panel').hidden&&panelTab===tab)renderPanel();
  if(!$('#rpanel').hidden&&SIDE.rtab===tab)renderPanel(tab,$('#rbody'));
}
ACTIONS.rpanel=()=>{if(!$('#rpanel').hidden)rightClose();else rightOpen(pickRightTab(P_().rightTab))};
{
  const rp=$('#rpanel');
  const rt=h('div',{class:'tabs rtabs'},...[['bms','しおり'],['notes','メモ']].map(([t,l])=>h('button',{'data-rt':t,onclick:()=>setRightTab(t)},l)),
    h('button',{class:'rx',title:'閉じる',onclick:rightClose},'✕'));
  rp.replaceChildren(rt,h('div',{id:'rbody'}));
  SIDE.rtab=pickRightTab(P_().rightTab);
  // right resize handle
  const rz=$('#rpanelResize');let st=null;
  rz.addEventListener('pointerdown',e=>{st={x:e.clientX,w:rp.offsetWidth};rz.setPointerCapture(e.pointerId)});
  rz.addEventListener('pointermove',e=>{if(!st)return;rp.style.width=clamp(st.w-(e.clientX-st.x),200,Math.min(560,innerWidth-360))+'px'});
  rz.addEventListener('pointerup',()=>{if(!st)return;st=null;P_().rightWidth=rp.offsetWidth;Store.saveSoon()});
  // each panel's button sits right above its panel: left one at the far left, right one at the far right
  const btn=h('button',{'data-act':'rpanel',id:'b-rpanel',class:'ic',title:'右パネル（しおり・メモ）',html:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/></svg>'});
  $('#bar .ui-r').append(btn);
  const lb=$('#b-panel');lb.classList.add('ic');lb.classList.add('only-reader');
  $('#bar .brand').before(lb);
  $('#b-panel').title='左パネル（本棚・サムネイル・目次）（T）';
  // keep the right panel's list in step with the book
  const origAct=window.onTabActivated;window.onTabActivated=function(){origAct&&origAct.apply(this,arguments);if(!$('#rpanel').hidden)renderPanel(SIDE.rtab,$('#rbody'))};
  const oSR=startReader;startReader=async function(){const r=await oSR.apply(this,arguments);if(App.cur&&!$('#rpanel').hidden)renderPanel(SIDE.rtab,$('#rbody'));return r};
  document.head.append(h('style',{},`
#panelResize{width:5px;cursor:col-resize;background:var(--line);flex:none}
#panelResize:hover{background:var(--accent)}
#rbody{flex:1;overflow:auto;padding:8px}
#rbody[hidden],#panelResize[hidden],#rpanelResize[hidden]{display:none!important}
#rpanel .rtabs{display:flex;gap:2px;padding:6px;border-bottom:1px solid var(--line)}
#rpanel .rtabs button{flex:1;justify-content:center;font-size:13px}
#rpanel .rtabs button.rx{flex:none;padding:4px 9px}
#pbody:has(.explorer){padding:0;overflow:hidden;display:flex;flex-direction:column}
.explorer{display:flex;flex-direction:column;flex:1;min-height:0}
.extools{display:flex;gap:4px;padding:8px 8px 6px;align-items:center}
.exflt{flex:1;min-width:0;height:30px;box-sizing:border-box;font-size:12.5px;padding:0 10px}
.exib{width:30px;height:30px;padding:0;display:inline-flex;align-items:center;justify-content:center;flex:none}
.exib svg{width:16px;height:16px}
.excrumb{font-size:11.5px;color:var(--muted);padding:0 10px 6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.excrumb b{color:#d6d2c9;font-weight:500}
.exlist{flex:1;overflow:auto;padding:0 6px 6px;min-height:0}
.exr{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:6px;width:100%;height:28px;padding-right:8px;font-size:12.5px;color:#d6d2c9;white-space:nowrap;border-radius:6px;cursor:pointer}
.exr:hover{background:#ffffff0b}
.exr:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.exr .car{width:12px;flex:none;text-align:center;color:var(--muted);font-size:10px;display:inline-flex;justify-content:center}
.exr .ic{width:16px;height:16px;flex:none;display:inline-flex;color:#a39d92}.exr .ic svg{width:16px;height:16px}
.exr .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis}
.exr .nm small{color:var(--muted);font-size:10.5px}
.exr .ct{font-size:11px;color:var(--muted)}
.exr .kd{font-size:10px;color:#a39d92;border:1px solid #3a3a42;border-radius:4px;padding:0 4px;line-height:15px;flex:none}
.exr .st{width:46px;flex:none;text-align:right;font-size:11px;color:var(--muted)}
.exr .st.done{color:#6cc28a}
.exr.dir.path>.nm{color:#ece6da;font-weight:500}
.exr.cur{background:#3a2d17;color:#f3d7a6;cursor:default}.exr.cur .ic,.exr.cur .st{color:var(--accent)}
.exr .dot{display:block;width:6px;height:6px;border-radius:50%;background:var(--accent)}
.exfoot{display:flex;gap:6px;padding:8px;border-top:1px solid var(--line);flex-wrap:wrap}
.exfoot button{flex:1;font-size:12px;padding:6px 8px;white-space:nowrap}
.exfoot button:disabled{opacity:.35}
@media (max-width:1000px){
  #panel{position:absolute;left:0;top:0;bottom:0;z-index:15;box-shadow:8px 0 24px #0008}
  #rpanel{position:absolute;right:0;top:0;bottom:0;z-index:16;box-shadow:-8px 0 24px #0008}
  #rpanelResize,#panelResize{display:none!important}
}
`));
}

// Ctrl+K entries for the panels
CMDS.push(
  {g:'読む',l:'本棚（左パネル）',f:()=>{panelTab='shelf';P_().leftTab='shelf';togglePanel(true)},w:inReader,al:'ほんだな フォルダ エクスプローラー'},
  {g:'読む',l:'しおりの一覧（右パネル）',f:()=>rightOpen('bms'),w:inReader,al:'ブックマーク'},
  {g:'読む',l:'メモの一覧（右パネル）',f:()=>rightOpen('notes'),w:inReader,al:'付箋 マーカー 赤シート 書き込み'},
  {g:'読む',l:'右パネル（しおり・メモ）',f:()=>ACTIONS.rpanel(),w:inReader,al:'サイドバー'});
{const c=CMDS.find(x=>x.a==='panel');if(c){c.l='左パネル（本棚・サムネイル・目次）';c.al='もくじ サムネイル パネル サイドバー'}}

/* ---------------- edge handles: open / close a panel from the side of the screen ---------------- */
{
  const mk=(id,side)=>{const el=h('button',{id,class:'edgeh '+side,'aria-label':side==='l'?'左パネル':'右パネル'});$('#reader').append(el);return el};
  const L=mk('edgeL','l'),R=mk('edgeR','r');
  const chev=d=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d<0?'M15 6l-6 6 6 6':'M9 6l6 6-6 6'}"/></svg>`;
  L.addEventListener('click',()=>{togglePanel();hideH(L,true)});
  R.addEventListener('click',()=>{ACTIONS.rpanel();hideH(R,true)});
  const T={};
  const hideH=(el,now)=>{clearTimeout(T[el.id]);if(now){el.classList.remove('show');return}T[el.id]=setTimeout(()=>{if(!el.matches(':hover'))el.classList.remove('show')},350)};
  const place=(el,x,y,rr,open,side)=>{
    el.innerHTML=chev(side==='l'?(open?-1:1):(open?1:-1));
    el.title=side==='l'?(open?'左パネルを閉じる（T）':'左パネルを開く（T）'):(open?'右パネルを閉じる':'右パネルを開く（しおり・メモ）');
    const top=clamp(y-rr.top-28,8,rr.height-64);
    el.style.top=top+'px';
    if(side==='l')el.style.left=(x-rr.left)+'px';else el.style.left=(x-rr.left-el.offsetWidth)+'px';
    clearTimeout(T[el.id]);el.classList.add('show');
  };
  document.addEventListener('mousemove',e=>{
    if(document.body.dataset.view!=='reader'||!App.cur||e.buttons)return;
    const rd=$('#reader'),rr=rd.getBoundingClientRect();
    if(e.clientY<rr.top||e.clientY>rr.bottom){hideH(L);hideH(R);return}
    const pOpen=!$('#panel').hidden,rOpen=!$('#rpanel').hidden;
    const lx=pOpen?$('#panel').getBoundingClientRect().right+($('#panelResize').hidden?0:5):rr.left;
    const rx=rOpen?$('#rpanel').getBoundingClientRect().left-($('#rpanelResize').hidden?0:5):rr.right;
    const near=pOpen?22:16;
    if(e.target===L||(e.clientX>=lx-(pOpen?8:0)&&e.clientX<=lx+near))place(L,lx,e.clientY,rr,pOpen,'l');else hideH(L);
    if(e.target===R||(e.clientX<=rx+(rOpen?8:0)&&e.clientX>=rx-near))place(R,rx,e.clientY,rr,rOpen,'r');else hideH(R);
  },{passive:true});
  $('#reader').addEventListener('mouseleave',()=>{hideH(L);hideH(R)});
  document.head.append(h('style',{},`
.edgeh{position:absolute;z-index:30;width:20px;height:56px;padding:0;display:flex;align-items:center;justify-content:center;background:rgba(40,40,46,.95);border:1px solid #3a3a42;color:#e8e4dc;opacity:0;pointer-events:none;transition:opacity .15s;box-shadow:0 2px 10px #0008}
.edgeh.l{border-radius:0 8px 8px 0;border-left:0}
.edgeh.r{border-radius:8px 0 0 8px;border-right:0}
.edgeh.show{opacity:1;pointer-events:auto}
.edgeh:hover{background:var(--accent);color:#1a1510;border-color:var(--accent)}
.edgeh svg{width:14px;height:14px}
#bar>#b-panel{margin-right:2px}
`));
}
