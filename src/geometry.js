import reference from './reference.json' with {type:'json'};
import pcbReference from './pcb-reference.json' with {type:'json'};
import { mergeContacts } from './contacts.js';
import { presets,presetFor,powerKey,rotaryKey } from './layout.js';
import { joinSocketOpenings,mergeThinWalls } from './foam.js';
import { adaptiveSlots } from './slots.js';
import { openBoardEdges } from './edge-areas.js';
import { addBoardEars } from './ears.js';

export const modelLayers = {
  plate:'定位板', foam:'填充棉', pad:'轴下垫', pcb:'PCB板框', socket:'轴座棉', base:'底棉'
};
export const layers={...modelLayers};
const pitchDefaults={pitchX:19.05,pitchY:19.05,lockPitch:true};
const orientationDefaults={reverse:false};
const powerDefaults={powerSlot:true,extraPower:false,powerW:5,powerH:9,powerR:.85,powerX:0,powerY:0};
const earDefaults=prefix=>({
  [prefix+'Style']:'none',[prefix+'Sides']:'topBottom',[prefix+'Placement']:'auto',
  [prefix+'Count']:4,[prefix+'Spacing']:0,[prefix+'Depth']:4.9,[prefix+'Width']:20,[prefix+'Height']:3,
  [prefix+'TopPositions']:'',[prefix+'BottomPositions']:'',[prefix+'LeftPositions']:'',[prefix+'RightPositions']:''
});
export const undersideKeys={
  pcb:{magnet:'pcbMagnet'},
  socket:{magnet:'socketMagnet',controller:'socketController'},
  base:{magnet:'magnet',controller:'baseController'}
};
function undersideDefaults(layer) {
  const {magnet,controller}=undersideKeys[layer];
  const height=8;
  return {
    [magnet]:true,[magnet+'W']:26,[magnet+'H']:height,[magnet+'R']:height/2,
    [magnet+'X']:173.83,[magnet+'Y']:-20,[magnet+'Angle']:0,
    [controller]:layer==='socket',[controller+'Extra']:false,[controller+'X']:304.5,[controller+'Y']:-71.5,
    [controller+'W']:18,[controller+'H']:14.6,[controller+'R']:.8,[controller+'Angle']:0
  };
}
export const sectionDefaults = {
  areas:{areaEdgeMerge:false,areaEdgeWall:1.2,areaEdgeR:1},
  ears:earDefaults('ear'),
  pcbEars:{...earDefaults('pcbEar'),pcbEarStyle:'gasket'},
  frame:{
    edgeL:0,edgeR:0,edgeT:0,edgeB:0,lockEdge:true,corner:2,
    origin:'tl',ox:0,oy:0,detail:true,notch:true,extraNotch:false,
    notchDepth:18.8,notchH:12.8,notchY:0,notchR:1,
    cornerNotch:false,cornerNotchW:19.05,cornerNotchH:19.05,cornerNotchR:1
  },
  switch:{
    ...pitchDefaults,holeW:14,holeH:14,lockHole:true,radius:0.5,dogbone:false,dogboneR:0.5,
    flex:true,slot:1.7,slotMode:'dwg',slotWeb:1.2,
    ...powerDefaults
  },
    stabs:{stabProfile:'dwg',flip:true,verticalFlip:false,stabPitch:23.8,spacePitch:100,space7Pitch:114.3},
  foam:{
    ...pitchDefaults,...powerDefaults,foamW:15.5,foamH:15.5,foamR:0.8,
    foamMerge:true,minWall:1
  },
  pad:{
    ...pitchDefaults,...powerDefaults,...orientationDefaults,padType:'sheet',padSize:16,centerD:4.2,pinD:2.8,legD:2,legs:true,led:true,
    ledW:3.3,ledH:2.9,ledX:0,ledY:5.08,ledGap:0.1,ledR:.4,padStab:true,
    // Estimated from the PLAY image using the locating holes as a scale.
    rotaryContacts:true,contactD:1.9,contactWall:1,contactPitch:6.8,contactY1:1.5,contactY2:4
  },
  pcb:{
    pcbCuts:true,pcbSlotSize:14,pcbRails:true,pcbSlotWidth:1,pcbSlotWeb:.7,
    pcbMagnet:true,pcbMagnetW:18,pcbMagnetH:4,pcbMagnetR:2,pcbMagnetX:173.83,pcbMagnetY:-20,pcbMagnetAngle:0
  },
  socket:{
    ...pitchDefaults,...orientationDefaults,...undersideDefaults('socket'),
    socketModel:'CPG151101S11-16',socketGap:.5,stemD:5.4,
    socketW:16,socketH:7.5,socketX:0,socketY:-3.25,socketR:1
  },
  base:undersideDefaults('base'),
  model:{
    plateThickness:1.5,foamThickness:3.5,padThickness:.5,pcbThickness:1.2,socketThickness:2,baseThickness:2,
    plateColor:'#20958c',foamColor:'#53616b',padColor:'#e7c075',pcbColor:'#24794d',socketColor:'#718eaa',baseColor:'#343942',
    modelGap:22
  }
};
export const defaults=Object.assign({},...Object.values(sectionDefaults));
export const f = n => +n.toFixed(6);
const spacing = new Map([[3,38.1],[4,57.15],[4.5,66.675],[5.5,85.725],[6,95.25],
  [6.5,104.775],[8,133.35],[9,133.35],[10,133.35]]);
