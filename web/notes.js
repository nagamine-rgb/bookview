'use strict';
/* Per-book notes storage (shared with red-sheet study mode in hide.js)
   and simple page-by-page memo boxes in the right sidebar.
   Stored per book in a separate file (app data folder), never in the main data. */
const AN={data:new Map(),loading:new Map(),saveT:new Map(),undo:new Map(),redo:new Map(),study:false,rev:new Set()};
const anKey=k=>'n'+fnv(k);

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
  for(const[p,pg]of Object.entries(d.pages)){
    const hasHide=pg.hide&&pg.hide.length;
    const hasMemo=typeof pg.memo==='string'&&pg.memo.trim().length>0;
    if(!hasHide&&!hasMemo)delete d.pages[p];
  }
  const json=Object.keys(d.pages).length?JSON.stringify(d):'';
  if(isNative)invoke('note_put',{key:anKey(k),json}).catch(e=>toast('メモを保存できませんでした: '+e,4000));
  else try{json?localStorage.setItem('bv-notes-'+anKey(k),json):localStorage.removeItem('bv-notes-'+anKey(k))}catch(e){toast('メモを保存できませんでした（ブラウザの保存容量がいっぱいです）',4000)}
}
function anFlushAll(){for(const k of[...AN.saveT.keys()])anFlush(k)}
addEventListener('beforeunload',anFlushAll);

/* ---- undo / redo (per book, page snapshots for red-sheet rectangles) ---- */
const snapPage=(d,p)=>JSON.stringify(d.pages[p]||null);
function anPush(k,p,before){
  const u=AN.undo.get(k)||[];
  u.push({p,s:before!=null?before:snapPage(AN.data.get(k),p)});
  if(u.length>100)u.shift();
  AN.undo.set(k,u);AN.redo.set(k,[]);
}
function anUndoRedo(redo){
  const c=App.cur;if(!c)return;const k=c.key,d=AN.data.get(k);if(!d)return;
  const from=(redo?AN.redo:AN.undo).get(k)||[],to=(redo?AN.undo:AN.redo).get(k)||[];
  const e=from.pop();if(!e){toast(redo?'やり直せる操作はありません':'元に戻せる操作はありません',1200);return}
  to.push({p:e.p,s:snapPage(d,e.p)});(redo?AN.undo:AN.redo).set(k,to);
  const v=JSON.parse(e.s);if(v)d.pages[e.p]=v;else delete d.pages[e.p];
  anSaveSoon(k);
  const r=c.reader;
  if(r.kind==='reflow'){const ci=+String(e.p).slice(1);if(r.ci!==ci)r.load(ci,{f:0});else if(typeof hideRefresh==='function')hideRefresh()}
  else if(!r.spreads[r.si].includes(+e.p))r.goto(+e.p);
  else if(typeof hideRefresh==='function')hideRefresh();
  syncRecentNote(c,String(e.p));
  if(window.refreshSide)refreshSide('list');
}

/* ---- track latest memo / red-sheet per book for the Home screen ---- */
function syncRecentNote(c,pageKey){
  if(!c||!c.meta)return;
  const d=AN.data.get(c.key);
  const pg=d&&d.pages[pageKey];
  const memo=(pg&&pg.memo||'').trim();
  const nh=(pg&&pg.hide||[]).length;
  const r=c.reader;
  if(memo||nh){
    const isP=r.kind==='pages';
    const p=isP?+pageKey:+String(pageKey).slice(1);
    const raw=isP?`p.${p+1}`:(chapterList(r)[p]||`第${p+1}部分`);
    c.meta.lastNote={pos:isP?p:{c:p,f:0},label:raw.length>24?raw.slice(0,24)+'…':raw,memo:memo.slice(0,120),nh,t:Date.now()};
  }else{
    let best=null;
    if(d){
      for(const[k,v]of Object.entries(d.pages)){
        const m2=(v.memo||'').trim(),h2=(v.hide||[]).length;
        if(!m2&&!h2)continue;
        const isP=/^\d+$/.test(k);
        const p=isP?+k:+k.slice(1);
        const raw=isP?`p.${p+1}`:(r.kind==='reflow'?(chapterList(r)[p]||`第${p+1}部分`):`第${p+1}部分`);
        best={pos:isP?p:{c:p,f:0},label:raw.length>24?raw.slice(0,24)+'…':raw,memo:m2.slice(0,120),nh:h2,t:Date.now()};
      }
    }
    if(best)c.meta.lastNote=best;else delete c.meta.lastNote;
  }
  Store.saveSoon([c.key]);
}

