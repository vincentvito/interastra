import * as T from 'three'
import {bennuPreview,sampleBennu} from './bennuSurface.ts'
import {active,bodies} from './system.ts'
import {breadth} from './chartLens.ts'
import {palette} from './atmospheres.ts'
import type {Marker} from './chartProjection.ts'

export const courseColors={ahead:'#8edbff',flown:'#ffc15d'}

// A separate small atlas avoids uploading several full survey textures to the
// chart's second WebGL context whenever the pilot opens the instrument.
export function atlasTexture(source:T.Texture){
  if(!active.solar){
    // The worker's thumbnail may change after first display. Bind its
    // canvas to this context without copying or re-uploading it every draw.
    const texture=new T.CanvasTexture(source.image as HTMLCanvasElement)
    texture.wrapS=T.RepeatWrapping;texture.anisotropy=4
    let version=source.version
    return {texture,update(){
      if(source.version===version)return false
      version=source.version
      texture.image=source.image as HTMLCanvasElement
      texture.needsUpdate=true
      return true
    }}
  }
  const sheet=document.createElement('canvas')
  sheet.width=1024;sheet.height=512
  const texture=new T.CanvasTexture(sheet)
  texture.wrapS=T.RepeatWrapping;texture.anisotropy=4
  let ready=false
  return {texture,update(){
    if(!ready&&source.image){
      const c=sheet.getContext('2d')!
      c.imageSmoothingQuality='high'
      c.drawImage(source.image as HTMLImageElement,0,0,sheet.width,sheet.height)
      texture.needsUpdate=true;ready=true
    }
    return ready
  }}
}
export function miniature(i:number,map:T.Texture,geo:T.SphereGeometry,clouds:T.Texture){
  // Lit relief-style atlas symbols. The instrument has its own reading light.
  const asteroid=bodies[i].id==='sol.bennu'
  const vertexShader=`
    varying vec3 local;
    varying vec2 st; varying vec3 n; varying vec3 v;
    uniform vec3 figure;
    void main(){
      local=position;st=uv; n=normalMatrix*(normal/figure);
      vec4 mv=modelViewMatrix*vec4(position*figure,1.);
      v=-mv.xyz; gl_Position=projectionMatrix*mv;
    }`
  const fragmentShader=palette+(asteroid?sampleBennu:'')+`
    varying vec3 local;
    varying vec2 st; varying vec3 n; varying vec3 v;
    uniform sampler2D map,clouds;
    uniform int body;
    uniform bool compactObject,stellar;
    uniform vec3 tint;
    void main(){
      vec3 normal=normalize(n);
      float edge=pow(1.-max(0.,dot(normalize(v),normal)),2.);
      float s=max(0.,dot(normal,normalize(vec3(-.77,.68,.53))));
      vec3 albedo=${asteroid?'vec3(regolith(map,local))':'iceColor(body,texture2D(map,st).rgb)'};
      if(body==0){
        float weather=texture2D(clouds,st).r;
        albedo=mix(albedo*1.07+vec3(.044,.152,.294),vec3(.98,.99,1.),smoothstep(.05,.81,weather)*.93);
      }
      vec3 c=albedo*(.18+pow(s,.58)*1.13)+vec3(.016,.031,.053)+edge*vec3(.16,.24,.35);
      if(body==0)c+=vec3(.036,.264,.461)*edge*s;
      if(body==2)c=vec3(1.,.82,.56)*(.86+.48*albedo.g)*(1.-.31*edge);
      if(stellar)c=(.22*tint+.77*albedo)*(1.01-.31*edge);
      if(compactObject)c=vec3(.004,.007,.012)+tint*(.03*edge+.91*smoothstep(.29,.56,edge));
      gl_FragColor=vec4(c,1.);
    }`
  const b=bodies[i]
  const mesh=new T.Mesh<T.BufferGeometry,T.ShaderMaterial>(geo,new T.ShaderMaterial({vertexShader,fragmentShader,uniforms:{
    figure:{value:asteroid?new T.Vector3(1,1,1):b.figure},map:{value:map},clouds:{value:clouds},body:{value:active.solar?b.slot:-1},
    tint:{value:new T.Color(b.color).convertLinearToSRGB()},
    compactObject:{value:b.type==='black-hole'},stellar:{value:!active.solar&&b.type==='star'}
  }}))
  if(asteroid)void bennuPreview(b.radius).then(g=>{mesh.geometry=g}).catch(()=>console.warn('Bennu chart relief unavailable'))
  return mesh
}

