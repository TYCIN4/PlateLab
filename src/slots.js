import { linkedSlots } from './linked.js';
import { polygon } from './contour.js';

const epsilon=1e-6;
const midpoint=(a,b)=>(a+b)/2;
const project=(x,y)=>p=>[x*p[0]+y*p[1],-y*p[0]+x*p[1]];
const swap=([x,y])=>[y,x];
function bounds(points) {
  let l=Infinity,t=Infinity,r=-Infinity,b=-Infinity;
  for(const [x,y] of points) {
    l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
  }
  return {l,r,t,b};
}

// Clip a proposed slot centreline against the keep-out strips. Include the
// round ends and the required web in the margin, not just the centreline.
function clearSpans(u,start,end,margin,objects,border,inside) {
  if(end<=start)return [];
  let spans=[[start,end]];
  const exclude=(low,high)=>{
    const keep=[];
    for(const [a,b] of spans) {
      if(high<=a || low>=b)keep.push([a,b]);
      else {
        if(low>a)keep.push([a,low]);
        if(high<b)keep.push([high,b]);
      }
    }
    spans=keep;
  };
  for(const o of objects) {
    if(o.l>=u+margin-epsilon || o.r<=u-margin+epsilon || o.b<=start-margin || o.t>=end+margin)continue;
    exclude(o.t-margin,o.b+margin);
    if(!spans.length)return spans;
  }
  for(const [i,[x,y]] of border.entries()){
    const [x2,y2]=border[(i+1)%border.length];
    if(Math.max(x,x2)<u-margin || Math.min(x,x2)>u+margin)continue;
    const clip=v=>y+(y2-y)*Math.min(1,Math.max(0,(v-x)/(x2-x)));
    const a=Math.abs(x-x2)<epsilon?y:clip(u-margin);
    const b=Math.abs(x-x2)<epsilon?y2:clip(u+margin);
    exclude(Math.min(a,b)-margin,Math.max(a,b)+margin);
  }
  return spans.filter(([a,b])=>inside([u,midpoint(a,b)],border));
}

// Plan the full linked pattern first. A notch should only change slots whose
// actual arcs violate the web, even if the comb's bounding box overlaps it.
export function adaptiveSlots(layout,cfg,obstacles,frame,tools){
  const {stock,notchX,outline,intersects}=tools;
  const plan=planSlots(layout,cfg,obstacles,stock,tools);
  if(stock===frame)return plan;
  const plate=polygon(frame.points);
  const kept=[],affected=[];
  for(const cut of plan.slots){
    const path=outline(cut,true);
    if(path.every(([x])=>x+cfg.slotWeb<notchX)){
      kept.push(cut);
      continue;
    }
    const slot=polygon(cut.points);
    if(plate.contains(slot.vertices[0]) && slot.distanceTo(plate)[0]>=cfg.slotWeb-epsilon)kept.push(cut);
    else affected.push(path);
  }
  if(!affected.length)return plan;
  const revised=planSlots(layout,cfg,[...obstacles,...kept],frame,tools);
  const replacements=revised.slots.filter(c=>affected.some(p=>intersects(p,outline(c))));
  for(const cut of replacements)kept.push({...cut,id:cut.id-plan.slots.length});
  return {slots:kept,skipped:plan.skipped+Math.max(0,affected.length-replacements.length)};
}

function straightSlots(keys,cfg,powerId,{add,box,clear,between,reserve,across,along}) {
  const horizontal=cfg.slotMode==='horizontal';
  const {slot:width,slotWeb:web}=cfg;
  const margin=web+width/2,tie=Math.max(2.1,web*1.6,width);
  const spans=[];
  let skipped=0;
  for(const [i,a] of keys.entries()) {
    for(let j=i+1;j<keys.length;j++){
      const b=keys[j];
      if(b.left-a.right>across*.5+epsilon || b.left<a.right-across*.25)continue;
      const top=Math.max(a.top,b.top), bottom=Math.min(a.bottom,b.bottom);
      if(horizontal?bottom-top<=epsilon:bottom-top<along*.2)continue;
      if(!horizontal && a.id===powerId && b.leftSlot===undefined)continue;
      if(cfg.flex?(!a.flex||!b.flex):(!a.flex&&!b.flex))continue;
      if(b.l-a.r<2*margin-epsilon){skipped++;continue;}
      // Use the full shared key footprint across staggered rows. Vertical
      // slots still stop just past the actual switch edges.
      const t=horizontal?top:Math.max(top,a.t-2,b.t-2);
      const end=horizontal?bottom:Math.min(bottom,a.b+2,b.b+2);
      spans.push({u:between(a,b),t,b:end,group:horizontal?0:a.id});
    }
  }
  spans.sort((a,b)=>a.group-b.group || (Math.abs(a.u-b.u)>epsilon?a.u-b.u:a.t-b.t));
  const runs=[];
  for(const span of spans){
    const last=runs.at(-1);
    if(last && span.group===last.group && Math.abs(last.u-span.u)<epsilon &&
        span.t<=last.b+(horizontal?epsilon:along*.1)){
      last.b=Math.max(last.b,span.b);
    }else runs.push(span);
  }

  function place(u,t,b){
    let count=0;
    for(const [low,high] of clear(u,t+tie+width/2,b-tie-width/2)){
      const length=high-low+width;
      const parts=horizontal?1:Math.ceil(length/(along*1.12));
      const bridge=Math.max(2*web,3);
      const size=(length-(parts-1)*bridge)/parts;
      if(size<Math.max(3,width*2))continue;
      for(let i=0;i<parts;i++){
        const center=low-width/2+size/2+i*(size+bridge);
        add(box(u,center,width,size,width/2));
        reserve({l:u-width/2,r:u+width/2,t:center-size/2,b:center+size/2});
        count++;
      }
    }
    if(!count)skipped++;
  }
  for(const {u,t,b} of runs){
    // Split long horizontal runs before clipping. The ties on either side
    // form a bridge that stays put when a custom hole or notch moves.
    const parts=horizontal?Math.ceil((b-t-epsilon)/(4*along)):1;
    const step=(b-t)/parts;
    for(let i=0;i<parts;i++)place(u,t+i*step,t+(i+1)*step);
  }
  return skipped;
}

