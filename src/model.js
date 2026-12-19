import Clipper from 'clipper-lib';
import { ExtrudeGeometry, Path, Shape, Vector2 } from 'three';
import { outline } from './geometry.js';

const scale=100000;
function contour(cut) {
  const path=outline(cut,false,true).map(([x,y])=>({X:Math.round(x*scale),Y:Math.round(y*scale)}));
  if(!Clipper.Clipper.Orientation(path))path.reverse();
  return path;
}

// Subtract all through-cuts together so overlaps and cuts crossing an edge
// do not create duplicate side walls. Individual pads are separate solids.
export function modelShapes(g) {
  const stock=g.frame?[g.frame]:g.cuts.filter(c=>c.kind==='outline');
  if(!stock.length)return [];
  const holes=g.cuts.filter(c=>c.kind!=='outline');
  const clip=new Clipper.Clipper(),tree=new Clipper.PolyTree();
  clip.AddPaths(stock.map(contour),Clipper.PolyType.ptSubject,true);
  if(holes.length)clip.AddPaths(holes.map(contour),Clipper.PolyType.ptClip,true);
  const winding=Clipper.PolyFillType.pftNonZero;
  if(!clip.Execute(Clipper.ClipType.ctDifference,tree,winding,winding))throw Error('无法计算模型轮廓');
  const points=path=>path.map(({X,Y})=>new Vector2(X/scale-g.w/2,g.h/2-Y/scale));
  return Clipper.JS.PolyTreeToExPolygons(tree).map(({outer,holes})=>{
    const shape=new Shape(points(outer));
    shape.holes=holes.map(h=>new Path(points(h)));
    return shape;
  });
}

export function modelGeometry(g) {
  const shapes=modelShapes(g);
  if(!shapes.length)return null;
  const geometry=new ExtrudeGeometry(shapes,{depth:1,bevelEnabled:false,steps:1});
  geometry.clearGroups();
  return geometry;
}
