import {Vector3 as V} from 'three'
import encoded from './bennuVectors.json' with {type:'json'}
import {tdb,tilt} from '../ephemeris.ts'
import {eccentricAnomaly} from './kepler.ts'
import {epoch,rad} from './physics.ts'

// JPL Horizons #118, geometric Sun-centred ECLIPJ2000, rotated to (x,z,-y).
// Same bytes for the client and flight verifier. Times here are TDB seconds
// past J2000. Two-day samples start 2020-01-01 00:00 TDB.
const series=new Float64Array(Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)).buffer)
const start=(2458849.5-2451545)*86400,step=172800,last=series.length/6-1
export function bennuCovered(t:number){
  const dt=tdb(t+epoch)-start
  return dt>=0&&dt<=last*step
}

// Beyond the table propagate the osculating ellipse of the nearest endpoint.
// Initial position and velocity agree at the join, including eccentricity.
function extend(i:number){
  const p=new V().fromArray(series,i*6),v=new V().fromArray(series,i*6+3)
  const mu=132712440041.27942,h=p.clone().cross(v)
  const a=1/(2/p.length()-v.lengthSq()/mu)
  const major=v.clone().cross(h).divideScalar(mu).sub(p.clone().normalize())
  const e=major.length(),minor=h.cross(major).normalize()
  const E=Math.atan2(p.dot(minor)/Math.sqrt(1-e*e),p.dot(major.normalize())+a*e)
  const mean=E-e*Math.sin(E),n=Math.sqrt(mu/a**3)
  major.multiplyScalar(a)
  minor.multiplyScalar(a*Math.sqrt(1-e*e))
  return (dt:number)=>{
    const angle=eccentricAnomaly(mean+n*dt,e),x=Math.cos(angle),y=Math.sin(angle)
    return {p:major.clone().multiplyScalar(x-e).addScaledVector(minor,y),
      v:minor.clone().multiplyScalar(x).addScaledVector(major,-y).multiplyScalar(n/(1-e*x))}
  }
}
const past=extend(0),future=extend(last)

export function bennuState(t:number){
  const dt=tdb(t+epoch)-start
  if(dt<0)return past(dt)
  if(dt>last*step)return future(dt-last*step)
  // Hermite basis for four consecutive state vectors. Differentiate
  // analytically so flight, display and moving-body clearance agree.
  const k=Math.min(last-3,Math.max(0,Math.floor(dt/step)-1)),u=dt/step-k
  const p=new V(),v=new V(),q=new V()
  for(let i=0;i<4;i++){
    let L=1,dL=0,slope=0
    for(let j=0;j<4;j++)if(i!==j){
      dL=(dL*(u-j)+L)/(i-j)
      L*=(u-j)/(i-j)
      slope+=1/(i-j)
    }
    const d=u-i,w=1-2*slope*d,offset=(k+i)*6
    q.fromArray(series,offset)
    p.addScaledVector(q,w*L*L)
    v.addScaledVector(q,2*L*(w*dL-slope*L)/step)
    q.fromArray(series,offset+3)
    p.addScaledVector(q,d*L*L*step)
    v.addScaledVector(q,L*(L+2*d*dL))
  }
  return {p,v}
}

// OSIRIS-REx PCK v17, pole in equatorial J2000 and W in degrees.
export function bennuAxis(t:number){
  const ra=85.45864*rad,dec=-60.36468*rad,d=tdb(t+epoch)/86400
  const x=Math.cos(dec)*Math.cos(ra),y=Math.cos(dec)*Math.sin(ra),z=Math.sin(dec)
  const pole=new V(x,z*Math.cos(tilt)-y*Math.sin(tilt),-y*Math.cos(tilt)-z*Math.sin(tilt))
  return {pole,spin:150.48977+d*(2011.143058731885+d*2e-6)}
}
