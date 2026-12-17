import * as T from 'three'
import {shell} from './ship.ts'
import {details} from './fuselage.ts'
import {propulsion} from './drives.ts'
import {environment} from './finish.ts'
import {radianceInputs} from './bounce.ts'
import {optics} from './optics.ts'
import {altitude,orbitalSky,radius,rate} from './orbitSky.ts'

// Shared by the interactive desktop hero and the offline mobile capture.
// No game session, navigation code, audio or saved flight is loaded.
export async function orbitScene(render:T.WebGLRenderer,eye:T.PerspectiveCamera,compact=false){
  const sunDirection=new T.Vector3()
  const backdrop=orbitalSky(eye,sunDirection)
  render.autoClear=false
  render.shadowMap.enabled=true
  render.shadowMap.type=T.PCFShadowMap
  render.toneMapping=T.ACESFilmicToneMapping
  render.toneMappingExposure=1.14
  const lens=optics(render,compact)
  const craft=new T.Scene()
  const sun=new T.DirectionalLight(0xffdec0,5.1)
  const fill=new T.HemisphereLight(0xffefe6,0xb7d6ff,.66)
  const earthshine=new T.DirectionalLight(0x92bcff,.93)
  earthshine.position.set(0,-24,3)
  const rim=new T.DirectionalLight(0xffe9c8,1.64)
  rim.position.set(6,15,-6)
  sun.shadow.mapSize.setScalar(compact?768:1536)
  Object.assign(sun.shadow.camera,{left:-22,right:22,top:22,bottom:-22,near:1,far:84})
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.normalBias=.008
  sun.shadow.bias=-.00013
  sun.castShadow=true
  const glass=new T.MeshStandardMaterial({color:0x133455,metalness:.63,roughness:.17,envMapIntensity:2.8})
  const hull=shell(glass),motors=propulsion()
  hull.add(details(),motors.group)
  craft.add(hull,sun,sun.target,fill,earthshine,rim)
  if(render.extensions.has('EXT_color_buffer_float')){
    craft.environment=environment(render,false)
    craft.environmentIntensity=.87
  }
  radianceInputs.bounceBody.value.set(0,-1,0,radius/(radius+altitude))
  radianceInputs.bounceLight.value.set(0x82b9fc).multiplyScalar(.49)
  radianceInputs.bounceAir.value=1
  radianceInputs.serviceLight.value=0
  const sky=await backdrop
  const axis=new T.Vector3(1,0,0)
  function draw(time:number,dt:number,light:T.Vector3){
    const phase=time*rate
    motors.update(time,.52,false,dt)
    sunDirection.copy(light).applyAxisAngle(axis,phase)
    sun.position.copy(sunDirection).multiplyScalar(49)
    radianceInputs.bounceSource.value.copy(sunDirection)
    eye.updateMatrixWorld()
    lens.composite(craft,eye,false,()=>sky(render,time))
  }
  return {draw,resize:lens.resize}
}