export const spacePitchFields=new Map([[6.25,'spacePitch'],[7,'space7Pitch']]);
export function autoPitch(key, cfg) {
  const u = Math.max(key.w,key.h);
  if(spacePitchFields.has(u))return cfg[spacePitchFields.get(u)];
  return u >= 2 && u < 3 ? cfg.stabPitch : spacing.get(u);
}

export function transform(x,y,degrees) {
  const rad=degrees*Math.PI/180, c=Math.cos(rad), s=Math.sin(rad);
  return ([a,b,bulge=0]) => [x+a*c-b*s, y+a*s+b*c, bulge];
}

// Vertices carry the bulge of the outgoing segment. Arcs stay exact in SVG and DXF.
const q = Math.tan(Math.PI/8);
function box(x,y,w,h,r=0) {
  const l=x-w/2, t=y-h/2, a=l+w, b=t+h;
  r=Math.min(r,w/2,h/2);
  if (!r) return [[l,t],[a,t],[a,b],[l,b]];
  const points=[[l+r,t],[a-r,t,q],[a,t+r],[a,b-r,q],[a-r,b],[l+r,b,q],[l,b-r],[l,t+r,q]];
  return points.filter(([x,y],i) => Math.hypot(points[(i+1)%8][0]-x,points[(i+1)%8][1]-y)>1e-8);
}

// Round an orthogonal perimeter, preserving the direction of re-entrant arcs.
function fillet(points,radius) {
  if(!radius)return points;
  return points.flatMap(([x,y],i)=>{
    const [px,py]=points.at(i-1), [nx,ny]=points[(i+1)%points.length];
    const dx=Math.sign(x-px),dy=Math.sign(y-py),sx=Math.sign(nx-x),sy=Math.sign(ny-y);
    const r=Math.min(radius,Math.hypot(x-px,y-py)/2,Math.hypot(nx-x,ny-y)/2);
    return [[x-r*dx,y-r*dy,(dx*sy-dy*sx)*q],[x+r*sx,y+r*sy]];
  }).filter(([x,y],i,p)=>Math.hypot(x-p[(i+1)%p.length][0],y-p[(i+1)%p.length][1])>1e-8);
}

// A semicircle through the nominal corner clears a square part. Shift its
// diameter towards the longer edge on short stabilizer ears, keeping R fixed.
function dogbone(points,requested,warnings,gap=Infinity) {
  if(!requested)return points;
  const edges=points.map(([x,y],i)=>{
    const [u,v]=points[(i+1)%points.length];
    return {dx:Math.sign(u-x),dy:Math.sign(v-y),length:Math.hypot(u-x,v-y)};
  });
  const convex=edges.map(({dx,dy},i)=>edges.at(i-1).dx*dy-edges.at(i-1).dy*dx>0);
  const reach=edges.map(({length},i)=>{
    // Leave a straight land between neighbouring reliefs.
    const ends=Number(convex[i])+Number(convex[(i+1)%points.length]);
    return (length-Math.min(.01,length/2))/Math.max(1,ends);
  });
  // On joined keys two opposite lobes extend into the same narrow web.
  let radius=Math.min(requested,Math.max(0,gap-.01)/(2-Math.SQRT2));
  for(const [i,end] of reach.entries()){
    if(convex[i])radius=Math.min(radius,Math.hypot(reach.at(i-1),end)/2);
  }
  if(radius<requested){
    if(radius<.01){
      warnings.add('卫星轴间隙不足，部分大键未生成退刀槽');
      return points;
    }
    warnings.add(`大键空间不足，退刀槽半径已限制为 ${f(radius)} mm`);
  }
  return points.flatMap(([x,y],i)=>{
    if(!convex[i])return [[x,y]];
    const prev=edges.at(i-1),next=edges[i],diagonal=radius*Math.SQRT2;
    let a=Math.min(diagonal,reach.at(i-1)),b=Math.min(diagonal,reach[i]);
    if(a<diagonal)b=Math.sqrt(4*radius**2-a*a);
    else if(b<diagonal)a=Math.sqrt(4*radius**2-b*b);
    return [[x-a*prev.dx,y-a*prev.dy,1],[x+b*next.dx,y+b*next.dy]];
  });
}

