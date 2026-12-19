import { esc,icon } from './controls.js';
import { keycap,round,rawText } from './keyboard.js';
import { hex } from './keycaps.js';
import { autoPitch } from './geometry.js';

const colors=['#ffffff','#e6e8ef','#cccccc','#969ca8','#485463','#272c37','#18181b','#008879','#93d9c9','#b6cfeb','#86a5e9','#3456a1',
  '#f8eddf','#f8d69a','#ffab5c','#ed7658','#c74347','#ecadc5','#caafe0','#a291c7','#d4e7a6','#90b79b','#93cec9','#6c8785'];
const glyphs='← → ↑ ↓ ↖ ↗ ↘ ↙ ⇧ ⇪ ⇥ ⇤ ↵ ⏎ ⌫ ⌦ ⎋ ⌘ ⌥ ⌃ ⊞ ☰ ▤ ␣ ⌂ ⏏ ⏮ ▶ ⏸ ⏭ ■ ♪ ☀ ☾ ✦ ★ ✚ ◎ ✓ × ÷ ± ≈ ≤ ≥ € ¥ £ © ®'.split(' ');
export const slots=['左上','上中','右上','左中','正中','右中','左下','下中','右下','前左','前中','前右'];
const field=(label,body)=>`<label class="lab-field"><span>${label}</span>${body}</label>`;
const group=(name,body)=>`<div class="lab-group"><h3>${name}</h3>${body}</div>`;
const text=(label,prop,value,attrs='')=>field(label,`<input data-prop="${prop}" value="${esc(value??'')}" ${attrs}>`);
const number=(label,prop,value,min=-1000,max=1000,step=.25)=>text(label,prop,value,`type="number" min="${min}" max="${max}" step="${step}"`);
const color=(label,prop,value)=>field(label,`<input type="color" data-prop="${prop}" value="${hex(value)}">`);
const check=(label,prop,value)=>`<label class="lab-check"><input type="checkbox" data-prop="${prop}" ${value?'checked':''}>${label}</label>`;
const pair=(a,b)=>`<div class="lab-pair">${a}${b}</div>`;
const chars=()=>`<div class="lab-symbols">${glyphs.map(c=>`<button data-glyph="${c}">${c}</button>`).join('')}</div>`;
const swatches=list=>`<div class="lab-colors">${list.map(c=>`<button title="${c}" aria-label="${c}" style="background:${c}" data-paint="${c}"></button>`).join('')}</div>`;
function labels(k,active){
  return `<div class="lab-labels">${slots.map((name,i)=>`<input aria-label="${name}键标" title="${name}键标" placeholder="${name}" data-prop="labels.${i}" class="${active===i?'chosen':''}" value="${esc(k.labels[i]??'')}">`).join('')}</div>`;
}
function legendGroup(k,active){
  return group('键标',labels(k,active)+`<div class="lab-inline" id="labLetter">${letterInputs(k,active)}</div>`);
}
export function letterInputs(k,i) {
  return `<span>${slots[i]}字位</span>`+color('字色','textColor.'+i,k.textColor[i]||k.default.textColor)+
    number('字号','textSize.'+i,k.textSize[i]||k.default.textSize,1,24,1);
}
function properties(k,active){
  const size=(name,label)=>number(label,name,k[name],.05,50);
  const pos=(name,label)=>number(label,name,k[name]);
  return legendGroup(k,active)+
    group('键帽外观',`<div class="lab-inline">${color('键帽','color',k.color)}${color('字色','default.textColor',k.default.textColor)}${number('字号','default.textSize',k.default.textSize,1,24,1)}</div>`+
      swatches(colors)+`<div class="lab-flags">${check('盲点','nub',k.nub)}${check('阶梯','stepped',k.stepped)}${check('半透明','ghost',k.ghost)}${check('装饰键','decal',k.decal)}</div>`)+
    group('位置与尺寸 · U',pair(pos('x','X'),pos('y','Y'))+pair(size('width','宽'),size('height','高'))+
      pair(pos('x2','X₂'),pos('y2','Y₂'))+pair(size('width2','宽₂'),size('height2','高₂')))+
    group('旋转与轴体',pair(number('角度 °','rotation_angle',k.rotation_angle,-360,360,1),text('高度','profile',k.profile,'list="labProfiles" placeholder="默认"'))+
      pair(pos('rotation_x','中心 X'),pos('rotation_y','中心 Y'))+
      pair(text('安装','sm',k.sm,'placeholder="默认"'),text('品牌','sb',k.sb))+
      text('轴体型号','st',k.st)+
      `<datalist id="labProfiles">${['OEM','Cherry','DSA','SA','XDA','DCS','DSS','R1','R2','R3','R4'].map(p=>`<option>${p}</option>`).join('')}</datalist>`);
}
function settings(m){
  const meta=(name,label)=>text(label,'meta.'+name,m[name]);
  return group('键盘信息',meta('name','名称')+meta('author','作者')+
    `<textarea data-prop="meta.notes" aria-label="备注" placeholder="备注">${esc(m.notes)}</textarea>`)+
    group('外壳与默认轴体',pair(color('背景','meta.backcolor',m.backcolor),text('圆角','meta.radii',m.radii,'placeholder="10px"'))+
    meta('switchMount','安装方式')+pair(meta('switchBrand','品牌'),meta('switchType','轴体')))+
    group('键标样式 · CSS',`<textarea class="lab-css" data-prop="meta.css" aria-label="键标样式" placeholder="font-family: Segoe UI;&#10;font-weight: 600;&#10;font-style: normal;&#10;text-decoration: none;">${esc(m.css??'')}</textarea>`);
}
function tools(hasSelection){
  const cmd=(key,label)=>`<button class="outline" data-action="${key}">${label}</button>`;
  const arrange=[['left','左对齐'],['midX','水平居中'],['right','右对齐'],['spaceX','水平分布'],
    ['top','上对齐'],['midY','垂直居中'],['bottom','下对齐'],['spaceY','垂直分布']];
  return group(hasSelection?'对齐选中按键':'对齐全部按键',`<div class="lab-align">${arrange.map(([id,label])=>
    `<button data-action="${id}" class="outline" title="${label}" aria-label="${label}">${icon(id)}</button>`).join('')}</div>`+
    pair(cmd('mirrorX','水平镜像'),cmd('mirrorY','垂直镜像')))+
    group('移动主键标',`<div class="lab-places">${slots.map((name,i)=>cmd('place'+i,name)).join('')}</div>`)+
    group('清理与调整',pair(cmd('clear','清空键标'),cmd('secondary','仅留主键标'))+
      pair(cmd('front','移除前刻'),cmd('resetText','重置字样式'))+
      pair(cmd('show','取消半透明'),cmd('normalize','移至原点'))+pair(cmd('upper','英文大写'),cmd('lower','英文小写')));
}
function summary(board,config){
  const keys=board.keys.filter(k=>!k.decal);
  const table=(title,values)=>{
    const count=new Map();
    for(const value of values)count.set(value,(count.get(value)||0)+1);
    return group(title,`<table>${[...count].map(([name,n])=>`<tr><td>${esc(name)}</td><td>${n}</td></tr>`).join('')}</table>`);
  };
  const pitches=keys.map(k=>autoPitch({w:k.width,h:k.height},config)).filter(Boolean);
  return table(`键帽尺寸 · ${keys.length}`,keys.map(k=>`${round(k.width)} × ${round(k.height)} U`))+
    table('键帽颜色',keys.map(k=>hex(k.color)))+
    table('轴体',keys.map(k=>[k.sm||board.meta.switchMount,k.sb||board.meta.switchBrand,k.st||board.meta.switchType].filter(Boolean).join(' ')||'未指定'))+
    table(`卫星轴中心距 · ${pitches.length} 组`,pitches.map(v=>`${v} mm`));
}
export function editorPanel(tab,board,selected,active,config){
  const key=board.keys[[...selected].at(-1)]??keycap();
  if(tab==='board')return settings(board.meta);
  if(tab==='tools')return tools(selected.size);
  if(tab==='summary')return summary(board,config);
  if(tab==='raw')return `<textarea id="labRaw" spellcheck="false" aria-label="配列 Raw 数据">${esc(rawText(board))}</textarea>
    <div class="lab-raw-side"><output id="labRawStatus"></output><button data-cmd="copyRaw" class="outline">${icon('copy')}复制 Raw</button><button data-cmd="revertRaw" class="outline">${icon('undo')}恢复有效配列</button></div>`;
  if(!selected.size)return `<div class="lab-none">${icon('keyboard')}未选择按键<button class="outline" data-cmd="${board.keys.length?'selectAll':'add'}">${board.keys.length?'全选':'添加按键'}</button></div>`;
  if(tab==='paint'){
    const used=[...new Set(board.keys.map(k=>hex(k.color)))];
    return legendGroup(key,active)+group('配色',`<div class="lab-inline">${color('键帽','color',key.color)}${color('字色','default.textColor',key.default.textColor)}</div>`+
      swatches(colors)+`<h3>当前配列</h3>`+swatches(used))+group('字符',chars());
  }
  return properties(key,active);
}
