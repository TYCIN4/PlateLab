import { sample,presets,parseLayout,signature } from './layout.js';
import { defaults,sectionDefaults,defaultArea,layers,modelLayers,autoPitch,arrange,drawing,f } from './geometry.js';
import { exportName,exportPlan,exportDrawings,pixelSize,download } from './export.js';
import { controls,modelControls,keyControls,areaControls,shapes,tabs,icon,esc,setValue,limits,options } from './controls.js';
import {populateEarPositions} from './ears.js';
import {initLanguage} from './i18n.js';
import { preview } from './preview.js';
import { createModelView } from './model-view.js';
import { layoutEditor } from './editor.js';
import {
  GITHUB_OAUTH_PROXY, githubOAuthStartUrl, githubOAuthOrigin, githubUser,
  readGitHubAuth, saveGitHubAuth, clearGitHubAuth,
  recordPresetDeleted, syncPresetGist
} from './github.js';

const $=s=>document.querySelector(s);
const all=s=>document.querySelectorAll(s);
const raw=$('#raw'), panel=$('#keyPanel'), sidebar=$('#settings'), modal=$('#modal');
const modelBar=$('#modelSettings');
const presetList=$('#preset');
const presetByRaw=new Map(Object.entries(presets).map(([id,preset])=>[preset.raw,id]));
const presetPrefix='PlateLab-preset:', userPresets=new Map();
const fresh=(raw=sample)=>({version:8,raw,cfg:{...defaults},edits:{},layer:'plate',
  areas:Object.fromEntries(Object.keys(layers).map(name=>[name,[]]))});
let doc=fresh(), keys=[], selected=null, g, valid=true, toastTimer, areaEdgeFadeTimer, areaEdgeHideTimer;
let areaEdgeNoticeKey='', areaEdgeNoticeAt=0;
let githubAuth=readGitHubAuth(), githubSyncing=false, githubSyncAgain=false, githubSyncTimer;
// null detects built-in Raw, '' pins the custom draft, and a saved ID pins a named preset.
let sourceId=null, customDraft;
const activePreset=()=>sourceId??presetByRaw.get(doc.raw)??'';
const model=createModelView(),closed2d=new Set(),closed3d=new Set(['frame']),previous=[],next=[];
let closed=closed2d,stack='single';
const areas=()=>doc.areas[doc.layer];
const settingsHTML=()=>{
  const cfg={...doc.cfg};
  for(const key of Object.keys(g.anchors))cfg[key]=valueFor(key,false);
  for(const {key} of g.openings)for(const axis of ['X','Y'])cfg[key+axis]=valueFor(key+axis,false);
  return controls(cfg,doc.layer,closed,g);
};
let saved, editing, ref;
const view=preview({select,place,model,position:(name,x,y)=>{
  if(!valid)return;
  const opening=g.openings.find(o=>o.kind===name);
  if(name==='origin')Object.assign(doc.cfg,{ox:x,oy:y,origin:'custom'});
  else if(opening){
    const {key}=opening;
    doc.cfg[key+'X']=x;doc.cfg[key+'Y']=-y;
  } else {
    if(name!=='notch')doc.cfg[name+'X']=f(x-g.anchors[name+'X']);
    doc.cfg[name+'Y']=f(y-g.anchors[name+'Y']);
  }
  refresh();commit();
}});

function setDimension(three) {
  try {model.start(three?stack:'');}
  catch(e){toast(e.message);return;}
  closed=three?closed3d:closed2d;
  all('[data-dimension]').forEach(b=>{
    const active=(b.dataset.dimension==='3d')===three;
    b.classList.toggle('selected',active);b.setAttribute('aria-pressed',active);
  });
  selected=null;view.setTool('select');refresh();
}

function place(area,i=areas().length) {
  if(!valid)return;
  if(i>=200){toast('每层最多 200 个自定义开槽');return;}
  if(!Object.entries(area).every(([k,v])=>k==='shape'||validateNumber(k,v))) {
    toast('开槽尺寸或坐标超出范围');return;
  }
  areas()[i]=area;
  selected=-1-i;
  view.setTool('select');refresh();commit();
}
function removeArea(index) {
  areas().splice(index,1);
  selected=null;view.setTool('select');refresh();commit();
}