const stemRadius=.65;
function kailh(cfg) {
  const d=cfg.socketGap, a=cfg.stemD/2;
  const left=-7.885-d,right=6.615+d,top=-6.755-d,bottom=-.865+d;
  // Half-turn about the socket centre (-0.635, -3.81), not the stem.
  // The 5.89/4 mm step now faces down on the right. Its inner shoulder
  // falls inside the centred stem relief, so only the two ledges remain.
  const step=bottom-(5.89-4);
  return fillet([[left,top],[right,top],[right,step],[a,step],
    [a,a],[-a,a],[-a,bottom],[left,bottom]],stemRadius);
}

function socketContours(cfg,warnings) {
  if(cfg.socketModel!=='custom')return [kailh(cfg)];
  const {socketX,socketY,socketW,socketH,socketR,stemD}=cfg;
  const body=d=>box(socketX,socketY,socketW+2*d,socketH+2*d,socketR+d);
  const stem=d=>box(0,0,stemD+2*d,stemD+2*d,stemRadius+d);
  return joinSocketOpenings(body,stem,stemRadius,warnings);
}

export function defaultArea(shape,areaX,areaY) {
  const areaW=shape==='circle'?5:12;
  const areaH=shape==='circle'?5:shape==='slot'?4:8;
  return {shape,areaX,areaY,areaW,areaH,areaR:1,areaAngle:0,areaWall:sectionDefaults.switch.slotWeb};
}
export function areaCut(area,index) {
  const {shape,areaX:x,areaY:y,areaW:w,areaH:h,areaR:r,areaAngle:angle,areaWall}=area;
  const cut={kind:'custom',id:-100000-index,areaIndex:index,areaWall};
  if(shape==='circle')return {...cut,cx:x,cy:y,r:w/2};
  return {...cut,points:box(0,0,w,h,shape==='slot'?Math.min(w,h)/2:r).map(transform(x,y,angle))};
}
// Right housing with the tab facing down, in mm relative to the switch axis.
const cherry2006={
  half:6.65/2,top:-5.55,shoulder:6.75,tip:7.95,tab:3/2,
  earTop:-2.3,earBottom:.5,outer:4.2,channel:6.77/2
};
const stabProfiles={
  dwg:{half:3.375,top:-5.5311,shoulder:6.75,tip:7.95,tab:1.65,earTop:-2.3,earBottom:.5,outer:4.2,channel:2.3},
  // GATERON KS-51 specification (2025-11-11), section 2. The unlabelled
  // channel is scaled from the 14 mm switch aperture in both reference views.
  gateron:{half:6.7/2,top:-5.6,shoulder:6.6,tip:8,tab:3.25/2,earTop:-2.45,earBottom:.35,outer:4.2,channel:5.2/2},
  // Cherry MX Series, 2000 imperial metal-frame cutout converted from inches.
  cherry2000:{half:6.6548/2,top:-5.6896,shoulder:6.604,tip:7.7724,tab:3.048/2,
    earTop:-2.286,earBottom:.508,outer:4.191,channelTop:4.8768,channelBottom:5.8166},
  // Cherry MX Series, 2006 metric frame cutout.
  cherry2006,
  // Public TTC/Kailh pages do not include plate-opening drawings. Keep their
  // selectable placeholders on the metric Cherry MX compatibility baseline.
  ttc35:cherry2006,
  ttc40:cherry2006,
  kailh:cherry2006
};
function channelLimits(profile) {
  return {up:profile.channelTop??profile.channel,down:profile.channelBottom??profile.channel};
}
function housingEdge(s,{half,top,shoulder,tip,tab,earTop,earBottom,outer=4.2}) {
  const a=s-half,b=s+half;
  return [[a,top],[b,top],[b,earTop],[s+outer,earTop],[s+outer,earBottom],[b,earBottom],
    [b,shoulder],[s+tab,shoulder],[s+tab,tip],[s-tab,tip],[s-tab,shoulder],[a,shoulder]];
}
// Preserve the original two-sided relief if a custom switch cannot be joined.
const separateHousing=[...housingEdge(0,{...stabProfiles.dwg,top:-5.53,shoulder:6.77,tip:7.97}),
  [-3.375,.5],[-4.2,.5],[-4.2,-2.3],[-3.375,-2.3]];

