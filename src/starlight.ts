import {Vector3 as V, MathUtils as M, type PerspectiveCamera} from 'three'
import {active,au,bodies} from './system.ts'
import {solarPower} from './universe/physics.ts'

// Disk-integrated brightness for an unresolved world. Mean geometric
// albedos from the JPL table, Moon and solar V band from NASA fact
// sheets. A diffuse sphere is an approximation, particularly for a
// crescent, ring shadows and strongly backscattering regolith.
const geometric=[.367,.12,0,.106,.65,.150,.52,.47,.51,.41,.044]
export function apparentMagnitude(i:number,ray:V,solar:V){
  const b=bodies[i]
  if(b.hole)return Infinity
  if(b.luminosity)return -26.74+5*Math.log10(ray.length()/au)-2.5*Math.log10(b.luminosity/solarPower)
  const phase=ray.angleTo(solar)
  const law=(Math.sin(phase)+(Math.PI-phase)*Math.cos(phase))/Math.PI
  const reflectance=b.slot===undefined?b.source?.surface?.reflectivity??.32:geometric[b.slot]
  const flux=reflectance*law*(bodies[i].radius*au/(ray.length()*solar.length()))**2
  return -26.74-2.5*Math.log10(Math.max(1e-23,flux))
}

// Sum the two stellar contributions in linear flux. In external worlds
// the bolometric luminosity and author reflectivity are proxies for V band.
export function systemMagnitude(i:number,rays:V[]){
  const ray=rays[i],b=bodies[i]
  if(b.luminosity||b.hole)return apparentMagnitude(i,ray,ray)
  let flux=0
  for(const j of active.lights){
    const mag=apparentMagnitude(i,ray,ray.clone().sub(rays[j]))
    flux+=10**(-.4*mag)*bodies[j].luminosity/solarPower
  }
  return flux>0?-2.5*Math.log10(flux):Infinity
}

// Approximate the direct and reflected light reaching a pilot looking in
// this particular direction. This spot meter samples broad patches on
// the actual disc. It runs without a GPU readback, a second scene or a
// second simulation. A small penumbra avoids stepping over the limb.
export function incidentLight(rays:V[],camera:PerspectiveCamera,transmission:number,source=active.lights[0]){
  if(source===undefined)return 0
  const t=Math.tan(camera.fov*Math.PI/360)
  const w=t*camera.aspect
  const inv=camera.quaternion.clone().invert()
  const sun=rays[source].clone().applyQuaternion(inv)
  const distance=sun.length()
  const radius=Math.asin(Math.min(1,bodies[source].radius/distance))
  const solar=sun.clone().normalize()
  const edge=Math.min((-solar.z*w-Math.abs(solar.x))/Math.hypot(1,w),(-solar.z*t-Math.abs(solar.y))/Math.hypot(1,t))
  const glare=M.smoothstep(edge+radius,-.265,.062)*transmission*Math.min(1,Math.sqrt(1.14*au/distance*Math.sqrt(bodies[source].luminosity/solarPower)))
  if(glare>.999)return glare
  let fill=0
  const ray=new V()
  const atan=Math.atan(Math.hypot(t,w))
  for(const [i,delta] of rays.entries()){
    if(bodies[i].luminosity||bodies[i].hole)continue
    const r=bodies[i].radius/delta.length()
    if(r<.025)continue
    const n=delta.clone().applyQuaternion(inv).normalize()
    if(-n.z<Math.cos(atan+Math.asin(Math.min(1,r))+.09))continue
    // Integrate the sunlit surface with centre weighting. At grazing
    // angles use a smoothed day/night boundary for atmosphere and bounce.
    const l=sun.clone().sub(delta.clone().applyQuaternion(inv)).normalize()
    const phase=l.dot(n)
    const area=Math.max(.001,Math.min(.022,r*.315))
    let energy=0
    for(let y=-3;y<=3;y++){
      for(let x=-5;x<=5;x++){
        ray.set(x*w/5.5,y*t/3.5,-1).normalize()
        const alignment=n.dot(ray)
        if(alignment<=0)continue
        const h=alignment*alignment+r*r-1
        if(h<-area)continue
        const day=(l.dot(ray)*(alignment-Math.sqrt(Math.max(h,0)))-phase)/r
        const weight=1-.235*((x/5.5)**2+(y/3.5)**2)
        energy+=weight*M.smoothstep(h,-area,area)*(.018+.982*M.smoothstep(day,-.175,.644))
      }
    }
    // Gentle compensation for Saturn's illuminated ring area.
    fill+=energy*(bodies[i].rings?1.87:bodies[i].type==='moon'?.86:1)/65
  }
  return M.clamp(1-(1-glare)*Math.exp(-6.1*fill),0,1)
}

export function starExposure(incident:number,lamps:number,interior:boolean){
  const darkness=(1-incident)**1.34
  const cabin=interior?M.lerp(4.52,2.265,M.clamp((lamps-.25)/.75,0,1)):2.018
  return M.lerp(.702,cabin,darkness)
}

export class DarkAdaptation{
  private last:number|undefined
  private value=.72
  update(now:number,target:number){
    const elapsed=this.last===undefined?Infinity:Math.max(0,(now-this.last)*.001)
    this.last=now
    // Close very quickly, let the faint lanes come up over several
    // seconds. Using an exponential keeps the result refresh independent.
    const k=target<this.value?4.94:.53
    this.value=M.lerp(this.value,target,-Math.expm1(-elapsed*k))
    return this.value
  }
}
