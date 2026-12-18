import type {Flight} from './flight.ts'
import {motion} from './system.ts'
import {light} from './universe/physics.ts'

type Input={x:number,y:number,z:number}
type Mode='Aligning'|'Accelerating'|'Cruise'|'Turning'|'Braking'|'Redirecting'|'Safety brake'|
  'In orbit'|'Drifting'|'Stabilizing'|'Forward thrust'|'Reverse thrust'|'Maneuvering'|'Boost'
export type Drive={mode:Mode,power:number,reverse:boolean,lateral?:Input}

// Power is a visual load, not a fuel reading. The same signed demand
// feeds the two engines, reflected light and exterior instrument.
export function driveState(f:Flight,input:Input,boost:boolean,setting:number,load:number):Drive{
  const trip=f.trip
  if(trip){
    const leg=trip.legs.find(l=>f.t<l.start+l.total)??trip.legs.at(-1)!
    const x=f.t-leg.start
    if(x<0)return {mode:'Aligning',power:.035,reverse:false}
    const up=x<leg.up
    if(!up&&x<leg.up+leg.flat)return {mode:'Cruise',power:.185,reverse:false}
    // Differentiate the cubic blend integrated in navigation. A ramp
    // can turn or slow the ship on either half of a dogleg. Classify
    // using the velocity change, independently of the camera or speed cap.
    const a=up?leg.v0:leg.cruise,b=up?leg.cruise:leg.v1
    const dt=up?leg.up:leg.down
    const u=dt?Math.min(1,Math.max(0,(up?x:leg.total-x)/dt)):0
    const delta=Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2])
    const host=!up&&leg===trip.legs.at(-1)?motion(trip.body,f.t):undefined
    const speedOf=(v:number[])=>host?Math.hypot(v[0]-host.x,v[1]-host.y,v[2]-host.z):Math.hypot(...v)
    const change=speedOf(b)-speedOf(a)
    const turn=Math.abs(change)<.45*delta
    const mode=!leg.down?'Redirecting':turn?'Turning':change<0?'Braking':'Accelerating'
    if(!dt||delta<1e-9)return {mode:'Cruise',power:0,reverse:false}
    const peak=1.5*delta/dt
    const strength=Math.min(1,Math.log1p(peak*120)/Math.log1p(light*6))
    const power=.045+(.29+.665*strength)*Math.sqrt(4*u*(1-u))
    return {mode,power,reverse:mode==='Braking'||mode==='Redirecting'}
  }
  if(f.phase==='Safety brake')return {mode:'Safety brake',power:1,reverse:true}
  if(f.anchor)return {mode:'In orbit',power:0,reverse:false}
  if(f.stopping)return {mode:'Braking',power:Math.min(1,.38+load),reverse:true}
  if(input.x||input.y||input.z){
    const mode=input.z>0?'Reverse thrust':boost?'Boost':'Forward thrust'
    const power=boost?1:Math.min(1,.32+.5*Math.log1p(setting*1000)/Math.log1p(light*1000)+load*.35)
    if(!input.z)return {mode:'Maneuvering',power:power*.75,reverse:false,lateral:input}
    return {mode,power,reverse:input.z>0,lateral:input.x||input.y?input:undefined}
  }
  return f.assist?{mode:'Stabilizing',power:load,reverse:false}:{mode:'Drifting',power:0,reverse:false}
}
