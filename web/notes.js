'use strict';
/* Page notes for page-based books (PDF / images / ZIP): sticky notes (default) and ink (pen, highlighter, eraser).
   Stored per book in a separate file (app data folder), never in the main data, so saving stays light. */
const AN_PAL=[
  {name:'黄',ink:'#e0a800',bg:'#fff1a8'},{name:'赤',ink:'#d93a3a',bg:'#ffd8d4'},{name:'青',ink:'#2f6fd6',bg:'#d8e7ff'},
  {name:'緑',ink:'#2a9b4a',bg:'#d6f2dd'},{name:'黒',ink:'#222222',bg:'#ececec'},
];
const AN_SIZE={pen:[0.0022,0.0045,0.009],hl:[0.012,0.022,0.036]};
const AN={mode:false,data:new Map(),loading:new Map(),saveT:new Map(),undo:new Map(),redo:new Map(),draw:null};
function anCfg(){const P=Store.data.prefs;if(!P.notes)P.notes={};const n=P.notes;if(!n.tool)n.tool='note';if(!n.col)n.col={note:0,pen:4,hl:0};if(!n.size)n.size={pen:1,hl:1};return n}
const anKey=k=>'n'+fnv(k);
const isPagesBook=()=>!!(App.cur&&App.cur.reader.kind==='pages');

/* ---- storage ---- */
function anLoad(k){
  if(AN.data.has(k))return Promise.resolve(AN.data.get(k));
  if(AN.loading.has(k))return AN.loading.get(k);
  const p=(async()=>{
    let s=null;
    try{s=isNative?await invoke('note_get',{key:anKey(k)}):localStorage.getItem('bv-notes-'+anKey(k))}catch(e){console.warn('notes',e)}
    let d=null;try{d=s?JSON.parse(s):null}catch(e){}
    if(!d||typeof d.pages!=='object')d={v:1,pages:{}};
    AN.data.set(k,d);AN.loading.delete(k);return d;
  })();
  AN.loading.set(k,p);return p;
}
function anSaveSoon(k){clearTimeout(AN.saveT.get(k));AN.saveT.set(k,setTimeout(()=>anFlush(k),700))}
function anFlush(k){
  if(!AN.saveT.has(k))return;
  clearTimeout(AN.saveT.get(k));AN.saveT.delete(k);
  const d=AN.data.get(k);if(!d)return;
  for(const[p,pg]of Object.entries(d.pages))if(!(pg.ink&&pg.ink.length)&&!(pg.notes&&pg.notes.length)&&!(pg.hl&&pg.hl.length)&&!(pg.hide&&pg.hide.length))delete d.pages[p];
  const json=Object.keys(d.pages).length?JSON.stringify(d):'';
  if(isNative)invoke('note_put',{key:anKey(k),json}).catch(e=>toast('メモを保存できませんでした: '+e,4000));
  else try{json?localStorage.setItem('bv-notes-'+anKey(k),json):localStorage.removeItem('bv-notes-'+anKey(k))}catch(e){toast('メモを保存できませんでした（ブラウザの保存容量がいっぱいです）',4000)}
}
function anFlushAll(){for(const k of[...AN.saveT.keys()])anFlush(k)}
addEventListener('beforeunload',anFlushAll);
function pageOf(d,p,create){let pg=d.pages[p];if(!pg&&create)pg=d.pages[p]={ink:[],notes:[]};if(pg){pg.ink=pg.ink||[];pg.notes=pg.notes||[]}return pg}

/* ---- undo / redo (per book, page snapshots) ---- */
const snapPage=(d,p)=>JSON.stringify(d.pages[p]||null);
function anPush(k,p,before){
  const u=AN.undo.get(k)||[];u.push({p,s:before!=null?before:snapPage(AN.data.get(k),p)});if(u.length>100)u.shift();AN.undo.set(k,u);AN.redo.set(k,[]);anBtnState();
}
function anUndoRedo(redo){
  const c=App.cur;if(!c)return;const k=c.key,d=AN.data.get(k);if(!d)return;
  const from=(redo?AN.redo:AN.undo).get(k)||[],to=(redo?AN.undo:AN.redo).get(k)||[];
  const e=from.pop();if(!e){toast(redo?'やり直せる操作はありません':'元に戻せる操作はありません',1200);return}
  to.push({p:e.p,s:snapPage(d,e.p)});(redo?AN.undo:AN.redo).set(k,to);
  const v=JSON.parse(e.s);if(v)d.pages[e.p]=v;else delete d.pages[e.p];
  anSaveSoon(k);
  const r=c.reader;
  if(r.kind==='reflow'){const ci=+String(e.p).slice(1);if(r.ci!==ci)r.load(ci,{f:0});else hlApply(true)}
  else if(!r.spreads[r.si].includes(+e.p))r.goto(+e.p);else anRender();
  anBtnState();anPanelRefresh();
}

