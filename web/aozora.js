'use strict';
/* Plain text and Aozora Bunko (青空文庫) support: converts a .txt into chapters that ReflowReader can show */

const Gaiji={map:null,load(){return this.map?Promise.resolve(this.map):fetch(new URL('lib/jisx0213.json',location.href)).then(r=>r.json()).then(m=>this.map=m).catch(()=>this.map={})}};

function decodeText(u8){
  if(u8[0]===0xEF&&u8[1]===0xBB&&u8[2]===0xBF)return new TextDecoder('utf-8').decode(u8.subarray(3));
  if(u8[0]===0xFF&&u8[1]===0xFE)return new TextDecoder('utf-16le').decode(u8.subarray(2));
  if(u8[0]===0xFE&&u8[1]===0xFF)return new TextDecoder('utf-16be').decode(u8.subarray(2));
  try{return new TextDecoder('utf-8',{fatal:true}).decode(u8)}catch(e){}
  try{return new TextDecoder('shift_jis').decode(u8)}catch(e){}
  return new TextDecoder('utf-8').decode(u8);
}
const isAozora=t=>/［＃/.test(t)||(/《[^》\n]{1,40}》/.test(t)&&/底本：/.test(t))||/【テキスト中に現れる記号について】/.test(t);
const zen2num=s=>Number(String(s).replace(/[０-９]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xFEE0)));
const escH=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

const TEXT_CSS=`
body{font-family:"Yu Mincho","YuMincho","Hiragino Mincho ProN","Hiragino Mincho Pro","MS PMincho","Noto Serif JP",serif;line-height:1.9;font-size:1.05em}
p{margin:0;min-height:1em}
.ttl{margin:0 0 1em;font-size:1.6em;font-weight:700;line-height:1.5}
.sub{font-size:1.15em;margin:0 0 1em}
.au{margin:2em 0 0;font-size:1.1em}
h3{font-size:1.45em;margin:1.2em 0 1em;line-height:1.5}
h4{font-size:1.25em;margin:1em 0 .8em;line-height:1.5}
h5{font-size:1.08em;margin:.8em 0 .6em;line-height:1.5}
.tcy{text-combine-upright:all;-webkit-text-combine:horizontal}
.gaiji{color:#b0453b}
.jitsuki{text-align:end}
.fig{text-align:center;margin:1em 0}
.fig img{max-width:100%;max-height:100%}
.cap{font-size:.85em;display:block}
.colophon{font-size:.85em;line-height:1.7;color:#6b665c}
rt{font-size:.5em}
.small{font-size:.85em}.large{font-size:1.2em}
`;
const BOUTEN={'傍点':'filled sesame','白ゴマ傍点':'open sesame','丸傍点':'filled circle','黒丸傍点':'filled circle','白丸傍点':'open circle','二重丸傍点':'filled double-circle','蛇の目傍点':'open double-circle','黒三角傍点':'filled triangle','白三角傍点':'open triangle','ばつ傍点':'"×"'};
const BOUSEN={'傍線':'solid','二重傍線':'double','鎖線':'dotted','破線':'dashed','波線':'wavy'};
// find the last occurrence of plain text tp in html s (ignoring tags and ruby readings); returns [start,end] raw indices that keep tags balanced
function findPlain(s,tp){
  if(!tp)return null;
  let plain='';const idx=[];let i=0,inRt=0;
  while(i<s.length){
    if(s[i]==='<'){const j=s.indexOf('>',i);const tag=s.slice(i,j+1);if(/^<rt\b/.test(tag))inRt++;else if(/^<\/rt>/.test(tag))inRt--;i=j+1;continue}
    if(!inRt){plain+=s[i];idx.push(i)}
    i++;
  }
  const k=plain.lastIndexOf(tp);if(k<0)return null;
  let a=idx[k],b=idx[k+tp.length-1]+1;
  const openRubyBefore=s.lastIndexOf('<ruby>',a),closeRubyBefore=s.lastIndexOf('</ruby>',a);
  if(openRubyBefore>closeRubyBefore)a=openRubyBefore;
  const seg=s.slice(a,b);const opens=(seg.match(/<ruby>/g)||[]).length,closes=(seg.match(/<\/ruby>/g)||[]).length;
  if(opens>closes){const e=s.indexOf('</ruby>',b);if(e>=0)b=e+7}
  return[a,b];
}
function wrapKind(kind,inner){
  kind=kind.replace(/^(左に|右に)/,'');
  if(BOUTEN[kind])return `<em style="font-style:normal;text-emphasis:${BOUTEN[kind]};-webkit-text-emphasis:${BOUTEN[kind]}">${inner}</em>`;
  if(BOUSEN[kind])return `<span style="text-decoration:underline ${BOUSEN[kind]}">${inner}</span>`;
  if(kind==='太字')return `<b>${inner}</b>`;
  if(kind==='斜体')return `<i>${inner}</i>`;
  if(kind==='縦中横')return `<span class="tcy">${inner}</span>`;
  if(/小さな文字|下付き小文字|上付き小文字/.test(kind))return /下付き/.test(kind)?`<sub>${inner}</sub>`:/上付き/.test(kind)?`<sup>${inner}</sup>`:`<span class="small">${inner}</span>`;
  if(/大きな文字/.test(kind))return `<span class="large">${inner}</span>`;
  return null;
}

