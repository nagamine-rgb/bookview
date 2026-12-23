'use strict';
/* Simple study filter mode:
   - Toggle ON/OFF with H or the toolbar button (remembered per book).
   - Color is configurable from Settings (red / white / black / green / blue) and applies immediately to all existing filters.
   - When ON: drag on the page to draw a rectangle; click a rectangle to reveal/re-hide; right-click to delete (Ctrl+Z to undo).
   - When OFF: existing rectangles show as dashed outlines. */
const HIDE_COLORS={
  red:  {name:'赤', bg:'#d93030', hover:'#e34747', bd:'#b82020', dash:'rgba(217,48,48,.65)', draw:'rgba(217,48,48,.35)', rev:'rgba(217,48,48,.14)'},
  white:{name:'白', bg:'#ffffff', hover:'#f2f2f2', bd:'#8c8c96', dash:'rgba(130,130,145,.8)', draw:'rgba(255,255,255,.55)', rev:'rgba(160,160,175,.18)'},
  black:{name:'黒', bg:'#141418', hover:'#24242b', bd:'#555562', dash:'rgba(120,120,135,.75)', draw:'rgba(20,20,24,.45)', rev:'rgba(120,120,135,.18)'},
  green:{name:'緑', bg:'#248f48', hover:'#2ea355', bd:'#1b6e37', dash:'rgba(36,143,72,.65)', draw:'rgba(36,143,72,.35)', rev:'rgba(36,143,72,.14)'},
  blue: {name:'青', bg:'#2a64c8', hover:'#3774de', bd:'#1f4d9c', dash:'rgba(42,100,200,.65)', draw:'rgba(42,100,200,.35)', rev:'rgba(42,100,200,.14)'},
};
const HL_MAX=3000;
const hideNewId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
function hideColorKey(){const k=Store.data.prefs.hideColor;return HIDE_COLORS[k]?k:'red'}
function hideColorObj(){return HIDE_COLORS[hideColorKey()]}
function reflowHideCss(c){return `
mark.bvhide{background:transparent!important;color:inherit!important;border-bottom:1.5px dashed ${c.dash};padding:0 1px;border-radius:2px}
html.bvstudy mark.bvhide{cursor:pointer}
html.bvstudy mark.bvhide.cov{background:${c.bg}!important;color:transparent!important;-webkit-text-fill-color:transparent;border-bottom-color:transparent;box-shadow:0 0 0 1px ${c.bd}}
html.bvstudy mark.bvhide.cov *{color:transparent!important;-webkit-text-fill-color:transparent}
html.bvstudy ruby:has(mark.bvhide.cov) rt{visibility:hidden}
html.bvstudy mark.bvhide:not(.cov){background:${c.rev}!important}
`}
function applyHideColor(){
  const c=hideColorObj(),r=document.documentElement.style;
  r.setProperty('--hide-bg',c.bg);
  r.setProperty('--hide-hover',c.hover);
  r.setProperty('--hide-bd',c.bd);
  r.setProperty('--hide-dash',c.dash);
  r.setProperty('--hide-draw',c.draw);
  // update any open reflow iframe immediately
  for(const t of App.tabs||[]){
    const doc=t.reader&&t.reader.doc;
    const st=doc&&doc.getElementById('bvhidecss');
    if(st)st.textContent=reflowHideCss(c);
  }
}
window.HIDE_COLORS=HIDE_COLORS;
window.hideColorKey=hideColorKey;
window.applyHideColor=applyHideColor;

function hideItems(k,key,create){
  const d=AN.data.get(k);if(!d)return null;
  let pg=d.pages[key];
  if(!pg){if(!create)return null;pg=d.pages[key]={}}
  pg.hide=pg.hide||[];
  return pg.hide;
}
const isStudyOn=c=>!!(c&&c.meta&&c.meta.opts&&c.meta.opts.study);
const isCovered=it=>AN.study&&!AN.rev.has(it.id);

