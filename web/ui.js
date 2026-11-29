'use strict';
/* Top bar reorganised (see docs/UI改善案.md):
   left: home / shelf / bookmarks (icons in the reader) + tabs + "＋"
   right (reader): panel, bookmark, "Aa 表示" menu, "道具" menu, AI, "…" menu
   Ctrl+K: search every command by name. The original buttons keep their ids and behaviour; they only move. */
const UIM={open:null};
function uiCloseMenu(){if(!UIM.open)return;UIM.open.panel.hidden=true;UIM.open.btn.classList.remove('open');UIM.open=null}
function uiMenu(btn,panel,{keep=false}={}){
  document.body.append(panel);panel.hidden=true;panel.classList.add('uimenu');
  const place=()=>{const r=btn.getBoundingClientRect();panel.hidden=false;const w=panel.offsetWidth;panel.style.top=(r.bottom+6)+'px';panel.style.left=clamp(r.right-w,8,innerWidth-w-8)+'px'};
  btn.addEventListener('click',e=>{
    e.stopPropagation();
    if(UIM.open&&UIM.open.btn===btn){uiCloseMenu();return}
    uiCloseMenu();UIM.open={btn,panel};btn.classList.add('open');panel._onOpen&&panel._onOpen();place();
  });
  panel.addEventListener('click',e=>{if(!keep&&e.target.closest('button,.mi'))setTimeout(uiCloseMenu,0);else setTimeout(()=>{panel._onOpen&&panel._onOpen()},0)});
  return panel;
}
document.addEventListener('mousedown',e=>{if(UIM.open&&!UIM.open.panel.contains(e.target)&&!UIM.open.btn.contains(e.target))uiCloseMenu()},true);
addEventListener('resize',uiCloseMenu);
{
  document.head.append(h('style',{},`
body[data-view=reader] .tabs-main>button .hide-sm{display:none}
#bar{gap:4px}
#bar>.grp:first-child{flex:1 1 auto;min-width:0}
#bar .tabs-main{min-width:0;flex:0 1 auto;display:flex;align-items:center}
#bar .btabs{min-width:0;overflow:hidden}
#bar .ui-r{display:flex;align-items:center;gap:2px;flex:none}
#bar .ui-r>button{min-width:32px}
#bar button.open{background:#2a2a30}
#bar .ui-txt{font-size:12.5px;padding:5px 9px}
#bar .ui-txt b{font-family:Georgia,"Yu Mincho",serif;font-weight:700;margin-right:3px}
#bar .ui-tools.on{color:var(--accent);border-color:#5a4426;background:#2a2218}
#b-plus{min-width:28px;font-size:17px;line-height:1;padding:3px 7px;color:var(--muted)}
.uimenu{position:fixed;z-index:70;background:rgba(28,28,33,.99);border:1px solid var(--line);border-radius:12px;box-shadow:0 12px 36px #000b;padding:6px;font-size:13px;color:#e8e4dc;min-width:220px}
.uimenu .mh{font-size:11px;color:var(--muted);padding:6px 8px 4px}
.uimenu .mrow{display:flex;align-items:center;gap:8px;padding:5px 8px;min-height:34px;border-radius:8px}
.uimenu .mrow:hover{background:#ffffff08}
.uimenu .mrow .ml{flex:1;white-space:nowrap}
.uimenu .mrow .mc{display:flex;gap:3px;align-items:center}
.uimenu .mrow button{min-width:54px;font-size:12px;padding:4px 9px}
.uimenu .mrow button.ic{min-width:30px;padding:4px 6px}
.uimenu .mrow button svg{width:15px;height:15px;vertical-align:-2px}
.uimenu .mrow button.on{background:var(--accent);color:#1a1510;border-color:var(--accent)}
.uimenu .mi{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:10px;width:100%;padding:8px 10px;border-radius:8px;cursor:pointer}
.uimenu .mi:hover,.uimenu .mi.sel{background:#ffffff10}
.uimenu .mi .ico{width:18px;height:18px;display:inline-flex;color:#cfcac0}
.uimenu .mi .ico svg{width:18px;height:18px}
.uimenu .mi .t{flex:1}
.uimenu .mi .d{display:block;font-size:11px;color:var(--muted);margin-top:1px}
.uimenu .mi kbd,.cmdk kbd{font:11px/1 ui-monospace,monospace;color:var(--muted);border:1px solid var(--line);border-radius:4px;padding:3px 5px;background:#18181c}
.uimenu .mi.on .t{color:var(--accent)}
.uimenu .mi.on .ico{color:var(--accent)}
.uimenu .mi.on .t::after{content:" ・使用中";font-size:11px}
.uimenu hr{border:0;border-top:1px solid var(--line);margin:5px 4px}
.hidden-store{display:none!important}
.cmdk-ov{position:fixed;inset:0;z-index:80;background:#0007;display:flex;justify-content:center;align-items:flex-start;padding-top:12vh}
.cmdk{width:min(560px,calc(100% - 32px));background:rgba(28,28,33,.99);border:1px solid var(--line);border-radius:14px;box-shadow:0 20px 60px #000c;overflow:hidden;display:flex;flex-direction:column;max-height:70vh}
.cmdk input{border:0;border-bottom:1px solid var(--line);border-radius:0;background:transparent;font-size:15px;padding:14px 16px;outline:none}
.cmdk .cl{overflow:auto;padding:6px}
.cmdk .ci{display:flex;align-items:center;gap:10px;padding:9px 12px;border-radius:8px;cursor:pointer;font-size:13.5px}
.cmdk .ci .t{flex:1}
.cmdk .ci .g{font-size:11px;color:var(--muted)}
.cmdk .ci.sel{background:#3a2f20;color:#fff}
.cmdk .empty{padding:18px;color:var(--muted);font-size:13px;text-align:center}
.cmdk .ft{font-size:11px;color:var(--muted);padding:7px 12px;border-top:1px solid var(--line)}
`));

  /* ---- "＋" next to the tabs: open file / folder ---- */
  const openB=$('#bar [data-act=open]'),folderB=$('#bar [data-act=folder]');
  const plus=h('button',{id:'b-plus',title:'本を開く（ファイル・フォルダ）'},'＋');
  $('#tabs').after(plus);
  const mi=(icon,t,d,key,onclick,extra)=>h('button',Object.assign({class:'mi',onclick},extra||{}),h('span',{class:'ico',html:icon||''}),h('span',{class:'t'},t,d?h('span',{class:'d'},d):null),key?h('kbd',{},key):null);
  uiMenu(plus,h('div',{},
    mi(svg('file'),'ファイルを開く','PDF・EPUB・ZIP・テキスト・画像',null,()=>ACTIONS.open()),
    mi(svg('folder'),'フォルダを開く','画像の入ったフォルダを1冊の本として',null,()=>ACTIONS.folder())));
  const store=h('div',{class:'hidden-store'});document.body.append(store);
  if(openB)store.append(openB);if(folderB)store.append(folderB);
  // drop the separator that sat before them
  const sep=$('#bar>.grp:first-child>.sep');if(sep)sep.remove();

  /* ---- reader right side ---- */
  const grp=$('#bar>.grp.only-reader');
  const q=s=>grp.querySelector(s);
  const B={dir:$('#b-dir'),spread:$('#b-spread'),cover:$('#b-cover'),fit:$('#b-fit'),zoomOut:q('[data-act=zoomOut]'),zoomIn:q('[data-act=zoomIn]'),
    wm:$('#b-wm'),fontDown:q('[data-act=fontDown]'),fontUp:q('[data-act=fontUp]'),theme:$('#b-theme'),pn:$('#b-pn'),full:q('[data-act=full]'),help:q('[data-act=help]'),
    bm:$('#b-bm'),panel:$('#b-panel'),ai:$('#b-ai'),note:$('#b-note'),study:$('#b-study'),ss:$('#b-ss'),tts:$('#b-tts')};
  const right=h('div',{class:'ui-r'});

  // Aa 表示
  const aaBtn=h('button',{class:'ui-txt',title:'表示の設定（表紙単独・サイズ・文字・背景色・ページ番号）',html:'<b>Aa</b>表示 ▾'});
  const row=(label,cls,...ctl)=>h('div',{class:'mrow'+(cls?' '+cls:'')},h('span',{class:'ml'},label),h('span',{class:'mc'},...ctl.filter(Boolean)));
  for(const b of[B.zoomOut,B.zoomIn,B.fontDown,B.fontUp,B.full,B.pn])if(b)b.classList.add('ic');
  const aa=h('div',{},
    h('div',{class:'mh'},'表示（本ごとに覚えます）'),
    row('表紙を単独で表示','only-pages',B.cover),
    row('表示サイズ','only-pages',B.fit,B.zoomOut,B.zoomIn),
    row('文字サイズ','only-reflow',B.fontDown,B.fontUp),
    row('縦書き・横書き','only-reflow',B.wm),
    row('背景色','only-reflow',B.theme),
    h('hr'),
    row('ページ番号を大きく表示（N）','',B.pn));
  const syncAa=()=>{
    if(B.cover)B.cover.textContent=B.cover.classList.contains('on')?'オン':'オフ';
  };
  aa._onOpen=()=>{refreshToolbar();syncAa()};
  uiMenu(aaBtn,aa,{keep:true});
  const oRT=refreshToolbar;refreshToolbar=function(){oRT.apply(this,arguments);syncAa()};

  // 道具
  const toolsBtn=h('button',{class:'ui-txt ui-tools',title:'道具（書き込み・暗記・読み上げ・自動送り）'},'道具 ▾');
  const TOOLS=[[B.note,'書き込み','付箋・ペン・マーカー（EPUBは文字を選ぶ）','M'],[B.study,'暗記モード','赤シートで隠して1つずつめくる','H'],[B.tts,'読み上げ','Geminiの声で読む','R'],[B.ss,'自動送り','秒数を決めてページを進める','P']].filter(t=>t[0]);
  const trows=TOOLS.map(([b,t,d,k])=>{const r=mi(b.innerHTML,t,d,k,()=>b.click());r._b=b;return r});
  const tp=h('div',{},h('div',{class:'mh'},'道具'),...trows);
  const syncTools=()=>{let any=false;for(const r of trows){const on=r._b.classList.contains('on');r.classList.toggle('on',on);any=any||on}toolsBtn.classList.toggle('on',any)};
  tp._onOpen=syncTools;uiMenu(toolsBtn,tp);
  const mo=new MutationObserver(syncTools);for(const[b]of TOOLS){mo.observe(b,{attributes:true,attributeFilter:['class']});store.append(b)}
  syncTools();

  // … その他
  const moreBtn=h('button',{title:'その他（操作の検索・操作方法・設定）'},'…');
  uiMenu(moreBtn,h('div',{},
    mi('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>','操作を検索','名前を打って機能を実行','Ctrl+K',()=>cmdkOpen()),
    mi('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h1M9 10h1M12 10h1M15 10h1M18 10h0M7 14h10"/></svg>','操作方法','キーボードの一覧','?',()=>ACTIONS.help()),
    h('hr'),
    mi(svg('gear'),'設定','AI・データ・履歴の消去',null,()=>ACTIONS.settings())));

  // rebuild the right group in priority order; everything else goes to the menus
  for(const b of[B.bm,B.panel,B.ai])b&&b.classList.add('ic');
  // the four used most stay on the bar: reading direction, spread, full screen, bookmark
  if(B.spread){B.spread.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 6c-2-1.5-5-2-8-1.5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5v-13c-3-.5-6 0-8 1.5z"/><path d="M12 6v13"/></svg><span class="hide-sm" style="margin-left:4px;font-size:12.5px">見開き</span>';B.spread.title='見開き表示（S）'}
  if(B.full){B.full.classList.add('ic');B.full.title='全画面（F）'}
  const sepEl=()=>h('span',{class:'sep'});
  right.append(B.dir,B.spread,B.full,sepEl(),B.panel,B.bm,aaBtn,toolsBtn,B.ai,moreBtn);
  if(B.help)store.append(B.help);
  grp.replaceChildren(right);
  // close menus when the screen changes
  const sv=showView;showView=function(){uiCloseMenu();return sv.apply(this,arguments)};
}

/* ================= Ctrl+K: search commands by name ================= */
const kata2hira=s=>s.replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-0x60));
const normQ=s=>kata2hira(String(s).toLowerCase().normalize('NFKC'));
const inReader=()=>document.body.dataset.view==='reader'&&!!App.cur;
const kindIs=k=>inReader()&&App.cur.reader.kind===k;
const CMDS=[
  {g:'表示',l:'見開きの切り替え',k:'S',a:'spread',w:inReader,al:'みひらき 2ページ'},
  {g:'表示',l:'綴じ方向（右綴じ・左綴じ）',k:'D',a:'dir',w:inReader,al:'とじ 右から 左から'},
  {g:'表示',l:'表紙を単独で表示',a:'cover',w:()=>kindIs('pages'),al:'ひょうし'},
  {g:'表示',l:'表示サイズ（全体・幅・高さ）',k:'W',a:'fit',w:()=>kindIs('pages'),al:'フィット 幅に合わせる'},
  {g:'表示',l:'拡大',k:'+',a:'zoomIn',w:inReader,al:'ズーム 大きく'},
  {g:'表示',l:'縮小',k:'−',a:'zoomOut',w:inReader,al:'ズーム 小さく'},
  {g:'表示',l:'文字を大きく',a:'fontUp',w:()=>kindIs('reflow'),al:'フォント もじ'},
  {g:'表示',l:'文字を小さく',a:'fontDown',w:()=>kindIs('reflow'),al:'フォント もじ'},
  {g:'表示',l:'縦書き・横書きの切り替え',a:'wmode',w:()=>kindIs('reflow'),al:'たてがき よこがき'},
  {g:'表示',l:'背景色の切り替え',a:'theme',w:()=>kindIs('reflow'),al:'テーマ セピア ダーク 黒 夜'},
  {g:'表示',l:'ページ番号を大きく表示',k:'N',a:'pageNums',w:inReader,al:'ばんごう ページ数'},
  {g:'表示',l:'全画面',k:'F',a:'full',w:inReader,al:'フルスクリーン'},
  {g:'道具',l:'書き込み（付箋・ペン・マーカー）',k:'M',a:'notes',w:inReader,al:'メモ ふせん ペン 蛍光ペン マーカー 手書き'},
  {g:'道具',l:'暗記モード（赤シート）',k:'H',a:'study',w:inReader,al:'あかシート 隠す かくす あんき 勉強'},
  {g:'道具',l:'読み上げ',k:'R',a:'tts',w:inReader,al:'音声 おんせい よみあげ tts 声'},
  {g:'道具',l:'自動送り（スライドショー）',k:'P',a:'slideshow',w:inReader,al:'じどう スライド'},
  {g:'読む',l:'しおりを追加・編集',k:'B',a:'bm',w:inReader,al:'ブックマーク'},
  {g:'読む',l:'目次・サムネイル・メモの一覧',k:'T',a:'panel',w:inReader,al:'もくじ パネル サイドバー'},
  {g:'読む',l:'ページを指定して移動',f:()=>$('#pos').click(),w:inReader,al:'ジャンプ ページ番号 移動'},
  {g:'読む',l:'次の本を開く',f:async()=>{const c=App.cur;const t=await siblingBook(c,1);t?openSibling(c,t):toast('このフォルダには次の本がありません',2500)},w:inReader,al:'つぎ 次の巻 続き'},
  {g:'読む',l:'前の本を開く',f:async()=>{const c=App.cur;const t=await siblingBook(c,-1);t?openSibling(c,t):toast('このフォルダには前の本がありません',2500)},w:inReader,al:'まえ 前の巻'},
  {g:'読む',l:'本棚でこの本の場所を表示',f:()=>{const p=App.cur.meta.path;if(p&&shelfLoc(p))revealInShelf(p);else toast('この本のフォルダは本棚に登録されていません（サイドパネルから追加できます）',3500)},w:()=>inReader()&&isNative,al:'フォルダ 場所'},
  {g:'読む',l:'AIチャット',k:'A',a:'ai',w:inReader,al:'gemini 質問 要約 翻訳'},
  {g:'読む',l:'このタブを閉じる',f:()=>closeTabUI(App.cur),w:inReader,al:'とじる'},
  {g:'開く',l:'ファイルを開く',a:'open',al:'pdf epub zip ひらく'},
  {g:'開く',l:'フォルダを開く',a:'folder',al:'画像 ひらく'},
  {g:'移動',l:'ホーム',a:'goHome',al:'はじめ'},
  {g:'移動',l:'本棚',a:'goShelf',al:'ほんだな ライブラリ'},
  {g:'移動',l:'しおりの一覧',a:'goBms',al:'ブックマーク'},
  {g:'その他',l:'設定（AI・データ・履歴の消去）',a:'settings',al:'せってい apiキー'},
  {g:'その他',l:'読書の履歴を消す',a:'clearHistory',al:'りれき'},
  {g:'その他',l:'操作方法（キーの一覧）',a:'help',al:'ヘルプ ショートカット'},
];
function cmdkOpen(){
  if($('.cmdk-ov'))return;
  uiCloseMenu();
  const prevFocus=document.activeElement;
  const inp=h('input',{type:'text',placeholder:'操作を検索（例：見開き、赤シート、読み上げ、次の本）','aria-label':'操作を検索'});
  const list=h('div',{class:'cl',role:'listbox'});
  const ov=h('div',{class:'cmdk-ov'},h('div',{class:'cmdk'},inp,list,h('div',{class:'ft'},'↑↓ で選ぶ・Enter で実行・Esc で閉じる')));
  let items=[],sel=0;
  const close=()=>{ov.remove();if(prevFocus&&prevFocus.focus)try{prevFocus.focus({preventScroll:true})}catch(e){}};
  const run=c=>{close();if(!c)return;try{const r=c.f?c.f():ACTIONS[c.a]&&ACTIONS[c.a]();if(r&&r.catch)r.catch(errorModal)}catch(e){errorModal(e)}};
  const draw=()=>{
    const terms=normQ(inp.value).split(/\s+/).filter(Boolean);
    items=CMDS.filter(c=>(!c.w||c.w())&&(c.a?!!ACTIONS[c.a]:true)).filter(c=>{const hay=normQ(c.l+' '+(c.al||'')+' '+c.g+' '+(c.k||''));return terms.every(t=>hay.includes(t))});
    sel=Math.min(sel,Math.max(0,items.length-1));
    if(!items.length){list.replaceChildren(h('div',{class:'empty'},'見つかりませんでした'));return}
    list.replaceChildren(...items.map((c,i)=>{const el=h('div',{class:'ci'+(i===sel?' sel':''),role:'option',onmousemove:()=>{if(sel!==i){sel=i;mark()}},onclick:()=>run(c)},h('span',{class:'t'},c.l),h('span',{class:'g'},c.g),c.k?h('kbd',{},c.k):null);return el}));
  };
  const mark=()=>{[...list.children].forEach((el,i)=>el.classList.toggle('sel',i===sel));const el=list.children[sel];el&&el.scrollIntoView({block:'nearest'})};
  inp.addEventListener('input',()=>{sel=0;draw()});
  inp.addEventListener('keydown',e=>{
    e.stopPropagation();
    if(e.key==='ArrowDown'){e.preventDefault();if(items.length){sel=(sel+1)%items.length;mark()}}
    else if(e.key==='ArrowUp'){e.preventDefault();if(items.length){sel=(sel-1+items.length)%items.length;mark()}}
    else if(e.key==='Enter'&&!e.isComposing){e.preventDefault();run(items[sel])}
    else if(e.key==='Escape'){e.preventDefault();close()}
    else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();close()}
  });
  ov.addEventListener('mousedown',e=>{if(e.target===ov)close()});
  document.body.append(ov);draw();inp.focus();
}
{
  const kf=e=>{if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='k'){if(!$('#modal').hidden)return;e.preventDefault();e.stopPropagation();cmdkOpen()}};
  document.addEventListener('keydown',kf,true);extraKeys.push(kf);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&UIM.open){uiCloseMenu()}});
  KEYS.unshift(['Ctrl+K','操作を名前で検索して実行（例：見開き、赤シート、次の本）']);
}