function joined(s,w,h,r,profile) {
  const x=w/2,y=h/2,a=s-profile.half,{up,down}=channelLimits(profile);
  if (a<=x || y<=up || y<=down) return null;
  r=Math.min(r,x,y-up,y-down);
  const right=[[x,-up],[a,-up],...housingEdge(s,profile),[a,down],[x,down]];
  const top=r?[[-x+r,-y],[x-r,-y,q],[x,-y+r]]:[[x,-y]];
  const bottom=r?[[x,y-r,q],[x-r,y],[-x+r,y,q],[-x,y-r]]:[[x,y],[-x,y]];
  const p=[...top,...right,...bottom,...right.slice().reverse().map(([a,b])=>[-a,b]),
    r?[-x,-y+r,q]:[-x,-y]];
  return p.filter(([x,y],i)=>x!==p[(i+1)%p.length][0] || y!==p[(i+1)%p.length][1]);
}
function boardFrame(w,h,cfg,notch,plate,warnings) {
  const r=Math.min(cfg.corner,w/2,h/2);
  if(r<cfg.corner)warnings.add('板框圆角已按可用空间限制');
  let rightStart=h-r,notchX=Infinity,corner=null;
  const side=[];
  if(notch){
    const {x,y}=notch,top=y-cfg.notchH/2,bottom=y+cfg.notchH/2;
    const a=Math.min(cfg.notchR,cfg.notchH/2,cfg.notchDepth/2);
    if(top-a<=r || bottom+a>=h-r || x<=0){
      warnings.add('右侧灯位缺口超出可用直边，未生成缺口');
    }else{
      if(a<cfg.notchR)warnings.add('灯位缺口圆角已按尺寸限制');
      rightStart=top-a;
      notchX=x;
      side.push([w,top-a,q],[w-a,top],[x+a,top,-q],[x,top+a],
        [x,bottom-a,-q],[x+a,bottom],[w-a,bottom,q],[w,bottom+a]);
    }
  }
  let turn=[[w-r,0,q],[w,r]];
  if(plate && cfg.cornerNotch){
    const x=w-cfg.cornerNotchW,y=cfg.cornerNotchH;
    const a=Math.min(cfg.cornerNotchR,cfg.cornerNotchW/2,y/2);
    if(x-a<=r || y+a>=rightStart){
      warnings.add('右上角缺口超出板框或与灯位缺口冲突，未生成右上角缺口');
    }else{
      if(a<cfg.cornerNotchR)warnings.add('右上角缺口圆角已按尺寸限制');
      corner={x,y};
      notchX=Math.min(notchX,x-a);
      turn=[[x-a,0,q],[x,a],[x,y-a,-q],[x+a,y],[w-a,y,q],[w,y+a]];
    }
  }
  const path=[[r,0],...turn,...side,[w,h-r,q],[w-r,h],[r,h,q],[0,h-r],[0,r,q]];
  const points=path.filter(([x,y],i,p)=>Math.hypot(x-p[(i+1)%p.length][0],y-p[(i+1)%p.length][1])>1e-8);
  return {frame:{kind:'frame',points},notchX,corner};
}

function extents(points) {
  const xs=points.map(p=>p[0]), ys=points.map(p=>p[1]);
  return {l:Math.min(...xs),t:Math.min(...ys),r:Math.max(...xs),b:Math.max(...ys)};
}

export function arrange(keys,cfg,overrides={}) {
  const {pitchX:px,pitchY:py,edgeL,edgeR,edgeT,edgeB}=cfg;
  const all=[];
  const positions=keys.map(k=>{
    const rotate=transform(k.rx*px,k.ry*py,k.angle);
    const local=(x,y,w,h)=>[(k.x+x+w/2-k.rx)*px,(k.y+y+h/2-k.ry)*py];
    const center=local(0,0,k.w,k.h);
    all.push(...box(...center,k.w*px,k.h*py).map(rotate));
    if (k.x2 || k.y2 || k.w2!==k.w || k.h2!==k.h) {
      all.push(...box(...local(k.x2,k.y2,k.w2,k.h2),k.w2*px,k.h2*py).map(rotate));
    }
    return rotate(center);
  });
  const {l,t,r,b}=extents(all);
  const w=Math.max(.01,r-l+edgeL+edgeR), h=Math.max(.01,b-t+edgeT+edgeB);
  const origins={tl:[0,0],tr:[w,0],bl:[0,h],br:[w,h],center:[w/2,h/2],custom:[cfg.ox,cfg.oy]};
  const placed=keys.map(k=>{
    const [cx,cy]=positions[k.id], edit=overrides[k.id] || {};
    const open=edit.open ?? true, pitch=autoPitch(k,cfg),vertical=k.h>k.w;
    const stab=edit.stab==='custom' ? edit.spacing ?? pitch ?? cfg.stabPitch :
      (edit.stab==='off' ? 0 : pitch);
    return {...k, cx:cx-l+edgeL,cy:cy-t+edgeT,open,rotary:rotaryKey(k.name),
      stab:open ? stab || 0 : 0, vertical, flip:edit.flip ?? (vertical?cfg.verticalFlip:cfg.flip),
      flex:open && (edit.flex ?? cfg.flex), reverse:edit.reverse ?? cfg.reverse};
  });
  const preset=presetFor(keys),power=powerKey(placed);
  const dwg=presets[preset]?.dwg;
  const reference=dwg && px===19.05 && py===19.05?preset:false;
  const [px0,py0]=power?transform(power.cx,power.cy,power.angle)([15,0]):[w/2,h/2];
  const anchors={powerX:px0,powerY:py0,notchY:dwg?edgeT+3.75*py:h/2};
  return {w,h,origin:origins[cfg.origin],keys:placed,reference,preset,power,anchors,
    individualSlots:placed.some(k=>k.open && k.flex!==cfg.flex)};
}

