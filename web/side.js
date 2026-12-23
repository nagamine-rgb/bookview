'use strict';
/* Side panels (PC Kindle style):
   left  = TOC only (目次)
   right = メモ (current page textarea) / 一覧 (pages with memos or red-sheets) */
const SIDE={rtab:null};
const P_=()=>Store.data.prefs;

/* ---------------- left panel (TOC only) ---------------- */
function syncTocBtn(){
  const b=$('#b-panel');if(!b)return;
  const r=App.cur&&App.cur.reader;
  const has=!!(r&&r.toc&&r.toc.length);
  b.classList.toggle('dim',!has);
  b.title=has?'目次（T）':'目次（T）：この本には目次がありません';
}
{
  togglePanel=function(force){
    const p=$('#panel');const show=force!=null?force:p.hidden;
    p.hidden=!show;$('#panelResize').hidden=!show;
    if(show){const w=P_().panelWidth;if(w)p.style.width=w+'px';renderPanel('toc',$('#pbody'))}
    refreshToolbar();
  };
  // left resize handle
  const rz=h('div',{id:'panelResize',hidden:true});$('#panel').after(rz);let st=null;
  rz.addEventListener('pointerdown',e=>{st={x:e.clientX,w:$('#panel').offsetWidth};rz.setPointerCapture(e.pointerId)});
  rz.addEventListener('pointermove',e=>{if(!st)return;$('#panel').style.width=clamp(st.w+(e.clientX-st.x),200,Math.min(560,innerWidth-360))+'px'});
  rz.addEventListener('pointerup',()=>{if(!st)return;st=null;P_().panelWidth=$('#panel').offsetWidth;Store.saveSoon()});
}

/* ---------------- right panel (メモ / 本メモ / 一覧) ---------------- */
const pickRightTab=t=>(t==='notes'||t==='book'||t==='list')?t:'notes';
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
  if(tab==='toc'&&!$('#panel').hidden)renderPanel('toc',$('#pbody'));
  if(!$('#rpanel').hidden&&SIDE.rtab===tab)renderPanel(tab,$('#rbody'));
}
ACTIONS.rpanel=()=>{if(!$('#rpanel').hidden)rightClose();else rightOpen(pickRightTab(P_().rightTab))};
{
  const rp=$('#rpanel');
  const rt=h('div',{class:'tabs rtabs'},...[['notes','ページ'],['book','本全体'],['list','一覧']].map(([t,l])=>h('button',{'data-rt':t,onclick:()=>setRightTab(t)},l)),
    h('button',{class:'rx',title:'閉じる',onclick:rightClose},'✕'));
  rp.replaceChildren(rt,h('div',{id:'rbody'}));
  SIDE.rtab=pickRightTab(P_().rightTab);
  // right resize handle
  const rz=$('#rpanelResize');let st=null;
  rz.addEventListener('pointerdown',e=>{st={x:e.clientX,w:rp.offsetWidth};rz.setPointerCapture(e.pointerId)});
  rz.addEventListener('pointermove',e=>{if(!st)return;rp.style.width=clamp(st.w-(e.clientX-st.x),200,Math.min(560,innerWidth-360))+'px'});
  rz.addEventListener('pointerup',()=>{if(!st)return;st=null;P_().rightWidth=rp.offsetWidth;Store.saveSoon()});
  // each panel's button sits right above its panel: left one at the far left, right one at the far right
  const btn=h('button',{'data-act':'rpanel',id:'b-rpanel',class:'ic',title:'右パネル（メモ・一覧）',html:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/></svg>'});
  $('#bar .ui-r').append(btn);
  const lb=$('#b-panel');lb.classList.add('ic');lb.classList.add('only-reader');
  $('#bar .brand').before(lb);
  syncTocBtn();
  // keep panels in step with the active book
  const origAct=window.onTabActivated;
  window.onTabActivated=function(){origAct&&origAct.apply(this,arguments);syncTocBtn();if(!$('#rpanel').hidden)renderPanel(SIDE.rtab,$('#rbody'))};
  const oSR=startReader;
  startReader=async function(){const r=await oSR.apply(this,arguments);syncTocBtn();if(App.cur&&!$('#rpanel').hidden)renderPanel(SIDE.rtab,$('#rbody'));return r};
  document.head.append(h('style',{},`
#panel .phead{display:flex;align-items:center;justify-content:space-between;padding:6px 6px 6px 12px;border-bottom:1px solid var(--line);font-weight:600;font-size:13px}
#panel .phead .rx{padding:4px 9px}
#b-panel.dim{opacity:.42}
#panelResize{width:5px;cursor:col-resize;background:var(--line);flex:none}
#panelResize:hover{background:var(--accent)}
#rbody{flex:1;overflow:auto;padding:8px}
#rbody[hidden],#panelResize[hidden],#rpanelResize[hidden]{display:none!important}
#rpanel .rtabs{display:flex;gap:2px;padding:6px;border-bottom:1px solid var(--line)}
#rpanel .rtabs button{flex:1;justify-content:center;font-size:13px}
#rpanel .rtabs button.rx{flex:none;padding:4px 9px}
@media (max-width:1000px){
  #panel{position:absolute;left:0;top:0;bottom:0;z-index:15;box-shadow:8px 0 24px #0008}
  #rpanel{position:absolute;right:0;top:0;bottom:0;z-index:16;box-shadow:-8px 0 24px #0008}
  #rpanelResize,#panelResize{display:none!important}
}
`));
}

// Ctrl+K entries for the panels
CMDS.push(
  {g:'読む',l:'メモ（右パネル）',f:()=>rightOpen('notes'),w:inReader,al:'メモ ノート 書き込み'},
  {g:'読む',l:'メモ・赤シートの一覧（右パネル）',f:()=>rightOpen('list'),w:inReader,al:'一覧 リスト 赤シート メモ'},
  {g:'読む',l:'右パネル（メモ・一覧）',f:()=>ACTIONS.rpanel(),w:inReader,al:'サイドバー'});
{const c=CMDS.find(x=>x.a==='panel');if(c){c.l='目次（左パネル）';c.al='もくじ パネル サイドバー'}}

/* ---------------- edge handles: open / close a panel from the side of the screen ---------------- */
{
  const mk=(id,side)=>{const el=h('button',{id,class:'edgeh '+side,'aria-label':side==='l'?'目次パネル':'右パネル'});$('#reader').append(el);return el};
  const L=mk('edgeL','l'),R=mk('edgeR','r');
  const chev=d=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d<0?'M15 6l-6 6 6 6':'M9 6l6 6-6 6'}"/></svg>`;
  L.addEventListener('click',()=>{togglePanel();hideH(L,true)});
  R.addEventListener('click',()=>{ACTIONS.rpanel();hideH(R,true)});
  const T={};
  const hideH=(el,now)=>{clearTimeout(T[el.id]);if(now){el.classList.remove('show');return}T[el.id]=setTimeout(()=>{if(!el.matches(':hover'))el.classList.remove('show')},350)};
  const place=(el,x,y,rr,open,side)=>{
    el.innerHTML=chev(side==='l'?(open?-1:1):(open?1:-1));
    el.title=side==='l'?(open?'目次を閉じる（T）':'目次を開く（T）'):(open?'右パネルを閉じる':'右パネルを開く（メモ・一覧）');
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
