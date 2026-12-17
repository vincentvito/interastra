import {Quaternion,Vector3 as V} from 'three'
import {Flight,validOrbit} from '../flight.ts'
import {active,bodies,bodyIndex,center,ids,motion,sunward,planeAxis,levels,type Level} from '../system.ts'
import {closest,light,makeOrbit,perpendicular,stateInOrbit} from '../navigation.ts'
import {opening} from '../universe/opening.ts'
import {initialPose} from '../attitude.ts'
import {passFrame} from '../passes.ts'

export type Stop={id:string,level:Level,pass?:string}
// 35 m hull. The aperture must clear the entire ship, even at an angle.
const hull=.021
export const tunnelSeconds=5.2
export function arrival(stop:Stop,t:number,weatherT:number){
  const i=bodyIndex(stop.id),b=bodies[i]
  if(!levels.includes(stop.level))throw Error('Unknown arrival orbit.')
  const r=b.radius+b.heights[stop.level]
  function pose(){
    if(stop.pass)return passFrame(i,stop.pass,t,r,weatherT)
    if(!active.solar)return opening(t,i,r)
    if(i===active.home)return initialPose(t)
    const pole=planeAxis(i,t),sun=sunward(i,t)
    const side=pole.clone().cross(sun)
    if(side.lengthSq()<1e-6)side.copy(perpendicular(pole))
    const radial=side.normalize().addScaledVector(sun,.65)
    if(b.rings)radial.addScaledVector(pole,pole.dot(sun)<0?-.51:.51)
    return {radial,tangent:pole.cross(radial)}
  }
  const {radial,tangent}=pose()
  const orbit=makeOrbit(i,t,radial,tangent,r)
  if(stop.pass)orbit.pass=stop.pass
  if(!validOrbit(orbit)||r<=b.guard+hull)throw Error('This orbit has too little clearance. Choose another altitude.')
  // The exit matches local circular motion, including the host's actual
  // velocity. Check the insertion and first seconds of the departure view.
  for(let k=0;k<=12;k++){
    const at=t+k*.5
    const {position,velocity}=stateInOrbit(orbit,at)
    if(!(velocity.length()<=light)||!Number.isFinite(position.length())||
       ids.some(j=>position.distanceTo(center(j,at))<=bodies[j].guard+hull))
      throw Error('Exit obstructed or too fast. Choose another orbit.')
  }
  const flight=new Flight(t,orbit)
  flight.weatherT=weatherT
  return flight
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