export function drawing(layout,cfg,layer,areas=[]) {
  const {w,h,keys,power,anchors}=layout;
  let cuts=[];
  const warnings=new Set(), foamHoles=[];
  const individual=layer==='pad' && cfg.padType==='single';
  const dwg=presets[layout.preset]?.dwg;
  const abovePCB=layer==='plate' || layer==='foam' || (layer==='pad' && !individual);
  const notchKey=abovePCB?(dwg?'notch':'extraNotch'):null;
  const notch=notchKey && cfg[notchKey] &&
    {x:w-cfg.notchDepth,y:anchors.notchY+cfg.notchY};
  let {frame,notchX,corner}=individual?{frame:null}:boardFrame(w,h,cfg,notch,layer==='plate',warnings);
  const areaCuts=areas.map(areaCut);
  const edgeResult=frame && cfg.areaEdgeMerge?
    openBoardEdges(frame,areaCuts,cfg,warnings):{frame,opened:new Set(),blocked:new Set()};
  frame=edgeResult.frame;
  const earResult=frame?addBoardEars(frame,cfg,layer,warnings):{frame,holes:[]};
  frame=earResult.frame;
  const boundary=notchX<w?outline(frame):null;
  const omitted=new Set();
  // PCB positioning openings use the same CAD axes as the underside drawings.
  cuts.push(...earResult.holes);
  const pcbCuts=layer!=='pcb' || cfg.pcbCuts;
  const exactPcbReference=layer==='pcb' && layout.preset==='split' && layout.reference &&
    keys.length===90 && cfg.pcbSlotSize===14 && !areaCuts.length &&
    (!cfg.pcbMagnet || (
      cfg.pcbMagnetW===sectionDefaults.pcb.pcbMagnetW &&
      cfg.pcbMagnetH===sectionDefaults.pcb.pcbMagnetH &&
      cfg.pcbMagnetR===sectionDefaults.pcb.pcbMagnetR &&
      cfg.pcbMagnetX===sectionDefaults.pcb.pcbMagnetX &&
      cfg.pcbMagnetY===sectionDefaults.pcb.pcbMagnetY &&
      cfg.pcbMagnetAngle===sectionDefaults.pcb.pcbMagnetAngle
    )) &&
    (!(power?cfg.powerSlot:cfg.extraPower) || (
      cfg.powerW===5 && cfg.powerH===9 && cfg.powerR===.85 &&
      cfg.powerX===0 && cfg.powerY===0
    ));
  const openings=Object.entries(undersideKeys[layer]??{}).map(([kind,key])=>({
    kind,key,toggle:kind==='controller' && !dwg?key+'Extra':key
  }));
  for(const {kind,key,toggle} of pcbCuts?openings:[]){
    if(!cfg[toggle])continue;
    const cut={kind,id:-1-cuts.length,
      points:box(0,0,cfg[key+'W'],cfg[key+'H'],cfg[key+'R'])
        .map(transform(cfg[key+'X'],-cfg[key+'Y'],cfg[key+'Angle']))};
    if(kind==='magnet'){
      const {l,t,r,b}=extents(outline(cut,true));
      if(l>=w || r<=0 || t>=h || b<=0){
        warnings.add('磁吸接口位于板框外，未生成开槽');
        continue;
      }
    }
    cuts.push(cut);
  }
  const radius=cfg.dogbone?0:cfg.radius;
  const relief=cfg.dogbone?cfg.dogboneR:0;
  if (layer==='plate' && radius>Math.min(cfg.holeW,cfg.holeH)/2) warnings.add('键槽圆角已限制为短边的一半');
  // Join once in switch-local coordinates so the stem stays on the rotation axis.
  const socket=layer==='socket' && socketContours(cfg,warnings);
  const profile=stabProfiles[cfg.stabProfile];
  for (const k of layer==='base'?[]:keys) {
    const inCorner=corner && k.cx>=corner.x && k.cy<=corner.y && !inside([k.cx,k.cy],boundary);
    if(inCorner && !k.open)omitted.add(k.id);
    if (!k.open) continue;
    const start=cuts.length;
    const map=transform(k.cx,k.cy,k.angle);
    const poly=(kind,p,fn=map)=>cuts.push({kind,id:k.id,points:p.map(fn)});
    const foamHole=(kind,x,y,w,h,r,fn)=>{
      const expand=d=>box(x,y,w+2*d,h+2*d,r+d).map(fn);
      const cut={kind,id:k.id,points:expand(0)};
      if(cfg.foamMerge)foamHoles.push({cut,expand,...extents(box(x,y,w,h).map(fn))});
      else cuts.push(cut);
    };
    const circle=(x,y,d,kind='pin')=>{
      const [cx,cy]=map([x,y]);
      cuts.push({kind,id:k.id,cx,cy,r:d/2});
    };
    const orient=transform(k.cx,k.cy,k.angle+(k.vertical?90:0)+(k.flip?180:0));
    let merged=false;
    if (layer==='plate') {
      if (k.stab) {
        const w=k.vertical?cfg.holeH:cfg.holeW, h=k.vertical?cfg.holeW:cfg.holeH;
        // A channel as tall as the opening leaves no side for the relief.
        const {up,down}=channelLimits(profile);
        const shape=relief && Math.min(h/2-up,h/2-down)<.01?null:joined(k.stab/2,w,h,radius,profile);
        if(shape) {
          const gap=k.stab/2-profile.half-w/2;
          merged=true;poly('joined',dogbone(shape,relief,warnings,gap),orient);
          if(radius>Math.min(h/2-up,h/2-down))warnings.add('大键圆角已按卫星轴通道限制');
        } else warnings.add('键槽尺寸不适合连通槽，已改为独立孔');
      }
      if(!merged)poly('switch',dogbone(box(0,0,cfg.holeW,cfg.holeH,radius),relief,warnings));
      if (Math.max(k.w,k.h)>=2 && !autoPitch(k,cfg) && !k.stab) {
        warnings.add(`${Math.max(k.w,k.h)}U 没有标准卫星轴预设，请逐键确认`);
      }
    }
    if (socket) {
      const rotate=k.reverse?transform(k.cx,k.cy,k.angle+180):map;
      for(const contour of socket)poly('socket',contour,rotate);
    }
    if (layer==='foam') {
      foamHole('foam',0,0,cfg.foamW,cfg.foamH,cfg.foamR,map);
    }
    if (layer==='pcb') {
      if(cfg.pcbCuts){
        const referenceSlot=exactPcbReference && pcbReference.slots.find(slot =>
          Math.hypot(k.cx-slot.center[0],k.cy-slot.center[1])<1e-6);
        if(referenceSlot)cuts.push({kind:'pcbslot',id:k.id,
          points:referenceSlot.points.map(point=>[...point])});
        else poly('pcbslot',box(0,0,cfg.pcbSlotSize,cfg.pcbSlotSize,0));
      }
    } else if (layer==='pad') {
      const d=k.reverse?-1:1;
      const holes=cfg;
      if (individual) poly('outline',box(0,0,cfg.padSize,cfg.padSize,1));
      circle(0,0,holes.centerD);
      circle(-3.81*d,-2.54*d,holes.pinD);
      circle(2.54*d,-5.08*d,holes.pinD);
      if (holes.legs) for(const side of [-1,1]) circle(side*5.08,0,holes.legD);
      if(layer==='pad' && cfg.rotaryContacts && k.rotary){
        for(const y of [cfg.contactY1,cfg.contactY2])for(const side of [-1,1])
          circle(side*cfg.contactPitch/2,d*y,cfg.contactD,'contact');
      }
      if (layer==='pad' && cfg.led) poly('led',box(d*cfg.ledX,d*cfg.ledY,cfg.ledW+2*cfg.ledGap,cfg.ledH+2*cfg.ledGap,cfg.ledR));
    }
    if (k.stab && !merged && (layer==='plate' || layer==='foam'
        || (layer==='pad' && !individual && cfg.padStab))) {
      for (const side of [-1,1]) {
        const x=side*k.stab/2;
        if(layer==='foam'){foamHole('stab',x,0.5,7.5,16,0.5,orient);continue;}
        if(layer==='pad')poly('stab',box(x,0.5,7.5,16,0.5),orient);
        else if(cfg.stabProfile!=='dwg'){
          const edge=housingEdge(k.stab/2,profile);
          poly('stab',dogbone(side>0?edge:edge.reverse().map(([a,b])=>[-a,b]),relief,warnings),orient);
        }else poly('stab',dogbone(separateHousing.map(([a,b])=>[a+x,b]),relief,warnings),orient);
      }
    }
    // Omit only whole keys outside the plate. A partially clipped switch
    // or stabilizer still needs an edge warning before export.
    if(inCorner && cuts.slice(start).every(c=>{
      const p=outline(c);
      return !inside(p[0],boundary) && !edgesIntersect(p,boundary);
    })){
      omitted.add(k.id);
    }
  }
  if(layout.reference && layer==='plate' && cfg.detail) {
    const move=transform(cfg.edgeL,cfg.edgeT,0);
    for(const p of reference.detail)cuts.push({id:-1-cuts.length,kind:'detail',points:p.map(move)});
  }
  if((abovePCB || (layer==='pcb' && cfg.pcbCuts)) && (power?cfg.powerSlot:cfg.extraPower)){
    const move=transform(anchors.powerX+cfg.powerX,anchors.powerY+cfg.powerY,power?.angle??0);
    const original=cfg.powerW===5 && cfg.powerH===9 && cfg.powerR===.85;
    const expand=d=>box(0,0,cfg.powerW+2*d,cfg.powerH+2*d,cfg.powerR+d).map(move);
    const points=layer==='pcb'?expand(0):original?reference.power.map(([x,y,b])=>move([x-15,y,b])):expand(0);
    const cut={id:-1-cuts.length,kind:'power',points};
    if(layer==='foam' && cfg.foamMerge)foamHoles.push({cut,expand,...extents(box(0,0,cfg.powerW,cfg.powerH).map(move))});
    else cuts.push(cut);
  }
  if(foamHoles.length)cuts.push(...mergeThinWalls(foamHoles,cfg.minWall,warnings));
  let autoCuts=cuts.length;
  cuts.push(...areaCuts.filter(cut=>!edgeResult.opened.has(cut.areaIndex)));
  let slotStats;
  if(layer==='plate' && keys.some(k=>k.flex)){
    const stock=boundary && cfg.slotMode==='dwg'?boardFrame(w,h,cfg,null,false,warnings).frame:frame;
    const {slots,skipped}=adaptiveSlots(layout,cfg,cuts,frame,{inside,box,outline,intersects,stock,notchX});
    cuts.push(...slots);
    slotStats={count:slots.length,skipped};
  }else if(layer==='pcb' && cfg.pcbCuts && cfg.pcbRails){
    const referenceLayout=exactPcbReference &&
      cfg.pcbSlotWidth===sectionDefaults.pcb.pcbSlotWidth &&
      cfg.pcbSlotWeb===sectionDefaults.pcb.pcbSlotWeb;
    if(referenceLayout){
      const slots=pcbReference.rails.map((points,index)=>({
        kind:'pcbrail',id:-300000-index,points:points.map(point=>[...point])
      }));
      cuts.push(...slots);
      slotStats={count:slots.length,skipped:0};
    }else{
      const railConfig={...cfg,flex:true,slotMode:'dwg',slot:cfg.pcbSlotWidth,slotWeb:cfg.pcbSlotWeb};
      const railLayout={...layout,keys:keys.map(key=>({...key,flex:key.open}))};
      const {slots,skipped}=adaptiveSlots(railLayout,railConfig,cuts,frame,{
        inside,box,outline,intersects,stock:frame,notchX
      });
      cuts.push(...slots.map(cut=>({...cut,kind:'pcbrail'})));
      slotStats={count:slots.length,skipped};
    }
  }
  // Keep the original neighbours during slot planning, even if the corner
  // removed their switches. The frame, not a missing key, limits the rail.
  if(omitted.size){
    cuts=cuts.filter(c=>!omitted.has(c.id));
    layout={...layout,keys:keys.map(k=>omitted.has(k.id)?{...k,omitted:true,open:false,flex:false}:k)};
  }
  const contactStats=layer==='pad'?mergeContacts(cuts,frame,cfg.contactWall,warnings):undefined;
  if(contactStats?.merged)autoCuts=cuts.filter(c=>c.kind!=='custom').length;
  const {collisions,automaticCollisions}=checkCuts(cuts,w,h,individual,cfg,notchX,boundary,layer);
  if (collisions.size) warnings.add(`${collisions.size} 处轮廓相交或越界`);
  if(contactStats?.thin)warnings.add(`旋风轴触点最薄处 ${contactStats.wall.toFixed(3)} mm，低于 ${cfg.contactWall} mm`);
  if (!cuts.length && !frame) warnings.add('没有可导出的轮廓');
  const bounds=frame?extents(outline(frame)):
    cuts.length?extents(cuts.flatMap(cut=>outline(cut))):{l:0,t:0,r:w,b:h};
  return {...layout,layer,cuts,frame,notchKey,openings,areas,autoCuts,slotStats,contactStats,warnings:[...warnings],
    collisions,automaticCollisions,foamHoleCount:foamHoles.length,
    areaEdgeStats:{opened:edgeResult.opened.size,blocked:edgeResult.blocked.size},bounds};
}