/* ---- PDF / images ---- */
function hideRenderPages(){
  const c=App.cur;if(!c||c.reader.kind!=='pages')return;
  const r=c.reader,box=r.box;if(!box)return;
  box.querySelectorAll(':scope > .anl').forEach(e=>e.remove());
  const d=AN.data.get(c.key);
  if(!d){anLoad(c.key).then(()=>{if(App.cur===c)hideRenderPages()});return}
  const g=r.spreads[r.si];if(!g)return;
  const els=[...box.children].filter(e=>e.classList.contains('pg'));
  els.forEach((el,i)=>{
    const p=g[i];if(p==null||el.classList.contains('errpg'))return;
    const L=h('div',{class:'anl'+(AN.study?' on':'')});
    L._k=c.key;L._p=String(p);L._w=el.offsetWidth;L._h=el.offsetHeight;
    Object.assign(L.style,{left:el.offsetLeft+'px',top:el.offsetTop+'px',width:L._w+'px',height:L._h+'px'});
    const list=hideItems(c.key,L._p)||[];
    for(const it of list){
      const rx=h('div',{class:'anhide'+(isCovered(it)?' cov':'')+(AN.study?' live':''),style:`left:${it.x*100}%;top:${it.y*100}%;width:${it.w*100}%;height:${it.h*100}%`,title:AN.study?'クリックでめくる／隠す・右クリックで削除':''});
      if(AN.study){
        rx.addEventListener('pointerdown',e=>{if(e.button===0)e.stopPropagation()});
        rx.addEventListener('click',e=>{
          e.stopPropagation();
          if(AN.rev.has(it.id))AN.rev.delete(it.id);else AN.rev.add(it.id);
          rx.classList.toggle('cov',isCovered(it));
        });
        rx.addEventListener('contextmenu',e=>{
          e.preventDefault();e.stopPropagation();
          const arr=hideItems(L._k,L._p)||[];const idx=arr.indexOf(it);if(idx<0)return;
          anPush(L._k,L._p);arr.splice(idx,1);AN.rev.delete(it.id);anSaveSoon(L._k);
          hideRenderPages();if(typeof syncRecentNote==='function')syncRecentNote(App.cur,L._p);window.refreshSide&&refreshSide('list');toast('削除しました（Ctrl+Z で元に戻せます）',1800);
        });
      }
      L.append(rx);
    }
    if(AN.study)wireHideDraw(L);
    box.append(L);
  });
}
function wireHideDraw(L){
  const pos=e=>{const r=L.getBoundingClientRect();return[clamp((e.clientX-r.left)/r.width,0,1),clamp((e.clientY-r.top)/r.height,0,1)]};
  L.addEventListener('pointerdown',e=>{
    if(!AN.study||e.button!==0||e.target!==L)return;
    e.stopPropagation();e.preventDefault();
    const k=L._k,p=L._p,d=AN.data.get(k);if(!d)return;
    L.setPointerCapture(e.pointerId);
    const before=snapPage(d,p);
    const sx=e.clientX,sy=e.clientY;
    const[x0,y0]=pos(e);
    let x1=x0,y1=y0,box=null;
    const draw=()=>{
      if(!box){box=h('div',{class:'anhide drawing'});L.append(box)}
      Object.assign(box.style,{left:Math.min(x0,x1)*100+'%',top:Math.min(y0,y1)*100+'%',width:Math.abs(x1-x0)*100+'%',height:Math.abs(y1-y0)*100+'%'});
    };
    const mv=ev=>{
      [x1,y1]=pos(ev);
      if(box||Math.abs(ev.clientX-sx)+Math.abs(ev.clientY-sy)>=4)draw();
    };
    const up=ev=>{
      L.removeEventListener('pointermove',mv);L.removeEventListener('pointerup',up);L.removeEventListener('pointercancel',up);
      if(box)box.remove();
      const moved=Math.abs(ev.clientX-sx)+Math.abs(ev.clientY-sy);
      if(moved<6){
        const st=App.cur&&App.cur.stage;
        if(st){const sr=st.getBoundingClientRect(),fx=(ev.clientX-sr.left)/sr.width;if(fx<0.3)goLeft();else if(fx>0.7)goRight()}
        if(typeof footShow==='function')footShow();
        return;
      }
      if(Math.abs(x1-x0)*L._w<8||Math.abs(y1-y0)*L._h<6)return;
      const list=hideItems(k,p,true);
      list.push({id:hideNewId(),x:+Math.min(x0,x1).toFixed(4),y:+Math.min(y0,y1).toFixed(4),w:+Math.abs(x1-x0).toFixed(4),h:+Math.abs(y1-y0).toFixed(4),t:Date.now()});
      anPush(k,p,before);anSaveSoon(k);hideRenderPages();if(typeof syncRecentNote==='function')syncRecentNote(App.cur,p);window.refreshSide&&refreshSide('list');
    };
    L.addEventListener('pointermove',mv);L.addEventListener('pointerup',up);L.addEventListener('pointercancel',up);
  });
  ['click','dblclick'].forEach(t=>L.addEventListener(t,e=>{if(AN.study)e.stopPropagation()}));
}

