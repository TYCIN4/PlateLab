import { Arc, BooleanOperations, ORIENTATION, Segment } from '@flatten-js/core';
import { polygon } from './contour.js';

const tolerance=1e-6;
const q=Math.tan(Math.PI/8);
const defaultWall=1.2;

function contour(cut) {
  if(!cut.r)return cut.points;
  const {cx:x,cy:y,r}=cut;
  return [[x+r,y,q],[x,y+r,q],[x-r,y,q],[x,y-r,q]];
}

function points(face) {
  return [...face.shapes].map(shape=>
    [shape.start.x,shape.start.y,
      shape instanceof Arc?(shape.counterClockwise?1:-1)*Math.tan(shape.sweep/4):0]);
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
    return [...values[i].slice(0,2),-values[(i-1+values.length)%values.length][2]||0];
  });
}

// Local coordinates put u along the selected board edge and v inward from it.
function localMap(side,w,h) {
  if(side==='top')return {to:([x,y,b])=>[x,y,b],from:([u,v,b])=>[u,v,b]};
  if(side==='bottom')return {
    to:([x,y,b])=>[x,h-y,-b],from:([u,v,b])=>[u,h-v,-b]
  };
  if(side==='left')return {
    to:([x,y,b])=>[y,x,-b],from:([u,v,b])=>[v,u,-b]
  };
  return {to:([x,y,b])=>[y,w-x,b],from:([u,v,b])=>[w-v,u,b]};
}

function straightIntervals(face,map) {
  const intervals=[];
  for(const shape of face.shapes) {
    if(!(shape instanceof Segment))continue;
    const [u1,v1]=map.to([shape.start.x,shape.start.y,0]);
    const [u2,v2]=map.to([shape.end.x,shape.end.y,0]);
    if(Math.abs(v1)>tolerance || Math.abs(v2)>tolerance)continue;
    intervals.push([Math.min(u1,u2),Math.max(u1,u2)]);
  }
  return intervals;
}

function covered(intervals,from,to) {
  return intervals.some(([a,b])=>a<=from+tolerance && b>=to-tolerance);
}

function corridorPoints(l,r,depth,radius,pad) {
  depth=Math.max(depth,radius);
  const result=[
    [l-radius-pad,-pad],[r+radius+pad,-pad],[r+radius+pad,0],
    [r+radius,0,-q],[r,radius]
  ];
  if(depth>radius+tolerance)result.push([r,depth],[l,depth]);
  result.push([l,radius,-q],[l-radius,0],[l-radius-pad,0]);
  return result;
}

function nearSide(cut,map,wall) {
  const local=oriented(contour(cut).map(map.to));
  const shape=polygon(local);
  if(!shape.isValid())return null;
  const {xmin:l,xmax:r,ymin:t}=shape.box;
  if(t>=wall-tolerance)return null;
  return {l,r,depth:(t+shape.box.ymax)/2};
}

export function openBoardEdges(frame,cuts,cfg,warnings) {
  const opened=new Set(), blocked=new Set();
  if(!frame || !cfg.areaEdgeMerge)return {frame,opened,blocked};

  const width=Math.max(...frame.points.map(p=>p[0]));
  const height=Math.max(...frame.points.map(p=>p[1]));
  const stock=polygon(frame.points);
  const original=[...stock.faces].find(face=>face.orientation()===ORIENTATION.CCW);
  if(!original)return {frame,opened,blocked};

  const edges=['top','bottom','left','right'].map(side=>{
    const map=localMap(side,width,height);
    return {side,map,intervals:straightIntervals(original,map)};
  });
  let current=stock;

  for(const cut of cuts) {
    const radius=cfg.areaEdgeR;
    // The detector's wall value applies to ordinary slots. A non-default
    // per-slot value remains an independent override.
    const wall=Number.isFinite(cut.areaWall) && Math.abs(cut.areaWall-defaultWall)>tolerance?
      cut.areaWall:cfg.areaEdgeWall??cut.areaWall??cfg.slotWeb;
    const options=edges.map(edge=>{
      const fit=nearSide(cut,edge.map,wall);
      if(!fit)return null;
      const from=fit.l-radius,to=fit.r+radius;
      return {...edge,fit,from,to,valid:covered(edge.intervals,from,to)};
    }).filter(Boolean).sort((a,b)=>polygon(contour(cut).map(a.map.to)).box.ymin-
      polygon(contour(cut).map(b.map.to)).box.ymin);
    if(!options.length)continue;
    const edge=options.find(option=>option.valid);
    if(!edge) {
      blocked.add(cut.areaIndex);
      continue;
    }

    const pad=radius+1;
    const corridor=polygon(oriented(corridorPoints(
      edge.fit.l,edge.fit.r,edge.fit.depth,radius,pad
    ).map(edge.map.from)));
    const opening=BooleanOperations.unify(polygon(contour(cut)),corridor);
    if(!opening.isValid() || opening.faces.size!==1) {
      blocked.add(cut.areaIndex);
      continue;
    }
    const result=BooleanOperations.subtract(current,opening);
    const outer=result.isValid()?
      [...result.faces].filter(face=>face.orientation()===ORIENTATION.CCW):[];
    if(outer.length!==1 || result.faces.size!==1) {
      blocked.add(cut.areaIndex);
      continue;
    }
    current=result;
    frame={...frame,points:points(outer[0])};
    opened.add(cut.areaIndex);
  }

  if(opened.size)warnings.add(
    `板边薄壁已消除 ${opened.size} 处，圆弧半径 R${cfg.areaEdgeR} mm`
  );
  if(blocked.size)warnings.add(
    `${blocked.size} 个自定义槽距板边过近，但所在位置没有足够的垂直直边生成相切圆弧`
  );
  return {frame,opened,blocked};
}
