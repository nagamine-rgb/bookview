'use strict';
/* Large page-number badges over the reading area (toggle with the toolbar button or N) */
const PN={layer:null};
function pnOn(){return!!Store.data.prefs.pageNums}
function pnUpdate(){
  const layer=PN.layer;if(!layer)return;
  const c=App.cur;
  if(!pnOn()||!c||document.body.dataset.view!=='reader'){layer.replaceChildren();return}
  const st=c.stage,rd=$('#reader');if(!st){layer.replaceChildren();return}const sr=st.getBoundingClientRect(),rr=rd.getBoundingClientRect();
  const out=[];
  const put=(text,x,y,align)=>out.push(h('div',{class:'pnum '+align,style:`left:${x-rr.left}px;top:${y-rr.top}px`},text));
  if(c.reader.kind==='pages'){
    const els=[...st.querySelectorAll('.spread > .pg')];
    els.forEach((el,k)=>{
      const p=c.reader.spreads[c.reader.si][Array.prototype.indexOf.call(el.parentNode.children,el)];
      if(p==null)return;
      const r=el.getBoundingClientRect();
      const L=Math.max(r.left,sr.left),R=Math.min(r.right,sr.right),B=Math.min(r.bottom,sr.bottom);
      if(R-L<20)return;
      const isLeft=els.length>1&&r.left<=Math.min(...els.map(e=>e.getBoundingClientRect().left))+1;
      if(isLeft)put(String(p+1),L+10,B-10,'bl');else put(String(p+1),R-10,B-10,'br');
    });
  }else{
    const r=c.reader;put(`${r.page+1} / ${r.pages}`,sr.left+sr.width/2,sr.bottom-8,'bc');
  }
  layer.replaceChildren(...out);
}
{
  PN.layer=h('div',{id:'pnLayer'});$('#reader').append(PN.layer);
  const btn=h('button',{'data-act':'pageNums',id:'b-pn',title:'ページ番号を大きく表示（N）',html:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h16M4 15h16M10 3L8 21M16 3l-2 18"/></svg>'});
  $('#b-panel').before(btn);
  const sync=()=>btn.classList.toggle('on',pnOn());sync();
  ACTIONS.pageNums=()=>{Store.data.prefs.pageNums=!pnOn();Store.saveSoon();sync();pnUpdate();toast(pnOn()?'ページ番号を表示します':'ページ番号を隠しました',1200)};
  const origNav=afterNav;afterNav=function(){origNav();requestAnimationFrame(pnUpdate)};
  const ro=new ResizeObserver(()=>requestAnimationFrame(pnUpdate));
  stageHooks.push(st=>{st.addEventListener('scroll',()=>requestAnimationFrame(pnUpdate),{passive:true});ro.observe(st)});
  {const kf=e=>{
    if(e.key!=='n'&&e.key!=='N')return;
    if(document.body.dataset.view!=='reader'||!$('#modal').hidden||e.ctrlKey||e.metaKey||e.altKey||e.isComposing)return;
    const t=e.target;if(t&&((t.tagName==='INPUT'&&t.type!=='range')||t.tagName==='TEXTAREA'||t.tagName==='SELECT'))return;
    e.preventDefault();ACTIONS.pageNums();
  };document.addEventListener('keydown',kf);extraKeys.push(kf)}
  KEYS.push(['N','ページ番号の大きな表示をオン・オフ']);
}
