import { Arc, BooleanOperations, ORIENTATION } from '@flatten-js/core';
import { polygon } from './contour.js';

const tolerance=1e-6;
const q=Math.tan(Math.PI/8);
const referenceWidth=347.6625;
const referenceCenters=[25.93125,126.53125,221.13125,321.73125];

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

function roundedProfile(depth,width) {
  const root=.8,half=width/2,r=Math.min(2,depth/2,width/4);
  const top=Math.max(root+tolerance,depth-r);
  return [
    [-half-root,0,q],[-half,root],[-half,top,-q],[-half+r,depth],
    [half-r,depth,-q],[half,top],[half,root,q],[half+root,0],
    [half+root,-.5],[-half-root,-.5]
  ];
}

function mapProfile(profile,side,center,w,h) {
  if(side==='top')return oriented(profile.map(([u,v,b=0])=>[center+u,-v,-b]));
  if(side==='bottom')return oriented(profile.map(([u,v,b=0])=>[center+u,h+v,b]));
  if(side==='left')return oriented(profile.map(([u,v,b=0])=>[-v,center+u,b]));
  return oriented(profile.map(([u,v,b=0])=>[w+v,center+u,-b]));
}

function positions(length,count,rootHalf,corner,warnings) {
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

export function addBoardEars(frame,cfg,layer,warnings) {
  const style=layer==='plate'?cfg.earStyle:
    layer==='pcb'&&cfg.pcbEars?'gasket':'none';
  if(!frame || !style || style==='none')return {frame,holes:[]};

  const width=Math.max(...frame.points.map(p=>p[0]));
  const height=Math.max(...frame.points.map(p=>p[1]));
  const count=Math.max(1,Math.round(layer==='pcb'?cfg.pcbEarCount:cfg.earCount));
  const depth=layer==='pcb'?cfg.pcbEarDepth:cfg.earDepth;
  const tabWidth=cfg.earWidth;
  const rootHalf=style==='gasket'?2.9:tabWidth/2+.8;
  const sides=layer==='pcb'?['top','bottom']:
    cfg.earSides==='leftRight'?['left','right']:
      cfg.earSides==='all'?['top','bottom','left','right']:['top','bottom'];
  const corner=Math.min(cfg.corner,width/2,height/2);
  let current=polygon(frame.points);
  const holes=[];

  for(const side of sides){
    const along=side==='top'||side==='bottom'?width:height;
    for(const center of positions(along,count,rootHalf,corner,warnings)){
      const profile=style==='gasket'?gasketProfile(depth):roundedProfile(depth,tabWidth);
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
        continue;
      }
      if(layer==='plate' && style==='screw'){
        const radius=Math.min(cfg.earHoleD/2,depth/2-.25);
        if(radius<cfg.earHoleD/2-tolerance)
          warnings.add('部分螺孔耳因空间不足已限制孔径');
        if(radius<.25){
          warnings.add('部分螺孔耳空间过小，未生成安装孔');
          continue;
        }
        const v=.8+(depth-.8)/2;
        const position={
          top:[center,-v],bottom:[center,height+v],
          left:[-v,center],right:[width+v,center]
        }[side];
        holes.push({kind:'ear',id:-300000-holes.length,cx:position[0],cy:position[1],r:radius});
      }
    }
  }
  return {frame,holes};
}
