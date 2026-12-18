import {speed} from './format.ts'

const deadzone=.08
const thrustDeadzone=.1

// Pure response curves so touch steering and throttle are unit-testable.
export function stickVector(dx:number,dy:number,radius:number){
  if(radius<=0)return {sx:0,sy:0,px:0,py:0}
  const dist=Math.hypot(dx,dy)
  if(!dist)return {sx:0,sy:0,px:0,py:0}
  const clamped=Math.min(dist,radius)
  const ux=dx/dist,uy=dy/dist
  const norm=clamped/radius
  const active=norm<=deadzone?0:(norm-deadzone)/(1-deadzone)
  const curved=active*(.35+.65*active)
  return {sx:ux*curved,sy:uy*curved,px:ux*clamped,py:uy*clamped}
}

export function leverValue(dy:number,halfHeight:number){
  if(halfHeight<=0)return {thrust:0,py:0}
  const py=Math.max(-halfHeight,Math.min(halfHeight,dy))
  const norm=-py/halfHeight // Up is positive (forward), down is negative (reverse).
  const mag=Math.abs(norm)
  if(mag<=thrustDeadzone)return {thrust:0,py}
  const active=(mag-thrustDeadzone)/(1-thrustDeadzone)
  const curved=active*(.4+.6*active)
  return {thrust:Math.sign(norm)*curved,py}
}

export interface MobileFlightControls {
  state:()=>{sx:number,sy:number,thrust:number}
  update:(visible:boolean,setting:number,index:number,count:number)=>void
  reset:()=>void
}

