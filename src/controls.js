import {
  FolderOpen, Save, Download, Undo2, Redo2, Keyboard, RotateCcw, Maximize2, Minimize2,
  MousePointer2, Hand, Ruler, Grid2X2, MoveHorizontal, Type, Sun, Moon, Minus, Plus,
  Crosshair, X, SquareDashed, SquareDot, Layers, Component, PanelsTopLeft,
  ChevronDown, CheckCircle2, CircleAlert, Settings2, Link2, Unlink2, ArrowUp, ArrowDown,
  FlipVertical2, FileCode2, Focus, RectangleHorizontal, SlidersHorizontal, TriangleAlert,
  Check, FileArchive, SquareStack, Box, BetweenHorizontalStart, AlignHorizontalSpaceAround,
  Layers2, Magnet, Circle, Pill, Shapes, Trash2, Copy, Eye, EyeOff, FileOutput, Pencil, ChevronLeft, ChevronRight,
  Cloud, RefreshCw, LogOut, Github, CircuitBoard,
  ArrowLeft, ArrowRight, ClipboardPaste, Scissors, CopyPlus, SquareMousePointer, Paintbrush, ChartColumn,
  ArrowRightToLine, SquarePlus, WandSparkles, AlignStartVertical, AlignEndVertical, AlignStartHorizontal,
  AlignEndHorizontal, AlignCenterVertical, AlignCenterHorizontal, AlignHorizontalSpaceBetween, AlignVerticalSpaceBetween
} from 'lucide';
import { layers,modelLayers,autoPitch,spacePitchFields,f,undersideKeys } from './geometry.js';

const icons={folder:FolderOpen,save:Save,download:Download,undo:Undo2,redo:Redo2,keyboard:Keyboard,
  reset:RotateCcw,expand:Maximize2,shrink:Minimize2,pointer:MousePointer2,hand:Hand,ruler:Ruler,
  grid:Grid2X2,dimension:MoveHorizontal,type:Type,sun:Sun,moon:Moon,minus:Minus,plus:Plus,
  fit:Focus,full:Maximize2,restore:Minimize2,crosshair:Crosshair,close:X,frame:SquareDashed,
  plate:PanelsTopLeft,pcb:CircuitBoard,socket:Component,foam:Layers,pad:SquareStack,down:ChevronDown,
  ok:CheckCircle2,error:CircleAlert,settings:Settings2,link:Link2,unlink:Unlink2,upArrow:ArrowUp,
  downArrow:ArrowDown,flip:FlipVertical2,code:FileCode2,origin:Crosshair,switch:SquareDot,
  hole:RectangleHorizontal,tune:SlidersHorizontal,warning:TriangleAlert,check:Check,zip:FileArchive,
  box:Box,target:Focus,measure:BetweenHorizontalStart,stab:AlignHorizontalSpaceAround,
  base:Layers2,magnet:Magnet,circle:Circle,slot:Pill,rect:RectangleHorizontal,areas:Shapes,ears:Shapes,delete:Trash2,copy:Copy,
  eye:Eye,eyeOff:EyeOff,fileOutput:FileOutput,rename:Pencil,prev:ChevronLeft,next:ChevronRight,
  back:ArrowLeft,forward:ArrowRight,paste:ClipboardPaste,cut:Scissors,duplicate:CopyPlus,selectAll:SquareMousePointer,
  paint:Paintbrush,chart:ChartColumn,apply:ArrowRightToLine,add:SquarePlus,magic:WandSparkles,
  cloud:Cloud,sync:RefreshCw,logout:LogOut,github:Github,
  left:AlignStartVertical,right:AlignEndVertical,top:AlignStartHorizontal,bottom:AlignEndHorizontal,
  midX:AlignCenterVertical,midY:AlignCenterHorizontal,spaceX:AlignHorizontalSpaceBetween,spaceY:AlignVerticalSpaceBetween};
