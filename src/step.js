import { Arc, BooleanOperations, ORIENTATION, Polygon } from '@flatten-js/core';
import { polygon } from './contour.js';
import { modelLayers } from './geometry.js';

// Work in the same XY frame as DXF. Two semicircles avoid a seam edge
// shared with itself on the cylindrical wall of a drilled hole.
function region(cuts,[ox,oy]) {
  const pieces=cuts.map(({points,cx,cy,r})=>{
    const path=r?[[cx+r,cy,1],[cx-r,cy,1]]:points;
    const p=polygon(path.map(([x,y,b=0])=>[x-ox,oy-y,-b]));
    if(p.orientation()===ORIENTATION.CW)p.reverse();
    return p;
  }).sort((a,b)=>a.box.xmin-b.box.xmin);
  // Batch disjoint contours. Only overlapping cuts require a boolean union.
  const overlapping=new Set(),result=new Polygon();
  for(const [i,a] of pieces.entries()){
    for(let j=i+1;j<pieces.length;j++){
      const b=pieces[j];
      if(b.box.xmin>a.box.xmax)break;
      if(!a.box.intersect(b.box))continue;
      if(a.intersect(b).length || a.contains(b.vertices[0]) || b.contains(a.vertices[0])){
        overlapping.add(a);overlapping.add(b);
      }
    }
    if(!overlapping.has(a))result.addFace([...a.faces][0].shapes);
  }
  let group=[...overlapping];
  while(group.length>1){
    const next=[];
    for(let i=0;i<group.length;i+=2)
      next.push(group[i+1]?BooleanOperations.unify(group[i],group[i+1]):group[i]);
    group=next;
  }
  if(group.length)for(const face of group[0].faces)result.addFace(face.shapes);
  return result;
}

function profiles(g) {
  const blanks=g.frame?[g.frame]:g.cuts.filter(c=>c.kind==='outline');
  const stock=region(blanks,g.origin);
  const holes=region(g.cuts.filter(c=>c.kind!=='outline'),g.origin);
  const material=holes.isEmpty()?stock:BooleanOperations.subtract(stock,holes);
  if(material.isEmpty() || !material.isValid())throw Error('请检查相交或退化的开孔');
  const faces=[...material.faces];
  const bodies=faces.filter(face=>face.orientation()===ORIENTATION.CCW)
    .sort((a,b)=>a.area()-b.area()).map(face=>({outer:face.toPolygon(),loops:[face]}));
  for(const hole of faces){
    if(hole.orientation()===ORIENTATION.CCW)continue;
    const owner=bodies.find(({outer})=>outer.box.contains(hole.box) && outer.contains(hole.first.start));
    if(!owner || hole.orientation()!==ORIENTATION.CW)throw Error('开孔轮廓未闭合');
    owner.loops.push(hole);
  }
  return bodies.map(body=>body.loops);
}

function real(value) {
  if(!Number.isFinite(value))throw Error('无效的模型尺寸');
  return value.toFixed(10).replace(/0+$/,'');
}
const flag=b=>b?'.T.':'.F.';
const label=text=>text.replace(/[^\x20-\x7e]+/g,s=>
  '\\X2\\'+s.split('').map(c=>c.charCodeAt(0).toString(16).toUpperCase().padStart(4,'0')).join('')+'\\X0\\');