/* ---- EPUB / text ---- */
function textIndex(doc){
  const w=doc.createTreeWalker(doc.body,NodeFilter.SHOW_TEXT);const nodes=[];let pos=0,parts=[];
  while(w.nextNode()){const n=w.currentNode;nodes.push([n,pos]);pos+=n.data.length;parts.push(n.data)}
  return{nodes,full:parts.join('')};
}
function hideUnwrap(doc){
  const ps=new Set();
  doc.querySelectorAll('mark.bvhide').forEach(m=>{const p=m.parentNode;while(m.firstChild)p.insertBefore(m.firstChild,m);p.removeChild(m);ps.add(p)});
  ps.forEach(p=>p.normalize());
}
function wrapHideMarks(doc,list){
  if(!list.length)return;
  const{nodes,full}=textIndex(doc);const segs=new Map();
  for(const it of list){
    let s=it.s,e=it.e;
    if(full.slice(s,e)!==it.q){const i=full.indexOf(it.q);if(i<0)continue;s=i;e=i+it.q.length}
    for(const[n,st]of nodes){
      const L=n.data.length;if(st+L<=s)continue;if(st>=e)break;
      const a=Math.max(s,st)-st,b=Math.min(e,st+L)-st;if(a>=b)continue;
      const pe=n.parentElement;if(!pe||pe.closest('rt,rp,script,style,title'))continue;
      if(!n.data.slice(a,b).trim())continue;
      (segs.get(n)||segs.set(n,[]).get(n)).push({a,b,it});
    }
  }
  for(const[n,arr]of segs){
    arr.sort((x,y)=>y.a-x.a);
    for(const sg of arr){
      const tail=n.splitText(sg.a);tail.splitText(sg.b-sg.a);
      const m=doc.createElement('mark');
      m.className='bvhide'+(isCovered(sg.it)?' cov':'');
      m.dataset.id=sg.it.id;
      tail.parentNode.insertBefore(m,tail);m.append(tail);
    }
  }
}
function selInfo(doc){
  const sel=doc.getSelection();if(!sel||sel.isCollapsed||!sel.rangeCount)return null;
  const rg=sel.getRangeAt(0);if(!doc.body.contains(rg.commonAncestorContainer))return null;
  const pre=doc.createRange();pre.setStart(doc.body,0);pre.setEnd(rg.startContainer,rg.startOffset);
  let s=pre.toString().length,q=rg.toString();
  const lead=q.length-q.replace(/^\s+/,'').length;q=q.trim();s+=lead;
  if(!q)return null;
  return{s,e:s+q.length,q};
}
function hideWireReflow(doc){
  if(doc._hideWired)return;doc._hideWired=true;
  doc.addEventListener('mouseup',e=>{
    if(e.button!==0||!AN.study)return;
    setTimeout(()=>{
      const c=App.cur;if(!c||c.reader.doc!==doc||!AN.study)return;
      const si=selInfo(doc);if(!si||si.q.length>HL_MAX)return;
      const r=c.reader,k=c.key,key='c'+r.ci;const d=AN.data.get(k);if(!d)return;
      const before=snapPage(d,key);const list=hideItems(k,key,true);
      for(let i=list.length-1;i>=0;i--)if(list[i].s<si.e&&list[i].e>si.s)list.splice(i,1);
      list.push({id:hideNewId(),s:si.s,e:si.e,q:si.q,t:Date.now()});list.sort((a,b)=>a.s-b.s);
      anPush(k,key,before);anSaveSoon(k);
      try{doc.getSelection().removeAllRanges()}catch(_){}
      hideRenderReflow(true);if(typeof syncRecentNote==='function')syncRecentNote(c,key);window.refreshSide&&refreshSide('list');
    },10);
  });
  doc.addEventListener('click',e=>{
    if(!AN.study)return;
    const hm=e.target.closest&&e.target.closest('mark.bvhide');if(!hm)return;
    e.preventDefault();e.stopPropagation();
    const id=hm.dataset.id;if(!id)return;
    if(AN.rev.has(id))AN.rev.delete(id);else AN.rev.add(id);
    doc.querySelectorAll(`mark.bvhide[data-id="${id}"]`).forEach(m=>m.classList.toggle('cov',!AN.rev.has(id)));
  },true);
  doc.addEventListener('contextmenu',e=>{
    if(!AN.study)return;
    const hm=e.target.closest&&e.target.closest('mark.bvhide');if(!hm)return;
    e.preventDefault();e.stopPropagation();
    const c=App.cur;if(!c||c.reader.doc!==doc)return;
    const key='c'+c.reader.ci;const list=hideItems(c.key,key)||[];
    const idx=list.findIndex(x=>x.id===hm.dataset.id);if(idx<0)return;
    anPush(c.key,key);list.splice(idx,1);AN.rev.delete(hm.dataset.id);anSaveSoon(c.key);
    hideRenderReflow(true);if(typeof syncRecentNote==='function')syncRecentNote(c,key);window.refreshSide&&refreshSide('list');toast('削除しました（Ctrl+Z で元に戻せます）',1800);
  },true);
}
function hideRenderReflow(force){
  const c=App.cur;if(!c||c.reader.kind!=='reflow')return;
  const r=c.reader,doc=r.doc;if(!doc||!doc.body)return;
  hideWireReflow(doc);
  const d=AN.data.get(c.key);
  if(!d){anLoad(c.key).then(()=>{if(App.cur===c)hideRenderReflow(true)});return}
  let st=doc.getElementById('bvhidecss');
  if(!st){st=doc.createElement('style');st.id='bvhidecss';doc.head.append(st)}
  st.textContent=reflowHideCss(hideColorObj());
  doc.documentElement.classList.toggle('bvstudy',AN.study);
  if(!force&&doc._hideDone){
    doc.querySelectorAll('mark.bvhide').forEach(m=>m.classList.toggle('cov',AN.study&&!AN.rev.has(m.dataset.id)));
    return;
  }
  doc._hideDone=true;
  hideUnwrap(doc);
  wrapHideMarks(doc,hideItems(c.key,'c'+r.ci)||[]);
}