export async function startOrbit(canvas:HTMLCanvasElement,context:WebGL2RenderingContext,
  motion:HTMLButtonElement,reset:HTMLButtonElement,hint:HTMLElement){
  const stage=canvas.parentElement!
  const tools=motion.parentElement!
  const eye=new T.PerspectiveCamera(40,1,.45,195)
  const render=new T.WebGLRenderer({canvas,context,alpha:false,antialias:false})
  const compact=matchMedia('(pointer:coarse)').matches||innerWidth<800
  const scene=await orbitScene(render,eye,compact)
  const light=new T.Vector3().setFromSphericalCoords(1,Math.PI/2+.329,.764)
  light.x*=-1;light.z*=-1
  let width=0,height=0,distance=65,scale=1
  let visible=false,paused=false,manual=false,failed=false,ready=false
  let tick=0,frame=0,time=0,drag:number|undefined,x=0,y=0
  let yaw=.94,pitch=.43,bank=-.19,goalYaw=yaw,goalPitch=pitch
  let sampleStart=0,samples=0
  function layout(){
    width=stage.clientWidth
    height=stage.clientHeight
    const aspect=width/height
    const stacked=matchMedia('(orientation:portrait)').matches
    const xFocus=stacked?.50:aspect<1.4?.725:.697
    const small=stacked&&height<750
    const yFocus=stacked?(small?.302:.32):.51
    // Off-axis framing leaves room for the headline without skewing the hull.
    const halfWidth=stacked?Math.max(.33,aspect*.53):aspect<1.4?.63:Math.min(.76,.57*Math.max(1,aspect/2.1))
    distance=stacked?(small?83:73):aspect<1.4?65:62
    eye.fov=2*Math.atan(halfWidth/aspect)*180/Math.PI
    eye.setViewOffset(width,height,width*(.5-xFocus),height*(.5-yFocus),width,height)
    const density=Math.min(devicePixelRatio,compact?1.65:1.5,
      Math.sqrt((compact?880000:2100000)/(width*height)),4096/Math.max(width,height))*scale
    render.setSize(Math.round(width*density),Math.round(height*density),false)
    scene.resize(canvas.width,canvas.height)
  }
  function draw(dt:number){
    if(!paused)time+=dt
    if(!manual){
      goalYaw=.94-.58*Math.sin(time*.057)+.07*Math.sin(time*.154)
      goalPitch=.43+.092*Math.sin(time*.132)+.059*(1-Math.cos(time*.078))
    }
    const approach=1-Math.exp(-dt*(drag!==undefined?32:11))
    yaw+=(goalYaw-yaw)*approach
    pitch+=(goalPitch-pitch)*approach
    bank=-.19+.083*Math.sin(time*.081)
    const zoom=distance+2.6*Math.sin(time*.093)
    eye.position.setFromSphericalCoords(zoom,Math.PI/2-pitch,yaw)
    eye.lookAt(0,0,0)
    eye.rotateZ(bank)
    scene.draw(time,dt,light)
  }
  function stop(){
    cancelAnimationFrame(frame)
    tick=frame=sampleStart=samples=0
  }
  function fallback(){
    failed=true
    stop()
    stage.classList.remove('ready')
    stage.querySelector('picture')?.removeAttribute('aria-hidden')
    canvas.hidden=tools.hidden=true
  }
  function wake(){
    if(visible&&!failed&&!frame)frame=requestAnimationFrame(step)
  }
  function step(now:number){
    frame=0
    if(!visible||failed)return
    const elapsed=tick?now-tick:1000/30
    if(elapsed<1000/30-1){wake();return}
    tick=now
    if(stage.clientWidth!==width||stage.clientHeight!==height)layout()
    try{draw(Math.min(.08,elapsed*.001))}catch{fallback();return}
    if(failed||context.isContextLost()){fallback();return}
    if(!ready){
      ready=true
      canvas.hidden=tools.hidden=false
      stage.classList.add('ready')
      stage.querySelector('picture')?.setAttribute('aria-hidden','true')
    }
    const settling=Math.abs(goalYaw-yaw)+Math.abs(goalPitch-pitch)>.00015
    if(!paused||settling){
      if(!sampleStart)sampleStart=now
      if(++samples===75){
        if(now-sampleStart>3900&&scale>.67){scale*=.8;layout()}
        sampleStart=now;samples=0
      }
      wake()
    }else tick=0
  }
  const touch=matchMedia('(pointer:coarse)').matches
  hint.textContent=touch?'Swipe to orbit':'Drag to orbit'
  function changeMotion(value:boolean){
    paused=value
    motion.textContent=paused?'Resume':'Pause'
    motion.setAttribute('aria-label',paused?'Resume orbit':'Pause orbit')
    tick=0
    wake()
  }
  motion.onclick=()=>changeMotion(!paused)
  changeMotion(false)
  function manualView(){
    if(manual)return
    manual=true
    goalPitch=pitch;goalYaw=yaw
    reset.hidden=false
    hint.parentElement!.hidden=true
  }
  function move(dx:number,dy:number){
    manualView()
    goalYaw-=dx
    goalPitch=T.MathUtils.clamp(goalPitch+dy,-1.22,1.36)
    wake()
  }
  function restore(){
    manual=false
    yaw=Math.atan2(Math.sin(yaw),Math.cos(yaw))
    reset.hidden=true
    hint.parentElement!.hidden=false
    wake()
  }
  reset.onclick=restore
  canvas.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0||drag!==undefined)return
    drag=e.pointerId;x=e.clientX;y=e.clientY
    canvas.setPointerCapture(drag)
  }
  canvas.onpointermove=e=>{
    if(drag!==e.pointerId)return
    const dx=e.clientX-x,dy=e.clientY-y
    if(!manual&&Math.hypot(dx,dy)<4)return
    const gain=Math.PI/Math.min(width*.72,660)
    move(dx*gain,dy*gain*.67)
    x=e.clientX;y=e.clientY
  }
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
    if(e.pointerId===drag)drag=undefined
  }
  canvas.onkeydown=e=>{
    if(e.altKey||e.metaKey||e.ctrlKey)return
    switch(e.key){
      case 'ArrowLeft':move(-.14,0);break
      case 'ArrowRight':move(.14,0);break
      case 'ArrowUp':move(0,.1);break
      case 'ArrowDown':move(0,-.1);break
      case 'Home':restore();break
      case ' ':changeMotion(!paused);break
      default:return
    }
    e.preventDefault()
  }
  const resize=new ResizeObserver(()=>{width=0;wake()})
  resize.observe(stage)
  canvas.addEventListener('webglcontextlost',fallback)
  render.debug.onShaderError=fallback
  return {
    setVisible(value:boolean){
      visible=value
      if(visible)wake()
      else stop()
    },
    pause(){changeMotion(true)}
  }
}
