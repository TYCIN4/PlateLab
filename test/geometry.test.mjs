import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sample,regular,presets,parseLayout,presetFor } from '../src/layout.js';
import { template,keyboardRows } from '../src/keyboard.js';
import { defaults,arrange,drawing,f,layers,modelLayers,transform } from '../src/geometry.js';
import { options,setValue } from '../src/controls.js';
import { polygon } from '../src/contour.js';
import { dxf,dwg,svg,pixelSize } from '../src/export.js';
import { step } from '../src/step.js';
import { modelShapes,modelGeometry } from '../src/model.js';
import { readDwg } from 'nasjidwg';
import DxfParser from 'dxf-parser';
import { compact,full } from './layouts.mjs';
import { Arc, Point, Polygon, Segment } from '@flatten-js/core';

function make(raw=sample,values={},edits={},layer='plate',areas=[]){
  const cfg={...defaults,...values};
  return drawing(arrange(parseLayout(raw),cfg,edits),cfg,layer,areas);
}
function earCenters(d,side='top'){
  const points=d.frame.points.filter(([,y])=>side==='top'?y<d.bounds.t+.45:y>d.bounds.b-.45)
    .map(([x])=>x).sort((a,b)=>a-b);
  const groups=[];
  for(const x of points){
    if(!groups.length || x-groups.at(-1).at(-1)>10)groups.push([x]);
    else groups.at(-1).push(x);
  }
  return groups.map(group=>group.reduce((sum,x)=>sum+x,0)/group.length);
}
function assertCenters(actual,expected){
  assert.equal(actual.length,expected.length);
  actual.forEach((value,index)=>assert.ok(Math.abs(value-expected[index])<1e-6,`${value} != ${expected[index]}`));
}
test('STEP exports analytic surfaces at the drawing origin and clips overlapping openings',()=>{
  const part=drawing=>step([{drawing,thickness:2,z:0,color:'#114422'}]);
  const cfg={origin:'custom',ox:3.25,oy:4.5,magnet:false};
  const circle={shape:'circle',areaX:9,areaY:9,areaW:5};
  const cut=areas=>part(make('["A"]',cfg,{},'base',areas));
  const model=cut([circle,{...circle,areaX:11},{...circle,areaX:0}]);
  assert.match(model,/CARTESIAN_POINT\('',\(-3\.25,2\.5,0\.\)\)/);
  assert.equal(model.match(/MANIFOLD_SOLID_BREP\(/g).length,1);
  assert.equal(model.match(/FACE_BOUND\(/g).length,2);
  assert.match(model,/CYLINDRICAL_SURFACE\('',#\d+,2\.5\)/);
  assert.doesNotMatch(model,/TESSELLATED|TRIANGULATED|NaN|undefined/);
  assert.equal(cut([circle,{...circle,areaW:2}]).match(/FACE_BOUND\(/g).length,2);
  assert.throws(()=>cut([{...circle,areaW:50}]),/底棉/);
});
test('3D meshes use through-cuts, independent pads and clipped custom holes',()=>{
  for(const layer of Object.keys(layers)){
    const g=make(sample,{}, {},layer);
    const mesh=modelGeometry(g);
    assert.equal(mesh.parameters.shapes.length,1);
    assert.equal(mesh.parameters.shapes[0].holes.length,g.cuts.length);
    mesh.computeBoundingBox();
    const {min,max}=mesh.boundingBox;
    const {l,t,r,b}=g.bounds;
    assert.ok(Math.abs(max.x-min.x-(r-l))<.0001 && Math.abs(max.y-min.y-(b-t))<.0001);
    assert.equal(max.z-min.z,1);
    mesh.dispose();
  }
  const pads=modelShapes(make('["A","B"]',{padType:'single'}, {},'pad'));
  assert.deepEqual(pads.map(s=>s.holes.length),[6,6]);
  const circle={shape:'circle',areaX:9,areaY:9,areaW:5};
  const clipped=modelShapes(make('["A"]',{}, {},'base',[circle,{...circle,areaX:11},{...circle,areaX:0}]));
  assert.equal(clipped.length,1);
  assert.equal(clipped[0].holes.length,1);
  assert.equal(modelGeometry(make('["A"]',{}, {},'base',[{...circle,areaW:50}])),null);
});
test('PCB板框 generates optional square layout slots plus magnet and power positioning cuts',()=>{
  assert.deepEqual(Object.keys(modelLayers),['plate','foam','pad','pcb','socket','base']);
  assert.deepEqual(Object.keys(layers),['plate','foam','pad','pcb','socket','base']);
  assert.equal(defaults.pcbThickness,1.2);
  const raw='[{r:25},"A","B","C"]',edits={0:{reverse:true},1:{open:false}};
  const pcb=make(raw,{
    padType:'single',legs:false,pinD:4,centerD:6,pcbMagnet:false,pcbRails:false,powerSlot:false
  },edits,'pcb');
  assert.ok(pcb.frame);
  assert.equal(pcb.cuts.length,2);
  assert.ok(pcb.cuts.every(c=>c.kind==='pcbslot' && c.points.length===4 && c.points.every(p=>!p[2])));
  const {cx,cy}=pcb.keys[0];
  assert.ok(pcb.cuts[0].points.every(([x,y])=>Math.abs(Math.hypot(x-cx,y-cy)-7*Math.SQRT2)<1e-6));
  assert.equal(modelShapes(pcb)[0].holes.length,2);
  assert.deepEqual(pcb.warnings,[]);
  const plain=make(raw,{pcbCuts:false},edits,'pcb');
  assert.equal(plain.frame.points.length,8);
  assert.deepEqual(plain.cuts,[]);
  const positioned=make(sample,{},{},'pcb');
  assert.deepEqual(positioned.cuts.reduce((count,cut)=>(count[cut.kind]=(count[cut.kind]??0)+1,count),{}),
    {pcbslot:90,pcbrail:32,magnet:1,power:1});
  assert.deepEqual(positioned.warnings,[]);
  assert.ok(positioned.cuts.filter(cut=>cut.kind==='pcbslot')
    .every(cut=>cut.points.length===4 && cut.points.every(point=>!point[2])));
  assert.equal(positioned.cuts.filter(cut=>cut.kind==='pcbrail').length,32);
  const fRowRails=positioned.cuts.filter(cut=>{
    const ys=cut.points.map(([,y])=>y);
    return cut.kind==='pcbrail' && Math.min(...ys)>=4.5275 && Math.max(...ys)<=19.5525;
  });
  assert.equal(fRowRails.length,9);
  const fRowLongRail=fRowRails.find(cut=>cut.points.length===29);
  assert.ok(fRowLongRail);
  assert.ok(fRowLongRail.points.some(([x,y,bulge])=>
    Math.abs(x-26.8655)<1e-6 && Math.abs(y-19.0525)<1e-6 &&
    Math.abs(bulge-Math.tan(Math.PI/8))<1e-6));
  assert.ok(!positioned.cuts.some(cut=>cut.kind==='pcbrail' &&
    Math.abs(Math.min(...cut.points.map(point=>point[0]))-261.488)<1e-6 &&
    Math.abs(Math.max(...cut.points.map(point=>point[0]))-262.388)<1e-6));
  const rail=positioned.cuts.find(cut=>cut.kind==='pcbrail' &&
    cut.points.some(([x,y])=>Math.abs(x-309.0625)<1e-6 && Math.abs(y-82.4625)<1e-6));
  const start=rail.points.findIndex(([x,y])=>Math.abs(x-309.0625)<1e-6 && Math.abs(y-82.4625)<1e-6);
  const [x,y,bulge]=rail.points[start];
  const [u,v]=rail.points[(start+1)%rail.points.length];
  assert.ok(Math.abs(bulge-Math.tan(Math.PI/8))<1e-6);
  const k=(1-bulge*bulge)/(4*bulge);
  assert.ok(Math.abs((x+u)/2-(v-y)*k-311.0625)<1e-6);
  assert.ok(Math.abs((y+v)/2+(u-x)*k-82.4625)<1e-6);
  assert.match(svg(positioned),/A2 2 0 0 1 311\.0625 80\.4625/);
  assert.equal(modelShapes(positioned)[0].holes.length,positioned.cuts.length);
  const magnet=positioned.cuts.find(cut=>cut.kind==='magnet');
  const mx=magnet.points.map(point=>point[0]),my=magnet.points.map(point=>point[1]);
  assert.ok(Math.abs(Math.max(...mx)-Math.min(...mx)-18)<1e-6);
  assert.ok(Math.abs(Math.max(...my)-Math.min(...my)-4)<1e-6);
  assert.equal(modelShapes(positioned)[0].holes.length,positioned.cuts.length);
  for(const cad of [new DxfParser().parseSync(dxf(positioned)),readDwg(dwg(positioned))]){
    for(const [layer,count] of [['PCBSLOT',90],['PCBRAIL',32],['MAGNET',1],['POWER',1]])
      assert.equal(cad.entities.filter(e=>e.layer===layer).length,count);
  }
  const adaptive=make(regular,{}, {},'pcb');
  assert.ok(adaptive.cuts.filter(cut=>cut.kind==='pcbrail').length>18);
  assert.deepEqual(adaptive.warnings,[]);
  assert.equal(modelShapes(adaptive)[0].holes.length,adaptive.cuts.length);
});
test('PCB ears default off and use the same square or snap profile controls',()=>{
  const plain=make(sample,{pcbCuts:false}, {},'pcb');
  assert.equal(plain.frame.points.length,8);
  assert.deepEqual(plain.bounds,{l:0,t:0,r:347.6625,b:119.0625});
  const ears=make(sample,{pcbCuts:false,pcbEarStyle:'gasket'}, {},'pcb');
  assert.equal(ears.frame.points.length,136);
  assert.equal(ears.frame.points.filter(point=>point[2]).length,76);
  assert.ok(Math.abs(ears.bounds.t+4.9)<1e-6);
  assert.ok(Math.abs(ears.bounds.b-123.9625)<1e-6);
  assert.deepEqual(pixelSize(ears,100),[1369,507]);
  assert.match(svg(ears),/width="347\.6625mm" height="128\.8625mm" viewBox="0 -4\.9 347\.6625 128\.8625"/);
  assert.match(dxf(ears),/\$EXTMIN\s+10\s+0(?:\.0+)?\s+20\s+-123\.9625/);
  assert.equal(modelShapes(ears)[0].holes.length,ears.cuts.length);
  assertCenters(earCenters(ears),[25.93125,126.53125,221.13125,321.73125]);
  const custom=make(sample,{
    pcbCuts:false,pcbEarStyle:'gasket',pcbEarPlacement:'custom',
    pcbEarTopPositions:'50, 120',pcbEarBottomPositions:'200'
  }, {},'pcb');
  assertCenters(earCenters(custom),[50,120]);
  assertCenters(earCenters(custom,'bottom'),[200]);
  const tee=make(sample,{pcbCuts:false,pcbEarStyle:'t',pcbEarCount:1}, {},'pcb');
  assert.equal(defaults.pcbEarWidth,20);
  assert.equal(defaults.pcbEarHeight,3);
  const taller=make(sample,{pcbCuts:false,pcbEarStyle:'t',pcbEarCount:1,pcbEarHeight:6}, {},'pcb');
  assert.notDeepEqual(taller.frame.points,tee.frame.points);
});
test('plate ears support gasket and T styles with spacing and custom side positions',()=>{
  const makeEar=values=>make(sample,{earStyle:'gasket',...values});
  const none=makeEar({earStyle:'none'});
  assert.equal(none.frame.points.length,16);
  assert.deepEqual(none.bounds,{l:0,t:0,r:347.6625,b:119.0625});
  const gasket=makeEar({earSides:'topBottom'});
  assert.equal(gasket.frame.points.length,144);
  assert.ok(Math.abs(gasket.bounds.t+4.9)<1e-6 && Math.abs(gasket.bounds.b-123.9625)<1e-6);
  const tee=makeEar({earStyle:'t',earSides:'topBottom',earCount:1});
  assert.deepEqual(tee.cuts.filter(c=>c.kind==='ear'),[],'T ears never drill mounting holes');
  assert.equal(defaults.earWidth,20);
  assert.equal(defaults.earHeight,3);
  assert.ok(Math.abs(tee.bounds.t+4.9)<1e-6 && Math.abs(tee.bounds.b-123.9625)<1e-6);
  assert.ok(tee.frame.points.length>16);
  const tall=makeEar({earStyle:'t',earSides:'topBottom',earCount:1,earHeight:6});
  assert.notDeepEqual(tall.frame.points,tee.frame.points);
  const spaced=makeEar({earSpacing:80});
  assertCenters(earCenters(spaced),[53.83125,133.83125,213.83125,293.83125]);
  const pcb=make(sample,{pcbCuts:false,pcbEarStyle:'gasket',pcbEarSpacing:80}, {},'pcb');
  assertCenters(earCenters(pcb),earCenters(spaced));
  const custom=makeEar({
    earStyle:'t',earPlacement:'custom',earSides:'topBottom',
    earTopPositions:'50, 120',earBottomPositions:'200',
    earLeftPositions:'',earRightPositions:''
  });
  assert.ok(Math.abs(custom.bounds.t+4.9)<1e-6 && Math.abs(custom.bounds.b-123.9625)<1e-6);
  assert.deepEqual(custom.warnings,[]);
  const invalid=makeEar({earStyle:'t',earPlacement:'custom',earTopPositions:'1, 50, 999'});
  assert.match(invalid.warnings.join(),/上边有 2 个安装耳位置无效或超出板边/);
  const duplicate=makeEar({earStyle:'t',earPlacement:'custom',earTopPositions:'50, 50, 120'});
  assert.match(duplicate.warnings.join(),/上边存在重合的安装耳位置/);
  const four=makeEar({earSides:'all',earCount:2});
  assert.ok(four.bounds.l<0 && four.bounds.t<0 && four.bounds.r>347.6625 && four.bounds.b>119.0625);
  const small=make('["A"]',{earStyle:'gasket',earCount:4}, {},'plate');
  assert.match(small.warnings.join(),/安装耳数量已按板边空间限制/);
});
test('Raw and JSON support, Markdown escapes, KLE transforms and decals',()=>{
  const quoted=sample.replace(String.raw`"\"\n'"`,String.raw`"\\"\n'"`).replace('~','\\~').replace('*','\\*').replace('_','\\_');
  for(const text of [sample,quoted,`[{name:'Split'},${sample}]`]) {
    const keys=parseLayout(text);
    assert.equal(keys.length,90);
    assert.equal(presetFor(keys),'split');
    assert.equal(keys[13].title,'Play / Knob');
    assert.equal(keys[30].w,2);
    assert.equal(keys.at(-1).x,17.25);
  }
  const rot=parseLayout('["Esc"],[{r:90,rx:4,ry:2},"A","B"],[{d:true},"title","C"]');
  assert.deepEqual(rot.map(k=>[k.x,k.y]),[[0,0],[4,2],[5,2],[5,3]]);
  for(const bad of ['','[','[{w:-1},""]','["A",20]','[{x:Infinity},""]','[alert(1)]'])assert.throws(()=>parseLayout(bad));
});
test('98-key split numpad uses the supplied rows, vertical Enter and adaptive cuts',()=>{
  const raw=presets.numpad.raw;
  const g=make(raw);
  assert.equal(g.preset,'numpad');
  assert.deepEqual([g.keys.length,f(g.w),f(g.h)],[98,366.7125,119.0625]);
  assert.deepEqual(g.keys.filter(k=>k.name==='SW'||/^G\d$/.test(k.name)).map(k=>k.name),
    ['G1','SW','G2','G3','G4','G5']);
  assert.deepEqual(g.keys.filter(k=>k.stab).map(k=>[k.name,k.w,k.h]),[
    ['BackSpace',2,1],['Enter',2.25,1],['Shift',2.25,1],['Enter',1,2],
    ['SPACE',2.75,1],['G3',2.25,1],['0',2,1]
  ]);
  const enter=g.keys.find(k=>k.vertical);
  assert.deepEqual([enter.x,enter.y,enter.stab],[18.25,4.25,23.8]);
  assert.equal(g.keys.at(-2).title,'0 / Ins');
  assert.equal(g.keys.at(-1).title,'. / Del');
  assert.ok(!g.reference);
  assert.equal(g.cuts.filter(c=>c.kind==='power').length,1);
  assert.ok(!g.cuts.some(c=>c.kind==='detail'));
  assert.ok(checkLinked(g).some(c=>range(c)[0]>15.25*defaults.pitchX));
  for(const layer of Object.keys(layers)){
    const d=make(raw,{}, {},layer);
    assert.deepEqual(d.warnings,[]);
    assert.equal(d.frame.points.length,8);
  }
  const cad=readDwg(dwg(g));
  assert.equal(cad.entities.filter(e=>e.layer==='JOINED').length,7);
});
test('vertical stabilizers face left by default and flip independently across layers',()=>{
  const raw=presets.numpad.raw;
  for(const [layer,kind,reach] of [['plate','joined',7.95],['foam','foam',8.5],['pad','stab',8.5]]){
    for(const [cfg,edits,right] of [[{}, {},false],[{verticalFlip:true},{},true],
      [{verticalFlip:true},{84:{flip:false}},false],[{flip:false},{84:{flip:true}},true]]){
      const g=make(raw,cfg,edits,layer);
      const enter=g.keys.find(k=>k.vertical);
      const cut=g.cuts.find(c=>c.id===enter.id && c.kind===kind);
      const [l,r]=range(cut);
      assert.equal(f(right?r-enter.cx:enter.cx-l),reach);
      assert.equal(g.keys.find(k=>k.name==='BackSpace').flip,cfg.flip??true);
      assert.deepEqual(g.warnings,[]);
    }
  }
});
test('98-key keypad rail extends between 7/4 and -/+ with independently rounded ends',()=>{
  const raw=presets.numpad.raw;
  for(const cfg of [{},{pitchX:20,pitchY:21,slot:1.4,edgeL:2,edgeT:1}]){
    const g=make(raw,cfg);
    const key=name=>g.keys.find(k=>k.x>=15.25 && k.name===name);
    const left=key('7'),right=key('-'),y=(left.cy+key('4').cy)/2;
    const r=(cfg.slot??defaults.slot)/2;
    const caps=d=>checkLinked(d).flatMap(c=>c.points.filter(([x,v,b])=>
      b===1 && x>left.cx-defaults.pitchX/2 && f(Math.abs(v-y))===r).map(([x])=>f(x))).sort((a,b)=>a-b);
    const reach=(cfg.pitchX??defaults.pitchX)/2-3.375;
    const l=f(left.cx-reach),h=f(right.cx+reach);
    assert.deepEqual(caps(g),[l,h]);
    assert.deepEqual(caps(make(raw,cfg,{[left.id]:{flex:false}})),[h]);
    assert.deepEqual(caps(make(raw,cfg,{[key('+').id]:{flex:false}})),[l]);
    const hole={shape:'circle',areaW:1,areaX:left.cx,areaY:y};
    assert.deepEqual(caps(make(raw,cfg,{},'plate',[hole])),[f(left.cx+.5+defaults.slotWeb+r),h]);
  }
});
test('80% presets, joined cutouts, default upward nib and rounded frame',()=>{
  for(const [raw,keyCount,stabs,slots,count] of [[sample,90,6,44,139],[regular,88,5,42,135]]) {
    const g=make(raw);
    assert.deepEqual([g.w,g.h,g.origin,g.keys.length],[347.6625,119.0625,[0,0],keyCount]);
    assert.deepEqual(g.warnings,[]);
    assert.equal(g.frame.points.length,16);
    assert.equal(g.cuts.length+1,count);
    assert.equal(g.cuts.filter(c=>c.kind==='slot').length,slots);
    const joined=g.cuts.filter(c=>c.kind==='joined');
    assert.equal(joined.length,stabs);
    for(const c of joined){
      const key=g.keys[c.id];
      assert.equal(c.points.length,40);
      assert.equal(f(Math.min(...c.points.map(p=>p[1]))-key.cy),-7.95);
      assert.equal(key.stab,key.w===6.25?100:23.8);
    }
    const parsed=new DxfParser().parseSync(dxf(g));
    assert.equal(parsed.header.$INSUNITS,4);
    assert.equal(parsed.entities.length,count);
    assert.ok(parsed.entities.every(e=>e.shape && e.type==='LWPOLYLINE'));
    assert.ok(parsed.entities.some(e=>e.vertices.some(v=>Math.abs(v.bulge)===1)));
    assert.doesNotMatch(svg(g),/A-|NaN|undefined|<text|<rect/);
  }
});
test('plate reliefs clear the nominal corners without changing other layers or rounding settings',()=>{
  assert.equal(defaults.dogbone,false);
  assert.equal(defaults.dogboneR,.5);
  const raw='["A",{w:2},"Shift"]',cfg={dogbone:true,dogboneR:.65,radius:10,flex:false};
  const g=make(raw,cfg),{cx,cy}=g.keys[0],hole=polygon(g.cuts[0].points);
  assert.deepEqual(g.warnings,[]);
  assert.equal(f(hole.area()),f(14*14+4*(Math.PI/2-1)*cfg.dogboneR**2));
  for(const x of [-7,7])for(const y of [-7,7]){
    assert.ok(hole.contains(new Point(cx+x,cy+y)));
  }
  assert.equal(g.cuts.length,2);
  assert.equal(modelShapes(g)[0].holes.length,2);
  for(const cad of [readDwg(dwg(g)),new DxfParser().parseSync(dxf(g))]){
    for(const [layer,count] of [['SWITCH',4],['JOINED',20]]){
      const cut=cad.entities.find(e=>e.layer===layer);
      assert.ok(cut.closed || cut.shape);
      assert.equal(cut.vertices.filter(p=>p.bulge===-1).length,count);
    }
  }
  for(const layer of ['foam','pad','pcb','socket','base']){
    assert.deepEqual(make(raw,cfg,{},layer).cuts,make(raw,{}, {},layer).cuts);
  }
});
test('reliefs on ears, tabs and rotated or separate stabilizers stay on one closed contour per cut',()=>{
  const raw='[{r:23,w:2},"Shift",{x:1,h:2},"Enter"]';
  for(const stabProfile of ['gateron','dwg','cherry2000','cherry2006','ttc35','ttc40','kailh'])for(const flip of [true,false]){
    for(const holeH of [14,4]){
      const cfg={dogbone:true,dogboneR:.8,stabProfile,holeH,holeW:holeH,flip,verticalFlip:!flip,flex:false};
      const g=make(raw,cfg);
      assert.equal(g.cuts.length,holeH===14?2:6);
      assert.equal(g.collisions.size,0);
      for(const cut of g.cuts){
        const shape=polygon(cut.points);
        assert.ok(shape.isValid());
        const arcs=[...shape.edges].map(e=>e.shape).filter(e=>e instanceof Arc);
        assert.equal(arcs.length,{joined:20,switch:4,stab:stabProfile==='dwg'?10:8}[cut.kind]);
        assert.ok(arcs.every(a=>f(a.r)===.8 && f(a.sweep)===f(Math.PI)));
      }
    }
  }
  for(const [holeW,holeH,warn] of [[3,5.3,true],[16.9,14,true],[17.08,14,true],[14,5.201,false]]){
    const g=make('[{w:2},"K"]',{dogbone:true,dogboneR:.8,holeW,holeH});
    if(warn)assert.match(g.warnings.join(),/退刀槽|独立孔/);
    else assert.deepEqual(g.warnings,[]);
    for(const c of g.cuts)assert.ok(polygon(c.points).isValid());
  }
});
test('dogbone clearance keeps linked slots within the minimum-web rules on every preset',()=>{
  for(const {raw} of Object.values(presets)){
    const count=make(raw).slotStats.count;
    for(const dogboneR of [.5,.8]){
      const g=make(raw,{dogbone:true,dogboneR});
      const slots=checkLinked(g);
      assert.ok(slots.length<=count);
      assert.ok(slots.length>=count-1);
      const holes=g.cuts.filter(c=>c.id>=0).map(c=>polygon(c.points));
      for(const slot of slots){
        const shape=polygon(slot.points);
        for(const hole of holes){
          const a=shape.box,b=hole.box,web=defaults.slotWeb;
          if(a.xmin>b.xmax+web || a.xmax<b.xmin-web || a.ymin>b.ymax+web || a.ymax<b.ymin-web)continue;
          assert.ok(shape.distanceTo(hole)[0]>=web-1e-6);
        }
      }
    }
  }
});
test('KS-51 plate cutouts keep the specified housing, ear and tab dimensions in both CAD exports',()=>{
  assert.equal(defaults.stabProfile,'dwg');
  for(const spacing of [23.8,60,70,100,114.3]){
    const cfg={stabProfile:'gateron',flip:false};
    const g=make('[{w:7},"Space"]',cfg,{0:{stab:'custom',spacing}});
    assert.deepEqual(g.warnings,[]);
    const {cx,cy}=g.keys[0];
    for(const cad of [readDwg(dwg(g)),new DxfParser().parseSync(dxf(g))]){
      const cut=cad.entities.find(e=>e.layer==='JOINED');
      assert.ok(cut.shape || cut.closed);
      assert.equal(cut.vertices.filter(v=>v.bulge).length,4);
      for(const side of [-1,1]){
        const points=cut.vertices.map(v=>[f((v.x-cx)*side),f(-v.y-cy)]).filter(([x])=>x>7);
        const relative=points.map(([x,y])=>[f(x-spacing/2),y]);
        if(side<0)relative.reverse();
        assert.deepEqual(relative,[
          [-3.35,-2.6],[-3.35,-5.6],[3.35,-5.6],[3.35,-2.45],[4.2,-2.45],[4.2,.35],
          [3.35,.35],[3.35,6.6],[1.625,6.6],[1.625,8],[-1.625,8],[-1.625,6.6],
          [-3.35,6.6],[-3.35,2.6]
        ]);
      }
    }
  }
});
test('Cherry profiles and compatibility baselines keep their documented footprints',()=>{
  assert.deepEqual(Object.values(options.stabProfile),[
      '公差宽松版','佳达隆 KS-51 官方版','Cherry MX 2000 英制版','Cherry MX 2006 公制版',
      'TTC ≤3.5 mm','TTC 金粉 3.6–4 mm','凯华 MX 风格'
  ]);
  const cfg={...defaults};
  setValue(cfg,'stabProfile','cherry2000');
  assert.equal(cfg.stabPitch,23.876);
  setValue(cfg,'stabProfile','cherry2006');
  assert.equal(cfg.stabPitch,23.8);

  const cherry2000=make('[{w:2},"Shift"]',{stabProfile:'cherry2000',stabPitch:23.876,flip:false});
  const points=cherry2000.cuts.find(c=>c.kind==='joined').points;
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  assert.equal(f(Math.max(...xs)-Math.min(...xs)),32.258);
  assert.equal(f(Math.max(...ys)-Math.min(...ys)),14.7724);
  assert.deepEqual(cherry2000.warnings,[]);

  const metric=make('[{w:2},"Shift"]',{stabProfile:'cherry2006',flip:false});
  const baseline=make('[{w:2},"Shift"]',{stabProfile:'ttc35',flip:false});
  const kailh=make('[{w:2},"Shift"]',{stabProfile:'kailh',flip:false});
  assert.deepEqual(baseline.cuts,metric.cuts);
  assert.deepEqual(kailh.cuts,metric.cuts);
  assert.deepEqual(make('[{w:2},"Shift"]',{stabProfile:'ttc40',flip:false}).cuts,metric.cuts);
  const metricPoints=metric.cuts.find(c=>c.kind==='joined').points;
  const mx=metricPoints.map(p=>p[0]),my=metricPoints.map(p=>p[1]);
  assert.equal(f(Math.max(...mx)-Math.min(...mx)),32.2);
  assert.equal(f(Math.max(...my)-Math.min(...my)),14.95);
});
test('plate profile switches preserve overrides, rotations and other layers',()=>{
  const cfg={stabProfile:'gateron'};
  const raw='[{r:17,w:2},"Shift",{x:1,h:2},"Enter"]';
  for(const reverse of [false,true]){
    const g=make(raw,cfg,{0:{flip:!reverse},1:{flip:reverse}});
    assert.deepEqual(g.warnings,[]);
    assert.equal(modelShapes(g)[0].holes.length,g.cuts.length);
    for(const k of g.keys){
      const c=g.cuts.find(c=>c.kind==='joined' && c.id===k.id);
      const center=transform(0,0,-k.angle)([k.cx,k.cy]);
      const axis=k.vertical?0:1;
      const span=range(c,axis,k.angle);
      assert.equal(f(Math.abs(span[+reverse]-center[axis])),8);
      assert.equal(f(Math.abs(span[+!reverse]-center[axis])),7);
    }
  }
  const compactHole=make('[{w:2},"Shift"]',{...cfg,holeH:5});
  assert.equal(compactHole.cuts.filter(c=>c.kind==='stab').length,2);
  assert.equal(compactHole.collisions.size,0);
  assert.ok(compactHole.warnings.some(s=>s.includes('独立孔')));
  assert.ok(make('[{w:2},"Shift"]',{...cfg,radius:4.5}).warnings.some(s=>s.includes('通道限制')));
  for(const {raw} of Object.values(presets)){
    for(const slotMode of ['dwg','horizontal','vertical']){
      const g=make(raw,{...cfg,slotMode});
      assert.deepEqual(g.warnings,[]);
      assert.ok(g.slotStats.count>0);
    }
  }
  for(const layer of ['foam','pad'])assert.deepEqual(make(regular,cfg,{},layer).cuts,make(regular,{stabProfile:'dwg'}, {},layer).cuts);
});
test('6.25U space pitch moves both stabilizers symmetrically without changing 2U or split keys',()=>{
  const cfg={spacePitch:98.75};
  assert.equal(defaults.spacePitch,100);
  for(const layer of ['plate','foam','pad']){
    const g=make(regular,cfg,{},layer),space=g.keys.find(k=>k.name==='Space');
    assert.deepEqual(g.warnings,[]);
    assert.equal(space.stab,cfg.spacePitch);
    assert.ok(g.keys.filter(k=>k.stab && k!==space).every(k=>k.stab===defaults.stabPitch));
    const cuts=g.cuts.filter(c=>c.id===space.id);
    if(layer==='plate'){
      const [l,r]=range(cuts.find(c=>c.kind==='joined'));
      assert.deepEqual([f(space.cx-l),f(r-space.cx)],[53.575,53.575]);
    }else{
      const offsets=cuts.filter(c=>c.kind==='stab').map(c=>{
        const [l,r]=range(c);
        return f((l+r)/2-space.cx);
      });
      assert.deepEqual(offsets.sort((a,b)=>a-b),[-49.375,49.375]);
    }
  }
  assert.deepEqual(make(sample,cfg).cuts,make(sample).cuts);
  const raw='[{w:6.25},"Space"]';
  assert.equal(make(raw,{...cfg,stabPitch:24}).keys[0].stab,cfg.spacePitch);
  assert.equal(make(raw,cfg,{0:{stab:'custom',spacing:96}}).keys[0].stab,96);
  assert.equal(make(raw,cfg,{0:{stab:'off'}}).keys[0].stab,0);
});
test('7U stabilizers have their own pitch across plate, foam and pad',()=>{
  const raw='[{w:7},"Space",{w:6.25},"Space",{w:2},"Shift"]';
  assert.deepEqual(make(raw).keys.map(k=>k.stab),[114.3,100,23.8]);
  const cfg={space7Pitch:112.5,spacePitch:99,stabPitch:24};
  for(const layer of ['plate','foam','pad']){
    const g=make(raw,cfg,{},layer);
    assert.deepEqual(g.warnings,[]);
    assert.deepEqual(g.keys.map(k=>k.stab),[112.5,99,24]);
    const cuts=g.cuts.filter(c=>c.id===0);
    if(layer==='plate'){
      const [l,r]=range(cuts.find(c=>c.kind==='joined'));
      assert.equal(f(r-l),112.5+2*4.2);
    }else{
      const centers=cuts.filter(c=>c.kind==='stab').map(c=>{
        const [l,r]=range(c);
        return f((l+r)/2-g.keys[0].cx);
      });
      assert.deepEqual(centers.sort((a,b)=>a-b),[-56.25,56.25]);
    }
  }
  assert.equal(make(raw,cfg,{0:{stab:'custom',spacing:113}}).keys[0].stab,113);
});
test('split Space and Previous have the same semicircular slot ends as the other bottom keys',()=>{
  const g=make(sample);
  for(const drawing of [readDwg(dwg(g)),new DxfParser().parseSync(dxf(g))]){
    const slots=drawing.entities.filter(e=>e.layer==='SLOT');
    const q=-Math.tan(Math.PI/8);
    for(const x of [74.03125,121.44375,166.475]){
      const slot=slots.find(e=>e.vertices[0].x===x && e.vertices[0].y===-102.6875);
      assert.deepEqual(slot.vertices.map(v=>[f(v.x-x),v.y,v.bulge??0]),[
        [0,-102.6875,q],[.85,-103.5375,0],[.85,-115.5375,q],
        [0,-116.3875,q],[-.85,-115.5375,0],[-.85,-103.5375,q]
      ]);
    }
  }
});
test('slot styles, rotation, per-switch overrides and independent layers',()=>{
  for(const slotMode of ['dwg','vertical','horizontal']) {
    for(const raw of [sample,regular,'["A","B","C"],["D","E","F"]']) {
      const g=make(raw,{slotMode});
      assert.deepEqual(g.warnings,[]);
      assert.ok(g.cuts.some(c=>c.kind==='slot'));
    }
  }
  const custom=make('[{h:2},"Enter",{x:1,w:7},"Space"]',{flex:false,stabProfile:'dwg'},{1:{open:false}});
  assert.equal(custom.cuts.length,1);
  assert.equal(custom.keys[0].vertical,true);
  assert.equal(f(Math.min(...custom.cuts[0].points.map(p=>p[0]))-custom.keys[0].cx),-7.95);
  const g=make(sample,{flex:false,flip:false},{30:{flip:true},13:{open:false}});
  assert.equal(g.cuts.some(c=>c.kind==='slot'||c.id===13),false);
  assert.equal(g.keys[30].flip,true);
  assert.equal(g.keys.find(k=>k.name==='Enter').flip,false);
  assert.equal(make(regular,{joined:false}).cuts.filter(c=>c.kind==='joined').length,5);
  for(const l of Object.keys(layers)){
    const g=make(sample,{}, {},l);
    assert.deepEqual(g.warnings,[]);
    assert.equal(g.cuts.length,{plate:138,pcb:124,socket:92,foam:91,pad:537,base:1}[l]);
  }
  const pad=make(sample,{padType:'single'}, {},'pad');
  assert.equal(pad.frame,null);
  assert.deepEqual(pad.warnings,[]);
  assert.equal(pad.cuts.length,614);
  assert.equal(pad.cuts.filter(c=>c.kind==='led').length,86);
  assert.equal(make(sample,{led:false},{},'pad').cuts.length,451);
});
test('four rotary contacts per Play, Prt, Scr and Pause are pad-only, including exported circles',()=>{
  const contacts=g=>g.cuts.filter(c=>c.kind==='contact');
  const sheet=make(sample,{contactWall:.3}, {},'pad'),holes=contacts(sheet);
  assert.equal(defaults.rotaryContacts,true);
  assert.equal(defaults.contactWall,1);
  assert.equal(make(sample,{}, {},'pad').contactStats.merged,4);
  assert.equal(f(sheet.contactStats.wall),.302199);
  assert.equal(sheet.contactStats.limit,1.9);
  assert.equal(holes.length,16);
  assert.deepEqual(sheet.keys.filter(k=>k.rotary).map(k=>k.name),['Play','Prt','Scr','Pause']);
  for(const {id,cx,cy} of sheet.keys.filter(k=>k.rotary)){
    assert.deepEqual(holes.filter(c=>c.id===id).map(c=>[f(c.cx-cx),f(c.cy-cy),c.r]),
      [[-3.4,1.5,.95],[3.4,1.5,.95],[-3.4,4,.95],[3.4,4,.95]]);
  }
  const off=make(sample,{rotaryContacts:false}, {},'pad');
  assert.equal(off.contactStats,undefined);
  assert.equal(svg(off),svg({...sheet,cuts:sheet.cuts.filter(c=>c.kind!=='contact')}));
  assert.deepEqual(contacts(make(sample,{padType:'single',led:false,contactWall:.3}, {},'pad')),holes);
  for(const layer of ['plate','foam','socket','pcb','base'])assert.deepEqual(contacts(make(sample,{}, {},layer)),[]);
  assert.deepEqual(contacts(make(presets.numpad.raw,{}, {},'pad')),[]);
  for(const cad of [new DxfParser().parseSync(dxf(sheet)),readDwg(dwg(sheet))]){
    const circles=cad.entities.filter(e=>e.layer==='CONTACT');
    assert.deepEqual(circles.map(c=>[c.type.toLowerCase(),c.center.x,c.center.y,c.radius]),
      holes.map(c=>['circle',f(c.cx),f(-c.cy),c.r]));
  }
});
test('contact bridges remove only sub-threshold webs, including coincident contacts',()=>{
  const pad=(cfg,areas=[])=>make('["F13"]',{contactWall:.3,...cfg},{},'pad',areas);
  const large=pad({contactD:2});
  assert.deepEqual(large.warnings,[]);
  assert.equal(large.contactStats.merged,2);
  assert.equal(large.cuts.length,8);
  for(const cut of large.cuts.filter(c=>c.kind==='contact' && c.points)){
    assert.ok(!cut.r);
    assert.equal(checkTangency(cut.points,.15),2);
  }
  assert.equal(pad({contactD:2,contactWall:.25}).cuts.length,10);
  const touchingLimit=pad({legs:false,contactD:2.2});
  assert.deepEqual(touchingLimit.warnings,[]);
  assert.equal(touchingLimit.contactStats.limit,2.2);
  assert.equal(f(touchingLimit.contactStats.wall),.3);
  assert.equal(touchingLimit.contactStats.merged,0);
  const identical=pad({contactY1:4});
  assert.equal(identical.cuts.length,8);
  assert.deepEqual(identical.warnings,[]);
  const led=make('[{r:31},"Play"]',{ledX:.5,contactWall:.3}, {0:{reverse:true}},'pad');
  assert.equal(led.cuts.some(c=>c.kind==='led'),false);
  assert.equal(led.contactStats.merged,1);
  assert.deepEqual(led.warnings,[]);
  for(const shape of ['circle','slot','rect']){
    const area={shape,areaX:14.625,areaY:13.525,areaW:1,areaH:1.8,areaR:.2,areaAngle:15};
    const g=pad({},[area]);
    assert.equal(g.contactStats.merged,1);
    assert.deepEqual(g.areas,[area]);
    assert.equal(g.cuts.some(c=>c.kind==='custom'),false);
    assert.deepEqual(g.warnings,[]);
  }
  for(const cfg of [{padType:'single',padSize:13.5},{edgeB:-2.775}]){
    const g=pad({...cfg,contactY2:5.6});
    assert.equal(f(g.contactStats.wall),.2);
    assert.equal(g.contactStats.limit,1.7);
    assert.ok(g.contactStats.thin);
  }
});
test('multi-hole rotary relief follows thin webs transitively with no internal cutting lines',()=>{
  const raw='[{r:31},"Play","A"]';
  const pad=(cfg)=>make(raw,cfg,{0:{reverse:true}},'pad');
  const original=pad({});
  const ordinary=g=>g.cuts.filter(c=>c.id===1);
  for(const [contactWall,count] of [[.305,8],[.45,7],[.6,7],[.65,5],[.7,3],[.75,2],[1.2,2],[2.5,1]]){
    const g=pad({contactWall});
    assert.deepEqual(g.warnings,[]);
    assert.deepEqual(ordinary(g),ordinary(original));
    assert.equal(g.cuts.length,count+6);
    assert.ok(g.contactStats.wall>=contactWall-1e-6);
    assert.equal(modelShapes(g)[0].holes.length,g.cuts.length);
    for(const c of g.cuts.filter(c=>c.kind==='contact' && c.points)){
      assert.ok(polygon(c.points).isValid());
      assert.ok(checkTangency(c.points)>0);
    }
  }
  const g=pad({padType:'single'});
  const joined=g.cuts.filter(c=>c.kind==='contact');
  assert.equal(joined.length,1);
  assert.equal(checkTangency(joined[0].points,.5),12);
  assert.deepEqual(modelShapes(g).map(s=>s.holes.length).sort(),[2,6]);
  assert.match(svg(g),/A0\.5 0\.5 0 0 0 /);
  for(const cad of [new DxfParser().parseSync(dxf(g)),readDwg(dwg(g))]){
    const contours=cad.entities.filter(c=>c.layer==='CONTACT');
    assert.equal(contours.length,1);
    assert.equal(contours[0].vertices.filter(v=>v.bulge>0).length,12);
    assert.equal(cad.entities.length,g.cuts.length);
  }
});
test('rotary contacts follow KLE rotation, per-key reversal and single pad outlines',()=>{
  const raw='[{r:30},"F13","PrtSc","Scroll Lock","Pause Break","A","F12","G1"]';
  const cfg={padType:'single',contactD:1.6,contactWall:.3,contactPitch:7,contactY1:1.6,contactY2:4.2};
  const g=make(raw,cfg,{0:{reverse:true},1:{open:false}},'pad');
  assert.deepEqual(g.warnings,[]);
  const contacts=g.cuts.filter(c=>c.kind==='contact');
  assert.deepEqual([...new Set(contacts.map(c=>c.id))],[0,2,3]);
  const {cx,cy}=g.keys[0],local=transform(0,0,-30);
  assert.deepEqual(contacts.slice(0,4).map(c=>[...local([c.cx-cx,c.cy-cy]).slice(0,2).map(f),c.r]),
    [[-3.5,-1.6,.8],[3.5,-1.6,.8],[-3.5,-4.2,.8],[3.5,-4.2,.8]]);
  assert.deepEqual(modelShapes(g).map(s=>s.holes.length).sort((a,b)=>a-b),[6,6,6,10,10,10]);
});
test('positioned openings warn without highlighting either contour or hiding independent conflicts',()=>{
  const area={shape:'circle',areaX:9.525,areaY:9.525,areaW:3};
  for(const g of [
    make('["A"]',{extraPower:true}),
    make('["A"]',{extraNotch:true,notchDepth:6}),
    make('["A"]',{magnet:true,magnetX:8},{},'base'),
    make('["A"]',{}, {},'plate',[area])
  ]){
    assert.ok(g.collisions.size>0);
    assert.match(g.warnings.join(),/轮廓相交或越界/);
    assert.equal(g.automaticCollisions.size,0);
  }
  const mixed=make('["A","B"]',{pitchX:13,edgeL:2,edgeR:2},{},'plate',[area]);
  assert.equal(mixed.collisions.size,3);
  assert.deepEqual(mixed.automaticCollisions,new Set([0,1]));
});
test('the dedicated power switch cut retains DWG dimensions independently of flex slots',()=>{
  for(const raw of [sample,regular]) {
    for(const cfg of [{},{flex:false},{slotMode:'vertical'},{slotMode:'horizontal'},
      {pitchX:20,edgeL:2,edgeT:3}]) {
      const g=make(raw,cfg);
      const other=make(raw,{...cfg,powerSlot:false});
      const power=g.cuts.filter(c=>c.kind==='power');
      assert.equal(power.length,1);
      assert.deepEqual(g.cuts.filter(c=>c.kind!=='power'),other.cuts);
      const caps=g.keys.find(k=>k.name==='Caps Lock');
      const xs=power[0].points.map(p=>f(p[0]-caps.cx)),ys=power[0].points.map(p=>f(p[1]-caps.cy));
      assert.deepEqual([Math.min(...xs),Math.max(...xs),Math.min(...ys),Math.max(...ys)],[12.5,17.5,-4.5,4.5]);
      assert.equal(power[0].points.filter(p=>p[2]).length,4);
    }
  }
  assert.equal(make('["Caps Lock","A"]').cuts.some(c=>c.kind==='power'),false);
  assert.equal(make('[{w:1.25},"Caps Lock",{x:0.5},"A"]').cuts.some(c=>c.kind==='power'),true);
});
test('power openings match the plate, with thin-wall merging only on foam',()=>{
  const power=g=>g.cuts.find(c=>c.kind==='power')?.points;
  for(const cfg of [{},{powerW:4,powerH:7,powerR:1.25,powerX:1,powerY:2,edgeL:3}]){
    const template=power(make(sample,cfg));
    for(const layer of ['foam','pad']){
      assert.deepEqual(power(make(sample,cfg,{},layer)),template);
      assert.equal(power(make(sample,{...cfg,powerSlot:false},{},layer)),undefined);
      assert.ok(power(make('["A","B"]',{extraPower:true,powerW:1}, {},layer)));
    }
    for(const layer of ['socket','base','pad'])
      assert.equal(power(make(sample,{...cfg,padType:'single'}, {},layer)),undefined);
    assert.ok(power(make(sample,cfg,{},'pcb')),'PCB uses the power slot as a positioning opening');
    assert.equal(power(make(sample,{...cfg,pcbCuts:false},{},'pcb')),undefined);
  }
  const merged=make(sample,{powerX:5},{},'foam');
  assert.deepEqual(merged.warnings,[]);
  assert.ok(!power(merged));
  assert.equal(merged.cuts.length,90);
  assert.ok(power(make(sample,{powerX:5,foamMerge:false},{},'foam')));
});

function checkTangency(points,radius) {
  const edges=points.map(([x,y,b=0],i)=>{
    const [u,v]=points[(i+1)%points.length],d=Math.hypot(u-x,v-y);
    assert.ok(d>1e-6);
    const chord=Math.atan2(v-y,u-x),halfAngle=2*Math.atan(b);
    if(b<0 && radius!==undefined)assert.ok(Math.abs(d*(1+b*b)/(4*Math.abs(b))-radius)<1e-6);
    return {start:chord-halfAngle,end:chord+halfAngle,b};
  });
  for(const [i,e] of edges.entries()) {
    const next=edges[(i+1)%edges.length];
    if(e.b<0 || next.b<0)assert.ok(Math.cos(e.end-next.start)>1-1e-10);
  }
  return edges.filter(e=>e.b<0).length;
}

test('foam: tangent arcs at both ends of each thin wall, including rotated and vertical keys',()=>{
  for(const raw of ['[{w:2},"Backspace"]','[{h:2},"Enter"]','[{r:33,w:2.25},"Shift"]']) {
    for(const flip of [true,false]) {
      const cfg={flip,verticalFlip:flip,minWall:1.2};
      const g=make(raw,cfg,{},'foam');
      assert.deepEqual(g.warnings,[]);
      assert.equal(g.cuts.length,1);
      assert.equal(checkTangency(g.cuts[0].points,.6),4);
      assert.equal(make(raw,{...cfg,foamMerge:false},{},'foam').cuts.length,3);
      assert.equal(make(raw,{...cfg,minWall:.4},{},'foam').cuts.length,3);
      assert.equal(make(raw,{...cfg,foamStab:false},{},'foam').foamHoleCount,3);
      assert.equal(make(raw,cfg,{0:{stab:'off'}},'foam').foamHoleCount,1);
    }
  }
  const g=make(sample,{}, {},'foam');
  assert.equal(g.foamHoleCount,103);
  assert.equal(g.cuts.filter(c=>c.withStab).length,6);
  assert.equal(make(regular,{}, {},'foam').cuts.filter(c=>c.kind==='stab').length,2);
  assert.ok(!make(sample,{}, {},'base').cuts.some(c=>c.kind==='foam'||c.kind==='stab'));
  const dx=new DxfParser().parseSync(dxf(g)).entities.slice(1);
  const dw=readDwg(dwg(g)).entities.slice(1);
  for(const contours of [dx,dw]){
    assert.equal(contours.length,91);
    assert.equal(contours.flatMap(c=>c.vertices).filter(v=>v.bulge>0).length,24);
  }
  assert.match(svg(g),/A0\.5 0\.5 0 0 0 /);
});

test('foam: adjacent openings obey the strict wall limit and merge transitively',()=>{
  const row='[{r:23},"A","B","C"]';
  for(const foamW of [18.3,19.2]) {
    const g=make(row,{foamW}, {},'foam');
    assert.equal(g.cuts.length,1);
    assert.equal(checkTangency(g.cuts[0].points,.5),4);
  }
  assert.equal(make(row,{foamW:18.05},{},'foam').cuts.length,3);
  assert.equal(make(row,{foamW:18.3},{1:{open:false}},'foam').cuts.length,2);
  assert.equal(make('["A"],["B"]',{foamH:18.3},{},'foam').cuts.length,1);
  assert.equal(make('["A","B"]',{foamW:18.3,foamMerge:false},{},'foam').cuts.length,2);
});
test('custom pitches, clearances, origin, bulges and invalid overlaps',()=>{
  const g=make('["A","B"]',{origin:'custom',ox:3,oy:7,pitchX:21,pitchY:22,edgeL:1,edgeR:2,edgeT:3,edgeB:4,corner:3});
  assert.deepEqual([g.w,g.h,g.keys[0].cx,g.keys[0].cy],[45,29,11.5,14]);
  assert.match(svg(g),/viewBox="-3 -7 45 29"/);
  const frame=new DxfParser().parseSync(dxf(g)).entities[0].vertices;
  assert.equal(frame[0].x,0);assert.equal(frame[0].y,7);
  assert.equal(frame[1].bulge,-Math.tan(Math.PI/8));
  assert.ok(make('["A","B"]',{holeW:22}).warnings.length>0);
  assert.ok(make('["A"]',{edgeL:-4}).warnings.length>0);
});
function range(cut,axis=0,angle=0){
  const values=cut.points.map(transform(0,0,-angle)).map(p=>p[axis]);
  return [Math.min(...values),Math.max(...values)].map(f);
}
const slotsOf=g=>g.cuts.filter(c=>c.kind==='slot');
const grid=(cols,rows=2)=>JSON.stringify(Array(rows).fill(Array(cols).fill('K')));
test('default 1.2 mm webs use the same linked pattern as 1.3 mm where the clearance permits it',()=>{
  assert.equal(defaults.slotWeb,1.2);
  for(const {raw} of Object.values(presets)){
    const slots=checkLinked(make(raw));
    const wider=checkLinked(make(raw,{slotWeb:1.3}));
    assert.ok(slots.length>=wider.length);
    const gateron=checkLinked(make(raw,{stabProfile:'gateron'}));
    assert.deepEqual(gateron,checkLinked(make(raw,{stabProfile:'gateron',slotWeb:1.3})));
    assert.ok(slots.length>slotsOf(make(raw,{slotWeb:2})).length);
  }
});
test('function-row bridges are centered on group gaps regardless of pitch, labels or angle',()=>{
  for(const [raw,cfg] of [[sample,{}],[regular,{slot:1.65}],[presets.numpad.raw,{}],
    [full,{pitchX:21,pitchY:20,edgeL:3,edgeT:1}],[presets.numpad.raw.replace('["Esc"','[{r:17},"K"').replaceAll(/F\d+/g,'K'),{}]]){
    const g=make(raw,cfg),angle=g.keys[0].angle,project=transform(0,0,-angle);
    const local=k=>project([k.cx,k.cy]),top=g.keys.filter(k=>k.y===0);
    const y=(local(top[0])[1]+local(g.keys[top.length])[1])/2;
    const rails=slotsOf(g).filter(c=>{
      const [a,b]=range(c,1,angle);
      return Math.abs((a+b)/2-y)<1e-5 && f(b-a)===(cfg.slot??defaults.slot);
    }).map(c=>range(c,0,angle)).sort((a,b)=>a[0]-b[0]);
    const centers=rails.slice(1).map(([l],i)=>(l+rails[i][1])/2);
    for(const i of [4,8,12]){
      const expected=(local(top[i])[0]+local(top[i+1])[0])/2;
      assert.ok(centers.some(x=>Math.abs(x-expected)<1e-5),`${i}: ${centers} vs ${expected}`);
    }
    assert.deepEqual(g.warnings,[]);
  }
});
function checkLinked(g,angle=0){
  assert.deepEqual(g.warnings,[]);
  const slots=slotsOf(g);
  assert.equal(g.slotStats.count,slots.length);
  for(const cut of slots){
    const p=cut.points.map(transform(0,0,-angle));
    const edges=p.map(([x,y,k],i)=>{
      const [u,v]=p[(i+1)%p.length];
      assert.ok(Math.hypot(x-u,y-v)>1e-6);
      if(!k)assert.ok(Math.min(Math.abs(x-u),Math.abs(y-v))<1e-6);
      const theta=Math.atan2(v-y,u-x),turn=2*Math.atan(k);
      return {start:theta-turn,end:theta+turn};
    });
    for(const [i,e] of edges.entries())
      assert.ok(Math.cos(e.end-edges[(i+1)%edges.length].start)>1-1e-8);
  }
  return slots;
}
test('standalone 17-key pad slots every row gutter and retains the bottom key separators',()=>{
  const raw=JSON.stringify(keyboardRows(template('pad')));
  const g=make(raw);
  const slots=checkLinked(g);
  assert.deepEqual([slots.length,g.collisions.size],[6,0]);
  for(const cut of slots)assert.ok(polygon(cut.points).isValid());

  // All four physical row boundaries carry a rail. In the old tooth-to-tooth
  // form the bottom gutter disappeared because the 2U zero only faced one
  // surviving finger.
  const horizontal=slots.flatMap(cut=>cut.points.flatMap(([x,y],i)=>{
    const [u,v]=cut.points[(i+1)%cut.points.length];
    return Math.abs(y-v)<1e-6 && Math.abs(x-u)>8?[(y+v)/2]:[];
  }));
  for(const y of [19.05,38.1,57.15,76.2])
    assert.ok(horizontal.some(v=>Math.abs(v-y)<defaults.slot),`missing keypad rail at ${y}`);

  const bottom=slots.find(cut=>{
    const [l,r]=range(cut),[t,b]=range(cut,1);
    return Math.abs((t+b)/2-76.2)<1e-5 && f(b-t)===defaults.slot && r-l>20;
  });
  assert.ok(bottom);
  assert.ok(slots.some(cut=>range(cut,1,0)[1]-range(cut,1,0)[0]>10 &&
    range(cut)[0]>36.5 && range(cut)[1]<39.5));

  const custom=checkLinked(make(raw,{pitchX:20,pitchY:21,slot:1.4,edgeL:2,edgeT:1}));
  assert.ok(custom.length>4);
});
test('linked rail follows key count, pitch, group rotation and stagger without rescaling the tool',()=>{
  for(const n of [3,6,10,15,17]){
    for(const pitchX of [19.05,21]){
      const g=make(grid(n),{pitchX});
      const [slot]=checkLinked(g);
      assert.equal(g.slotStats.count,1);
      assert.deepEqual(range(slot),[f(pitchX-.85),f((n-1)*pitchX+.85)]);
      assert.equal(slot.points.filter(p=>p[2]===1).length,2*(n-1));
      assert.deepEqual(range(slot,1),[3.525,34.575]);
    }
  }
  const moved=make('[{r:27},"1","2","3","4"],[{x:.25},"5","6","7","8"]');
  const [rot]=checkLinked(moved,27);
  assert.equal(rot.points.filter(p=>p[2]===1).length,6);
  assert.equal(checkLinked(make(grid(21))).length,2);
  const narrow=make(grid(9),{pitchX:18});
  assert.equal(checkLinked(narrow).length,0);
  assert.equal(narrow.slotStats.skipped,16);
  const noStabs=Object.fromEntries(parseLayout(sample).filter(k=>k.w>=2).map(k=>[k.id,{stab:'off'}]));
  assert.equal(checkLinked(make(sample,{holeW:18,holeH:18,powerSlot:false},noStabs)).some(c=>c.points.length>8),false);
});
test('linked rails stop at gaps, disabled switches and custom cuts, retaining rounded ends',()=>{
  const raw=grid(9),p=defaults.pitchX;
  const obstacle={shape:'circle',areaX:4.5*p,areaY:p,areaW:2};
  for(const g of [make(raw,{}, {4:{flex:false}}),make(raw,{}, {},'plate',[obstacle]),
    make(JSON.stringify(Array(2).fill(['1','2','3',{x:3},'4','5','6'])))]) {
    const slots=checkLinked(g);
    assert.equal(slots.length,2);
    assert.ok(range(slots[0])[1]<obstacle.areaX-1-defaults.slotWeb);
    assert.ok(range(slots[1])[0]>obstacle.areaX+1+defaults.slotWeb);
  }
  const preset=make(sample),original=slotsOf(preset).find(c=>c.points.length===144);
  const [l,h]=range(original);
  const modified=make(sample,{}, {},'plate',[{...obstacle,areaX:(l+h)/2,areaY:61.9125}]);
  assert.ok(checkLinked(modified).every(c=>c.points.length<144));
});
test('linked inside and outside fillets do not cross even at minimum slot width',()=>{
  for(const slot of [.1,.2,.3,.6,1.7,3]){
    for(const {points} of checkLinked(make(compact,{slot}))){
      const shape=new Polygon(points.map(([x,y,b],i)=>{
        const [u,v]=points[(i+1)%points.length];
        const start=new Point(x,y),end=new Point(u,v);
        if(!b)return new Segment(start,end);
        const k=(1-b*b)/(4*b);
        const center=new Point((x+u)/2-(v-y)*k,(y+v)/2+(u-x)*k);
        return Arc.arcSE(center,start,end,b>0);
      }));
      assert.ok(shape.isValid(),`invalid contour at ${slot} mm`);
    }
  }
});
test('DWG-style outer sections, middle comb and isolated arrow cluster follow actual layout',()=>{
  for(const [raw,n] of [[compact,61],[full,104],[regular,88]]){
    const g=make(raw,{slot:raw===regular?1.6:1.7});
    assert.equal(g.keys.length,n);
    const slots=checkLinked(g);
    const comb=slots.find(c=>c.points.length===144);
    assert.ok(comb);
    assert.equal(comb.points.filter(p=>p[2]===1).length,24);
    assert.ok(slots.some(c=>c.points.length===34));
    if(raw!==compact){
      const arrow=g.keys.find(k=>['Up','↑'].includes(k.name));
      const arch=slots.find(c=>c.points.length===12 && range(c)[0]<arrow.cx &&
        range(c)[1]>arrow.cx && range(c,1)[1]>arrow.cy);
      assert.ok(arch);
    }
    const dw=readDwg(dwg(g)).entities.filter(c=>c.layer==='SLOT');
    assert.equal(dw.length,slots.length);
    assert.ok(dw.every(c=>c.closed));
    const dc=dw.find(c=>c.vertices.length===144);
    assert.equal(dc.vertices.filter(v=>v.bulge===-1).length,24);
  }
});
test('both ends of letter rows mirror the inner spacing and protect Shift and Enter',()=>{
  const edges=(g,k)=>slotsOf(g).flatMap(({points})=>points.flatMap(([x,y,arc],i)=>{
    const [u,v]=points[(i+1)%points.length];
    return !arc && Math.abs(x-u)<1e-6 && Math.min(y,v)<k.cy && Math.max(y,v)>k.cy?[x]:[];
  }));
  for(const {raw} of Object.values(presets)){
    for(const cfg of [{},{pitchX:20,holeW:14.5,slot:1.4},{slotMode:'vertical'}]){
      const g=make(raw,cfg);
      assert.deepEqual(g.warnings,[]);
      const gap=(cfg.pitchX??defaults.pitchX)-(cfg.holeW??defaults.holeW);
      const web=(gap-(cfg.slot??defaults.slot))/2;
      for(const name of ['Q','A','Z','}','"','?']){
        const key=g.keys.find(k=>k.name===name),xs=edges(g,key);
        const [l,r]=range(g.cuts.find(c=>c.id===key.id));
        assert.equal(f(l-Math.max(...xs.filter(x=>x<l))),f(web),`${name} left`);
        assert.equal(f(Math.min(...xs.filter(x=>x>r))-r),f(web),`${name} right`);
      }
    }
  }
  const raw=presets.numpad.raw;
  for(const name of ['Shift','Enter']){
    const {id}=parseLayout(raw).find(k=>k.name===name);
    const g=make(raw,{}, {[id]:{stab:'custom',spacing:31.2}});
    const [left,right]=range(g.cuts.find(c=>c.id===id)),xs=edges(g,g.keys[id]);
    assert.deepEqual(g.warnings,[]);
    const stock=name==='Enter'?left-Math.max(...xs.filter(x=>x<left)):Math.min(...xs.filter(x=>x>right))-right;
    assert.equal(f(stock),defaults.slotWeb);
  }
  const rotated=make('[{r:23},"K","L",{w:2.25},"Enter"]',{slotMode:'vertical'});
  const [l,r]=range(rotated.cuts[1],0,23);
  const [before,after]=slotsOf(rotated).map(c=>range(c,0,23));
  assert.equal(f(l-before[1]),f(after[0]-r));
});
test('adaptive slots use the actual facing switch and stabilizer edges, including rotations',()=>{
  for(const [raw,slotMode,axis,angle] of [
    ['["A","B"]','vertical',0,0],['[{w:2},"Shift","Z"]','vertical',0,0],
    ['[{r:31,w:2},"Shift","Z"]','vertical',0,31],['["A"],["B"]','horizontal',1,0],
    ['[{r:19},"A"],["B"]','horizontal',1,19]
  ]){
    const g=make(raw,{slotMode});
    assert.deepEqual(g.warnings,[]);
    const [a,b,slot]=g.cuts;
    assert.equal(g.slotStats.count,1);
    const gapA=f(range(slot,axis,angle)[0]-range(a,axis,angle)[1]);
    const gapB=f(range(b,axis,angle)[0]-range(slot,axis,angle)[1]);
    assert.ok(gapA>=defaults.slotWeb);
    assert.ok(Math.abs(gapA-gapB)<.00001);
    assert.equal(f(range(slot,axis,angle)[1]-range(slot,axis,angle)[0]),defaults.slot);
  }
  const pair='["A","B"]',cfg={slotMode:'vertical'};
  assert.equal(make(pair,{...cfg,pitchX:18}).slotStats.count,0);
  assert.equal(make(pair,{...cfg,pitchX:18.1}).slotStats.count,1);
  assert.equal(make(pair,{...cfg,holeW:15}).slotStats.count,0);
  assert.equal(make(pair,{...cfg,slotWeb:1.7}).slotStats.count,0);
  assert.equal(make(pair,cfg,{0:{flex:false}}).slotStats.count,0);
  assert.equal(make('["A","B","C"]',cfg,{1:{open:false}}).slotStats.count,0);
});
test('horizontal slots span adjacent keys with balanced bridges at most 4U apart',()=>{
  for(const [cols,pitchX,angle,offset] of [[4,19.05,0,0],[8,21,0,0],[11,19.05,23,.25],[16,20,-15,.5]]){
    const keys=Array(cols).fill('K');
    const raw=JSON.stringify([[{r:angle},...keys],[{x:offset},...keys]]);
    const g=make(raw,{slotMode:'horizontal',pitchX});
    const slots=checkLinked(g,angle);
    assert.equal(slots.length,Math.ceil((cols-offset)/4));
    const spans=slots.map(c=>range(c,0,angle));
    for(const [i,[l,r]] of spans.entries()){
      const [t,b]=range(slots[i],1,angle);
      assert.equal(f(b-t),defaults.slot);
      assert.ok(r-l>2*pitchX && r-l<4*pitchX);
      assert.ok(Math.abs(r-l-(spans[0][1]-spans[0][0]))<1e-5);
      if(i)assert.ok(l-spans[i-1][1]>=defaults.slotWeb);
    }
  }
});
test('horizontal slots stop at group breaks and disabled keys, clipping only obstructed sections',()=>{
  const cfg={slotMode:'horizontal'},p=defaults.pitchX;
  const row=['A','B','C',{x:.25},'D','E','F'];
  const groups=checkLinked(make(JSON.stringify([row,row]),cfg));
  assert.equal(groups.length,2);
  assert.equal(f((range(groups[0])[1]+range(groups[1])[0])/2),f(3.125*p));
  for(const edits of [{3:{flex:false}},{10:{open:false}}]){
    const [left,right]=checkLinked(make(grid(7),cfg,edits));
    assert.ok(range(left)[1]<3*p && range(right)[0]>4*p);
  }
  const raw=grid(8),hole={shape:'circle',areaX:2*p,areaY:p,areaW:2};
  const before=checkLinked(make(raw,cfg));
  const after=checkLinked(make(raw,cfg,{},'plate',[hole]));
  assert.equal(after.length,3);
  assert.equal(f(hole.areaX-range(after[0])[1]-1),defaults.slotWeb);
  assert.equal(f(range(after[1])[0]-hole.areaX-1),defaults.slotWeb);
  assert.deepEqual(after[2].points,before[1].points);
  assert.equal(make(raw,{...cfg,slotWeb:1.7}).slotStats.count,0);
});
test('automatic slots preserve stock around custom obstacles, frame and notches',()=>{
  const raw='["A","B"]',cfg={slotMode:'vertical'};
  const hole={shape:'circle',areaX:19.05,areaY:9.525,areaW:2};
  const g=make(raw,cfg,{},'plate',[hole]);
  assert.deepEqual(g.warnings,[]);
  const slots=g.cuts.filter(c=>c.kind==='slot');
  assert.equal(slots.length,2);
  for(const s of slots){
    const [top,bottom]=range(s,1);
    assert.ok(top>=defaults.slotWeb && bottom<=g.h-defaults.slotWeb);
    assert.ok(bottom<=hole.areaY-1-defaults.slotWeb || top>=hole.areaY+1+defaults.slotWeb);
  }
  for(const slotMode of ['dwg','vertical','horizontal']){
    for(const pitch of [17,18.5,19.05,21]){
      const g=make(sample,{slotMode,pitchX:pitch,pitchY:pitch});
      assert.ok(!g.cuts.some(c=>c.kind==='slot' && g.collisions.has(c.id)));
    }
  }
  const notch=make(sample,{notchDepth:12,notchH:10,notchR:0,notchY:2});
  assert.deepEqual(notch.frame.points[3],[notch.w,68.4375]);
  assert.deepEqual(notch.frame.points[4],[notch.w-12,68.4375]);
  assert.ok(make(sample,{notchY:-70}).warnings.some(v=>v.includes('缺口')));
});
test('corner and LED reliefs preserve unaffected automatic slots, including the F-row rail',()=>{
  for(const raw of [sample,regular]){
    const original=slotsOf(make(raw));
    for(const cfg of [{notch:false},{notchDepth:12,notchH:10,notchR:0,notchY:2},{notchH:14.95},{notchY:1.5}]){
      const g=make(raw,cfg);
      assert.deepEqual(checkLinked(g),original);
    }
    for(const [cornerNotchW,removed] of [[19.05,1],[57.15,2]]){
      const g=make(raw,{cornerNotch:true,cornerNotchW});
      const keep=original.filter(c=>range(c,1)[0]>19.05 || range(c)[1]<g.w-cornerNotchW);
      assert.equal(keep.length,original.length-removed);
      assert.deepEqual(slotsOf(g),keep);
      assert.equal(g.slotStats.skipped,removed);
      assert.deepEqual(g.warnings,[]);
    }
    const deeper=make(raw,{cornerNotch:true,cornerNotchH:20.5});
    const rail=checkLinked(deeper).find(c=>range(c,1)[0]===20.58125 && range(c)[0]>290);
    assert.deepEqual(range(rail),[292.28125,f(deeper.w-19.05-defaults.slotWeb)]);
    assert.equal(rail.points.filter(p=>Math.abs(p[2])===Math.tan(Math.PI/8)).length,4);
    assert.deepEqual(deeper.warnings,[]);
    const tall=make(raw,{notchH:17});
    assert.deepEqual(tall.warnings,[]);
    assert.equal(new Set(slotsOf(tall).map(c=>c.id)).size,tall.slotStats.count);
    for(const c of original.filter(c=>range(c)[1]<290 || range(c,1)[1]<45 || range(c,1)[0]>98))
      assert.deepEqual(slotsOf(tall).find(s=>s.id===c.id),c);
  }
});
test('adaptive notches do not shorten safe rails or move remote bridges',()=>{
  for(const [raw,cfg,width] of [[sample,{slot:1.6},85.7],[regular,{slot:1.4},19.05],[presets.numpad.raw,{},57.15]]){
    const before=make(raw,cfg),after=make(raw,{...cfg,cornerNotch:true,cornerNotchW:width});
    const safe=g=>checkLinked(g).filter(c=>range(c,1)[0]>19.05+defaults.slotWeb).map(c=>c.points);
    assert.deepEqual(safe(after),safe(before));
  }
});
test('plate-only top right relief removes complete switches and checks clipped contours',()=>{
  const cfg={cornerNotch:true},plate=make(sample,cfg);
  assert.equal(defaults.cornerNotch,false);
  assert.deepEqual(plate.warnings,[]);
  assert.deepEqual(plate.keys.filter(k=>k.omitted).map(k=>k.name),['Pause']);
  assert.ok(!plate.cuts.some(c=>c.id===16));
  assert.equal(plate.frame.points.length,20);
  assert.equal(modelShapes(plate)[0].holes.length,plate.cuts.length);
  for(const cad of [new DxfParser().parseSync(dxf(plate)),readDwg(dwg(plate))]){
    const frame=cad.entities[0];
    assert.equal(frame.layer,'FRAME');
    assert.equal(frame.vertices.length,20);
    assert.ok(frame.vertices.some(p=>p.bulge>0 && p.x===328.6125 && p.y===-18.05));
  }
  for(const layer of ['foam','pad','pcb','socket','base']){
    const g=make(sample,cfg,{},layer);
    assert.deepEqual(g.frame,make(sample,{}, {},layer).frame);
    assert.ok(g.keys[16].open);
  }
  const screen=make(presets.numpad.raw,{...cfg,cornerNotchW:57.15,cornerNotchR:0,corner:0});
  assert.equal(screen.frame.points.length,6);
  assert.equal(screen.keys.filter(k=>k.open).length,98);
  assert.deepEqual(screen.warnings,[]);
  assert.ok(make(sample,{...cfg,cornerNotchW:12}).collisions.has(16));
  const conflict=make(sample,{...cfg,cornerNotchH:66});
  assert.match(conflict.warnings.join(),/右上角/);
  assert.deepEqual(conflict.frame,make(sample).frame);
});
test('rotating a slot past a circular or rounded obstacle cannot reduce the minimum web',()=>{
  const angle=5.625,raw=JSON.stringify([{r:angle},'A','B']);
  const cfg={slotMode:'vertical'}, {w,h}=make(raw,cfg);
  const area={areaX:w/2,areaY:h/2,areaW:2,areaH:2,areaAngle:0};
  const center=transform(0,0,-angle)([area.areaX,area.areaY])[1];
  for(const shape of ['circle','slot']){
    const g=make(raw,cfg,{},'plate',[{...area,shape}]);
    assert.equal(g.slotStats.count,2);
    for(const slot of g.cuts.filter(c=>c.kind==='slot')){
      const distance=Math.min(...range(slot,1,angle).map(v=>Math.abs(v-center)));
      assert.ok(distance-1>=defaults.slotWeb-1e-6);
      if(shape==='circle')assert.ok(Math.abs(distance-1-defaults.slotWeb)<1e-6);
    }
  }
});
test('CPG151101S11-16 stepped clearance and front LED rounded window follow rotation',()=>{
  const key='["A"]', c=make(key,{}, {},'socket').cuts[0];
  assert.equal(c.points.length,16);
  assert.deepEqual(range(c),[1.14,16.64]);
  assert.deepEqual(range(c,1),[2.27,12.225]);
  const reversed=make(key,{}, {0:{reverse:true}},'socket').cuts[0];
  assert.deepEqual(range(reversed,1),[6.825,16.78]);
  const led=make(key,{}, {},'pad').cuts.find(c=>c.kind==='led');
  assert.deepEqual(range(led),[7.775,11.275]);
  assert.deepEqual(range(led,1),[13.055,16.155]);
  assert.equal(led.points.filter(p=>p[2]===Math.tan(Math.PI/8)).length,4);
  assert.deepEqual(range(make(key,{reverse:true}, {},'pad').cuts.find(c=>c.kind==='led'),1),[2.895,5.995]);
});
test('custom rectangular sockets join the centred stem with tangent arcs before rotation',()=>{
  const cfg={socketModel:'custom',socketMagnet:false,socketX:1};
  for(const stemD of [4,5.4,9])for(const reverse of [false,true]){
    const g=make('[{r:23},"K"]',{...cfg,stemD}, {0:{reverse}},'socket');
    assert.deepEqual(g.warnings,[]);
    assert.equal(g.cuts.length,1);
    const {cx,cy}=g.keys[0],local=transform(0,0,-23-(reverse?180:0));
    const points=g.cuts[0].points.map(([x,y,b])=>local([x-cx,y-cy,b]));
    assert.deepEqual(range({points}),[-7,9]);
    assert.deepEqual(range({points},1),[-7,stemD/2]);
    assert.equal(checkTangency(points,.65),2);
    assert.deepEqual(points.filter(p=>f(p[1])===stemD/2).map(p=>f(p[0])).sort((a,b)=>a-b),
      [f(.65-stemD/2),f(stemD/2-.65)]);
    assert.equal(modelShapes(g)[0].holes.length,1);
    for(const cad of [readDwg(dwg(g)),new DxfParser().parseSync(dxf(g))]){
      const sockets=cad.entities.filter(e=>e.layer==='SOCKET');
      assert.equal(sockets.length,1);
      assert.equal(sockets[0].vertices.filter(v=>v.bulge>0).length,2);
    }
  }
  const contained=make('["K"]',{...cfg,socketY:0}, {},'socket');
  assert.equal(contained.cuts.length,1);
  assert.equal(contained.cuts[0].points.length,8);
  const separate=make('["K"]',{...cfg,socketY:-7,socketH:3}, {},'socket');
  assert.deepEqual(separate.warnings,[]);
  assert.equal(separate.cuts.length,2);
  assert.deepEqual(range(separate.cuts[1]),[6.825,12.225]);
  assert.deepEqual(range(separate.cuts[1],1),[6.825,12.225]);
});
test('socket turns about its own centre before joining the fixed stem in one closed cut',()=>{
  for(const [socketGap,stemD] of [[0,4],[.5,5.4],[1.5,9]]){
    for(const reverse of [false,true]){
      const g=make('[{r:23},"K"]',{socketGap,stemD,reverse}, {},'socket');
      assert.equal(g.cuts.length,1);
      const {cx,cy}=g.keys[0],local=transform(0,0,-23-(reverse?180:0));
      const p=g.cuts[0].points.map(([x,y])=>local([x-cx,y-cy]).slice(0,2).map(f));
      const a=stemD/2;
      assert.deepEqual(p[1],[f(-7.235-socketGap),f(-6.755-socketGap)]);
      assert.deepEqual(p[5],[f(5.965+socketGap),f(-2.755+socketGap)]);
      assert.deepEqual(p[14],[f(-7.235-socketGap),f(-.865+socketGap)]);
      assert.deepEqual([p[9],p[10]],[[f(a-.65),a],[f(.65-a),a]]);
      const entities=readDwg(dwg(g)).entities;
      assert.equal(entities.length,2);
      assert.ok(entities[1].closed);
      assert.equal(entities[1].vertices.length,16);
    }
  }
});
test('socket and base magnets default on independently, with matching 26 x 8 mm CAD slots',()=>{
  for(const [layer,key,other] of [['base','magnet','socket'],['socket','socketMagnet','base']]){
    const disabled={[key]:false};
    assert.ok(!make(sample,disabled,{},layer).cuts.some(c=>c.kind==='magnet'));
    assert.ok(make(sample,disabled,{},other).cuts.some(c=>c.kind==='magnet'));
    const small=make('["A"]',{}, {},layer);
    assert.ok(!small.cuts.some(c=>c.kind==='magnet'));
    assert.match(small.warnings.join(),/磁吸接口位于板框外/);
    const g=make(sample,{}, {},layer);
    assert.deepEqual(g.warnings,[]);
    assert.equal(modelShapes(g)[0].holes.length,g.cuts.length);
    for(const data of [readDwg(dwg(g)),new DxfParser().parseSync(dxf(g))]){
      const connectors=data.entities.filter(e=>e.layer==='MAGNET');
      assert.equal(connectors.length,1);
      const {vertices}=connectors[0];
      assert.deepEqual(vertices.map(v=>[v.x,v.y]),[
        [164.83,-16],[182.83,-16],[186.83,-20],[182.83,-24],[164.83,-24],[160.83,-20]
      ]);
      assert.equal(vertices.filter(v=>v.bulge===-Math.tan(Math.PI/8)).length,4);
    }
  }
});
test('only underside layers replace the edge LED notch with a matching 18 x 14.6 R0.8 controller opening',()=>{
  for(const raw of [sample,regular]){
    for(const layer of ['plate','pad','foam']){
      const g=make(raw,{}, {},layer);
      assert.equal(g.frame.points.length,16);
      assert.ok(!g.cuts.some(c=>c.kind==='controller'));
    }
    for(const layer of ['socket','base']){
      const g=make(raw,{notch:true,extraNotch:true,notchY:-70,baseController:true}, {},layer);
      assert.deepEqual(g.warnings,[]);
      assert.equal(g.frame.points.length,8);
      const opening=g.cuts.find(c=>c.kind==='controller');
      assert.deepEqual(range(opening),[295.5,313.5]);
      assert.deepEqual(range(opening,1),[64.2,78.8]);
      for(const cad of [readDwg(dwg(g)),new DxfParser().parseSync(dxf(g))]){
        const holes=cad.entities.filter(e=>e.layer==='CONTROLLER');
        assert.equal(holes.length,1);
        const points=holes[0].vertices.map(v=>[v.x,v.y,v.bulge]);
        assert.equal(checkTangency(points,.8),4);
        assert.deepEqual(range({points}),[295.5,313.5]);
        assert.deepEqual(range({points},1),[-78.8,-64.2]);
      }
    }
  }
});
test('controller defaults on only for socket foam on the reference layouts',()=>{
  for(const layer of ['socket','base']){
    const key=layer+'Controller';
    const opening=g=>g.cuts.find(c=>c.kind==='controller');
    assert.equal(!!opening(make(sample,{}, {},layer)),layer==='socket');
    assert.equal(!!opening(make(sample,{socketController:false,baseController:true},{},layer)),layer==='base');
    assert.ok(!opening(make(presets.numpad.raw,{}, {},layer)));
    const g=make(presets.numpad.raw,{[key+'Extra']:true}, {},layer);
    assert.ok(opening(g));
    assert.equal(g.collisions.size,layer==='socket'?3:0);
    assert.equal(g.automaticCollisions.size,0);
  }
});
test('base foam can be plain or use magnetic connector and custom areas',()=>{
  const plain=make(sample,{magnet:false}, {},'base');
  assert.equal(plain.frame.points.length,8);
  assert.equal(plain.cuts.length,0);
  const areas=['rect','slot','circle'].map((shape,i)=>({shape,areaW:10,areaH:6,areaX:30+30*i,areaY:18,areaR:1,areaAngle:45}));
  const g=make(sample,{baseController:false,magnet:true,origin:'custom',ox:2,oy:4}, {},'base',areas);
  assert.deepEqual(g.warnings,[]);
  const dw=readDwg(dwg(g)).entities;
  assert.equal(dw.length,5);
  assert.equal(dw[4].radius,5);
  assert.deepEqual([dw[4].center.x,dw[4].center.y],[88,-14]);
  assert.deepEqual(g.cuts.map(c=>c.kind),['magnet','custom','custom','custom']);
});
test('custom edge openings remove thin walls and join perpendicular edges with tangent arcs',()=>{
  const makeEdge=(area,values={})=>make('["A"]',{
    magnet:false,baseController:false,areaEdgeMerge:true,areaEdgeR:1,...values
  }, {},'base',[area]);
  const circle=(side)=>{
    const near=3,far=16.05,mid=9.525;
    const [x,y]={
      top:[mid,near],bottom:[mid,far],left:[near,mid],right:[far,mid]
    }[side];
    return {shape:'circle',areaX:x,areaY:y,areaW:4,areaH:4,areaR:1,areaAngle:0,areaWall:1.2};
  };
  for(const side of ['top','bottom','left','right']){
    const area=circle(side),g=makeEdge(area);
    assert.deepEqual(g.areaEdgeStats,{opened:1,blocked:0});
    assert.equal(g.cuts.some(c=>c.kind==='custom'),false);
    assert.match(g.warnings[0],/板边薄壁已消除 1 处.*R1 mm/);
    assert.equal(modelShapes(g).length,1);
  }

  const area=circle('top'),g=makeEdge(area);
  const arcs=g.frame.points.flatMap(([x,y,b],i)=>{
    if(!b)return [];
    const [u,v]=g.frame.points[(i+1)%g.frame.points.length];
    const k=(1-b*b)/(4*b);
    const cx=(x+u)/2-(v-y)*k,cy=(y+v)/2+(u-x)*k;
    return [{x,y,u,v,cx,cy,r:Math.hypot(x-cx,y-cy),sweep:4*Math.atan(b)}];
  });
  const mouth=arcs.filter(a=>Math.abs(a.r-1)<1e-6 &&
    Math.abs(Math.abs(a.sweep)-Math.PI/2)<1e-6 &&
    (Math.abs(a.cx-6.525)<1e-6 || Math.abs(a.cx-12.525)<1e-6));
  assert.equal(mouth.length,2);
  for(const arc of mouth){
    const endpoints=[[arc.x,arc.y],[arc.u,arc.v]];
    assert.ok(endpoints.some(([x,y])=>Math.abs(y)<1e-6));
    assert.ok(endpoints.some(([x,y])=>Math.abs(x-arc.cx)<1e-6));
    assert.ok(Math.abs(arc.cy-1)<1e-6);
  }
  assert.equal(g.frame.points.filter(([, ,bulge])=>bulge<0).length,2);
  for(const shape of ['rect','slot']){
    const rounded=makeEdge({...area,shape,areaX:9.525,areaY:2.6,areaW:6,areaH:3});
    assert.deepEqual(rounded.areaEdgeStats,{opened:1,blocked:0});
    assert.ok(rounded.frame.points.some(([, ,bulge])=>bulge<0));
  }
  for(const cad of [new DxfParser().parseSync(dxf(g)),readDwg(dwg(g))]){
    const frameCad=cad.entities.find(c=>c.layer==='FRAME');
    assert.equal(frameCad.vertices.filter(v=>v.bulge).length,arcs.length);
  }
  assert.equal(step([{drawing:g,thickness:1,z:0,color:'#114422'}]).match(/MANIFOLD_SOLID_BREP\(/g).length,1);

  const safe=makeEdge({...area,areaY:3.2});
  assert.deepEqual(safe.areaEdgeStats,{opened:0,blocked:0});
  assert.equal(safe.cuts.filter(c=>c.kind==='custom').length,1);
  assert.equal(safe.frame.points.length,8);
  const thicker=makeEdge({...area,areaY:3.2},{areaEdgeWall:1.3});
  assert.deepEqual(thicker.areaEdgeStats,{opened:1,blocked:0});
  assert.equal(thicker.cuts.filter(c=>c.kind==='custom').length,0);
  const perSlot=makeEdge({...area,areaY:3.2,areaWall:1.1},{areaEdgeWall:1.3});
  assert.deepEqual(perSlot.areaEdgeStats,{opened:0,blocked:0});
  assert.equal(perSlot.cuts.filter(c=>c.kind==='custom').length,1);

  const narrow=makeEdge({...area,areaWall:.8});
  assert.deepEqual(narrow.areaEdgeStats,{opened:0,blocked:0});
  assert.equal(narrow.cuts.filter(c=>c.kind==='custom').length,1);
  const independent=make('["A"]',{
    magnet:false,baseController:false,areaEdgeMerge:true,areaEdgeR:1
  }, {},'base',[
    {...area,areaWall:.8},
    {...area,areaY:15.75,areaWall:1.4}
  ]);
  assert.deepEqual(independent.areaEdgeStats,{opened:1,blocked:0});
  assert.deepEqual(independent.cuts.filter(c=>c.kind==='custom').map(c=>c.areaIndex),[0]);
  assert.equal(independent.cuts.find(c=>c.kind==='custom').areaWall,.8);
  const legacy=makeEdge({...area,areaWall:undefined});
  assert.deepEqual(legacy.areaEdgeStats,{opened:1,blocked:0});

  const corner=makeEdge({...area,areaX:3,areaY:3});
  assert.deepEqual(corner.areaEdgeStats,{opened:0,blocked:1});
  assert.match(corner.warnings[0],/没有足够的垂直直边/);
  assert.equal(corner.frame.points.length,8);
  assert.equal(corner.cuts.filter(c=>c.kind==='custom').length,1);
});
