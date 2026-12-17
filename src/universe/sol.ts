import {Body, HelioState, KM_PER_AU, MassProduct, RotateState, Rotation_EQJ_ECL, RotationAxis, RotateVector} from 'astronomy-engine'
import {Vector3 as V, Matrix4, Quaternion} from 'three'
import {coverage,planetary,ecliptic as rotation,tilt,type State} from '../ephemeris.ts'
import {bennuAxis,bennuState,bennuCovered} from './bennu.ts'
import {epoch,utc,solarPower,G,tau} from './physics.ts'
import type {PlanetarySystem,BodyRecord} from './registry.ts'
import type {BodyType} from './schema.ts'

// This is the only world with the original survey channels and version-2
// save indices. Keep those channels stable, independent of chart order.
// Mean, equatorial, polar radii are km, from the local PCK00011 model.
type Survey=[Body,BodyType,number,number,number,number,[number,number,number],string,string?]
const surveys:Survey[]=[
  [Body.Earth,  'rocky',     6371,  6378.1366,6356.7519,135,[250,450,35786],'#80bcfb','blue/overview'],
  [Body.Moon,   'moon',      1737.4,1737.4,1737.4,105,[180,2100,6900],'#d5d3ca','moon'],
  [Body.Sun,    'star',      695700,695700,695700,55000,[1150000,1280000,2700000],'#ffb55e'],
  [Body.Mercury,'rocky',     2440,2440.53,2438.26,105,[420,2450,9300],'#c2a791','mdis-small'],
  [Body.Venus,  'rocky',     6052,6051.8,6051.8,205,[1000,5600,22900],'#edcba2','2k_venus_atmosphere'],
  [Body.Mars,   'rocky',     3390,3396.19,3376.2,135,[450,3350,13100],'#e38965'],
  [Body.Jupiter,'gas-giant', 69911,71492,66854,900,[14600,88000,275000],'#dfad84'],
  [Body.Saturn, 'gas-giant', 58232,60268,54364,85000,[103000,247000,328000],'#e8cf9d'],
  [Body.Uranus, 'ice-giant', 25362,25559,24973,600,[5300,31000,103000],'#92e3ed'],
  [Body.Neptune,'ice-giant', 24622,24764,24341,600,[4800,30000,100000],'#689deb']
]
const au=KM_PER_AU
const names=surveys.map(([name])=>name)
const home=names.indexOf(Body.Earth),root=names.indexOf(Body.Sun)
const bodies:BodyRecord[]=surveys.map(([name,type,radius,equator,pole,margin,[low,standard,high],color,file],slot)=>{
  const mu=MassProduct(name)*au**3/86400**2
  return {
    id:'sol.'+name.toLowerCase(),name,type,slot,radius,equator,pole,mu,mass:mu/G,
    figure:new V(equator,pole,equator).divideScalar(radius),color,
    parent:name===Body.Sun?undefined:name===Body.Moon?home:root,
    heights:{low,standard,high},preferred:name===Body.Moon?'low':'standard',altitude:standard,
    guard:Math.max(radius,equator)+margin,captureRadius:radius*7,hill:Infinity,
    luminosity:name===Body.Sun?solarPower:0,temperature:name===Body.Sun?5772:0,
    speedBound:slot===home?0:90,accelerationBound:slot===home?0:.00015,
    texture:'/maps/'+(file??'2k_'+name.toLowerCase())+'.jpg',
    rings:name===Body.Saturn?{innerKm:72000,outerKm:142500,color:'#e8cf9d',opacity:.85,tiltDeg:0}:undefined
  }
})
// Append only. The original ten indices are persisted in v2 saves.
// Volume radius from OLA v20. The actual mesh extends to 290.37 m.
// Reserve another 25 m around the highest point for the entire hull.
const bennu=bodies.length
const radius=.24465,mu=4.8904e-9
bodies.push({
  id:'sol.bennu',name:'Bennu',type:'asteroid',slot:bennu,parent:root,
  radius,equator:.283065,pole:.24972,figure:new V(.283065,.24972,.271215).divideScalar(radius),mu,mass:mu/G,
  heights:{low:.110,standard:.780,high:1.2},preferred:'standard',altitude:.780,
  guard:.316,captureRadius:12,hill:30,luminosity:0,temperature:0,
  speedBound:90,accelerationBound:.00015,color:'#bfbab4',texture:'/maps/bennu/overview.jpg'
})
export function ephemerisLabel(t:number){
  const weight=coverage(t+epoch).w
  return weight===1?bennuCovered(t)?'JPL DE440s + Horizons':'DE440s · Bennu estimated':weight===0?'Long-range estimates':'Blended estimates'
}
const legacy=Rotation_EQJ_ECL()
function approximate(t:number,previous=false){
  const date=utc(t)
  return names.map(name=>{
    const p=RotateState(previous?legacy:rotation,HelioState(name,date))
    return {p:new V(p.x,p.z,-p.y).multiplyScalar(au),v:new V(p.vx,p.vz,-p.vy).multiplyScalar(au/86400)}
  })
}
const cache=new Map<number,State[]>()
// The first local builds used Astronomy Engine's original orientation and
// position model. Keep it only for synchronously validating an old record.
// A fresh sample cache prevents those coordinates reaching the live chart.
let previous:Map<number,State[]>|undefined
export function previousFrame<T>(read:()=>T):T{
  const held=previous
  previous=new Map()
  try{return read()}finally{previous=held}
}
// Ecliptic J2000. Three uses Y for ecliptic north and -Z for +Y.
// Hermite interpolation preserves the ephemeris velocity at the sample knots.
const stride=300
function samples(t:number){
  if(previous){
    let row=previous.get(t)
    if(!row){row=approximate(t,true);row.push(bennuState(t));previous.set(t,row)}
    return row
  }
  let data=cache.get(t)
  if(!data){
    if(cache.size>3500)cache.delete(cache.keys().next().value!)
    const {w,dw}=coverage(t+epoch)
    data=w>0?planetary(t+epoch):approximate(t)
    if(dw){
      const coarse=approximate(t)
      data.forEach(({p,v},j)=>{
        const a=coarse[j]
        v.lerp(a.v,1-w).addScaledVector(p.clone().sub(a.p),dw)
        p.lerp(a.p,1-w)
      })
    }
    data.push(bennuState(t))
    cache.set(t,data)
  }
  return data
}
export function helio(i:number,t:number){
  const t0=Math.floor(t/stride)*stride,u=(t-t0)/stride
  const a=samples(t0)[i],b=samples(t0+stride)[i]
  return a.p.clone().lerp(b.p,u*u*(3-2*u)).addScaledVector(a.v,stride*u*(1-u)**2).addScaledVector(b.v,stride*u*u*(u-1))
}
export function center(i:number,t:number){
  return i===home?new V():helio(i,t).sub(helio(home,t))
}
export function velocity(i:number,t:number){
  const t0=Math.floor(t/stride)*stride,u=(t-t0)/stride
  const a=samples(t0)[i],b=samples(t0+stride)[i]
  // Differentiate the same piecewise cubic. This avoids losing digits to
  // cancellation when differencing two nearly equal interplanetary ranges.
  return b.p.clone().sub(a.p).multiplyScalar(6*u*(1-u)/stride)
    .addScaledVector(a.v,(1-u)*(1-3*u)).addScaledVector(b.v,u*(3*u-2))
}
export function motion(i:number,t:number){
  if(i===home)return new V()
  if(previous)return center(i,t+.5).sub(center(i,t-.5))
  return velocity(i,t).sub(velocity(home,t))
}
function planetPole(north:Parameters<typeof RotateVector>[1]){
  const n=RotateVector(rotation,north)
  return new V(n.x,n.z,-n.y).normalize()
}
function axialSample(i:number,t:number){
  const info=i===bennu?bennuAxis(t):RotationAxis(names[i],utc(t))
  const pole='pole' in info?info.pole:planetPole(info.north)
  const z=rotation.rot[2]
  const celestial=new V(z[0],z[2],-z[1])
  const node=i===home?new V(0,-Math.sin(tilt),-Math.cos(tilt)):celestial.clone().cross(pole).normalize()
  const meridian=node.applyAxisAngle(pole,(info.spin%360)*Math.PI/180).projectOnPlane(pole).normalize()
  // u = 1/2 is the prime meridian on the local +X axis of a Three sphere.
  const quaternion=new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(meridian,pole,meridian.clone().cross(pole)))
  return quaternion
}
// UTC Date truncates to integer milliseconds. An intercept that iterates
// over the rotating surface can otherwise alternate forever on either
// side of one such boundary. Interpolate adjacent whole-second attitudes
// for both rendering and navigation. No angular phase is accumulated.
const axes=bodies.map(()=>new Map<number,Quaternion>())
function axial(i:number,k:number){
  const cache=axes[i]
  let q=cache.get(k)
  if(!q){
    if(cache.size>=24)cache.delete(cache.keys().next().value!)
    q=axialSample(i,k)
    cache.set(k,q)
  }
  return q
}
export function basis(i:number,t:number){
  const k=Math.floor(t)
  const quaternion=axial(i,k).clone().slerp(axial(i,k+1),t-k)
  return {quaternion,pole:new V(0,1,0).applyQuaternion(quaternion),spinRad:0}
}