// Converts Aozora-format text into {title, author, chapters:[{html}], toc:[{label, ci, id, level}]}
function aozoraParse(text,fallbackTitle){
  const G=Gaiji.map||{};
  let lines=text.replace(/\r\n?/g,'\n').split('\n');
  // header: title / author ... then the symbol explanation block between dashed lines
  let head=[];let bodyStart=0;
  const dashIdx=lines.slice(0,80).findIndex(l=>/^-{20,}\s*$/.test(l));
  if(dashIdx>=0){
    const end=lines.slice(dashIdx+1,dashIdx+120).findIndex(l=>/^-{20,}\s*$/.test(l));
    head=lines.slice(0,dashIdx);bodyStart=end>=0?dashIdx+end+2:dashIdx+1;
  }else{
    const blank=lines.slice(0,8).findIndex(l=>!l.trim());
    if(blank>0&&blank<=4){head=lines.slice(0,blank);bodyStart=blank}
  }
  head=head.filter(l=>l.trim());
  const title=(head[0]||fallbackTitle||'').trim();
  const author=head.length>1?head[head.length-1].trim():'';
  let body=lines.slice(bodyStart);
  let colophon=[];
  const cIdx=(()=>{for(let i=body.length-1;i>=Math.max(0,body.length-200);i--)if(/^底本：/.test(body[i]))return i;return -1})();
  if(cIdx>=0){let s=cIdx;while(s>0&&!body[s-1].trim())s--;colophon=body.slice(cIdx);body=body.slice(0,s)}

  const chapters=[];const toc=[];
  let cur=[],curLen=0,hid=0;
  const newChap=()=>{if(cur.length){chapters.push({html:cur.join('\n'),size:curLen});cur=[];curLen=0}};
  // title page
  cur.push(`<div class="titlepage"><p class="ttl">${escH(title)}</p>${head.slice(1,-1).map(l=>`<p class="sub">${escH(l.trim())}</p>`).join('')}${author?`<p class="au">${escH(author)}</p>`:''}</div>`);
  newChap();
  const blockIndent=[];let blockJitsuki=false;
  for(let raw of body){
    let s=escH(raw);
    // gaiji
    s=s.replace(/※［＃([^］]*?)］/g,(m,desc)=>{
      let k=/第[34]水準(\d)-(\d+)-(\d+)/.exec(desc);if(k){const ch=G[`${k[1]}-${+k[2]}-${+k[3]}`];if(ch)return ch}
      let u=/U\+([0-9A-Fa-f]{4,6})/.exec(desc);if(u)return String.fromCodePoint(parseInt(u[1],16));
      const nm=/「([^」]+)」/.exec(desc);return `<span class="gaiji" title="${(nm?nm[1]:desc).replace(/"/g,'')}">〓</span>`;
    });
    s=s.replace(/〔([^〕]*)〕/g,'$1');
    // ruby
    s=s.replace(/｜([^｜《》]+?)《([^》]+)》/g,'<ruby>$1<rt>$2</rt></ruby>');
    s=s.replace(/([\p{Script=Han}々〆〇ヶ仝]+|[\p{Script=Katakana}ー]+|[A-Za-z0-9Ａ-Ｚａ-ｚ０-９'’]+|[\p{Script=Hiragana}]+)《([^》]+)》/gu,'<ruby>$1<rt>$2</rt></ruby>');
    // page breaks
    if(/［＃(改ページ|改丁|改段|改見開き)］/.test(s)){s=s.replace(/［＃(改ページ|改丁|改段|改見開き)］/g,'');if(!s.trim()){newChap();continue}newChap()}
    // block annotations
    let m;
    if((m=/^\s*［＃ここから([０-９\d]+)字下げ(?:、折り返して([０-９\d]+)字下げ)?[^］]*］\s*$/.exec(s))){blockIndent.push([zen2num(m[1]),m[2]?zen2num(m[2]):null]);continue}
    if(/^\s*［＃ここで字下げ終わり］\s*$/.test(s)){blockIndent.pop();continue}
    if(/^\s*［＃ここから地付き］\s*$/.test(s)){blockJitsuki=true;continue}
    if(/^\s*［＃ここで地付き終わり］\s*$/.test(s)){blockJitsuki=false;continue}
    if(/^\s*［＃(ここから|ここで)[^］]*］\s*$/.test(s))continue;
    let indent=null,hang=null,jitsuki=blockJitsuki,ageN=0,heading=null;
    if((m=/^［＃([０-９\d]+)字下げ］/.exec(s))){indent=zen2num(m[1]);s=s.slice(m[0].length)}
    if(blockIndent.length){const b=blockIndent[blockIndent.length-1];if(indent==null)indent=b[0];hang=b[1]}
    if(/［＃地付き］/.test(s)){jitsuki=true;s=s.replace(/［＃地付き］/g,'')}
    if((m=/［＃地から([０-９\d]+)字上げ］/.exec(s))){jitsuki=true;ageN=zen2num(m[1]);s=s.replace(m[0],'')}
    // illustrations
    s=s.replace(/［＃(?:「([^」]*)」のキャプション付きの)?(?:挿絵|図|写真)?（([^）、]+\.(?:png|jpe?g|gif|bmp|webp))[^）]*）入る］/gi,(mm,cap,file)=>`</p><div class="fig"><img src="../${file}" alt=""/>${cap?`<span class="cap">${cap}</span>`:''}</div><p>`);
    // range annotations: ［＃X］…［＃X終わり］
    s=s.replace(/［＃((?:大|中|小)見出し|[^］]{1,12}?)］(.*?)［＃\1終わり］/g,(mm,kind,inner)=>{
      const hm=/^(大|中|小)見出し$/.exec(kind);if(hm){heading={lv:hm[1],text:inner};return inner}
      return wrapKind(kind,inner)??inner;
    });
    // reference annotations: X［＃「X」に傍点］
    let guard=0;
    while((m=/［＃「((?:[^」]|」(?!(?:に|は|の)))+)」(?:に|は|の)([^］]*)］/.exec(s))&&guard++<40){
      const target=m[1],kind=m[2].trim(),before=s.slice(0,m.index),after=s.slice(m.index+m[0].length);
      const hm=/^(大|中|小)見出し$/.exec(kind);
      const plain=t=>t.replace(/<rt>.*?<\/rt>/g,'').replace(/<[^>]+>/g,'');
      if(hm){heading={lv:hm[1],text:plain(target)};s=before+after;continue}
      const span=findPlain(before,plain(target));
      if(!span){s=before+after;continue}
      const tgt=before.slice(span[0],span[1]);
      const w=wrapKind(kind,tgt);
      s=w?before.slice(0,span[0])+w+before.slice(span[1])+after:before+after;
    }
    s=s.replace(/［＃[^］]*］/g,'');
    const style=[];
    if(indent!=null&&indent>0)style.push(`padding-inline-start:${hang!=null?hang:indent}em`,hang!=null?`text-indent:${indent-hang}em`:'');
    if(jitsuki){style.push('text-align:end');if(ageN)style.push(`padding-inline-end:${ageN}em`)}
    const st=style.filter(Boolean).length?` style="${style.filter(Boolean).join(';')}"`:'';
    if(heading){
      const tag={大:'h3',中:'h4',小:'h5'}[heading.lv];const id='h'+(hid++);
      if(heading.lv==='大'&&curLen>800)newChap();
      toc.push({label:heading.text.trim(),ci:chapters.length,id,level:{大:1,中:2,小:3}[heading.lv]});
      cur.push(`<${tag} id="${id}"${st}>${s.trim()||'&#8203;'}</${tag}>`);
    }else cur.push(`<p${st}>${s||'<br/>'}</p>`.replace(/<p[^>]*><\/p>/g,''));
    curLen+=raw.length;
    if(curLen>30000&&!raw.trim())newChap();
  }
  newChap();
  if(colophon.length)chapters.push({html:`<div class="colophon">${colophon.map(l=>`<p>${escH(l)||'<br/>'}</p>`).join('')}</div>`,size:colophon.join('').length,colophon:true});
  if(colophon.length)toc.push({label:'底本・奥付',ci:chapters.length-1,id:'',level:1});
  return{title,author,chapters,toc,vertical:true};
}

function plainParse(text,fallbackTitle){
  const lines=text.replace(/\r\n?/g,'\n').split('\n');
  const ja=(text.slice(0,4000).match(/[぀-ヿ一-鿿]/g)||[]).length;
  const chapters=[];let cur=[],len=0;
  for(const l of lines){cur.push(`<p>${escH(l)||'<br/>'}</p>`);len+=l.length;if(len>30000&&!l.trim()){chapters.push({html:cur.join('\n'),size:len});cur=[];len=0}}
  if(cur.length)chapters.push({html:cur.join('\n'),size:len});
  return{title:fallbackTitle,author:'',chapters,toc:[],vertical:ja>400};
}

// Builds an object with the same shape ReflowReader expects from parseEpub()
function textBookEp(parsed,assets,assetBase,fsDir){
  const vfiles=new Map();
  const wm=parsed.vertical?'html{writing-mode:vertical-rl;-webkit-writing-mode:vertical-rl}':'';
  parsed.chapters.forEach((c,i)=>vfiles.set(`text/c${i}.xhtml`,`<!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" lang="ja"><head><meta charset="utf-8"/><style>${TEXT_CSS}${wm}</style></head><body>${c.html}</body></html>`));
  const get=p=>{
    if(!p)return null;
    if(vfiles.has(p))return{name:p,async:()=>Promise.resolve(vfiles.get(p)),_data:{uncompressedSize:vfiles.get(p).length}};
    if(assets){const q=(assetBase?assetBase+'/':'')+p;return assets.file(q)||Object.values(assets.files).find(z=>z.name.toLowerCase()===q.toLowerCase())||null}
    // a .txt opened from disk: illustrations sit next to the file (images only, never outside its folder)
    if(fsDir&&/\.(png|jpe?g|gif|bmp|webp)$/i.test(p)&&!/(^|[\\/])\.\.([\\/]|$)|^[\\/]|^[a-z]:/i.test(p))return{name:p,async:()=>invoke('read_file',{path:fsDir+'/'+p})};
    return null;
  };
  const toc=[];const stack=[{level:0,children:toc}];
  for(const t of parsed.toc){
    const item={label:t.label,target:{path:`text/c${t.ci}.xhtml`,frag:t.id},children:[]};
    while(stack.length>1&&stack[stack.length-1].level>=t.level)stack.pop();
    stack[stack.length-1].children.push(item);stack.push({level:t.level,children:item.children});
  }
  return{
    zip:assets||null,get,
    text:async p=>{const f=get(p);if(!f)throw new Error('見つかりません: '+p);return f.async('string')},
    title:parsed.title,ppd:parsed.vertical?'rtl':'ltr',fixed:false,encrypted:new Set(),toc,
    spine:parsed.chapters.map((c,i)=>({item:{path:`text/c${i}.xhtml`,size:Math.max(200,c.size*2),mt:'application/xhtml+xml',props:''},linear:true})),
    isText:true,author:parsed.author,
  };
}
async function openTextBytes(u8,{name,key,type,assets,assetBase,fsDir}){
  const text=decodeText(u8);
  const aoz=isAozora(text);
  if(aoz)await Gaiji.load();
  const parsed=aoz?aozoraParse(text,stripExt(name)):plainParse(text,stripExt(name));
  const ep=textBookEp(parsed,assets,assetBase,fsDir);
  const title=(aoz&&parsed.title)?parsed.title:stripExt(name);
  return startReader({key,name:title,type,defaults:{dir:parsed.vertical?'rtl':'ltr',spread:innerWidth>=1100&&!parsed.vertical},create:(st,o)=>new ReflowReader(ep,st,o)});
}
async function openTextFile(file){
  const fsDir=typeof isNative!=='undefined'&&isNative&&App.openingPath?App.openingPath.replace(/[\\/][^\\/]*$/,''):null;
  return openTextBytes(new Uint8Array(await file.arrayBuffer()),{name:file.name,key:`txt:${file.name}:${file.size}`,type:'テキスト',fsDir});
}
async function openTextZip(zip,entry,file){
  const u8=new Uint8Array(await entry.async('arraybuffer'));
  return openTextBytes(u8,{name:baseName(entry.name)===baseName(file.name)?file.name:file.name.replace(/\.(zip|cbz)$/i,'')+'.txt',key:`zip:${file.name}:${file.size}`,type:'テキスト',assets:zip,assetBase:dirName(entry.name)});
}

// typographic cover for books without an image
function textCover(title,author){
  const c=document.createElement('canvas');c.width=224;c.height=320;const x=c.getContext('2d');
  let hsh=0;for(const ch of title)hsh=(hsh*31+ch.codePointAt(0))>>>0;
  const hues=[[34,40,28],[210,30,26],[150,25,24],[0,30,28],[270,22,28],[190,30,24]];const[hh,ss,ll]=hues[hsh%hues.length];
  x.fillStyle=`hsl(${hh} ${ss}% ${ll}%)`;x.fillRect(0,0,224,320);
  x.strokeStyle='rgba(255,255,255,.35)';x.lineWidth=2;x.strokeRect(12,12,200,296);
  x.fillStyle='#f6efe2';x.textAlign='center';x.textBaseline='top';
  const t=[...title.replace(/\s+/g,'')].slice(0,30);const fs=t.length>14?20:26;
  x.font=`700 ${fs}px "Yu Mincho","Hiragino Mincho ProN",serif`;
  const perCol=Math.floor(240/(fs+2));const cols=Math.ceil(t.length/perCol);
  for(let ci=0;ci<cols;ci++)for(let i=0;i<perCol&&ci*perCol+i<t.length;i++)x.fillText(t[ci*perCol+i],176-ci*(fs+8),34+i*(fs+2));
  if(author){x.font='15px "Yu Mincho","Hiragino Mincho ProN",serif';[...author].slice(0,12).forEach((ch,i)=>x.fillText(ch,50,120+i*17))}
  return c;
}