/* ---- right sidebar: simple memo textarea(s) for the current page / spread ---- */
function chapterList(r){return r.chap.map((ch,i)=>{const t=r.flat.find(x=>x.ci===i);return t?t.label:`第${i+1}部分`})}
function currentMemoSlots(c){
  const r=c.reader;
  if(r.kind==='pages'){
    const g=r.spreads[r.si]||[r.getPos()];
    return g.map(p=>({key:String(p),label:`p.${p+1}`}));
  }
  const names=chapterList(r);
  const nm=names[r.ci];
  return[{key:'c'+r.ci,label:nm?(nm.length>22?nm.slice(0,22)+'…':nm):`第${r.ci+1}部分`}];
}
function renderMemoPanel(c,body,force){
  const d=AN.data.get(c.key);
  if(!d){
    body._memoKey='';
    body.replaceChildren(h('div',{class:'hint'},'読み込み中…'));
    anLoad(c.key).then(()=>{if(App.cur===c&&window.refreshSide)refreshSide('notes')});
    return;
  }
  const slots=currentMemoSlots(c);
  const mk=c.key+'|'+slots.map(s=>s.key).join(',');
  if(!force&&body._memoKey===mk&&body.querySelector('.memobox'))return;
  body._memoKey=mk;
  const box=h('div',{class:'memobox'},slots.map(s=>{
    const ta=h('textarea',{class:'memota',placeholder:`${s.label} のメモを入力…`,'aria-label':`${s.label} のメモ`});
    ta.value=(d.pages[s.key]&&d.pages[s.key].memo)||'';
    ta.addEventListener('input',()=>{
      const pg=d.pages[s.key]||(d.pages[s.key]={});
      pg.memo=ta.value;
      anSaveSoon(c.key);
      syncRecentNote(c,s.key);
    });
    ta.addEventListener('keydown',e=>{e.stopPropagation()});
    return h('div',{class:'memosec'},h('div',{class:'memohd'},s.label),ta);
  }));
  body.replaceChildren(box);
}
function renderBookMemoPanel(c,body){
  const ta=h('textarea',{class:'memota',placeholder:'この本全体のメモ・感想を入力…','aria-label':'この本全体のメモ・感想'});
  ta.value=(c.meta&&c.meta.bookMemo)||'';
  ta.addEventListener('input',()=>{
    c.meta.bookMemo=ta.value;
    Store.saveSoon([c.key]);
  });
  ta.addEventListener('keydown',e=>{e.stopPropagation()});
  body.replaceChildren(h('div',{class:'memobox'},h('div',{class:'memosec'},h('div',{class:'memohd'},'この本のメモ・感想（自動保存）'),ta)));
}
function renderListPanel(c,body){
  const d=AN.data.get(c.key);
  if(!d){
    body.replaceChildren(h('div',{class:'hint'},'読み込み中…'));
    anLoad(c.key).then(()=>{if(App.cur===c&&window.refreshSide)refreshSide('list')});
    return;
  }
  const r=c.reader;
  const items=[];
  if(r.kind==='pages'){
    const cur=r.spreads[r.si]||[];
    for(const[k,pg]of Object.entries(d.pages)){
      if(!/^\d+$/.test(k))continue;
      const p=+k,memo=(pg.memo||'').trim(),nh=(pg.hide||[]).length;
      if(!memo&&!nh)continue;
      items.push({sort:p,label:`p.${p+1}`,memo,nh,cur:cur.includes(p),go:()=>r.goto(p)});
    }
  }else{
    const names=chapterList(r);
    for(const[k,pg]of Object.entries(d.pages)){
      if(!k.startsWith('c'))continue;
      const ci=+k.slice(1),memo=(pg.memo||'').trim(),nh=(pg.hide||[]).length;
      if(!memo&&!nh)continue;
      const nm=names[ci];
      items.push({sort:ci,label:nm?(nm.length>20?nm.slice(0,20)+'…':nm):`第${ci+1}部分`,memo,nh,cur:ci===r.ci,go:()=>r.load(ci,{f:0})});
    }
  }
  items.sort((a,b)=>a.sort-b.sort);
  if(!items.length){
    body.replaceChildren(h('div',{class:'hint'},'この本にはまだメモや赤シートがありません。「メモ」タブで入力するか、H キーで暗記モードにしてドラッグで赤シートを作れます。'));
    return;
  }
  body.replaceChildren(h('div',{class:'mlist'},items.map(it=>h('button',{class:'mlitem'+(it.cur?' cur':''),onclick:it.go},
    h('div',{class:'mlh'},h('b',{},it.label),
      it.memo?h('span',{class:'mltag memo'},'メモ'):null,
      it.nh?h('span',{class:'mltag hide'},`赤シート ${it.nh}`):null),
    it.memo?h('div',{class:'mlp'},it.memo.slice(0,120)):null))));
}
{
  document.head.append(h('style',{},`
#rbody:has(.memobox){display:flex;flex-direction:column;overflow:hidden}
.memobox{display:flex;flex-direction:column;gap:10px;flex:1;min-height:0}
.memosec{display:flex;flex-direction:column;gap:5px;flex:1;min-height:0}
.memohd{font-size:12px;font-weight:600;color:var(--accent);padding:0 2px;flex:none}
.memota{flex:1;min-height:90px;resize:none;line-height:1.65;font-size:13px;padding:9px 10px}
.mlist{display:flex;flex-direction:column;gap:6px}
.mlitem{all:unset;box-sizing:border-box;display:block;width:100%;cursor:pointer;padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:var(--card)}
.mlitem:hover{border-color:var(--muted)}
.mlitem.cur{border-color:var(--accent);background:var(--accent-bg)}
.mlh{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.mlh b{font-size:13px;color:var(--text)}
.mltag{font-size:11px;padding:1px 6px;border-radius:5px}
.mltag.memo{background:var(--accent-bg);color:var(--accent);border:1px solid var(--accent-bd)}
.mltag.hide{background:rgba(217,48,48,.14);color:var(--danger);border:1px solid rgba(217,48,48,.35)}
.mlp{font-size:12px;color:var(--muted);margin-top:4px;white-space:pre-wrap;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;line-height:1.5}
`));
  const origRP=renderPanel;
  renderPanel=function(tab=panelTab,body=$('#pbody')){
    if(tab==='notes'){const c=App.cur;if(c&&body)renderMemoPanel(c,body,false);return}
    if(tab==='book'){const c=App.cur;if(c&&body)renderBookMemoPanel(c,body);return}
    if(tab==='list'){const c=App.cur;if(c&&body)renderListPanel(c,body);return}
    return origRP.call(this,tab,body);
  };
  const origNav=afterNav;
  afterNav=function(){
    origNav();
    if(App.cur&&window.refreshSide){refreshSide('notes');refreshSide('list')}
  };
  const origClose=closeReader;
  closeReader=function(t){const tb=t||App.cur;if(tb)anFlush(tb.key);origClose(t)};
  const origAct=window.onTabActivated;
  window.onTabActivated=function(){anFlushAll();origAct&&origAct.apply(this,arguments)};
  const sv=showView;
  showView=function(v){if(v!=='reader')anFlushAll();return sv.apply(this,arguments)};
}
