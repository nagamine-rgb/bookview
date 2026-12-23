'use strict';
/* Auto page turning (slideshow) - integrated directly into the top bar button (no floating launcher bar).
   Left click (or P): start / stop.
   Right click on the button (or Settings): change interval seconds. */
const SS={on:false,left:0,timer:0,last:0,busy:false};
function ssCfg(){const P=Store.data.prefs;if(!P.slide)P.slide={};if(!(P.slide.sec>0))P.slide.sec=5;return P.slide}
const ssSec=()=>clamp(+ssCfg().sec||5,1,600);
function ssSetSec(v){
  const n=clamp(Math.round(+v)||5,1,600);
  ssCfg().sec=n;Store.saveSoon();
  if(SS.on)ssReset();else ssRender();
  return n;
}
window.ssSec=ssSec;
window.ssSetSec=ssSetSec;

const SS_IC={
  play:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="6,4 20,12 6,20"/></svg>',
  stop:'<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="1.8"/></svg>',
};
function ssWaiting(){
  return !$('#modal').hidden||document.body.dataset.view!=='reader'||!App.cur;
}
function ssRender(){
  const b=$('#b-ss');if(!b)return;
  b.classList.toggle('on',SS.on);
  const ic=b.querySelector('.ssic'),cd=b.querySelector('.sscd'),pg=b.querySelector('.sspg');
  if(ic)ic.innerHTML=SS.on?SS_IC.stop:SS_IC.play;
  if(cd){cd.hidden=!SS.on;cd.textContent=SS.on?`${Math.ceil(SS.left)}s`:''}
  if(pg)pg.style.width=SS.on?`${clamp(100-100*SS.left/ssSec(),0,100)}%`:'0%';
  b.title=SS.on?`自動送り中（${ssSec()}秒ごと）：クリックで停止（P）／右クリックで秒数変更`:`自動送り（${ssSec()}秒ごと）：クリックで開始（P）／右クリックで秒数変更`;
}
function ssReset(){SS.left=ssSec();ssRender()}
async function ssAdvance(){
  const c=App.cur;if(!c||SS.busy)return;SS.busy=true;
  const pk=()=>App.cur?App.cur.key+'|'+JSON.stringify(App.cur.reader.getPos()):'';
  const before=pk();
  try{const p=c.reader.next();if(p&&p.then)await p}catch(e){}
  await new Promise(r=>setTimeout(r,120));
  SS.busy=false;
  if(pk()===before){ssStop();toast('最後のページなので自動送りを止めました',2500);return}
  ssReset();
}
function ssTick(){
  const now=performance.now(),dt=(now-SS.last)/1000;SS.last=now;
  if(!SS.on||SS.busy)return;
  if(ssWaiting()){ssRender();return}
  SS.left-=dt;
  if(SS.left<=0)ssAdvance();else ssRender();
}
function ssStart(){
  if(!App.cur)return;
  SS.on=true;ssReset();
  SS.last=performance.now();clearInterval(SS.timer);SS.timer=setInterval(ssTick,100);
  toast(`${ssSec()}秒ごとにページを進めます（右クリックで秒数変更）`,1800);
}
function ssStop(){SS.on=false;clearInterval(SS.timer);SS.timer=0;ssRender()}
ACTIONS.slideshow=()=>{if(SS.on)ssStop();else ssStart()};

async function ssConfigModal(){
  const inp=h('input',{type:'number',min:1,max:600,step:1,value:ssSec()});
  const presets=h('div',{style:'display:flex;gap:6px;flex-wrap:wrap'},...[2,3,5,10,15,30,60].map(s=>h('button',{style:'border-color:var(--line);font-size:12px;padding:4px 10px',onclick:()=>{inp.value=s}},`${s}秒`)));
  const v=await modal({title:'自動送りの秒数',body:h('div',{class:'form'},h('label',{},'何秒ごとにページを進めるか（1〜600秒）',inp),presets),
    buttons:[{label:'キャンセル',value:null},{label:'保存',primary:true,value:()=>inp.value}]});
  if(v==null||v==='')return;
  const n=ssSetSec(v);
  toast(`自動送りを ${n}秒 に設定しました`,1600);
}
{
  document.head.append(h('style',{},`
#b-ss{position:relative;overflow:hidden;gap:4px}
#b-ss .ssic{display:inline-flex;align-items:center}
#b-ss .ssic svg{width:16px;height:16px}
#b-ss .sscd{font-size:11.5px;font-variant-numeric:tabular-nums;min-width:18px;text-align:right}
#b-ss .sspg{position:absolute;left:0;bottom:0;height:2px;background:var(--accent);width:0;transition:width .1s linear;pointer-events:none}
`));
  const btn=h('button',{'data-act':'slideshow',id:'b-ss'},h('span',{class:'ssic',html:SS_IC.play}),h('span',{class:'sscd',hidden:true}),h('span',{class:'sspg'}));
  btn.addEventListener('contextmenu',e=>{e.preventDefault();e.stopPropagation();ssConfigModal()});
  $('#b-panel').before(btn);
  ssRender();

  const kf=e=>{
    if(e.key!=='p'&&e.key!=='P')return;
    if(document.body.dataset.view!=='reader'||!$('#modal').hidden||e.ctrlKey||e.metaKey||e.altKey||e.isComposing)return;
    const t=e.target;if(t&&((t.tagName==='INPUT'&&t.type!=='range')||t.tagName==='TEXTAREA'||t.tagName==='SELECT'))return;
    e.preventDefault();ACTIONS.slideshow();
  };
  document.addEventListener('keydown',kf);extraKeys.push(kf);
  KEYS.push(['P','自動送り（スライドショー）の開始・停止（ボタン右クリックで秒数変更）']);

  const origNav=afterNav;afterNav=function(){origNav();if(SS.on&&!SS.busy)ssReset()};
  const origClose=closeReader;closeReader=function(t){if(!t||t===App.cur)ssStop();origClose(t)};
  const origAct=window.onTabActivated;window.onTabActivated=function(){if(SS.on)ssStop();origAct&&origAct.apply(this,arguments)};
  const sv=showView;showView=function(v){if(v!=='reader'&&SS.on)ssStop();return sv.apply(this,arguments)};
}
