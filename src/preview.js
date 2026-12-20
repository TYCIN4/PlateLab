import { icon,esc,shapes } from './controls.js';
import { f,areaCut,defaultArea } from './geometry.js';
import { svgElement } from './export.js';

const $=s=>document.querySelector(s);
const stage=$('#stage'), canvas=$('#canvas');
const pickTools=new Set(['origin','power','magnet','controller','notch']);
const aim=$('#aim');
const coord=(v)=>Number(v.toFixed(4));
const xy=(x,y)=>`X ${x.toFixed(2)}   Y ${y.toFixed(2)} mm`;
const clamp=(n,min,max)=>Math.min(Math.max(n,min),max);
const attr=(el,props)=>Object.entries(props).forEach(([k,v])=>el.setAttribute(k,v));
const labelFont="'Segoe UI Variable Text','Segoe UI','Microsoft YaHei UI','PingFang SC',sans-serif";
const metrics=document.createElement('canvas').getContext('2d');
metrics.font=`600 100px ${labelFont}`;
function keyLabel(k,cfg,w,h) {
  const size=Math.min(4.2,cfg.pitchX*.28,cfg.pitchY*.28);
  const width=Math.min(w-2,k.stab && !k.vertical?w-5:cfg.holeW-1);
  const fits=text=>metrics.measureText(text).width*size/100<=width;
  const name=k.name.trim().replace(/（([^（）]+)）/g,'($1)');
  let lines=[name];
  if(!fits(name)){
    const words=name.split(/\s+/);
    if(words.length===2 && h>=size*2.5 && words.every(fits))lines=words;
    else {
      const chars=Array.from(name).slice(0,24);
      while(chars.length && !fits(chars.join('')+'…'))chars.pop();
      lines=[chars.join('')+'…'];
    }
  }
  return `<text text-anchor="middle" dominant-baseline="central" font-family="${labelFont}" font-size="${size}">`+
    lines.map((s,i)=>`<tspan x="0" y="${size*1.12*(i-(lines.length-1)/2)}">${esc(s)}</tspan>`).join('')+'</text>';
}

