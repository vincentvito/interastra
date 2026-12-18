import {Vector3 as V,type Quaternion} from 'three'
import type {World,Classification,CelestialBody,BodyType} from './schema.ts'
import {altitudeLevels,apoapsis,dimensions,hillRadius,instant,periapsis,periSpeed,physicalColor,tau,type Heights,type Level} from './physics.ts'
import {kepler,spin,type Ellipse} from './kepler.ts'

export interface BodyRecord {
  id:string
  name:string
  type:BodyType
  source?:CelestialBody
  slot?:number             // trusted Sol survey/shader channel only
  parent?:number
  barycentric?:boolean
  period?:number
  radius:number
  equator:number
  pole:number
  figure:V
  mu:number
  mass:number
  temperature:number
  luminosity:number
  color:string
  texture:string
  rings?:CelestialBody['rings']
  hole?:ReturnType<typeof dimensions>['hole']
  heights:Heights
  altitude:number
  preferred:Level
  guard:number
  captureRadius:number
  hill:number
  speedBound:number
  minimumSpeed?:number
  accelerationBound:number
}

export interface PlanetarySystem {
  id:string
  name:string
  classification:Classification
  solar:boolean
  source?:World
  positionPc:V
  bodies:BodyRecord[]
  home:number
  root:number
  lights:number[]
  binary?:[number,number]
  order:number[]
  index:Map<string,number>
  helio:(i:number,t:number)=>V
  velocity:(i:number,t:number)=>V
  center:(i:number,t:number)=>V
  motion:(i:number,t:number)=>V
  basis:(i:number,t:number)=>{quaternion:Quaternion,pole:V,spinRad:number}
  orbitPath:(i:number,t:number,steps:number)=>V[]
  label:(t:number)=>string
  previousFrame:<T>(read:()=>T)=>T
  dispose:()=>void
}

