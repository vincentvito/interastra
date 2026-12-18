import {Quaternion,Vector3 as V,type WebGLRenderer} from 'three'
import {orientation} from '../attitude.ts'
import {type Flight} from '../flight.ts'
import {active,inFrame} from '../system.ts'
import {arrival,crossing,placeGate,tunnelSeconds,type Gate,type Stop} from './course.ts'
import {checkInstallation,type Destination} from './destinations.ts'
import {prepareExit,type Exit} from './stage.ts'
import type {Links} from './chart.ts'
import type {LensFrame} from './lens.ts'
import './control.css'

type Hooks={
  available:()=>boolean
  motion:()=>number
  armed:(speed:number)=>void
  align:()=>void
  enter:()=>void
  commit:(exit:Exit,lead:number)=>void
  finish:(message?:string)=>void
}
type Transit={
  start:number,duration:number,committed:boolean,checked:boolean,finalCheck?:'pending'|'ready',failure?:string
}
type Link={
  exit:Exit,gate:Gate,name:string,assist:boolean,abort:AbortController,
  previous:V,last:number,piloted:boolean,auto:boolean,openedAt:number,transit?:Transit
}

const range=(km:number)=>km>=1?km.toFixed(2)+' km':Math.round(km*1000)+' m'
const error=(e:unknown)=>e instanceof Error?e.message:'Wormhole unavailable'