export function icon(name) {
  const body=icons[name][2].map(([tag,attrs])=>
    `<${tag} ${Object.entries(attrs).map(([k,v])=>`${k}="${v}"`).join(' ')}/>`).join('');
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
}
export const esc=text=>String(text).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function openingLimits(key) {
  return {[key+'W']:[.1,500,.1],[key+'H']:[.1,500,.1],[key+'R']:[0,250,.05],[key+'Angle']:[-360,360,1],
    [key+'X']:[-50000,50000,.01],[key+'Y']:[-50000,50000,.01]};
}
export const limits={
  ...Object.fromEntries(Object.keys(modelLayers).map(layer=>[layer+'Thickness',[.05,30,.05]])),
  modelGap:[0,100,1],
  pitchX:[10,60,0.05],pitchY:[10,60,0.05],holeW:[3,40,0.1],holeH:[3,40,0.1],
  radius:[0,20,0.1],dogboneR:[.1,.8,.05],slot:[0.1,3,0.1],slotWeb:[.8,6,.1],stabPitch:[16,180,0.1],
  spacePitch:[16,180,.05],space7Pitch:[16,180,.05],
  edgeL:[-5,250,0.5],edgeR:[-5,250,0.5],edgeT:[-5,250,0.5],edgeB:[-5,250,0.5],
  corner:[0,150,0.5],ox:[-10000,10000,0.1],oy:[-10000,10000,0.1],
  socketW:[1,35,0.1],socketH:[1,35,0.1],socketX:[-20,20,0.05],socketY:[-20,20,0.05],
  socketR:[0,10,0.1],foamW:[1,40,0.1],foamH:[1,40,0.1],foamR:[0,15,0.1],minWall:[0.1,10,0.1],
  padSize:[13.5,30,0.1],centerD:[1,8,0.1],pinD:[0.5,6,0.1],legD:[0.5,5,0.1],
  contactD:[.1,6,.05],contactWall:[.1,3,.05],contactPitch:[.1,20,.05],contactY1:[-10,10,.05],contactY2:[-10,10,.05],
  ledW:[1.5,10,0.05],ledH:[1.5,10,0.05],ledX:[-10,10,0.01],ledY:[-10,10,0.01],ledGap:[0,1,0.05],ledR:[0,5,.05],
  socketGap:[0,1.5,.05],stemD:[4,9,.1],
  notchDepth:[.1,500,.1],notchH:[.1,500,.1],notchY:[-50000,50000,.1],notchR:[0,100,.1],
  cornerNotchW:[.1,500,.05],cornerNotchH:[.1,500,.05],cornerNotchR:[0,100,.05],
  powerW:[.1,150,.1],powerH:[.1,150,.1],powerR:[0,75,.05],powerX:[-50000,50000,.1],powerY:[-50000,50000,.1],
  ...Object.assign({},...Object.values(undersideKeys).flatMap(keys=>Object.values(keys).map(openingLimits))),
  areaX:[-50000,50000,.1],areaY:[-50000,50000,.1],areaW:[.1,2000,.1],areaH:[.1,2000,.1],
  areaR:[0,1000,.1],areaAngle:[-360,360,1],areaWall:[.1,20,.1],areaEdgeWall:[.1,20,.1],areaEdgeR:[.1,20,.1],
  earCount:[1,8,1],earSpacing:[0,1000,.1],earDepth:[3.8,20,.1],earWidth:[3,60,.1],earHeight:[1,30,.1],
  pcbEarCount:[1,8,1],pcbEarSpacing:[0,1000,.1],pcbEarDepth:[3.8,20,.1],
  pcbEarWidth:[3,60,.1],pcbEarHeight:[1,30,.1],
  pcbSlotSize:[4,30,.1],pcbSlotWidth:[.4,3,.1],pcbSlotWeb:[.1,6,.1]
};
export const options={
  origin:{tl:'板框左上角',tr:'板框右上角',center:'板框中心',bl:'板框左下角',br:'板框右下角',custom:'自定义坐标'},
  socketModel:{'CPG151101S11-16':'CPG151101S11-16',custom:'自定义矩形'},padType:{sheet:'整板',single:'独立单键'},
  earStyle:{none:'无耳朵',gasket:'Crush80硅胶球',t:'T 型耳'},
  earSides:{topBottom:'上下两边',all:'四边'},
  earPlacement:{auto:'均匀布置',custom:'自定义位置'},
  stabProfile:{
    dwg:'公差宽松版',
    gateron:'佳达隆 KS-51 官方版',
    cherry2000:'Cherry MX 2000 英制版',
    cherry2006:'Cherry MX 2006 公制版',
    ttc35:'TTC ≤3.5 mm',
    ttc40:'TTC 金粉 3.6–4 mm',
    kailh:'凯华 MX 风格'
  },
  slotMode:{dwg:'联排槽',vertical:'键间竖槽',horizontal:'部分连续横槽'}
};
const profilePitch={dwg:23.8,gateron:23.8,cherry2000:23.876,cherry2006:23.8,ttc35:23.8,ttc40:23.8,kailh:23.8};
const profileNotes={
  dwg:'外形接近 Cherry MX 2006 公制版，连通槽宽 4.6 mm',
  gateron:'佳达隆 KS-51 钢板卫星轴，连通槽宽按图比例估算为 5.2 mm',
  cherry2000:'Cherry MX 2000 英制开孔，2U 中心距自动设为 23.876 mm；关键直边与实测轮廓一致',
  cherry2006:'Cherry MX 2006 公制开孔，2U 中心距自动设为 23.8 mm',
  ttc35:'TTC 官网未公开定位板开孔图；暂按 Cherry MX 2006 公制 MX 兼容基准，投产前用实物或供应商 2D 图核对',
  ttc40:'TTC Golden Pink（金粉）适配 3.6～4 mm 键程；官网未公开开孔图，暂按 Cherry MX 2006 公制兼容基准',
  kailh:'凯华官网未公开普通 MX 钢板卫星轴开孔图；暂按 Cherry MX 2006 公制基准，投产前需实测'
};
export const pairs={lockPitch:['pitchX','pitchY'],lockHole:['holeW','holeH'],lockEdge:['edgeL','edgeR','edgeT','edgeB']};
export function setValue(cfg,key,value) {
  if(key==='stabProfile' && profilePitch[value])cfg.stabPitch=profilePitch[value];
  if(key==='slotMode') {
    cfg.flex=value!=='none';
    if(!cfg.flex)return;
  }
  cfg[key]=value;
  for (const [lock,props] of Object.entries(pairs)) {
    if (cfg[lock] && (key===lock || props.includes(key))) {
      props.forEach(p=>cfg[p]=key===lock?cfg[props[0]]:value);
    }
  }
}
const pickLabels={origin:'图纸原点',notch:'缺口中心 Y',power:'开关键槽',magnet:'磁吸接口',controller:'主控模块缺口'};
function pick(name) {
  const label=`在画布定位${pickLabels[name]}`;
  return `<button data-pick="${name}" title="${label}" aria-label="${label}" aria-pressed="false">${icon('origin')}</button>`;
}
const row=(text,body,tip='',picker='')=>`<div class="row"><span ${tip?`title="${tip}"`:''}>${text}</span>${picker?pick(picker):''}<div class="field">${body}</div></div>`;
const num=(cfg,key,label,prefix='',suffix='',stepper=false)=>{
  const [min,max,step]=limits[key] ?? limits.stabPitch;
  const stepButton=(delta,name)=>`<button data-step="${delta}" title="${name}${label}">${icon(delta<0?'minus':'plus')}</button>`;
  return `<div class="number">${stepper?stepButton(-1,'减小'):''}<span>${prefix}</span>
    <input type="number" aria-label="${label}" value="${cfg[key]}" data-cfg="${key}" min="${min}" max="${max}" step="${step}">
    <span>${suffix}</span>${stepper?stepButton(1,'增大'):''}</div>`;
};
const numberRow=(cfg,key,name,tip='',picker='')=>row(name,num(cfg,key,name,'','mm',true),tip,picker);
const countRow=(cfg,key,name,tip='')=>row(name,num(cfg,key,name,'','',true),tip);
const textRow=(cfg,key,name,placeholder,tip='')=>row(name,
  `<div class="number"><input type="text" aria-label="${name}" value="${esc(cfg[key]??'')}" data-cfg="${key}" placeholder="${placeholder}"></div>`,tip);
