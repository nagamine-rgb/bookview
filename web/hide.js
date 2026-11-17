'use strict';
/* Red-sheet study (active recall): hide words (EPUB/text: select text) or areas (PDF/images: drag a box),
   then turn on study mode and peel the sheets off one by one. Each item can be marked "覚えた" (known). */
AN.study=false;AN.rev=new Set();
const HIDE_RED='#d93030';
function hideItems(k,key,create){const d=AN.data.get(k);if(!d)return null;let pg=d.pages[key];if(!pg){if(!create)return null;pg=d.pages[key]={}}pg.hide=pg.hide||[];return pg.hide}
const skipKnown=()=>!!anCfg().skipKnown;
const isCovered=it=>AN.study&&!AN.rev.has(it.id)&&!(skipKnown()&&it.known);
const hideNewId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);

/* ---- EPUB / text ---- */
function hideCreateSel(c,si){
  if(si.q.length>HL_MAX){toast(`一度に隠せるのは${HL_MAX}文字までです`,2500);return}
  const r=c.reader,k=c.key,key='c'+r.ci;const before=snapPage(AN.data.get(k),key);
  const list=hideItems(k,key,true);
  for(let i=list.length-1;i>=0;i--)if(list[i].s<si.e&&list[i].e>si.s)list.splice(i,1);
  list.push({id:hideNewId(),s:si.s,e:si.e,q:si.q,t:Date.now()});list.sort((a,b)=>a.s-b.s);
  anPush(k,key,before);anSaveSoon(k);
  try{r.doc.getSelection().removeAllRanges()}catch(e){}
  hlApply(true);anPanelRefresh();hideFirstTip();
}
function hideApplyReflow(doc,k,ci){
  if(!doc.getElementById('bvhidecss'))doc.head.append(Object.assign(doc.createElement('style'),{id:'bvhidecss',textContent:`
mark.bvhide{background:transparent!important;color:${HIDE_RED}!important;border-bottom:2px dotted ${HIDE_RED};padding:0 1px;border-radius:2px;cursor:pointer}
mark.bvhide.known::after{content:"✓";font-size:.65em;color:#2a9b4a;vertical-align:super;margin-inline-start:1px}
html.bvstudy mark.bvhide.cov{background:${HIDE_RED}!important;color:transparent!important;-webkit-text-fill-color:transparent;border-bottom-color:transparent;box-shadow:0 0 0 1px ${HIDE_RED}}
html.bvstudy mark.bvhide.cov *{color:transparent!important;-webkit-text-fill-color:transparent}
html.bvstudy mark.bvhide.cov::after{content:none}
html.bvstudy ruby:has(mark.bvhide.cov) rt{visibility:hidden}
html.bvstudy mark.bvhide:not(.cov){background:rgba(217,48,48,.12)!important;color:inherit!important}
`}));
  doc.documentElement.classList.toggle('bvstudy',AN.study);
  const list=hideItems(k,'c'+ci)||[];
  wrapMarks(doc,list,it=>{const m=doc.createElement('mark');m.className='bvhide'+(it.known?' known':'')+(isCovered(it)?' cov':'');m.dataset.id=it.id;return m});
  stUpdate();
}
function hideMarkClick(m){
  const c=App.cur;if(!c||c.reader.kind!=='reflow')return;
  const key='c'+c.reader.ci;const it=(hideItems(c.key,key)||[]).find(x=>x.id===m.dataset.id);if(!it)return;
  const rectOf=()=>{const ms=c.reader.doc.querySelectorAll(`mark.bvhide[data-id="${it.id}"]`);const fr=c.reader.ifr.getBoundingClientRect();const r0=(ms[ms.length-1]||m).getBoundingClientRect();return new DOMRect(fr.left+r0.left,fr.top+r0.top,r0.width,r0.height)};
  hideItemClick(c,key,it,rectOf);
}