// Work in each KLE rotation group's own axes. The first coordinate runs
// across the gap, the second runs along the proposed slot.
function planSlots(layout,cfg,obstacles,frame,{inside,box,outline}) {
  const horizontal=cfg.slotMode==='horizontal';
  const margin=cfg.slotWeb+cfg.slot/2;
  const across=horizontal?cfg.pitchY:cfg.pitchX, along=horizontal?cfg.pitchX:cfg.pitchY;
  const obstacle=c=>c.r?c:{id:c.id,p:outline(c,true)};
  const slots=[],source=obstacles.map(obstacle);
  const angles=new Set(layout.keys.filter(k=>k.open).map(k=>k.angle));
  const framePoints=outline(frame,true);
  let skipped=0;
  for(const angle of angles) {
    const rad=angle*Math.PI/180,cos=Math.cos(rad),sin=Math.sin(rad);
    const local=project(cos,sin),world=project(cos,-sin);
    const toLocal=p=>horizontal?swap(local(p)):local(p);
    const toBoard=([x,y,b=0])=>[...world(horizontal?[y,x]:[x,y]),horizontal?-b:b];
    const border=framePoints.map(toLocal), holes=new Map();
    const objects=source.map(({id,p,cx,cy,r})=>{
      if(r){
        const [x,y]=toLocal([cx,cy]);
        return {l:x-r,r:x+r,t:y-r,b:y+r};
      }
      const points=p.map(toLocal);
      if(id>=0){
        if(!holes.has(id))holes.set(id,[]);
        holes.get(id).push(...points);
      }
      return bounds(points);
    });
    const keys=layout.keys.filter(k=>k.open && k.angle===angle).map(k=>{
      const [x,y]=toLocal([k.cx,k.cy]);
      const half=(horizontal?k.h:k.w)*across/2,span=(horizontal?k.w:k.h)*along/2;
      const hole=bounds(holes.get(k.id));
      return {...hole,id:k.id,name:k.name,flex:k.flex,w:k.w,h:k.h,x,y,left:x-half,right:x+half,
        top:y-span,bottom:y+span};
    }).sort((a,b)=>a.x-b.x);
    // Carry the 1U spacing through punctuation to the end of the letter run.
    // Mirror the inner gap at either edge, subject to the wider key's keep-out.
    const unitNeighbor=(k,dir)=>keys.find(n=>Math.abs(n.y-k.y)<epsilon &&
      Math.abs(n.x-k.x-dir*across)<epsilon && Math.abs(n.right-n.left-across)<epsilon && n.h===1);
    const inset=gap=>Math.max(margin,gap/2);
    if(!horizontal)for(const k of keys){
      const key=layout.keys[k.id];
      if(key.w!==1 || key.h!==1)continue;
      const prev=unitNeighbor(k,-1);
      k.letterRun=prev?.letterRun || /^[a-z]$/i.test(key.name);
      if(prev && k.letterRun)k.rightSlot=k.r+inset(k.l-prev.r);
      if(/^[qaz]$/i.test(key.name)){
        const next=unitNeighbor(k,1);
        if(next)k.leftSlot=k.l-inset(next.l-k.r);
      }
    }
    const rightSlot=(a,b)=>b.right-b.left>across+epsilon && Math.abs(a.y-b.y)<epsilon?a.rightSlot:undefined;
    const between=(a,b)=>Math.max(a.r+margin,Math.min(b.l-margin,
      b.leftSlot??rightSlot(a,b)??midpoint(a.r,b.l)));
    function add(points) {
      const cut={kind:'slot',points:points.map(toBoard),id:-200000-slots.length};
      slots.push(cut);
      source.push(obstacle(cut));
    }
    const clear=(x,t,b)=>clearSpans(x,t,b,margin,objects,border,inside);
    if(cfg.slotMode==='dwg'){
      const transpose=o=>({l:o.t,r:o.b,t:o.l,b:o.r});
      const acrossObjects=objects.map(transpose),acrossBorder=border.map(swap);
      // A neighbour in the opposite row must not carry a spine through
      // a switch explicitly left solid by its per-key setting.
      if(cfg.flex)for(const k of keys)if(!k.flex)
        acrossObjects.push({l:k.top,r:k.bottom,t:k.l,b:k.r});
      const reserve=o=>{objects.push(o);acrossObjects.push(transpose(o));};
      const lateral=(y,l,r)=>clearSpans(y,l,r,margin,acrossObjects,acrossBorder,inside);
      skipped+=linkedSlots(keys,cfg,layout.power?.id,{add,box,vertical:clear,lateral,reserve,between});
    }else{
      skipped+=straightSlots(keys,cfg,layout.power?.id,{add,box,clear,between,across,along,reserve:o=>objects.push(o)});
    }
  }
  return {slots,skipped};
}