/* ---- study mode toggle & per-book persistence ---- */
function hideRefresh(){
  const c=App.cur;if(!c)return;
  if(c.reader.kind==='pages')hideRenderPages();else hideRenderReflow(true);
}
function syncStudyForBook(){
  const c=App.cur;
  AN.study=isStudyOn(c);
  AN.rev.clear();
  $('#b-study')&&$('#b-study').classList.toggle('on',AN.study);
  document.body.classList.toggle('stmode',AN.study);
}
function stSet(on){
  const c=App.cur;if(!c)return;
  AN.study=!!on;AN.rev.clear();
  c.meta.opts.study=AN.study;
  Store.saveSoon([c.key]);
  $('#b-study')&&$('#b-study').classList.toggle('on',AN.study);
  document.body.classList.toggle('stmode',AN.study);
  hideRefresh();
  toast(AN.study?'暗記モード ON（ドラッグで隠す・クリックでめくる・右クリックで削除）':'暗記モード OFF',2200);
}
ACTIONS.study=()=>stSet(!AN.study);
{
  document.head.append(h('style',{},`
.stagebox.pages .spread{position:relative}
.anl{position:absolute;pointer-events:none;z-index:2}
.anl.on{pointer-events:auto;cursor:crosshair}
body.stmode #stages .stagebox.pages{cursor:default}
.anhide{position:absolute;box-sizing:border-box;border:1.5px dashed var(--hide-dash,rgba(217,48,48,.65));border-radius:3px;pointer-events:none}
.anhide.live{pointer-events:auto;cursor:pointer}
.anhide.cov{background:var(--hide-bg,#d93030);border:1px solid var(--hide-bd,#b82020);box-shadow:inset 0 0 0 1px rgba(255,255,255,.16),0 1px 3px #0004}
.anhide.cov:hover{background:var(--hide-hover,#e34747)}
.anhide.drawing{background:var(--hide-draw,rgba(217,48,48,.35));border:1.5px solid var(--hide-bd,#b82020)}
`));
  applyHideColor();
  const btn=h('button',{'data-act':'study',id:'b-study',title:'暗記モード（H）：ドラッグでフィルター作成・クリックでめくる・右クリックで削除（色は設定で変更）',html:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2.5"/></svg>'});
  ($('#b-ss')||$('#b-panel')).before(btn);
  const kf=e=>{
    if(document.body.dataset.view!=='reader'||!$('#modal').hidden||e.isComposing)return;
    const t=e.target;if(t&&((t.tagName==='INPUT'&&t.type!=='range')||t.tagName==='TEXTAREA'||t.tagName==='SELECT'))return;
    if((e.ctrlKey||e.metaKey)&&!e.altKey&&AN.study){
      const kk=e.key.toLowerCase();
      if(kk==='z'&&!e.shiftKey){e.preventDefault();anUndoRedo(false);return}
      if(kk==='y'||(kk==='z'&&e.shiftKey)){e.preventDefault();anUndoRedo(true);return}
    }
    if(e.ctrlKey||e.metaKey||e.altKey)return;
    if(e.key==='h'||e.key==='H'){e.preventDefault();ACTIONS.study()}
  };
  document.addEventListener('keydown',kf,true);extraKeys.push(kf);
  KEYS.push(['H','暗記モードのオン・オフ（ドラッグで作成・クリックでめくる・右クリックで削除・Ctrl+Z で元に戻す）']);

  const origNav=afterNav;afterNav=function(){origNav();const c=App.cur;if(!c)return;if(c.reader.kind==='pages')hideRenderPages();else hideRenderReflow(false)};
  const origStart=startReader;startReader=async function(){const r=await origStart.apply(this,arguments);syncStudyForBook();hideRefresh();return r};
  const origAct=window.onTabActivated;window.onTabActivated=function(){syncStudyForBook();hideRefresh();origAct&&origAct.apply(this,arguments)};
  const origClose=closeReader;closeReader=function(t){origClose(t);syncStudyForBook()};
  const sv=showView;showView=function(v){const r=sv.apply(this,arguments);if(v==='reader'){syncStudyForBook();hideRefresh()}return r};
}