/* ---- PDF / images ---- */
function hidePageRender(L){
  const d=AN.data.get(L._k);const pg=d&&d.pages[L._p];const list=pg&&pg.hide||[];
  for(const it of list){
    const el=h('div',{class:'anhide'+(isCovered(it)?' cov':'')+(it.known?' known':'')+(AN.study||AN.mode?' live':''),style:`left:${it.x*100}%;top:${it.y*100}%;width:${it.w*100}%;height:${it.h*100}%`});
    el.dataset.id=it.id;
    if(AN.study||AN.mode){
      el.addEventListener('pointerdown',e=>{if(AN.mode&&anCfg().tool!=='hide'&&!AN.study)return;e.stopPropagation()});
      el.addEventListener('click',e=>{if(!AN.study&&!['hide','eraser'].includes(anCfg().tool))return;e.stopPropagation();hideItemClick(App.cur,L._p,it,()=>el.getBoundingClientRect())});
    }
    L.append(el);
  }
  stUpdate();
}
function hideDrag(L,e,before,x0,y0){
  const k=L._k,p=L._p;
  const box=h('div',{class:'anhide drawing'});L.append(box);
  const pos=ev=>{const r=L.getBoundingClientRect();return[clamp((ev.clientX-r.left)/r.width,0,1),clamp((ev.clientY-r.top)/r.height,0,1)]};
  let x1=x0,y1=y0;
  const draw=()=>{Object.assign(box.style,{left:Math.min(x0,x1)*100+'%',top:Math.min(y0,y1)*100+'%',width:Math.abs(x1-x0)*100+'%',height:Math.abs(y1-y0)*100+'%'})};draw();
  const mv=ev=>{[x1,y1]=pos(ev);draw()};
  const up=()=>{
    L.removeEventListener('pointermove',mv);L.removeEventListener('pointerup',up);L.removeEventListener('pointercancel',up);box.remove();
    if(Math.abs(x1-x0)*L._w<8||Math.abs(y1-y0)*L._h<6)return;
    const d=AN.data.get(k);pageOf(d,p,true);const list=hideItems(k,p,true);
    list.push({id:hideNewId(),x:+Math.min(x0,x1).toFixed(4),y:+Math.min(y0,y1).toFixed(4),w:+Math.abs(x1-x0).toFixed(4),h:+Math.abs(y1-y0).toFixed(4),t:Date.now()});
    anPush(k,p,before);anSaveSoon(k);anRender();anPanelRefresh();hideFirstTip();
  };
  L.addEventListener('pointermove',mv);L.addEventListener('pointerup',up);L.addEventListener('pointercancel',up);
}

/* ---- shared: peel / grade / delete ---- */
function hideRefresh(){const c=App.cur;if(!c)return;if(c.reader.kind==='pages')anRender();else hlApply(true)}
function hideItemClick(c,key,it,rectOf){
  if(!c)return;
  if(isCovered(it)){AN.rev.add(it.id);hideRefresh();stUpdate();requestAnimationFrame(()=>hideGradePop(c,key,it,rectOf()));return}
  hideGradePop(c,key,it,rectOf());
}
function hideGradePop(c,key,it,rect){
  const pop=$('#hlPop');pop.className='hlpop';
  const k=c.key;
  const grade=v=>{const before=snapPage(AN.data.get(k),key);if(!!it.known===v){hlHidePop();return}it.known=v||undefined;anPush(k,key,before);anSaveSoon(k);hlHidePop();hideRefresh();anPanelRefresh()};
  pop.replaceChildren(
    h('div',{class:'hlrow'},
      h('button',{class:'okbtn'+(it.known?' on':''),title:'覚えた（「覚えたものは隠さない」をオンにすると次から隠しません）',onclick:()=>grade(true)},'✓ 覚えた'),
      h('button',{class:'ngbtn'+(!it.known?' on':''),title:'まだ覚えていない',onclick:()=>grade(false)},'✗ まだ'),
      AN.study&&!isCovered(it)?h('button',{title:'もう一度赤シートをかぶせる',onclick:()=>{AN.rev.delete(it.id);hlHidePop();hideRefresh()}},'隠し直す'):null,
      h('button',{class:'del',title:'この「隠す」を削除（Ctrl+Z で戻せます）',onclick:()=>{
        const list=hideItems(k,key)||[];const i=list.indexOf(it);if(i<0)return;anPush(k,key);list.splice(i,1);anSaveSoon(k);hlHidePop();hideRefresh();anPanelRefresh();toast('削除しました（Ctrl+Z で元に戻せます）',1800)}},'削除')));
  pop.hidden=false;const pw=pop.offsetWidth,ph=pop.offsetHeight;
  let top=rect.top-ph-8;if(top<56)top=rect.bottom+8;
  pop.style.left=clamp(rect.left+rect.width/2-pw/2,8,innerWidth-pw-8)+'px';pop.style.top=clamp(top,56,innerHeight-ph-8)+'px';
}
function hideFirstTip(){const cf=anCfg();if(cf.seenHideTip)return;cf.seenHideTip=true;Store.saveSoon();toast('隠しました。H キー（赤シートのボタン）で暗記モードにすると、赤シートで隠れます',4500)}