const angleRow=(cfg,key)=>row('旋转角度',num(cfg,key,'旋转角度','','°',true));
const pair=(cfg,name,a,b,lock,p1='X',p2='Y',tip='',picker='')=>row(name,num(cfg,a,name+p1,p1)+
  (lock?`<button class="chain ${cfg[lock]?'on':''}" data-toggle="${lock}" title="${cfg[lock]?'解除联动':'同步尺寸'}">${icon(cfg[lock]?'link':'unlink')}</button>`:
  '<span class="pairgap"></span>')+num(cfg,b,name+p2,p2),tip,picker);
const toggle=(prop,checked,title)=>`<button aria-label="${title}" role="switch" aria-checked="${!!checked}" class="toggle" data-toggle="${prop}"></button>`;
const select=(key,value,choices,label)=>`<div class="select"><select aria-label="${label}" data-cfg="${key}">${Object.entries(choices).map(([k,v])=>
  `<option value="${k}" ${k===value?'selected':''}>${v}</option>`).join('')}</select>${icon('down')}</div>`;
const dir=(key,isUp,vertical=false)=>`<div class="segment ${vertical?'vertical':''}">${
  (vertical?[false,true]:[true,false]).map(up=>`<button class="${up===isUp?'selected':''}" data-dir="${key}" data-value="${up}" aria-pressed="${up===isUp}">
    ${icon(up?'upArrow':'downArrow')}${vertical?(up?'向右':'向左'):(up?'向上':'向下')}</button>`).join('')
}</div>`;
const resetNotes={
  frame:'各图层共用板框',switch:'含联动轴距、开关键槽和单键开槽设置',stabs:'含单键卫星轴设置',
  foam:'含联动轴距和开关键槽',socket:'含联动轴距和轴座翻转',pad:'含联动轴距、开关键槽和轴座翻转',areas:'清空当前图层的自定义槽，并重置板边薄壁检测',
  ears:'恢复无耳朵及默认耳朵参数',pcb:'恢复 PCB 开槽与磁吸定位参数',pcbEars:'恢复无耳朵及默认耳朵参数',
  model:'各层厚度、颜色、可见性和分解间距'
};
function section(name,symbol,heading,body,closed,extra='',disableReset=false) {
  const reset=`重置数据：${heading}`;
  return `<section><div class="heading"><button class="summary" data-section="${name}" aria-expanded="${!closed.has(name)}">
    ${icon(symbol)}<h2>${heading}</h2></button>${extra}
    <button class="reset-data" data-reset-section="${name}" aria-label="${reset}" title="${reset}${resetNotes[name]?'（'+resetNotes[name]+'）':''}" ${disableReset?'disabled':''}>${icon('reset')}<span>重置数据</span></button>
    <button title="展开或折叠" data-section="${name}" class="chev ${closed.has(name)?'closed':''}">${icon('down')}</button>
    </div><div class="rows" ${closed.has(name)?'hidden':''}>${body}</div></section>`;
}

