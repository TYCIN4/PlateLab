import { Point } from '@flatten-js/core';
import { polygon } from './contour.js';
import { joinPadHoles } from './foam.js';

const tolerance=1e-6;
function opening(cut) {
  if(cut.r){
    const {cx:x,cy:y,r}=cut;
    return {cut,point:new Point(x,y),l:x-r,r:x+r,t:y-r,b:y+r};
  }
  const shape=polygon(cut.points),{xmin:l,xmax:r,ymin:t,ymax:b}=shape.box;
  return {cut,shape,l,r,t,b};
}

function contour(hole) {
  if(!hole.shape){
    const {cx:x,cy:y,r}=hole.cut,q=Math.tan(Math.PI/8);
    hole.shape=polygon([[x+r,y,q],[x,y+r,q],[x-r,y,q],[x,y-r,q]]);
  }
  return hole.shape;
}

// Use true arc distances, including at the rounded corners of the LED window.
function gap(a,b,limit) {
  if(b.l-a.r>=limit || a.l-b.r>=limit || b.t-a.b>=limit || a.t-b.b>=limit)return Infinity;
  if(a.point && b.point)return Math.hypot(a.point.x-b.point.x,a.point.y-b.point.y)-a.cut.r-b.cut.r;
  if(b.point)return gap(b,a,limit);
  const stock=b.cut.kind==='frame' || (b.cut.kind==='outline' && a.cut.id===b.cut.id);
  if(b.shape.contains(a.point??a.shape.vertices[0])!==stock)return 0;
  if(a.point)return a.point.distanceTo(b.shape)[0]-a.cut.r;
  if(!stock && a.shape.contains(b.shape.vertices[0]))return 0;
  return a.shape.distanceTo(b.shape)[0];
}

function measure(holes,frame,wall,merged=0) {
  let fixed=Infinity,pair=Infinity;
  for(const a of holes){
    if(a.cut.kind!=='contact')continue;
    if(frame)fixed=Math.min(fixed,gap(a,frame,fixed));
    for(const b of holes){
      if(a===b)continue;
      if(b.cut.kind==='contact')pair=Math.min(pair,gap(a,b,pair));
      else fixed=Math.min(fixed,gap(a,b,fixed));
    }
  }
  const min=Math.max(0,Math.min(fixed,pair));
  const stats={wall:min,thin:min<wall-tolerance,merged};
  if(merged)return stats;
  // Both edges move when changing the diameter of two separate contacts.
  const diameter=holes.find(h=>h.cut.kind==='contact').cut.r*2;
  const limit=Math.max(0,diameter+Math.min(2*(fixed-wall),pair-wall));
  return {...stats,limit:Math.floor((limit+1e-8)*100)/100};
}

export function mergeContacts(cuts,frame,wall,warnings) {
  if(!cuts.some(c=>c.kind==='contact'))return;
  const holes=cuts.map(opening),stock=frame && opening(frame);
  const stats=measure(holes,stock,wall);
  if(!stats.thin)return stats;

  // Walk only components reachable from a contact. Thin webs elsewhere on
  // the keyboard must not make ordinary switch openings coalesce.
  const pending=new Set(holes.filter(h=>h.cut.kind!=='outline'));
  const removed=new Set(),replacements=new Map();
  let merged=0;
  for(const root of holes){
    if(root.cut.kind!=='contact' || !pending.delete(root))continue;
    const group=[root];
    for(const a of group){
      for(const b of pending){
        if(!frame && b.cut.id>=0 && b.cut.id!==root.cut.id)continue;
        if(gap(a,b,wall)<wall-tolerance){
          group.push(b);
          pending.delete(b);
        }
      }
    }
    if(group.length===1)continue;
    try {
      const points=joinPadHoles(group.map(contour),wall);
      replacements.set(root,opening({kind:'contact',id:root.cut.id,points}));
      for(const h of group)if(h!==root)removed.add(h);
      merged++;
    } catch {
      warnings.add('部分旋风轴触点未能合并，已保留原孔');
    }
  }
  if(!merged)return stats;
  const result=holes.filter(h=>!removed.has(h)).map(h=>replacements.get(h)??h);
  cuts.splice(0,cuts.length,...result.map(h=>h.cut));
  return measure(result,stock,wall,merged);
}
