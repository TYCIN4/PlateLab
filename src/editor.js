import { readKeyboard,parseLayout } from './layout.js';
import { newBoard,keycap,template,templates,rawText,keyboardRows,orderedKeys,round,boardBounds,keyBounds,linkedLayout,permalink } from './keyboard.js';
import { download } from './export.js';
import { editorCanvas,translate } from './editor-canvas.js';
import { editorPanel,letterInputs } from './editor-panel.js';
import { boardSVG,raster,legendStyle } from './keycaps.js';
import { recordPresetDeleted } from './github.js';

const draftKey='PlateLab-layout-draft';
const presetPrefix='PlateLab-preset:';
const special={
  enter:{height:2,labels:['Enter']},iso:{width:1.25,height:2,x2:-.25,width2:1.5,height2:1,labels:['Enter']},
  caps:{width:1.25,width2:1.75,stepped:true,labels:['Caps Lock']},
  space:{width:6.25,labels:['Space']},space7:{width:7,labels:['Space']},decal:{decal:true,labels:['文字']}
};
const cloneKeys=list=>structuredClone(list).map(k=>{delete k.source;return k;});
function setProp(obj,prop,value){
  const [name,index]=prop.split('.');
  if(index!=null){
    if(name==='default')obj[index==='textColor'?'textColor':'textSize']=[];
    obj[name][index]=value;
  }else{
    if((name==='width'||name==='height')&&obj[name+'2']===obj[name])obj[name+'2']=value;
    obj[name]=value;
  }
}
function action(keys,name){
  const b=boardBounds(keys);
  if(name.startsWith('space')){
    const horizontal=name==='spaceX';
    const [pos,size]=horizontal?['l','w']:['t','h'];
    const list=keys.map(k=>({k,...keyBounds(k)})).sort((a,b)=>a[pos]-b[pos]);
    const gap=(b[size]-list.reduce((sum,k)=>sum+k[size],0))/Math.max(1,list.length-1);
    let at=b[pos];
    for(const item of list){
      const d=at-item[pos];translate(item.k,horizontal?d:0,horizontal?0:d);
      at+=item[size]+gap;
    }
    return;
  }
  for(const k of keys){
    const p=keyBounds(k),first=k.labels.findIndex(Boolean);
    const moves={left:[b.l-p.l,0],right:[b.r-p.r,0],top:[0,b.t-p.t],bottom:[0,b.b-p.b],
      midX:[(b.l+b.r-p.l-p.r)/2,0],midY:[0,(b.t+b.b-p.t-p.b)/2],
      mirrorX:[b.l+b.r-p.l-p.r,0],mirrorY:[0,b.t+b.b-p.t-p.b],normalize:[-b.l,-b.t]};
    if(moves[name])translate(k,...moves[name]);
    if(name==='resetText'){k.textSize=[];k.textColor=[];k.default=keycap().default;}
    if(name==='show')k.ghost=false;
    if(name==='upper'||name==='lower')k.labels=k.labels.map(s=>name==='upper'?s?.toUpperCase():s?.toLowerCase());
    for(const field of ['labels','textColor','textSize']){
      const list=k[field];
      if(name==='clear')k[field]=[];
      if(name==='secondary')k[field]=list.map((v,i)=>i===first?v:null);
      if(name==='front')k[field]=list.slice(0,9);
      if(first>=0&&name.startsWith('place')){
        const i=+name.slice(5);
        [list[i],list[first]]=[list[first],list[i]];
      }
    }
  }
}

