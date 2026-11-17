'use strict';
/* Side panels (see docs/左右パネル案.md)
   left  = getting around: 本棚 / サムネイル / 目次
   right = your own work:  しおり / メモ / AI   (the AI panel became the right panel) */
const SIDE={rtab:null,sel:null,selKey:null,open:new Set()};
const P_=()=>Store.data.prefs;

/* ---------------- left panel ---------------- */
function pickLeftTab(){
  const r=App.cur&&App.cur.reader;let t=panelTab||P_().leftTab;
  if(!t||t==='bms'||t==='notes')t=r&&r.toc&&r.toc.length?'toc':(r&&r.kind==='pages'?'thumbs':'shelf');
  if(t==='thumbs'&&r&&r.kind!=='pages')t='toc';
  return t;
}
function renderShelfTab(body){
  const c=App.cur;if(!c)return;
  if(!isNative){body.replaceChildren(h('div',{class:'hint'},'本棚はWindowsアプリ版で使えます。'));return}
  const loc=h('div',{id:'locBar'});
  const roots=shelfRoots();
  if(!roots.length){
    body.replaceChildren(loc,h('div',{class:'hint',style:'padding:10px 4px'},'本棚にフォルダがまだありません。上の「このフォルダを本棚に追加」か、本棚の画面の「＋ 追加」で登録すると、ここに一覧が出ます。'));
    renderLoc();return;
  }
  if(!Shelf.entries.length&&!Shelf.scanning)scanShelf();
  const path=c.meta.path,here=path?shelfLoc(path):null;
  if(!SIDE.sel||SIDE.selKey!==c.key||!roots.includes(SIDE.sel.root)){
    SIDE.selKey=c.key;SIDE.sel=here?{root:here.root,dir:here.dir}:{root:roots[0],dir:''};SIDE.open=new Set();
    const r0=SIDE.sel.root;SIDE.open.add(r0+'\u0001');let d='';
    for(const part of SIDE.sel.dir.split('/').filter(Boolean)){d=d?d+'/'+part:part;SIDE.open.add(r0+'\u0001'+d)}
  }
  const sel=SIDE.sel;
  // folder tree (only opened branches are drawn, so big libraries stay light)
  const tree=shelfTree();const rows=[];let selRow=null;
  const walk=(n,depth)=>{
    const k=n.root+'\u0001'+n.dir;const kids=[...n.kids.values()].sort((a,b)=>natSort(a.name,b.name));const open=SIDE.open.has(k);
    const isSel=sel.root===n.root&&sel.dir===n.dir;
    const row=h('div',{class:'stn'+(isSel?' on':''),style:`padding-left:${4+depth*13}px`,title:n.dir||n.root,onclick:()=>{SIDE.sel={root:n.root,dir:n.dir};SIDE.open.add(k);renderPanel()}},
      h('span',{class:'car',onclick:ev=>{if(!kids.length)return;ev.stopPropagation();open?SIDE.open.delete(k):SIDE.open.add(k);renderPanel()}},kids.length?(open?'▾':'▸'):''),
      h('span',{class:'fi',html:svg('folder')}),h('span',{class:'nm'},n.name),h('span',{class:'c'},n.count||''));
    if(isSel)selRow=row;rows.push(row);
    if(open)for(const ch of kids)walk(ch,depth+1);
  };
  for(const r of tree.values())walk(r,0);
  // books directly in the selected folder
  const norm=s=>(s||'').replace(/\\/g,'/').toLowerCase();const me=norm(path);
  const ents=Shelf.entries.filter(e=>!e.missing&&e.root===sel.root&&e.dir===sel.dir).sort((a,b)=>natSort(a.name,b.name));
  const books=h('div',{class:'sbooks'});let curCard=null;
  const obs=new IntersectionObserver(es=>{for(const en of es)if(en.isIntersecting){obs.unobserve(en.target);loadCover(en.target._e,en.target)}},{root:body,rootMargin:'300px'});
  for(const e of ents){const card=shelfCard(e,obs);if(norm(e.path)===me){card.classList.add('cur');curCard=card}books.append(card)}
  const hasSub=(()=>{let n=tree.get(sel.root);for(const part of sel.dir.split('/').filter(Boolean)){n=n&&n.kids.get(part)}return!!(n&&n.kids.size)})();
  const title=h('div',{class:'sbt'},(sel.dir?pbase(sel.dir):pbase(sel.root)||sel.root),h('span',{},`${ents.length}冊`));
  body.replaceChildren(loc,h('div',{class:'stree'},...rows),title,
    ents.length?books:h('div',{class:'hint',style:'padding:6px 4px'},Shelf.scanning?'フォルダを読み込んでいます…':hasSub?'このフォルダには本が直接入っていません。上のフォルダを開いてください。':'このフォルダに本はありません。'));
  renderLoc();
  requestAnimationFrame(()=>{selRow&&selRow.scrollIntoView({block:'nearest'});curCard&&curCard.scrollIntoView({block:'nearest'})});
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
  const oRS=renderShelf;renderShelf=function(){oRS.apply(this,arguments);if(App.cur&&!$('#panel').hidden&&panelTab==='shelf')renderPanel()};
}