// A single two-body kernel describes the relative binary orbit. Every
// barycentric state, including the primary's, is scaled from that solution.
// All other states are parent-relative conics, not an N-body integration.
export function compileSystem(world:World):PlanetarySystem{
  const epoch=instant(world.epoch)
  const definitions=[...world.bodies].sort((a,b)=>a.id<b.id?-1:1)
  const byId=new Map(definitions.map((b,i)=>[b.id,i]))
  const root=definitions.findIndex(b=>!b.parent)
  const companion=definitions.findIndex(b=>b.type==='star'&&b.parent===definitions[root].id)
  const binary:[number,number]|undefined=companion<0?undefined:[root,companion]
  const specs=definitions.map(dimensions)
  const binaryMu=binary?specs[root].mu+specs[companion].mu:0
  const pair=binary?kepler(definitions[companion].orbit!,epoch,binaryMu):undefined
  const trajectories:{curve?:Ellipse,factor:number}[]=[]
  const rotations=definitions.map(b=>spin(b.axialTiltDeg??0,b.primeMeridianDeg??0,b.rotationHours,epoch))
  const order:number[]=[]
  const bodies:BodyRecord[]=[]
  function create(i:number):BodyRecord{
    if(bodies[i])return bodies[i]
    const b=definitions[i],d=specs[i],{radius:r}=d
    const component=binary?.includes(i)
    const barycentric=!!component||b.parent==='@binary'
    const parent=b.parent&&!barycentric?byId.get(b.parent):undefined
    const origin=parent===undefined?undefined:create(parent)
    const o=component?definitions[companion].orbit:b.orbit
    // Neither component's mass should be recovered by subtracting two
    // nearly equal numbers, e.g. a low-mass star around a massive hole.
    const host=component?specs[i===root?companion:root].mu:origin?.mu??binaryMu
    const factor=component?(i===root?-specs[companion].mu:specs[root].mu)/binaryMu:1
    const curve=component?pair:o?kepler(o,epoch,host+d.mu):undefined
    trajectories[i]={curve,factor}
    const q=o?periapsis(o):Infinity
    const hill=o?hillRadius(q,d.mu,host):Infinity
    const fastest=o?Math.abs(factor)*periSpeed(o,host+d.mu):0
    const e=o?.eccentricity??0
    const slowest=fastest*(1-e)/(1+e)
    const speedBound=(origin?.speedBound??0)+fastest
    const minimumSpeed=Math.max(0,slowest-(origin?.speedBound??0),(origin?.minimumSpeed??0)-fastest)
    const accelerationBound=(origin?.accelerationBound??0)+Math.abs(factor)*(host+d.mu)/(q*q)
    // Keep a passive orbit clear of a parent, its tidal limit and inner children.
    // The validator separately checks for overlapping neighbouring systems.
    let bound=Math.min(Math.max(7*r,3.3*d.guard,d.guard+1.2,r+(b.arrival?.altitudesKm?.[2]??0)),.42*hill,
      q-(origin?.guard??(component?specs[i===root?companion:root].guard:0)))
    for(const [j,child] of definitions.entries()){
      if(child.parent===b.id&&j!==companion)bound=Math.min(bound,.8*(periapsis(child.orbit!)-specs[j].guard))
    }
    if(component)bound=Math.min(bound,q*.34)
    const heights=altitudeLevels(b,d,bound)
    const preferred:Level='high'
    // Distinct from entry.level, which is a starting pose for a test profile.
    const captureRadius=bound
    const record:BodyRecord={
      ...d,id:world.id+'.'+b.id,name:b.name,type:b.type,source:b,parent,barycentric,
      period:curve?.period,figure:new V(d.equator,d.pole,d.equator).divideScalar(r),
      texture:'',color:physicalColor(b),rings:b.rings,heights,altitude:heights.standard,
      preferred,captureRadius,hill,speedBound,minimumSpeed,accelerationBound
    }
    bodies[i]=record
    return record
  }
  for(let i=0;i<definitions.length;i++)create(i)
  function hierarchy(parent:number){
    const children=definitions.map((_,i)=>i).filter(i=>bodies[i].parent===parent)
      .sort((a,b)=>definitions[a].orbit!.semiMajorKm-definitions[b].orbit!.semiMajorKm)
    for(const i of children){order.push(i);hierarchy(i)}
  }
  order.push(root)
  if(binary)order.push(companion)
  hierarchy(root)
  if(binary)hierarchy(companion)
  for(const i of definitions.map((_,i)=>i).filter(i=>definitions[i].parent==='@binary')
    .sort((a,b)=>definitions[a].orbit!.semiMajorKm-definitions[b].orbit!.semiMajorKm)){
    order.push(i);hierarchy(i)
  }

  type State={t:number,p:V,v:V}
  const latest:(State|undefined)[]=[]
  function sample(i:number,t:number):State{
    const found=latest[i]
    if(found?.t===t)return found
    const {curve,factor}=trajectories[i]
    const {p,v}=curve?curve.sample(t):{p:new V(),v:new V()}
    if(factor!==1){p.multiplyScalar(factor);v.multiplyScalar(factor)}
    const parent=bodies[i].parent
    if(parent!==undefined){
      const anchor=sample(parent,t)
      p.add(anchor.p);v.add(anchor.v)
    }
    return latest[i]={t,p,v}
  }
  const center=(i:number,t:number)=>sample(i,t).p.clone()
  const motion=(i:number,t:number)=>sample(i,t).v.clone()
  const position=world.positionPc
  return {
    id:world.id,name:world.name,classification:world.classification,source:world,solar:false,
    positionPc:new V(position[0],position[2],-position[1]),root,binary,home:byId.get(world.entry.body)!,
    bodies,index:new Map(bodies.map((b,i)=>[b.id,i])),order,
    lights:order.filter(i=>bodies[i].luminosity>0),
    helio:center,velocity:motion,center,motion,basis:(i,t)=>rotations[i](t),
    orbitPath(i,t,steps){
      const {curve,factor}=trajectories[i]
      if(!curve)return []
      const parent=bodies[i].parent
      const origin=parent===undefined?new V():center(parent,t)
      return Array.from({length:steps+1},(_,j)=>curve.point(tau*j/steps).multiplyScalar(factor).add(origin))
    },
    label:()=>binary?'Binary · Kepler':'Kepler elements',
    previousFrame(){throw Error('A custom system has no legacy Earth frame.')},
    dispose(){latest.length=0}
  }
}

// Conservative excursion for a child and its descendants, for validation.
export function radialExtent(system:PlanetarySystem,i:number):number{
  const b=system.bodies[i]
  let limit=b.captureRadius
  for(const [j,child] of system.bodies.entries()){
    if(child.parent===i)limit=Math.max(limit,apoapsis(child.source!.orbit!)+radialExtent(system,j))
  }
  return limit
}
