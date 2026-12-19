import { Arc, BooleanOperations, ORIENTATION } from '@flatten-js/core';
import { polygon } from './contour.js';

const tolerance=1e-6;
const q=Math.tan(Math.PI/8);
const referenceWidth=347.6625;
const referenceCenters=[25.93125,126.53125,221.13125,321.73125];
const sideNames={top:'上边',bottom:'下边',left:'左边',right:'右边'};

function settingsFor(cfg,layer) {
  const prefix=layer==='pcb'?'pcbEar':'ear';
  return {
    style:cfg[prefix+'Style'],sides:cfg[prefix+'Sides'],placement:cfg[prefix+'Placement'],
    count:cfg[prefix+'Count'],spacing:cfg[prefix+'Spacing']??0,
    depth:cfg[prefix+'Depth'],width:cfg[prefix+'Width'],height:cfg[prefix+'Height'],
    positionKey:side=>prefix+side[0].toUpperCase()+side.slice(1)+'Positions',
    value:side=>cfg[prefix+side[0].toUpperCase()+side.slice(1)+'Positions']
  };
}

function signedArea(values) {
  return values.reduce((sum,[x,y],i)=>{
    const [u,v]=values[(i+1)%values.length];
    return sum+x*v-u*y;
  },0);
}

function oriented(values) {
  if(signedArea(values)>=0)return values;
  return values.map((_,index)=>{
    const i=values.length-1-index;
    const previous=values[(i-1+values.length)%values.length];
    return [values[i][0],values[i][1],-(previous[2]??0)||0];
  });
}

function facePoints(face) {
  return [...face.shapes].map(shape=>[
    shape.start.x,shape.start.y,
    shape instanceof Arc?(shape.counterClockwise?1:-1)*Math.tan(shape.sweep/4):0
  ]);
}

// Exact reference ear profile: u runs along the side, v points out of the board.
function gasketProfile(depth) {
  const delta=depth-4.9;
  const shift=([u,v,b])=>[u,v>0.8+tolerance?v+delta:v,b??0];
  return [
    [-2.9,0,q],[-2.1,.8],[-2.1,4.6,-q],[-1.8,4.9],[-.9,4.9,-q],
    [-.6,4.6],[-.6,4.29113,-.22167085],[-.70714,4.06133,2.74708948],
    [.70714,4.06133,-.22167085],[.6,4.29113],[.6,4.6,-q],[.9,4.9],
    [1.8,4.9,-q],[2.1,4.6],[2.1,.8,q]
  ].map(shift).concat([[2.9,0],[2.9,-.5],[-2.9,-.5]]);
}

function fillet(points,radius) {
  if(!radius)return points;
  return points.flatMap(([x,y],i)=>{
    const [px,py]=points.at(i-1), [nx,ny]=points[(i+1)%points.length];
    const dx=Math.sign(x-px),dy=Math.sign(y-py),sx=Math.sign(nx-x),sy=Math.sign(ny-y);
    const r=Math.min(radius,Math.hypot(x-px,y-py)/2,Math.hypot(nx-x,ny-y)/2);
    return [[x-r*dx,y-r*dy,(dx*sy-dy*sx)*q],[x+r*sx,y+r*sy]];
  }).filter(([x,y],i,p)=>Math.hypot(x-p[(i+1)%p.length][0],y-p[(i+1)%p.length][1])>1e-8);
}

function teeProfile(depth,width,barHeight) {
  const stem=Math.min(3.6,Math.max(1.8,width*.45));
  const head=Math.max(1.4,Math.min(barHeight,depth-.8));
  const neck=depth-head;
  const half=width/2,s=stem/2;
  return fillet([
    [-s,-.5],[-s,neck],[-half,neck],[-half,depth],
    [half,depth],[half,neck],[s,neck],[s,-.5]
  ],Math.min(.65,width*.08,head*.28));
}

function mapProfile(profile,side,center,w,h) {
  if(side==='top')return oriented(profile.map(([u,v,b=0])=>[center+u,-v,-b]));
  if(side==='bottom')return oriented(profile.map(([u,v,b=0])=>[center+u,h+v,b]));
  if(side==='left')return oriented(profile.map(([u,v,b=0])=>[-v,center+u,b]));
  return oriented(profile.map(([u,v,b=0])=>[w+v,center+u,-b]));
}

function sidesFor(settings) {
  if(settings.sides==='leftRight')return ['left','right'];
  if(settings.sides==='all')return ['top','bottom','left','right'];
  return ['top','bottom'];
}

