import {Vector3 as V} from 'three'
import {tilt} from './universe/frame.ts'
export {tilt,ecliptic} from './universe/frame.ts'
import {ephemerisData} from './ephemerisData.ts'

// JPL/NAIF ICRF geometric states, expressed in ECLIPJ2000. Screen +Y is
// ecliptic north and -Z is ecliptic longitude 90°. This axis conversion is
// shared by the axial poles, HYG stars, Milky Way sphere and flight data.
const c=Math.cos(tilt),s=Math.sin(tilt)
const shift=946728000   // J2000 noon, absolute seconds from Unix epoch
export type State={p:V,v:V}
type Segment={
  origin:number,start:number,step:number,order:number,count:number,
  unit:number,values:Float64Array|Int32Array|Int16Array
}
function open({bytes,from,until}:Awaited<ReturnType<typeof ephemerisData>>){
  const header=new Float64Array(bytes)
  if(header[0]!==440||header[3]!==16)throw Error('ephemeris')
  const segments=new Map<number,Segment>()
  for(let j=0;j<header[3];j++){
    const [id,origin,start,step,order,count,width,unit,offset]=header.subarray(4+j*9,13+j*9)
    const array=width===8?Float64Array:width===4?Int32Array:Int16Array
    segments.set(id,{origin,start,step,order,count,unit,values:new array(bytes,offset,count*order*3)})
  }
  return {segments,begin:header[1],end:header[2],from,until}
}
let {segments,begin,end,from,until}=await Promise.resolve(ephemerisData()).then(open).catch(()=>{throw Error('ephemeris')})

// Swap all sixteen segment views together. Overlapping records are identical,
// so existing interpolated positions and velocities stay valid.
export function extendSeries(series:Awaited<ReturnType<typeof ephemerisData>>){
  const next=open(series)
  if(next.begin!==begin||next.end!==end||next.from>from||next.until<until)throw Error('ephemeris')
  segments=next.segments;from=next.from;until=next.until
}

// Use a year at each edge for a smooth transition to the long-range model.
// Position and velocity remain continuous if a saved flight crosses an edge.
const seam=364*86400
export function coverage(utc:number){
  // The startup pack and verification Worker have finite spans. Never treat a
  // missing record there as permission to use the long-range approximation.
  if(utc<from||utc>=until)throw RangeError('Outside the verification ephemeris')
  const t=utc-shift
  const distance=Math.min(t-begin,end-t-86400)
  if(distance<=0)return {w:0,dw:0}
  if(distance>=seam)return {w:1,dw:0}
  const u=distance/seam
  return {w:u*u*(3-2*u),dw:6*u*(1-u)/seam*(t-begin<end-t-86400?1:-1)}
}
// NAIF0012 leap-second kernel. 37 s TAI-UTC since 2017-01-01.
// Unknown future leap seconds are deliberately not predicted.
export function tdb(utc:number){
  const tt=utc-shift+37+32.184
  const m=6.239996+1.99096871e-7*tt
  return tt+.001657*Math.sin(m+.01671*Math.sin(m))
}
function evaluate(id:number,time:number):State{
  const {start,step,order,count,values,unit}=segments.get(id)!
  const k=Math.floor((time-start)/step)
  if(k<0||k>=count)throw Error('ephemeris')
  const x=2*(time-(start+k*step))/step-1
  let base=k*3*order
  const p=new V(),v=new V()
  // Simultaneous Clenshaw recurrence for a position and its time derivative.
  for(let i=0;i<3;i++,base+=order){
    let b=0,a=0,db=0,da=0
    for(let j=order-1;j>0;j--){
      const next=values[base+j]+2*x*b-a
      const deriv=2*b+2*x*db-da
      a=b;b=next;da=db;db=deriv
    }
    p.setComponent(i,(values[base]+x*b-a)*unit)
    v.setComponent(i,(b+x*db-da)*(2*unit/step))
  }
  return {p,v}
}
function rotate(a:V){
  return a.set(a.x,c*a.z-s*a.y,-c*a.y-s*a.z)
}
export function planetary(utc:number){
  const time=tdb(utc),sun=evaluate(10,time)
  const points=new Map<number,State>()
  function point(id:number):State{
    let current=points.get(id)
    if(current)return current
    const origin=segments.get(id)!.origin
    const {p,v}=evaluate(id,time)
    if(origin){
      const base=point(origin)
      p.add(base.p);v.add(base.v)
    }else{
      p.sub(sun.p);v.sub(sun.v)
    }
    current={p,v}
    points.set(id,current)
    return current
  }
  return [399,301,10,1,2,499,599,699,799,899].map(id=>{
    const {p,v}=point(id)
    return {p:rotate(p.clone()),v:rotate(v.clone())}
  })
}
