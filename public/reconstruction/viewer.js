import {frameCamera,frameCloud} from './cloud-framing.mjs?v=8';
import * as THREE from 'three';
import {OrbitControls} from './vendor/OrbitControls.js';
export class PointViewer{
 constructor(canvas,stage){
  this.canvas=canvas;this.stage=stage;this.pendingFrame=0;this.count=0;this.zLimit=1000;
  try{this.renderer=new THREE.WebGLRenderer({canvas,antialias:false,alpha:true,powerPreference:'low-power'});}catch{throw Error('当前浏览器无法启用三维显示，可下载点云查看。');}
  this.renderer.setPixelRatio(Math.min(devicePixelRatio,2));this.scene=new THREE.Scene();
  this.camera=new THREE.PerspectiveCamera(48,1,.05,100000);this.controls=new OrbitControls(this.camera,canvas);this.controls.enableDamping=false;this.controls.addEventListener('change',()=>this.render());
  this.observer=new ResizeObserver(()=>this.resize());this.observer.observe(stage);
  this.keyHandler=e=>{if(!this.points)return;const offset=this.camera.position.clone().sub(this.controls.target);const s=new THREE.Spherical().setFromVector3(offset);let handled=true;
   if(e.key==='ArrowLeft')s.theta-=.08;else if(e.key==='ArrowRight')s.theta+=.08;else if(e.key==='ArrowUp')s.phi-=.08;else if(e.key==='ArrowDown')s.phi+=.08;else if(e.key==='+'||e.key==='=')s.radius*=.9;else if(e.key==='-')s.radius*=1.1;else handled=false;
   if(handled){e.preventDefault();s.makeSafe();this.camera.position.copy(this.controls.target).add(new THREE.Vector3().setFromSpherical(s));this.controls.update();this.render();}};
  stage.addEventListener('keydown',this.keyHandler);this.resize();
 }
 resize(){const w=this.stage.clientWidth,h=this.stage.clientHeight;if(!w||!h)return;this.renderer.setSize(w,h,false);this.camera.aspect=w/h;this.camera.updateProjectionMatrix();this.render();}
 render(){if(this.pendingFrame)return;this.pendingFrame=requestAnimationFrame(()=>{this.pendingFrame=0;this.renderer.render(this.scene,this.camera);});}
 clear(){if(this.points){this.scene.remove(this.points);this.points.geometry.dispose();this.points.material.dispose();this.points=null;}this.count=0;this.canvas.hidden=true;this.render();}
 async load(url,compressed,signal,progress,viewMatrix){
  const r=await fetch(url,{signal});if(!r.ok)throw Error('点云暂时不可用（'+r.status+'），请重试。');
  const total=Number(r.headers.get('Content-Length'))||0;if(total>64000000)throw Error('点云超出单次浏览大小限制');
  const chunks=[];let received=0;const reader=r.body.getReader();while(true){const {done,value}=await reader.read();if(done)break;received+=value.length;if(received>64000000){await reader.cancel();throw Error('点云超出单次浏览大小限制');}chunks.push(value);progress(received,total);}
  const bytes=new Uint8Array(received);let off=0;for(const a of chunks){bytes.set(a,off);off+=a.length;}chunks.length=0;
  signal.throwIfAborted();
  const data=await new Promise((resolve,reject)=>{const worker=new Worker(new URL('./ply-worker.js',import.meta.url));const timeout=setTimeout(()=>finish(Error('点云解析超时，请重试。')),30000);
   const abort=()=>finish(new DOMException('Aborted','AbortError'));
   function finish(error,value){clearTimeout(timeout);signal.removeEventListener('abort',abort);worker.terminate();error?reject(error):resolve(value);}
   worker.onmessage=e=>e.data.error?finish(Error(e.data.error)):finish(null,e.data);worker.onerror=()=>finish(Error('点云解析失败'));signal.addEventListener('abort',abort,{once:true});worker.postMessage({buffer:bytes.buffer,compressed,viewMatrix},[bytes.buffer]);if(signal.aborted)abort();
  });
  signal.throwIfAborted();if(!this.points)this.zLimit=1000;const previous=this.points?{camera:this.camera.position.clone(),target:this.controls.target.clone(),fov:this.camera.fov}:null;this.clear();const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(data.positions,3));geometry.setAttribute('color',new THREE.BufferAttribute(data.colors,3,true));geometry.setDrawRange(0,data.count);geometry.computeBoundingBox();
  const mat=new THREE.ShaderMaterial({uniforms:{pointSize:{value:1.5*this.renderer.getPixelRatio()},zLimit:{value:1000},colorMode:{value:0}},vertexShader:`attribute vec3 color; varying vec3 vColor; varying float vDepth; uniform float pointSize; void main(){vColor=color;vDepth=position.z;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_PointSize=pointSize;}`,fragmentShader:`varying vec3 vColor;varying float vDepth;uniform float zLimit;uniform int colorMode;vec3 ramp(float t){return clamp(vec3(1.5-abs(4.*t-3.),1.5-abs(4.*t-2.),1.5-abs(4.*t-1.)),0.,1.);}void main(){if(vDepth>zLimit||vDepth<=0.)discard;if(length(gl_PointCoord-.5)>.5)discard;vec3 c=colorMode==0?vColor:ramp(1.-log(1.+vDepth)/log(1.+zLimit));gl_FragColor=vec4(c,1.);}`});
  this.points=new THREE.Points(geometry,mat);this.points.rotation.x=Math.PI;this.scene.add(this.points);this.count=data.count;
  this.canvas.hidden=false;this.resize();this.view('front');if(previous){this.camera.fov=previous.fov;this.camera.updateProjectionMatrix();this.camera.position.copy(previous.camera);this.controls.target.copy(previous.target);this.controls.update();this.render();}
 }
 setStyle(mode,size,z){this.zLimit=z;if(!this.points)return;const u=this.points.material.uniforms;u.colorMode.value=mode==='depth'?1:0;u.pointSize.value=size*this.renderer.getPixelRatio();u.zLimit.value=z;this.render();}
 view(which){
  if(!this.points)return;
  const positions=this.points.geometry.attributes.position.array;
  const frame=which==='oblique'?frameCloud(positions,this.count,this.camera.aspect,48,this.zLimit,true):frameCamera(positions,this.count,this.camera.aspect,this.zLimit);
  if(!frame)return;
  this.camera.fov=frame.fov||48;this.camera.updateProjectionMatrix();
  this.controls.target.fromArray(frame.target);this.camera.position.fromArray(frame.position);
  this.camera.up.set(0,1,0);this.controls.minDistance=.1;this.controls.maxDistance=Math.max(frame.distance*10,2000);
  this.controls.update();this.render();
 }
 dispose(){this.clear();this.observer.disconnect();this.stage.removeEventListener('keydown',this.keyHandler);this.controls.dispose();cancelAnimationFrame(this.pendingFrame);this.renderer.dispose();}
}