function toast(message) {
  const box=$('#toast');
  box.textContent=message;box.hidden=false;clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>box.hidden=true,2600);
}
function validateNumber(key,value) {
  const [min,max]=limits[key]??limits.stabPitch;
  return Number.isFinite(value) && value>=min && value<=max;
}
function readProject(project) {
  const data=fresh();
  if(typeof project.raw!=='string')throw Error('项目缺少配列数据');
  data.raw=project.raw;
  const parsed=parseLayout(data.raw);
  if(typeof project.layer==='string' && Object.hasOwn(layers,project.layer))data.layer=project.layer;
  if(project.layer==='foam' && project.cfg?.foamType==='base')data.layer='base';
  if(project.cfg?.pcbEarStyle===undefined && project.cfg?.pcbEars!==undefined)
    data.cfg.pcbEarStyle=project.cfg.pcbEars?'gasket':'none';
  if(!project.cfg?.socketModel && ['socketW','socketH','socketX','socketY','socketR'].some(k=>
    project.cfg?.[k]!==undefined && project.cfg[k]!==defaults[k]))data.cfg.socketModel='custom';
  for(const layer of Object.keys(layers)) {
    const list=project.areas?.[layer]??[];
    if(!Array.isArray(list)||list.length>200)throw Error('自定义开槽数量无效');
    for(const area of list){
      if(typeof area?.shape!=='string'||!Object.hasOwn(shapes,area.shape))throw Error('自定义开槽类型无效');
      const copy={shape:area.shape};
      for(const key of ['areaX','areaY','areaW','areaH','areaR','areaAngle']) {
        if(!validateNumber(key,area[key]))throw Error('自定义开槽参数无效');
        copy[key]=area[key];
      }
      copy.areaWall=area.areaWall??defaultArea(area.shape,0,0).areaWall;
      if(!validateNumber('areaWall',copy.areaWall))throw Error('自定义开槽参数无效');
      data.areas[layer].push(copy);
    }
  }
  for(const [k,v] of Object.entries(project.cfg??{})) {
    if(!Object.hasOwn(defaults,k))continue;
    // Older projects may use the retired four-sided pattern. Keep the default instead.
    if(k==='slotMode' && v==='individual')continue;
    if(k==='earStyle' && (v==='round' || v==='screw')){data.cfg.earStyle='t';continue;}
    if((k==='earSides' || k==='pcbEarSides') && v==='leftRight'){data.cfg[k]='all';continue;}
    if((k==='earWidth' || k==='pcbEarWidth') && (project.version??0)<7 && v===8){data.cfg[k]=20;continue;}
    if(typeof v!==typeof defaults[k] || (limits[k] && !validateNumber(k,v)) ||
       (k.endsWith('Color') && !/^#[0-9a-f]{6}$/i.test(v)) ||
       (options[k] && !Object.hasOwn(options[k],v)))throw Error(`参数 ${k} 不合法`);
    data.cfg[k]=v;
  }
  // Older projects stored the bottom connector as screen offsets from the board centre.
  if((project.version??0)<3 && project.cfg?.magnetX!==undefined){
    const {cfg}=data;
    if(!cfg.magnet && !cfg.magnetX && !cfg.magnetY && !cfg.magnetAngle &&
        cfg.magnetW===20 && cfg.magnetH===6 && cfg.magnetR===3){
      Object.assign(cfg,sectionDefaults.base,{magnet:false});
    } else {
      const {w,h}=arrange(parsed,cfg);
      cfg.magnetX=f(w/2+cfg.magnetX);
      cfg.magnetY=f(-h/2-cfg.magnetY);
    }
  }
  for(const [id,edit] of Object.entries(project.edits??{})) {
    if(!/^\d+$/.test(id) || !parsed[id])continue;
    const clean={};
    for(const [key,val] of Object.entries(edit)) {
      if((key==='spacing' && validateNumber(key,val)) ||
        (key==='stab' && ['off','custom','auto'].includes(val)) ||
        (['open','flex','reverse','flip'].includes(key) && typeof val==='boolean'))clean[key]=val;
    }
    data.edits[id]=clean;
  }
  // Keep existing cut patterns without retaining a hidden global switch.
  if(project.cfg?.autoStab===false){
    for(const key of parsed){
      if(!autoPitch(key,data.cfg))continue;
      const edit=data.edits[key.id]??={};
      if(edit.stab!=='custom')edit.stab='off';
    }
  }
  return data;
}
const pendingInput=()=>!valid && raw.value!==doc.raw;
function updateHistory() {
  $('#undo').disabled=!previous.length && !pendingInput();
  $('#redo').disabled=!next.length;
}
function persist() {
  const saveCustom=valid && !activePreset();
  if(saveCustom)customDraft=saved;
  try {
    if(saveCustom)localStorage.setItem('PlateLab-custom',customDraft);
    localStorage.setItem('PlateLab-v1',saved);
  } catch {}
}
function commit() {
  if(pendingInput())return;
  const data=JSON.stringify({...doc,sourceId});
  if(saved!==data) {
    if(saved)previous.push(saved);
    if(previous.length>60)previous.shift();
    saved=data;
    next.length=0;
    persist();
  }
  updateHistory();
}
function activate({sourceId:id=null,...project}) {
  keys=project.raw?parseLayout(project.raw):[];
  doc=project;sourceId=id;
  raw.value=doc.raw;
  selected=null;view.setTool('select');showValidation();refresh();view.fit();
}
function travel(from,to) {
  if(!pendingInput() && from.length) {to.push(saved);saved=from.pop();}
  activate(JSON.parse(saved));persist();
}
function showValidation(error) {
  const blank=!raw.value.trim(),empty=blank || !keys.length;
  valid=!blank && !error;
  $('#valid').innerHTML=blank?'等待输入':error?icon('error')+esc(error.message):`${icon('ok')}解析成功 · ${keys.length} 键`;
  $('#valid').classList.toggle('error',!valid && !blank);
  $('#valid').classList.toggle('waiting',blank);
  raw.setAttribute('aria-invalid',!valid && !blank);
  $('#clear').disabled=blank;
  $('#restoreDraft').hidden=!blank || !customDraft;
  $('#emptyLayout').hidden=!empty;
  $('#stage').hidden=$('footer').hidden=$('#live').hidden=empty;
  sidebar.hidden=$('#resetParams').hidden=empty;
  all('[data-layer],[data-dimension]').forEach(b=>b.disabled=empty);
  if(empty && document.body.classList.contains('focus'))$('#fullscreen').click();
  $('#live').classList.toggle('stale',!valid);
  $('#live').innerHTML='<i></i>'+(valid?'实时预览':'上次有效预览');
  $('#exportModel').disabled=$('#export').disabled=$('#save').disabled=$('#savePreset').disabled=!valid;
  sidebar.inert=modelBar.inert=!valid;
  $('#resetParams').disabled=!valid;
  updateHistory();
}
function parseText(text) {
  selected=null;
  try {
    const parsed=parseLayout(text);
    if(signature(parsed)!==signature(keys)) {
      doc.edits={};
      view.fit();
    }
    keys=parsed;doc.raw=text;
    showValidation();
  } catch(e) {
    if(!text.trim()){sourceId=null;keys=[];}
    showValidation(e);
  }
  view.setTool('select');
  refresh();
}
function renderDrawing() {
  if(!keys.length)return;
  const layout=arrange(keys,doc.cfg,doc.edits);
  g=drawing(layout,doc.cfg,doc.layer,areas());
  view.render(g,doc.cfg,selected);
  if(model.mode) {
    const drawings=model.mode==='single'?[g]:Object.keys(modelLayers).filter(id=>!model.hidden.has(id))
      .map(id=>id===doc.layer?g:drawing(layout,doc.cfg,id,doc.areas[id]));
    model.render(drawings,doc.cfg);
  }
  renderMergeInfo();
}
function renderMergeInfo() {
  const info=$('#mergeInfo');
  if(info)info.textContent=`${g.foamHoleCount} 孔 → ${g.autoCuts} 孔 · 相切弧 R${f(doc.cfg.minWall/2)} mm`;
  const contacts=$('#contactInfo');
  if(contacts){
    const stats=g.contactStats;
    contacts.hidden=!stats;
    contacts.classList.toggle('error',!!stats?.thin);
    if(stats){
      const summary=stats.merged?`合并 ${stats.merged} 组 · 相切圆弧`:
        stats.limit<limits.contactD[0]?'触点空间不足':`独立孔上限 ${stats.limit.toFixed(2)} mm`;
      contacts.textContent=`最薄处 ${stats.wall.toFixed(3)} mm · ${summary}`;
    }
  }
  const slots=$('#slotInfo');
  if(slots){
    const {count=0,skipped=0}=g.slotStats??{};
    const mode=doc.cfg.slotMode==='dwg'?'自动联排':'已生成';
    slots.textContent=`${mode} ${count} 条 · 跳过 ${skipped} 处`;
  }
  const pcbSlots=$('#pcbSlotInfo');
  if(pcbSlots){
    const {count=0,skipped=0}=g.slotStats??{};
    pcbSlots.textContent=`联排槽 ${count} 条 · 跳过 ${skipped} 处`;
  }
  const areaEdge=$('#areaEdgeInfo');
  if(areaEdge){
    const {opened=0,blocked=0}=g.areaEdgeStats??{};
    const notice=opened||blocked?
      `已消除 ${opened} 处薄壁${blocked?` · ${blocked} 处圆弧空间不足`:''} · 壁厚 ${f(doc.cfg.areaEdgeWall)} mm · 相切弧 R${f(doc.cfg.areaEdgeR)} mm`:'';
    clearTimeout(areaEdgeFadeTimer);
    clearTimeout(areaEdgeHideTimer);
    if(!notice){
      areaEdgeNoticeKey='';
      areaEdge.hidden=true;
      areaEdge.textContent='';
      areaEdge.classList.remove('fading','error');
      return;
    }
    const now=performance.now();
    if(notice!==areaEdgeNoticeKey){
      areaEdgeNoticeKey=notice;
      areaEdgeNoticeAt=now;
    }
    const elapsed=now-areaEdgeNoticeAt;
    areaEdge.classList.toggle('error',blocked>0);
    areaEdge.textContent=notice;
    if(elapsed>=2960){
      areaEdge.hidden=true;
      areaEdge.classList.remove('fading');
      return;
    }
    areaEdge.hidden=false;
    if(elapsed>=2400){
      areaEdge.classList.add('fading');
      areaEdgeHideTimer=setTimeout(()=>{
        areaEdge.hidden=true;
        areaEdge.classList.remove('fading');
      },2960-elapsed);
    }else{
      areaEdge.classList.remove('fading');
      areaEdgeFadeTimer=setTimeout(()=>{
        areaEdge.classList.add('fading');
        areaEdgeHideTimer=setTimeout(()=>{
          areaEdge.hidden=true;
          areaEdge.classList.remove('fading');
        },560);
      },2400-elapsed);
    }
  }
}
function renderPanel() {
  panel.hidden=selected===null;
  if(panel.hidden){panel.innerHTML='';return;}
  if(selected<0) {
    const area=areas()[-1-selected];
    panel.classList.toggle('left',area.areaX>g.w/2);
    panel.innerHTML=areaControls({...area,areaX:valueFor('areaX',true),areaY:valueFor('areaY',true)},-1-selected);
    return;
  }
  const k=g.keys[selected];
  panel.classList.toggle('left',k.cx>g.w/2);
  panel.innerHTML=keyControls(k,doc.cfg,doc.edits[selected]??{},g.origin,doc.layer);
}
function select(id) {
  selected=valid?id:null;renderDrawing();renderPanel();
}
function syncPreset() {
  presetList.value=valid?activePreset():'';
  presetList.options[0].text=!raw.value.trim()?'自定义配列':valid?'未保存配列':'配列格式有误';
  $('#renamePreset').disabled=$('#deletePreset').disabled=!valid || !userPresets.has(sourceId);
  presetList.title=userPresets.get(presetList.value)?.name??'切换预设配列';
}
function refresh() {
  syncPreset();
  if(keys.length) {
    renderDrawing();
    ref=g.reference;
    refreshSettings();
  } else {
    sidebar.replaceChildren();
    modelBar.replaceChildren();
    $('#art').replaceChildren();
  }
  all('[data-layer]').forEach(b=>b.setAttribute('aria-current',b.dataset.layer===doc.layer));
  renderPanel();
}
// Display coordinates relative to the current drawing origin, but store
// offsets from the physical feature so changing origin never moves a cut.
function offset(key) {
  if(Object.hasOwn(g.anchors,key))return g.anchors[key]-g.origin[key.endsWith('X')?0:1];
  for(const {key:prefix} of g.openings){
    if(key===prefix+'X')return -g.origin[0];
    if(key===prefix+'Y')return g.origin[1];
  }
  if(key==='areaX'||key==='areaY')return -g.origin[key==='areaX'?0:1];
  return 0;
}
function valueFor(key,local) {
  if(!local)return f(doc.cfg[key]+offset(key));
  if(selected<0)return f(areas()[-1-selected][key]+offset(key));
  return key==='spacing'?g.keys[selected].stab:g.keys[selected][key];
}
function apply(local,key,value,live=false) {
  if(typeof value==='number' && offset(key))value=f(value-offset(key));
  if(local && selected<0) {
    areas()[-1-selected][key]=value;
  } else if(local) {
    const edit=doc.edits[selected]??={};
    if(key==='flex' && ref && doc.cfg.slotMode==='dwg' && doc.cfg.flex && !g.individualSlots)toast('联排槽已按单键设置重新计算');
    if(key==='stab' && value==='auto')delete edit.stab;
    else edit[key]=value;
  } else {
    setValue(doc.cfg,key,value);
    const earPrefix=key.startsWith('pcbEar')?'pcbEar':'ear';
    const earLayer=earPrefix==='pcbEar'?'pcb':'plate';
    if((key===earPrefix+'Placement' && value==='custom') ||
       (key===earPrefix+'Sides' && doc.cfg[earPrefix+'Placement']==='custom'))
      populateEarPositions(doc.cfg,g.w,g.h,earLayer);
    if(key==='slotMode')for(const edit of Object.values(doc.edits))delete edit.flex;
    if(key==='flip'||key==='verticalFlip'){
      for(const [id,edit] of Object.entries(doc.edits)){
        if(g.keys[id].vertical===(key==='verticalFlip'))delete edit.flip;
      }
    }
    if(key==='reverse')for(const edit of Object.values(doc.edits))delete edit.reverse;
  }
  if(!live){refresh();commit();return;}
  renderDrawing();
  if(!local) {
    sidebar.querySelectorAll('input[type=number]').forEach(input=>{
      if(input!==document.activeElement)input.value=valueFor(input.dataset.cfg,false);
    });
    renderPanel();
  }
}
function refreshSettings(name) {
  if(name) {
    const template=document.createElement('template');
    template.innerHTML=settingsHTML();
    const section=root=>root.querySelector(`[data-section="${name}"]`).closest('section');
    section(sidebar).replaceWith(section(template.content));
  } else {
    sidebar.innerHTML=settingsHTML();
    const scroll=modelBar.querySelector('.rows')?.scrollLeft??0;
    modelBar.innerHTML=modelControls(doc.cfg,closed,model);
    if(model.mode)modelBar.querySelector('.rows').scrollLeft=scroll;
  }
  view.syncToolButtons();
  renderMergeInfo();
}
const sectionEdits={switch:['flex'],stabs:['stab','spacing','flip'],pad:['reverse'],socket:['reverse']};
function showReset(button) {
  clearTimeout(button.resetTimer);
  button.innerHTML=icon('check')+'<span>已重置</span>';
  button.classList.add('done');
  button.resetTimer=setTimeout(()=>{
    button.innerHTML=icon('reset')+'<span>重置数据</span>';
    button.classList.remove('done');
  },1200);
}
function resetSection(name) {
  function finish() {
    selected=null;view.setTool('select');refresh();commit();
    showReset($(`[data-reset-section="${name}"]`));
  }
  if(name==='areas') {
    dialog('重置自定义开槽区',`清空${layers[doc.layer]}的 ${areas().length} 个自定义槽，并恢复板边薄壁检测的默认设置？其他图层不受影响。`,
      '清空开槽',()=>{
        areas().length=0;
        Object.assign(doc.cfg,sectionDefaults.areas);
        finish();
      });
    return;
  }
  Object.assign(doc.cfg,sectionDefaults[name]);
  if(name==='model')model.hidden.clear();
  if(sectionEdits[name])for(const [id,edit] of Object.entries(doc.edits)) {
    for(const key of sectionEdits[name])delete edit[key];
    if(!Object.keys(edit).length)delete doc.edits[id];
  }
  finish();
}
function onControls(root,local) {
  root.onclick=e=>{
    const b=e.target.closest('button');if(!b || !valid)return;
    const {toggle,dir,value,section,keyAction,step}=b.dataset;
    if(b.dataset.resetSection)return resetSection(b.dataset.resetSection);
    if(b.dataset.scroll){
      const rows=modelBar.querySelector('.rows');
      rows.scrollBy({left:Number(b.dataset.scroll)*rows.firstElementChild.getBoundingClientRect().width,behavior:'smooth'});
      return;
    }
    if(b.dataset.visible){
      const id=b.dataset.visible;
      if(!model.hidden.delete(id))model.hidden.add(id);
      refresh();return;
    }
    if(model.mode && (b.dataset.pick || b.dataset.shape || b.dataset.editArea!==undefined)) {
      if(b.dataset.pick)closed2d.delete(b.closest('section').querySelector('[data-section]').dataset.section);
      setDimension(false);
    }
    if(b.dataset.shape || b.dataset.pick) {
      const active=b.getAttribute('aria-pressed')==='true';
      select(null);view.setTool(active?'select':b.dataset.shape??b.dataset.pick);
      if(!active && b.dataset.pick==='origin')toast('选取图纸原点');
    } else if(b.dataset.editArea!==undefined){
      view.setTool('select');select(-1-Number(b.dataset.editArea));
    } else if(b.dataset.removeArea!==undefined)removeArea(Number(b.dataset.removeArea));
    else if(b.hasAttribute('data-duplicate')){
      const area=areas()[-1-selected];
      place({...area,areaX:f(area.areaX+area.areaW+1)});
    } else if(section){
      if(closed.has(section))closed.delete(section);else closed.add(section);
      refreshSettings();
    } else if(toggle)apply(local,toggle,local?!valueFor(toggle,local):!doc.cfg[toggle]);
    else if(dir)apply(local,dir,value==='true');
    else if(keyAction==='close')select(null);
    else if(keyAction==='reset') {
      if(selected<0) {
        const i=-1-selected,{shape,areaX,areaY}=areas()[i];
        place(defaultArea(shape,areaX,areaY),i);
      } else {
        delete doc.edits[selected];select(selected);commit();
      }
      showReset(panel.querySelector('.reset-data'));
    } else if(step) {
      const input=b.closest('.number').querySelector('input');
      const key=input.dataset.cfg;
      apply(local,key,Math.max(+input.min,Math.min(+input.max,f(valueFor(key,local)+Number(step)*Number(input.step)))));
    }
  };
  root.oninput=e=>{
    const input=e.target,key=input.dataset.cfg;
    if(input.type==='color'){apply(local,key,input.value,true);return;}
    if(input.type!=='number')return;
    const good=validateNumber(key,input.valueAsNumber);
    input.setAttribute('aria-invalid',!good);
    if(good)apply(local,key,input.valueAsNumber,true);
  };
  root.onchange=e=>{
    const input=e.target,key=input.dataset.cfg;
    if(input.type==='color')commit();
    if(input.tagName==='SELECT')apply(local,key,input.value);
    else if(input.type==='text' && key)apply(local,key,input.value);
  };
  root.addEventListener('focusout',e=>{
    const input=e.target;
    if(input.type!=='number')return;
    if(input.getAttribute('aria-invalid')==='true')toast(`有效范围：${input.min} 至 ${input.max} mm`);
    input.removeAttribute('aria-invalid');
    input.value=valueFor(input.dataset.cfg,local);
    if(local && selected<0)refreshSettings('areas');
    if(!local && ref!==g.reference) {
      ref=g.reference;
      if(!ref && doc.cfg.flex && doc.cfg.slotMode==='dwg')toast('联排槽已按新轴距重新计算');
      refreshSettings('frame');
    }
    commit();
  });
  root.onkeydown=e=>{if(e.key==='Enter' && ['number','text'].includes(e.target.type))e.target.blur();};
}

function dialog(title,body,ok,run,wide=false) {
  $('#modalTitle').textContent=title;
  $('#modalBody').innerHTML=body;
  const confirm=$('#confirm');
  confirm.innerHTML=ok;confirm.disabled=false;
  confirm.onclick=async()=>{
    if(confirm.disabled)return;
    let result;
    try{
      result=run();
      if(result && typeof result.then==='function'){
        confirm.disabled=true;
        result=await result;
      }
    }catch(error){
      toast(error.message||'操作失败');
      return;
    }finally{
      if(modal.open)confirm.disabled=false;
    }
    if(result!==false)modal.close();
  };
  modal.classList.toggle('wide',wide);modal.showModal();
}
function editRaw() {
  dialog('编辑配列数据','<textarea id="editor" spellcheck="false" aria-label="编辑 KLE Raw"></textarea><div class="parse-note"></div>',
    '应用配列',()=>{raw.value=editing.value;parseText(raw.value);commit();},true);
  editing=$('#editor');editing.value=raw.value;editing.focus();
  editing.oninput=()=>{
    const note=$('.parse-note');
    try {
      const parsed=parseLayout(editing.value);
      note.textContent=`解析成功 · ${parsed.length} 键`;note.classList.remove('error');
      $('#confirm').disabled=false;
    }catch(e){note.classList.add('error');note.textContent=e.message;$('#confirm').disabled=true;}
  };
  editing.oninput();
}
async function loadFile(file) {
  if(!file)return;
  try {
    if(file.size>3000000)throw Error('文件过大');
    const text=await file.text();
    let obj;
    try {obj=JSON.parse(text);}catch {}
    if(!text.trim())throw Error('文件为空');
    const project=obj?.app==='PlateLab'?readProject(obj):{...doc,raw:text,edits:{}};
    activate({...project,sourceId:''});
    commit();toast(`已导入 ${file.name}`);
  }catch(e){toast(`无法导入：${e.message}`);}
}
function exportProject() {
  if(valid)download('PlateLab-project.json',JSON.stringify({app:'PlateLab',...doc},null,2),'application/json');
}
function renderUserPresets() {
  let group=presetList.querySelector('optgroup');
  if(!userPresets.size){group?.remove();return;}
  if(!group){
    group=document.createElement('optgroup');
    group.label='我的预设';
    presetList.append(group);
  }
  group.replaceChildren();
  const sorted=[...userPresets].sort((a,b)=>a[1].name.localeCompare(b[1].name,'zh-CN'));
  for(const [id,{name}] of sorted)group.append(new Option(name,id));
}
function loadUserPresets() {
  userPresets.clear();
  let ids;
  try {ids=Object.keys(localStorage).filter(id=>id.startsWith(presetPrefix));}
  catch {renderUserPresets();return;}
  for(const id of ids){
    try {
      const {name,project}=JSON.parse(localStorage.getItem(id));
      if(typeof name==='string' && name.trim())userPresets.set(id,{name,project:readProject(project)});
    } catch {}
  }
  renderUserPresets();
}
function gitHubState(text,state=''){
  const account=$('#githubAccount'),label=$('#githubSyncState');
  account.dataset.sync=state;
  label.textContent=text;label.dataset.state=state==='error'?'error':state==='ok'?'ok':'';
}
function renderGitHubAccount({status='等待同步',state=''}={}){
  const logged=!!githubAuth;
  $('#githubLogin').hidden=logged;
  $('#githubAccount').hidden=!logged;
  if(!logged){$('#githubAccount').removeAttribute('data-sync');return;}
  const avatar=$('#githubAvatar');
  avatar.hidden=!githubAuth.avatar;
  avatar.onload=()=>{avatar.hidden=false;};
  avatar.onerror=()=>{avatar.hidden=true;};
  if(githubAuth.avatar)avatar.src=githubAuth.avatar;else avatar.removeAttribute('src');
  avatar.alt=githubAuth.login?`@${githubAuth.login}`:'GitHub 头像';
  $('#githubUsername').textContent='@'+githubAuth.login;
  gitHubState(status,state);
}
function presetCore(project){
  try{
    const value=readProject(project);
    return JSON.stringify({raw:value.raw,cfg:value.cfg,edits:value.edits,areas:value.areas});
  }catch{return null;}
}
function reloadPresetsAfterGitHub(){
  const active=sourceId,before=active?userPresets.get(active):null;
  loadUserPresets();
  if(active){
    const after=userPresets.get(active);
    const current=valid?JSON.stringify({raw:doc.raw,cfg:doc.cfg,edits:doc.edits,areas:doc.areas}):null;
    if(!after || (before && presetCore(before.project)!==presetCore(after.project)) || (current && current!==presetCore(after.project)))sourceId=null;
  }
  syncPreset();
}
function scheduleGitHubSync(delay=900){
  if(!githubAuth?.token)return;
  clearTimeout(githubSyncTimer);
  githubSyncTimer=setTimeout(()=>{githubSyncTimer=null;syncGitHub(false);},delay);
}
async function syncGitHub(manual=false){
  if(!githubAuth?.token)return false;
  if(githubSyncing){githubSyncAgain=true;return false;}
  githubSyncing=true;clearTimeout(githubSyncTimer);githubSyncTimer=null;
  gitHubState(manual?'正在同步…':'自动同步…','syncing');
  try{
    const result=await syncPresetGist(githubAuth,{
      onStatus:status=>gitHubState(status==='creating'?'正在创建云端预设…':status==='uploading'?'正在上传预设…':'正在同步…','syncing')
    });
    if(result.gistId && result.gistId!==githubAuth.gistId){
      githubAuth.gistId=result.gistId;saveGitHubAuth(githubAuth);
    }
    if(result.changedLocal)reloadPresetsAfterGitHub();
    const time=new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'});
    gitHubState(`已同步 · ${time}`,'ok');
    if(manual)toast(result.changedRemote?'预设已备份到 GitHub':result.changedLocal?'已从 GitHub 恢复预设':'预设已是最新');
    return true;
  }catch(error){
    if(error.status===401){
      githubAuth=null;clearGitHubAuth();renderGitHubAccount();
      toast('GitHub 授权已失效，请重新登录');
    }else{
      gitHubState('同步失败，请稍后重试','error');
      if(manual)toast(`GitHub 同步失败：${error.message}`);
    }
    return false;
  }finally{
    githubSyncing=false;
    if(githubSyncAgain){githubSyncAgain=false;scheduleGitHubSync(100);}
  }
}
function logoutGitHub(){
  if(!githubAuth)return;
  clearTimeout(githubSyncTimer);githubSyncTimer=null;
  githubAuth=null;clearGitHubAuth();renderGitHubAccount();
  toast('已退出 GitHub 同步，本地预设仍保留');
}
async function adoptGitHubToken(token,user){
  githubAuth={token,login:user.login,name:user.name||user.login,avatar:user.avatar_url||'',gistId:null};
  saveGitHubAuth(githubAuth);
  renderGitHubAccount({status:'正在同步…',state:'syncing'});
  const ok=await syncGitHub(true);
  if(ok)toast('已连接 GitHub，预设已同步');
  return ok;
}
function loginGitHub(){
  if(!GITHUB_OAUTH_PROXY){toast('GitHub 一键登录服务尚未配置');return;}
  let startUrl,oauthOrigin;
  try{
    startUrl=githubOAuthStartUrl();
    oauthOrigin=githubOAuthOrigin();
  }catch(error){
    toast(error.message);
    return;
  }
  const button=$('#githubLogin');
  const popup=window.open(startUrl,'PlateLabGitHubOAuth','popup=yes,width=720,height=780');
  if(!popup){
    toast('浏览器阻止了 GitHub 登录窗口，请允许 PlateLab 弹出窗口后重试');
    return;
  }
  button.disabled=true;
  let settled=false,timer;
  const detach=({closePopup=true,enable=true}={})=>{
    window.removeEventListener('message',onMessage);
    clearInterval(timer);
    if(closePopup && !popup.closed)popup.close();
    if(enable)button.disabled=false;
  };
  const cancel=()=>{
    if(settled)return;
    settled=true;
    detach();
    toast('已取消 GitHub 登录');
  };
  const onMessage=async event=>{
    if(settled || event.origin!==oauthOrigin || event.source!==popup || event.data?.type!=='platelab-github-auth')return;
    settled=true;
    detach();
    const failure=String(event.data.error||'').trim();
    if(failure){
      toast(`GitHub 登录失败：${failure.slice(0,180)}`);
      if(!githubAuth)renderGitHubAccount();
      return;
    }
    const token=typeof event.data.token==='string'?event.data.token:'';
    if(token.length<20 || /\s/.test(token)){
      button.disabled=false;
      toast('GitHub 登录失败：未收到有效凭据');
      return;
    }
    try{
      const user=await githubUser(token);
      await adoptGitHubToken(token,user);
    }catch(error){
      toast(`GitHub 登录失败：${error.message}`);
    }finally{
      button.disabled=false;
      if(!githubAuth)renderGitHubAccount();
    }
  };
  window.addEventListener('message',onMessage);
  timer=setInterval(()=>{if(popup.closed)cancel();},500);
  if(popup.closed)cancel();
}
function editPreset(rename) {
  const current=userPresets.get(sourceId);
  if(!valid || (rename && !current))return;
  dialog(rename?'重命名预设':'保存预设',
    `<label for="presetName">预设名称</label>
    <div class="file-name"><input id="presetName" maxlength="40" autocomplete="off" placeholder="输入预设名称" aria-describedby="presetError"></div>
    <div id="presetError" class="error" role="alert"></div>`,
    '保存',()=>{
      const name=input.value.trim();
      const update=rename || name===current?.name;
      const entry={name,project:rename?current.project:structuredClone(doc),updatedAt:Date.now()};
      let id;
      try {
        id=update?sourceId:presetPrefix+crypto.randomUUID();
        localStorage.setItem(id,JSON.stringify(entry));
      }catch {
        error.textContent='保存失败，请检查浏览器的本地存储权限或剩余空间。';
        return false;
      }
      userPresets.set(id,entry);
      sourceId=id;
      renderUserPresets();syncPreset();commit();
      scheduleGitHubSync();
      toast(rename?'预设已重命名':update?'预设已更新':'预设已保存');
    });
  const input=$('#presetName'),error=$('#presetError'),confirm=$('#confirm');
  const names=new Set(['自定义配列','未保存配列','配列格式有误',...Object.values(presets).map(p=>p.label)].map(n=>n.toLowerCase()));
  for(const [id,entry] of userPresets){
    if(!rename || id!==sourceId)names.add(entry.name.toLowerCase());
  }
  input.value=current?.name??'';
  input.oninput=()=>{
    const name=input.value.trim(),same=name===current?.name;
    error.textContent=!same && names.has(name.toLowerCase())?'预设名称已存在，请更换名称。':'';
    confirm.disabled=!name || !!error.textContent || (rename && same);
    confirm.textContent=rename?'确认重命名':same?'更新预设':current?'另存为新预设':'保存';
  };
  input.onkeydown=e=>{if(e.key==='Enter' && !e.isComposing){e.preventDefault();confirm.click();}};
  input.oninput();input.focus();input.select();
}
function deletePreset() {
  const id=sourceId,entry=userPresets.get(id);
  if(!valid || !entry)return;
  const changed=JSON.stringify(doc)!==JSON.stringify({...entry.project,layer:doc.layer});
  dialog('删除预设',
    `<div id="deletePresetNotice">确定删除预设「${esc(entry.name)}」吗？此操作无法撤销。${changed?'当前未保存的修改也会丢失。':''}</div>
     <div class="error" role="alert"></div>`,
    icon('delete')+'确认删除',()=>{
      try {localStorage.removeItem(id);}
      catch {
        $('#modalBody .error').textContent='删除失败，请检查浏览器的本地存储权限。';
        return false;
      }
      userPresets.delete(id);
      recordPresetDeleted(id);
      renderUserPresets();
      // Skip every revision of this preset, including ones on the redo stack.
      for(const history of [previous,next]){
        for(let i=history.length-1;i>=0;i--){
          if(JSON.parse(history[i]).sourceId===id)history.splice(i,1);
        }
      }
      saved=previous.pop()??JSON.stringify({...fresh(),sourceId:null});
      activate(JSON.parse(saved));persist();
      scheduleGitHubSync();
      toast('预设已删除');
    });
  $('#cancel').focus();
}
const choice=(key,items)=>`<div class="choice">${Object.entries(items).map(([id,text])=>
  `<button data-group="${key}" data-id="${id}">${text}</button>`).join('')}</div>`;
const fileFields=`<label for="fileName">文件名</label>
  <div class="file-name"><input id="fileName" autocomplete="off" maxlength="72" spellcheck="false"><span id="suffix"></span></div>
  <div class="error" id="exportError" role="alert"></div><div class="file-info"></div>`;
function openModelExport() {
  if(!valid || !model.mode)return;
  if(!$('#modelMessage').hidden){toast('没有可导出的实体');return;}
  const fallback=stack==='single'?layers[g.layer]:stack==='explode'?'分解模型':'叠放模型';
  let format='glb',filename;
  const types={glb:'model/gltf-binary',step:'model/step',png:'image/png'};
  dialog('导出 3D','当前可见图层'+choice('modelFormat',{glb:'GLB 模型',step:'STEP 实体',png:'PNG 渲染图'})+fileFields,
    icon('download')+'确认导出',()=>{
      model.exportData(format).then(data=>download(filename,data,types[format]))
        .catch(e=>toast('导出失败：'+e.message));
    });
  const input=$('#fileName'),buttons=all('[data-group=modelFormat]');
  input.placeholder=fallback;
  function update() {
    const {base,invalid}=exportName(input.value);
    filename=`${base||fallback}.${format}`;
    $('#confirm').disabled=!!invalid;
    $('#exportError').textContent=invalid?'文件名含无效字符或保留名称，请更换。':'';
    $('#suffix').textContent='.'+format;
    const canvas=$('#model');
    const info=format==='png'?`${canvas.width} × ${canvas.height} px`:$('#modelInfo').textContent;
    $('.file-info').textContent=filename+'\n'+info+'\n'+[...all('#modelLegend span')].map(el=>el.textContent).join(' · ');
    buttons.forEach(b=>{
      const active=b.dataset.id===format;
      b.classList.toggle('selected',active);b.setAttribute('aria-pressed',active);
    });
  }
  input.oninput=update;
  buttons.forEach(b=>b.onclick=()=>{format=b.dataset.id;update();});
  update();
}
function openExport() {
  if(!valid)return;
  const layout=arrange(keys,doc.cfg,doc.edits);
  const drawings=Object.keys(layers).map(layer=>drawing(layout,doc.cfg,layer,doc.areas[layer]));
  const values={scope:'one',format:'dxf'};
  let plan;
  dialog('导出图纸','图纸范围'+choice('scope',{one:layers[doc.layer],all:icon('zip')+'全部图层'})+
    '文件格式'+choice('format',{dxf:'DXF',dwg:'DWG',svg:'SVG',png:'PNG',both:'DXF + SVG',all:'全部格式'})+
    `<div class="row resolution" hidden><label for="dpi">PNG 分辨率</label><div class="select">
      <select id="dpi"><option value="150">150 DPI</option><option value="300" selected>300 DPI</option><option value="600">600 DPI</option></select>${icon('down')}</div></div>
      ${fileFields}<div class="muted" id="description"></div><div class="notice"></div>`,
    icon('download')+'确认导出',()=>{
      try {exportDrawings(plan,Number($('#dpi').value));}
      catch(e){$('#exportError').textContent='导出失败：'+e.message;return false;}
    });
  const fileName=$('#fileName');
  function check() {
    $('#confirm').disabled=!!plan.invalid || plan.entries.some(({g})=>!g.frame&&!g.cuts.length) ||
      ($('#accept')!==null && !$('#accept').checked);
  }
  function updateFile() {
    const picked=values.scope==='one'?[g]:drawings;
    plan=exportPlan(picked,values.format,fileName.value);
    fileName.placeholder=plan.fallback;
    $('#suffix').textContent='.'+plan.ext;
    $('#exportError').textContent=plan.invalid?'文件名含无效字符或保留名称，请更换。':'';
    const png=plan.formats.includes('png');
    $('.resolution').hidden=!png;
    const size=png?'  ·  '+pixelSize(g,Number($('#dpi').value)).join(' × ')+' px':'';
    const count=plan.ext==='zip'?`  ·  ${plan.entries.length} 个文件`:'';
    const bounds=g.bounds??{l:0,t:0,r:g.w,b:g.h};
    $('.file-info').textContent=`${plan.filename}${count}\n`+
      `${f(bounds.r-bounds.l)} × ${f(bounds.b-bounds.t)} mm${size}\n`+
      `${options.origin[doc.cfg.origin]}  ·  X ${f(g.origin[0])}  Y ${f(g.origin[1])} mm`;
    const cad=plan.formats.filter(type=>type==='dwg'||type==='dxf');
    $('#description').textContent=(cad.length?`${cad.join('、').toUpperCase()}：X 向右，Y 向上。`:'')+
      (plan.formats.includes('svg')?'SVG：X 向右，Y 向下。':'')+
      (png?'PNG：白底黑线。':'')+
      '加工前请核对轴体、卫星轴及 PCB 封装。';
    check();
  }
  const update=()=>{
    const picked=values.scope==='one'?[g]:drawings;
    all('[data-group]').forEach(b=>{
      const active=values[b.dataset.group]===b.dataset.id;
      b.classList.toggle('selected',active);b.setAttribute('aria-pressed',active);
    });
    const warnings=picked.flatMap(d=>d.warnings.map(w=>`${layers[d.layer]}：${esc(w)}`));
    const block=picked.some(d=>!d.frame&&!d.cuts.length);
    $('.notice').innerHTML=warnings.join('<br>')+(warnings.length&&!block?
      '<br><label><input id="accept" type="checkbox"> 已检查提示，仍要导出</label>':'');
    if($('#accept'))$('#accept').onchange=check;
    updateFile();
  };
  fileName.oninput=updateFile;
  $('#dpi').onchange=updateFile;
  all('[data-group]').forEach(b=>b.onclick=()=>{values[b.dataset.group]=b.dataset.id;update();});
  update();
}
function init() {
  all('[data-icon]').forEach(el=>el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon)));
  $('#layers').innerHTML=tabs();
  for(const [id,preset] of Object.entries(presets))presetList.add(new Option(preset.label,id));
  loadUserPresets();
  renderGitHubAccount({status:githubAuth?'等待同步':'',state:''});
  try {
    const draft=localStorage.getItem('PlateLab-custom');
    if(draft)customDraft=JSON.stringify(readProject(JSON.parse(draft)));
  }catch {}
  try {
    const last=localStorage.getItem('PlateLab-v1');
    if(last){
      const project=JSON.parse(last);
      const id=project.sourceId??(project.customMode===true?'':null);
      doc=id==='' && project.raw===''?fresh(''):readProject(project);
      sourceId=userPresets.has(id) || id===''?id:null;
      // Upgrade the old autosaved default only once. Imported projects retain their settings.
      if(project.cfg?.joined!==undefined)doc.cfg.led=defaults.led;
      const builtIn=id==null && presetByRaw.has(doc.raw);
      if(builtIn && !doc.areas.pad.length && (project.version??0)<4){
        const oldDiameter=project.cfg?.contactWall===undefined && doc.cfg.contactD===1.8;
        const oldPad={...sectionDefaults.pad,contactD:oldDiameter?1.8:defaults.contactD,
          contactWall:oldDiameter?defaults.contactWall:.3};
        if(Object.entries(oldPad).every(([key,value])=>doc.cfg[key]===value)){
          doc.cfg.contactD=defaults.contactD;
          doc.cfg.contactWall=defaults.contactWall;
        }
      }
      if(builtIn && (project.version??0)<6 && doc.cfg.stabProfile==='gateron' &&
          !Object.keys(doc.edits).length && Object.values(doc.areas).every(list=>!list.length) &&
          Object.entries(defaults).every(([key,value])=>key==='stabProfile' || doc.cfg[key]===value)){
        doc.cfg.stabProfile=defaults.stabProfile;
      }
      // The reference PCB includes its top/bottom edge slots by default. Update
      // an untouched old autosave, while preserving any deliberate configuration.
      if(builtIn && (project.version??0)<8 && doc.cfg.pcbEarStyle==='none' &&
          !Object.keys(doc.edits).length && Object.values(doc.areas).every(list=>!list.length) &&
          Object.entries(defaults).every(([key,value])=>
            key==='pcbEarStyle' ? doc.cfg[key]==='none' : doc.cfg[key]===value)){
        doc.cfg.pcbEarStyle='gasket';
      }
      doc.layer='plate';
    }
  }catch {}
  activate({...doc,sourceId});commit();
  onControls(sidebar,false);onControls(modelBar,false);onControls(panel,true);
  raw.oninput=()=>parseText(raw.value);
  raw.onblur=commit;
  window.addEventListener('pagehide',commit);
  $('#clear').onclick=()=>{raw.value='';parseText('');raw.focus();};
  $('#restoreDraft').onclick=()=>{
    if(!customDraft)return;
    activate({...JSON.parse(customDraft),sourceId:''});
    commit();
  };
  presetList.onchange=()=>{
    const id=presetList.value,preset=presets[id],entry=userPresets.get(id);
    if(!entry && !preset)return;
    commit();
    if(entry)activate({...structuredClone(entry.project),sourceId:id});
    else activate(fresh(preset.raw));
    commit();
  };
  $('#savePreset').onclick=()=>editPreset(false);
  $('#renamePreset').onclick=()=>editPreset(true);
  $('#deletePreset').onclick=deletePreset;
  $('#githubLogin').onclick=loginGitHub;
  $('#githubSyncNow').onclick=()=>syncGitHub(true);
  $('#githubLogout').onclick=logoutGitHub;
  $('#sample').onclick=()=>{sourceId=null;raw.value=sample;parseText(sample);commit();showReset($('#sample'));};
  $('#edit').onclick=editRaw;
  const openLayout=layoutEditor((text,order,count)=>{
      const edits={};
      if(order)order.forEach((old,i)=>{
        if(Number.isInteger(old)&&doc.edits[old])edits[i]=doc.edits[old];
      });
      if(model.mode)setDimension(false);
      activate({...doc,raw:text,layer:'plate',edits:order?edits:doc.edits,sourceId:order?'':sourceId});
      commit();
      toast(`已导入 ${count} 键 · 定位板`);
    },()=>{
      renderUserPresets();
      if(sourceId&&!userPresets.has(sourceId))sourceId=null;
      syncPreset();
      scheduleGitHubSync();
    },readProject);
  $('#layoutEditor').onclick=()=>openLayout(valid?doc.raw:'',doc.cfg,userPresets,
    false,structuredClone(doc),sourceId);
  $('#newLayout').onclick=()=>openLayout('',doc.cfg,userPresets,true,structuredClone(doc));
  $('#undo').onclick=()=>travel(previous,next);
  $('#redo').onclick=()=>travel(next,previous);
  $('#save').onclick=exportProject;
  $('#load').onclick=$('#importLayout').onclick=()=>$('#file').click();
  $('#file').onchange=e=>{loadFile(e.target.files[0]);e.target.value='';};
  $('#close').onclick=$('#cancel').onclick=()=>modal.close();
  $('#export').onclick=openExport;
  $('#exportModel').onclick=openModelExport;
  $('#warnings').onclick=()=>toast(g.warnings.join('；'));
  $('#resetParams').onclick=()=>{
    model.hidden.clear();
    doc.cfg={...defaults};doc.edits={};selected=null;view.setTool('select');refresh();view.fit();commit();
  };
  all('[data-dimension]').forEach(b=>b.onclick=()=>setDimension(b.dataset.dimension==='3d'));
  all('[data-stack]').forEach(b=>b.onclick=()=>{stack=b.dataset.stack;setDimension(true);});
  $('#layers').onclick=e=>{
    const b=e.target.closest('[data-layer]');if(!b)return;
    doc.layer=b.dataset.layer;selected=null;view.setTool('select');refresh();
    if(saved){
      saved=JSON.stringify({...JSON.parse(saved),layer:doc.layer});
      persist();
    }
  };
  document.onkeydown=e=>{
    if(modal.open||$('#layoutLab').open)return;
    if(e.key==='Delete' && selected<0 && !e.target.matches('textarea,input'))removeArea(-1-selected);
    if(e.key==='Escape'){
      if(selected===null && document.body.classList.contains('focus'))$('#fullscreen').click();
      select(null);view.setTool('select');
    }
    if(!(e.ctrlKey||e.metaKey))return;
    const key=e.key.toLowerCase();
    if(key==='s'){e.preventDefault();exportProject();return;}
    if(e.target.matches('textarea,input'))return;
    if(key==='z'||key==='y'){e.preventDefault();$(key==='y'||e.shiftKey?'#redo':'#undo').click();}
  };
  window.addEventListener('online',()=>{if(githubAuth)scheduleGitHubSync(250);});
  window.addEventListener('offline',()=>{if(githubAuth)gitHubState('网络已断开，等待恢复','error');});
  if(githubAuth)syncGitHub(false);
  initLanguage();
}
init();