const center=(c,prefix)=>pair(c,'中心坐标',prefix+'X',prefix+'Y',null,'X','Y','相对图纸原点，向右、向下为正，单位 mm',prefix==='area'?'':prefix);
function openingControls(c,openings) {
  return openings.map(({kind,key,toggle:enabled})=>{
    const name=kind==='magnet'?'接口':'模块';
    return row(pickLabels[kind],toggle(enabled,c[enabled],kind==='magnet'?'磁吸接口避让':pickLabels[kind]))+
      (c[enabled]?pair(c,name+'尺寸',key+'W',key+'H',null,'宽','高','外廓尺寸，单位 mm')+
        pair(c,name+'中心',key+'X',key+'Y',null,'X','Y','CAD 坐标：相对图纸原点，向右、向上为正，单位 mm',kind)+
        numberRow(c,key+'R',name+'圆角')+angleRow(c,key+'Angle'):'');
  }).join('');
}
export function modelControls(c,closed,model) {
  if(!model.mode)return '';
  const list=Object.entries(modelLayers).map(([key,label])=>{
    const visible=!model.hidden.has(key);
    const last=visible && model.hidden.size===Object.keys(modelLayers).length-1;
    const eye=model.mode==='single'?'':`<button data-visible="${key}" aria-pressed="${visible}" title="${visible?'隐藏':'显示'}${label}" ${last?'disabled':''}>${icon(visible?'eye':'eyeOff')}</button>`;
    return `<div class="model-row" title="${label}厚度 (mm)">${eye}
      <input type="color" value="${c[key+'Color']}" data-cfg="${key}Color" title="${label}颜色" aria-label="${label}颜色">
      <span>${label}</span>${num(c,key+'Thickness',label+'厚度','','mm',true)}</div>`;
  }).join('');
  const gap=model.mode==='explode'?`<div class="model-row" title="分解间距 (mm)"><span>分解间距</span>${num(c,'modelGap','分解间距','','mm',true)}</div>`:'';
  const scroll=closed.has('model')?'':`<button data-scroll="-1" title="上一层" aria-label="上一层">${icon('prev')}</button>
    <button data-scroll="1" title="下一层" aria-label="下一层">${icon('next')}</button>`;
  return section('model','box','3D 模型',list+gap,closed,scroll);
}
function earControls(c,prefix) {
  const key=name=>prefix+name;
  const style=c[key('Style')],sides=c[key('Sides')],placement=c[key('Placement')];
  const positionRow=side=>{
    const labels={top:'上边位置',bottom:'下边位置',left:'左边位置',right:'右边位置'};
    const distance={top:'距左边',bottom:'距左边',left:'距上边',right:'距上边'}[side];
    return textRow(c,key(side[0].toUpperCase()+side.slice(1)+'Positions'),labels[side],'如 40, 120, 200',
      `${distance}的安装耳中心坐标，用逗号分隔；每个数值生成一个耳朵，单位 mm`);
  };
  const visibleSides=['top','bottom','left','right'].filter(side=>
    sides==='all' || side==='top' || side==='bottom'
  );
  return row('耳朵样式',select(key('Style'),style,options.earStyle,'耳朵样式'))+
    (style!=='none'?
      row('耳朵位置',select(key('Sides'),sides,options.earSides,'耳朵位置'))+
      row('位置模式',select(key('Placement'),placement,options.earPlacement,'耳朵位置模式'))+
      (placement==='auto'?
        countRow(c,key('Count'),'每边数量','按板边长度均匀分布，空间不足时自动减少')+
        numberRow(c,key('Spacing'),'均匀间距','相邻安装耳中心距离；0 使用与 PCB板框默认耳朵相同的 4 个位置，单位 mm'):
        visibleSides.map(positionRow).join('')+
        '<p class="profile-note">位置以安装耳中心计算；留空表示该边不生成耳朵，可直接增删数值调整数量。</p>')+
      numberRow(c,key('Depth'),'伸出量','从基础板框向外伸出的距离，单位 mm')+
      (style==='t'?
        numberRow(c,key('Width'),'T 型宽度','T 型耳横梁左右总宽度，单位 mm')+
        numberRow(c,key('Height'),'T 型高度','T 型耳外侧横梁的高度，单位 mm'):''):'');
}
export function controls(c,layer,closed,g) {
  const power=g.power?'powerSlot':'extraPower',notch=g.notchKey;
  const powerFields=row('开关键槽',toggle(power,c[power],'开关键槽'),'定位板、填充棉和整板轴下垫联动')+
    (c[power]?pair(c,'开关槽尺寸','powerW','powerH',null,'宽','高')+center(c,'power')+
      numberRow(c,'powerR','开关槽圆角'):'');
  const pitch=pair(c,'轴体间距','pitchX','pitchY','lockPitch','X','Y','相邻 1U 轴心距离，单位 mm');
  const orient=row('轴座翻转',toggle('reverse',c.reverse,'轴座翻转'),'轴座棉与轴下垫同步旋转 180°');
  let settings='';
  if (layer==='plate') {
    settings=section('switch','switch','轴体与开槽',pitch+
      pair(c,'键槽尺寸','holeW','holeH','lockHole','宽','高','单位 mm')+
      row('退刀槽',toggle('dogbone',c.dogbone,'退刀槽'),'轴孔四角和卫星轴孔同步退刀，仅适用于定位板')+
      (c.dogbone?numberRow(c,'dogboneR','退刀槽半径','轴孔与卫星轴孔共用，范围 0.1 至 0.8 mm'):numberRow(c,'radius','键槽圆角'))+
      row('开槽样式',select('slotMode',c.flex?c.slotMode:'none',{none:'无开槽',...options.slotMode},'开槽样式'))+
      (c.flex?numberRow(c,'slot','槽宽',c.slotMode==='dwg'?'按配列、槽宽和最小留筋自动联排':'')+
        numberRow(c,'slotWeb','最小留筋','自动计算时，槽边与孔、相邻槽和板框之间保留的材料宽度')+
        '<output id="slotInfo" aria-live="polite"></output>':'')+powerFields,closed);
    settings+=section('stabs','stab','卫星轴',
      row('开孔版本',select('stabProfile',c.stabProfile,options.stabProfile,'卫星轴开孔版本'),
        profileNotes[c.stabProfile]??profileNotes.gateron)+
      `<p class="profile-note">${profileNotes[c.stabProfile]??profileNotes.gateron}</p>`+
      row('横向大键',dir('flip',c.flip),'横向卫星轴凸口方向')+
      row('竖向大键',dir('verticalFlip',c.verticalFlip,true),'竖向卫星轴凸口方向')+
      numberRow(c,'stabPitch','2U 中心距','2U 至 2.75U 卫星轴两侧中心距')+
      [...spacePitchFields].map(([u,key])=>g.keys.some(k=>Math.max(k.w,k.h)===u)?
        numberRow(c,key,`${u}U 中心距`,`${u}U 空格两侧卫星轴中心距`):'').join(''),closed);
    settings+=section('ears','ears','安装耳朵',earControls(c,'ear'),closed);
  } else if(layer==='pcb') {
    settings=section('pcb','pcb','PCB板框',pitch+
      row('PCB 开槽',toggle('pcbCuts',c.pcbCuts,'PCB 开槽'),
        '生成方便 PCB layout 定位的方形轴槽、磁吸口和开关键槽；关闭后只保留外形层')+
      (c.pcbCuts?
        numberRow(c,'pcbSlotSize','方形轴槽边长','每个轴位生成一个无圆角的简单方形定位槽，单位 mm')+
        row('PCB 联排槽',toggle('pcbRails',c.pcbRails,'PCB 联排槽'),
          '按配列在相邻轴槽之间生成连续细槽，并自动避让方形轴槽、磁吸口和开关键槽')+
        (c.pcbRails?
          numberRow(c,'pcbSlotWidth','联排槽宽','PCB 联排槽的槽宽，单位 mm')+
          numberRow(c,'pcbSlotWeb','联排槽留筋','联排槽与轴槽、相邻槽及板框之间的最小材料宽度，单位 mm')+
          '<output id="pcbSlotInfo" aria-live="polite"></output>':'')+
        openingControls(c,g.openings)+powerFields:'')+
      '<p class="profile-note">开槽分别位于 PCBSLOT、PCBRAIL、MAGNET、POWER 图层，方便导入 PCB 软件作定位。</p>',
      closed)+
      section('pcbEars','ears','安装耳朵',earControls(c,'pcbEar'),closed);
  } else if (layer==='socket') {
    settings=section(layer,layer,'轴座棉',row('轴座型号',select('socketModel',c.socketModel,options.socketModel,'轴座型号'))+pitch+orient+
      (c.socketModel==='custom'?pair(c,'避让尺寸','socketW','socketH',null,'宽','高')+
      pair(c,'中心偏移','socketX','socketY',null,'X','Y','相对轴心，向右、向下为正')+
      numberRow(c,'socketR','避让圆角'):numberRow(c,'socketGap','轴座余量','单边预留，单位 mm'))+
      numberRow(c,'stemD','轴心避让','中央避让区域宽度，单位 mm')+openingControls(c,g.openings),closed);
  } else if (layer==='foam') {
    settings=section(layer,layer,'填充棉',pitch+
      pair(c,'避让尺寸','foamW','foamH',null,'宽','高')+
        numberRow(c,'foamR','避让圆角')+
        row('自动合并薄壁',toggle('foamMerge',c.foamMerge,'自动合并薄壁'),'合并间距小于最小壁厚的避让孔')+
        (c.foamMerge?numberRow(c,'minWall','最小壁厚','相切过渡圆弧半径为最小壁厚的一半')+
          '<output id="mergeInfo" aria-live="polite"></output>':'')+powerFields,closed);
  } else if(layer==='base') {
    settings=section(layer,'magnet','底棉',openingControls(c,g.openings),closed);
  } else {
    settings=section(layer,layer,'轴下垫',pitch+row('外形',select('padType',c.padType,options.padType,'外形'))+
      (c.padType==='single'?numberRow(c,'padSize','单片边长'):row('卫星轴避让',toggle('padStab',c.padStab,'卫星轴避让')))+
      orient+numberRow(c,'centerD','中心孔径')+numberRow(c,'pinD','触脚孔径')+
      row('定位脚孔',toggle('legs',c.legs,'定位脚孔'))+(c.legs?numberRow(c,'legD','定位孔径'):'')+
      (g.keys.some(k=>k.rotary)?row('旋风轴触点',toggle('rotaryContacts',c.rotaryContacts,'旋风轴触点'),'Play / F13、Prt、Scr、Pause')+
        (c.rotaryContacts?numberRow(c,'contactD','触点孔径')+numberRow(c,'contactPitch','触点列距','左右两列触点的中心距')+
          pair(c,'两排 Y 偏移','contactY1','contactY2',null,'上','下','相对轴心，向下为正，随轴座翻转，单位 mm')+
          numberRow(c,'contactWall','最小壁厚','低于此值的相邻孔自动合并，圆弧半径按过渡空间调整')+
          '<output id="contactInfo" aria-live="polite"></output>':''):'')+
      row('灯位避让',toggle('led',c.led,'灯位避让'))+
      (c.led?pair(c,'灯窗尺寸','ledW','ledH',null,'宽','高','PCB 灯窗宽高，不含余量，单位 mm')+
        pair(c,'灯位偏移','ledX','ledY',null,'X','Y','PCB 正面，相对轴心向右、向下为正，随轴座翻转')+
        numberRow(c,'ledGap','单边余量')+numberRow(c,'ledR','灯孔圆角'):'')+
      (c.padType==='sheet'?powerFields:''),closed);
  }
  const edges=c.lockEdge?numberRow(c,'edgeL','板框间距','相对键帽单元包围框向外扩展'):
    pair(c,'水平间距','edgeL','edgeR',null,'左','右')+pair(c,'垂直间距','edgeT','edgeB',null,'上','下');
  const frame=section('frame','frame','板框设置',
    edges+numberRow(c,'corner','板框圆角')+
    row('图纸原点',select('origin',c.origin,options.origin,'图纸原点'))+
    (c.origin==='custom'?pair(c,'原点偏移','ox','oy',null,'X','Y','以板框左上角为基准，向右、向下为正','origin'):'')+
    (g.reference && layer==='plate'?row('镂空字标',toggle('detail',c.detail,'镂空字标')):'')+
    (notch?row('右侧灯位缺口',toggle(notch,c[notch],'右侧灯位缺口'))+
      (c[notch]?pair(c,'缺口尺寸','notchDepth','notchH',null,'深','高')+
      numberRow(c,'notchY','缺口中心 Y','相对图纸原点，向下为正','notch')+numberRow(c,'notchR','缺口圆角'):''):'')+
    (layer==='plate'?row('右上角旋钮 / 显示屏缺口',toggle('cornerNotch',c.cornerNotch,'右上角旋钮 / 显示屏缺口'))+
      (c.cornerNotch?pair(c,'右上角尺寸','cornerNotchW','cornerNotchH',null,'宽','高','从板框右上角向左、向下，单位 mm')+
        numberRow(c,'cornerNotchR','右上角圆角'):''):''),closed,
    `<button class="edge-lock ${c.lockEdge?'on':''}" data-toggle="lockEdge" title="切换统一或分边设置" aria-label="四边联动" aria-pressed="${c.lockEdge}">${icon(c.lockEdge?'link':'unlink')}<span>${c.lockEdge?'四边联动':'独立四边'}</span></button>`);
  const areaEdge=row('板边开槽薄壁检测',toggle('areaEdgeMerge',c.areaEdgeMerge,'检测并消除自定义槽与外板边之间的薄壁'),
    '自定义槽距板边小于检测壁厚时，将槽打通到板边并生成相切圆弧')+
    (c.areaEdgeMerge?numberRow(c,'areaEdgeWall','检测壁厚',
      '统一检测自定义槽与板边之间的最小壁厚；单个槽设置非默认薄壁厚度时优先使用该槽的值，单位 mm')+
      numberRow(c,'areaEdgeR','过渡圆弧半径',
      '圆弧同时与直板边及槽的垂直边相切，单位 mm')+
      '<output id="areaEdgeInfo" aria-live="polite"></output>':'');
  return frame+settings+section('areas','areas','自定义开槽区',areaEdge+areaTools(g.areas),closed,'',!g.areas.length);
}

