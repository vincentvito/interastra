import {Quaternion,Vector3 as V} from 'three'
import {Flight,validOrbit} from '../flight.ts'
import {active,bodies,bodyIndex,center,ids,motion,sunward,planeAxis,levels,type Level} from '../system.ts'
import {clear,closest,light,makeOrbit,perpendicular,stateInOrbit,type Trip} from '../navigation.ts'
import {opening} from '../universe/opening.ts'
import {initialPose} from '../attitude.ts'
import {passFrame} from '../passes.ts'

export type Stop={id:string,level:Level,pass?:string}
// 35 m hull. The aperture must clear the entire ship, even at an angle.
const hull=.021
export const tunnelSeconds=5.2
export const wormholeApproachSeconds=(level:Level)=>level==='high'?60:level==='standard'?66:72
export function arrival(stop:Stop,t:number,weatherT:number,lead=tunnelSeconds*.5){
  const i=bodyIndex(stop.id),b=bodies[i]
  if(!levels.includes(stop.level))throw Error('Unknown arrival orbit.')
  const down=wormholeApproachSeconds(stop.level)
  const up=Math.max(.2,lead)
  const total=up+down
  const endT=t+total
  const r=b.radius+b.heights[stop.level]
  const rHigh=b.radius+b.heights.high
  function pose(){
    if(stop.pass)return passFrame(i,stop.pass,endT,r,weatherT)
    if(!active.solar)return opening(endT,i,r)
    if(i===active.home)return initialPose(endT)
    const pole=planeAxis(i,endT),sun=sunward(i,endT)
    const side=pole.clone().cross(sun)
    if(side.lengthSq()<1e-6)side.copy(perpendicular(pole))
    const radial=side.normalize().addScaledVector(sun,.65)
    if(b.rings)radial.addScaledVector(pole,pole.dot(sun)<0?-.51:.51)
    return {radial,tangent:pole.cross(radial)}
  }
  const {radial,tangent}=pose()
  const destination=makeOrbit(i,endT,radial,tangent,r)
  if(stop.pass)destination.pass=stop.pass
  if(!validOrbit(destination)||r<=b.guard+hull)throw Error('This orbit has too little clearance. Choose another altitude.')
  // The exit matches local circular motion, including the host's actual
  // velocity. Check the insertion and first seconds of the orbit view.
  for(let k=0;k<=12;k++){
    const at=endT+k*.5
    const {position,velocity}=stateInOrbit(destination,at)
    if(!(velocity.length()<=light)||!Number.isFinite(position.length())||
       ids.some(j=>position.distanceTo(center(j,at))<=bodies[j].guard+hull))
      throw Error('Exit obstructed or too fast. Choose another orbit.')
  }
  const target=stateInOrbit(destination,endT)
  const radUnit=new V().fromArray(destination.radial)
  const tanUnit=new V().fromArray(destination.tangent)
  const normal=radUnit.clone().cross(tanUnit).normalize()
  const alpha=.96
  const S=((1+alpha)*up+down)/2
  const maxCruise=light*.94
  const basePos=center(i,t).addScaledVector(radUnit,r)
  const baseVc=target.position.clone().sub(basePos).addScaledVector(target.velocity,-.5*down).divideScalar(S)
  for(const [phi,outOfPlane] of [[.55,0],[.78,0],[1.05,0],[.65,.45],[.65,-.45],[1.2,.5],[1.2,-.5],[1.57,0]]){
    const dir=tanUnit.clone().multiplyScalar(Math.cos(phi))
      .addScaledVector(radUnit,-Math.sin(phi))
      .addScaledVector(normal,outOfPlane).normalize()
    const B=baseVc.dot(dir),C=baseVc.lengthSq()-maxCruise*maxCruise
    if(C>=0)continue
    const maxSpan=S*(-B+Math.sqrt(B*B-C))
    const desiredSpan=Math.min(11*rHigh,maxSpan)
    for(const scale of [1,.5,.25,.1,.04]){
      const span=desiredSpan*scale
      const a=basePos.clone().addScaledVector(dir,-span)
      const vc=target.position.clone().sub(a).addScaledVector(target.velocity,-.5*down).divideScalar(S)
      const v0=vc.clone().multiplyScalar(alpha)
      if(vc.length()>light*.999||v0.length()>light*.999||target.velocity.length()>light*.999)continue
      if(ids.some(j=>a.distanceTo(center(j,t))<=bodies[j].guard+hull))continue
      const leg={
        start:t,total,up,down,flat:0,peak:vc.length(),
        from:a.toArray(),to:target.position.toArray(),
        v0:v0.toArray(),v1:target.velocity.toArray(),cruise:vc.toArray()
      }
      const trip:Trip={
        legs:[leg],destination,distance:a.distanceTo(target.position),body:i,start:t,
        up,down,flat:0,peak:active.solar?vc.length():Math.max(vc.length(),target.velocity.length()),
        total,limit:light,valid:true,reason:''
      }
      if(!clear(trip))continue
      const flight=new Flight(t,destination)
      flight.weatherT=weatherT
      if(flight.restore({...flight.save(),anchor:null,trip,position:a.toArray(),velocity:v0.toArray()},0))
        return flight
    }
  }
  throw Error('Exit obstructed or too fast. Choose another orbit.')
}

