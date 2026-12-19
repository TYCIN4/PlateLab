import { boardBounds,conflicts,keyBounds,rotate,round } from './keyboard.js';
import { artwork,placement,unit } from './keycaps.js';

export function translate(k,dx,dy){
  const [x,y]=rotate(dx,dy,-k.rotation_angle);
  k.x=round(k.x+x);k.y=round(k.y+y);
}

export function editorCanvas({get,select,commit,update,chooseLabel}){
  const $=s=>document.querySelector(s);
  const canvas=$('#labCanvas'),art=$('#labArt'),box=$('#labBox');
  const attr=(el,props)=>Object.entries(props).forEach(([name,value])=>el.setAttribute(name,value));
  let scale=1,base=1,tx=0,ty=0,drag,issues=new Set();
  const pressed=name=>$(`[data-cmd="${name}"]`).getAttribute('aria-pressed')==='true';
  const grid=()=>Number($('#labSnap').value);
  function position(){
    attr(art,{transform:`translate(${tx} ${ty}) scale(${scale/unit})`});
    let spacing=scale/4;
    while(spacing<11)spacing*=2;
    attr($('#labGrid'),{width:spacing,height:spacing,x:tx,y:ty});
    $('[data-cmd=fit]').textContent=`${Math.round(scale/base*100)}%`;
  }
  function fit(){
    if(!canvas.clientWidth||!canvas.clientHeight)return;
    const b=boardBounds(get().board.keys);
    const pad=canvas.clientWidth<600?22:64;
    base=scale=Math.max(.001,Math.min(110,(canvas.clientWidth-pad)/(b.w+.4),(canvas.clientHeight-24)/(b.h+.4)));
    tx=(canvas.clientWidth-scale*(b.l+b.r))/2;
    ty=(canvas.clientHeight-scale*(b.t+b.b))/2;
    position();
  }
  function zoom(factor,x=canvas.clientWidth/2,y=canvas.clientHeight/2){
    const next=Math.max(base*.2,Math.min(Math.max(400,base*10),scale*factor));
    tx=x-(x-tx)*next/scale;ty=y-(y-ty)*next/scale;scale=next;position();
  }
  function draw(refit=false){
    const {board,selected}=get(),b=boardBounds(board.keys);
    issues=conflicts(board.keys);
    art.innerHTML=artwork(board,b,selected,issues);
    $('#labCount').textContent=`${board.keys.filter(k=>!k.decal).length} 键`;
    $('#labSize').textContent=`${+b.w.toFixed(3)} × ${+b.h.toFixed(3)} U`;
    $('#labSelected').textContent=`已选 ${selected.size}`;
    $('#labConflicts').hidden=!issues.size;
    $('#labConflicts').textContent=`${issues.size} 键重叠`;
    $('#labEmpty').hidden=!!board.keys.length;
    if(refit)fit();
  }
  function point(e){
    const rect=canvas.getBoundingClientRect();
    return [e.clientX-rect.left,e.clientY-rect.top];
  }
  $('#labConflicts').onclick=()=>select([...issues]);
  canvas.onwheel=e=>{e.preventDefault();zoom(e.deltaY<0?1.15:1/1.15,...point(e));};
  canvas.onpointerdown=e=>{
    if(drag||e.button>1||!e.isPrimary)return;
    canvas.focus({preventScroll:true});
    const target=e.target.closest('[data-cap]'),id=target?Number(target.dataset.cap):null;
    const {board,selected}=get(),multi=e.shiftKey||e.ctrlKey||e.metaKey||pressed('multi');
    const [x,y]=point(e);
    canvas.setPointerCapture(e.pointerId);
    drag={x,y,tx,ty,id,pointer:e.pointerId,previous:[...selected],multi};
    if(e.button===1||pressed('pan'))drag.mode='pan';
    else if(id===null)drag.mode='box';
    else{
      drag.mode='move';
      drag.wasSelected=selected.has(id);
      if(!drag.wasSelected)select(multi?[...selected,id]:[id]);
      drag.starts=[...get().selected].map(i=>({k:board.keys[i],x:board.keys[i].x,y:board.keys[i].y,el:art.querySelector(`[data-cap="${i}"]`)}));
    }
  };
  canvas.onpointermove=e=>{
    if(!drag||e.pointerId!==drag.pointer)return;
    const [x,y]=point(e),dx=x-drag.x,dy=y-drag.y;
    if(!drag.moved&&Math.hypot(dx,dy)<3)return;
    drag.moved=true;
    if(drag.mode==='pan'){
      tx=drag.tx+dx;ty=drag.ty+dy;position();
    }else if(drag.mode==='box'){
      const left=Math.min(x,drag.x),top=Math.min(y,drag.y);
      box.removeAttribute('hidden');
      attr(box,{x:left,y:top,width:Math.abs(dx),height:Math.abs(dy)});
      drag.bounds=[(left-tx)/scale,(top-ty)/scale,(Math.max(x,drag.x)-tx)/scale,(Math.max(y,drag.y)-ty)/scale];
    }else{
      const step=e.altKey?.01:grid();
      const snap=v=>Math.round(v/scale/step)*step;
      for(const start of drag.starts){
        const {k,el}=start;
        k.x=start.x;k.y=start.y;
        translate(k,snap(dx),snap(dy));
        attr(el,{transform:placement(k)});
      }
      update();
    }
  };
  function end(e){
    if(!drag||e.pointerId!==drag.pointer)return;
    const d=drag;drag=null;
    box.setAttribute('hidden','');
    if(d.mode==='box'){
      const ids=d.multi?d.previous:[];
      if(d.bounds){
        const [l,t,r,b]=d.bounds;
        get().board.keys.forEach((k,i)=>{
          const q=keyBounds(k);
          if(q.r>l&&q.l<r&&q.b>t&&q.t<b)ids.push(i);
        });
      }
      select(ids);
    }
    if(d.mode==='move'){
      if(d.moved)commit();
      else if(d.wasSelected)select(d.multi?d.previous.filter(i=>i!==d.id):[d.id]);
    }
  }
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=end;
  canvas.ondblclick=e=>{
    const target=e.target.closest('[data-cap]');
    if(target)chooseLabel(+target.dataset.cap);
    else fit();
  };
  new ResizeObserver(fit).observe(canvas);
  return {draw,fit,zoom,grid,busy:()=>!!drag};
}