function rootHalf(style,settings) {
  return style==='gasket'?2.9:settings.width/2;
}

function positions(length,count,rootHalf,corner,warnings,spacing=0) {
  if(spacing>tolerance && count>1){
    const maxSpan=Math.max(0,length-2*(rootHalf+corner));
    let pitch=spacing;
    if(pitch*(count-1)>maxSpan+tolerance){
      pitch=maxSpan/(count-1);
      warnings.add('安装耳间距已按板边空间限制');
    }
    const span=pitch*(count-1),start=(length-span)/2;
    return Array.from({length:count},(_,i)=>start+pitch*i);
  }
  if(count===4 && length>=200){
    return referenceCenters.map(x=>x/referenceWidth*length);
  }
  const inset=Math.min(length*.22,Math.max(rootHalf+corner+2,8));
  const available=Math.max(0,length-2*inset);
  const actual=Math.max(1,Math.min(count,Math.floor(available/Math.max(8,rootHalf*2+4))+1));
  if(actual<count)warnings.add(`安装耳数量已按板边空间限制为每边 ${actual} 个`);
  if(actual===1)return [length/2];
  return Array.from({length:actual},(_,i)=>inset+available*i/(actual-1));
}

function customPositions(side,settings,length,rootHalf,warnings) {
  const tokens=String(settings.value(side)??'').trim().split(/[,，;；\s]+/).filter(Boolean);
  if(!tokens.length)return [];
  const values=tokens.map(Number);
  const valid=values.filter(value=>
    Number.isFinite(value) && value>=rootHalf-tolerance && value<=length-rootHalf+tolerance);
  if(valid.length!==values.length)
    warnings.add(`${sideNames[side]}有 ${values.length-valid.length} 个安装耳位置无效或超出板边，已跳过`);
  const sorted=[...valid].sort((a,b)=>a-b),unique=[];
  for(const value of sorted){
    if(!unique.length || value-unique.at(-1)>tolerance)unique.push(value);
    else warnings.add(`${sideNames[side]}存在重合的安装耳位置，已合并`);
  }
  if(unique.length>32){
    warnings.add(`${sideNames[side]}安装耳位置超过 32 个，已限制为前 32 个`);
    unique.length=32;
  }
  return unique;
}

export function populateEarPositions(cfg,w,h,layer='plate') {
  const settings=settingsFor(cfg,layer),style=settings.style;
  if(!style || style==='none')return;
  const count=Math.max(1,Math.min(8,Math.round(settings.count||1)));
  const half=rootHalf(style,settings);
  for(const side of sidesFor(settings)){
    const key=settings.positionKey(side);
    if(String(cfg[key]??'').trim())continue;
    const length=side==='top'||side==='bottom'?w:h;
    cfg[key]=positions(length,count,half,cfg.corner,new Set(),settings.spacing)
      .map(value=>String(+value.toFixed(5))).join(', ');
  }
}

export function addBoardEars(frame,cfg,layer,warnings) {
  const settings=settingsFor(cfg,layer),style=settings.style;
  if(!frame || !style || style==='none')return {frame,holes:[]};

  const width=Math.max(...frame.points.map(p=>p[0]));
  const height=Math.max(...frame.points.map(p=>p[1]));
  const count=Math.max(1,Math.round(settings.count));
  const half=rootHalf(style,settings);
  const corner=Math.min(cfg.corner,width/2,height/2);
  const sides=sidesFor(settings);
  let current=polygon(frame.points);

  for(const side of sides){
    const along=side==='top'||side==='bottom'?width:height;
    const centers=settings.placement==='custom'?
      customPositions(side,settings,along,half,warnings):
      positions(along,count,half,corner,warnings,settings.spacing);
    for(const center of centers){
      const profile=style==='gasket'?gasketProfile(settings.depth):
        teeProfile(settings.depth,settings.width,settings.height);
      const ear=polygon(mapProfile(profile,side,center,width,height));
      try{
        const result=BooleanOperations.unify(current,ear);
        const outer=result.isValid()?
          [...result.faces].filter(face=>face.orientation()===ORIENTATION.CCW):[];
        if(outer.length!==1 || result.faces.size!==1)throw Error('安装耳轮廓无效');
        current=result;
        frame={...frame,points:facePoints(outer[0])};
      }catch{
        warnings.add('部分安装耳与板框或已有缺口冲突，已跳过');
      }
    }
  }
  return {frame,holes:[]};
}
