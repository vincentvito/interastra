import {Vector3 as V} from 'three'
import {beginSession,type SystemData} from './universe/session.ts'
import type {PlanetarySystem} from './universe/registry.ts'
import {irradiance,rad,type Level} from './universe/physics.ts'
export {levels,epoch,utc,au,type Level} from './universe/physics.ts'

// One local reference frame for flight, avionics and both cameras. A change
// is synchronous, including derived tables. No await may split a frame.
export let session:SystemData|undefined=beginSession()
export const isolated=!!session
export let active:PlanetarySystem=session?
  (await import('./universe/registry.ts')).compileSystem(session.world):
  (await import('./universe/sol.ts')).sol
export let {bodies,center,motion,basis,helio,velocity,previousFrame,label:ephemerisLabel}=active
export let ids=bodies.map((_,i)=>i)
export const arrivalLevel=(i:number):Level=>bodies[i].preferred
export function bodyIndex(id:string){
  const i=active.index.get(id)
  if(i===undefined)throw Error('Unknown body identifier for '+active.name+'.')
  return i
}
export const spokenName=(i:number)=>['sol.sun','sol.moon'].includes(bodies[i].id)?'the '+bodies[i].name:bodies[i].name
const frameLabel=()=>active.solar?'Earth':active.binary?'Barycentre':bodies[active.root].name
export let frameName=frameLabel()
export type Frame={model:PlanetarySystem,data?:SystemData}
const tables=new Set<()=>void>()
export function systemTable(refresh:()=>void){
  tables.add(refresh)
  refresh()
}
export function bindFrame({model,data}:Frame){
  if(isolated||model.source!==data?.world||model.solar!==!data)throw Error('Invalid flight frame.')
  session=data
  active=model
  ;({bodies,center,motion,basis,helio,velocity,previousFrame,label:ephemerisLabel}=model)
  ids=bodies.map((_,i)=>i)
  frameName=frameLabel()
  for(const refresh of tables)refresh()
}
// Scope a *synchronous* preflight or a distant lens exposure to its own
// model. The pilot's frame is restored even if a shader or an exit fails.
export function inFrame<T>(next:Frame,read:()=>T):T{
  if(next.model===active&&next.data===session)return read()
  const here={model:active,data:session}
  try{bindFrame(next);return read()}
  finally{bindFrame(here)}
}

export function lightSource(position:V,t:number,exclude?:number){
  let best=-1,source:number|undefined
  for(const i of active.lights){
    if(i===exclude)continue
    const flux=bodies[i].luminosity/Math.max(1,position.distanceToSquared(center(i,t)))
    if(flux>best){best=flux;source=i}
  }
  return source
}
export function fluxAt(position:V,t:number,exclude?:number){
  let sum=0
  for(const i of active.lights){
    if(i!==exclude)sum+=irradiance(bodies[i].luminosity,Math.max(bodies[i].radius,position.distanceTo(center(i,t))))
  }
  return sum
}
export function sunward(i:number,t:number){
  const p=center(i,t),star=lightSource(p,t,i)
  if(star===undefined)return new V()
  return center(star,t).sub(p).normalize()
}

// The map is painted on a unit sphere that is stretched by figure. A
// surface point transforms by figure, its normal by the inverse transpose.
// Report the highest stellar centre above this local geometric horizon.
// Atmospheric refraction, ring shadows, eclipses and terrain are separate.
export function stellarElevationSine(i:number,t:number,mapDirection:V){
  const {figure,radius}=bodies[i],q=basis(i,t).quaternion
  const site=mapDirection.clone().multiply(figure).multiplyScalar(radius).applyQuaternion(q).add(center(i,t))
  const normal=mapDirection.clone().divide(figure).normalize().applyQuaternion(q)
  let highest=-1
  for(const j of active.lights)if(i!==j)
    highest=Math.max(highest,normal.dot(center(j,t).sub(site).normalize()))
  return highest
}

export function diskAxis(i:number){
  const disk=bodies[i].source?.disk
  return new V(0,1,0).applyAxisAngle(new V(1,0,0),(disk?.tiltDeg??0)*rad)
    .applyAxisAngle(new V(0,1,0),(disk?.nodeDeg??0)*rad)
}

// A ring plane is fixed relative to the non-spinning equator.
export function planeAxis(i:number,t:number){
  const b=bodies[i]
  if(b.hole)return diskAxis(i)
  const {pole,quaternion,spinRad}=basis(i,t)
  if(!b.rings?.tiltDeg)return pole
  const line=new V(1,0,0).applyAxisAngle(new V(0,1,0),-spinRad).applyQuaternion(quaternion)
  return pole.applyAxisAngle(line,b.rings.tiltDeg*rad)
}