// Polygon samples for checks and 3D meshes. The cutting files retain exact arcs.
export function outline(cut,guard=false,mesh=false) {
  const segments=r=>mesh?Math.max(20,Math.ceil(Math.PI/Math.acos(1-Math.min(.01/r,1)))):32;
  if (cut.r) {
    const count=segments(cut.r);
    return Array.from({length:count},(_,i)=>[cut.cx+cut.r*Math.cos(i*2*Math.PI/count),cut.cy+cut.r*Math.sin(i*2*Math.PI/count)]);
  }
  const p=cut.points;
  return p.flatMap(([x,y,a],i)=>{
    if (!a) return [[x,y]];
    const [u,v]=p[(i+1)%p.length];
    const k=(1-a*a)/(4*a);
    const cx=(x+u)/2-(v-y)*k, cy=(y+v)/2+(u-x)*k;
    const r=Math.hypot(x-cx,y-cy), theta=Math.atan2(y-cy,x-cx);
    const angle=4*Math.atan(a),count=Math.ceil(Math.abs(angle)*segments(r)/(2*Math.PI));
    const step=angle/count;
    const point=(t,d)=>[cx+d*Math.cos(t),cy+d*Math.sin(t)];
    // Chords cut inside a rounded obstacle. Enclose it with the intersections
    // of adjacent tangents instead. On the frame only notches need this.
    if(guard && (cut.kind!=='frame' || a<0)){
      const outer=r/Math.cos(step/2);
      return [[x,y],...Array.from({length:count},(_,j)=>point(theta+(j+.5)*step,outer))];
    }
    return Array.from({length:count},(_,j)=>point(theta+j*step,r));
  });
}
function inside([x,y],polygon) {
  let hit=false;
  for(let i=0,j=polygon.length-1;i<polygon.length;j=i++) {
    const [a,b]=polygon[i], [c,d]=polygon[j];
    if ((b>y)!==(d>y) && x<(c-a)*(y-b)/(d-b)+a) hit=!hit;
  }
  return hit;
}
function intersects(a,b) {
  return inside(a[0],b) || inside(b[0],a) || edgesIntersect(a,b);
}
function edgesIntersect(a,b) {
  const cross=(p,q,r)=>(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]);
  return a.some((u,i)=>{
    const v=a[(i+1)%a.length];
    return b.some((p,j)=>{
      const q=b[(j+1)%b.length];
      if (Math.max(u[0],v[0])<Math.min(p[0],q[0]) || Math.max(p[0],q[0])<Math.min(u[0],v[0]) ||
          Math.max(u[1],v[1])<Math.min(p[1],q[1]) || Math.max(p[1],q[1])<Math.min(u[1],v[1])) return false;
      return cross(u,v,p)*cross(u,v,q)<=0 && cross(p,q,u)*cross(p,q,v)<=0;
    });
  });
}
const positionable=new Set(['power','magnet','controller','custom']);
function checkCuts(cuts,w,h,individual,cfg,notchX,boundary,layer) {
  const collisions=new Set(), automaticCollisions=new Set(), r=Math.min(w/2,h/2,cfg.corner);
  // A positioned opening can overlap another contour intentionally. Warn without tinting either.
  function report(...parts) {
    for(const c of parts)collisions.add(c.id);
    if(parts.some(c=>positionable.has(c.kind)))return;
    for(const c of parts)automaticCollisions.add(c.id);
  }
  const shapes=cuts.map(c=>{
    if(c.kind==='ear')return null;
    const p=outline(c);
    if (!individual && p.some(([x,y])=>Math.hypot(Math.max(0,r-x,x-w+r),Math.max(0,r-y,y-h+r))>=r+1e-7 ||
        x<=0 || y<=0 || x>=w || y>=h)) report(c);
    // A narrow notch can cross a straight side without enclosing any of its vertices.
    else if(boundary && p.some(([x])=>x>=notchX) &&
        (!inside(p[0],boundary) || edgesIntersect(p,boundary))) collisions.add(c.id);
    return {...extents(p),p,id:c.id,kind:c.kind};
  }).filter(Boolean).sort((a,b)=>a.l-b.l);
  for (const [i,a] of shapes.entries()) {
    for(let j=i+1;j<shapes.length && shapes[j].l<=a.r;j++) {
      const b=shapes[j];
      if (b.b<a.t || b.t>a.b) continue;
      // PCB positioning openings live on independent reference layers and may overlap.
      if(layer==='pcb')continue;
      if (a.id===b.id && (a.kind==='outline' || b.kind==='outline')) {
        const [outer,inner]=a.kind==='outline'?[a,b]:[b,a];
        if (inner.p.some(v=>!inside(v,outer.p))) report(a);
      } else if (intersects(a.p,b.p)) report(a,b);
    }
  }
  return {collisions,automaticCollisions};
}