// Fine reticles and leader lines at projected positions. The labels remain
// real, keyboard-focusable buttons and the worlds have independent ray hits.
export function chartInk(canvas:HTMLCanvasElement){
  const c=canvas.getContext('2d')!
  function start(w:number,h:number){
    const scale=Math.min(2,devicePixelRatio)
    if(canvas.width!==Math.round(w*scale)||canvas.height!==Math.round(h*scale)){
      canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale)
    }
    c.setTransform(scale,0,0,scale,0,0)
    c.clearRect(0,0,w,h)
    for(const x of [19,w-19])for(const y of [20,h-20]){
      if(y>h-36)continue
      c.strokeStyle='#6d8e9c55'
      c.beginPath();c.moveTo(x-4,y);c.lineTo(x+4,y);c.moveTo(x,y-4);c.lineTo(x,y+4);c.stroke()
    }
  }
  function halo(x:number,y:number,r:number,color:string,inner=0){
    const g=c.createRadialGradient(x,y,r*.12,x,y,r)
    if(inner){
      // Preserve dark contours and the colour of the inspectable surface.
      const u=Math.min(.84,Math.max(.01,(inner/r-.12)/.88))
      g.addColorStop(u,color+'00');g.addColorStop(u+.04,color+'23')
    }else{
      g.addColorStop(0,color+'3a');g.addColorStop(.27,color+'14')
    }
    g.addColorStop(1,color+'00')
    c.fillStyle=g;c.fillRect(x-r,y-r,r*2,r*2)
  }
  function mark(point:Marker,selected:boolean,i:number,hover:boolean,orbital=0){
    const {x,y,r}=point
    if(!point.visible)return
    const b=bodies[i]
    const inner=active.solar?0:r*.98
    if(b.type==='star')halo(x,y,r*4.2,active.solar?'#ff9b36':b.color,inner)
    if(b.type==='black-hole')halo(x,y,r*2.2,b.color,inner)
    if(!selected){
      if(hover){
        c.strokeStyle='#d7eff0b8';c.lineWidth=1
        c.beginPath();c.arc(x,y,r+4,0,2*Math.PI);c.stroke()
      }
      return
    }
    const R=r*(active.solar?(b.rings?2.32:1):breadth(b))+8
    halo(x,y,R*2.1,'#e1a166',inner)
    c.strokeStyle='rgba(252,200,129,'+(.87*(1-orbital))+')';c.lineWidth=1.2
    for(let n=0;n<4;n++){
      const a=n*Math.PI/2
      c.beginPath();c.arc(x,y,R,a+.44,a+1.13);c.stroke()
    }
  }
  function site(x:number,y:number,chosen:boolean,hover:boolean){
    c.save()
    c.translate(x,y)
    const radius=chosen||hover?5.5:3.8
    c.beginPath();c.arc(0,0,radius,0,2*Math.PI)
    c.strokeStyle='#03121ee6';c.lineWidth=3.8;c.stroke()
    c.strokeStyle=chosen||hover?'#ffd184':'#d9eff9'
    c.lineWidth=1.6;c.stroke()
    if(chosen){
      c.fillStyle='#ffb854';c.beginPath();c.arc(0,0,2,0,2*Math.PI);c.fill()
    }
    c.restore()
  }
  function leader(p:Marker,to:{x:number,y:number,width?:number},highlight:boolean,force=false){
    const length=Math.hypot(to.x-p.x,to.y-p.y)
    if(length<.1||!force&&length<p.r+28)return
    c.strokeStyle=highlight?'#fdc07c98':'#8da5af87';c.lineWidth=1
    const dx=(to.x-p.x)/length,dy=(to.y-p.y)/length
    const edge=to.width&&Math.min(to.width*.5/Math.abs(dx),14/Math.abs(dy))
    if(edge&&length<p.r+edge+2)return
    c.beginPath();c.moveTo(p.x+dx*(p.r+2),p.y+dy*(p.r+2))
    c.lineTo(to.x-dx*(edge??15),to.y-dy*(edge??13));c.stroke()
  }
  type Point={x:number,y:number,z:number}
  function committed(past:Point[],future:Point[],worlds:Marker[],opacity:number){
    c.save()
    c.globalAlpha=.58*opacity;c.lineWidth=1.25
    c.setLineDash([4,5])
    function path(points:Point[],color:string){
      c.beginPath()
      let drawing=false
      for(const p of points){
        if(p.z<0||p.z>=1||worlds.some(q=>q.visible&&Math.hypot(q.x-p.x,q.y-p.y)<q.r+2&&p.z>q.z)){
          drawing=false;continue
        }
        if(drawing)c.lineTo(p.x,p.y)
        else c.moveTo(p.x,p.y)
        drawing=true
      }
      c.strokeStyle=color;c.stroke()
    }
    path(past,courseColors.flown);path(future,courseColors.ahead)
    c.restore()
  }
  function rendezvous(p:Marker,track:Point[],probe:Point|undefined){
    c.save()
    c.beginPath()
    let moving=false
    for(const q of track){
      if(q.z<0||q.z>=1){moving=false;continue}
      if(moving)c.lineTo(q.x,q.y)
      else c.moveTo(q.x,q.y)
      moving=true
    }
    c.lineWidth=1.1;c.strokeStyle='#afcee082'
    c.setLineDash([3,5]);c.stroke()
    if(probe&&probe.z>0&&probe.z<1){
      c.beginPath();c.arc(probe.x,probe.y,4,0,Math.PI*2)
      c.fillStyle='#abd8f3';c.fill()
    }
    halo(p.x,p.y,p.r*2.65,'#efae63')
    c.setLineDash([4,3])
    c.lineWidth=1.2;c.strokeStyle='#ffcc89ee'
    c.fillStyle='#d8a86719'
    c.beginPath();c.arc(p.x,p.y,p.r,0,Math.PI*2);c.fill();c.stroke()
    c.restore()
  }
  function course(samples:Point[],worlds:Marker[],probe:Point|undefined,fade:number){
    const clear=(point:Point)=>point.z<1&&point.z>0&&!worlds.some(p=>p.visible&&
      Math.hypot(point.x-p.x,point.y-p.y)<p.r+7&&point.z>=p.z-.00001)
    c.save()
    c.globalAlpha=fade
    const length=[0]
    for(let j=1;j<samples.length;j++){
      const p=samples[j],q=samples[j-1]
      length.push(length[j-1]+Math.hypot(p.x-q.x,p.y-q.y))
    }
    const total=length.at(-1)!
    // Two small chevrons show direction, not simulated progress.
    for(const part of (total>340?[.33,.69]:total>95?[.5]:[])){
      const j=length.findIndex(d=>d>total*part)
      if(j<1)continue
      const p=samples[j],q=samples[j-1]
      if(!clear(p))continue
      c.save();c.translate(p.x,p.y);c.rotate(Math.atan2(p.y-q.y,p.x-q.x))
      c.fillStyle=courseColors.ahead
      c.beginPath();c.moveTo(-4,-3.5);c.lineTo(5,0);c.lineTo(-4,3.5);c.lineTo(-2,0);c.closePath();c.fill();c.restore()
    }
    const end=samples.at(-1)!
    if(clear(end)){
      c.save();c.translate(end.x,end.y);c.rotate(Math.PI/4)
      c.fillStyle='#102332';c.strokeStyle=courseColors.ahead;c.lineWidth=1.5
      c.fillRect(-3,-3,6,6);c.strokeRect(-3,-3,6,6);c.restore()
    }
    if(probe&&probe.z>0&&probe.z<1){
      halo(probe.x,probe.y,26,'#ffc378')
      c.strokeStyle='#ffffffdf';c.fillStyle='#fff4dc';c.lineWidth=1.3
      c.beginPath();c.arc(probe.x,probe.y,6.5,0,Math.PI*2);c.stroke()
      c.beginPath();c.arc(probe.x,probe.y,2.6,0,Math.PI*2);c.fill()
    }
    c.restore()
  }
  return {start,mark,site,leader,halo,course,rendezvous,committed}
}