export function layoutEditor(apply,presetsChanged=()=>{},normalizeProject=project=>structuredClone(project)){
  const lab=document.querySelector('#layoutLab');
  const $=s=>lab.querySelector(s),all=s=>[...lab.querySelectorAll(s)];
  const panel=$('#labPanel'),menu=$('#labTemplates'),file=$('#labFile'),link=$('#labUrl');
  let board,selected,source,config,active,tab,clipboard=[],draft,noticeTimer,loading,rawError,dirty,savedLayouts;
  let baseProject,activeLayoutId,listMode;
  let past=[],future=[],last;
  const chosen=()=>[...selected].map(i=>board.keys[i]);
  const currentSaved=()=>activeLayoutId?savedLayouts.get(activeLayoutId):null;
  const canvas=editorCanvas({get:()=>({board,selected}),select,commit:finish,update:syncFields,
    chooseLabel:i=>{
      if(rawError)return;
      tab='keys';select([i]);
      $(`[data-prop="labels.${active}"]`).select();
    }});
  const cmd=name=>lab.querySelector(`button[data-cmd="${name}"]`);
  function notice(message){
    const el=$('#labNotice');
    el.textContent=message;el.hidden=false;clearTimeout(noticeTimer);
    noticeTimer=setTimeout(()=>el.hidden=true,3300);
  }
  function controls(){
    $('#labName').textContent=board.meta.name||'未命名配列';
    $('#labApply').disabled=!!rawError||!board.keys.some(k=>!k.decal);
    $('#labExport').disabled=!!rawError||!board.keys.length;
    for(const id of ['copy','duplicate','cut','delete'])cmd(id).disabled=!selected.size;
    cmd('paste').disabled=!clipboard.length;
    cmd('undo').disabled=!past.length&&!rawError;
    cmd('redo').disabled=!future.length;
    cmd('selectAll').disabled=!board.keys.length;
    $('#labSaveLayout').disabled=!!rawError||!board.keys.some(k=>!k.decal);
    $('#labRenameLayout').disabled=!currentSaved();
    $('#labDeleteLayout').disabled=!currentSaved();
    $('#labExportPresets').disabled=!savedLayouts.size;
    if($('#labRawStatus')){
      $('#labRawStatus').textContent=rawError||`解析成功 · ${board.keys.length} 项`;
      $('#labRawStatus').classList.toggle('error',!!rawError);
      $('#labRaw').setAttribute('aria-invalid',!!rawError);
    }
  }
  function renderPanel(){
    all('[data-tab]').forEach(b=>b.setAttribute('aria-selected',b.dataset.tab===tab));
    panel.dataset.page=tab;
    panel.innerHTML=editorPanel(tab,board,selected,active,config);
    panel.scrollTop=0;
    syncFields();controls();
  }
  function syncFields(){
    const keys=chosen();
    if(!keys.length)return;
    for(const el of all('[data-prop]')){
      if(el===document.activeElement||el.dataset.prop.startsWith('meta.'))continue;
      const [field,index]=el.dataset.prop.split('.');
      if(index!=null&&field!=='labels')continue;
      const vals=keys.map(k=>index==null?k[field]:k[field][index]??'');
      const mixed=vals.some(v=>v!==vals[0]);
      if(el.type==='checkbox'){el.indeterminate=mixed;el.checked=!!vals[0];}
      else if(el.type!=='color'){
        el.value=mixed?'':vals[0];
        if(mixed)el.placeholder='混合';
      }
    }
  }
  function render(fit=false){canvas.draw(fit);renderPanel();}
  function select(ids){
    if(rawError)return notice(rawError);
    selected=new Set(ids);
    last.ids=[...selected];
    if(selected.size)active=Math.max(0,chosen().at(-1).labels.findIndex(Boolean));
    render();
  }
  function store(){
    draft={source,board:structuredClone(board)};
    try{
      localStorage.setItem(draftKey,JSON.stringify(draft));
      $('#labDraft').textContent='草稿已保存';
    }catch{$('#labDraft').textContent='仅本次保留';}
  }
  function remember(){
    const data=JSON.stringify(board);
    if(data!==last.data){
      past.push(last);if(past.length>60)past.shift();
      future=[];last={data,ids:[...selected]};store();
    }
    dirty=false;controls();
  }
  function finish(fit=false){
    rawError='';remember();render(fit);
  }
  function undo(back){
    if(rawError){rawError='';render();return;}
    const from=back?past:future,to=back?future:past;
    if(!from.length)return;
    to.push({...last,ids:[...selected]});last=from.pop();
    board=JSON.parse(last.data);selected=new Set(last.ids);store();render(true);
  }
  function replace(data){
    board=data;selected=new Set(board.keys.length?[0]:[]);active=0;
    tab='keys';finish(true);
  }
  function load(text){
    let parsed;
    try{parsed=JSON.parse(text);}catch{}
    const data=readKeyboard(parsed?.app==='PlateLab'?parsed.raw:text);
    if(!data.keys.length)throw Error('配列中没有按键');
    replace(data);
  }
  function applyLayout(){
    if(rawError)return notice(rawError);
    try{
      const raw=rawText(board);
      const keys=parseLayout(raw);
      const same=source.trim()&&rawText(readKeyboard(source))===raw;
      const order=orderedKeys(board).filter(k=>!k.decal).map(k=>k.source);
      apply(same?source:raw,same?null:order,keys.length);
      lab.close();
      if(draft?.source===source){
        draft=null;
        try{localStorage.removeItem(draftKey);}catch{}
      }
    }catch(e){notice(e.message);}
  }
  function add(type){
    const key=keycap(special[type]),n=Number(type)||1;
    if(board.keys.length+n>500)return notice('最多支持 500 个按键');
    const previous=chosen().at(-1)??board.keys.at(-1);
    const b=boardBounds(board.keys);
    let x=previous?keyBounds(previous).r:0,y=previous?keyBounds(previous).t:0;
    const span=Math.max(key.width,key.width2),offset=Math.min(key.x2,0);
    const free=(left,top)=>board.keys.every(k=>{
      const p=keyBounds(k);
      return k.decal||p.b<=top+1e-7||p.t>=top+key.height-1e-7||p.r<=left+1e-7||p.l>=left+span-1e-7;
    });
    if(!free(x,y)||(n>1&&previous)){x=b.l;y=b.b;}
    selected.clear();
    for(let i=0;i<n;i++){
      if(i&&i%15===0){x=b.l;y+=key.height;}
      const next=structuredClone(key);
      next.x=round(x-offset);next.y=round(y);
      selected.add(board.keys.push(next)-1);x+=span;
    }
    tab='keys';active=0;finish(true);
  }
  function duplicate(list){
    if(!list.length)return;
    if(list.length+board.keys.length>500)return notice('最多支持 500 个按键');
    const b=boardBounds(list),all=boardBounds(board.keys);
    selected.clear();
    for(const k of cloneKeys(list)){
      translate(k,0,all.b-b.t);
      selected.add(board.keys.push(k)-1);
    }
    finish(true);
  }
  function command(name){
    if(canvas.busy())return;
    if(name==='undo'||name==='redo')return undo(name==='undo');
    if(name==='revertRaw'){rawError='';render();return;}
    if(name==='copyRaw'){
      const field=$('#labRaw');
      field.select();
      const fallback=()=>notice(document.execCommand('copy')?'Raw 已复制':'已选中 Raw 数据');
      if(navigator.clipboard)navigator.clipboard.writeText(field.value).then(()=>notice('Raw 已复制'),fallback);
      else fallback();
      return;
    }
    if(name==='fit')return canvas.fit();
    if(name==='in'||name==='out')return canvas.zoom(name==='in'?1.2:1/1.2);
    if(['grid','multi','pan'].includes(name)){
      const button=cmd(name),on=button.getAttribute('aria-pressed')!=='true';
      button.setAttribute('aria-pressed',on);
      if(name==='grid')$('#labPaper').toggleAttribute('hidden',!on);
      if(name==='pan')$('#labCanvas').classList.toggle('panning',on);
      return;
    }
    if(rawError)return notice(rawError);
    if(name==='add')return add(1);
    if(name==='selectAll')return select(board.keys.map((_,i)=>i));
    if(name==='paste')return duplicate(clipboard);
    if(!selected.size)return;
    if(name==='duplicate')return duplicate(chosen());
    if(name==='copy'||name==='cut'){
      clipboard=cloneKeys(chosen());controls();
      if(name==='copy')return notice(`已复制 ${clipboard.length} 个按键`);
    }
    if(name==='cut'||name==='delete'){
      board.keys=board.keys.filter((_,i)=>!selected.has(i));selected.clear();finish();
    }
  }
  function panelValue(el){
    const field=el.dataset.prop;
    let value=el.type==='checkbox'?el.checked:el.value;
    if(el.type==='number'){
      value=el.valueAsNumber;
      if(!Number.isFinite(value)||value<+el.min||value>+el.max)return false;
    }
    if(field==='meta.css'){
      try{legendStyle(value);}catch(e){el.title=e.message;return false;}
    }
    if(field.startsWith('meta.'))setProp(board,field,value);
    else{
      const keys=chosen(),lastKey=keys.at(-1);
      const delta=value-lastKey?.[field];
      for(const k of keys){
        if(field==='x'||field==='y')k[field]=round(k[field]+delta);
        else setProp(k,field,value);
      }
    }
    dirty=true;canvas.draw();controls();syncFields();
    return true;
  }
  panel.onfocusin=e=>{
    const prop=e.target.dataset.prop;
    if(!prop?.startsWith('labels.'))return;
    active=+prop.split('.')[1];
    all('.lab-labels input').forEach((el,i)=>el.classList.toggle('chosen',i===active));
    $('#labLetter').innerHTML=letterInputs(chosen().at(-1),active);
  };
  panel.oninput=e=>{
    const el=e.target;
    if(el.id==='labRaw'){
      try{
        const data=el.value.trim()?readKeyboard(el.value):newBoard();
        const prev=orderedKeys(board);
        data.keys.forEach((k,i)=>{
          const old=prev[i];
          if(old&&old.x===k.x&&old.y===k.y&&old.rotation_angle===k.rotation_angle)k.source=old.source;
        });
        board=data;selected.clear();dirty=true;rawError='';canvas.draw(true);
      }catch(err){rawError=err.message;}
      controls();
    }else if(el.dataset.prop)el.setAttribute('aria-invalid',!panelValue(el));
  };
  panel.onchange=e=>{
    if(e.target.id==='labRaw'){if(!rawError)remember();return;}
    if(e.target.getAttribute('aria-invalid')==='true')notice(e.target.title||'输入值超出范围');
    if(dirty)remember();
  };
  panel.onfocusout=e=>{
    const el=e.target;
    if(el.dataset.prop&&el.getAttribute('aria-invalid')==='true'){
      const [key,index]=el.dataset.prop.split('.');
      const obj=key==='meta'?board:chosen().at(-1);
      el.value=(index==null?obj[key]:obj[key][index])??'';
      el.removeAttribute('aria-invalid');
    }
  };
  lab.addEventListener('click',e=>{
    const button=e.target.closest('button');
    if(!e.target.closest('.lab-file'))formats(false);
    if(!button)return;
    const data=button.dataset;
    if(data.cmd)command(data.cmd);
    if(data.tab){
      if(rawError)return notice(rawError);
      tab=data.tab;renderPanel();
    }
    if(data.action){
      action(selected.size?chosen():board.keys,data.action);finish(true);
    }
    if(data.paint||data.glyph){
      for(const k of chosen()){
        if(data.glyph)k.labels[active]=data.glyph;
        else setProp(k,e.ctrlKey||e.metaKey?'default.textColor':'color',data.paint);
      }
      finish();
    }
    if(data.formatLab){formats(false);save(data.formatLab).catch(e=>notice(e.message));}
  });
  async function save(format){
    if(rawError||!board.keys.length)return;
    if(format==='link'){
      const url=permalink(board);
      try{await navigator.clipboard.writeText(url);notice('KLE 链接已复制');}
      catch{showLink(true);$('#gistLink').value=url;$('#gistLink').select();notice('已选中 KLE 链接');}
      return;
    }
    const name=(board.meta.name||'PlateLab').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,90);
    const types={json:'application/json',txt:'text/plain',svg:'image/svg+xml',jpg:'image/jpeg',png:'image/png'};
    let data;
    if(format==='json')data=JSON.stringify(keyboardRows(board),null,2);
    else if(format==='txt')data=rawText(board);
    else{
      data=boardSVG(board);
      if(format!=='svg')data=await raster(data,format);
    }
    download(`${name}${format==='json'?'.kbd':''}.${format}`,data,types[format]);
  }
  function formats(show){
    $('#labFormats').hidden=!show;$('#labExport').setAttribute('aria-expanded',show);
  }
  function showLink(show){
    link.hidden=!show;$('#labLink').setAttribute('aria-expanded',show);
    if(show)$('#gistLink').focus();
    else loading?.abort();
  }
  $('#labExport').onclick=()=>formats($('#labFormats').hidden);
  $('#labLink').onclick=()=>showLink(link.hidden);
  link.onsubmit=async e=>{
    e.preventDefault();
    const request=loading=new AbortController();
    const buttons=[...link.querySelectorAll('button')];
    buttons.forEach(b=>b.disabled=true);
    const timeout=setTimeout(()=>request.abort(),15000);
    try{
      const text=await linkedLayout($('#gistLink').value,request.signal);
      if(!lab.open||request.signal.aborted)return;
      load(text);showLink(false);
      if(e.submitter?.value==='jump')applyLayout();
    }catch(err){
      if(!link.hidden)notice(err.name==='TypeError'||request.signal.aborted?'链接读取失败，请检查网络或导入本地 JSON':err.message);
    }finally{
      clearTimeout(timeout);buttons.forEach(b=>b.disabled=false);
      loading=null;
    }
  };
  $('#labLoad').onclick=()=>file.click();
  file.onchange=async()=>{
    const selected=file.files[0];file.value='';
    if(!selected)return;
    try{
      if(selected.size>10000000)throw Error('文件过大');
      const text=await selected.text();
      let parsed;
      try{parsed=JSON.parse(text);}catch{}
      if(parsed?.app==='PlateLab'&&parsed.type==='presets'){
        await importPresetBackup(parsed);
        return;
      }
      if(lab.open)load(text);
    }catch(e){notice(e.message);}
  };
  $('#labAddType').onchange=e=>{
    if(!rawError)add(e.target.value);else notice(rawError);
    e.target.value='';
  };
  function current(){
    const data=source.trim()?readKeyboard(source):newBoard();
    let i=0;
    for(const k of data.keys)if(!k.decal)k.source=i++;
    return data;
  }
  function renderLayoutList(value=activeLayoutId||''){
    menu.replaceChildren(new Option('选择配列',''),new Option('新建空白配列','blank'),
      new Option('当前图纸配列','current'));
    menu.options[0].disabled=true;
    if(draft)menu.add(new Option('恢复编辑草稿','draft'));
    const builtIn=document.createElement('optgroup');
    builtIn.label='内置配列';
    for(const [id,item] of Object.entries(templates))builtIn.append(new Option(item.label,id));
    menu.append(builtIn);
    if(savedLayouts.size){
      const group=document.createElement('optgroup');
      group.label='已保存配列';
      for(const [id,{name}] of [...savedLayouts].sort((a,b)=>a[1].name.localeCompare(b[1].name,'zh-CN')))
        group.append(new Option(name,id));
      menu.append(group);
    }
    menu.value=[...menu.options].some(option=>option.value===value)?value:'current';
  }
  function closeLayoutDialog(){
    $('#labListOverlay').hidden=true;
    listMode=null;
    $('#labListConfirm').classList.remove('danger');
    if(lab.open)$('#labCanvas').focus({preventScroll:true});
  }
  function layoutNameError(){
    const name=$('#labListName').value.trim().toLowerCase();
    if(!name)return '请输入配列名称。';
    const fixed=['配列列表','选择配列','新建空白配列','当前图纸配列','恢复编辑草稿',
      ...Object.values(templates).map(item=>item.label)];
    if(fixed.some(value=>value.toLowerCase()===name))return '该名称已被内置配列使用，请更换名称。';
    for(const [id,entry] of savedLayouts)
      if(id!==activeLayoutId && entry.name.trim().toLowerCase()===name)
        return '已有同名配列，请更换名称。';
    return '';
  }
  function updateLayoutDialog(){
    if(listMode==='delete')return;
    const error=layoutNameError(),current=currentSaved();
    const same=listMode==='rename' && current?.name===$('#labListName').value.trim();
    $('#labListError').textContent=error;
    $('#labListConfirm').disabled=!!error||same;
    $('#labListConfirm').textContent=listMode==='rename'?'确认重命名':
      current?.name===$('#labListName').value.trim()?'更新配列':'保存';
  }
  function openLayoutDialog(mode){
    if(mode!=='save'&&!currentSaved())return;
    if(mode==='save'&&(!board.keys.some(k=>!k.decal)||rawError))return;
    listMode=mode;
    const current=currentSaved(),deleting=mode==='delete';
    $('#labListTitle').textContent=deleting?'删除配列':mode==='rename'?'重命名配列':'保存配列';
    $('#labListLabel').hidden=deleting;
    $('#labListName').hidden=deleting;
    $('#labListMessage').hidden=!deleting;
    $('#labListMessage').textContent=deleting?`确定删除「${current.name}」吗？此操作无法撤销。`:'';
    $('#labListError').textContent='';
    $('#labListConfirm').classList.toggle('danger',deleting);
    $('#labListConfirm').textContent=deleting?'确认删除':mode==='rename'?'确认重命名':'保存';
    if(!deleting){
      $('#labListName').value=current?.name??board.meta.name??'';
      updateLayoutDialog();
      $('#labListError').textContent='';
    }
    $('#labListOverlay').hidden=false;
    if(deleting)$('#labListConfirm').focus();
    else{$('#labListName').focus();$('#labListName').select();}
  }
  function submitLayoutDialog(e){
    e.preventDefault();
    if(!listMode)return;
    const mode=listMode;
    const current=currentSaved(),idBefore=activeLayoutId;
    if(mode==='delete'){
      try{localStorage.removeItem(idBefore);}
      catch{$('#labListError').textContent='删除失败，请检查浏览器的本地存储权限。';return;}
      recordPresetDeleted(idBefore);
      savedLayouts.delete(idBefore);
      activeLayoutId=null;
      controls();
      presetsChanged();
      renderLayoutList('');
      closeLayoutDialog();
      notice(`已删除配列「${current.name}」`);
      return;
    }
    const name=$('#labListName').value.trim();
    updateLayoutDialog();
    if($('#labListConfirm').disabled)return;
    let id=activeLayoutId,entry;
    if(mode==='rename'){
      entry={name,project:structuredClone(current.project),updatedAt:Date.now()};
    }else{
      try{parseLayout(rawText(board));}
      catch{return notice('当前配列没有可保存的机械按键');}
      const project=structuredClone(baseProject??{});
      project.raw=rawText(board);
      project.layer='plate';
      project.edits={};
      entry={name,project,updatedAt:Date.now()};
      if(current?.name!==name)id=presetPrefix+crypto.randomUUID();
    }
    try{localStorage.setItem(id,JSON.stringify(entry));}
    catch{$('#labListError').textContent='保存失败，请检查浏览器的本地存储权限或剩余空间。';return;}
    savedLayouts.set(id,entry);
    activeLayoutId=id;
    baseProject=structuredClone(entry.project);
    controls();
    presetsChanged();
    renderLayoutList(id);
    const message=mode==='rename'?'配列已重命名':current?.name===name?'配列已更新':`已保存配列「${name}」`;
    closeLayoutDialog();
    notice(message);
  }
  menu.onchange=()=>{
    const id=menu.value;
    activeLayoutId=savedLayouts.has(id)?id:null;
    if(savedLayouts.has(id)){
      const entry=savedLayouts.get(id);
      baseProject=structuredClone(entry.project);
      load(entry.project.raw);
    }else if(id==='draft'&&draft){
      const data=structuredClone(draft.board);
      if(source!==draft.source)for(const k of data.keys)delete k.source;
      replace(data);
    }else replace(id==='current'?current():id==='blank'?newBoard():template(id));
    controls();
  };
  $('#labSaveLayout').onclick=()=>openLayoutDialog('save');
  $('#labRenameLayout').onclick=()=>openLayoutDialog('rename');
  $('#labDeleteLayout').onclick=()=>openLayoutDialog('delete');
  async function importPresetBackup(backup){
    if(backup?.app!=='PlateLab'||backup.type!=='presets'||backup.version!==1||!Array.isArray(backup.presets))
      throw Error('这不是支持的 PlateLab 全部预设备份文件');
    if(!backup.presets.length)throw Error('备份文件中没有预设');
    const fixed=new Set(['配列列表','选择配列','新建空白配列','当前图纸配列','恢复编辑草稿',
      ...Object.values(templates).map(item=>item.label.toLowerCase())]);
    const occupied=new Set([...savedLayouts.values()].map(entry=>entry.name.trim().toLowerCase()));
    const prepared=[],pending=new Set();
    let skipped=0;
    for(const [index,item] of backup.presets.entries()){
      const name=typeof item?.name==='string'?item.name.trim():'';
      if(!name||name.length>40)throw Error(`第 ${index+1} 个预设名称无效`);
      let project;
      try{project=normalizeProject(item.project);}
      catch(error){throw Error(`第 ${index+1} 个预设「${name}」无效：${error.message}`);}
      const key=name.toLowerCase();
      if(fixed.has(key)||occupied.has(key)||pending.has(key)){
        skipped++;
        continue;
      }
      pending.add(key);
        prepared.push({name,project,updatedAt:Date.now()});
    }
    const written=[];
    try{
      for(const entry of prepared){
        const id=presetPrefix+crypto.randomUUID();
        localStorage.setItem(id,JSON.stringify(entry));
        written.push([id,entry]);
      }
    }catch(error){
      for(const [id] of written){try{localStorage.removeItem(id);}catch{}}
      throw Error('导入失败，请检查浏览器本地存储空间');
    }
    for(const [id,entry] of written)savedLayouts.set(id,entry);
    presetsChanged();
    renderLayoutList(activeLayoutId||'');
    controls();
    notice(`已导入 ${written.length} 个预设${skipped?`，跳过 ${skipped} 个同名或内置项`:''}`);
  }
  $('#labExportPresets').onclick=()=>{
    if(!savedLayouts.size)return;
    const presets=[...savedLayouts]
      .sort((a,b)=>a[1].name.localeCompare(b[1].name,'zh-CN'))
      .map(([,entry])=>({name:entry.name,project:structuredClone(entry.project)}));
    const exportedAt=new Date().toISOString();
    const stamp=exportedAt.slice(0,19).replace(/[-:T]/g,'');
    const data={app:'PlateLab',type:'presets',version:1,exportedAt,presets};
    download(`PlateLab-presets-${stamp.slice(0,8)}-${stamp.slice(8)}.json`,JSON.stringify(data,null,2),'application/json');
    notice(`已导出 ${presets.length} 个已保存预设`);
  };
  $('#labListCancel').onclick=closeLayoutDialog;
  $('#labListName').oninput=updateLayoutDialog;
  $('#labListDialog').onsubmit=submitLayoutDialog;
  $('#labListOverlay').onclick=e=>{if(e.target===$('#labListOverlay'))closeLayoutDialog();};
  $('#labApply').onclick=applyLayout;
  $('#labBack').onclick=()=>lab.close();
  lab.onclose=()=>{loading?.abort();if(dirty)remember();};
  window.addEventListener('keydown',e=>{
    if(!lab.open)return;
    const ctrl=e.ctrlKey||e.metaKey,key=e.key.toLowerCase();
    const direction=({ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]})[e.code]
      ||({arrowup:[0,-1],arrowdown:[0,1],arrowleft:[-1,0],arrowright:[1,0]})[key];
    const editingText=e.target?.matches?.('textarea,input:not([type=number]):not([type=range]):not([type=checkbox]):not([type=radio]):not([type=color])');
    if(direction&&selected.size&&!rawError&&$('#labListOverlay').hidden&&!editingText){
      e.preventDefault();
      const step=e.shiftKey?1:canvas.grid();
      chosen().forEach(k=>translate(k,direction[0]*step,direction[1]*step));
      finish();
      $('#labCanvas').focus({preventScroll:true});
      return;
    }
    if(e.isComposing)return;
    if(key==='escape'){
      e.preventDefault();
      if(!$('#labListOverlay').hidden)closeLayoutDialog();
      else if(!$('#labFormats').hidden)formats(false);
      else if(!link.hidden)showLink(false);
      else if(selected.size&&!rawError)select([]);
      else lab.close();
      return;
    }
    if(ctrl&&key==='s'){e.preventDefault();save('json').catch(e=>notice(e.message));return;}
    if(e.target.matches('input,textarea,select')){
      if(key==='enter'&&e.target.matches('[data-prop]:not(textarea)'))e.target.blur();
      return;
    }
    const name=ctrl?{z:e.shiftKey?'redo':'undo',y:'redo',x:'cut',c:'copy',v:'paste',a:'selectAll',d:'duplicate'}[key]:
      {delete:'delete',backspace:'delete',insert:'add'}[key];
    if(name){e.preventDefault();command(name);return;}
  },true);
  for(const b of all('button[title]'))if(!b.textContent.trim())b.setAttribute('aria-label',b.title);
  return (text,cfg,presets,blank=false,project=null,layoutId=null)=>{
    source=text;config=cfg;savedLayouts=presets;tab='keys';active=0;dirty=false;rawError='';
    baseProject=project?structuredClone(project):null;
    activeLayoutId=presets.has(layoutId)?layoutId:null;
    past=[];future=[];
    formats(false);showLink(false);$('#labNotice').hidden=true;$('#labListOverlay').hidden=true;listMode=null;
    try{
      const stored=JSON.parse(localStorage.getItem(draftKey));
      if(stored?.board){
        readKeyboard(rawText(stored.board)||'[]');
        draft=stored;
      }
    }catch{}
    renderLayoutList(activeLayoutId||'');
    const resume=!blank&&draft?.source===source;
    board=blank?newBoard():resume?structuredClone(draft.board):current();
    selected=new Set(board.keys.length?[0]:[]);
    last={data:JSON.stringify(board),ids:[...selected]};
    $('#labDraft').textContent=resume?'已恢复草稿':'';
    lab.showModal();render(true);$('#labCanvas').focus();
  };
}
