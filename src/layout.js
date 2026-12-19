import JSON5 from 'json5';
import { Serial } from '@ijprest/kle-serial';

export const sample = String.raw`["Esc",{x:0.25},"F1","F2","F3","F4",{x:0.25},"F5","F6","F7","F8",{x:0.25},"F9\n\n\n\n\n\n2.4G","F10\n\n\n\n\n\nBT","F11\n\n\n\n\n\nGAME","F12\n\n\n\n\n\nRGB",{x:0.25},"Play\nKnob",{x:0.25},"Prt","Scr","Pause\nKnob"],
[{y:0.25},"~\n${'`'}","!\n1","@\n2","#\n3","$\n4","%\n5","^\n6","&\n7","*\n8","(\n9",")\n0","_\n-","+\n=",{w:2},"Backspace",{x:0.25},"Ins","Home","Pu"],
[{w:1.5},"Tab","Q","W","E","R","T","Y","U","I","O","P","{\n[","}\n]",{w:1.5},"|\n\\",{x:0.25},"Del","End","Pd"],
[{w:1.25},"Caps Lock",{x:0.5},"A","S","D","F","G","H","J","K","L",":\n;","\"\n'",{w:2.25},"Enter"],
[{w:2.25},"Shift","Z","X","C","V","B","N","M","<\n,",">\n.","?\n/",{w:2.75},"Shift",{x:1.25},"↑"],
[{w:1.25},"Ctrl",{w:1.25},"Win",{w:1.25},"Alt",{w:2.75},"Space",{w:2.25},"Previous",{w:1.25},"Latter",{w:1.25},"Menu",{w:1.25},"Alt（R）",{w:1.25},"Fn",{w:1.25},"Ctrl",{x:0.25},"←","↓","→"]`;

export const regular=sample.replace('{w:2.75},"Space",{w:2.25},"Previous",{w:1.25},"Latter"','{w:6.25},"Space"');
const numpad=String.raw`["Esc",{x:0.5},"F1","F2","F3","F4",{x:0.25},"F5","F6","F7","F8",{x:0.25},"F9\n\n\n\n\n\n2.4G","F10\n\n\n\n\n\nBT","F11\n\n\n\n\n\nGAME","F12\n\n\n\n\n\nRGB",{x:0.25},"G1","SW"],
[{y:0.25},"~\n${'`'}","!\n1","@\n2","#\n3","$\n4","%\n5","^\n6","&\n7","*\n8","(\n9",")\n0","_\n-","+\n=",{w:2},"BackSpace",{x:0.25},"Num Lock","/","*","G2"],
[{w:1.5},"Tab","Q","W","E","R","T","Y","U","I","O","P","{\n[","}\n]",{w:1.5},"|\n\\",{x:0.25},"7\nHome","8\n↑","9\nPgUp","-"],
[{w:1.25},"Caps Lock",{x:0.5},"A","S","D","F","G","H","J","K","L",":\n;","\"\n'",{w:2.25},"Enter",{x:0.25},"4\n←","5","6\n→","+"],
[{w:2.25},"Shift","Z","X","C","V","B","N","M","<\n,",">\n.","?\n/","Shift","↑",{x:1},"1\nEnd","2\n↓","3\nPgDn",{h:2},"Enter"],
[{w:1.25},"Ctrl",{w:1.25},"Win",{w:1.25},"Alt",{w:2.75},"SPACE",{w:2.25},"G3",{w:1.25},"G4","G5",{a:6},"FN",{x:0.25,a:4},"←","↓","→",{w:2},"0\nIns",".\nDel"]`;

const dimensions = ['x','y','w','h','x2','y2','w2','h2','r','rx','ry'];
const isObject = o => o && typeof o === 'object' && !Array.isArray(o);

function unpack(raw) {
  if (!raw.trim()) throw Error('请输入 KLE Raw 配列');
  if (raw.length > 500000) throw Error('配列文本过长');
  // Both the Raw Data tab (comma-separated rows) and the saved JSON include rows.
  let parsed;
  try {
    parsed = JSON5.parse('[' + raw + '\n]');
  } catch (e) {
    // Some Markdown clients double the backslash in the double-quote key.
    const repaired = raw.replace(/"\\\\"\\n'"/g, () => String.raw`"\"\n'"`);
    if (raw !== repaired) return unpack(repaired);
    const line = e.lineNumber || 1;
    throw Error(`第 ${line} 行，第 ${Math.max(1,(e.columnNumber || 1)-(line === 1 ? 1 : 0))} 列附近格式有误`);
  }
  if (parsed.length === 1 && Array.isArray(parsed[0]) && parsed[0].some(Array.isArray)) return parsed[0];
  return parsed;
}

// Keep keycap styling in the editable document. The cutting model below
// consumes only the mechanical keys and their geometry.
export function readKeyboard(raw) {
  const rows = unpack(raw);
  let rx = 0, ry = 0, y = 0, count = 0;
  let colorExplicit=false;
  const normalized = [],meta={},attributes=[];
  const persistent={p:'',sm:'',sb:'',st:''};
  for (const [i,row] of rows.entries()) {
    if (i === 0 && isObject(row)) {
      for(const field of ['name','author','notes','backcolor','radii','switchMount','switchBrand','switchType','switches','css']){
        if(typeof row[field]==='string')meta[field]=row[field];
      }
      if(isObject(row.background))meta.background=row.background;
      continue;
    }
    if (!Array.isArray(row)) throw Error(`第 ${i+1} 组应为按键数组`);
    normalized.push(row.map((entry,k) => {
      if (typeof entry === 'string') {
        if (++count > 500) throw Error('最多支持 500 个按键');
        attributes.push({...persistent,colorExplicit});
        return entry;
      }
      if (!isObject(entry)) throw Error(`第 ${i+1} 组的第 ${k+1} 项不是键名或属性`);
      const item = {d: Boolean(entry.d), l: Boolean(entry.l)};
      if(entry.n)item.n=true;
      if(Object.hasOwn(entry,'g'))item.g=!!entry.g;
      if(entry.a!=null){
        if(!Number.isInteger(entry.a)||entry.a<0||entry.a>7)throw Error(`第 ${i+1} 组的键标对齐方式无效`);
        item.a=entry.a;
      }
      if(typeof entry.c==='string'){
        item.c=entry.c;
        colorExplicit=true;
      }
      if(typeof entry.t==='string')item.t=entry.t;
      for(const field of Object.keys(persistent))if(typeof entry[field]==='string')persistent[field]=entry[field];
      for(const field of ['f','f2'])if(Number.isFinite(entry[field])&&entry[field]>0)item[field]=entry[field];
      if(Array.isArray(entry.fa))item.fa=entry.fa.slice(0,12).map(v=>Number.isFinite(v)&&v>0?v:0);
      for (const attr of dimensions) {
        if (!Object.hasOwn(entry,attr)) continue;
        const value = entry[attr];
        if (!Number.isFinite(value) || Math.abs(value) > 1000 ||
            (/^[wh]/.test(attr) && (value <= 0 || value > 50))) {
          throw Error(`第 ${i+1} 组的 ${attr} 尺寸无效`);
        }
        item[attr] = value;
      }
      if (k && ('r' in item || 'rx' in item || 'ry' in item)) throw Error(`第 ${i+1} 组的旋转参数须位于行首`);
      // kle-serial 0.15 stores a new pivot without resetting the row cursor.
      if ('rx' in item || 'ry' in item) {
        item.x = (item.x ?? 0) + (item.rx ?? rx) - rx;
        ry = item.ry ?? ry;
        rx = item.rx ?? rx;
        item.y = (item.y ?? 0) + ry - y;
      }
      y += item.y ?? 0;
      return item;
    }));
    y++;
  }
  const keyboard=Serial.deserialize(normalized);
  Object.assign(keyboard.meta,meta);
  // kle-serial ignores empty strings when switching back to the default profile.
  keyboard.keys.forEach((key,i)=>{
    const {p,sm,sb,st,colorExplicit}=attributes[i];
    Object.assign(key,{profile:p,sm,sb,st});
    if(!colorExplicit)key.color='#ffffff';
  });
  return keyboard;
}

export function parseLayout(raw) {
  const keys = readKeyboard(raw).keys.filter(key => !key.decal);
  if (!keys.length) throw Error('配列中没有可用按键');
  return keys.map((key,id) => {
    const labels = key.labels.filter(Boolean).map(s => s.replace(/<[^>]*>/g,'').trim()).filter(Boolean);
    return {
      id, name: labels[0] || `K${id+1}`, title: labels.join(' / ') || `K${id+1}`,
      x:key.x, y:key.y, w:key.width, h:key.height, angle:key.rotation_angle,
      rx:key.rotation_x, ry:key.rotation_y, x2:key.x2, y2:key.y2, w2:key.width2, h2:key.height2
    };
  });
}

export function signature(keys) {
  return keys.map(({x,y,w,h,angle,rx,ry,x2,y2,w2,h2}) => [x,y,w,h,angle,rx,ry,x2,y2,w2,h2].join(',')).join(';');
}
export const presets={
  split:{name:'分裂空格',raw:sample,dwg:true},
  regular:{name:'正常空格',raw:regular,dwg:true},
  numpad:{name:'分裂空格 + 数字区',raw:numpad,dwg:false}
};
const presetIds=new Map();
for(const [id,preset] of Object.entries(presets)){
  const keys=parseLayout(preset.raw);
  preset.label=`${preset.name} · ${keys.length} 键`;
  presetIds.set(signature(keys),id);
}
export const presetFor=keys=>presetIds.get(signature(keys));

export function rotaryKey(name) {
  const label=name.replace(/[\s/_.()（）-]/g,'');
  return /^(?:f13(?:play)?|play|prt(?:sc(?:n|r)?)?|printscreen|scr(?:oll)?(?:lk|lock)?|pause(?:break)?)(?:knob)?$/i.test(label);
}

// The reference layouts reserve half a unit between the 1.25U Caps key and A.
export function powerKey(keys) {
  return keys.find((k,i)=>{
    const next=keys[i+1];
    return k.w===1.25 && k.h===1 && next && next.y===k.y && next.angle===k.angle &&
      next.rx===k.rx && next.ry===k.ry && Math.abs(next.x-k.x-k.w-.5)<1e-6 &&
      (/^(caps\s*(lock)?|大写锁定)$/i.test(k.name) || presetFor(keys));
  });
}