export function mobileControls(onStep:(sign:number)=>void):MobileFlightControls{
  const root=document.createElement('div')
  root.id='mobile-controls'
  root.hidden=true
  root.innerHTML=`
    <div id="touch-stick" role="group" aria-label="Flight stick">
      <div class="stick-ring" aria-hidden="true">
        <span class="stick-cross"></span>
        <div id="touch-knob"></div>
      </div>
    </div>
    <div id="touch-drive" role="group" aria-label="Thrust controls">
      <div id="touch-speed" role="group" aria-label="Thrust level">
        <button type="button" id="touch-slower" aria-label="Decrease thrust">−</button>
        <span id="touch-level" aria-live="off"></span>
        <button type="button" id="touch-faster" aria-label="Increase thrust">+</button>
      </div>
      <div id="touch-thrust" role="slider" aria-label="Thrust lever" aria-valuemin="-100" aria-valuemax="100" aria-valuenow="0">
        <span class="thrust-tag fwd" aria-hidden="true">FWD</span>
        <span class="thrust-track" aria-hidden="true">
          <span class="thrust-fill" id="touch-fill"></span>
          <span class="thrust-zero"></span>
        </span>
        <div id="touch-lever" aria-hidden="true"></div>
        <span class="thrust-tag rev" aria-hidden="true">REV</span>
      </div>
    </div>`
  document.body.append(root)

  const stickEl=root.querySelector<HTMLElement>('#touch-stick')!
  const knobEl=root.querySelector<HTMLElement>('#touch-knob')!
  const thrustEl=root.querySelector<HTMLElement>('#touch-thrust')!
  const leverEl=root.querySelector<HTMLElement>('#touch-lever')!
  const fillEl=root.querySelector<HTMLElement>('#touch-fill')!
  const slowerBtn=root.querySelector<HTMLButtonElement>('#touch-slower')!
  const fasterBtn=root.querySelector<HTMLButtonElement>('#touch-faster')!
  const levelLabel=root.querySelector<HTMLElement>('#touch-level')!

  let stickId:number|null=null,sx=0,sy=0
  let thrustId:number|null=null,thrust=0
  let shownSetting:number|undefined

  function renderStick(px:number,py:number,active:boolean){
    knobEl.style.transform=`translate3d(${px.toFixed(1)}px,${py.toFixed(1)}px,0)`
    stickEl.classList.toggle('active',active)
  }
  function renderThrust(py:number,value:number,active:boolean){
    leverEl.style.transform=`translate3d(0,${py.toFixed(1)}px,0)`
    const pct=Math.min(50,Math.abs(value)*50)
    fillEl.style.height=pct.toFixed(1)+'%'
    fillEl.style.bottom=value>=0?'50%':(50-pct).toFixed(1)+'%'
    thrustEl.classList.toggle('active',active)
    thrustEl.classList.toggle('forward',value>0)
    thrustEl.classList.toggle('reverse',value<0)
    thrustEl.setAttribute('aria-valuenow',String(Math.round(value*100)))
  }

  function updateStick(e:PointerEvent){
    const rect=stickEl.getBoundingClientRect()
    const cx=rect.left+rect.width/2,cy=rect.top+rect.height/2
    const radius=Math.max(24,rect.width/2-22)
    const next=stickVector(e.clientX-cx,e.clientY-cy,radius)
    sx=next.sx;sy=next.sy
    renderStick(next.px,next.py,true)
  }
  function releaseStick(){
    stickId=null;sx=0;sy=0
    renderStick(0,0,false)
  }
  stickEl.addEventListener('pointerdown',e=>{
    if(stickId!==null)return
    e.stopPropagation()
    stickId=e.pointerId
    stickEl.setPointerCapture(e.pointerId)
    updateStick(e)
  })
  stickEl.addEventListener('pointermove',e=>{
    if(e.pointerId!==stickId)return
    e.stopPropagation()
    updateStick(e)
  })
  const endStick=(e:PointerEvent)=>{if(e.pointerId===stickId)releaseStick()}
  stickEl.addEventListener('pointerup',endStick)
  stickEl.addEventListener('pointercancel',endStick)
  stickEl.addEventListener('lostpointercapture',endStick)

  function updateThrust(e:PointerEvent){
    const rect=thrustEl.getBoundingClientRect()
    const cy=rect.top+rect.height/2
    const half=Math.max(24,rect.height/2-20)
    const next=leverValue(e.clientY-cy,half)
    thrust=next.thrust
    renderThrust(next.py,thrust,true)
  }
  function releaseThrust(){
    thrustId=null;thrust=0
    renderThrust(0,0,false)
  }
  thrustEl.addEventListener('pointerdown',e=>{
    if(thrustId!==null)return
    e.stopPropagation()
    thrustId=e.pointerId
    thrustEl.setPointerCapture(e.pointerId)
    updateThrust(e)
  })
  thrustEl.addEventListener('pointermove',e=>{
    if(e.pointerId!==thrustId)return
    e.stopPropagation()
    updateThrust(e)
  })
  const endThrust=(e:PointerEvent)=>{if(e.pointerId===thrustId)releaseThrust()}
  thrustEl.addEventListener('pointerup',endThrust)
  thrustEl.addEventListener('pointercancel',endThrust)
  thrustEl.addEventListener('lostpointercapture',endThrust)

  const step=(sign:number)=>(e:Event)=>{
    e.stopPropagation()
    onStep(sign)
  }
  slowerBtn.addEventListener('click',step(-1))
  fasterBtn.addEventListener('click',step(1))
  for(const btn of [slowerBtn,fasterBtn])btn.addEventListener('pointerdown',e=>e.stopPropagation())

  function reset(){
    if(stickId!==null||sx||sy)releaseStick()
    if(thrustId!==null||thrust)releaseThrust()
  }
  window.addEventListener('blur',reset)
  document.addEventListener('visibilitychange',()=>{if(document.hidden)reset()})

  return {
    state:()=>({sx,sy,thrust}),
    update(visible:boolean,setting:number,index:number,count:number){
      if(root.hidden===visible){
        root.hidden=!visible
        if(!visible)reset()
      }
      if(!visible)return
      if(setting!==shownSetting){
        shownSetting=setting
        levelLabel.textContent=speed(setting)
        slowerBtn.disabled=index<=0
        fasterBtn.disabled=index<0||index>=count-1
      }
    },
    reset
  }
}