/* ---------------- right panel ---------------- */
function setRightTab(t){
  SIDE.rtab=t;P_().rightTab=t;Store.saveSoon();
  $$('#ai .rtabs [data-rt]').forEach(b=>b.classList.toggle('on',b.dataset.rt===t));
  $('#aiPane').hidden=t!=='ai';$('#rbody').hidden=t==='ai';
  const open=!$('#ai').hidden;
  $('#b-ai').classList.toggle('on',open&&t==='ai');$('#b-rpanel')&&$('#b-rpanel').classList.toggle('on',open);
  if(t==='ai'){
    if(App.cur){fillModelSelect();if(Chat.key!==App.cur.key)chatReset();setScope(aiScope())}
    setTimeout(()=>{const ta=$('#aiText');ta&&!$('#aiPane').hidden&&ta.focus()},30);
  }else if(App.cur)renderPanel(t,$('#rbody'));
}
function rightOpen(t){if($('#ai').hidden){toggleAI(true)}setRightTab(t)}
function rightClose(){toggleAI(false);$('#b-ai').classList.remove('on');$('#b-rpanel')&&$('#b-rpanel').classList.remove('on')}
function refreshSide(tab){
  if(!App.cur)return;
  if(!$('#panel').hidden&&panelTab===tab)renderPanel();
  if(!$('#ai').hidden&&SIDE.rtab===tab&&tab!=='ai')renderPanel(tab,$('#rbody'));
}
ACTIONS.ai=()=>{if(!$('#ai').hidden&&SIDE.rtab==='ai')rightClose();else rightOpen('ai')};
ACTIONS.rpanel=()=>{if(!$('#ai').hidden)rightClose();else rightOpen(P_().rightTab||'bms')};
{
  const ai=$('#ai');
  const x=ai.querySelector('.aihead [data-act=ai]');if(x)x.remove();
  const pane=h('div',{id:'aiPane'},...ai.children);
  const rt=h('div',{class:'tabs rtabs'},...[['bms','しおり'],['notes','メモ'],['ai','AI']].map(([t,l])=>h('button',{'data-rt':t,onclick:()=>setRightTab(t)},l)),
    h('button',{class:'rx',title:'閉じる',onclick:rightClose},'✕'));
  ai.replaceChildren(rt,pane,h('div',{id:'rbody',hidden:true}));
  SIDE.rtab=P_().rightTab||'bms';
  // top bar: a button for the right panel next to AI
  const btn=h('button',{'data-act':'rpanel',id:'b-rpanel',class:'ic',title:'右パネル（しおり・メモ・AI）',html:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/></svg>'});
  const aiB=$('#b-ai');aiB.before(btn);aiB.title='AIチャット（A）：右パネルのAIを開く';
  $('#b-panel').title='左パネル（本棚・サムネイル・目次）（T）';
  // keep the right panel's list in step with the book
  const origAct=window.onTabActivated;window.onTabActivated=function(){origAct&&origAct.apply(this,arguments);if(!$('#ai').hidden&&SIDE.rtab!=='ai')renderPanel(SIDE.rtab,$('#rbody'))};
  const oSR=startReader;startReader=async function(){const r=await oSR.apply(this,arguments);if(App.cur&&!$('#ai').hidden&&SIDE.rtab!=='ai')renderPanel(SIDE.rtab,$('#rbody'));return r};
  document.head.append(h('style',{},`
#panelResize{width:5px;cursor:col-resize;background:var(--line);flex:none}
#panelResize:hover{background:var(--accent)}
#aiPane{display:flex;flex-direction:column;flex:1;min-height:0}
#rbody{flex:1;overflow:auto;padding:8px}
#aiPane[hidden],#rbody[hidden],#panelResize[hidden]{display:none!important}
#ai .rtabs{display:flex;gap:2px;padding:6px;border-bottom:1px solid var(--line)}
#ai .rtabs button{flex:1;justify-content:center;font-size:13px}
#ai .rtabs button.rx{flex:none;padding:4px 9px}
#locBar{display:flex;flex-direction:column;gap:6px;padding:4px 2px 10px;border-bottom:1px solid var(--line);margin-bottom:6px;font-size:12px;color:var(--muted)}
.stree{max-height:42%;overflow:auto;border-bottom:1px solid var(--line);padding-bottom:6px;margin-bottom:8px}
.stn{display:flex;align-items:center;gap:5px;padding:4px 4px;border-radius:6px;cursor:pointer;font-size:12.5px;color:#d6d2c9;min-width:0}
.stn:hover{background:#ffffff0a}.stn.on{background:#2e2619;color:var(--accent)}
.stn .car{width:12px;flex:none;color:var(--muted);text-align:center}
.stn .fi{width:14px;height:14px;flex:none;opacity:.75}.stn .fi svg{width:14px;height:14px}
.stn .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.stn .c{font-size:11px;color:var(--muted)}
.sbt{display:flex;align-items:baseline;gap:8px;font-size:13px;font-weight:600;padding:0 2px 8px;color:#e8e4dc}.sbt span{font-size:11px;color:var(--muted);font-weight:400}
.sbooks{display:grid;grid-template-columns:repeat(auto-fill,minmax(82px,1fr));gap:12px 8px}
.sbooks .book .bt{font-size:11px}
.sbooks .book.cur .cv{outline:3px solid var(--accent);outline-offset:2px}
@media (max-width:1000px){
  #panel{position:absolute;left:0;top:0;bottom:0;z-index:15;box-shadow:8px 0 24px #0008}
  #ai{position:absolute;right:0;top:0;bottom:0;z-index:16;box-shadow:-8px 0 24px #0008}
  #aiResize,#panelResize{display:none!important}
}
`));
}

// Ctrl+K entries for the panels
CMDS.push(
  {g:'読む',l:'本棚（左パネル）',f:()=>{panelTab='shelf';P_().leftTab='shelf';togglePanel(true)},w:inReader,al:'ほんだな フォルダ エクスプローラー'},
  {g:'読む',l:'しおりの一覧（右パネル）',f:()=>rightOpen('bms'),w:inReader,al:'ブックマーク'},
  {g:'読む',l:'メモの一覧（右パネル）',f:()=>rightOpen('notes'),w:inReader,al:'付箋 マーカー 赤シート 書き込み'},
  {g:'読む',l:'右パネル（しおり・メモ・AI）',f:()=>ACTIONS.rpanel(),w:inReader,al:'サイドバー'});
{const c=CMDS.find(x=>x.a==='panel');if(c){c.l='左パネル（本棚・サムネイル・目次）';c.al='もくじ サムネイル パネル サイドバー'}}
