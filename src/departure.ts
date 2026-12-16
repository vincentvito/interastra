import {MathUtils as M, Quaternion, Vector3 as V} from 'three'
import {angles} from './attitude.ts'
import {bodies,center} from './system.ts'
import {earthriseApproach,light,stateOnTrip,type Trip} from './navigation.ts'
import {approachAttitude} from './orbitalAttitude.ts'
import {blockedBy,visualAngle} from './pointing.ts'

const ease=M.smootherstep
const rise=M.smoothstep
const pulse=(x:number,at:number,attack:number,decay:number)=>rise(x,at,at+attack)*(1-rise(x,at+attack,at+attack+decay))
export interface Departure {
  elapsed:number,checks:number,checklist:boolean,alignment:number,ignition:number,
  burn:number,rush:number,crest:number,settle:number,puff:number,side:number,bank:number
}

// The launch belongs to a committed route. Read the same clock when drawing
// the other camera, resuming an open tab or loading a saved flight.
export function departureCourse(p:Trip,initial:Quaternion){
  const first=p.legs[0]
  const gate=earthriseApproach(p),gentle=gate!==undefined
  const hold=first.start-p.start
  // A short path around the departure limb can precede the main acceleration.
  // Never use a distant arrival manoeuvre as the cue for the forward rush.
  const powered=p.legs.filter(l=>l.down>0&&l.start<(gate??first.start+14))
  const boost=powered.reduce((a,b)=>b.peak>a.peak?b:a, powered[0]??first)
  const start=boost.start-p.start
  const peak=start+boost.up
  const cruise=boost.flat>9&&p.total-peak>16
  const end=Math.min(p.total,Math.max(hold+7,peak+7))
  const original=initial.clone().normalize()
  const heading=(leg:typeof first,from:Quaternion)=>{
    const direction=new V().fromArray(leg.cruise)
    if(direction.lengthSq()<1e-10)return from.clone()
    const bow=new V(0,0,-1).applyQuaternion(from)
    return new Quaternion().setFromUnitVectors(bow,direction.normalize()).multiply(from)
  }
  const outward=heading(first,original)
  const forward=heading(boost,outward)
  const direction=new V().fromArray(first.cruise).applyQuaternion(original.clone().invert())
  const sign=direction.x>0?-1:1
  const ready=hold||Math.min(2.1,p.total*.18)
  const turnEnd=Math.max(start+.55,ready)
  const aimAt=(t:number)=>approachAttitude(p,stateOnTrip(p,t).position,t,'Horizon',0)
  // Give a longer alignment more time, even if the pilot was looking
  // directly away from the Moon. Reserve 20% for easing the turn.
  const still=7,edge=.2,rate=M.degToRad(4.25)
  const alignTime=gentle?still+original.angleTo(aimAt(gate))/(rate*(1-edge)):0
  const finish=gentle?Math.min(gate-p.start,Math.max(46,alignTime)):Math.min(turnEnd+18,p.total-5)
  const canSteer=!!p.departure&&(gentle||finish>turnEnd+2)
  // End on a fixed sample of the real approach frame. This avoids choosing
  // opposite roll directions halfway through a turn near a polar target.
  const handoff=canSteer?aimAt(p.start+finish):null
  const mixed=original.clone()
  function rotation(t:number,motion:number){
    const x=t-p.start
    if(!handoff||x>=finish)return
    if(gentle){
      // Let Earth fall away first. Use one shortest arc at a steady rate
      // with a smooth acceleration and deceleration at either end.
      const u=M.clamp((x-still)/(finish-still),0,1)
      const ramp=(v:number)=>edge*(v/edge)**3*(1-.5*v/edge)
      const progress=u<edge?ramp(u):u>1-edge?1-edge-ramp(1-u):u-edge/2
      return mixed.copy(original).slerp(handoff,progress/(1-edge))
    }
    const alignment=ease(x,.68,ready)
    const bend=ease(x,ready-.28,turnEnd)
    const follow=ease(x,turnEnd,finish)
    const q=mixed.copy(original).slerp(outward,alignment).slerp(forward,bend).slerp(handoff,follow)
    const bank=motion*sign*(.238*Math.sin(Math.PI*alignment)-.122*Math.sin(Math.PI*bend))
    // A brief dip follows the departing lunar terrain or the ring plane.
    const source=p.departure&&bodies[p.departure.body]
    const pitch=source?.type==='moon'?-.093:source?.rings?-.047:0
    return q.multiply(angles(0,pitch*motion*Math.sin(Math.PI*alignment),bank))
  }
  function sample(t:number,speed:number):Departure|undefined{
    const x=t-p.start
    if(x<0||x>=end)return
    const alignment=rise(x,.14,.79)*(1-rise(x,ready*.72,ready+.28))
    const checks=M.clamp((x-.22)/Math.max(1,ready-.98),0,1)
    const puff=hold?pulse(x,.85,.065,.41)+pulse(x,1.65,.079,.436)+pulse(x,2.95,.057,.422):0
    const ignition=rise(x,.18,ready)*(1-rise(x,ready+.08,ready+1.56))
    // Smoothstep velocity ramps have a parabolic acceleration. Use their
    // actual timing, including each departure bend and short lunar ramp.
    let burn=0
    for(const l of p.legs){
      if(t<l.start||l.start>boost.start)break
      if(!l.down)continue
      const u=M.clamp((t-l.start)/l.up,0,1)
      const force=Math.sqrt(4*u*(1-u))
      const tail=rise(t,l.start,l.start+Math.min(.16,l.up))*(1-rise(t,l.start+l.up,l.start+l.up+1.15))
      burn=Math.max(burn,(.64*force+.36*tail)*Math.min(1,Math.sqrt(l.peak/8500)))
    }
    const beta=M.clamp(speed/light,0,1)
    const strength=Math.min(1,Math.pow(beta,.265)*1.12)
    const rush=strength*rise(x,start-.04,start+Math.min(1.45,.9*boost.up))*(1-ease(x,peak+.45,peak+5.4))
    const crest=rise(beta,.962,.999)*pulse(x,peak-2.55,2.68,2.34)
    const settle=cruise?pulse(x,peak,2.25,4.42):0
    if(gentle)return {elapsed:x,checks,checklist:x<ready+.24,alignment:0,ignition,burn,
      rush:0,crest:0,settle:0,puff:0,side:0,bank:0}
    return {elapsed:x,checks,checklist:x<ready+.24,alignment,ignition,burn,rush,crest,settle,puff,
      side:x>1.35&&x<2.4?1:-1,bank:sign*Math.sin(Math.PI*ease(x,.14,ready+.27))}
  }
  const glance=Math.max(hold+.21,start-.68)
  return {trip:p,original,rotation,sample,hold,peak,cruise,glance,finish:handoff?finish:0}
}

// Mention a real sightline only while the departing world remains visible.
// A port or starboard callout should reward turning toward that window.
export function lastLook(p:Trip,position:V,t:number,attitude:Quaternion){
  const i=p.departure?.body
  if(earthriseApproach(p)!==undefined||i===undefined||bodies[i].type==='star'||blockedBy(position,i,t)!==undefined)return
  const local=center(i,t).sub(position).applyQuaternion(attitude.clone().invert())
  const radius=visualAngle(i,local.length())
  const yaw=Math.atan2(local.x,-local.z),pitch=Math.atan2(local.y,Math.hypot(local.x,local.z))
  if(radius<.024||Math.abs(yaw)-radius>1.24||Math.abs(pitch)-radius>.31)return
  if(Math.abs(yaw)<.55)return
  const side=yaw<0?'port':'starboard'
  const world=bodies[i].id==='sol.moon'?'The Moon':bodies[i].name+(bodies[i].rings?'’s rings':'')
  return {text:world+'  ·  '+side+' window',speech:world+' off the '+side+' side.'}
}
