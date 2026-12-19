import { Keyboard, Key } from '@ijprest/kle-serial';
import URLON from 'urlon';
import { presets,readKeyboard } from './layout.js';

export const round=n=>+n.toFixed(8);
export const newBoard=()=>new Keyboard();
export function keycap(props={}) {
  const key=Object.assign(new Key(),{width2:props.width??1,height2:props.height??1},props);
  if(props.color==null)key.color='#ffffff';
  return key;
}

export const templates={
  ...presets,
  ansi60:{label:'ANSI 60% · 61 键'},ansi87:{label:'ANSI TKL · 87 键'},ansi104:{label:'ANSI 104 键'},
  ortho:{label:'正交 4 × 12'},pad:{label:'数字区 · 17 键'}
};
export function template(id) {
  if(templates[id]?.raw)return readKeyboard(templates[id].raw);
  const pad=[['Num','/','*','-'],['7','8','9',{h:2},'+'],['4','5','6'],['1','2','3',{h:2},'Enter'],[{w:2},'0','.']];
  const rows=[
    ['~\n`','!\n1','@\n2','#\n3','$\n4','%\n5','^\n6','&\n7','*\n8','(\n9',')\n0','_\n-','+\n=',{w:2},'Backspace'],
    [{w:1.5},'Tab',...'QWERTYUIOP','{\n[','}\n]',{w:1.5},'|\n\\'],
    [{w:1.75},'Caps Lock',...'ASDFGHJKL',':\n;','"\n\'',{w:2.25},'Enter'],
    [{w:2.25},'Shift',...'ZXCVBNM','<\n,','>\n.','?\n/',{w:2.75},'Shift'],
    ['Ctrl','Win','Alt','Space','Alt','Win','Menu','Ctrl'].flatMap(s=>[{w:s==='Space'?6.25:1.25},s])
  ];
  let data=rows;
  if(id==='ortho')data=[['Esc',...'QWERTYUIOP','Del'],['Tab',...'ASDFGHJKL',';','Enter'],
    ['Shift',...'ZXCVBNM',',','.','/','Shift'],['Ctrl','Win','Alt','Fn','Lower','','','Raise','←','↓','↑','→']];
  if(id==='pad')data=pad;
  if(id==='ansi60')rows[0][0]='Esc';
  if(id==='ansi87'||id==='ansi104'){
    const nav=[[{x:.25},'Ins','Home','PgUp'],[{x:.25},'Del','End','PgDn'],[],[{x:1.25},'↑'],[{x:.25},'←','↓','→']];
    rows[0].unshift({y:.5});
    rows.forEach((r,i)=>{
      r.push(...nav[i]);
      if(id==='ansi104')r.push({x:[.25,.25,3.5,1.25,.25][i]},...pad[i]);
    });
    rows.unshift(['Esc',{x:1},'F1','F2','F3','F4',{x:.5},'F5','F6','F7','F8',{x:.5},'F9','F10','F11','F12',{x:.25},'Prt','Scr','Pause']);
  }
  return readKeyboard(JSON.stringify([{name:templates[id].label},...data]));
}

// KLE has a different storage order for the front and face legends. Use
// compact left/centre modes when possible and the full twelve slots otherwise.
const positions={
  0:[0,6,2,8,9,11,3,5,1,4,7,10],4:[0,6,2,8,10,-1,3,5,1,4,7],7:[4,-1,-1,-1,10]
};
export function orderedKeys(board) {
  return [...board.keys].sort((a,b)=>a.rotation_angle-b.rotation_angle||a.rotation_x-b.rotation_x||
    a.rotation_y-b.rotation_y||a.y-b.y||a.x-b.x);
}
export function keyboardRows(board) {
  const rows=[],meta={},base=new Keyboard().meta;
  for(const [name,value] of Object.entries(board.meta))if(value!==base[name] && value!=null)meta[name]=value;
  if(Object.keys(meta).length)rows.push(meta);
  let row,x=0,y=-1;
  const last={r:0,rx:0,ry:0,a:4,c:'#cccccc',t:'#000000',g:false,p:'',sm:'',sb:'',st:'',f:3,fa:''};
  for(const key of orderedKeys(board)){
    const {rotation_angle:r,rotation_x:rx,rotation_y:ry,width:w,height:h,labels}=key;
    const props={};
    const set=(name,value)=>{if(last[name]!==value)props[name]=last[name]=value;};
    const pivot=rx!==last.rx||ry!==last.ry;
    if(!row||key.y!==y||pivot||last.r!==r){
      row=[];rows.push(row);
      x=rx;y=pivot?ry:y+1;
      set('r',r);set('rx',rx);set('ry',ry);
    }
    const dx=round(key.x-x),dy=round(key.y-y);
    if(dx)props.x=dx;
    if(dy)props.y=dy;
    x=key.x+w;y=key.y;
    const a=labels[9]||labels[11]?0:labels[4]&&labels.every((s,i)=>!s||i===4||i===10)?7:4;
    const order=positions[a],join=values=>values.join('\n').replace(/\n+$/,'');
    set('a',a);set('c',key.color);
    const colors=order.map(i=>i<0?'':key.textColor[i]||'');
    colors[0] ||= key.default.textColor;
    // In KLE the first legend colour also sets the default for the key.
    if(colors[0]!==key.default.textColor)order.forEach((i,j)=>{
      if(labels[i]&&!colors[j])colors[j]=key.default.textColor;
    });
    set('t',join(colors));
    const sizes=order.map(i=>i<0?0:key.textSize[i]||0);
    while(sizes.length&&!sizes.at(-1))sizes.pop();
    if(last.f!==key.default.textSize || (last.fa&&!sizes.length)){
      props.f=last.f=key.default.textSize;last.fa='';
    }
    if(last.fa!==sizes.join(',')){props.fa=sizes;last.fa=sizes.join(',');}
    set('g',key.ghost);set('p',key.profile);
    for(const name of ['sm','sb','st'])set(name,key[name]);
    if(w!==1)props.w=w;
    if(h!==1)props.h=h;
    if(key.width2!==w)props.w2=key.width2;
    if(key.height2!==h)props.h2=key.height2;
    if(key.x2)props.x2=key.x2;
    if(key.y2)props.y2=key.y2;
    if(key.nub)props.n=true;
    if(key.stepped)props.l=true;
    if(key.decal)props.d=true;
    if(Object.keys(props).length)row.push(props);
    row.push(join(order.map(i=>labels[i]||'')));
  }
  return rows;
}
export const rawText=board=>keyboardRows(board).map(r=>JSON.stringify(r)).join(',\n');