export function wormholes(f:Flight,attitude:Quaternion,renderer:WebGLRenderer,hooks:Hooks){
  let live:Link|undefined,holding=false
  const guide=document.createElement('div')
  guide.id='gate-guide'
  guide.hidden=true
  guide.innerHTML=`
    <button id="gate-align" title="Face opening · R" aria-label="Face wormhole">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
        <circle cx="12" cy="12" r="9"/><path class="reticle" d="M12 0v6m0 12v6M0 12h6m12 0h6M12 9a3 3 0 1 0 .01 0"/>
        <path id="gate-bearing" fill="currentColor" stroke="none" d="M12 4.8 17 17 12 14.2 7 17Z"/>
      </svg>
    </button>
    <div id="gate-destination"><div id="gate-label"></div><div id="gate-range"></div></div>
    <div id="gate-prompt">
      <div>Hold <kbd>Space</kbd> to fly</div>
      <small id="gate-release">Release to brake</small>
    </div>
    <div id="gate-auto" hidden>
      <div>Entering wormhole</div>
      <small>Esc to cancel</small>
    </div>
    <button id="gate-thrust" title="Hold to fly forward · Space">Thrust</button>
    <button id="gate-close" title="Close wormhole · Esc" aria-label="Close wormhole">×</button>`
  document.body.append(guide)
  const el=(id:string)=>guide.querySelector<HTMLButtonElement>('#'+id)!
  const readout=el('gate-range'),button=el('gate-thrust')
  const bearing=guide.querySelector<SVGPathElement>('#gate-bearing')!
  const touch=matchMedia('(pointer: coarse)')
  button.onpointerdown=e=>{
    if(!live||live.transit||!e.isPrimary||e.button!==0)return
    e.preventDefault()
    button.setPointerCapture(e.pointerId)
    holding=true
  }
  button.onpointerup=button.onpointercancel=button.onlostpointercapture=()=>{holding=false}
  button.onkeydown=e=>{
    if(e.code!=='Space'&&e.code!=='Enter')return
    e.preventDefault()
    if(live&&!live.transit&&!e.repeat)holding=true
  }
  button.onkeyup=e=>{if(e.code==='Space'||e.code==='Enter')holding=false}
  button.onblur=()=>{holding=false}
  button.oncontextmenu=e=>e.preventDefault()
  el('gate-align').onclick=()=>{hooks.align();el('gate-align').blur()}
  el('gate-close').onclick=()=>end('Wormhole closed')
  function end(message?:string){
    const link=live
    if(!link)return
    live=undefined
    holding=false
    guide.hidden=true
    guide.classList.remove('auto')
    el('gate-auto').hidden=true
    delete document.body.dataset.wormhole
    link.abort.abort()
    link.exit.dispose(!!link.transit?.committed)
    f.matchFrame()
    if(!link.transit?.committed&&!f.trip)f.assist=link.assist
    hooks.finish(message)
  }
  async function armGate(target:Destination,stop:Stop,signal:AbortSignal,auto:boolean,prepareShip?:()=>void){
    const exit=await prepareExit(renderer,target,stop,()=>f.t,f.weatherT,signal)
    try{
      signal.throwIfAborted()
      if(!hooks.available())throw Error('Flight control changed. Reopen the chart.')
      prepareShip?.()
      const gate=placeGate(f,attitude)
      const name=target.model.bodies[target.model.index.get(stop.id)!].name
      end()
      live={gate,exit,name,assist:f.assist,abort:new AbortController(),last:f.t,
        previous:f.position.clone().sub(gate.position(f.t)),piloted:false,auto,openedAt:f.t}
      f.assist=true
      f.matchFrame(gate.velocity)
      el('gate-label').textContent=touch.matches?name:name+'  ·  '+target.model.name
      el('gate-label').title=name+'  ·  '+target.model.name
      guide.classList.toggle('auto',auto)
      el('gate-auto').hidden=!auto
      document.body.dataset.wormhole='approach'
      hooks.armed(gate.distance/4.6)
    }catch(e){exit.dispose();throw e}
  }
  const links:Links={
    approach(){
      try{
        const gate=placeGate(f,attitude)
        const control=touch.matches?'Hold Thrust to fly inside.':'Steer with the arrows. Hold Space to fly, release to brake.'
        return {ready:true,message:'Opens '+range(gate.distance)+' ahead. '+control+' Transit takes about '+(hooks.motion()===0?'2':'5')+' seconds, then decelerates to orbit.'}
      }catch(e){return {ready:false,message:error(e)}}
    },
    current:()=>live?.name,
    cancel:()=>end('Wormhole closed'),
    async confirm(target,stop,signal){
      placeGate(f,attitude)
      if(!hooks.available()||active.id===target.model.id)throw Error('Reopen the chart and choose another system.')
      await armGate(target,stop,signal,false)
    }
  }
  async function jump(target:Destination,stop:Stop,signal:AbortSignal,prepareShip?:()=>void){
    if(!hooks.available())throw Error('Flight control changed. Reopen the chart.')
    await armGate(target,stop,signal,true,prepareShip)
  }
  function offset(link:Link){return link.gate.position(f.t).sub(f.position)}
  function face(){
    if(!live||live.transit)return
    return orientation(offset(live).normalize(),live.gate.up)
  }
  function step(piloting:boolean,clearView:boolean,motion:number){
    const link=live
    if(!link)return
    try{
      const {gate,exit,transit}=link
      if(transit){
        const elapsed=f.t-transit.start
        if(transit.failure)return end(transit.failure)
        if((!transit.checked||transit.finalCheck==='pending')&&elapsed>12)
          return end('Library check timed out  ·  Reopen the chart')
        if(!transit.committed&&transit.checked&&elapsed>=transit.duration*.5){
          if(!hooks.available())return end('Wormhole closed')
          // An installation can be changed in a second tab during the
          // passage. Pin its bytes again immediately before the handoff.
          if(exit.target.address.source==='installed'&&transit.finalCheck!=='ready'){
            if(!transit.finalCheck){
              transit.finalCheck='pending'
              void checkInstallation(exit.target,link.abort.signal)
                .then(()=>{transit.finalCheck='ready'},e=>{transit.failure=error(e)})
            }
            return
          }
          const lead=Math.max(.2,transit.duration-elapsed)
          hooks.commit(exit,lead)
          transit.committed=true
          document.body.dataset.wormhole='exit'
        }
        if(transit.committed&&elapsed>=transit.duration)end()
        return
      }
      // Never infer a crossing from a restored tab, a rebase or a map
      // action. Revalidate the moving volume even while just watching it.
      if(f.t-link.last>5||f.trip||f.phase==='Safety brake'||!gate.clear(f.t))
        return end('Approach interrupted  ·  Reopen the chart')
      if(link.auto){
        const aim=offset(link).normalize()
        const heading=new V(0,0,-1).applyQuaternion(attitude)
        const ready=clearView&&f.t-link.openedAt>=(motion===0?.08:.35)&&heading.angleTo(aim)<.14
        holding=ready
        if(ready)piloting=true
      }
      const relative=offset(link).negate()
      if(piloting&&clearView)link.piloted=true
      const hit=crossing(gate,link.previous,relative)
      link.previous=relative
      link.last=f.t
      if(!hit){
        if(relative.length()>gate.distance*5)end('Beyond range  ·  Wormhole closed')
        return
      }
      if(!hit.inside||!link.piloted||!clearView)return end('Missed the opening  ·  Press N to try again')
      const trip:Transit={start:f.t,duration:motion===0?1.65:tunnelSeconds,committed:false,checked:false}
      inFrame(exit.target,()=>arrival(exit.stop,f.t+trip.duration*.5,f.weatherT,trip.duration*.5))
      link.transit=trip
      holding=false
      guide.hidden=true
      document.body.dataset.wormhole='transit'
      f.matchFrame()
      f.brake()
      hooks.enter()
      void checkInstallation(exit.target,link.abort.signal).then(()=>{trip.checked=true},e=>{trip.failure=error(e)})
    }catch(e){end(error(e))}
  }
  function draw(show:boolean,motion:number,thrusting:boolean):LensFrame|undefined{
    const link=live
    if(!link)return
    const {gate,exit,transit}=link
    const age=f.t-gate.t
    const phase=transit?Math.min(transit.committed?1:.499,(f.t-transit.start)/transit.duration):-1
    const delta=transit?new V():offset(link)
    guide.hidden=!show||!!transit
    if(!transit){
      try{exit.expose(f.t)}
      catch(e){end(error(e));return}
      const heading=new V(0,0,-1).applyQuaternion(attitude)
      const d=delta.length()
      const alignment=heading.dot(gate.normal)
      const path=alignment>0&&delta.clone().addScaledVector(heading,-delta.dot(gate.normal)/alignment).length()<gate.radius-.021
      if(!path){
        const aim=delta.clone().applyQuaternion(attitude.clone().invert())
        bearing.setAttribute('transform','rotate('+Math.round(Math.atan2(aim.x,aim.y)*180/Math.PI)+' 12 12)')
      }
      const line=range(d)+(path?'  ·  On course':touch.matches?'  ·  Tap arrow to aim':'  ·  R to face opening')
      if(readout.textContent!==line)readout.textContent=line
      guide.classList.toggle('off-course',!path)
      guide.classList.toggle('flying',thrusting)
      const note=f.stopping?'Braking…':f.assist?'Release to brake':'Drift  ·  X to brake'
      if(el('gate-release').textContent!==note)el('gate-release').textContent=note
    }
    return {gate,offset:delta,sky:exit.texture,age,phase,motion}
  }
  return {links,jump,step,face,end,draw,guide,
    release(){holding=false},
    cancelAuto(){
      if(!live?.auto)return
      live.auto=false
      holding=false
      guide.classList.remove('auto')
      el('gate-auto').hidden=true
    },
    get holding(){return holding},
    get auto(){return !!live?.auto},
    get active(){return !!live},
    get locked(){return !!live?.transit}}
}