/* ---- drawing ---- */
function strokePath(ctx,s,W,H){
  const P=s.p;if(P.length<2)return;
  ctx.beginPath();ctx.moveTo(P[0]*W,P[1]*H);
  if(P.length===2){ctx.lineTo(P[0]*W+0.01,P[1]*H)}
  for(let i=2;i<P.length-2;i+=2){const mx=(P[i]+P[i+2])/2*W,my=(P[i+1]+P[i+3])/2*H;ctx.quadraticCurveTo(P[i]*W,P[i+1]*H,mx,my)}
  if(P.length>=4)ctx.lineTo(P[P.length-2]*W,P[P.length-1]*H);
  ctx.lineWidth=Math.max(1,s.w*W);ctx.strokeStyle=(AN_PAL[s.c]||AN_PAL[4]).ink;ctx.stroke();
}
function anDrawInk(L){
  const cv=L._cv,W=L._w,H=L._h,dpr=devicePixelRatio||1;
  if(cv.width!==Math.round(W*dpr)||cv.height!==Math.round(H*dpr)){cv.width=Math.round(W*dpr);cv.height=Math.round(H*dpr)}
  const ctx=cv.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,W,H);ctx.lineCap='round';ctx.lineJoin='round';
  const d=AN.data.get(L._k);const pg=d&&d.pages[L._p];
  const all=[...(pg&&pg.ink||[])];if(AN.draw&&AN.draw.L===L&&AN.draw.s)all.push(AN.draw.s);
  ctx.globalCompositeOperation='multiply';ctx.globalAlpha=0.42;
  for(const s of all)if(s.t==='hl')strokePath(ctx,s,W,H);
  ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;
  for(const s of all)if(s.t!=='hl')strokePath(ctx,s,W,H);
}
function segDist(px,py,ax,ay,bx,by){const dx=bx-ax,dy=by-ay,l=dx*dx+dy*dy;let t=l?((px-ax)*dx+(py-ay)*dy)/l:0;t=Math.max(0,Math.min(1,t));const x=ax+t*dx-px,y=ay+t*dy-py;return Math.sqrt(x*x+y*y)}
function eraseAt(L,x,y){
  const d=AN.data.get(L._k),pg=pageOf(d,L._p);if(!pg||!pg.ink.length)return false;
  const W=L._w,H=L._h,X=x*W,Y=y*H;let hit=false;
  pg.ink=pg.ink.filter(s=>{
    const r=10+s.w*W/2;const P=s.p;
    for(let i=0;i+1<P.length;i+=2){const j=i+2<P.length?i+2:i;if(segDist(X,Y,P[i]*W,P[i+1]*H,P[j]*W,P[j+1]*H)<=r){hit=true;return false}}
    return true;
  });
  return hit;
}

/* ---- sticky notes ---- */
const NOTE_IC='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h14v11l-5 5H5z"/><path d="M14 20v-5h5"/><path d="M8 9h8M8 12.5h5"/></svg>';
function anNoteEl(L,n){
  const k=L._k,p=L._p;const col=AN_PAL[n.c]||AN_PAL[0];
  const el=h('div',{class:'anote'+(n.min?' min':''),style:`left:${n.x*100}%;top:${n.y*100}%;--bg:${col.bg};--ink:${col.ink}`});
  el._n=n;
  const stop=e=>e.stopPropagation();
  ['pointerdown','click','dblclick','wheel','contextmenu'].forEach(t=>el.addEventListener(t,stop));
  const d=()=>AN.data.get(k);
  const findIdx=()=>pageOf(d(),p).notes.indexOf(n);
  // drag (header or folded icon)
  const dragFrom=(handle,onTap)=>handle.addEventListener('pointerdown',e=>{
    if(e.button!==0||e.target.closest('button:not(.ic)'))return;
    e.preventDefault();handle.setPointerCapture(e.pointerId);
    const lr=L.getBoundingClientRect(),er=el.getBoundingClientRect();const ox=e.clientX-er.left,oy=e.clientY-er.top,sx=e.clientX,sy=e.clientY;
    const before=snapPage(d(),p);let moved=false;
    const mv=ev=>{
      if(!moved&&Math.abs(ev.clientX-sx)+Math.abs(ev.clientY-sy)<4)return;moved=true;el.classList.add('drag');
      n.x=clamp((ev.clientX-lr.left-ox)/lr.width,-0.02,0.97);n.y=clamp((ev.clientY-lr.top-oy)/lr.height,-0.02,0.97);
      el.style.left=n.x*100+'%';el.style.top=n.y*100+'%';
    };
    const up=()=>{handle.removeEventListener('pointermove',mv);handle.removeEventListener('pointerup',up);handle.removeEventListener('pointercancel',up);el.classList.remove('drag');
      if(moved){anPush(k,p,before);anSaveSoon(k)}else onTap&&onTap()};
    handle.addEventListener('pointermove',mv);handle.addEventListener('pointerup',up);handle.addEventListener('pointercancel',up);
  });
  const setMin=v=>{const before=snapPage(d(),p);n.min=v||undefined;anPush(k,p,before);anSaveSoon(k);el.replaceWith(anNoteEl(L,n))};
  if(n.min){
    const ic=h('button',{class:'ic',title:(n.text||'').slice(0,200)||'付箋',html:NOTE_IC});
    el.append(ic);dragFrom(ic,()=>setMin(false));
    return el;
  }
  const hd=h('div',{class:'hd',title:'ドラッグで移動'},h('span'),
    h('button',{class:'nb',title:'たたむ',onclick:()=>setMin(true)},'—'),
    h('button',{class:'nb',title:'この付箋を削除',onclick:()=>{const i=findIdx();if(i<0)return;anPush(k,p);pageOf(d(),p).notes.splice(i,1);anSaveSoon(k);el.remove();anPanelRefresh();toast('付箋を削除しました（Ctrl+Z で元に戻せます）',2000)}},'×'));
  const tx=h('div',{class:'tx',title:'クリックで編集'});tx.textContent=n.text||'';
  el.append(hd,tx);dragFrom(hd);
  const edit=(isNew,before)=>{
    const ta=h('textarea',{placeholder:'メモを入力（Esc または外をクリックで確定）'});ta.value=n.text||'';
    const b=before!=null?before:snapPage(d(),p);
    let done=false;
    const commit=()=>{
      if(done)return;done=true;
      const v=ta.value.replace(/\s+$/,'');
      if(!v){
        const i=findIdx();
        if(i>=0){if(!isNew)anPush(k,p,b);pageOf(d(),p).notes.splice(i,1);anSaveSoon(k)}
        el.remove();anPanelRefresh();return;
      }
      if(v!==n.text){n.text=v;anPush(k,p,b);anSaveSoon(k)}
      tx.textContent=n.text;ta.replaceWith(tx);anPanelRefresh();
    };
    ta.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();ta.blur()}});
    ta.addEventListener('blur',commit);
    tx.replaceWith(ta);requestAnimationFrame(()=>{ta.focus();ta.setSelectionRange(ta.value.length,ta.value.length)});
  };
  tx.addEventListener('click',()=>edit(false));
  el._edit=edit;
  return el;
}