// KLE uses the URLON 2 object marker and escapes extra delimiters in strings.
// Keep the codec in charge of nesting, URI encoding and primitive values.
export function permalink(board){
  let string=false;
  const code=URLON.stringify(keyboardRows(board)).replace(/\/.|[&;=:@_$]/g,token=>{
    if(token==='&'||token===';')string=false;
    if(string&&['=',':','@','_'].includes(token))return '/'+token;
    if(token==='=')string=true;
    return !string&&token==='$'?'_':token;
  });
  return 'https://www.keyboard-layout-editor.com/##'+code;
}
export async function linkedLayout(value,signal){
  const link=value.trim();
  if(link.length>1500000)throw Error('配列链接过长');
  const inline=link.match(/^https?:\/\/(?:www\.)?keyboard-layout-editor\.com\/##(@.*)$/i);
  if(inline){
    try{
      const data=URLON.parse(inline[1].replace(/\/.|_/g,token=>token==='_'?'$':token));
      return JSON.stringify(data);
    }catch{throw Error('KLE 永久链接格式有误');}
  }
  const id=gistId(link);
  const response=await fetch(`https://api.github.com/gists/${id}`,{signal,credentials:'omit',referrerPolicy:'no-referrer'});
  if(!response.ok)throw Error(`无法读取配列 (${response.status})，请检查链接或导入 JSON 文件`);
  const files=Object.values((await response.json()).files??{});
  const file=files.find(f=>/\.kbd\.json$/i.test(f.filename))??files.find(f=>/\.json$/i.test(f.filename));
  if(!file?.content||file.truncated)throw Error('链接中没有可用的 KLE JSON 文件');
  return file.content;
}
// Never request the address pasted by the user. Only accept the ID part
// of a KLE/GitHub Gist link and read its JSON via GitHub's public API.
export function gistId(value){
  const match=value.trim().match(/^(?:https?:\/\/(?:(?:www\.)?keyboard-layout-editor\.com\/#\/gists\/|gist\.github\.com\/(?:[\w-]+\/)?))?([a-f0-9]{20,40})(?=$|[/?#%\s\u4e00-\u9fff])/i);
  if(!match)throw Error('请输入 KLE 配列链接或 GitHub Gist 链接');
  return match[1];
}

export function rotate(x,y,angle){
  const a=angle*Math.PI/180;
  return [x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a)];
}
export function corners(k,secondary=false){
  const {x,y,rotation_x:rx,rotation_y:ry,rotation_angle:a}=k;
  const [u,v,w,h]=secondary?[k.x2,k.y2,k.width2,k.height2]:[0,0,k.width,k.height];
  return [[u,v],[u+w,v],[u+w,v+h],[u,v+h]].map(([dx,dy])=>{
    const [tx,ty]=rotate(x+dx-rx,y+dy-ry,a);
    return [tx+rx,ty+ry];
  });
}
export const extraShape=k=>k.x2!==0||k.y2!==0||k.width2!==k.width||k.height2!==k.height;
export function bounds(points){
  const x=points.map(p=>p[0]),y=points.map(p=>p[1]);
  const l=Math.min(...x),t=Math.min(...y),r=Math.max(...x),b=Math.max(...y);
  return {l,t,r,b,w:r-l,h:b-t};
}
export const keyBounds=k=>bounds(extraShape(k)?[...corners(k),...corners(k,true)]:corners(k));
export function boardBounds(keys){
  return keys.length?bounds(keys.flatMap(k=>{
    const {l,t,r,b}=keyBounds(k);
    return [[l,t],[r,b]];
  })):bounds([[0,0],[15,5]]);
}

// Test both separating axes of each rotated rectangle, including ISO keys.
function intersects(a,b){
  for(const rect of [a,b])for(let i=0;i<2;i++){
    const dx=rect[i+1][0]-rect[i][0],dy=rect[i+1][1]-rect[i][1];
    const project=([x,y])=>x*dx+y*dy;
    const p=a.map(project),q=b.map(project);
    if(Math.min(...p)>=Math.max(...q)-1e-7||Math.min(...q)>=Math.max(...p)-1e-7)return false;
  }
  return true;
}
export function conflicts(keys){
  const bad=new Set();
  const boxes=keys.flatMap((k,i)=>k.decal?[]:(extraShape(k)?[false,true]:[false]).map(second=>{
    const p=corners(k,second);
    return {...bounds(p),p,i};
  })).sort((a,b)=>a.l-b.l);
  for(const [i,a] of boxes.entries())for(let j=i+1;j<boxes.length&&boxes[j].l<a.r-1e-7;j++){
    const b=boxes[j];
    if(a.i!==b.i&&b.b>a.t+1e-7&&b.t<a.b-1e-7&&intersects(a.p,b.p)){
      bad.add(a.i);bad.add(b.i);
    }
  }
  return bad;
}