export const shapes={rect:'圆角矩形',slot:'长圆槽',circle:'圆形'};
function areaTools(areas) {
  return `<div class="shape-tools">${Object.entries(shapes).map(([k,v])=>
    `<button data-shape="${k}" aria-pressed="false" title="放置${v}">${icon(k)}${v}</button>`).join('')}</div>`+
    areas.map((a,i)=>`<div class="area-row"><button data-edit-area="${i}">${icon(a.shape)}${shapes[a.shape]} ${i+1}
      <span>${a.shape==='circle'?'Ø '+a.areaW:a.areaW+' × '+a.areaH} mm</span></button>
      <button data-remove-area="${i}" title="删除开槽">${icon('delete')}</button></div>`).join('');
}
const panelReset=title=>`<button class="reset-data" data-key-action="reset" title="${title}" aria-label="${title}">${icon('reset')}<span>重置数据</span></button>`;
export function areaControls(a,i) {
  return `<div class="heading"><h2>${shapes[a.shape]} ${i+1}</h2><div class="push"></div>
    <button data-duplicate title="复制开槽">${icon('copy')}</button>
    <button data-remove-area="${i}" title="删除开槽">${icon('delete')}</button>
    <button data-key-action="close" title="关闭">${icon('close')}</button></div>
    <div class="pos">自定义开槽区${panelReset('重置数据：当前槽的尺寸、圆角、角度和薄壁厚度，保留中心坐标')}</div>`+center(a,'area')+
    (a.shape==='circle'?numberRow(a,'areaW','直径'):pair(a,'尺寸','areaW','areaH',null,'宽','高')+
      (a.shape==='rect'?numberRow(a,'areaR','圆角半径'):'')+angleRow(a,'areaAngle'))+
    numberRow(a,'areaWall','薄壁厚度',
      '此槽距板边小于该值时自动打通；保持默认 1.2 mm 时跟随板边检测壁厚，单位 mm');
}