// AP214 advanced B-reps: each edge is shared by exactly two faces. The
// preview tessellation is never used for the CAD surface or its boundaries.
export function step(parts) {
  const lines=[];
  function add(record) {
    const ref='#'+(lines.length+1);
    lines.push(`${ref}=${record};\n`);
    return ref;
  }
  const app=add("APPLICATION_CONTEXT('automotive design')");
  add(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,${app})`);
  const productContext=add(`PRODUCT_CONTEXT('',${app},'mechanical')`);
  const definitionContext=add(`PRODUCT_DEFINITION_CONTEXT('part definition',${app},'design')`);
  const mm=add('(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.))');
  const rad=add('(NAMED_UNIT(*) PLANE_ANGLE_UNIT() SI_UNIT($,.RADIAN.))');
  const sr=add('(NAMED_UNIT(*) SI_UNIT($,.STERADIAN.) SOLID_ANGLE_UNIT())');
  const tolerance=add(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-7),${mm},'distance_accuracy_value','')`);
  const context=add(`(GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${tolerance})) GLOBAL_UNIT_ASSIGNED_CONTEXT((${mm},${rad},${sr})) REPRESENTATION_CONTEXT('','3D'))`);
  const point=(x,y,z)=>add(`CARTESIAN_POINT('',(${real(x)},${real(y)},${real(z)}))`);
  const directions=new Map();
  function direction(x,y,z=0){
    const xyz=[x,y,z].map(real).join(',');
    if(!directions.has(xyz))directions.set(xyz,add(`DIRECTION('',(${xyz}))`));
    return directions.get(xyz);
  }
  const up=direction(0,0,1),down=direction(0,0,-1),right=direction(1,0);
  const axes=(p,n=up,x=right)=>add(`AXIS2_PLACEMENT_3D('',${p},${n},${x})`);
  const origin=axes(point(0,0,0));
  const vertex=p=>add(`VERTEX_POINT('',${p})`);
  const vector=d=>add(`VECTOR('',${d},1.)`);
  const vertical=vector(up);
  const line=(p,v)=>add(`LINE('',${p},${v})`);
  const edge=(a,b,curve)=>add(`EDGE_CURVE('',${a},${b},${curve},.T.)`);
  const use=(e,forward)=>add(`ORIENTED_EDGE('',*,*,${e},${flag(forward)})`);
  function bound(edges,outer){
    const loop=add(`EDGE_LOOP('',(${edges.join(',')}))`);
    return add(`FACE_${outer?'OUTER_':''}BOUND('',${loop},.T.)`);
  }
  const face=(bounds,surface,sense=true)=>add(`ADVANCED_FACE('',(${bounds.join(',')}),${surface},${flag(sense)})`);
  const plane=placement=>add(`PLANE('',${placement})`);

  function solid(loops,height,name){
    const top=[],bottom=[],faces=[];
    for(const [index,loop] of loops.entries()){
      const shapes=loop.shapes;
      const corners=shapes.map(({start:{x,y}})=>{
        const low=point(x,y,0),high=point(x,y,height);
        const a=vertex(low),b=vertex(high);
        return {low,high,a,b,wall:edge(a,b,line(low,vertical))};
      });
      const upper=[],lower=[];
      for(const [i,s] of shapes.entries()){
        const a=corners[i],b=corners[(i+1)%corners.length];
        if(s.length<1e-7)throw Error('轮廓中存在过短的边');
        let lo,hi,surface,sense=true;
        if(s instanceof Arc){
          sense=s.counterClockwise;
          const {x,y}=s.center,m=s.middle(),radius=real(s.r);
          // Put the surface's periodic seam on the unused half of the circle.
          const ref=direction((x-m.x)/s.r,(y-m.y)/s.r),normal=sense?up:down;
          const center=point(x,y,0);
          lo=add(`CIRCLE('',${axes(center,normal,ref)},${radius})`);
          hi=add(`CIRCLE('',${axes(point(x,y,height),normal,ref)},${radius})`);
          surface=add(`CYLINDRICAL_SURFACE('',${axes(center,up,ref)},${radius})`);
        }else{
          const {x,y}=s.tangentInStart(),v=vector(direction(x,y));
          lo=line(a.low,v);hi=line(a.high,v);
          surface=plane(axes(a.low,direction(y,-x),up));
        }
        const base=edge(a.a,b.a,lo),lid=edge(a.b,b.b,hi);
        lower.push(use(base,false));upper.push(use(lid,true));
        const side=bound([use(base,true),use(b.wall,true),use(lid,false),use(a.wall,false)],true);
        faces.push(face([side],surface,sense));
      }
      bottom.push(bound(lower.reverse(),index===0));
      top.push(bound(upper,index===0));
    }
    faces.push(face(bottom,plane(axes(point(0,0,0),down))),face(top,plane(axes(point(0,0,height)))));
    const shell=add(`CLOSED_SHELL('',(${faces.join(',')}))`);
    return add(`MANIFOLD_SOLID_BREP('${name}',${shell})`);
  }

  function product(id,name,representation){
    const product=add(`PRODUCT('${id}','${label(name)}','',(${productContext}))`);
    const formation=add(`PRODUCT_DEFINITION_FORMATION('','',${product})`);
    const definition=add(`PRODUCT_DEFINITION('design','',${formation},${definitionContext})`);
    const shape=add(`PRODUCT_DEFINITION_SHAPE('','',${definition})`);
    add(`SHAPE_DEFINITION_REPRESENTATION(${shape},${representation})`);
    return definition;
  }
  function style(bodies,color){
    const rgb=color.slice(1).match(/../g).map(v=>real(parseInt(v,16)/255));
    const paint=add(`COLOUR_RGB('',${rgb.join(',')})`);
    const fill=add(`FILL_AREA_STYLE_COLOUR('',${paint})`);
    const area=add(`FILL_AREA_STYLE('',(${fill}))`);
    const surface=add(`SURFACE_STYLE_FILL_AREA(${area})`);
    const side=add(`SURFACE_SIDE_STYLE('',(${surface}))`);
    const both=add(`SURFACE_STYLE_USAGE(.BOTH.,${side})`);
    const assignment=add(`PRESENTATION_STYLE_ASSIGNMENT((${both}))`);
    const items=bodies.map(body=>add(`STYLED_ITEM('',(${assignment}),${body})`));
    add(`MECHANICAL_DESIGN_GEOMETRIC_PRESENTATION_REPRESENTATION('',(${items.join(',')}),${context})`);
  }

  if(!parts.length)throw Error('没有可导出的实体');
  const assembly=parts.length>1;
  const locations=parts.map(({z})=>z?axes(point(0,0,z)):origin);
  const root=assembly && add(`SHAPE_REPRESENTATION('',(${[...new Set([origin,...locations])].join(',')}),${context})`);
  const parent=assembly && product('PlateLab','PlateLab',root);
  for(const [i,{drawing:g,thickness,color}] of parts.entries()){
    const id=g.layer;
    let bodies;
    try{
      bodies=profiles(g).map((loops,j)=>solid(loops,thickness,j?`${id}-${j+1}`:id));
    }catch(e){throw Error(`${modelLayers[id]}：${e.message}`);}
    const shape=add(`ADVANCED_BREP_SHAPE_REPRESENTATION('',(${origin},${bodies.join(',')}),${context})`);
    const part=product(id,modelLayers[id],shape);
    style(bodies,color);
    if(!assembly)continue;
    const usage=add(`NEXT_ASSEMBLY_USAGE_OCCURRENCE('${i+1}','${id}','',${parent},${part},$)`);
    const link=add(`PRODUCT_DEFINITION_SHAPE('','',${usage})`);
    const placement=add(`ITEM_DEFINED_TRANSFORMATION('','',${origin},${locations[i]})`);
    const transform=add(`(REPRESENTATION_RELATIONSHIP('','',${shape},${root}) REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION(${placement}) SHAPE_REPRESENTATION_RELATIONSHIP())`);
    add(`CONTEXT_DEPENDENT_SHAPE_REPRESENTATION(${transform},${link})`);
  }
  return `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('PlateLab solid model'),'2;1');
FILE_NAME('PlateLab.step','${new Date().toISOString()}',('PlateLab'),('PlateLab'),'PlateLab','PlateLab','');
FILE_SCHEMA(('AUTOMOTIVE_DESIGN'));
ENDSEC;
DATA;
${lines.join('')}ENDSEC;
END-ISO-10303-21;
`;
}