/* ---- overlay per visible page ---- */
function anRender(){
  const c=App.cur;if(!c||c.reader.kind!=='pages')return;
  const r=c.reader,box=r.box;if(!box)return;
  box.querySelectorAll(':scope > .anl').forEach(e=>e.remove());
  if(anCfg().hide&&!AN.mode&&!AN.study)return;
  const d=AN.data.get(c.key);
  if(!d){anLoad(c.key).then(()=>{if(App.cur===c)anRender()});return}
  const g=r.spreads[r.si];const els=[...box.children].filter(e=>e.classList.contains('pg'));
  els.forEach((el,i)=>{
    const p=g[i];if(p==null||el.classList.contains('errpg'))return;
    const L=h('div',{class:'anl'+(AN.mode?' on t-'+anCfg().tool:'')});
    L._k=c.key;L._p=p;L._w=el.offsetWidth;L._h=el.offsetHeight;
    Object.assign(L.style,{left:el.offsetLeft+'px',top:el.offsetTop+'px',width:L._w+'px',height:L._h+'px'});
    L._cv=h('canvas');const nb=h('div',{class:'annotes'});L.append(L._cv,nb);
    box.append(L);
    anDrawInk(L);
    const pg=pageOf(d,p);if(pg)for(const n of pg.notes)nb.append(anNoteEl(L,n));
    if(typeof hidePageRender==='function')hidePageRender(L);
    anWire(L);
  });
}
function anWire(L){
  const pos=e=>{const r=L.getBoundingClientRect();return[(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height]};
  L.addEventListener('pointerdown',e=>{
    if(!AN.mode||e.button!==0)return;
    e.stopPropagation();e.preventDefault();
    const cfg=anCfg(),tool=cfg.tool,k=L._k,p=L._p,d=AN.data.get(k);if(!d)return;
    L.setPointerCapture(e.pointerId);
    const before=snapPage(d,p);const[x0,y0]=pos(e);
    if(tool==='note'){
      const up=ev=>{L.removeEventListener('pointerup',up);const[x,y]=pos(ev);if(Math.abs(x-x0)*L._w+Math.abs(y-y0)*L._h>6)return;
        const n={id:Date.now().toString(36)+Math.random().toString(36).slice(2,6),x:clamp(x,0,0.97),y:clamp(y,0,0.97),text:'',c:cfg.col.note|0,t:Date.now()};
        pageOf(d,p,true).notes.push(n);const el=anNoteEl(L,n);L.querySelector('.annotes').append(el);el._edit(true,before)};
      L.addEventListener('pointerup',up);return;
    }
    if(tool==='hide'){hideDrag(L,e,before,x0,y0);return}
    if(tool==='eraser'){
      let hit=eraseAt(L,x0,y0);if(hit)anDrawInk(L);
      const mv=ev=>{const evs=ev.getCoalescedEvents?ev.getCoalescedEvents():[ev];let h2=false;for(const q of evs){const[x,y]=pos(q);if(eraseAt(L,x,y))h2=true}if(h2){hit=true;anDrawInk(L)}};
      const up=()=>{L.removeEventListener('pointermove',mv);L.removeEventListener('pointerup',up);L.removeEventListener('pointercancel',up);if(hit){anPush(k,p,before);anSaveSoon(k);anPanelRefresh()}};
      L.addEventListener('pointermove',mv);L.addEventListener('pointerup',up);L.addEventListener('pointercancel',up);return;
    }
    const s={t:tool==='hl'?'hl':'pen',c:cfg.col[tool]|0,w:AN_SIZE[tool==='hl'?'hl':'pen'][cfg.size[tool]??1],p:[+x0.toFixed(4),+y0.toFixed(4)]};
    AN.draw={L,s};let raf=0;anDrawInk(L);
    const mv=ev=>{
      const evs=ev.getCoalescedEvents?ev.getCoalescedEvents():[ev];
      for(const q of evs){const[x,y]=pos(q);const n=s.p.length;if(Math.abs(x-s.p[n-2])*L._w+Math.abs(y-s.p[n-1])*L._h<1.5)continue;s.p.push(+x.toFixed(4),+y.toFixed(4))}
      if(!raf)raf=requestAnimationFrame(()=>{raf=0;anDrawInk(L)});
    };
    const up=()=>{
      L.removeEventListener('pointermove',mv);L.removeEventListener('pointerup',up);L.removeEventListener('pointercancel',up);cancelAnimationFrame(raf);
      AN.draw=null;pageOf(d,p,true).ink.push(s);anPush(k,p,before);anSaveSoon(k);anDrawInk(L);anPanelRefresh();
    };
    L.addEventListener('pointermove',mv);L.addEventListener('pointerup',up);L.addEventListener('pointercancel',up);
  });
  ['click','dblclick'].forEach(t=>L.addEventListener(t,e=>{if(AN.mode)e.stopPropagation()}));
}

/* ---- palette ---- */
const AN_TOOLS=[['note','付箋','クリックした場所に付箋を貼ります（文字で書くメモ）'],['hide','隠す','ドラッグで囲んだ所を赤シートで隠します（暗記モードで1つずつめくれます）'],['pen','ペン','ドラッグで手書き'],['hl','蛍光ペン','半透明の線で印を付けます'],['eraser','消しゴム','なぞった線を消します（付箋は付箋の × で消します）']];
function anBtnState(){
  const bar=$('#anBar');if(!bar)return;const cfg=anCfg();const k=App.cur&&App.cur.key;
  bar.querySelectorAll('[data-tool]').forEach(b=>b.classList.toggle('on',b.dataset.tool===cfg.tool));
  const ct=cfg.tool==='eraser'?null:cfg.tool;
  bar.querySelectorAll('[data-col]').forEach(b=>{b.classList.toggle('on',ct!=null&&+b.dataset.col===(cfg.col[ct]|0));b.disabled=!ct});
  const sz=bar.querySelector('.ansz');sz.hidden=!(cfg.tool==='pen'||cfg.tool==='hl');
  bar.querySelectorAll('[data-size]').forEach(b=>b.classList.toggle('on',sz.hidden?false:+b.dataset.size===(cfg.size[cfg.tool]??1)));
  $('#anUndo').disabled=!(k&&(AN.undo.get(k)||[]).length);$('#anRedo').disabled=!(k&&(AN.redo.get(k)||[]).length);
  $('#anHide').classList.toggle('on',!!cfg.hide);$('#anHide').title=cfg.hide?'書き込みを表示する':'書き込みを一時的に隠す（書き込みモード中は表示されます）';
}
function anSetMode(on){
  if(on&&!isPagesBook()){toast('EPUB・テキストの本では、文字を選ぶとマーカーとメモを付けられます',3500);return}
  AN.mode=!!on;$('#anBar').hidden=!AN.mode;$('#b-note').classList.toggle('on',AN.mode);
  document.body.classList.toggle('anmode',AN.mode);
  if(AN.mode){const cfg=anCfg();if(cfg.tool==='note'&&!cfg.seenTip){cfg.seenTip=true;Store.saveSoon();toast('ページをクリックすると付箋を貼れます',2500)}}
  else document.activeElement&&document.activeElement.closest&&document.activeElement.closest('.anote')&&document.activeElement.blur();
  anBtnState();anRender();
}
ACTIONS.notes=()=>anSetMode(!AN.mode);
{
  document.head.append(h('style',{},`
.stagebox.pages .spread{position:relative}
.anl{position:absolute;pointer-events:none;z-index:2}
.anl>canvas{position:absolute;left:0;top:0;width:100%;height:100%}
.anl .annotes{position:absolute;inset:0}
.anl.on{pointer-events:auto;cursor:crosshair}.anl.on.t-note{cursor:copy}.anl.on.t-eraser{cursor:cell}
.anote{position:absolute;pointer-events:auto;width:200px;background:var(--bg);color:#222;border-radius:6px;box-shadow:0 3px 14px #0006;font:13px/1.6 system-ui,"Yu Gothic UI",sans-serif;border-top:5px solid var(--ink);text-align:left;writing-mode:horizontal-tb;z-index:1}
.anote.drag{opacity:.85;box-shadow:0 8px 24px #0008;z-index:3}
.anote .hd{display:flex;align-items:center;height:20px;padding:0 2px 0 6px;cursor:move;user-select:none}
.anote .hd span{flex:1}
.anote .nb{all:unset;cursor:pointer;color:#555;padding:0 6px;font-size:13px;line-height:20px;border-radius:4px}
.anote .nb:hover{background:#0001;color:#000}
.anote .tx{padding:0 9px 8px;white-space:pre-wrap;word-break:break-word;max-height:240px;overflow:auto;cursor:text;min-height:1.6em}
.anote textarea{display:block;width:100%;box-sizing:border-box;border:0;background:transparent;color:#222;font:inherit;resize:vertical;min-height:80px;padding:0 9px 8px;outline:none;box-shadow:none}
.anote.min{width:auto;border-top:0;background:none;box-shadow:none}
.anote .ic{all:unset;box-sizing:border-box;width:28px;height:28px;border-radius:6px;background:var(--bg);color:var(--ink);border:2px solid var(--ink);box-shadow:0 2px 8px #0006;cursor:pointer;display:flex;align-items:center;justify-content:center}
.anote .ic svg{width:17px;height:17px;pointer-events:none}
body.anmode #stages .stagebox.pages{cursor:default}
#anBar{position:absolute;left:14px;top:14px;z-index:9;background:rgba(24,24,28,.96);border:1px solid var(--line);border-radius:12px;box-shadow:0 6px 24px #0008;padding:6px 8px;display:flex;align-items:center;gap:5px;flex-wrap:wrap;max-width:calc(100% - 28px);font-size:12px;color:#d6d2c9}
#anBar button{padding:3px 8px;font-size:12px;border-color:var(--line)}
#anBar button.on{background:var(--accent);color:#1a1510;border-color:var(--accent)}
#anBar button:disabled{opacity:.35}
#anBar .sep{width:1px;height:20px;background:var(--line);margin:0 2px}
#anBar .sw{width:20px;height:20px;padding:0;border-radius:50%;border:2px solid transparent}
#anBar .sw.on{outline:2px solid #fff;outline-offset:1px;background:var(--c)!important}
#anBar .sw i{display:block;width:100%;height:100%;border-radius:50%;background:var(--c);box-shadow:0 0 0 1px #8a8a92}
#anBar .ansz{display:flex;gap:3px}
#anBar .ansz[hidden]{display:none}
`));
  const cfg=anCfg();
  const bar=h('div',{id:'anBar',class:'floatbar',hidden:true},
    h('span',{class:'grip'}),
    ...AN_TOOLS.map(([t,l,tip])=>h('button',{'data-tool':t,title:tip,onclick:()=>{anCfg().tool=t;Store.saveSoon();anBtnState();anRender()}},l)),
    h('span',{class:'sep'}),
    ...AN_PAL.map((c,i)=>h('button',{class:'sw','data-col':i,title:c.name,style:`--c:${c.ink}`,onclick:()=>{const cf=anCfg();if(cf.tool==='eraser')return;cf.col[cf.tool]=i;Store.saveSoon();anBtnState()}},h('i'))),
    h('span',{class:'ansz'},h('span',{class:'sep'}),...['細','中','太'].map((l,i)=>h('button',{'data-size':i,title:'線の太さ',onclick:()=>{const cf=anCfg();cf.size[cf.tool]=i;Store.saveSoon();anBtnState()}},l))),
    h('span',{class:'sep'}),
    h('button',{id:'anUndo',title:'元に戻す（Ctrl+Z）',onclick:()=>anUndoRedo(false)},'↶'),
    h('button',{id:'anRedo',title:'やり直す（Ctrl+Y）',onclick:()=>anUndoRedo(true)},'↷'),
    h('button',{id:'anHide',onclick:()=>{const cf=anCfg();cf.hide=!cf.hide;Store.saveSoon();anBtnState();anRender();toast(cf.hide?'書き込みモードを終えると、書き込みは隠れます':'書き込みを表示します',1800)}},'隠す'),
    h('button',{title:'書き込みモードを終える（M / Esc）',onclick:()=>anSetMode(false)},'完了'));
  $('#reader').append(bar);makeFloatDraggable(bar,'notes');
  const btn=h('button',{'data-act':'notes',id:'b-note',title:'書き込み（M）：付箋・手書きのメモ（EPUB・テキストは文字を選んでマーカー）',html:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/><path d="M14 20h6"/></svg>'});
  ($('#b-ss')||$('#b-tts')||$('#b-bm')).before(btn);
  anBtnState();

  const kf=e=>{
    if(document.body.dataset.view!=='reader'||!$('#modal').hidden||e.isComposing)return;
    const t=e.target;if(t&&((t.tagName==='INPUT'&&t.type!=='range')||t.tagName==='TEXTAREA'||t.tagName==='SELECT'))return;
    if((e.ctrlKey||e.metaKey)&&(AN.mode||(App.cur&&App.cur.reader.kind==='reflow'))&&!e.altKey){
      const kk=e.key.toLowerCase();
      if(kk==='z'&&!e.shiftKey){e.preventDefault();anUndoRedo(false)}
      else if(kk==='y'||(kk==='z'&&e.shiftKey)){e.preventDefault();anUndoRedo(true)}
      return;
    }
    if(e.ctrlKey||e.metaKey||e.altKey)return;
    if(e.key==='m'||e.key==='M'){e.preventDefault();ACTIONS.notes()}
    else if(e.key==='Escape'&&AN.mode){e.preventDefault();e.stopImmediatePropagation();anSetMode(false)}
  };
  document.addEventListener('keydown',kf,true);extraKeys.push(kf);
  KEYS.push(['M','書き込みモード（付箋・ペン・蛍光ペン・消しゴム）。Ctrl+Z で元に戻す']);

  // keep the overlay in step with the page; leave the mode when the book changes
  const origNav=afterNav;afterNav=function(){origNav();hlHidePop();if(isPagesBook())anRender();else{if(AN.mode)anSetMode(false);hlApply()}};
  const origClose=closeReader;closeReader=function(t){const tb=t||App.cur;if(tb)anFlush(tb.key);if(!t||t===App.cur)hlHidePop&&hlHidePop();if(!t||t===App.cur)anSetMode(false);origClose(t)};
  const origAct=window.onTabActivated;window.onTabActivated=function(){anFlushAll();if(typeof hlHidePop==='function')hlHidePop();if(AN.mode)anSetMode(false);origAct&&origAct.apply(this,arguments)};
  const sv=showView;showView=function(v){if(v!=='reader'&&AN.mode)anSetMode(false);if(v!=='reader')anFlushAll();return sv.apply(this,arguments)};

  /* side panel: list of pages with notes */
  const tabBtn=h('button',{'data-tab':'notes'},'メモ');
  $('#panel .tabs').append(tabBtn);
  tabBtn.addEventListener('click',()=>{panelTab='notes';renderPanel()});
  const origRP=renderPanel;
  renderPanel=function(){
    if(panelTab!=='notes')return origRP.apply(this,arguments);
    const c=App.cur,body=$('#pbody');if(!c)return;
    if(c.reader.kind!=='pages')return hlPanel(c,body);
    $$('#panel .tabs button').forEach(b=>b.classList.toggle('on',b.dataset.tab==='notes'));
    const d=AN.data.get(c.key);
    if(!d){body.replaceChildren(h('div',{class:'hint'},'読み込み中…'));anLoad(c.key).then(()=>{if(panelTab==='notes')renderPanel()});return}
    const pages=Object.keys(d.pages).map(Number).filter(p=>{const pg=d.pages[p];return(pg.notes&&pg.notes.length)||(pg.ink&&pg.ink.length)||(pg.hide&&pg.hide.length)}).sort((a,b)=>a-b);
    if(!pages.length){body.replaceChildren(h('div',{class:'hint'},'この本にはまだ書き込みがありません。上の鉛筆ボタンか M キーで書き込みモードにして、ページをクリックすると付箋を貼れます。'));return}
    const cur=c.reader.spreads[c.reader.si];
    const list=h('div',{class:'anlist'},pages.map(p=>{
      const pg=d.pages[p];const nn=(pg.notes||[]).length,ni=(pg.ink||[]).length,nh=(pg.hide||[]).length;
      return h('button',{class:'anitem'+(cur.includes(p)?' cur':''),onclick:()=>c.reader.goto(p)},
        h('div',{class:'anh'},h('b',{},`p.${p+1}`),h('span',{},[nn?`付箋 ${nn}`:'',ni?`手書き ${ni}`:'',nh?`隠す ${nh}`:''].filter(Boolean).join('・'))),
        ...(pg.notes||[]).slice(0,3).map(n=>h('div',{class:'ans',style:`border-color:${(AN_PAL[n.c]||AN_PAL[0]).ink}`},(n.text||'').slice(0,80))));
    }));
    const clearAll=h('button',{class:'dangerlink',onclick:async()=>{
      const ok=await modal({title:'この本の書き込みをすべて消す',body:h('div',{class:'mbody'},`『${c.name}』の付箋と手書きを、すべてのページから消します。この操作は元に戻せません。`),buttons:[{label:'キャンセル',value:null},{label:'すべて消す',danger:true,value:true}]});
      if(!ok)return;d.pages={};AN.undo.set(c.key,[]);AN.redo.set(c.key,[]);AN.saveT.set(c.key,0);anFlush(c.key);anRender();anBtnState();renderPanel();toast('書き込みを消しました');
    }},'この本の書き込みをすべて消す');
    body.replaceChildren(list,h('div',{style:'padding:10px 4px'},clearAll));
  };
  document.head.append(h('style',{},`
.anlist{display:flex;flex-direction:column;gap:6px;padding:4px}
.anitem{all:unset;box-sizing:border-box;display:block;cursor:pointer;padding:7px 9px;border:1px solid var(--line);border-radius:8px;background:#1a1a1e}
.anitem:hover{border-color:#55555e}.anitem.cur{border-color:var(--accent)}
.anh{display:flex;gap:8px;align-items:baseline;font-size:12px;color:var(--muted)}.anh b{color:#e8e4dc;font-size:13px}
.ans{font-size:12px;color:#d6d2c9;border-left:3px solid;padding-left:6px;margin-top:4px;white-space:pre-wrap;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.dangerlink{font-size:12px;color:#e8968c;border-color:#5a3330}
`));
}
function anPanelRefresh(){if(panelTab==='notes'&&!$('#panel').hidden)renderPanel()}

/* ================= EPUB / text: select text -> marker + note ================= */
const HL_MAX=3000;
const hlBg=c=>{const x=(AN_PAL[c]||AN_PAL[0]).ink;const n=parseInt(x.slice(1),16);return`rgba(${n>>16},${n>>8&255},${n&255},.32)`};
function hlList(k,ci,create){const d=AN.data.get(k);if(!d)return null;const pg=d.pages['c'+ci];if(!pg){if(!create)return null;d.pages['c'+ci]={hl:[]}}const g=d.pages['c'+ci];g.hl=g.hl||[];return g.hl}
function textIndex(doc){
  const w=doc.createTreeWalker(doc.body,NodeFilter.SHOW_TEXT);const nodes=[];let pos=0,parts=[];
  while(w.nextNode()){const n=w.currentNode;nodes.push([n,pos]);pos+=n.data.length;parts.push(n.data)}
  return{nodes,full:parts.join('')};
}
function hlUnwrap(doc){
  const ps=new Set();
  doc.querySelectorAll('mark.bvhl,mark.bvhide').forEach(m=>{const p=m.parentNode;while(m.firstChild)p.insertBefore(m.firstChild,m);p.removeChild(m);ps.add(p)});
  ps.forEach(p=>p.normalize());
}
function hlApply(force){
  const c=App.cur;if(!c||c.reader.kind!=='reflow')return;const r=c.reader,doc=r.doc;if(!doc||!doc.body)return;
  hlWire(doc);
  const d=AN.data.get(c.key);
  if(!d){anLoad(c.key).then(()=>{if(App.cur===c)hlApply(true)});return}
  if(!force&&doc._hlDone)return;doc._hlDone=true;
  hlUnwrap(doc);
  const list=hlList(c.key,r.ci)||[];
  if(!doc.getElementById('bvhlcss'))doc.head.append(Object.assign(doc.createElement('style'),{id:'bvhlcss',textContent:'mark.bvhl{color:inherit!important;border-radius:2px;padding:0;cursor:pointer}mark.bvhl.nte::after{content:"✎";font-size:.7em;margin-inline-start:1px;vertical-align:super;color:#c07a00}mark.bvhl.flash,mark.bvhide.flash{outline:2px solid #e3a857;outline-offset:1px}'}));
  wrapMarks(doc,list,(hl,last)=>{
    const m=doc.createElement('mark');m.className='bvhl'+(hl.note&&last?' nte':'');m.dataset.id=hl.id;
    m.setAttribute('style',`background-color:${hlBg(hl.c)}!important`);if(hl.note)m.title=hl.note.slice(0,300);return m;
  });
  if(typeof hideApplyReflow==='function')hideApplyReflow(doc,c.key,r.ci);
}
// wraps each item's text range [s,e) (re-anchored by its quote if the text moved) in marks made by mk(item,isLastSegment)
function wrapMarks(doc,list,mk){
  if(!list.length)return;
  const{nodes,full}=textIndex(doc);const segs=new Map();
  for(const hl of list){
    let s=hl.s,e=hl.e;
    if(full.slice(s,e)!==hl.q){const i=full.indexOf(hl.q);if(i<0)continue;s=i;e=i+hl.q.length}
    let last=null;
    for(const[n,st]of nodes){
      const L=n.data.length;if(st+L<=s)continue;if(st>=e)break;
      const a=Math.max(s,st)-st,b=Math.min(e,st+L)-st;if(a>=b)continue;
      const pe=n.parentElement;if(!pe||pe.closest('rt,rp,script,style,title'))continue;
      if(!n.data.slice(a,b).trim())continue;
      const seg={a,b,hl,lastSeg:false};(segs.get(n)||segs.set(n,[]).get(n)).push(seg);last=seg;
    }
    if(last)last.lastSeg=true;
  }
  for(const[n,arr]of segs){
    arr.sort((x,y)=>y.a-x.a);
    for(const sg of arr){
      const tail=n.splitText(sg.a);tail.splitText(sg.b-sg.a);
      const m=mk(sg.hl,sg.lastSeg);tail.parentNode.insertBefore(m,tail);m.append(tail);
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
  return{s,e:s+q.length,q,rect:rg.getBoundingClientRect()};
}
function hlWire(doc){
  if(doc._hlWired)return;doc._hlWired=true;
  const showSel=()=>{const c=App.cur;if(!c||c.reader.doc!==doc)return;const si=selInfo(doc);if(si)hlSelPop(c,si);};
  doc.addEventListener('mouseup',e=>{if(e.button===0)setTimeout(showSel,10)});
  doc.addEventListener('keyup',e=>{if(e.shiftKey)showSel()});
  doc.addEventListener('mousedown',e=>{if(!e.target.closest||!e.target.closest('mark.bvhl'))hlHidePop()});
  doc.addEventListener('click',e=>{
    const hm=e.target.closest&&e.target.closest('mark.bvhide');if(hm&&typeof hideMarkClick==='function'){e.preventDefault();e.stopPropagation();hideMarkClick(hm);return}
    const m=e.target.closest&&e.target.closest('mark.bvhl');if(!m)return;
    const sel=doc.getSelection();if(sel&&!sel.isCollapsed)return;
    e.preventDefault();e.stopPropagation();
    const c=App.cur;if(!c)return;const hl=(hlList(c.key,c.reader.ci)||[]).find(x=>x.id===m.dataset.id);if(!hl)return;
    hlMarkPop(c,hl,m.getBoundingClientRect());
  },true);
}
/* popup in the main window, placed next to the selection inside the frame */
function hlPlace(pop,rect){
  const c=App.cur,fr=c.reader.ifr.getBoundingClientRect();
  const x=fr.left+rect.left+rect.width/2,yTop=fr.top+rect.top,yBot=fr.top+rect.bottom;
  pop.hidden=false;const pw=pop.offsetWidth,ph=pop.offsetHeight;
  let top=yTop-ph-8;if(top<56)top=yBot+8;if(top+ph>innerHeight-8)top=Math.max(56,innerHeight-ph-8);
  pop.style.left=clamp(x-pw/2,8,innerWidth-pw-8)+'px';pop.style.top=top+'px';
}
function hlHidePop(){const p=$('#hlPop');if(p&&!p.hidden){const ta=p.querySelector('textarea');if(ta)ta.blur();p.hidden=true;p.replaceChildren()}}
function hlSwatches(cur,onPick){return h('div',{class:'hlsw'},AN_PAL.map((c,i)=>h('button',{class:'sw'+(i===cur?' on':''),title:c.name+'のマーカー',style:`--c:${c.ink}`,onclick:()=>onPick(i)},h('i'))))}
function hlCreate(c,si,col){
  const r=c.reader;if(si.q.length>HL_MAX){toast(`一度にマーカーを引けるのは${HL_MAX}文字までです`,2500);return null}
  const k=c.key,ci=r.ci;const before=snapPage(AN.data.get(k),'c'+ci);
  const list=hlList(k,ci,true);
  for(let i=list.length-1;i>=0;i--)if(list[i].s<si.e&&list[i].e>si.s)list.splice(i,1);
  const hl={id:Date.now().toString(36)+Math.random().toString(36).slice(2,6),s:si.s,e:si.e,q:si.q,c:col,t:Date.now()};
  list.push(hl);list.sort((a,b)=>a.s-b.s);
  anPush(k,'c'+ci,before);anSaveSoon(k);
  anCfg().hlc=col;Store.saveSoon();
  try{r.doc.getSelection().removeAllRanges()}catch(e){}
  hlApply(true);anPanelRefresh();
  return hl;
}
function hlSelPop(c,si){
  const pop=$('#hlPop');pop.className='hlpop';
  const col=anCfg().hlc|0;
  pop.replaceChildren(
    hlSwatches(-1,i=>{hlCreate(c,si,i);hlHidePop()}),
    h('div',{class:'hlrow'},
      h('button',{title:'マーカーを引いてメモを書く',onclick:()=>{const hl=hlCreate(c,si,col);if(!hl)return;const m=c.reader.doc.querySelector(`mark[data-id="${hl.id}"]`);hlMarkPop(c,hl,m?m.getBoundingClientRect():si.rect,true)}},'メモ'),
      typeof hideCreateSel==='function'?h('button',{class:'hidebtn',title:'選んだ文字を赤シートで隠します（暗記モードでクリックしてめくる）',onclick:()=>{hideCreateSel(c,si);hlHidePop()}},'隠す'):null,
      window.ttsSpeak?h('button',{title:'選んだ文字を読み上げます',onclick:()=>{hlHidePop();ttsSpeak(si.q,'選択した文字','sel')}},'読み上げ'):null,
      h('button',{onclick:()=>{navigator.clipboard.writeText(si.q).then(()=>toast('コピーしました'),()=>toast('コピーできませんでした'));hlHidePop()}},'コピー')));
  hlPlace(pop,si.rect);
}
function hlMarkPop(c,hl,rect,focus){
  const pop=$('#hlPop');pop.className='hlpop mk';
  const k=c.key,ci=c.reader.ci;
  const ta=h('textarea',{rows:3,placeholder:'メモ（任意）'});ta.value=hl.note||'';
  let before=snapPage(AN.data.get(k),'c'+ci);
  const saveNote=()=>{const v=ta.value.replace(/\s+$/,'');if(v===(hl.note||''))return;hl.note=v||undefined;anPush(k,'c'+ci,before);before=snapPage(AN.data.get(k),'c'+ci);anSaveSoon(k);hlApply(true);anPanelRefresh()};
  ta.addEventListener('blur',saveNote);
  ta.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();hlHidePop()}else if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();hlHidePop()}});
  pop.replaceChildren(
    h('div',{class:'hlq'},hl.q.length>80?hl.q.slice(0,80)+'…':hl.q),
    h('div',{class:'hlrow'},hlSwatches(hl.c|0,i=>{if(i===hl.c)return;anPush(k,'c'+ci);hl.c=i;anCfg().hlc=i;anSaveSoon(k);Store.saveSoon();hlApply(true);pop.querySelectorAll('.hlsw .sw').forEach((b,j)=>b.classList.toggle('on',j===i));before=snapPage(AN.data.get(k),'c'+ci);anPanelRefresh()}),
      h('span',{style:'flex:1'}),
      window.ttsSpeak?h('button',{title:'この部分を読み上げます',onclick:()=>ttsSpeak(hl.q,'マーカーの文','sel')},'読み上げ'):null,
      h('button',{class:'del',title:'マーカーとメモを削除（Ctrl+Z で戻せます）',onclick:()=>{const list=hlList(k,ci)||[];const i=list.indexOf(hl);if(i<0)return;ta.removeEventListener('blur',saveNote);anPush(k,'c'+ci);list.splice(i,1);anSaveSoon(k);hlHidePop();hlApply(true);anPanelRefresh();toast('マーカーを削除しました（Ctrl+Z で元に戻せます）',2000)}},'削除')),
    ta,h('div',{class:'hlhint'},'外をクリックすると保存されます'));
  hlPlace(pop,rect);
  if(focus||hl.note)requestAnimationFrame(()=>{if(focus)ta.focus()});
}
function hlPanel(c,body){
  $$('#panel .tabs button').forEach(b=>b.classList.toggle('on',b.dataset.tab==='notes'));
  const d=AN.data.get(c.key);
  if(!d){body.replaceChildren(h('div',{class:'hint'},'読み込み中…'));anLoad(c.key).then(()=>{if(panelTab==='notes')renderPanel()});return}
  const r=c.reader;const names=typeof chapterList==='function'?chapterList(r):[];
  const items=[];
  for(const[key,pg]of Object.entries(d.pages)){if(!key.startsWith('c'))continue;const ci=+key.slice(1);for(const hl of pg.hl||[])items.push({ci,hl});for(const hd of pg.hide||[])items.push({ci,hl:hd,hide:true})}
  items.sort((a,b)=>a.ci-b.ci||a.hl.s-b.hl.s);
  if(!items.length){body.replaceChildren(h('div',{class:'hint'},'この本にはまだマーカーがありません。本文の文字をドラッグで選ぶと、マーカーを引いたり、メモを書いたり、赤シートで隠したりできます。'));return}
  const list=h('div',{class:'anlist'},items.map(({ci,hl,hide})=>h('button',{class:'anitem'+(ci===r.ci?' cur':''),onclick:()=>hlJump(c,ci,hl.id)},
    h('div',{class:'anh'},h('b',{},names[ci]?(names[ci].length>18?names[ci].slice(0,18)+'…':names[ci]):`第${ci+1}部分`)),
    h('div',{class:'ans',style:`border-color:${hide?'#d93030':(AN_PAL[hl.c]||AN_PAL[0]).ink}`},(hide?(hl.known?'✓ 隠す：':'■ 隠す：'):'')+hl.q.slice(0,90)),
    hl.note?h('div',{class:'ann'},'✎ '+hl.note.slice(0,120)):null)));
  const clearAll=h('button',{class:'dangerlink',onclick:async()=>{
    const ok=await modal({title:'この本のマーカーとメモをすべて消す',body:h('div',{class:'mbody'},`『${c.name}』のマーカーとメモをすべて消します。この操作は元に戻せません。`),buttons:[{label:'キャンセル',value:null},{label:'すべて消す',danger:true,value:true}]});
    if(!ok)return;d.pages={};AN.undo.set(c.key,[]);AN.redo.set(c.key,[]);AN.saveT.set(c.key,0);anFlush(c.key);hlApply(true);renderPanel();toast('消しました');
  }},'この本のマーカーとメモをすべて消す');
  body.replaceChildren(list,h('div',{style:'padding:10px 4px'},clearAll));
}
async function hlJump(c,ci,id){
  const r=c.reader;
  if(r.ci!==ci)await r.load(ci,{f:0});
  if(App.cur!==c||!r.doc)return;
  hlApply();
  const m=r.doc.querySelector(`mark[data-id="${id}"]`);if(!m)return;
  const rc=m.getBoundingClientRect(),se=r.doc.scrollingElement;
  const p=Math.floor(((r.vertical?rc.top+se.scrollTop:rc.left+se.scrollLeft)+1)/r.m.step);
  r.setPage(p);r.onNav&&r.onNav();
  r.doc.querySelectorAll(`mark[data-id="${id}"]`).forEach(x=>{x.classList.add('flash');setTimeout(()=>x.classList.remove('flash'),1600)});
}
{
  document.body.append(h('div',{id:'hlPop',hidden:true}));
  document.head.append(h('style',{},`
#hlPop{position:fixed;z-index:60;background:rgba(28,28,33,.98);border:1px solid var(--line);border-radius:10px;box-shadow:0 8px 28px #000a;padding:7px;display:flex;flex-direction:column;gap:6px;font-size:12px;color:#d6d2c9}
#hlPop.mk{width:280px}
#hlPop .hlrow{display:flex;gap:5px;align-items:center}
#hlPop .hlsw{display:flex;gap:6px;justify-content:center}
#hlPop button{padding:3px 9px;font-size:12px;border-color:var(--line)}
#hlPop .sw{width:22px;height:22px;padding:0;border-radius:50%;border:2px solid transparent}
#hlPop .sw i{display:block;width:100%;height:100%;border-radius:50%;background:var(--c);box-shadow:0 0 0 1px #8a8a92}
#hlPop .sw.on{outline:2px solid #fff;outline-offset:1px}
#hlPop .del{color:#e8968c;border-color:#5a3330}
#hlPop .hlq{font-size:12px;color:var(--muted);max-height:3.2em;overflow:hidden;line-height:1.55}
#hlPop textarea{width:100%;box-sizing:border-box;font-size:13px;resize:vertical;min-height:60px}
#hlPop .hlhint{font-size:11px;color:var(--muted)}
.ann{font-size:12px;color:#e3c690;margin-top:3px;white-space:pre-wrap;overflow:hidden;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical}
`));
  document.addEventListener('mousedown',e=>{const p=$('#hlPop');if(!p.hidden&&!p.contains(e.target))hlHidePop()},true);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#hlPop').hidden){hlHidePop()}});
  KEYS.push(['文字を選ぶ','（EPUB・テキスト）マーカー・メモ・読み上げ・コピー。マーカーをクリックで色の変更・メモ・削除']);
}