export function keyControls(k,c,edit,origin,layer) {
  const pitch=autoPitch(k,c);
  const custom=edit.stab==='custom';
  return `<div class="heading"><h2 title="${esc(k.title)}">${esc(k.name)}</h2><span class="tag">${k.w} × ${k.h} U</span><div class="push"></div>
    <button data-key-action="close" title="关闭">${icon('close')}</button></div>
    <div class="pos"><span>X&nbsp;${f(k.cx-origin[0])} · Y&nbsp;${f(k.cy-origin[1])}&nbsp;mm</span>${panelReset('重置数据：清除当前键的单键设置')}</div>
    ${row('轴孔',toggle('open',k.open,'轴孔'))}
    ${!k.open?'':(layer==='plate'?row('此键开槽',toggle('flex',k.flex,'此键开槽')):'')+
      row('卫星轴',select('stab',edit.stab??'auto',{auto:`自动${pitch?` · ${pitch} mm`:''}`,off:'不开槽',custom:'自定义'},'单键卫星轴'))+
      (custom?numberRow({spacing:k.stab},'spacing','中心距'):'')+
      (k.stab?row('安装方向',dir('flip',k.flip,k.vertical)):'')+
      row('轴座翻转',toggle('reverse',k.reverse,'单键轴座翻转'))}`;
}
export function tabs() {
  return Object.entries(layers).map(([key,label])=>
    `<button data-layer="${key}">${icon(key)}${label}</button>`).join('');
}
