import {status,progress,flightReady} from './status.ts'
import {metrics} from './analytics.ts'
import {orbitGuard} from './orbitFile.ts'
import {watch} from './watch.ts'
import * as T from 'three'
import {Vector3 as V} from 'three'
import {Flight,light,bodies} from './flight.ts'
import {flightControls,flightKeys} from './piloting.ts'
import {FlightClock,RouteTimer,hasTicket} from './flightTiming.ts'
import {isClockOrigin} from './clockWarm.ts'
import {approachAttitude,framingPass,orbitalAttitude,orbitLabel,orbitModes,type OrbitMode} from './orbitalAttitude.ts'
import {blockedBy,chase,earthLimb,exteriorDistance,sight} from './pointing.ts'
import {active,bindFrame,bodyIndex,center,epoch,inFrame,isolated,session,spokenName,type Level} from './system.ts'
import {wormholes} from './wormholes/control.ts'
import {arrival,placeGate,type Stop} from './wormholes/course.ts'
import type {Destination} from './wormholes/destinations.ts'
import {discard,type Exit} from './wormholes/stage.ts'
import {checkpoint,resumeFrame} from './wormholes/resume.ts'
import {journeyKey} from './universe/session.ts'
import {boarding} from './boarding.ts'
import {driveState} from './driveState.ts'
import {exteriorReadout} from './exteriorReadout.ts'
import {seatResponse} from './seat.ts'
import {earthriseApproach,firstOrbit,levelFor,lunarStage,perpendicular,type Orbit} from './navigation.ts'
import {departureCourse,lastLook} from './departure.ts'
import {driftFrame} from './passage.ts'
import {narrate} from './narration.ts'
import {graphics} from './graphics.ts'
import {angles,initialPose,orientation} from './attitude.ts'
import {navigation} from './map.ts'
import {duration,speed} from './format.ts'
import {audio,secondsSpoken,type Cue} from './sound.ts'
import {panel,type Dialog} from './panel.ts'
import {earthrise,invitation} from './experiences.ts'
import {supportPromptSeen} from './donations.ts'
import {canWatch} from './impact/event.ts'
import type {Impact} from './impact/show.ts'
import {orbitMenu} from './orbitMenu.ts'
import {mobileControls} from './mobileControls.ts'
import './mobileControls.css'
import {gameOrbit,type GameOrbit} from './orbitAccess.ts'
import type {Instruction} from './companion.ts'
import type {Action,PanelState} from './deck.ts'