/* ---- study mode ---- */
function viewItems(){
  const c=App.cur;if(!c)return[];const d=AN.data.get(c.key);if(!d)return[];const r=c.reader;
  if(r.kind==='pages'){const out=[];for(const p of r.spreads[r.si]){const pg=d.pages[p];for(const it of(pg&&pg.hide||[]))out.push({it,key:p})}return out.sort((a,b)=>a.key-b.key||a.it.y-b.it.y||a.it.x-b.it.x)}
  const pg=d.pages['c'+r.ci];return(pg&&pg.hide||[]).map(it=>({it,key:'c'+r.ci}));
}
function stUpdate(){
  const el=$('#stCount');if(!el)return;
  if(!AN.study){el.textContent='';return}
  const v=viewItems();const where=App.cur&&App.cur.reader.kind==='pages'?'このページ':'この章';
  if(!v.length){el.textContent=`${where}に隠した所はありません`;return}
  const left=v.filter(x=>isCovered(x.it)).length,known=v.filter(x=>x.it.known).length;
  el.textContent=`${where}：残り ${left} / ${v.length}　覚えた ${known}`;
}
function stSet(on){
  if(on&&!App.cur)return;
  AN.study=!!on;AN.rev.clear();
  $('#stBar').hidden=!AN.study;$('#b-study').classList.toggle('on',AN.study);
  hlHidePop();hideRefresh();stUpdate();
  if(AN.study&&!viewItems().length)toast(App.cur.reader.kind==='pages'?'隠すには、書き込みモード（M）の「隠す」でドラッグして囲みます':'隠すには、文字を選んで「隠す」を押します',3500);
}
function stRevealNext(){
  if(!AN.study){stSet(true);return}
  const v=viewItems().filter(x=>isCovered(x.it));
  if(!v.length){toast('このページはすべてめくりました',1500);return}
  AN.rev.add(v[0].it.id);hideRefresh();stUpdate();
}
ACTIONS.study=()=>stSet(!AN.study);
{
  document.head.append(h('style',{},`
.anhide{position:absolute;box-sizing:border-box;border:1.5px dashed rgba(217,48,48,.65);border-radius:3px;pointer-events:none}
.anhide.live{pointer-events:auto;cursor:pointer}
.anhide.cov{background:${HIDE_RED};border:1px solid #b82020;box-shadow:inset 0 0 0 1px rgba(255,255,255,.18),0 1px 3px #0004}
.anhide.cov:hover{background:#e04444}
.anhide.known:not(.cov)::after{content:"✓";position:absolute;right:-6px;top:-9px;font:700 12px/16px sans-serif;color:#fff;background:#2a9b4a;border-radius:50%;width:16px;text-align:center}
.anhide.drawing{background:rgba(217,48,48,.35);border:1.5px solid ${HIDE_RED}}
.anl.on.t-hide{cursor:crosshair}
#stBar{position:absolute;left:50%;top:14px;transform:translateX(-50%);z-index:9;background:rgba(24,24,28,.96);border:1px solid var(--line);border-left:4px solid ${HIDE_RED};border-radius:12px;box-shadow:0 6px 24px #0008;padding:6px 8px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:12px;color:#d6d2c9;max-width:calc(100% - 28px)}
#stBar button{padding:3px 8px;font-size:12px;border-color:var(--line)}
#stBar b{color:#ff8a80}
#stCount{min-width:150px;font-variant-numeric:tabular-nums}
#stBar label{display:flex;align-items:center;gap:4px;color:var(--muted);white-space:nowrap}
#hlPop .okbtn.on{background:#2a9b4a;border-color:#2a9b4a;color:#fff}
#hlPop .ngbtn.on{background:#5a3330;border-color:#7a3c36;color:#fff}
#hlPop .hidebtn{color:#ff9a90;border-color:#6a3330}
`));
  const skip=h('input',{type:'checkbox'});skip.checked=!!anCfg().skipKnown;
  skip.addEventListener('change',()=>{anCfg().skipKnown=skip.checked;Store.saveSoon();hideRefresh();stUpdate();skip.blur()});
  const bar=h('div',{id:'stBar',class:'floatbar',hidden:true},
    h('span',{class:'grip'}),h('b',{},'暗記'),h('span',{id:'stCount'}),
    h('button',{title:'隠れている所を順に1つめくる（V）',onclick:stRevealNext},'次をめくる'),
    h('button',{title:'このページ（章）の赤シートをすべてめくる',onclick:()=>{for(const x of viewItems())AN.rev.add(x.it.id);hideRefresh();stUpdate()}},'すべてめくる'),
    h('button',{title:'このページ（章）にもう一度すべて赤シートをかぶせる',onclick:()=>{for(const x of viewItems())AN.rev.delete(x.it.id);hlHidePop();hideRefresh();stUpdate()}},'すべて隠す'),
    h('label',{title:'「✓ 覚えた」にした所は隠さずに表示します（苦手な所だけ練習できます）'},skip,'覚えた所は隠さない'),
    h('button',{title:'暗記モードを終える（H）',onclick:()=>stSet(false)},'完了'));
  $('#reader').append(bar);makeFloatDraggable(bar,'study');
  const btn=h('button',{'data-act':'study',id:'b-study',title:'暗記モード（H）：隠した所を赤シートで隠し、クリックでめくる',html:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><rect x="6" y="9" width="7" height="2.6" rx=".6" fill="#d93030" stroke="none"/><rect x="6" y="13" width="11" height="2.6" rx=".6" fill="#d93030" stroke="none"/></svg>'});
  ($('#b-note')||$('#b-bm')).after(btn);
  const kf=e=>{
    if(document.body.dataset.view!=='reader'||!$('#modal').hidden||e.ctrlKey||e.metaKey||e.altKey||e.isComposing)return;
    const t=e.target;if(t&&((t.tagName==='INPUT'&&t.type!=='range')||t.tagName==='TEXTAREA'||t.tagName==='SELECT'))return;
    if(e.key==='h'||e.key==='H'){e.preventDefault();ACTIONS.study()}
    else if((e.key==='v'||e.key==='V')&&AN.study){e.preventDefault();stRevealNext()}
  };
  document.addEventListener('keydown',kf);extraKeys.push(kf);
  KEYS.push(['H / V','暗記モード（赤シート）のオン・オフ ／ 隠れている所を順に1つめくる']);
  const origNav=afterNav;afterNav=function(){origNav();stUpdate()};
  const origStart=startReader;startReader=async function(o){if(AN.study)stSet(false);return origStart.apply(this,arguments)};
  const origAct=window.onTabActivated;window.onTabActivated=function(){if(AN.study)stSet(false);origAct&&origAct.apply(this,arguments)};
  const origClose=closeReader;closeReader=function(t){if((!t||t===App.cur)&&AN.study)stSet(false);origClose(t)};
  const sv=showView;showView=function(v){if(v!=='reader'&&AN.study)stSet(false);return sv.apply(this,arguments)};
}