// Instantaneous osculating ellipse for a schematic. Flight always samples
// the ephemeris above, including satellite corrections.
function orbitPath(i:number,t:number,steps:number){
  const parent=bodies[i].parent
  if(parent===undefined)return []
  const origin=center(parent,t)
  const r=center(i,t).sub(origin),v=motion(i,t).sub(motion(parent,t))
  const normal=r.clone().cross(v),mu=bodies[parent].mu+bodies[i].mu
  const p=normal.lengthSq()/mu
  const e=v.cross(normal).divideScalar(mu).sub(r.normalize())
  normal.normalize()
  return Array.from({length:steps+1},(_,j)=>{
    const ray=r.clone().applyAxisAngle(normal,j*tau/steps)
    return ray.multiplyScalar(p/(1+ray.dot(e))).add(origin)
  })
}
const index=new Map(bodies.map((b,i)=>[b.id,i]))
export const sol:PlanetarySystem={
  id:'sol',name:'Solar System',classification:'scientific',solar:true,positionPc:new V(),
  bodies,home,root,lights:[root],index,
  order:'sun mercury venus earth moon bennu mars jupiter saturn uranus neptune'.split(' ').map(id=>index.get('sol.'+id)!),
  orbitPath,helio,center,velocity,motion,basis,label:ephemerisLabel,previousFrame,
  dispose(){cache.clear();axes.forEach(table=>table.clear())}
}