const get=<E extends HTMLElement=HTMLElement>(id:string)=>document.querySelector<E>('#'+id)!
const canvas=get<HTMLCanvasElement>('space'),enter=get<HTMLButtonElement>('enter'),notice=get('notice')
const home=location.pathname==='/'||location.pathname==='/index.html'
const tip=document.createElement('div')
tip.id='tooltip';tip.hidden=true;document.body.append(tip)
let hover:Action|null=null,tipTimer=0
const tips:Record<Action,string>={
  view:'Exterior view',
  orbit:'Orbital attitude   ·   O   ·   Horizon / Surface / Observation',
  map:'Navigation   ·   N',terminal:'Flight computer   ·   Enter',help:'Pilot guide   ·   ?',donate:'Support Interastra   ·   Donate',
  assist:'Toggle assistance   ·   V',brake:'Brake   ·   X',mute:'Toggle audio   ·   M',light:'Cabin lights   ·   L',
  takeover:'Take over   ·   B',stick:'Take over   ·   Arrows to steer',throttle:'Drag up or down   ·   Thrust',slower:'Reduce thrust   ·   −',faster:'Increase thrust   ·   +'
}
function tooltip(what:Action|null=null,x=0,y=0){
  if(what===hover)return
  clearTimeout(tipTimer);tip.hidden=true;hover=what
  if(!what||settings.hidden)return
  tipTimer=window.setTimeout(()=>{
    tip.textContent=f.trip&&(what==='takeover'||what==='stick')?'Hold to take over   ·   B':
      f.trip&&what==='assist'?'Take over first   ·   B':
      what==='orbit'?tips.orbit.replace('Surface',orbitLabel('Surface',f.trip?.body??f.anchor?.body??f.nearest)):tips[what]
    tip.hidden=false
    tip.style.left=clamp(x-tip.offsetWidth*.5,12,innerWidth-12-tip.offsetWidth)+'px'
    tip.style.top=(y>60?y-tip.offsetHeight-25:y+25)+'px'
    tipTimer=window.setTimeout(()=>{tip.hidden=true},2400)
  },560)
}
const storageKey=journeyKey(active.id,session?.digest)
let ownsDeck=false
const pilot=watch(()=>{
  if(ownsDeck)interrupt('A newer tab has control of this flight.','Resume here')
},isolated?'interastra.owner.'+active.id+'.'+session!.digest:undefined)
const clock=new FlightClock(active.solar&&isClockOrigin())
const clockReady=clock.sync()
const sessionTag=get('session')
let unreadableSave:string|undefined
// Paint the stage before synchronous geometry and shader work occupies
// the main thread. A hidden tab can continue without waiting for a repaint.
function paintStage(value:number,line:string){
  progress(value,line)
  if(!document.hidden)return new Promise<void>(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)))
}
await paintStage(84,'Building the flight deck')
await clockReady
let checkRange=isolated?undefined:await orbitGuard(clock.now()/1000).catch(()=>{throw Error('ephemeris')})
if(!isolated)await resumeFrame(storageKey,pilot.check)
let firstEarth=false
try{firstEarth=active.solar&&!localStorage.getItem(storageKey)}catch{/* Unknown save, load all maps. */}
performance.mark('flight.build')
metrics.phase('build')
// Start over Earth at the impact viewing altitude. Resuming an existing
// flight still restores its own orbit or transfer.
function newFlight(){
  const t=clock.now()/1000-epoch
  const orbit=firstOrbit(t)
  if(active.solar)orbit.radius=bodies[orbit.body].radius+1000
  return new Flight(t,orbit)
}
const f=newFlight(),g=graphics(canvas,f,firstEarth),v=g.view
let openingReady=false
if('opening' in g.space){
  const openingSpace=g.space
  void openingSpace.opening?.then(ok=>{
    if(g.space===openingSpace){
      openingReady=ok
      if(!ok)metrics.failure('scenery')
    }
  })
}
const timer=new RouteTimer(clock,f,notice=>{
  if(!pilot.check())return
  save()
  if(notice&&!interrupted&&!document.hidden&&!duringEarthrise())message((f.anchor?bodies[f.anchor.body].name+'  ·  ':'')+notice,3600)
})
const keys=flightControls(),ray=new T.Raycaster()
const seat=seatResponse()
const settings:PanelState={orbitMode:'Horizon',motion:1,invertPitch:false,setting:1,mute:false,hidden:false,lever:0,lights:1,steerX:0,steerY:0}
let interrupted=false,ready=false,seatedOnce=false,resumed=false
let arrivalTurn=false
let departure:ReturnType<typeof departureCourse>|undefined
let previousAge=0
let started=false,tracking=!active.solar,free=false,announced=false,canSave=true
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const handheld=matchMedia('(pointer:coarse), (any-pointer:coarse) and (max-width:1180px)')
const inception=f.t
const intro=invitation()
let earthriseMoment=-Infinity
function duringEarthrise(){
  return active.solar&&f.anchor?.pass===earthrise.pass&&f.anchor.start===earthriseMoment&&f.t-earthriseMoment<20
}
function dismissIntro(){
  intro.dismiss()
  settings.firstFlight=undefined
  canvas.removeAttribute('aria-description')
}
function firstSuggestion(){
  return firstEarth&&!resumed&&started&&v.inside&&!settings.hidden&&currentOrbit()==='sol.earth'&&
    !portal.active&&!(nav?.isOpen()??false)&&!dialog.isOpen()&&!controls.menu.open&&!document.hidden
}
let trackingShot=true,following=false,customZoom=false,watching:number|undefined
let impact:Impact|undefined
let impactRequest=false,impactTrip:Flight['trip']=null
let pendingWormholeImpact=false,wormholeExitAt=-Infinity
let inviteUntil=-Infinity
let loadingImpact:symbol|undefined
// Keep the pilot's normal bearing advancing in the orbit while the bow
// follows a simulation. The temporary focus must never enter the save.
let beforeImpact:{view:typeof v,attitude:T.Quaternion,hidden:boolean,free:boolean}|undefined
let lastSaved=0,stamp=clock.now(),since=performance.now(),noticeTimer=0
const sound=audio(v,handheld.matches)
settings.meter=sound.spectrum
const dialog=panel({f,timing:()=>active.solar?timer.status:'',look:()=>g.space.camera.quaternion,sound,settings,command,display:g.display,orient,reset:resetFlight,save,route:chart,release:resetKeys})
async function library(){
  resetKeys()
  if(dialog.isOpen())dialog.dismiss()
  save()
  try{(await import('./library.ts')).showLibrary()}
  catch{message('World library unavailable  ·  Check the local server.',5500)}
}
get('manage-worlds').onclick=library
let lastPhase='',wasFlying=false
const manualSpeeds=[.001,.002,.005,.01,.02,.05,.1,.5,1,5,10,50,100,500,1000,5000,10000,light*.1,light*.25,light*.5,light]
const clamp=T.MathUtils.clamp
let priorSetting:number|undefined
let alignGate:T.Quaternion|undefined
const portal=wormholes(f,g.attitude,g.render,{
  available:()=>!interrupted&&pilot.check(),
  motion:()=>motionLevel(),
  armed(speed){
    metrics.wormhole('opened')
    resetKeys()
    priorSetting=settings.setting
    settings.setting=manualSpeeds.find(n=>n>=speed)??1
    settings.hidden=false
    tracking=following=free=arrivalTurn=false
    watching=undefined
    centerView(true)
    // The only case where the initial bearing can be obstructed is a
    // close survey. Present the safe opening without applying any thrust.
    const direction=portal.face()
    if(direction&&direction.angleTo(g.attitude)>.2)alignGate=direction
    message('')
    sound.stopVoice()
    sound.cue('gate')
    save()
  },
  align:recenter,
  enter(){
    resetKeys()
    message('')
    timer.clear()
    tracking=following=free=false
    sound.stopVoice()
    sound.cue(motionLevel()===0?'switch':'tunnel')
    save()
  },
  commit:changeSystem,
  finish(note){
    alignGate=undefined
    if(priorSetting!==undefined)settings.setting=priorSetting
    priorSetting=undefined
    localThrottle()
    resetKeys()
    save()
    if(note)message(note+(canSave?'':'  ·  Session only'))
  }
})
let interruptedCourse:{body:number,limit:number,level:Level,pass?:string,name:string,until:number}|undefined
function clearInterrupted(){
  interruptedCourse=undefined
  controls.hideResume()
}
function wormholeRush(){
  if(!f.trip||f.t<wormholeExitAt-2.8||f.t>wormholeExitAt+5.6)return 0
  const x=f.t-wormholeExitAt
  return x<0?T.MathUtils.smoothstep(x,-2.2,0)*.82:.82*(1-T.MathUtils.smootherstep(x,0,5.2))
}
function startAutopilot(origin?:Orbit){
  clearInterrupted()
  portal.end()
  timer.clear()
  wormholeExitAt=-Infinity
  pendingWormholeImpact=false
  metrics.course(active.solar?bodies[f.trip!.body].name:undefined)
  if(active.solar&&f.trip!.destination.pass===earthrise.pass)metrics.earthrise('engaged')
  arrivalTurn=true;watching=undefined;tracking=true;following=true;announced=false;wasFlying=true;free=false;sound.stopVoice();sound.cue('course')
  const p=f.trip!
  departure=departureCourse(p,g.attitude)
  settings.departure=departure.sample(f.t,f.velocity.length())
  previousAge=0
  // Switch smoothly to the exterior camera with the best initial departure framing.
  // Dragging, zooming or switching back to cockpit remains immediately available.
  v.exteriorFrame=undefined
  customZoom=false
  trackingShot=false
  returning=undefined
  Object.assign(v,framing(),{distance:exteriorDistance,yaw:0,pitch:0})
  if(v.inside)toggle(false,false)
  const destination=spokenName(p.body)
  sound.speak('Course confirmed for '+destination+'.'+(p.departure?' Preparing for departure.':''))
  message(bodies[f.trip!.body].name+'  ·  Autopilot engaged')
  if(active.solar)void timer.depart(origin)
  save()
}
async function startWormhole(stop:Stop,signal:AbortSignal){
  const target:Destination={
    model:active,data:session,
    address:{id:active.id,digest:session?.digest,source:active.solar?'solar':session!.channel}
  }
  await portal.jump(target,stop,signal,()=>{
    pendingWormholeImpact=impactRequest&&stop.id===bodies[active.home].id
    impactRequest=false
    impactTrip=null
    clearInterrupted()
    timer.clear()
    departure=settings.departure=undefined
    wormholeExitAt=-Infinity
    if(f.trip){
      metrics.cancel('replan')
      f.takeOver()
    }
    if(!f.anchor){
      f.stopping=false
      f.emergency=0
      const near=f.nearest,b=bodies[near],dist=f.position.distanceTo(center(near,f.t))
      if(dist<=b.captureRadius&&dist>b.guard+.02){
        f.velocity.copy(f.circular(near))
        f.stabilize()
      }else f.velocity.set(0,0,0)
    }
    try{placeGate(f,g.attitude)}
    catch{
      const radial=f.position.clone().sub(center(f.nearest,f.t)).normalize()
      if(!radial.lengthSq())radial.set(0,1,0)
      g.attitude.copy(orientation(perpendicular(radial),radial))
    }
  })
  if(v.inside){
    returning=undefined
    customZoom=false
    Object.assign(v,{az:.48,bank:.045,elevation:.05,shoulder:1.6,distance:exteriorDistance,yaw:0,pitch:0})
    toggle(false,false)
  }
}
function buildChart(reuse?:T.WebGLRenderer){
  return navigation(f,g.space.tex,(engaged,origin)=>{
    if(engaged)impactTrip=impactRequest&&f.trip?.body===active.home?f.trip:null
    impactRequest=false
    resetKeys()
    if(!engaged)sound.cue('close')
    if(engaged)startAutopilot(origin)
  },click,i=>{
    if(!f.anchor)return
    portal.end()
    free=false
    tracking=true
    arrivalTurn=false
    watching=i
    centerView(true,true)
    const blocked=blockedBy(f.position,i,f.t)
    const note=blocked===undefined?'Holding '+bodies[f.anchor.body].name+' orbit':'Behind '+bodies[blocked].name
    message('Facing '+bodies[i].name+'  ·  '+note)
    save()
  },{exterior:()=>toggle(false),toggleSound:()=>action('mute'),audio:sound.state},isolated?undefined:portal.links,reuse,startWormhole)
}
let nav:ReturnType<typeof buildChart>|undefined
const boundScreens=new WeakSet<HTMLCanvasElement>()
function ensureNav(){
  if(!nav){
    nav=buildChart()
    bindContextLoss(get<HTMLCanvasElement>('orrery'),false)
  }
  return nav
}
function systemLabel(){
  controls.localGames(active.solar)
  if(isolated)return
  sessionTag.hidden=active.solar||settings.hidden
  sessionTag.textContent=active.solar?'':active.name+'  ·  '+active.classification
}
function changeSystem(exit:Exit,lead?:number){
  const crossSystem=exit.target.model!==active
  const previous={model:active,data:session},oldSpace=g.space
  const arrived=inFrame(exit.target,()=>arrival(exit.stop,f.t,f.weatherT,lead).save())
  if(crossSystem&&previous.model.solar&&canSave){
    save()
    if(canSave)try{
      const raw=localStorage.getItem(storageKey)
      if(raw)localStorage.setItem(checkpoint,raw)
    }catch{throw Error('Cannot protect this departure. Free browser storage and try again.')}
  }
  // Validate in the destination frame before releasing any of the old
  // resources. This is a single synchronous handoff, never a URL change.
  const before=f.save()
  try{
    if(crossSystem)bindFrame(exit.target)
    if(!f.restore(arrived,0))throw Error('Could not confirm exit orbit.')
    g.replaceSpace(exit.space)
    if(nav){
      nav=buildChart(nav.dispose(true))
      bindContextLoss(get<HTMLCanvasElement>('orrery'),false)
    }
  }catch(e){
    if(crossSystem)bindFrame(previous)
    f.restore(before,0)
    g.replaceSpace(oldSpace)
    if(nav){
      nav=buildChart(nav.dispose(true))
      bindContextLoss(get<HTMLCanvasElement>('orrery'),false)
    }
    throw e
  }
  timer.clear()
  resetKeys()
  departure=settings.departure=returning=watching=alignGate=undefined
  wasFlying=!!f.trip
  announced=free=customZoom=false
  arrivalTurn=tracking=following=true
  wormholeExitAt=f.t+(lead??2.6)
  if(pendingWormholeImpact&&f.trip?.body===active.home)impactTrip=f.trip
  pendingWormholeImpact=false
  v.yaw=v.pitch=0
  centerView(true,false,1620)
  g.attitude.copy(guidance())
  if(crossSystem){
    dialog.changeSystem()
    systemLabel()
  }
  discard(oldSpace)
  if(crossSystem)previous.model.dispose()
  metrics.wormhole('crossed')
  save()
}
function click(which:Cue='key'){sound.activate();sound.cue(which)}
function showDialog(which:Dialog,speak=false){
  endImpact()
  if(!v.inside&&which==='terminal')toggle(true)
  dialog.show(which,speak)
}
let returning:{start:number,span:number,from:typeof v,resetOutside:boolean,keepDistance:boolean,progress:number}|undefined
const motionLevel=()=>reduced.matches?0:f.trip&&earthriseApproach(f.trip)!==undefined?settings.motion*.1:settings.motion
function orbitAim(){
  if(!f.anchor||watching!==undefined)return
  return orbitalAttitude(f.anchor,f.t,settings.orbitMode,arrivalTurn,motionLevel())
}
function framing(){
  const i=f.trip?.body??watching??f.anchor?.body??f.nearest
  const frame=f.trip?.destination??(watching===undefined?f.anchor:null)
  const pose=chase(f.position,i,f.t,framingPass(frame??undefined))
  if(f.trip)driftFrame(pose,f.trip,f.t,motionLevel())
  const orbit=orbitAim()
  if(orbit)pose.elevation+=orbit.elevation
  const d=settings.departure
  if(d&&departure?.trip===f.trip){
    const motion=motionLevel()
    pose.az+=motion*(.41*d.alignment-.082*d.rush)
    pose.elevation+=motion*(.136*d.alignment+.066*d.burn)
    pose.bank-=motion*(.083*d.bank+.026*d.rush)
    // Carry the rings through the shoulder view as the bow swings away.
    // The camera remains on its ship-relative sphere. Dragging releases it.
    const departing=departure?.trip.departure?.body
    if(departing!==undefined&&bodies[departing].rings&&d.alignment>0){
      const rings=center(departing,f.t).sub(f.position).normalize().applyQuaternion(g.attitude.clone().invert())
      const keep=motion*d.alignment*T.MathUtils.smootherstep(-rings.z,-.14,.48)
      const azimuth=Math.atan2(-rings.x,-rings.z)
      pose.az=T.MathUtils.lerp(pose.az,.33+clamp(azimuth,-1.29,1.29),keep)
      pose.elevation=T.MathUtils.lerp(pose.elevation,clamp(-Math.asin(rings.y)-.092,-.73,.73),keep)
    }
  }
  return pose
}
function holdExterior(){
  if(v.inside)return
  // Capture the bearing before the first steering sample, including a tap
  // between frames. Leave drag, free look and zoom relative to this basis.
  v.exteriorFrame??=g.attitude.clone()
  following=false
  returning=undefined
}
function centerView(resetOutside=false,keepDistance=false,durationMs?:number){
  if(v.inside)document.getElementById('returnHint')?.remove()
  if(resetOutside){
    following=tracking
    if(v.inside)v.exteriorFrame=undefined
    if(!keepDistance)customZoom=false
  }
  const from={...v,az:Math.atan2(Math.sin(v.az),Math.cos(v.az))}
  const turn=Math.max(Math.abs(from.az),v.exteriorFrame?.angleTo(g.attitude)??0)
  const span=resetOutside&&!v.inside?355+turn*159:228+Math.hypot(from.yaw,from.pitch)*126
  returning={start:performance.now(),span:durationMs??span,from,resetOutside,keepDistance,progress:0}
  if(reduced.matches)settleView(performance.now(),true)
}
function settleView(now:number,finish=false){
  if(!returning)return
  const {start,span,from,resetOutside,keepDistance}=returning
  const a=finish?1:T.MathUtils.smootherstep(now-start,0,span)
  v.yaw=from.yaw*(1-a);v.pitch=from.pitch*(1-a)
  if(resetOutside){
    // Guidance can turn the ship during recentering. Blend the remaining
    // angle incrementally to avoid reversing the sweep as it crosses 180°.
    if(v.exteriorFrame){
      if(a===1)v.exteriorFrame=undefined
      else v.exteriorFrame.slerp(g.attitude,(a-returning.progress)/(1-returning.progress))
      returning.progress=a
    }
    const approach=portal.active&&!portal.locked
    const aim=approach?{az:.48,bank:.045,elevation:.05,shoulder:1.6}:
      following?framing():{az:0,bank:0,elevation:.18,shoulder:0}
    v.shoulder=T.MathUtils.lerp(from.shoulder,aim.shoulder,a)
    v.az=T.MathUtils.lerp(from.az,aim.az,a);v.bank=T.MathUtils.lerp(from.bank,aim.bank,a)
    v.elevation=T.MathUtils.lerp(from.elevation,aim.elevation,a)
    if(!keepDistance||!customZoom)v.distance=T.MathUtils.lerp(from.distance,exteriorDistance,a)
  }
  if(a===1){returning=undefined;save()}
}
function nearBennu(){
  if(!active.solar||f.trip)return false
  const i=bodyIndex('sol.bennu')
  return f.position.distanceTo(center(i,f.t))<=bodies[i].captureRadius
}
// Keep the previously selected deep-space throttle when leaving Bennu.
let cruiseSetting:number|undefined
function localThrottle(){
  if(portal.active)return
  if(nearBennu()){
    if(cruiseSetting===undefined){
      cruiseSetting=settings.setting
      settings.setting=Math.min(settings.setting,.01)
    }
  }else if(cruiseSetting!==undefined){
    settings.setting=cruiseSetting
    cruiseSetting=undefined
  }
}
function recenter(){
  keys.releaseArrows()
  free=false
  if(impact){
    v.az=v.elevation=v.yaw=v.pitch=0
    v.distance=105
    return
  }
  if(portal.active){
    alignGate=portal.face()
    centerView(true)
    return
  }
  watching=undefined
  if(f.trip||f.anchor||f.assist&&nearBennu())tracking=true
  centerView(true)
  save()
}
function orient(mode:OrbitMode){
  endImpact()
  portal.end()
  settings.orbitMode=mode
  click('switch')
  if(started&&f.anchor){
    arrivalTurn=false
    watching=undefined;tracking=true;free=false
    centerView(true,true)
    message(bodies[f.anchor.body].name+'  ·  '+orbitLabel(mode,f.anchor.body)+'  ·  O to cycle',1950)
  }else message('On arrival  ·  '+orbitLabel(mode,f.trip?.body??f.nearest),1850)
  save()
}
function command(action:Instruction){
  if(action==='recenter')recenter()
  if(action==='dim'||action==='bright')settings.lights=action==='dim'?.25:1
  if(action==='mute'||action==='unmute'){
    settings.mute=action==='mute'
    if(!settings.mute)sound.enable()
  }
  save()
}
function resetFlight(){
  dismissIntro()
  // Only an explicit, confirmed reset may replace an unreadable snapshot.
  // Keep its bytes separately first so even this recovery is reversible.
  if(!pilot.check())return
  portal.end()
  if(unreadableSave!==undefined)try{
    if(localStorage.getItem(storageKey)!==unreadableSave){
      message('Saved flight changed. Reload before resetting.',6500)
      return
    }
    const backup='interastra.recovery.'+Date.now()+'.'+crypto.randomUUID()+'.'+storageKey
    localStorage.setItem(backup,unreadableSave)
    unreadableSave=undefined;canSave=true
    get('save-problem').hidden=true
  }catch{message('Could not protect the old save. Storage is unavailable.',6500);return}
  // Reset may be confirmed from the guide before first boarding. The
  // resulting cockpit must own the flight, inputs and save in that case too.
  resetKeys()
  started=true;trackingShot=false
  timer.clear()
  if(f.trip)metrics.cancel('reset')
  const fresh=newFlight()
  f.restore(fresh.save(),0);stamp=(epoch+f.t)*1000
  arrivalTurn=false
  wormholeExitAt=-Infinity
  pendingWormholeImpact=false
  departure=undefined;settings.departure=undefined
  watching=undefined;customZoom=following=tracking=wasFlying=announced=free=false
  returning=undefined;v.exteriorFrame=undefined;v.yaw=v.pitch=v.shoulder=0;Object.assign(v,boarding(0));v.inside=true
  sound.stopVoice();click('start')
  cruiseSetting=undefined;settings.setting=1;settings.hidden=false
  syncView()
  tracking=!active.solar
  g.attitude.copy(tracking?guidance():initialPose(f.t).rotation)
  save();message(bodies[active.home].name+'  ·  Orbit established')
}
function message(s:string,ms=2800){
  window.clearTimeout(noticeTimer)
  notice.textContent=s
  if(ms>0)noticeTimer=window.setTimeout(()=>notice.textContent='',ms)
}
function endDrag(){drag=null;settings.takeover=0;canvas.style.cursor='grab'}
let thrusting=false
const driveInput=new V()
function releaseDrive(){
  if(!thrusting)return
  thrusting=false
  // Brake in the local flight frame. A wormhole carries that frame along
  // the original orbit. Leave charted flights and drift alone.
  if(f.assist&&!f.trip&&!f.anchor&&!f.stopping&&!portal.locked)f.brake()
}
function resetKeys(){
  tooltip();keys.clear();endDrag();portal.release();touchControls?.reset();releaseDrive()
  settings.steerX=settings.steerY=0
}
function save(){
  if(!started||!canSave||!pilot.check())return
  try{
    const data={flight:f.save(),timing:timer.save,attitude:(beforeImpact?.attitude??g.attitude).toArray(),view:beforeImpact?.view??v,tracking,following,orbitMode:settings.orbitMode,arrivalTurn,customZoom,announced,
      arrivalExperience:(f.trip&&impactTrip===f.trip||f.t<inviteUntil&&canWatch(f))?'impact':undefined,
      watching:tracking&&f.anchor&&watching!==undefined?(active.solar?watching:bodies[watching].id):undefined,
      preview:isolated&&session?{name:active.name,version:session.world.version}:undefined,
      source:!isolated?session?.channel:undefined,
      departurePose:departure&&departure.trip===f.trip?departure.original.toArray():undefined,
      setting:priorSetting??settings.setting,cruiseSetting,mute:settings.mute,lights:settings.lights,audio:sound.prefs,quality:g.display.mode,motion:settings.motion,invertPitch:settings.invertPitch}
    localStorage.setItem(storageKey,JSON.stringify(data))
    lastSaved=clock.now()
  }catch{canSave=false;message('Storage unavailable  ·  Session only',5500)}
}
get('download-save').onclick=()=>{
  if(unreadableSave===undefined)return
  const link=document.createElement('a')
  link.download='interastra-'+active.id+'-recovery.txt'
  link.href=URL.createObjectURL(new Blob([unreadableSave],{type:'text/plain;charset=utf-8'}))
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
function restore(){
  let raw:string|null
  try{raw=localStorage.getItem(storageKey)}
  catch{canSave=false;message('Storage unavailable  ·  Session only',10000);return}
  if(raw===null)return
  try{
    const data=JSON.parse(raw)
    // When a timed flight reopens without service, resume from its saved
    // instant. Reconnect will pick up the real gap from the server.
    const offline=clock.enabled&&!clock.online&&hasTicket(data.timing)
    const age=offline?0:clock.now()/1000-epoch-data.flight.t
    const watched=data.watching===undefined?undefined:active.solar?data.watching:bodyIndex(data.watching)
    if(watched!==undefined&&(!Number.isInteger(watched)||!bodies[watched]))throw Error('Unknown tracked body')
    if(!Array.isArray(data.attitude)||data.attitude.length!==4||!data.attitude.every(Number.isFinite)||
      Math.abs(Math.hypot(...data.attitude)-1)>.001||
      !data.view||typeof data.view.inside!=='boolean'||!['az','bank','elevation','distance','yaw','pitch'].every(k=>Number.isFinite(data.view[k]))||
      data.view.distance<22||data.view.distance>116||Math.abs(data.view.elevation)>1.5||Math.abs(data.view.pitch)>1.1||
      Math.abs(data.view.yaw)>Math.PI||Math.abs(data.view.az)>1e8||Math.abs(data.view.bank)>Math.PI||
      !Number.isFinite(age)||age< -3||!f.restore(data.flight,Math.max(0,age)))throw Error()
    g.attitude.fromArray(data.attitude).normalize()
    tracking=!!f.trip||!!data.tracking&&(!!f.anchor||f.assist&&nearBennu())
    const pose=data.departurePose
    if(f.trip&&Array.isArray(pose)&&pose.length===4&&pose.every(Number.isFinite)&&Math.abs(Math.hypot(...pose)-1)<.001){
      departure=departureCourse(f.trip,new T.Quaternion().fromArray(pose))
      previousAge=f.t-f.trip.start
      settings.departure=departure.sample(f.t,f.velocity.length())
    }
    if(orbitModes.includes(data.orbitMode))settings.orbitMode=data.orbitMode
    arrivalTurn=!!f.trip||!!data.flight.trip||data.arrivalTurn===true
    if(tracking&&f.anchor&&watched!==undefined)watching=watched
    const {inside,yaw,pitch,az,elevation,bank}=data.view
    customZoom=data.customZoom===true
    Object.assign(v,{inside,yaw,pitch,az,elevation,bank,distance:customZoom?data.view.distance:exteriorDistance})
    following=tracking&&data.following===true
    v.shoulder=0
    if(Number.isFinite(data.motion))settings.motion=clamp(data.motion,0,1)
    settings.invertPitch=data.invertPitch===true
    const frame=data.view.exteriorFrame
    if(following)Object.assign(v,framing())
    else if(!tracking&&Array.isArray(frame)&&frame.length===4&&frame.every(Number.isFinite)&&Math.abs(Math.hypot(...frame)-1)<.001){
      v.exteriorFrame=new T.Quaternion().fromArray(frame).normalize()
      if(Number.isFinite(data.view.shoulder))v.shoulder=clamp(data.view.shoulder,0,1.6)
    }
    if(manualSpeeds.includes(data.setting))settings.setting=data.setting
    if(manualSpeeds.includes(data.cruiseSetting))cruiseSetting=data.cruiseSetting
    localThrottle()
    settings.mute=!!data.mute;settings.lights=data.lights===.25?.25:1
    g.display.set(data.quality)
    if(data.audio){
      const a=data.audio
      if(Number.isFinite(a.level))sound.prefs.level=clamp(a.level,0,1)
      if(typeof a.voice==='string'&&a.voice.length<=192)sound.prefs.voice=a.voice
      for(const key of ['speech','music'] as const)if(typeof a[key]==='boolean')sound.prefs[key]=a[key]
    }
    announced=!!data.announced||f.approaching
    wasFlying=!!f.trip
    resumed=true
    started=true
    if(tracking)g.attitude.copy(guidance())
    else if(data.flight.anchor)rotateOrbit(Math.max(0,age))
    message((data.flight.ephemeris===undefined&&f.trip?'Course updated for JPL positions':'Flight restored')+'  ·  '+f.phase)
    if(offline)clock.useSavedTime(f.t)
    if(active.solar)timer.restore(data.timing)
    // Only the invitation can cross a reload. It never changes a
    // destination, bypasses a receipt or resumes the flash on its own.
    if(active.solar&&data.arrivalExperience==='impact'){
      if(f.trip?.body===active.home)impactTrip=f.trip
      else if(f.anchor&&canWatch(f))inviteUntil=f.anchor.start+35
    }
  }catch{
    unreadableSave=raw;canSave=false
    get('save-problem').hidden=false
    message('Save unavailable  ·  Original kept. Open ? for recovery. This flight is temporary.',12000)
  }
}
let showedReturn=false,showedForward=false
function away(){return v.inside&&(Math.abs(v.yaw)>.32||Math.abs(v.pitch)>.25)}
function returnHint(){
  if(home)return
  if(!started||settings.hidden)return
  if(v.inside){
    if(!away()||showedForward)return
    showedForward=true
  }else{
    if(!handheld.matches||showedReturn)return
    showedReturn=true
  }
  document.getElementById('returnHint')?.remove()
  const hint=document.createElement('div')
  hint.id='returnHint'
  hint.textContent=v.inside?(handheld.matches?'Tap to face forward':'Press R to face forward'):'Tap to return to cockpit'
  document.body.append(hint)
  window.setTimeout(()=>hint.remove(),4000)
}
function toggle(inside=!v.inside,suggest=true){
  g.cut.begin(v.inside,!started)
  v.inside=inside
  // The opening flyby is a close-up. Pull back for flight during the cut,
  // before steering can move the nose or engines out of the frame.
  if(!v.inside&&!customZoom&&!impact)v.distance=exteriorDistance
  if(!started){
    started=true;click('start')
    if(inside)sound.speak(firstEarth&&suggest?
      'Welcome aboard. Your first flight is on the navigation display.':'Welcome aboard. All systems ready.')
  }else if(v.inside)click('switch')
  sound.update(f,settings.power??0,settings.mute,settings.departure)
  // Keep held flight keys across camera cuts. Menus and focus loss
  // release the controls independently.
  tooltip();endDrag()
  if(free){keys.releaseArrows();free=false;centerView()}
  document.getElementById('returnHint')?.remove()
  syncView()
  returnHint()
  trackingShot=false
  save()
}
// The same center display and N key always lead to the editable map.
function openMap(){
  if(settings.firstFlight&&firstSuggestion()&&intro.visible(performance.now())){
    metrics.earthrise('preview')
    // Do not count a suggested pass as the pilot's first explicit choice.
    return chart(undefined,100,earthrise.level,false,earthrise.pass)
  }
  chart()
}
function chart(target?:number,pct?:number,altitude?:Level,turn=false,pass?:string){
  clearInterrupted()
  endImpact()
  dismissIntro()
  if(!v.inside||!started)toggle(true,false)
  dialog.dismiss();click('open')
  resetKeys()
  if('loadRest' in g.space)g.space.loadRest()
  ensureNav().open(target,pct,altitude,turn,pass)
  metrics.map()
  if(target!==undefined)metrics.target(active.solar?bodies[target].name:undefined)
}
function openWormholes(){
  clearInterrupted()
  endImpact()
  dismissIntro()
  if(!v.inside||!started)toggle(true,false)
  dialog.dismiss();click('open')
  resetKeys()
  if('loadRest' in g.space)g.space.loadRest()
  ensureNav().openWormholes()
  metrics.map()
}
function endImpact(){
  if(!loadingImpact&&!beforeImpact)return
  loadingImpact=undefined
  sound.observe(false)
  impact?.dispose()
  impact=undefined
  if(!beforeImpact)return
  settings.hidden=beforeImpact.hidden
  settings.impact=undefined
  const inside=v.inside
  Object.assign(v,beforeImpact.view,{inside})
  g.attitude.copy(beforeImpact.attitude)
  free=beforeImpact.free
  beforeImpact=undefined
  returning=undefined
  resetKeys()
  save()
}
async function beginImpact(){
  if(!canWatch(f)||!('weatherLayers' in g.space)||interrupted||!pilot.check())return
  inviteUntil=-Infinity
  const request=loadingImpact=Symbol()
  dismissIntro()
  if(!started)toggle(false,false)
  resetKeys()
  portal.end()
  sound.stopVoice()
  message('')
  sound.observe(true)
  try{
    const {watchImpact}=await import('./impact/show.ts')
    if(request!==loadingImpact)return
    if(interrupted||!pilot.check()||!canWatch(f)||(nav?.isOpen()??false)||dialog.isOpen()||controls.menu.open)return endImpact()
    settleView(performance.now(),true)
    beforeImpact??={view:{...v},attitude:g.attitude.clone(),hidden:settings.hidden,free}
    trackingShot=free=settings.hidden=false
    v.exteriorFrame=undefined
    v.az=v.elevation=v.bank=v.yaw=v.pitch=v.shoulder=0
    v.distance=105
    if(impact)impact.replay()
    else impact=watchImpact(f,g.render,g.attitude,g.space.weatherLayers,{
      leave:endImpact,again:()=>void beginImpact(),mute:()=>action('mute'),score:sound.prefs.music,
      support:()=>controls.openDonate()
    })
    loadingImpact=undefined
  }catch(e){
    if(request!==loadingImpact)return
    endImpact()
    message('Impact simulation unavailable. Check the local game files.',4800)
    console.warn(e)
  }
}
let supportTimer=0
function scheduleSupport(kind:'arrival'|'resume',delay:number){
  if(supportTimer||supportPromptSeen())return
  supportTimer=window.setTimeout(()=>{
    supportTimer=0
    if(interrupted||isolated||supportPromptSeen()||impact||controls.menu.open||dialog.isOpen()||(nav?.isOpen()??false))return
    controls.showSupport(kind)
  },delay)
}
const controls=orbitMenu({
  release:()=>{endImpact();resetKeys()},
  switchView:()=>toggle(),
  exterior:()=>{if(v.inside)toggle(false)},
  moonGames:()=>{if(currentOrbit()==='sol.moon')g.beacon.moon.click()},
  resumeCourse:()=>{
    const course=interruptedCourse
    clearInterrupted()
    if(!course||f.trip||!bodies[course.body])return
    const origin=f.anchor??undefined
    const plan=f.plan(course.body,course.limit,course.level,course.pass)
    if(plan.valid&&f.engage(plan))startAutopilot(origin)
    else chart(course.body,(course.limit/light)*100,course.level,false,course.pass)
  },
  experiences:!isolated?{
    orbit:currentOrbit,
    impactReady:()=>canWatch(f),
    available:item=>item.key==='wormhole'?true:active.solar&&!!item.body&&active.index.has(item.body),
    choose(item){
      if(item.key==='wormhole')return openWormholes()
      if(!active.solar||!item.body||!active.index.has(item.body))return
      if(item.key==='impact'){
        if(canWatch(f))return void beginImpact()
        impactRequest=true
        return chart(bodyIndex(item.body),undefined,item.level,false,item.pass)
      }
      if(item.key===earthrise.key)metrics.earthrise('preview')
      // Preview only. In-orbit game access still checks the real saved flight.
      if(!item.here||currentOrbit()!==item.body){
        return chart(bodyIndex(item.body),undefined,item.level,false,item.pass)
      }
      if(item.body==='sol.saturn')return g.beacon.link.click()
      if(item.body==='sol.moon')return g.beacon.moon.click()
      if(!v.inside)toggle(true)
      recenter()
    }
  }:undefined
})
function impactLink(){
  if(!home||location.hash!=='#impact'||!ready||!active.solar||isolated||interrupted)return
  if((nav?.isOpen()??false)||dialog.isOpen()||portal.active||impact||loadingImpact)return
  controls.openImpact()
  history.replaceState(history.state,'',location.pathname+location.search)
}
const readout=exteriorReadout(controls.tools)
const touchControls=mobileControls(sign=>adjust(sign))
function syncView(){
  enter.hidden=started
  controls.update(started,v.inside)
}
function manual(translate=false){
  if(portal.auto&&!portal.locked)portal.cancelAuto()
  endImpact()
  impactTrip=null
  pendingWormholeImpact=false
  wormholeExitAt=-Infinity
  dismissIntro()
  timer.clear()
  if(f.trip){
    const cancelled=f.trip
    interruptedCourse={
      body:cancelled.body,limit:cancelled.limit,level:levelFor(cancelled.destination),
      pass:cancelled.destination.pass,name:bodies[cancelled.body].name,until:performance.now()+20000
    }
    controls.showResume(interruptedCourse.name)
    metrics.cancel('takeover')
    resetKeys()
    free=false
    if(v.inside)centerView()
  }
  departure=undefined;settings.departure=undefined
  if(portal.active||!translate||watching!==undefined||!f.assist||!nearBennu())tracking=false
  if(!tracking)holdExterior()
  if(f.trip||f.anchor||f.stopping){f.takeOver();arrivalTurn=false;watching=undefined;sound.stopVoice();save()}
}
function adjust(sign:number){
  click('throttle')
  const index=manualSpeeds.indexOf(settings.setting)
  settings.setting=manualSpeeds[clamp(index+sign,0,manualSpeeds.length-1)]
  message('Manual thrust  ·  '+speed(settings.setting),1350)
  save()
}
function locked(){
  message(handheld.matches?'Autopilot  ·  Hold TAKE OVER':'Autopilot  ·  Press B to take over',1700)
}
function action(name:Action){
  if(name==='assist'&&f.trip){locked();return}
  g.cabin.actuate(name)
  if(name==='view'){toggle();return}
  if(name==='mute'){
    const enable=settings.mute||!sound.prefs.level||(handheld.matches&&sound.state()!=='playing')
    if(!handheld.matches)click('switch')
    command(enable?'unmute':'mute')
    sound.update(f,settings.power??0,settings.mute,settings.departure)
    if(enable&&handheld.matches)sound.cue('soundCheck')
    if(!handheld.matches||sound.state()==='failed')message(settings.mute?'Audio muted':sound.status())
    return
  }
  if(name==='orbit'){
    const next=f.anchor&&(!tracking||watching!==undefined)?settings.orbitMode:
      orbitModes[(orbitModes.indexOf(settings.orbitMode)+1)%orbitModes.length]
    orient(next)
    return
  }
  if(!['throttle','faster','slower','map'].includes(name))click(name==='terminal'||name==='help'||name==='donate'?'key':'switch')
  switch(name){
    case 'map':openMap();break
    case 'terminal':showDialog('terminal');break
    case 'help':showDialog('help');break
    case 'donate':controls.openDonate();break
    case 'stick':case 'takeover':manual();sound.speak('Manual control.');message('Manual control  ·  '+(f.assist?'Assisted':'Drift'));break
    case 'assist':manual();f.assist=!f.assist;sound.speak(f.assist?'Flight assistance on.':'Drift mode. Momentum retained.');message(f.assist?'Flight assistance on':'Drift  ·  Momentum retained');break
    case 'brake':resetKeys();manual();f.brake();sound.cue('brake');sound.speak('Braking.');message('Braking');break
    case 'light':settings.lights=settings.lights>.45?.25:1;message(settings.lights>.45?'Cabin lights on':'Cabin lights dimmed');break
    case 'faster':case 'slower':adjust(name==='faster'?1:-1);break
    case 'throttle':adjust(1);break
  }
  save()
}
const takeoverMs=750
function gesture(hot:Action|null,button:number,touch:boolean){
  if(!v.inside)return 'orbit'
  if(impact)return 'look'
  if(f.trip||free||button===2||hot==='map')return 'look'
  if(hot==='throttle'||hot==='stick'&&touch)return hot
  if(hot)return 'key'
  return !touch||f.anchor&&!portal.active||away()?'look':'steer'
}
let drag:{x:number,y:number,lastX:number,lastY:number,id:number,button:number,hot:Action|null,
  moved:boolean,sx:number,sy:number,viewTap:boolean,start:number,mode:ReturnType<typeof gesture>,hold:Flight['trip']}|null=null
function updateHold(){
  if(!drag?.hold)return
  if(drag.hold!==f.trip){endDrag();return}
  if(drag.moved)return
  settings.takeover=Math.min(1,(performance.now()-drag.start)/takeoverMs)
  if(settings.takeover>=1)action('takeover')
}
function pick(x:number,y:number):{hot:Action|null,viewTap:boolean}{
  if(!v.inside)return {hot:null,viewTap:true}
  ray.setFromCamera(new T.Vector2(x*2/innerWidth-1,1-y*2/innerHeight),g.eye)
  const hit=ray.intersectObjects(g.cabin.targets,false)[0]??
    (settings.touchAudio&&!settings.hidden?ray.intersectObjects(g.cabin.touchTargets,false)[0]:undefined)
  // Keep the glass separate from instrument hits so dragging it still steers or looks around.
  return {hot:hit?.object.userData.action??null,viewTap:!hit&&g.hitsGlass(ray)}
}
canvas.oncontextmenu=e=>e.preventDefault()
canvas.onpointerleave=()=>tooltip()
canvas.onpointerdown=e=>{
  if(interrupted||!ready||portal.locked||(nav?.isOpen()??false)||dialog.isOpen())return
  if(e.pointerType==='touch'&&!e.isPrimary){endDrag();return}
  if(drag)return
  tooltip()
  trackingShot=false;returning=undefined
  canvas.setPointerCapture(e.pointerId)
  const {hot,viewTap}=pick(e.clientX,e.clientY)
  // Choose the gesture once. Even if we arrive mid-swipe, a look can never
  // turn into a steering command, or a short press into a takeover.
  const hold=e.button===0&&(hot==='takeover'||hot==='stick')?f.trip:null
  drag={x:e.clientX,y:e.clientY,lastX:e.clientX,lastY:e.clientY,id:e.pointerId,button:e.button,hot,
    moved:false,sx:0,sy:0,viewTap,start:performance.now(),hold,mode:gesture(hot,e.button,e.pointerType==='touch')}
}
canvas.onpointermove=e=>{
  if(portal.locked||(nav?.isOpen()??false)||dialog.isOpen())return
  if(!drag){
    if(e.pointerType==='touch')return
    const {hot,viewTap}=pick(e.clientX,e.clientY)
    canvas.style.cursor=hot||viewTap?'pointer':'grab'
    tooltip(hot,e.clientX,e.clientY)
    return
  }
  if(e.pointerId!==drag.id)return
  if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>(e.pointerType==='touch'?10:4))drag.moved=true
  if(!drag.moved)return
  canvas.style.cursor='grabbing'
  settings.takeover=0
  // Safari can report zero movementX/Y for touch pointers. CSS coordinates
  // work for touch, pen and mouse and include the initial tap tolerance.
  const dx=e.clientX-drag.lastX,dy=e.clientY-drag.lastY
  drag.lastX=e.clientX;drag.lastY=e.clientY
  if(drag.mode==='throttle'){
    const change=Math.trunc((drag.y-e.clientY)/19)
    if(change){adjust(change);drag.y-=change*19}
  }else if(drag.mode==='stick'&&!f.trip){
    tracking=false
    const span=Math.max(56,innerHeight*.102)
    drag.sx=clamp((e.clientX-drag.x)/span,-1,1)
    drag.sy=clamp((e.clientY-drag.y)/span,-1,1)
  }else if(drag.mode==='orbit'){
    if(!impact)following=false
    const gain=.005*(impact?Math.min(1,g.eye.fov/42):1)
    v.az-=dx*gain
    v.elevation=clamp(v.elevation+dy*gain,-1.49,1.49)
  }else if(drag.mode==='look'){
    const gain=e.pointerType==='touch'?Math.PI/Math.min(innerWidth*1.12,660):.0045
    const yaw=v.yaw+dx*gain
    v.yaw=Math.atan2(Math.sin(yaw),Math.cos(yaw))
    v.pitch=clamp(v.pitch+dy*Math.min(gain,.0045),-.86,.99)
  }else if(drag.mode==='steer'&&!f.trip){
    alignGate=undefined
    tracking=false
    g.attitude.multiply(angles(-dx*.003,-dy*.003)).normalize()
    settings.steerX=clamp(dx*.15,-1,1);settings.steerY=clamp(dy*.15,-1,1)
  }
}
canvas.onpointerup=e=>{
  if(!drag||drag.id!==e.pointerId)return
  const tap=Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<=(e.pointerType==='touch'?10:4)
  if(tap&&!drag.moved&&drag.button===0){
    if(drag.hold){
      updateHold()
      if(drag)locked()
    }else if(drag.hot){
      const control=drag.hot
      if((impact||loadingImpact)&&!['mute','light','view'].includes(control))endImpact()
      action(control)
    }
    else if(away()&&(!drag.viewTap||e.pointerType==='touch'))centerView()
    else if(drag.viewTap&&performance.now()-drag.start<550)toggle()
  }
  if(drag?.moved){save();returnHint()}
  endDrag()
  const {hot,viewTap}=pick(e.clientX,e.clientY)
  canvas.style.cursor=hot||viewTap?'pointer':'grab'
}
canvas.onpointercancel=resetKeys
canvas.onlostpointercapture=e=>{if(drag?.id===e.pointerId)endDrag()}
let wheel=0
canvas.addEventListener('wheel',e=>{
  e.preventDefault()
  if(portal.locked||(nav?.isOpen()??false)||dialog.isOpen())return
  if(!v.inside){if(!impact)customZoom=true;trackingShot=false;returning=undefined;v.distance=clamp(v.distance*Math.exp(e.deltaY*.001),impact?66:23,impact?148:115);save();return}
  if(impact)return
  wheel+=e.deltaY
  if(Math.abs(wheel)>=26){adjust(-Math.sign(wheel));wheel=0}
},{passive:false})
window.addEventListener('pointerdown',e=>{if(e.pointerType!=='touch')sound.activate()},true)
// Touch browsers may grant playback only on release. Let the canvas handle
// the sound key first so a locked context isn't resumed and instantly muted.
window.addEventListener('touchend',e=>{
  if(!started||interrupted||!ready)return
  if(drag?.hot!=='mute'&&!(e.target instanceof Element&&e.target.closest('#chartSound')))sound.activate()
},{passive:true})
function currentOrbit(){
  if(active.solar&&started&&f.anchor&&!f.trip)return bodies[f.anchor.body].id
}
function prepareGame(place:GameOrbit){
  if(interrupted||!pilot.check()||currentOrbit()!==place)return false
  resetKeys()
  save()
  if(!canSave)message('Allow browser storage to share your orbit with the game.',5000)
  return canSave
}
g.beacon.link.onclick=()=>{
  g.beacon.link.blur()
  return prepareGame('sol.saturn')
}
g.beacon.moon.onclick=()=>{
  if(!prepareGame('sol.moon')||g.beacon.menu.open)return
  if(f.anchor?.pass===earthrise.pass)metrics.earthrise('games')
  g.beacon.moon.setAttribute('aria-expanded','true')
  g.beacon.menu.showModal()
}
g.beacon.menu.addEventListener('click',e=>{
  if(!(e.target instanceof Element&&e.target.closest('a')))return
  if(!prepareGame('sol.moon'))e.preventDefault()
  g.beacon.menu.close()
})
enter.onclick=()=>{enter.hidden=true;toggle(true)}
const buttons:Record<string,Action>={KeyO:'orbit',KeyB:'takeover',KeyX:'brake',KeyV:'assist',KeyM:'mute',KeyL:'light',Slash:'help',Enter:'terminal',Equal:'faster',Minus:'slower'}
window.addEventListener('keydown',e=>{
  if(interrupted||!ready||e.metaKey||e.altKey||controls.menu.open||g.beacon.menu.open||document.querySelector('#library[open]'))return
  if(portal.locked){
    if(e.code==='KeyM'&&!e.repeat)action('mute')
    if(e.code==='KeyC'&&!e.repeat)toggle()
    return
  }
  if(e.target instanceof Node&&portal.guide.contains(e.target)&&['Enter','Space'].includes(e.code))return
  if(e.target instanceof Node&&controls.tools.contains(e.target)&&['Enter','Space'].includes(e.code))return
  if(e.target instanceof Element&&e.target.closest('#impact button')&&['Enter','Space'].includes(e.code))return
  if(e.target===g.beacon.moon&&['Space','Enter'].includes(e.code))return
  if(e.target===g.beacon.link){
    if(e.code==='Enter')return
    if(e.code==='Space'){e.preventDefault();if(!e.repeat)g.beacon.link.click();return}
  }
  sound.activate();tooltip()
  if(dialog.isOpen()){if(e.code==='Escape'){e.preventDefault();dialog.dismiss()}return}
  if(nav?.isOpen()){
    if(e.repeat&&['Enter','NumpadEnter'].includes(e.code))e.preventDefault()
    if(!e.repeat||e.code.startsWith('Arrow'))nav.keyboard(e)
    return
  }
  if(e.repeat)return
  const k=e.code
  if(impact||loadingImpact){
    if(k==='Escape'){e.preventDefault();endImpact();return}
    if(k==='KeyR'){recenter();return}
    const steer=flightKeys.has(k)&&!(free&&k.startsWith('Arrow'))&&!k.startsWith('Shift')
    if(steer||k==='KeyO'||k==='KeyB'||k==='KeyX'||k==='KeyV')endImpact()
  }
  if(portal.active&&k==='Escape'){portal.end('Wormhole closed');return}
  if(k==='KeyN'){e.preventDefault();openMap();return}
  if(k==='KeyH'){settings.hidden=!settings.hidden;sessionTag.hidden=active.solar||settings.hidden;notice.textContent='';return}
  if(k==='Escape'&&settings.firstFlight){dismissIntro();return}
  if(!started&&k==='Slash'){e.preventDefault();showDialog('help');return}
  if(!started){if(k==='Enter'||k==='Space'||k==='KeyC'){e.preventDefault();toggle(true)}return}
  if(k==='KeyT'){e.preventDefault();showDialog('terminal',true);return}
  if(buttons[k]){e.preventDefault();action(buttons[k]);return}
  if(k==='KeyC')toggle()
  if(k==='KeyF'){
    keys.releaseArrows()
    free=!free
    if(free){returning=undefined;message('Look around  ·  Arrow keys  ·  F to finish')}
    else{centerView();message(f.trip?'':'Arrows steer')}
  }
  if(k==='KeyR'||k==='Escape'){
    recenter()
  }
  if(flightKeys.has(k)){
    e.preventDefault()
    if(f.trip&&!(free&&k.startsWith('Arrow'))){if(!k.startsWith('Shift'))locked();return}
    keys.press(k)
  }
})
window.addEventListener('keyup',e=>{
  const tap=keys.tap(e.code,!free&&settings.invertPitch)
  if(tap)steer(tap)
  if(!keys.release(e.code))return
  if(!keys.translation(portal.holding).lengthSq())releaseDrive()
  save()
})
window.addEventListener('blur',resetKeys)
window.addEventListener('online',async()=>{
  if(interrupted||!pilot.check())return
  await clock.sync()
  if(!interrupted&&pilot.check())timer.reconnect()
})
document.addEventListener('visibilitychange',()=>{
  resetKeys()
  if(document.hidden){save();dialog.stop();sound.stopVoice();sound.update(f,0,settings.mute)}
  else if(!interrupted&&pilot.check()){
    sound.foreground()
    tick(performance.now(),true)
  }
})
const lifetime=new AbortController()
window.addEventListener('hashchange',impactLink,{signal:lifetime.signal})
window.addEventListener('pagehide',e=>{
  save()
  if(e.persisted)return
  interrupted=true
  endImpact()
  portal.end()
  // Do not run graphics recovery for deliberately released contexts.
  lifetime.abort()
  sound.dispose()
  nav?.dispose()
  g.dispose()
})
function rotateOrbit(dt:number){
  const o=f.anchor
  if(!o)return
  const axis=new V().fromArray(o.radial).cross(new V().fromArray(o.tangent)).normalize()
  const angle=Math.sqrt(bodies[o.body].mu/o.radius**3)*dt
  g.attitude.premultiply(new T.Quaternion().setFromAxisAngle(axis,angle)).normalize()
}
function guidance(){
  const i=f.trip?.body??watching??f.anchor?.body??f.nearest
  const orbit=orbitAim()
  if(orbit){
    if(orbit.settled)arrivalTurn=false
    return orbit.rotation
  }
  if(f.trip)return departure?.rotation(f.t,motionLevel())??approachAttitude(f.trip,f.position,f.t,settings.orbitMode,motionLevel())
  if(nearBennu()){
    const up=new V(0,1,0).applyQuaternion(g.attitude)
    const radial=f.position.clone().sub(center(i,f.t)).normalize()
    up.projectOnPlane(radial)
    if(up.lengthSq()>.001)return sight(f.position,i,f.t,undefined,up.normalize())
  }
  return sight(f.position,i,f.t)
}
function updateDeparture(quiet:boolean){
  const p=f.trip
  if(!p||departure?.trip!==p){
    departure=undefined;settings.departure=undefined
    return
  }
  const d=settings.departure=departure.sample(f.t,f.velocity.length())
  const now=f.t-p.start,last=previousAge
  previousAge=now
  if(!d){
    if(now>=departure.finish)departure=undefined
    return
  }
  if(quiet||document.hidden||f.approaching||dialog.isOpen()||(nav?.isOpen()??false)||settings.hidden)return
  const crossed=(at:number)=>last<at&&at<=now
  if(departure.cruise&&crossed(departure.peak+.58)&&f.phase==='Cruise'){
    const eta=duration(f.remaining)
    message('Cruising velocity  ·  '+speed(f.velocity.length())+'  ·  '+eta+' to orbit',3600)
    sound.speak('Cruising velocity established. '+narrate(eta)+' to '+bodies[p.body].name+' orbit.')
  }else if(departure.hold&&crossed(departure.glance)&&v.inside&&departure.peak-now>4){
    const view=lastLook(p,f.position,f.t,g.attitude)
    if(view){
      message(view.text,2600)
      if(!sound.announcing&&!sound.reading)sound.speak(view.speech)
    }
  }
}
function steer(turn:{yaw:number,pitch:number,roll:number}){
  if(free&&(turn.yaw||turn.pitch)){
    returning=undefined
    if(v.inside){
      v.yaw=T.MathUtils.euclideanModulo(v.yaw+turn.yaw*2+Math.PI,2*Math.PI)-Math.PI
      v.pitch=clamp(v.pitch+turn.pitch*2,-.86,.99)
    }else{
      if(!impact)following=false
      v.az+=turn.yaw*2
      v.elevation=clamp(v.elevation+turn.pitch*2,-1.49,1.49)
    }
  }
  if(f.trip)return
  const yaw=free?0:turn.yaw,pitch=free?0:turn.pitch
  if(turn.roll||yaw||pitch){
    holdExterior()
    tracking=false
    alignGate=undefined
    g.attitude.multiply(angles(yaw,pitch,turn.roll)).normalize()
  }
}
// Keep elapsed time intact while a sleeping tab or a distant manual
// departure upgrades to the complete table. Never integrate a partial step.
let extending=false
function spanReady(){
  if(!checkRange)return true
  if(extending)return false
  const job=checkRange(clock.now()/1000,active.solar?f.position.lengthSq():0)
  if(!job)return true
  extending=true
  job.then(()=>{checkRange=undefined;extending=false}).catch(()=>{
    metrics.failure('orbits')
    interrupt('Extended orbit data unavailable. Reconnect and try again.')
  })
  return false
}
function tick(now:number,restoring=false){
  if(restoring&&!spanReady())return
  clock.checkSleep()
  const wall=clock.now(),dt=Math.max(0,(wall-stamp)/1000)
  stamp=Math.max(stamp,wall)
  const elapsed=Math.min(.08,Math.max(0,(now-since)/1000))
  since=now
  settleView(now)
  const stick=!f.trip&&drag?.mode==='stick'&&drag.moved?drag:undefined
  const pad=!f.trip&&!impact&&started?touchControls.state():{sx:0,sy:0,thrust:0}
  const turn=keys.steer(elapsed,!free&&settings.invertPitch)
  if(stick){turn.yaw-=stick.sx*elapsed*.69;turn.pitch-=stick.sy*elapsed*.69}
  if(pad.sx||pad.sy){
    const inv=settings.invertPitch?-1:1
    turn.yaw-=pad.sx*elapsed*.78
    turn.pitch-=pad.sy*elapsed*.78*inv
  }
  steer(turn)
  if(portal.auto&&!portal.locked)alignGate=portal.face()
  if(alignGate){
    g.attitude.rotateTowards(alignGate,reduced.matches?Math.PI:elapsed*1.8)
    if(g.attitude.angleTo(alignGate)<.001)alignGate=undefined
  }
  const thrust=f.trip?new V():keys.translation(portal.holding)
  if(!f.trip&&pad.thrust)thrust.z=clamp(thrust.z-pad.thrust,-1,1)
  driveInput.copy(thrust)
  if(thrust.lengthSq())thrusting=true
  else releaseDrive()
  if(thrust.lengthSq()&&(f.anchor||f.stopping)){
    if(portal.auto&&!portal.locked)f.takeOver()
    else manual(true)
  }
  const lever=clamp(-thrust.z,-1,1)
  settings.lever+=(lever-settings.lever)*(1-Math.exp(-elapsed*9))
  const deflection=Math.max(.0001,elapsed*.78)
  const yaw=free?0:turn.yaw,pitch=free?0:turn.pitch
  settings.steerX=T.MathUtils.damp(settings.steerX,clamp(-yaw/deflection,-1,1),yaw?24:7,elapsed)
  settings.steerY=T.MathUtils.damp(settings.steerY,clamp(-pitch/deflection,-1,1),pitch?24:7,elapsed)
  const power=settings.setting*(keys.boost?5:1)
  const magnitude=Math.min(power,light)*Math.min(1,thrust.length())
  // During an assisted survey keep strafing tangential and fore/aft
  // thrust radial. Steering or taking over explicitly releases the lock.
  if(tracking&&f.assist&&thrust.lengthSq()&&nearBennu()){
    const away=f.position.clone().sub(center(f.nearest,f.t)).normalize()
    const up=new V(0,1,0).applyQuaternion(g.attitude)
    const right=up.cross(away).normalize()
    thrust.setLength(magnitude).applyMatrix3(new T.Matrix3().setFromMatrix4(
      new T.Matrix4().makeBasis(right,away.clone().cross(right),away)))
  }else if(thrust.lengthSq())thrust.setLength(magnitude).applyQuaternion(g.attitude)
  const oldPhase=f.phase,anchor=f.anchor
  const stopping=f.stopping
  const destination=f.trip?.destination
  const stage=f.trip&&lunarStage(f.trip,f.t)
  // Sound the chord when the leading edge rises, including at reduced
  // cruise settings. A resume or a missed reveal stays quiet.
  const rising=stage==='Earthrise'&&f.trip&&!restoring&&dt<3&&!document.hidden&&earthLimb(f.position,f.trip.body,f.t)<0
  f.step(dt,thrust)
  if(rising&&f.trip&&earthLimb(f.position,f.trip.body,f.t)>=0)sound.cue('earthrise')
  portal.step(!!thrust.lengthSq(),!(nav?.isOpen()??false)&&!dialog.isOpen()&&!document.hidden&&!controls.menu.open&&!restoring,motionLevel())
  if(anchor!==f.anchor)controls.refreshExperiences()
  localThrottle()
  if(tracking&&!f.anchor&&!f.trip&&!nearBennu())tracking=false
  timer.poll()
  if(destination&&f.anchor===destination)metrics.arrived(active.solar?bodies[destination.body].name:'Other system')
  updateHold()
  updateDeparture(restoring||dt>1.5)
  if(stopping&&!f.stopping&&!restoring&&!portal.locked)message(f.anchor?'Orbit stabilized':'Braking complete',1550)
  settings.brake=f.stopping||f.phase==='Safety brake'||f.phase==='Braking'
  if(!tracking||!f.anchor)watching=undefined
  settings.aligned=tracking&&watching===undefined
  settings.computer=watching!==undefined?'Facing '+bodies[watching].name+'   ·   R':undefined
  if(beforeImpact)g.attitude.copy(beforeImpact.attitude)
  if(tracking){
    if(restoring||dt>4)g.attitude.copy(guidance())
    else{
      if(anchor&&f.anchor&&watching===undefined)rotateOrbit(dt)
      const direction=guidance()
      const error=g.attitude.angleTo(direction)
      const guided=!!f.anchor&&watching===undefined
      const blend=1-Math.exp(-elapsed*(f.trip?3.6:guided?2.05:2.6))
      const rate=guided?(reduced.matches?.45:.79):1.42
      g.attitude.slerp(direction,Math.min(blend,elapsed*rate/Math.max(error,1e-6)))
    }
  }else if(anchor&&f.anchor&&!portal.active)rotateOrbit(dt)
  if(beforeImpact)beforeImpact.attitude.copy(g.attitude)
  if(impact&&!impact.update(g.attitude,settings.hidden,v.inside,motionLevel()))endImpact()
  if(!tracking)following=false
  if(!following&&!returning&&!portal.active&&!v.exteriorFrame)v.shoulder=T.MathUtils.damp(v.shoulder,0,6.5,elapsed)
  if(!impact&&following&&!returning){
    const target=framing(),a=restoring||dt>4||reduced.matches?1:1-Math.exp(-elapsed*5.3)
    v.shoulder=T.MathUtils.lerp(v.shoulder,1,a)
    v.az=T.MathUtils.lerp(v.az,target.az,a)
    v.elevation=T.MathUtils.lerp(v.elevation,target.elevation,a)
    v.bank=T.MathUtils.lerp(v.bank,target.bank,a)
  }
  if(f.trip&&!portal.locked&&!announced&&f.approaching){
    announced=true
    save()
    if(!restoring&&dt<3&&!document.hidden&&stage){
      if(stage!=='Earthrise'||rising)sound.speak('Earthrise ahead. Watch the lunar horizon.')
    }else if(!restoring&&dt<3&&!document.hidden){
      const body=bodies[f.trip.body].name
      message('Approaching '+body+'  ·  '+duration(f.remaining)+' to orbit',4400)
      sound.cue('approach')
      sound.speak('Approaching '+spokenName(f.trip.body)+'. '+secondsSpoken(f.remaining)+' to orbit.')
    }
  }
  if(wasFlying&&!f.trip&&f.anchor){
    const impactArrival=impactTrip?.destination===f.anchor&&canWatch(f)
    impactTrip=null
    const rise=active.solar&&f.anchor===destination&&f.anchor.pass===earthrise.pass
    if(rise)metrics.earthrise('arrived')
    if(!restoring&&dt<3&&!document.hidden){
      if(rise)earthriseMoment=f.anchor.start
      if(!stage)sound.cue(rise?'earthrise':'orbit')
      const i=f.anchor.body
      sound.speak(bodies[i].id==='sol.moon'?'Lunar orbit established.':bodies[i].id==='sol.earth'?'Earth orbit established. Welcome home.':
        bodies[i].id==='sol.sun'?'Solar orbit established.':bodies[i].name+' orbit established.')
    }
    if(impactArrival)inviteUntil=f.anchor.start+35
    if(rise&&!restoring)message('')
    else message(bodies[f.anchor.body].name+'  ·  Orbit established  ·  '+orbitLabel(settings.orbitMode,f.anchor.body)+'  [O]')
    if(!restoring&&!isolated&&!supportPromptSeen()){
      scheduleSupport('arrival',rise?22000:12000)
    }
  }
  if(oldPhase!=='Safety brake'&&f.phase==='Safety brake'){message('Safety brake  ·  Stabilizing');sound.cue('alert');if(!restoring&&dt<3)sound.speak('Safety brake engaged.')}
  wasFlying=!!f.trip
  if(wall-lastSaved>2300||lastPhase!==f.phase){lastPhase=f.phase;save()}
}
let lastScene=-Infinity
let nextDraw=0
function frame(now:number){
  tick(now)
  // Keep the flight clock and inputs at the browser cadence. Only pace drawing.
  if(g.display.mode==='auto'){
    const interval=1000/30
    if(now+1<nextDraw)return
    nextDraw=(now-nextDraw>=interval?now:nextDraw)+interval
  }else nextDraw=0
  if(!started&&trackingShot){
    if(bodies[active.home].hole){
      // A wider shoulder shot keeps both the silhouette and the ship in
      // view. Stay on the same exterior rig, even at reduced motion.
      const phase=reduced.matches?0:(f.t-inception)*.032
      Object.assign(v,{az:.486+.068*Math.sin(phase),elevation:.056+.019*Math.sin(.76*phase),
        bank:-.042+.057*Math.sin(.52*phase),distance:52+3*Math.cos(phase),shoulder:1.57})
    }else if(!reduced.matches)Object.assign(v,boarding(f.t-inception))
  }
  const motion=motionLevel()
  seat.sample(f,g.attitude,motion)
  const d=settings.departure
  const rush=Math.max(d?.rush??0,wormholeRush())
  g.space.setEffect(motion,rush*motion,(d?.crest??0)*motion)
  const drive=Math.max(Math.abs(settings.lever)*.76,seat.load,(d?.ignition??0)*.83,d?.burn??0)
  settings.power=drive
  sound.update(f,drive,settings.mute,d)
  impact?.listen(sound.simulation,settings.mute||!sound.prefs.level)
  settings.touchAudio=handheld.matches?sound.state():undefined
  dialog.draw(now)
  // Never interrupt the windshield or put a tutorial over the controls.
  // Use the existing flight computer after the seat change has settled.
  if(settings.firstFlight&&(!intro.visible(now)||currentOrbit()!=='sol.earth'))dismissIntro()
  if(seatedOnce&&intro.visible(now)&&!settings.firstFlight&&firstSuggestion()&&!g.cut.active){
    const plan=f.plan(bodyIndex(earthrise.body),light,earthrise.level,earthrise.pass)
    if(plan.valid){
      settings.firstFlight=Math.ceil(plan.total)
      canvas.setAttribute('aria-description','First flight, Earthrise. Press N to preview the Moon pass or Escape to dismiss.')
      metrics.earthrise('offered')
    }else dismissIntro()
  }
  settings.earthrise=duringEarthrise()?(timer.travelVerified?'verified':'orbit'):undefined
  settings.impact=impact?.sample
  g.cabin.update(settings,now,g.attitude)
  const planning=nav?.isOpen()??false
  touchControls.update(
    handheld.matches&&started&&!f.trip&&!impact&&!settings.hidden&&!planning&&!dialog.isOpen()&&
      !controls.menu.open&&!g.beacon.menu.open&&!portal.locked&&!g.cut.active,
    settings.setting,manualSpeeds.indexOf(settings.setting),manualSpeeds.length
  )
  if(interruptedCourse&&(f.trip||portal.active||now>interruptedCourse.until))clearInterrupted()
  controls.inviteImpact(f.t<inviteUntil&&!settings.hidden&&!portal.active&&canWatch(f))
  controls.inviteMoonGames(active.solar&&currentOrbit()==='sol.moon'&&!f.trip&&!settings.earthrise&&!settings.hidden&&
    !portal.active&&!impact&&!planning&&!dialog.isOpen()&&!controls.menu.open&&!g.beacon.menu.open)
  const engines=driveState(f,driveInput,keys.boost,settings.setting,seat.load)
  readout(f,engines,now,!impact&&!v.inside&&!g.cut.active&&!settings.hidden&&!planning&&!dialog.isOpen()&&
    !controls.menu.open&&!g.beacon.menu.open&&!portal.locked,!motion)
  g.display.frame(now,document.hidden||g.cut.active||planning||dialog.isOpen(),g.loadClass)
  if(!planning||g.cut.active||now-lastScene>=32){
    lastScene=now
    const place=portal.active?undefined:gameOrbit(currentOrbit())
    if(g.beacon.menu.open&&place!=='sol.moon')g.beacon.menu.close()
    // Give Earth time to clear the limb before the existing Moon games
    // beacon appears. The games remain available in Experiences throughout.
    const rotation=place&&!settings.earthrise&&!settings.hidden&&!planning&&!dialog.isOpen()&&!controls.menu.open&&
      !document.querySelector('#library[open]')&&orbitAim()?.rotation
    const link=portal.draw(!settings.hidden&&!planning&&!dialog.isOpen()&&!controls.menu.open,motion,thrusting)
    g.draw(settings.lights,engines,seat,d,motion,place&&rotation?{place,rotation}:undefined,link,impact)
  }
  nav?.draw(now,seatedOnce)
  if(!ready){
    ready=true
    syncView()
    returnHint()
    performance.mark('flight.frame')
    metrics.ready(resumed)
    flightReady()
    if(home&&location.hash==='#help')showDialog('help')
    impactLink()
    if(!v.inside)window.setTimeout(()=>{if(!interrupted&&!v.inside)g.warmCockpit()},180)
  }
  if(openingReady&&active.solar){
    openingReady=false
    performance.mark('flight.scenery')
    metrics.phase('scenery')
  }
  if(started)metrics.frame()
  if(!seatedOnce&&started&&v.inside&&!g.cut.active){
    if(firstEarth&&!resumed&&currentOrbit()==='sol.earth')intro.offer(now)
    if(resumed&&!isolated&&!supportPromptSeen())scheduleSupport('resume',8000)
    metrics.seated()
    seatedOnce=true;performance.mark('flight.seated')
  }
}
const lost=new Set<HTMLCanvasElement>()
function interrupt(reason:string,label?:string){
  metrics.pause()
  endImpact()
  g.beacon.hide()
  g.beacon.menu.close()
  interrupted=true
  portal.end()
  resetKeys()
  controls.menu.close()
  if(dialog.isOpen())dialog.dismiss()
  if(nav?.isOpen())nav.close()
  sound.stopVoice()
  sound.update(f,0,true)
  save()
  status(reason,true,label)
}
function failed(e:unknown){
  metrics.failure(ready?'render':'startup')
  console.error(e)
  interrupt('The flight view stopped. Restart the flight deck to continue.')
}
function bindContextLoss(screen:HTMLCanvasElement,isMain:boolean){
  if(boundScreens.has(screen))return
  boundScreens.add(screen)
  screen.addEventListener('webglcontextlost',e=>{
    if(!lost.size)metrics.failure('context')
    e.preventDefault();lost.add(screen)
    interrupt('The graphics connection was interrupted. Waiting for the browser to restore it.')
    if(isMain)g.releaseBindings()
    else nav?.unbind()
  },{signal:lifetime.signal})
  screen.addEventListener('webglcontextrestored',()=>{
    try{
      if(isMain)g.recover()
      lost.delete(screen)
      if(lost.size||!pilot.check())return
      interrupted=false
      tick(performance.now(),true)
      save()
      message('Graphics restored  ·  '+f.phase)
      status('')
      performance.mark('flight.recovered')
    }catch(e){failed(e)}
  },{signal:lifetime.signal})
}
bindContextLoss(canvas,true)
function loop(now:number){
  if(!interrupted&&spanReady())try{frame(now)}catch(e){failed(e)}
  requestAnimationFrame(loop)
}
ownsDeck=true
if(!pilot.check())interrupt('A newer tab has control of this flight.','Resume here')
systemLabel()
restore()
// Keep the saved exterior framing on journeys and at other worlds. The
// offset that reveals Earth's sunlit limb can push an orbit button offscreen.
if(started&&home){
  v.inside=false
  v.yaw=v.pitch=0
  if(active.solar&&f.anchor?.body===active.home&&watching===undefined&&!v.exteriorFrame){
    following=false
    Object.assign(v,framing())
    v.az+=.38
    v.elevation=clamp(v.elevation+.06,-1.45,1.45)
  }
}
stamp=(epoch+f.t)*1000
await paintStage(94,'Preparing the first view')
requestAnimationFrame(loop)
