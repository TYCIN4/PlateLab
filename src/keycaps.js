import { boardBounds,extraShape } from './keyboard.js';
import { esc } from './controls.js';

export const unit=60;
export function hex(color,fallback='#ffffff'){
  if(/^#[a-f\d]{6}$/i.test(color))return color;
  if(/^#[a-f\d]{3}$/i.test(color))return '#'+color.slice(1).split('').map(c=>c+c).join('');
  return fallback;
}
function shade(color,factor) {
  return '#'+color.slice(1).match(/../g).map(s=>Math.round(parseInt(s,16)*factor).toString(16).padStart(2,'0')).join('');
}
const plain=s=>s.replace(/<br\s*\/?>/gi,' ').replace(/<[^>]*>/g,'').replace(/&nbsp;/g,' ')
  .replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&').replace(/&quot;/g,'"');
const font='Segoe UI, Microsoft YaHei UI, sans-serif';
const metrics=document.createElement('canvas').getContext('2d');
// Apply only local typographic rules, never imported HTML, URLs or global CSS.
export function legendStyle(css=''){
  const style={};
  for(const item of css.split(';')){
    if(!item.trim())continue;
    const [key,value]=item.split(':').map(s=>s.trim());
    if(!({'font-family':/^[\w \u4e00-\u9fff,-]+$/,'font-weight':/^(?:[1-9]00|bold|normal)$/,
      'font-style':/^(?:italic|normal)$/,'text-decoration':/^(?:underline|line-through|none)$/}[key]?.test?.(value)))
      throw Error('仅支持字体、字重、斜体和文字装饰');
    style[key]=value;
  }
  return style;
}
function legends(k,w,h,style){
  const weight=style['font-weight']??600,family=style['font-family']??font;
  const labels=k.labels.map((s,i)=>{
    if(!s||i>11)return '';
    const row=Math.floor(i/3),col=i%3,front=row===3;
    const text=plain(s);
    if(!text)return '';
    const available=Math.max(1,w-(k.decal?4:17));
    const peers=k.labels.slice(row*3,row*3+3);
    const fraction=peers[1]&&peers.filter(Boolean).length>1?1/3:peers.filter(Boolean).length>1?.47:1;
    const rows=[0,1,2].filter(j=>k.labels.slice(3*j,3*j+3).some(Boolean)).length;
    const inner=Math.max(3,h-(k.decal?4:20));
    const size=Math.min(32,Math.max(4,(k.textSize[i]||k.default.textSize)*2+7),inner/Math.max(rows,1),front?8:32);
    metrics.font=`${weight} ${size}px ${family}`;
    const width=available*fraction;
    const scale=metrics.measureText(text).width>width?` textLength="${width}" lengthAdjust="spacingAndGlyphs"`:'';
    const x=w/2+(col-1)*available/2;
    const y=front?h-6.5:(h-(k.decal?0:6))/2+(row-1)*(inner-size)/2;
    const fill=hex(k.textColor[i],hex(k.default.textColor,'#000000'));
    return `<text x="${x}" y="${y}" fill="${fill}" font-size="${size}" text-anchor="${['start','middle','end'][col]}"${scale}>${esc(text)}</text>`;
  }).join('');
  return `<g font-family="${esc(family)}" font-weight="${weight}" font-style="${style['font-style']??'normal'}" text-decoration="${style['text-decoration']??'none'}" dominant-baseline="central" pointer-events="none">${labels}</g>`;
}
export function placement(k){
  return `rotate(${k.rotation_angle} ${k.rotation_x*unit} ${k.rotation_y*unit}) translate(${k.x*unit} ${k.y*unit})`;
}
function renderKey(k,index,selected,conflict,style){
  const w=k.width*unit,h=k.height*unit,color=hex(k.color);
  const face=shade(color,.82),edge=shade(color,.6);
  const pieces=[[0,0,w,h]];
  if(extraShape(k))pieces.push([k.x2*unit,k.y2*unit,k.width2*unit,k.height2*unit]);
  const rect=([x,y,w,h],pad,base,fill,attrs='')=>{
    const inset=Math.min(pad,w*.25,h*.25);
    return `<rect x="${x+inset}" y="${y+inset}" width="${w-2*inset}" height="${Math.max(1,h-2*inset-base)}" rx="${pad<3?5:4}" fill="${fill}" ${attrs}/>`;
  };
  let cap='';
  if(!k.decal){
    cap=pieces.map(p=>rect(p,1.3,0,edge)).join('')+pieces.map(p=>rect(p,2.1,1,face)).join('');
    const pad=/^(?:DSA|XDA)/i.test(k.profile)?4:5.5;
    cap+=(k.stepped?pieces.slice(0,1):pieces).map(p=>rect(p,pad,6,color)).join('');
    if(k.nub)cap+=`<rect x="${w/2-6}" y="${h-16}" width="12" height="2.5" rx="1" fill="${edge}"/>`;
  }
  const outline=conflict?'#dc522c':selected?'#008d7a':'transparent';
  const hit=index==null?'':pieces.map(p=>rect(p,1.5,0,selected?'#00ab9312':'transparent',
    `class="lab-hit" stroke="${outline}" stroke-width="2.4" vector-effect="non-scaling-stroke" ${k.decal?'stroke-dasharray="4 2"':''}`)).join('');
  return `<g ${index==null?'':`data-cap="${index}"`} transform="${placement(k)}"><g opacity="${k.ghost?.35:1}">${cap}${legends(k,w,h,style)}</g>${hit}</g>`;
}
export function artwork(board,box,selection,issues){
  const {l,t,w,h}=box,meta=board.meta;
  const radius=Math.min(80,Math.max(0,parseFloat(meta.radii)||0));
  const bg=hex(meta.backcolor,'#eeeeee');
  let style={};
  try{style=legendStyle(meta.css);}catch{}
  const plate=`<rect x="${l*unit-10}" y="${t*unit-10}" width="${w*unit+20}" height="${h*unit+20}" rx="${meta.radii?radius:10}" fill="${bg}" stroke="${shade(bg,.89)}"/>`;
  return board.keys.length?plate+board.keys.map((k,i)=>renderKey(k,selection?i:null,selection?.has(i),issues?.has(i),style)).join(''):'';
}
export function boardSVG(board){
  const box=boardBounds(board.keys);
  const x=box.l*unit-11,y=box.t*unit-11,w=box.w*unit+22,h=box.h*unit+22;
  if(w>16000||h>16000||w*h>32e6)throw Error('配列图像尺寸过大');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(w)}" height="${Math.ceil(h)}" viewBox="${x} ${y} ${w} ${h}">${artwork(board,box)}</svg>`;
}
export async function raster(svg,format){
  const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
  try{
    const image=new Image();
    image.src=url;await image.decode();
    const canvas=document.createElement('canvas');
    canvas.width=image.width;canvas.height=image.height;
    const ctx=canvas.getContext('2d');
    if(format==='jpg'){ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);}
    ctx.drawImage(image,0,0);
    const blob=await new Promise(done=>canvas.toBlob(done,format==='jpg'?'image/jpeg':'image/png',.95));
    if(!blob)throw Error('无法生成图片');
    return blob;
  }finally{URL.revokeObjectURL(url);}
}