export function preview({select,place,position:pick,model}) {
  let g,cfg,selected,transform,tool='select',drag,points=[],zoom=1,dx=0,dy=0;
  const show={grid:true,dims:true,labels:false};
  let warningFadeTimer,warningHideTimer,warningKey='';
  function renderWarnings() {
    const box=$('#warnings');
    const notice=g.warnings.find(warning=>warning.startsWith('板边薄壁已消除 '));
    const persistent=g.warnings.filter(warning=>!warning.startsWith('板边薄壁已消除 '));
    const visible=persistent[0]??notice;
    const key=`${persistent.join('\n')}\0${notice??''}`;
    if(key===warningKey)return;
    warningKey=key;
    clearTimeout(warningFadeTimer);
    clearTimeout(warningHideTimer);
    box.classList.remove('fading');
    box.hidden=!visible;
    if(!visible){box.title='';return;}
    box.innerHTML=`${icon('warning')}${esc(visible)}`;
    box.title=g.warnings.join('；');
    if(!persistent.length && notice){
      warningFadeTimer=setTimeout(()=>{
        box.classList.add('fading');
        warningHideTimer=setTimeout(()=>{
          box.hidden=true;
          box.classList.remove('fading');
        },560);
      },2400);
    }
  }
  function crosshair(p) {
    const visible=!!p && pickTools.has(tool) && !drag?.move;
    stage.classList.toggle('aiming',visible);
    aim.toggleAttribute('hidden',!visible);
    if(!visible)return;
    const {tx,ty,scale,width,height}=transform;
    const x=tx+p.mx*scale,y=ty+p.my*scale;
    attr(aim,{transform:`translate(${x} ${y})`});
    attr(aim.firstElementChild,{d:`M${-x} 0H${width-x}M0 ${-y}V${height-y}`});
  }
  function position() {
    crosshair();
    if(model.mode)return;
    const {w,h}=g,bounds=g.bounds??{l:0,t:0,r:w,b:h};
    const width=stage.clientWidth, height=stage.clientHeight, small=width<650;
    const spaceX=small?68:Math.max(114,width*.127);
    const spaceY=small?138:204;
    const spanW=bounds.r-bounds.l,spanH=bounds.b-bounds.t;
    const scale=Math.max(.00001,Math.min(Math.max(50,width-spaceX)/spanW,Math.max(40,height-spaceY)/spanH))*zoom;
    const tx=(width-spanW*scale)/2-bounds.l*scale+dx;
    const ty=(height-spanH*scale)/2-bounds.t*scale+dy+(show.dims?5:0);
    transform={scale,tx,ty,width,height,small};
    attr(canvas,{viewBox:`0 0 ${width} ${height}`});
    attr($('#art'),{transform:`translate(${tx} ${ty}) scale(${scale})`});
    const interval=scale*5*2**Math.ceil(Math.log2(12/(scale*5)));
    for(const [name,mult] of [['fine',1],['major',5]]) {
      const step=interval*mult;
      attr($('#'+name),{width:step,height:step,x:tx,y:ty});
      attr($('#'+name+'Line'),{d:`M${step} .5H.5V${step}`});
    }
    $('#grid').style.display=show.grid?'':'none';
    $('#scale').textContent=`${Math.round(zoom*100)}%`;
    $('#tooltip').hidden=true;
    const W=spanW*scale,H=spanH*scale;
    const left=tx+bounds.l*scale,top=ty+bounds.t*scale;
    const dimOffset=small?19:33, textSize=small?10:12;
    const ww=`${coord(spanW)} mm`,hh=`${coord(spanH)} mm`,gap=small?3:6;
    const dim=(x,y,len,text,angle)=>`<g transform="translate(${x} ${y}) rotate(${angle})">
      <path stroke="var(--dim)" fill="none" stroke-width="1" d="M0 ${-gap}V${-dimOffset-6}M${len} ${-gap}V${-dimOffset-6}M0 ${-dimOffset}H${len}"/>
      <g transform="translate(0 ${-dimOffset})" fill="var(--dim)">
        <path d="M0 0l6 -2.5v5Z M${len} 0l-6 -2.5v5Z"/>
        <g transform="translate(${len/2} 0)"><rect fill="var(--canvas)" x="${-textSize*3.9}" y="-9" width="${textSize*7.8}" height="18" rx="2"/>
        <text text-anchor="middle" fill="var(--dimtext)" font-size="${textSize}" y="${textSize*.33}">${text}</text></g>
      </g></g>`;
    const ox=tx+g.origin[0]*scale,oy=ty+g.origin[1]*scale;
    let marks='';
    if(show.dims) {
      if(W>textSize*8) marks+=dim(left,top,W,ww,0);
      if(H>textSize*8) marks+=dim(left,top+H,H,hh,-90);
      marks+=`<g transform="translate(${ox} ${oy})"><circle r="3.2" fill="var(--canvas)" stroke="var(--active)" stroke-width="1.4"/>
        <path d="M-7 0H7M0 -7V7" stroke="var(--active)" stroke-width="1.3"/></g>`;
    }
    $('#marks').innerHTML=marks;
    measure();
  }
  function render(data,settings,id) {
    g=data;cfg=settings;selected=id;
    const art=[];
    if(g.frame) art.push(svgElement(g.frame,0,0,'class="frame"'));
    for(const c of g.cuts) {
      if(c.kind==='custom')continue;
      const cls=c.kind==='outline'?'outline-shape':`cut ${c.kind}${c.withStab?' with-stab':''}`;
      art.push(svgElement(c,0,0,`class="${cls}${g.automaticCollisions.has(c.id)?' issue':''}" data-id="${c.id}"`));
    }
    const base=g.layer==='base';
    if(!base) for(const k of g.keys) {
      if(k.omitted)continue;
      const w=k.w*cfg.pitchX,h=k.h*cfg.pitchY;
      art.push(`<g transform="translate(${f(k.cx)} ${f(k.cy)}) rotate(${k.angle})">`);
      if(show.labels) art.push(keyLabel(k,cfg,w,h));
      else if(k.open && g.layer==='plate') art.push('<path class="center" d="M-1.2 0H1.2M0 -1.2V1.2"/>');
      art.push(`<rect class="hit ${selected===k.id?'active':''} ${!k.open?'off':''}" data-key="${k.id}" x="${-w/2}" y="${-h/2}" width="${w}" height="${h}" rx="1"/></g>`);
    }
    const separate=new Set(g.cuts.filter(c=>c.kind==='custom').map(c=>c.areaIndex));
    g.areas.forEach((a,i)=>{
      const c=areaCut(a,i);
      // A merged slot remains draggable without drawing a second cutting line.
      const state=selected===-1-i?' active':separate.has(i)?'':' merged';
      art.push(svgElement(c,0,0,`class="cut custom${state}" data-area="${i}"`));
    });
    $('#art').innerHTML=art.join('');
    const {l,t,r,b}=g.bounds??{l:0,t:0,r:g.w,b:g.h};
    $('#size').innerHTML=`${icon('frame')}${coord(r-l)} × ${coord(b-t)} mm`;
    $('#keys').innerHTML=`${icon('keyboard')}${g.keys.filter(k=>k.open).length} 键`;
    const stabs=g.layer==='foam' || (g.layer==='pad' && g.frame && cfg.padStab) ? g.keys.filter(k=>k.stab).length :
      g.cuts.filter(c=>c.kind==='stab').length/2+g.cuts.filter(c=>c.kind==='joined').length;
    $('#stabs').innerHTML=`${icon('stab')}${stabs} 组卫星轴`;
    if(base){
      $('#keys').innerHTML=`${icon('areas')}${g.areas.length} 个自定义槽`;
      $('#stabs').innerHTML=`${icon('magnet')}磁吸接口${cfg.magnet?'已开启':'已关闭'}`;
    }
    renderWarnings();
    const legends=[];
    if(g.frame) legends.push('<span class="frame-legend"><i class="board"></i>板框</span>');
    if(!base && (g.layer!=='pcb' || g.cuts.some(c=>c.kind==='pcbslot')))
      legends.push(`<span><i></i>${({plate:'轴孔',pcb:'方形轴槽',socket:'轴座孔',foam:'避让孔',pad:'轴脚孔'})[g.layer]}</span>`);
    if(g.cuts.some(c=>c.kind==='magnet'))legends.push('<span><i></i>磁吸接口</span>');
    if(g.cuts.some(c=>c.kind==='controller'))legends.push('<span><i></i>主控模块</span>');
    if(g.cuts.some(c=>c.kind==='contact'))legends.push('<span><i class="contact"></i>旋风轴触点</span>');
    if(g.areas.length)legends.push('<span><i class="custom"></i>自定义槽</span>');
    if(stabs) legends.push('<span><i class="stab"></i>卫星轴</span>');
    const slots=g.cuts.some(c=>c.kind==='slot'),pcbRails=g.cuts.some(c=>c.kind==='pcbrail');
    const power=g.cuts.some(c=>c.kind==='power');
    if(pcbRails)legends.push('<span><i class="slot"></i>联排槽</span>');
    if(slots||power)legends.push(`<span><i class="slot"></i>${power?(slots?'开槽':'开关键槽'):'弹性槽'}</span>`);
    $('#legend').innerHTML=legends.join('');
    coordDisplay();
    position();
  }
  function coordDisplay(x=0,y=0){
    $('#coords').innerHTML=icon('crosshair')+(g?.openings.some(o=>o.kind===tool)?'CAD '+xy(x,-y):xy(x,y));
  }
  function setTool(name) {
    crosshair();
    tool=name;stage.dataset.tool=name;points=[];$('#measure').innerHTML='';
    coordDisplay();
    document.querySelectorAll('button[data-tool]').forEach(el=>attr(el,{'aria-pressed':el.dataset.tool===name}));
    syncToolButtons();
    $('#tooltip').hidden=true;
  }
  function syncToolButtons() {
    if(pickTools.has(tool) && !$(`.rows:not([hidden]) [data-pick="${tool}"]`))return setTool('select');
    document.querySelectorAll('[data-shape],[data-pick]').forEach(el=>attr(el,{'aria-pressed':(el.dataset.shape??el.dataset.pick)===tool}));
  }
  function zoomTo(value,point) {
    const {width,height}=transform, z=clamp(value,.12,20);
    const x=point?point.x-width/2:0,y=point?point.y-height/2-(show.dims?5:0):0;
    dx=x-(x-dx)*z/zoom;dy=y-(y-dy)*z/zoom;zoom=z;
    position();
  }
  function fit() {
    if(model.mode){model.fit();return;}
    zoom=1;dx=dy=0;points=[];
    if(g)position();
  }
  function eventPoint(e) {
    const rect=canvas.getBoundingClientRect(), {scale,tx,ty}=transform;
    const x=e.clientX-rect.left, y=e.clientY-rect.top;
    const el=e.target.closest('[data-key]');
    const key=el?g.keys[Number(el.dataset.key)]:null;
    let mx=(x-tx)/scale,my=(y-ty)/scale;
    if(tool==='ruler' || pickTools.has(tool)) {
      const snaps=[[0,0],[g.w,0],[0,g.h],[g.w,g.h],[g.w/2,g.h/2]];
      if(key)snaps.push([key.cx,key.cy]);
      let dist=7;
      for(const [a,b] of snaps) {
        const d=Math.hypot(x-tx-a*scale,y-ty-b*scale);
        if(d<dist){mx=a;my=b;dist=d;}
      }
    }
    const area=e.target.closest('[data-area]');
    return {x,y,mx,my,key,index:area?Number(area.dataset.area):null};
  }
  function draft(p) {
    const round=n=>Math.round(n*100)/100;
    if(drag?.editing) {
      const a=g.areas[drag.index];
      return {...a,areaX:round(a.areaX+p.mx-drag.mx),areaY:round(a.areaY+p.my-drag.my)};
    }
    if(!drag?.moved)return defaultArea(tool,round(p.mx),round(p.my));
    const circle=tool==='circle';
    const w=Math.max(.1,round(Math.abs(p.mx-drag.mx)));
    const h=Math.max(.1,round(Math.abs(p.my-drag.my)));
    const size=circle?Math.max(w,h):w;
    return {...defaultArea(tool,round((drag.mx+p.mx)/2),round((drag.my+p.my)/2)),
      areaW:size,areaH:circle?size:h,areaR:Math.min(1,size/2,h/2)};
  }
  function ghost(p) {
    const {scale,tx,ty}=transform;
    $('#measure').innerHTML=svgElement(areaCut(draft(p),0),0,0,`class="ghost" transform="translate(${tx} ${ty}) scale(${scale})"`);
  }
  function measure(cursor) {
    const node=$('#measure');
    if(!points.length){node.innerHTML='';return;}
    const {scale,tx,ty}=transform;
    const a=points[0], b=points[1]??cursor??a;
    const x=tx+a.mx*scale,y=ty+a.my*scale,x2=tx+b.mx*scale,y2=ty+b.my*scale;
    const dist=Math.hypot(a.mx-b.mx,a.my-b.my);
    node.innerHTML=`<g stroke="var(--stab)" stroke-width="1.5" fill="var(--stab)">
      <path d="M${x} ${y}L${x2} ${y2}" stroke-dasharray="5 2"/><circle cx="${x}" cy="${y}" r="3"/><circle cx="${x2}" cy="${y2}" r="3"/></g>
      <g transform="translate(${(x+x2)/2} ${(y+y2)/2-18})"><rect x="-49" y="-12" width="98" height="24" rx="4" fill="var(--ui)"/>
      <text text-anchor="middle" y="4" fill="var(--stab)">${f(dist)} mm</text></g>`;
  }
  canvas.onpointerdown=e=>{
    if(e.button>1 || drag)return;
    const p=eventPoint(e);
    drag={...p,id:e.pointerId,dx,dy,move:tool==='pan'||e.button===1,editing:tool==='select' && p.index!==null};
    if(pickTools.has(tool))crosshair(p);
    canvas.setPointerCapture(e.pointerId);
    if(drag.move)stage.classList.add('panning');
    $('#tooltip').hidden=true;
  };
  canvas.onpointermove=e=>{
    const p=eventPoint(e);
    if(pickTools.has(tool))crosshair(drag??p);
    coordDisplay(p.mx-g.origin[0],p.my-g.origin[1]);
    if(drag) {
      if(e.pointerId!==drag.id)return;
      if(!drag.move && (drag.editing||Object.hasOwn(shapes,tool))){
        if(Math.hypot(p.x-drag.x,p.y-drag.y)>3)drag.moved=true;
        if(drag.moved)ghost(p);
        return;
      }
      if(drag.move || Math.hypot(p.x-drag.x,p.y-drag.y)>4) {
        stage.classList.add('panning');
        drag.move=true;dx=drag.dx+p.x-drag.x;dy=drag.dy+p.y-drag.y;position();
      }
    } else if(Object.hasOwn(shapes,tool))ghost(p);
    else if(tool==='ruler')measure(p);
    else {
      const tip=$('#tooltip');
      tip.hidden=tool!=='select' || !p.key || e.pointerType==='touch';
      if(!tip.hidden) {
        const k=p.key;
        tip.textContent=`${k.title}  ·  ${k.w} × ${k.h} U${k.stab?'  ·  '+k.stab+' mm':''}`;
        tip.style.left=Math.min(p.x+14,stage.clientWidth-tip.offsetWidth-6)+'px';
        tip.style.top=Math.max(6,p.y-38)+'px';
      }
    }
  };
  function stop() {
    drag=null;stage.classList.remove('panning');
    if($('#measure .ghost'))$('#measure').innerHTML='';
  }
  canvas.onpointercancel=()=>{stop();crosshair();};
  canvas.onlostpointercapture=stop;
  canvas.onpointerup=e=>{
    if(!drag || drag.id!==e.pointerId)return;
    const p=drag;
    const area=!p.move && (Object.hasOwn(shapes,tool)||p.editing && p.moved)?draft(eventPoint(e)):null;
    stop();
    if(p.move)return;
    if(area)place(area,p.editing?p.index:undefined);
    else if(p.editing)select(-1-p.index);
    else if(pickTools.has(tool)) {
      const name=tool;setTool('select');pick(name,f(p.mx),f(p.my));
    }
    else if(tool==='ruler') {if(points.length===2)points=[];points.push(p);measure();}
    else select(p.key?.id??null);
  };
  canvas.onpointerleave=()=>{crosshair();$('#tooltip').hidden=true;coordDisplay();if(!drag && $('#measure .ghost'))$('#measure').innerHTML='';};
  canvas.addEventListener('wheel',e=>{
    e.preventDefault();
    zoomTo(zoom*(e.deltaY<0?1.12:1/1.12),eventPoint(e));
    if(pickTools.has(tool))crosshair(eventPoint(e));
  },{passive:false});
  document.querySelectorAll('button[data-tool]').forEach(el=>el.onclick=()=>{
    select(null);setTool(el.dataset.tool);
  });
  document.querySelectorAll('button[data-show]').forEach(el=>{
    const name=el.dataset.show;
    attr(el,{'aria-pressed':show[name]});
    el.onclick=()=>{
      show[name]=!show[name];attr(el,{'aria-pressed':show[name]});render(g,cfg,selected);
    };
  });
  $('#theme').onclick=()=>{
    const light=$('article').classList.toggle('light');
    $('#theme').innerHTML=icon(light?'moon':'sun');
  };
  $('#fullscreen').onclick=()=>{
    const full=document.body.classList.toggle('focus');
    $('#fullscreen').innerHTML=icon(full?'restore':'full');
    $('#fullscreen').title=full?'退出最大化':'最大化预览';
    $('#fullscreen').setAttribute('aria-label',$('#fullscreen').title);
    fit();
  };
  $('#in').onclick=()=>model.mode?model.zoom(1.2):zoomTo(zoom*1.2);
  $('#out').onclick=()=>model.mode?model.zoom(1/1.2):zoomTo(zoom/1.2);
  $('#scale').onclick=$('#fit').onclick=fit;
  setTool(tool);
  new ResizeObserver(()=>{if(model.mode)model.resize();else if(g)position();}).observe(stage);
  return {render,fit,setTool,syncToolButtons};
}
