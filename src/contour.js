import { Arc, Point, Polygon, Segment } from '@flatten-js/core';

// Preserve the direction of both outer rounds and re-entrant fillets.
export function polygon(points) {
  return new Polygon(points.map(([x,y,bulge],i)=>{
    const [u,v]=points[(i+1)%points.length];
    const start=new Point(x,y),end=new Point(u,v);
    if(!bulge)return new Segment(start,end);
    const k=(1-bulge*bulge)/(4*bulge);
    const center=new Point((x+u)/2-(v-y)*k,(y+v)/2+(u-x)*k);
    return Arc.arcSE(center,start,end,bulge>0);
  }));
}
