import { Arc, BooleanOperations, ORIENTATION } from '@flatten-js/core';
import { polygon } from './contour.js';

const tolerance=1e-6;

function separated(a,b,clearance) {
  return a.distanceTo(b)[0]>=clearance && !a.contains(b.vertices[0]) && !b.contains(a.vertices[0]);
}

// A strict clearance test keeps a wall exactly at the specified thickness.
function groups(holes,wall) {
  const sorted=holes.slice().sort((a,b)=>a.l-b.l);
  for(const hole of holes)hole.group=[hole];
  for(const [i,a] of sorted.entries()) {
    for(let j=i+1;j<sorted.length && sorted[j].l<a.r+wall-tolerance;j++) {
      const b=sorted[j];
      if(a.group===b.group || b.t>=a.b+wall-tolerance || a.t>=b.b+wall-tolerance)continue;
      const pa=a.original??=polygon(a.cut.points), pb=b.original??=polygon(b.cut.points);
      if(separated(pa,pb,wall-tolerance))continue;
      let big=a.group, small=b.group;
      if(big.length<small.length)[big,small]=[small,big];
      for(const member of small){member.group=big;big.push(member);}
    }
  }
  return new Set(holes.map(h=>h.group));
}

// A negative inset expands a convex opening. On the return trip, the two
// normals at each inward turn form a circle tangent to both original edges.
function inset(face,radius) {
  const edges=face.shapes.map(s=>{
    const a=s.tangentInStart(), b=s.tangentInEnd().invert();
    const shift=(p,t)=>[p.x-radius*t.y,p.y+radius*t.x];
    return {a,b,start:shift(s.start,a),end:shift(s.end,b),bulge:s instanceof Arc?Math.tan(s.sweep/4):0};
  });
  const points=[];
  for(const [i,edge] of edges.entries()) {
    const {start,end,bulge,b}=edge, next=edges[(i+1)%edges.length];
    if(Math.hypot(start[0]-end[0],start[1]-end[1])>tolerance)points.push([...start,bulge]);
    const turn=Math.atan2(b.cross(next.a),b.dot(next.a));
    if(Math.abs(turn)<=tolerance)continue;
    if(turn*radius>0)throw Error('过渡圆弧不连续');
    points.push([...end,Math.tan(turn/4)]);
  }
  if(points.length<3)throw Error('合并轮廓无效');
  return points;
}

function unite(holes,radius) {
  if(holes.length===1)return polygon(holes[0].expand(radius));
  const mid=Math.floor(holes.length/2);
  return BooleanOperations.unify(unite(holes.slice(0,mid),radius),unite(holes.slice(mid),radius));
}

function mergedContour(group,radius) {
  const union=unite(group,radius);
  const outer=[...union.faces].filter(face=>face.orientation()===ORIENTATION.CCW);
  if(outer.length!==1)throw Error('合并轮廓未闭合');
  return {points:inset(outer[0],radius),islands:union.faces.size>1};
}

function bridge(group,radius) {
  try {return mergedContour(group,radius);}
  catch {
    // Separate coincident offsets on walls exactly at the threshold.
    return mergedContour(group,radius-2*tolerance);
  }
}

export function joinPadHoles(shapes,wall) {
  const holes=shapes.map(shape=>{
    const [face]=shape.faces;
    return {expand:d=>inset(face,-d)};
  });
  // Almost tangent offsets can leave the two return fillets crossing.
  // Widen this group's transition only, never the original openings.
  for(let radius=wall/2;radius<=wall*2;radius*=1.2){
    const {points}=bridge(holes,radius);
    if(polygon(points).isValid())return points;
  }
  throw Error('触点过渡圆弧相交');
}

export function joinSocketOpenings(body,stem,radius,warnings) {
  const contours=[body(0),stem(0)];
  try {
    const [a,b]=contours.map(polygon);
    if(separated(a,b,tolerance))return contours;
    return [mergedContour([{expand:body},{expand:stem}],radius).points];
  } catch {
    warnings.add('轴座与轴心避让未能合并，请检查矩形尺寸和偏移');
    return contours;
  }
}

export function mergeThinWalls(holes,wall,warnings) {
  const result=[],radius=wall/2;
  for(const group of groups(holes,wall)) {
    if(group.length===1){result.push(group[0].cut);continue;}
    try {
      const contour=bridge(group,radius);
      const main=group.find(h=>h.cut.kind==='foam')??group[0];
      result.push({...main.cut,points:contour.points,withStab:group.some(h=>h.cut.kind==='stab')});
      if(contour.islands)warnings.add('合并后存在脱离主体的余料，已省略其内轮廓');
    } catch {
      warnings.add('部分薄壁未能合并，已保留原孔，请调整最小壁厚');
      result.push(...group.map(h=>h.cut));
    }
  }
  return result;
}