/* ---- the page slider bar fades out after a few seconds; a click on the page brings it back ---- */
const FOOT={t:0};
function footShow(){
  if(document.body.dataset.view!=='reader')return;
  document.body.classList.remove('foothide');clearTimeout(FOOT.t);FOOT.t=setTimeout(footHide,3500);
}
function footHide(){
  const f=$('#foot');
  if(document.body.dataset.view!=='reader')return;
  if(f.matches(':hover')||f.contains(document.activeElement)&&document.activeElement.tagName!=='BUTTON'||FOOT.drag){FOOT.t=setTimeout(footHide,1500);return}
  document.body.classList.add('foothide');
}
{
  document.head.append(h('style',{},`
body.foothide[data-view=reader]:not(.immersive) #foot{display:none}
#bar .grp.only-reader .sep{width:1px;height:22px;background:var(--line);margin:0 4px}
#pgTop{display:none!important}
`));
  const seek=$('#seek');
  seek.addEventListener('pointerdown',()=>{FOOT.drag=true;footShow()});
  addEventListener('pointerup',()=>{if(FOOT.drag){FOOT.drag=false;footShow()}});
  seek.addEventListener('input',footShow);
  $('#foot').addEventListener('mouseenter',footShow);
  // a click on the page (not a drag) brings the bar back
  stageHooks.push(st=>st.addEventListener('click',footShow));
  $$('#stages .stagebox').forEach(st=>st.addEventListener('click',footShow));
  const oNav=afterNav;afterNav=function(){oNav();const r=App.cur&&App.cur.reader;if(r&&r.doc&&!r.doc._footWired){r.doc._footWired=true;r.doc.addEventListener('click',footShow)}};
  // the mouse at the very bottom of the window also shows it
  document.addEventListener('mousemove',e=>{if(e.clientY>innerHeight-36&&document.body.classList.contains('foothide'))footShow()},{passive:true});
  const sv=showView;showView=function(v){const r=sv.apply(this,arguments);if(v==='reader')footShow();return r};
}
