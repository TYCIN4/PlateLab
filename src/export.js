import { f,layers } from './geometry.js';
import { strToU8, zipSync } from 'fflate';
import { readDxf,writeDwg2000 } from 'nasjidwg';
import { changeDpiDataUrl } from 'changedpi';

export function pathData(points,ox=0,oy=0) {
  let d=`M${f(points[0][0]-ox)} ${f(points[0][1]-oy)}`;
  points.forEach(([x,y,bulge],i)=>{
    const [u,v]=points[(i+1)%points.length];
    if (bulge) {
      const r=f(Math.hypot(u-x,v-y)*(1+bulge*bulge)/(4*Math.abs(bulge)));
      d+=`A${r} ${r} 0 ${Math.abs(bulge)>1?1:0} ${bulge>0?1:0} `;
    } else if (i===points.length-1) return;
    else d+='L';
    d+=`${f(u-ox)} ${f(v-oy)}`;
  });
  return d+'Z';
}
export function svgElement(c,ox=0,oy=0,attrs='') {
  return c.r ? `<circle ${attrs} cx="${f(c.cx-ox)}" cy="${f(c.cy-oy)}" r="${f(c.r)}"/>` :
    `<path ${attrs} d="${pathData(c.points,ox,oy)}"/>`;
}
const contours=g=>g.frame?[g.frame,...g.cuts]:g.cuts;
const bounds=g=>g.bounds??{l:0,t:0,r:g.w,b:g.h};
export function svg(g) {
  const [x,y]=g.origin;
  const {l,t,r,b}=bounds(g);
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${f(r-l)}mm" height="${f(b-t)}mm" viewBox="${f(l-x)} ${f(t-y)} ${f(r-l)} ${f(b-t)}">
<g fill="none" stroke="#000" stroke-width="0.05">
${contours(g).map(c=>svgElement(c,x,y,`class="${c.kind}"`)).join('\n')}
</g></svg>`;
}

export function dxf(g) {
  const [ox,oy]=g.origin, parts=contours(g);
  const {l,t,r,b}=bounds(g);
  const lines=[], put=(...a)=>lines.push(...a);
  let handle=256;
  const next=()=> (handle++).toString(16).toUpperCase();
  put(0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1015',9,'$INSUNITS',70,4,9,'$MEASUREMENT',70,1,
    9,'$EXTMIN',10,f(l-ox),20,f(oy-b),30,0,9,'$EXTMAX',10,f(r-ox),20,f(oy-t),30,0,0,'ENDSEC');
  const names=new Set(['0',...parts.map(c=>c.kind.toUpperCase())]);
  put(0,'SECTION',2,'TABLES',0,'TABLE',2,'LTYPE',5,next(),100,'AcDbSymbolTable',70,1,
    0,'LTYPE',5,next(),100,'AcDbSymbolTableRecord',100,'AcDbLinetypeTableRecord',2,'CONTINUOUS',
    70,0,3,'Solid line',72,65,73,0,40,0,0,'ENDTAB',
    0,'TABLE',2,'LAYER',5,next(),100,'AcDbSymbolTable',70,names.size);
  for (const name of names) {
    put(0,'LAYER',5,next(),100,'AcDbSymbolTableRecord',100,'AcDbLayerTableRecord',2,name,70,0,62,7,6,'CONTINUOUS');
  }
  put(0,'ENDTAB',0,'ENDSEC',0,'SECTION',2,'ENTITIES');
  // Convert the screen's downward Y to Cartesian Y; reversing handedness reverses bulges.
  for (const c of parts) {
    put(0,c.r?'CIRCLE':'LWPOLYLINE',5,next(),100,'AcDbEntity',8,c.kind.toUpperCase());
    if (c.r) put(100,'AcDbCircle',10,f(c.cx-ox),20,f(oy-c.cy),30,0,40,f(c.r));
    else {
      put(100,'AcDbPolyline',90,c.points.length,70,1);
      for(const [x,y,a] of c.points) {
        put(10,f(x-ox),20,f(oy-y));
        if (a) put(42,-a);
      }
    }
  }
  put(0,'ENDSEC',0,'EOF');
  return lines.join('\r\n')+'\r\n';
}

export function dwg(g) {
  // Use the same CAD coordinate conversion and layer names as the DXF download.
  const model=readDxf(dxf(g));
  if(model.warnings.length || model.entities.length!==contours(g).length)throw Error('DWG 轮廓转换不完整');
  const {data,skipped,downgraded}=writeDwg2000(model);
  if(skipped.length || downgraded.length)throw Error('DWG 包含无法完整写入的轮廓');
  return data;
}

export function pixelSize(g,dpi) {
  const pixels=mm=>Math.max(1,Math.round(mm*dpi/25.4));
  const {l,t,r,b}=bounds(g);
  return [pixels(r-l),pixels(b-t)];
}
function png(g,dpi) {
  const [width,height]=pixelSize(g,dpi);
  const {l,t,r,b}=bounds(g);
  if(width>16384 || height>16384 || width*height>32000000)throw Error('PNG 尺寸过大，请降低分辨率');
  const canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  try {
    const ctx=canvas.getContext('2d',{alpha:false});
    if(!ctx)throw Error('无法创建 PNG 画布，请降低分辨率');
    ctx.fillStyle='#fff';
    ctx.fillRect(0,0,width,height);
    ctx.scale(width/(r-l),height/(b-t));
    ctx.translate(-l,-t);
    ctx.strokeStyle='#000';
    ctx.lineWidth=Math.max(0.15,25.4/dpi);
    ctx.lineJoin='round';
    for(const c of contours(g)){
      if(c.r) {
        ctx.beginPath();
        ctx.arc(c.cx,c.cy,c.r,0,2*Math.PI);
        ctx.stroke();
      }else ctx.stroke(new Path2D(pathData(c.points)));
    }
    const url=canvas.toDataURL('image/png');
    if(!url.startsWith('data:image/png'))throw Error('PNG 编码失败，请降低分辨率');
    const bytes=atob(changeDpiDataUrl(url,dpi).split(',')[1]);
    return Uint8Array.from(bytes,c=>c.charCodeAt(0));
  }finally{canvas.width=canvas.height=0;}
}

export function download(name,data,type) {
  const url=URL.createObjectURL(new Blob([data],{type}));
  const link=document.createElement('a');
  link.download=name;
  link.href=url;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
const mime={dxf:'application/dxf',dwg:'image/vnd.dwg',svg:'image/svg+xml',png:'image/png',zip:'application/zip'};
export function exportName(name) {
  const base=name.trim().replace(/\.(?:dxf|dwg|svg|png|zip|glb|step|stp)$/i,'').trim();
  const invalid=(name.trim()&&!base) || /[<>:"/\\|?*\x00-\x1F]|\.$/u.test(base) ||
    /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(base);
  return {base,invalid};
}
export function exportPlan(drawings,format,name='') {
  const formats=format==='all'?['dxf','dwg','svg','png']:format==='both'?['dxf','svg']:[format];
  const ext=drawings.length>1 || formats.length>1?'zip':format;
  const fallback=ext==='zip'?'PlateLab':drawings[0].layer;
  const {base,invalid}=exportName(name);
  const entries=drawings.flatMap(g=>{
    const stem=!base?g.layer:drawings.length===1?base:`${base}-${layers[g.layer]}`;
    return formats.map(type=>({g,type,name:`${stem}.${type}`}));
  });
  return {formats,entries,ext,fallback,invalid,filename:`${base||fallback}.${ext}`};
}
export function exportDrawings(plan,dpi=300) {
  const {entries,filename,ext}=plan;
  const encode={dxf:g=>strToU8(dxf(g)),svg:g=>strToU8(svg(g)),dwg,png};
  const files={};
  for (const {g,type,name} of entries)files[name]=encode[type](g,dpi);
  download(filename,ext==='zip'?zipSync(files):files[filename],mime[ext]);
}