// A gate follows the undisturbed orbit, never the pilot's live position.
// In interplanetary space the equivalent reference is an inertial point.
export function placeGate(f:Flight,attitude:Quaternion){
  if(f.trip)throw Error('Wait for arrival, or close the map and press Brake (X) to take over.')
  if(f.stopping||f.phase==='Safety brake')throw Error('Wait for braking to finish.')
  const t=f.t,start=f.position.clone(),i=f.nearest,b=bodies[i]
  const radial=start.clone().sub(center(i,t)),range=radial.length()
  const local=range<=b.captureRadius
  const orbit=f.anchor??(local?makeOrbit(i,t,radial,f.velocity.clone().sub(motion(i,t)),range):null)
  const base=(time:number)=>orbit?stateInOrbit(orbit,time):{position:start.clone(),velocity:new V()}
  if(!f.anchor&&base(t).velocity.distanceTo(f.velocity)>.01)
    throw Error('Brake with X before opening a wormhole.')
  // Leave the manual brake's prediction margin free even if looking
  // straight down. At very low altitude divert the mouth above the limb.
  const margin=b.id==='sol.bennu'?.023:active.solar?2:Math.min(2,b.guard*.06)+.5*b.accelerationBound
  const room=range-b.guard-margin
  const distance=Math.min(4.6,Math.max(.42,.61*room))
  const radius=distance*.202
  const normal=new V(.032,.146,-1).normalize().applyQuaternion(attitude)
  const up=new V(0,1,0).applyQuaternion(attitude)
  // Near a small asteroid keep the entire rim clear, including the
  // back of the volume. A tangential departure remains possible in Low.
  if(room<distance+radius+hull){
    radial.normalize()
    if(normal.dot(radial)<.4){
      normal.projectOnPlane(radial)
      if(normal.lengthSq()<.01)normal.copy(perpendicular(radial))
      normal.normalize().addScaledVector(radial,.5).normalize()
    }
  }
  up.projectOnPlane(normal)
  if(up.lengthSq()<1e-8)up.copy(perpendicular(normal))
  up.normalize()
  const position=(time:number)=>base(time).position.addScaledVector(normal,distance)
  function clear(time:number){
    const a=base(time),p=position(time)
    return a.velocity.length()<=light&&ids.every(j=>{
      const c=center(j,time),guard=bodies[j].guard+hull
      return p.distanceTo(c)>guard+radius&&
        closest(a.position.clone().sub(c),p.clone().sub(c)).length()>guard
    })
  }
  for(let k=0;k<=10;k++)if(!clear(t+k))
    throw Error('Approach obstructed. Face open space or move to a higher orbit.')
  return {t,distance,radius,normal,up,position,clear,velocity:(time:number)=>base(time).velocity}
}
export type Gate=ReturnType<typeof placeGate>

// Sweep the hull centre against the moving mouth in relative kilometres.
// A stationary ship, an edge graze or a reverse pass cannot transfer.
export function crossing(g:Gate,before:V,after:V){
  const a=before.dot(g.normal),b=after.dot(g.normal)
  if(a>=0||b<0)return
  const fraction=-a/(b-a)
  const offset=before.clone().lerp(after,fraction)
  return {fraction,inside:offset.length()<g.radius-hull}
}
