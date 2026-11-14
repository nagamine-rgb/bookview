'use strict';
/* Auto page turning (slideshow) */
const SS={on:false,paused:false,left:0,timer:0,last:0,busy:false};
function ssCfg(){const P=Store.data.prefs;if(!P.slide)P.slide={};if(!(P.slide.sec>0))P.slide.sec=5;return P.slide}
const ssSec=()=>clamp(+ssCfg().sec||5,1,600);
const SS_IC={
  show:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M10 8.5v5l4-2.5z" fill="currentColor"/><path d="M8 21h8M12 17v4"/></svg>',
  play:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5v14l12-7z"/></svg>',
  pause:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
};
function ssWaiting(){
  if(!$('#modal').hidden||document.body.dataset.view!=='reader'||!App.cur)return true;
  if(typeof TTS!=='undefined'&&(TTS.state==='playing'||TTS.state==='loading'))return 'tts';
  return false;
}
function ssRender(){
  const b=$('#ssPlay');if(!b)return;
  const run=SS.on&&!SS.paused;if(b.dataset.st!==String(run)){b.dataset.st=String(run);b.innerHTML=run?SS_IC.pause:SS_IC.play;b.title=run?'一時停止（P）':'開始・再開（P）'}
  $('#b-ss').classList.toggle('on',SS.on);
  const w=ssWaiting();
  $('#ssLeft').textContent=!SS.on?'停止中':SS.paused?'一時停止中':w==='tts'?'読み上げ待ち':`次まで ${Math.ceil(SS.left)}秒`;
  $('#ssProg').style.width=SS.on?`${100-100*SS.left/ssSec()}%`:'0%';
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
  if(!SS.on||SS.paused||SS.busy)return;
  if(ssWaiting()){ssRender();return}
  SS.left-=dt;
  if(SS.left<=0)ssAdvance();else ssRender();
}
function ssStart(){
  if(!App.cur)return;
  SS.on=true;SS.paused=false;$('#ssBar').hidden=false;ssReset();
  SS.last=performance.now();clearInterval(SS.timer);SS.timer=setInterval(ssTick,100);
  toast(`${ssSec()}秒ごとにページを進めます`,1500);
}
function ssStop(hide){SS.on=false;SS.paused=false;clearInterval(SS.timer);SS.timer=0;if(hide)$('#ssBar').hidden=true;if($('#ssPlay'))ssRender()}
function ssToggle(){
  if(!SS.on){ssStart();return}
  SS.paused=!SS.paused;SS.last=performance.now();ssRender();
}
ACTIONS.slideshow=()=>{if(SS.on)ssStop(true);else ssStart()};
{
  document.head.append(h('style',{},`
#ssBar{position:absolute;left:50%;top:14px;transform:translateX(-50%);z-index:8;background:rgba(24,24,28,.96);border:1px solid var(--line);border-radius:12px;box-shadow:0 6px 24px #0008;padding:6px 8px 8px;display:flex;align-items:center;gap:6px;font-size:12px;color:#d6d2c9;overflow:hidden}
#ssBar button{padding:3px 7px;font-size:12px;border-color:var(--line)}
#ssBar .ic{width:30px;height:28px;padding:0;display:inline-flex;align-items:center;justify-content:center}
#ssBar .ic svg{width:15px;height:15px;pointer-events:none}
#ssPlay{background:var(--accent);color:#1a1510;border-color:var(--accent)!important}
#ssBar input{width:56px;padding:3px 6px;font-size:12px;text-align:right}
#ssLeft{min-width:86px;color:var(--muted);font-variant-numeric:tabular-nums}
#ssBar .bar{position:absolute;left:0;right:0;bottom:0;height:3px;background:#0006}
#ssProg{height:100%;background:var(--accent);width:0;transition:width .1s linear}
body.immersive #ssBar{opacity:.35}body.immersive #ssBar:hover{opacity:1}
`));
  const sec=h('input',{type:'number',min:1,max:600,step:1,value:ssSec(),'aria-label':'秒数',title:'何秒ごとにページを進めるか（1〜600秒）'});
  const setSec=v=>{const n=clamp(Math.round(+v)||5,1,600);sec.value=n;ssCfg().sec=n;Store.saveSoon();if(SS.on)ssReset()};
  sec.addEventListener('change',()=>setSec(sec.value));
  sec.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Enter'){setSec(sec.value);sec.blur()}});
  const bar=h('div',{id:'ssBar',class:'floatbar',hidden:true},
    h('span',{class:'grip'}),
    h('button',{class:'ic',id:'ssPlay',onclick:ssToggle,html:SS_IC.play}),
    h('span',{},'自動送り'),
    h('button',{title:'1秒短く',onclick:()=>setSec(+sec.value-1)},'−'),sec,h('button',{title:'1秒長く',onclick:()=>setSec(+sec.value+1)},'＋'),h('span',{},'秒'),
    h('span',{id:'ssLeft'}),
    h('button',{title:'今すぐ次へ',onclick:()=>{if(SS.on)ssAdvance();else App.cur&&App.cur.reader.next()}},'次へ'),
    h('button',{title:'自動送りを止めて閉じる',onclick:()=>ssStop(true)},'✕'),
    h('div',{class:'bar'},h('div',{id:'ssProg'})));
  $('#reader').append(bar);makeFloatDraggable(bar,'slide');
  const btn=h('button',{'data-act':'slideshow',id:'b-ss',title:'自動でページを進める（P）',html:SS_IC.show});
  ($('#b-tts')||$('#b-bm')).before(btn);
  ssRender();

  {const kf=e=>{
    if(e.key!=='p'&&e.key!=='P')return;
    if(document.body.dataset.view!=='reader'||!$('#modal').hidden||e.ctrlKey||e.metaKey||e.altKey||e.isComposing)return;
    const t=e.target;if(t&&((t.tagName==='INPUT'&&t.type!=='range')||t.tagName==='TEXTAREA'||t.tagName==='SELECT'))return;
    e.preventDefault();
    if(!SS.on)ssStart();else ssToggle();
  };document.addEventListener('keydown',kf);extraKeys.push(kf)}
  KEYS.push(['P','自動でページを進める（スライドショー）・一時停止']);

  // turning the page yourself restarts the countdown; stop when the book goes away
  const origNav=afterNav;afterNav=function(){origNav();if(SS.on&&!SS.busy)ssReset()};
  const origClose=closeReader;closeReader=function(t){if(!t||t===App.cur)ssStop(true);origClose(t)};
  const origAct=window.onTabActivated;window.onTabActivated=function(){if(SS.on)ssStop(true);origAct&&origAct.apply(this,arguments)};
  const sv=showView;showView=function(v){if(v!=='reader'&&SS.on)ssStop(true);return sv.apply(this,arguments)};
}
