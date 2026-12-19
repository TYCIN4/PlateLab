import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import { mkdir,readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Box3,Vector3 } from 'three';
import assert from 'node:assert/strict';

await mkdir('test-output',{recursive:true});
const browser=await chromium.launch({headless:true,channel:'msedge'});
try {
  const page=await browser.newPage({viewport:{width:1440,height:900},offline:true});
  page.setDefaultTimeout(10000);
  const errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.error(m.text());}});
  const loc=s=>page.locator(s),click=s=>loc(s).click();
  const rotateDown=()=>page.mouse.down({button:'left'}),rotateUp=()=>page.mouse.up({button:'left'});
  async function checkBar(){
    assert.equal(await loc('#settings .model-row').count(),0);
    assert.equal(await loc('#modelSettings .model-row [type=color]').count(),6);
    assert.ok(await loc('#modelSettings').evaluate(bar=>{
      const rows=[...bar.querySelectorAll('.model-row')];
      const boxes=rows.map(el=>el.getBoundingClientRect());
      const strip=bar.querySelector('.rows');
      return bar.getBoundingClientRect().bottom<=document.querySelector('#model').getBoundingClientRect().top &&
        rows.every(row=>{
          const input=row.querySelector('input[type=number]'),unit=input.nextElementSibling;
          const valueBox=input.getBoundingClientRect(),unitBox=unit.getBoundingClientRect();
          return unit.textContent==='mm' && unitBox.width>0 && valueBox.right<=unitBox.left &&
            unitBox.right<=row.getBoundingClientRect().right && input.scrollWidth<=input.clientWidth+1;
        }) &&
        boxes.every((r,i)=>r.y===boxes[0].y && (!i || r.left>=boxes[i-1].right-.1)) &&
        (window.innerWidth<1280 || strip.scrollWidth<=strip.clientWidth+1) &&
        document.documentElement.scrollWidth===window.innerWidth;
    }),`3D toolbar at ${page.viewportSize().width}px`);
  }
  const shot=async name=>{
    await page.waitForTimeout(140);
    await page.screenshot({path:`test-output/model-${name}.png`});
  };
  async function save(format,fixture) {
    await click('#exportModel');
    await click(`[data-group=modelFormat][data-id=${format}]`);
    if(format==='step'){
      assert.equal(await loc('#suffix').textContent(),'.step');
      assert.match(await loc('.file-info').textContent(),/ mm/);
      assert.ok(await loc('#modal').evaluate(m=>m.scrollWidth===m.clientWidth));
      await loc('#fileName').fill('测试模型.STP');
      assert.match(await loc('.file-info').textContent(),/^测试模型\.step\n/);
      await shot('step-'+fixture);
    }
    await loc('#fileName').fill('测试/模型');
    assert.ok(await loc('#confirm').isDisabled());
    await loc('#fileName').fill(`测试模型.${format}`);
    const ready=page.waitForEvent('download');
    await click('#confirm');
    const file=await ready;
    assert.equal(file.suggestedFilename(),`测试模型.${format}`);
    if(fixture)await file.saveAs(`test-output/${fixture}.step`);
    return readFile(await file.path());
  }
  async function checkStep(name,solids,layers){
    const data=(await save('step',name)).toString();
    assert.match(data,/^ISO-10303-21;\nHEADER;/);
    assert.match(data,/END-ISO-10303-21;\s*$/);
    assert.equal(data.match(/MANIFOLD_SOLID_BREP\(/g).length,solids);
    assert.equal(data.match(/ADVANCED_BREP_SHAPE_REPRESENTATION\(/g).length,layers);
    assert.equal(data.match(/NEXT_ASSEMBLY_USAGE_OCCURRENCE\(/g)?.length??0,layers>1?layers:0);
    assert.match(data,/SI_UNIT\(\.MILLI\.,\.METRE\.\)/);
    assert.match(data,/CYLINDRICAL_SURFACE\(/);
    assert.doesNotMatch(data,/NaN|undefined|Infinity/);
    return data;
  }
  async function measure(framed=true) {
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    assert.ok(await loc('#modelMessage').isHidden(),await loc('#modelMessage').textContent());
    const stats=await loc('#model').evaluate(canvas=>{
      const gl=canvas.getContext('webgl2'),{width:w,height:h}=canvas;
      const data=new Uint8Array(w*h*4);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,data);
      let n=0,hash=0,l=w,t=h,r=0,b=0;
      for(let i=0;i<w*h;i++){
        if(data[4*i+3]<220)continue;
        n++;
        const x=i%w,y=Math.floor(i/w);
        l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
        hash=(Math.imul(hash,31)+i+data[4*i+1])|0;
      }
      return {w,h,l,t,r,b,hash,n};
    });
    const {w,h,l,t,r,b,hash,n}=stats;
    assert.ok(n>w*h*.012,JSON.stringify(stats));
    if(framed)assert.ok(l>5 && t>12 && r<w-5 && b<h-12,JSON.stringify(stats));
    return {hash,x:(l+r+1)/2,y:h-(t+b+1)/2,width:r-l+1,height:b-t+1};
  }
  const pixels=async(framed=true)=>(await measure(framed)).hash;
  await page.goto(pathToFileURL('配列编辑器&图纸生成器.html').href);
  await click('[data-dimension="3d"]');
  const start=await pixels();await shot('plate');
  const plateStep=await checkStep('plate',1,1);
  await click('[data-toggle=dogbone]');
  assert.notEqual(await pixels(),start);
  const relieved=await checkStep('dogbone',1,1);
  const cylinders=text=>text.match(/CYLINDRICAL_SURFACE\('',#\d+,0\.5\)/g).length;
  assert.equal(cylinders(relieved)-cylinders(plateStep),6*16);
  await click('[data-toggle=dogbone]');
  assert.equal(await pixels(),start);
  assert.ok(await loc('#legend').isHidden() && await loc('#modelLegend').isVisible());
  await checkBar();
  const profile=loc('#settings [data-cfg=stabProfile]');
  assert.equal(await profile.inputValue(),'dwg');
  await profile.selectOption('gateron');
  assert.notEqual(await pixels(),start);
  await shot('gateron');
  await profile.selectOption('dwg');
  assert.equal(await pixels(),start);
  await click('.summary[data-section=frame]');
  await click('[data-toggle=cornerNotch]');assert.notEqual(await pixels(),start);
  await click('[data-toggle=cornerNotch]');assert.equal(await pixels(),start);
  await click('.summary[data-section=frame]');
  await click('#clear');
  assert.ok(await loc('#model').isHidden() && await loc('#emptyLayout').isVisible());
  await loc('#raw').fill('["A","B","C"]');
  const custom=await pixels();
  assert.notEqual(custom,start);
  await loc('#preset').selectOption('regular');
  await click('#clear');
  await click('#restoreDraft');
  assert.equal(await pixels(),custom);
  await loc('#preset').selectOption('numpad');
  assert.notEqual(await pixels(),start);
  await shot('numpad');
  await loc('#preset').selectOption('split');
  assert.equal(await pixels(),start);
  const rect=await loc('#model').boundingBox(),x=rect.x+rect.width/2,y=rect.y+rect.height/2;
  await page.mouse.move(x,y);await rotateDown();await page.mouse.move(x+63,y+26,{steps:4});await rotateUp();
  assert.notEqual(await pixels(false),start);
  await click('#in');await pixels(false);assert.equal(await loc('#scale').textContent(),'120%');
  await click('#fit');await pixels();
  await page.mouse.move(x,y);await page.waitForTimeout(160);
  assert.equal(await loc('#scale').textContent(),'100%');
  assert.ok(await loc('#fit').evaluate(b=>getComputedStyle(b).backgroundColor===
    getComputedStyle(document.querySelector('#in')).backgroundColor));
  // The base has a symmetric outline and one deliberately off-centre hole.
  await click('[data-layer=base]');
  for(const [key,value] of Object.entries({magnetX:160,magnetY:-48,magnetW:20,magnetH:12,magnetR:3})){
    const input=loc(`[data-cfg=${key}]`);
    await input.fill(String(value));await input.blur();
  }
  const centre=await measure();
  async function holeOffset(radius) {
    const offset=await loc('#model').evaluate((canvas,r)=>{
      const gl=canvas.getContext('webgl2'),d=2*r,data=new Uint8Array(d*d*4);
      gl.readPixels(Math.floor(canvas.width/2)-r,Math.floor(canvas.height/2)-r,d,d,gl.RGBA,gl.UNSIGNED_BYTE,data);
      let x=0,y=0,n=0;
      for(let i=0;i<d*d;i++)if(data[i*4+3]<100){
        x+=i%d+.5-r;y+=r-Math.floor(i/d)-.5;n++;
      }
      return {dx:x/n,dy:y/n,n};
    },radius);
    assert.ok(offset.n>100,JSON.stringify(offset));
    return offset;
  }
  function checkCentre(box,dx,dy) {
    assert.ok(Math.abs(box.x-centre.x-dx)<2 && Math.abs(box.y-centre.y-dy)<2,
      JSON.stringify({centre,box,dx,dy}));
  }
  async function pan(dx,dy) {
    await page.mouse.move(x,y);
    await page.mouse.down({button:'middle'});
    await page.mouse.move(x+dx,y+dy,{steps:4});
    const held=await measure();
    await page.mouse.up({button:'middle'});
    const released=await measure();
    for(const key of ['x','y','width','height'])assert.ok(Math.abs(held[key]-released[key])<=1,`pan release ${key}`);
    assert.equal(await loc('#scale').textContent(),'100%');
    assert.ok(Math.abs(released.width-centre.width)<=1 && Math.abs(released.height-centre.height)<=1);
    return released;
  }
  // From the front, a half-turn must mirror the off-centre hole on just
  // the dragged axis. At 60 degrees only that dimension should shrink.
  await click('[data-angle=top]');
  const face=await measure(),hole=await holeOffset(86);
  for(const horizontal of [true,false]) {
    const move=distance=>page.mouse.move(x+(horizontal?distance:0),y+(horizontal?0:distance),{steps:6});
    await move(0);await rotateDown();
    await move(rect.height/6);
    const tilt=await measure();
    const along=horizontal?'width':'height',across=horizontal?'height':'width';
    assert.ok(Math.abs(tilt[along]/face[along]-.5)<.04,JSON.stringify(tilt));
    assert.ok(Math.abs(tilt[across]-face[across])<2,JSON.stringify(tilt));
    await move(rect.height/2);await rotateUp();
    await measure();
    const back=await holeOffset(86);
    const sign=horizontal?-1:1;
    assert.ok(Math.hypot(back.dx-sign*hole.dx,back.dy+sign*hole.dy)<3,JSON.stringify({hole,back}));
    await click('[data-angle=top]');
    assert.equal(await pixels(),face.hash);
  }
  await click('#fit');
  checkCentre(await pan(34,40),34,40);
  checkCentre(await pan(-12,15),22,55);
  await click('#fit');await measure();
  const {dx,dy}=await holeOffset(64);
  assert.ok(Math.hypot(dx,dy)>25);
  const panned=await pan(-Math.round(dx),-Math.round(dy));
  const before=await holeOffset(36);
  assert.ok(Math.hypot(before.dx,before.dy)<2,JSON.stringify(before));
  await page.mouse.move(x,y);await rotateDown();
  await page.mouse.move(x-48,y-22,{steps:5});await rotateUp();
  const rotated=await measure();
  const after=await holeOffset(36);
  assert.ok(Math.hypot(after.dx,after.dy)<2,JSON.stringify(after));
  assert.ok(Math.hypot(rotated.x-panned.x,rotated.y-panned.y)>5);
  await shot('panned');
  await page.mouse.move(x+290,y+155);
  await page.mouse.wheel(0,300);
  await page.waitForFunction(()=>document.querySelector('#scale').textContent!=='100%');
  const zoomed=await measure();
  assert.ok(zoomed.width<rotated.width && zoomed.x>rotated.x+10);
  await rotateDown();await page.mouse.move(x+390,y+180,{steps:4});await rotateUp();
  const turned=await measure();
  assert.ok(Math.hypot(turned.x-zoomed.x,turned.y-zoomed.y)>5);
  await click('#fit');checkCentre(await measure(),0,0);
  await click('[data-reset-section=base]');
  await click('[data-layer=plate]');
  await click('[data-stack=explode]');const exploded=await pixels();await shot('explode');
  await checkBar();
  for(const width of [1280,1366,1390,1920]){
    await page.setViewportSize({width,height:900});await checkBar();
    if(width===1280)await shot('compact-units');
  }
  await page.setViewportSize({width:1440,height:900});await pixels();
  assert.notEqual(exploded,start);
  assert.deepEqual(await loc('#modelLegend span').allTextContents(),['定位板','填充棉','轴下垫','PCB板框','轴座棉','底棉']);
  assert.equal(await loc('[data-cfg=pcbThickness]').inputValue(),'1.2');
  assert.match(await loc('#modelInfo').textContent(),/6 层 · 总厚度 10\.7 mm/);
  await click('[data-visible=pcb]');
  assert.match(await loc('#modelInfo').textContent(),/5 层 · 总厚度 9\.5 mm/);
  assert.notEqual(await pixels(),exploded);
  await click('[data-visible=pcb]');
  await click('[data-visible=plate]');assert.equal(await loc('#modelLegend span').count(),5);
  const visible=await checkStep('explode',5,5);
  assert.doesNotMatch(visible,/PRODUCT\('plate'/);
  assert.match(visible,/PRODUCT\('pcb'/);
  const binary=await save('glb');
  const glb=await new GLTFLoader().parseAsync(binary.buffer.slice(binary.byteOffset,binary.byteOffset+binary.byteLength),'');
  assert.equal(glb.scene.children.length,5);
  assert.ok(!glb.scene.getObjectByName('定位板'));
  const dims=new Box3().setFromObject(glb.scene).getSize(new Vector3());
  assert.ok(dims.distanceTo(new Vector3(.3476625,.0972,.1190625))<.000001,JSON.stringify(dims));
  const extent=(scene,name)=>new Box3().setFromObject(scene.getObjectByName(name));
  const pcb=extent(glb.scene,'PCB板框');
  assert.ok(Math.abs(pcb.max.y-pcb.min.y-.0012)<1e-7);
  assert.ok(Math.abs(pcb.min.y-extent(glb.scene,'轴座棉').max.y-.022)<1e-7);
  assert.ok(Math.abs(extent(glb.scene,'轴下垫').min.y-pcb.max.y-.022)<1e-7);
  const png=await save('png');
  assert.equal(png.toString('ascii',1,4),'PNG');
  assert.equal(png.readUInt32BE(16),rect.width);
  assert.equal(png.readUInt32BE(20),rect.height);
  assert.ok(await page.evaluate(async data=>{
    const image=await createImageBitmap(new Blob([Uint8Array.from(atob(data),v=>v.charCodeAt(0))],{type:'image/png'}));
    const ctx=new OffscreenCanvas(image.width,image.height).getContext('2d');
    ctx.drawImage(image,0,0);
    const bg=ctx.getImageData(0,0,1,1).data;
    const pixels=ctx.getImageData(image.width/2-15,image.height/2-15,30,30).data;
    return bg.every(v=>v===255) && pixels.some(v=>v<200);
  },png.toString('base64')));
  await loc('[data-cfg=modelGap]').fill('36');await loc('[data-cfg=modelGap]').blur();
  await loc('[data-cfg=plateThickness]').fill('2');await loc('[data-cfg=plateThickness]').blur();
  await click('[data-visible=plate]');await pixels();
  assert.match(await loc('#modelInfo').textContent(),/11\.2 mm/);
  await loc('[data-cfg=pcbThickness]').fill('1.6');await loc('[data-cfg=pcbThickness]').blur();
  assert.match(await loc('#modelInfo').textContent(),/11\.6 mm/);
  await click('[data-reset-section=model]');
  assert.equal(await loc('[data-cfg=modelGap]').inputValue(),'22');
  assert.equal(await loc('[data-cfg=pcbThickness]').inputValue(),'1.2');
  assert.match(await loc('#modelInfo').textContent(),/10\.7 mm/);
  await click('[data-stack=stack]');await pixels();await shot('stack');
  await checkStep('stack',6,6);
  const stacked=await save('glb');
  const {scene}=await new GLTFLoader().parseAsync(stacked.buffer.slice(stacked.byteOffset,stacked.byteOffset+stacked.byteLength),'');
  assert.ok(Math.abs(extent(scene,'PCB板框').min.y-.004)<1e-7);
  assert.ok(Math.abs(extent(scene,'轴下垫').min.y-.0052)<1e-7);
  for(const layer of ['plate','foam','pad','socket','base'])await click(`[data-visible=${layer}]`);
  assert.ok(await loc('[data-visible=pcb]').isDisabled());
  const green=await pixels();await shot('pcb');
  await loc('[data-cfg=pcbColor]').fill('#84382e');
  assert.notEqual(await pixels(),green);
  await click('[data-reset-section=model]');
  await click('[data-stack=single]');
  await loc('[data-cfg=plateColor]').fill('#b24027');
  assert.notEqual(await pixels(),start);
  await click('[data-reset-section=model]');
  assert.equal(await loc('[data-cfg=plateColor]').inputValue(),'#20958c');
  for(const id of ['foam','pad','socket','base','plate']){
    await click(`[data-layer=${id}]`);await pixels();
    if(id==='socket'||id==='base'){
      const initial=await pixels();
      await shot(id+'-default');
      await click(`[data-toggle=${id}Controller]`);
      assert.notEqual(await pixels(),initial);
      await click(`[data-toggle=${id}Controller]`);
      assert.equal(await pixels(),initial);
    }
    if(id==='pad'){
      await loc('[data-cfg=padType]').selectOption('single');await pixels();await shot('pad');
      await checkStep('pads',90,1);
      await loc('[data-cfg=padType]').selectOption('sheet');
    }
  }
  await click('[data-angle=top]');await pixels();await shot('top');
  await page.mouse.move(x,y);await rotateDown();
  await page.mouse.move(x-rect.height/6,y,{steps:6});await rotateUp();
  await pixels();await shot('horizontal');
  await click('[data-angle=bottom]');await pixels();
  await click('[data-angle=iso]');await pixels();
  for(const width of [1024,768,390,360,320]){
    await page.setViewportSize({width,height:844});
    await pixels();
    await checkBar();
    assert.ok(await loc('.layerbar').evaluate(el=>el.scrollWidth<=el.clientWidth),`layerbar ${width}`);
    const modes=await loc('#modelTools').boundingBox(),angles=await loc('.view-tools').boundingBox();
    assert.ok(modes.x+modes.width<angles.x,`toolbars ${width}`);
    if(width===390 || width===320)await shot('width-'+width);
    if(width===390){
      const before=await pixels();
      await page.mouse.move(195,240);await rotateDown();
      await page.mouse.move(213,251,{steps:3});await rotateUp();
      assert.notEqual(await pixels(false),before);
      await click('[data-angle=top]');
      const front=await measure(),box=await loc('#model').boundingBox();
      const touch=await page.context().newCDPSession(page);
      await touch.send('Emulation.setTouchEmulationEnabled',{enabled:true});
      for(const [type,dx] of [['touchStart',0],['touchMove',box.height/6],['touchEnd',0]]){
        await touch.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[
          {x:box.x+box.width/2+dx,y:box.y+box.height/2}
        ]});
      }
      const tilted=await measure();
      assert.ok(Math.abs(tilted.width/front.width-.5)<.04 && Math.abs(tilted.height-front.height)<2,JSON.stringify(tilted));
      await shot('mobile-horizontal');
      await touch.send('Emulation.setTouchEmulationEnabled',{enabled:false});
      await touch.detach();
      await click('#fit');
    }
  }
  await click('[data-stack=explode]');await pixels();await shot('mobile-explode');
  await click('[data-scroll="1"]');
  await page.waitForFunction(()=>document.querySelector('#modelSettings .rows').scrollLeft>100);
  await loc('[data-cfg=pcbThickness]').fill('1.6');await loc('[data-cfg=pcbThickness]').blur();
  await loc('[data-cfg=plateThickness]').fill('2.5');await loc('[data-cfg=plateThickness]').blur();
  await checkStep('mobile',6,6);
  await click('[data-dimension="2d"]');
  assert.ok(await loc('#model').isHidden());
  assert.ok(await loc('#modelLegend').isHidden() && await loc('#modelSettings').isHidden());
  await page.setViewportSize({width:1440,height:900});
  assert.ok(await loc('#legend').isVisible() && await loc('#modelLegend').isHidden());
  await page.setViewportSize({width:320,height:844});
  assert.ok(await loc('#canvas').isVisible());
  assert.equal(await loc('.cut.slot').count(),44);
  await page.reload();
  assert.ok(await loc('#canvas').isVisible());
  await click('.summary[data-section=frame]');
  await click('[data-dimension="3d"]');
  assert.equal(await loc('[data-cfg=plateThickness]').inputValue(),'2.5');
  assert.equal(await loc('[data-cfg=pcbThickness]').inputValue(),'1.6');
  await click('.summary[data-section=frame]');await click('[data-pick=notch]');
  assert.ok(await loc('#canvas').isVisible());
  assert.equal(await loc('[data-pick=notch]').getAttribute('aria-pressed'),'true');
  await click('[data-dimension="3d"]');
  await loc('#raw').fill('["A","B","C"]');await pixels();
  await click('[data-shape=circle]');
  assert.ok(await loc('#canvas').isVisible());
  assert.deepEqual(errors,[]);
  console.log('Offline 3D checks passed');
} finally {await browser.close();}
