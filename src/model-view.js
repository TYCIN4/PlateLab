import {
  Box3, DirectionalLight, HemisphereLight, Mesh, MeshStandardMaterial, MOUSE, OrthographicCamera,
  PCFSoftShadowMap, Plane, PlaneGeometry, PointLight, Raycaster, Scene, ShadowMaterial, Vector3, WebGLRenderer
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { modelGeometry } from './model.js';
import { f,modelLayers } from './geometry.js';
import { step } from './step.js';

const $=s=>document.querySelector(s);
const canvas=$('#model'),message=$('#modelMessage');
const angles={iso:[.43,1.18,1],top:[0,1,.00001],bottom:[0,-1,.00001]};

class ViewControls extends OrbitControls {
  update(deltaTime) {
    // Consume Three's mouse and touch deltas in camera space before the
    // fixed-up orbit step. The drag axis stays in the screen plane.
    const {phi,theta}=this._sphericalDelta;
    if(phi || theta) {
      const camera=this.object,radius=camera.position.distanceTo(this.target);
      const axis=new Vector3(phi,theta,0);
      const angle=axis.length();
      camera.rotateOnAxis(axis.normalize(),angle);
      camera.position.set(0,0,radius).applyQuaternion(camera.quaternion).add(this.target);
      camera.up.set(0,1,0).applyQuaternion(camera.quaternion);
      this._sphericalDelta.set(0,0,0);
    }
    return super.update(deltaTime);
  }
}

export function createModelView() {
  const scene=new Scene(),camera=new OrthographicCamera(-1,1,1,-1,.01,10000);
  const cache=new Map(),bounds=new Box3(),size=new Vector3(),parts=[];
  const key=new DirectionalLight(0xfffaf1,1.8);
  const fill=new PointLight(0xc7eaff,1);
  const floor=new Mesh(new PlaneGeometry(1,1),new ShadowMaterial({opacity:.15}));
  floor.rotation.x=-Math.PI/2;
  floor.receiveShadow=true;
  key.castShadow=true;
  key.shadow.mapSize.set(2048,2048);
  key.shadow.bias=-.00012;
  scene.add(floor,key,fill,new HemisphereLight(0xffffff,0xd5e2f2,1.45));
  const picker=new Raycaster(),priorTarget=new Vector3();
  let renderer,orbit,frame,extent=1,refit=true;
  const model={mode:'',hidden:new Set(),start,render,fit,zoom,resize,exportData};

  function start(mode) {
    if(mode && !renderer) {
      const context=canvas.getContext('webgl2',{antialias:true,alpha:true,preserveDrawingBuffer:true});
      if(!context)throw Error('3D 预览需要 WebGL 2，请开启浏览器硬件加速');
      renderer=new WebGLRenderer({canvas,context,alpha:true,antialias:true,preserveDrawingBuffer:true});
      renderer.setPixelRatio(Math.min(window.devicePixelRatio,2));
      renderer.shadowMap.enabled=true;
      renderer.shadowMap.type=PCFSoftShadowMap;
      renderer.shadowMap.autoUpdate=false;
      orbit=new ViewControls(camera,canvas);
      orbit.mouseButtons.LEFT=MOUSE.ROTATE;
      orbit.mouseButtons.MIDDLE=MOUSE.PAN;
      canvas.addEventListener('pointerdown',e=>{if(e.button===1)e.preventDefault();});
      // Panning and zooming towards the pointer both shift OrbitControls' target.
      orbit.addEventListener('start',()=>priorTarget.copy(orbit.target));
      orbit.addEventListener('end',focusCentre);
      orbit.minZoom=.15;orbit.maxZoom=30;
      orbit.zoomToCursor=true;
      orbit.addEventListener('change',repaint);
      document.querySelectorAll('[data-angle]').forEach(b=>b.onclick=()=>fit(b.dataset.angle));
    }
    model.mode=mode;
    if(orbit)orbit.enabled=!!mode;
    $('article').classList.toggle('is3d',!!mode);
    $('#legend').hidden=!!mode;
    $('#modelLegend').hidden=!mode;
    message.hidden=true;
    refit=true;
    document.querySelectorAll('[data-stack]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.stack===mode));
  }

  function focusCentre() {
    if(!model.mode || bounds.isEmpty() || priorTarget.equals(orbit.target))return;
    // Only adjust depth along the centre ray, without shifting the image.
    camera.updateMatrixWorld();
    picker.setFromCamera({x:0,y:0},camera);
    const parts=[...cache.values()].filter(mesh=>mesh.visible);
    let point=picker.intersectObjects(parts,false)[0]?.point;
    if(!point) {
      // Through a switch opening, use the board mid-plane. In empty space
      // retain OrbitControls' centre instead of chasing a distant intersection.
      const mid=new Plane(new Vector3(0,1,0),-(bounds.min.y+bounds.max.y)/2);
      point=picker.ray.intersectPlane(mid,new Vector3());
      if(!point || !bounds.containsPoint(point))return;
    }
    camera.position.sub(orbit.target).add(point);
    orbit.target.copy(point);
    camera.updateMatrixWorld();
  }

  function repaint() {
    if(!model.mode || frame)return;
    frame=requestAnimationFrame(()=>{
      frame=null;
      if(!model.mode || bounds.isEmpty())return;
      floor.visible=camera.position.y>orbit.target.y;
      $('#scale').textContent=Math.round(camera.zoom*100)+'%';
      renderer.render(scene,camera);
    });
  }

  function resize() {
    if(!model.mode || bounds.isEmpty())return;
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w || !h)return;
    if(canvas.width!==Math.floor(w*renderer.getPixelRatio()) || canvas.height!==Math.floor(h*renderer.getPixelRatio()))
      renderer.setSize(w,h,false);
    // Project the full bounding box onto the camera axes, reserving room for the toolbars.
    camera.updateMatrixWorld();
    const m=camera.matrixWorld.elements;
    const span=i=>size.x*Math.abs(m[i])+size.y*Math.abs(m[i+1])+size.z*Math.abs(m[i+2]);
    const ratio=Math.max(span(0)/(.89*w),span(4)/Math.max(40,h-(w<650?106:162)));
    camera.left=-w*ratio/2;camera.right=-camera.left;
    camera.top=h*ratio/2;camera.bottom=-camera.top;
    camera.updateProjectionMatrix();
    repaint();
  }
  function zoom(factor) {
    camera.zoom=Math.max(orbit.minZoom,Math.min(orbit.maxZoom,camera.zoom*factor));
    camera.updateProjectionMatrix();repaint();
  }
  function fit(angle='iso') {
    if(!model.mode || bounds.isEmpty())return;
    camera.zoom=1;
    bounds.getCenter(orbit.target);
    camera.up.set(0,1,0);
    camera.position.set(...angles[angle]).normalize().multiplyScalar(extent*3).add(orbit.target);
    camera.lookAt(orbit.target);
    orbit.update();resize();
  }

  function part(g,cfg) {
    const id=g.layer,signature=JSON.stringify([g.w,g.h,g.frame,g.cuts]);
    let mesh=cache.get(id);
    if(mesh?.userData.signature!==signature) {
      if(mesh) {
        scene.remove(mesh);mesh.geometry.dispose();mesh.material.dispose();cache.delete(id);
      }
      const geometry=modelGeometry(g);
      if(!geometry)return null;
      const metal=id==='plate';
      mesh=new Mesh(geometry,new MeshStandardMaterial({metalness:metal ? .28 : .02,roughness:metal ? .49 : .86}));
      mesh.userData.signature=signature;
      mesh.rotation.x=-Math.PI/2;
      mesh.castShadow=mesh.receiveShadow=true;
      cache.set(id,mesh);
      scene.add(mesh);
    }
    mesh.material.color.set(cfg[id+'Color']);
    mesh.scale.z=cfg[id+'Thickness'];
    mesh.visible=true;
    return mesh;
  }

  async function exportData(format) {
    if(bounds.isEmpty())throw Error('没有可导出的实体');
    if(format==='step')return step(parts);
    if(format==='glb') {
      const output=new Scene();
      for(const [layer,mesh] of cache) {
        if(!mesh.visible)continue;
        // Only visible parts, in metres, without studio lights or the shadow plane.
        const part=new Mesh(mesh.geometry,mesh.material);
        part.name=modelLayers[layer];
        part.position.copy(mesh.position).multiplyScalar(.001);
        part.quaternion.copy(mesh.quaternion);
        part.scale.copy(mesh.scale).multiplyScalar(.001);
        output.add(part);
      }
      return new GLTFExporter().parseAsync(output,{binary:true});
    }
    const image=document.createElement('canvas');
    image.width=canvas.width;image.height=canvas.height;
    const ctx=image.getContext('2d');
    ctx.fillStyle=getComputedStyle(canvas.parentElement).backgroundColor;
    ctx.fillRect(0,0,image.width,image.height);
    ctx.drawImage(canvas,0,0);
    const blob=await new Promise(resolve=>image.toBlob(resolve,'image/png'));
    if(!blob)throw Error('无法生成渲染图');
    return blob;
  }

  function render(drawings,cfg) {
    if(!model.mode)return;
    const gap=model.mode==='explode'?cfg.modelGap:0;
    const old=size.clone(),legend=[];
    let height=0,thickness=0;
    bounds.makeEmpty();
    parts.length=0;
    for(const mesh of cache.values())mesh.visible=false;
    try {
      for(const g of drawings.slice().reverse()) {
        const mesh=part(g,cfg);
        if(!mesh)continue;
        mesh.position.y=height;
        parts.push({drawing:g,z:height,thickness:mesh.scale.z,color:cfg[g.layer+'Color']});
        bounds.expandByObject(mesh);
        thickness+=mesh.scale.z;
        height+=mesh.scale.z+gap;
        legend.unshift(`<span><i style="background:${cfg[g.layer+'Color']}"></i>${modelLayers[g.layer]}</span>`);
      }
      if(bounds.isEmpty())throw Error('没有可显示的实体，请检查外框和开孔');
      message.hidden=true;
    } catch(e) {
      renderer.clear();
      message.textContent=e.message;message.hidden=false;
      $('#modelInfo').textContent='';$('#modelLegend').replaceChildren();
      bounds.makeEmpty();refit=true;
      return;
    }
    $('#modelLegend').innerHTML=legend.join('');
    $('#modelInfo').textContent=`${legend.length>1?legend.length+' 层 · 总厚度':'厚度'} ${f(thickness)} mm`;
    bounds.getSize(size);
    extent=Math.max(1,size.length());
    camera.far=extent*10;
    floor.scale.setScalar(extent*4);floor.position.y=-extent*.006;
    key.position.set(-.2,1,.16).multiplyScalar(extent);
    floor.material.opacity=gap ? .065 : .16;
    Object.assign(key.shadow.camera,{left:-extent,right:extent,top:extent,bottom:-extent,near:.01,far:extent*4});
    key.shadow.camera.updateProjectionMatrix();
    fill.position.set(-.56,.72,-.48).multiplyScalar(extent);
    fill.intensity=extent**2*.84;
    renderer.shadowMap.needsUpdate=true;
    if(refit){fit();refit=false;}
    else {
      const delta=size.clone().sub(old).multiplyScalar(.5);
      orbit.target.y+=delta.y;camera.position.y+=delta.y;
      if(Math.abs(old.length()/extent-1)>.25)fit();
      else resize();
    }
  }
  return model;
}
