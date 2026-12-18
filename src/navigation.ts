import {Vector3 as V, MathUtils} from 'three'
import {active,arrivalLevel,bodies,ids,center,motion,planeAxis,sunward,levels,type Level} from './system.ts'
import {passFrame} from './passes.ts'
import {initialPose,north} from './attitude.ts'
import {isFlightTime,light} from './universe/physics.ts'
export {light}
export type Point=[number,number,number]
export type Orbit={body:number,start:number,radius:number,radial:Point,tangent:Point,pass?:string}
type State={position:V,velocity:V}
// A division followed by a three-component norm can round a couple of
// ulps above the requested speed. Leave room for both operations. Keep
// the exact scalar c for units, the control and the reported peak.
const vectorCeiling=(limit:number)=>limit*(1-4*Number.EPSILON)
export function capVelocity(v:V){
  const cap=vectorCeiling(light)
  return v.lengthSq()>cap*cap?v.multiplyScalar(cap/v.length()):v
}
export function perpendicular(n:V){
  return new V().crossVectors(Math.abs(n.y)<.94*n.length()?north:new V(1,0,0),n).normalize()
}
// A radial approach carries no reliable orbital plane. Test the angular
// momentum before normalization, which would amplify roundoff to unit
// length. The double cross keeps the tangent perpendicular even just
// outside the fallback cone. The caller supplies a unit radial vector.
export function orbitalTangent(radial:V,velocity:V,minimum=0){
  const axis=new V().crossVectors(radial,velocity)
  if(axis.lengthSq()<=Math.max(minimum*minimum,1e-24*velocity.lengthSq()))return perpendicular(radial)
  return axis.cross(radial).normalize()
}
export function makeOrbit(i:number,start:number,n:V,forward:V,radius=bodies[i].radius+bodies[i].altitude):Orbit{
  const radial=n.clone().normalize(),tangent=orbitalTangent(radial,forward)
  return {body:i,start,radius,radial:radial.toArray(),tangent:tangent.toArray()}
}
export function firstOrbit(t:number){
  const i=active.home,b=bodies[i],entry=active.source?.entry
  const r=b.radius+b.heights[entry?.level??b.preferred]
  const {radial,tangent}=entry?.pass?passFrame(i,entry.pass,t,r):initialPose(t)
  const orbit=makeOrbit(i,t,radial,tangent,r)
  if(entry?.pass)orbit.pass=entry.pass
  return orbit
}
export function stateInOrbit(o:Orbit,t:number):State{
  const {body:i,radius:r}=o,speed=Math.sqrt(bodies[i].mu/r)
  const a=(t-o.start)*speed/r,x=new V().fromArray(o.radial),y=new V().fromArray(o.tangent)
  return {
    position:center(i,t).addScaledVector(x,r*Math.cos(a)).addScaledVector(y,r*Math.sin(a)),
    velocity:motion(i,t).addScaledVector(y,speed*Math.cos(a)).addScaledVector(x,-speed*Math.sin(a))
  }
}
export function levelFor(o:Orbit):Level{
  const b=bodies[o.body]
  return levels.find(level=>Math.abs(b.radius+b.heights[level]-o.radius)<.01)??'standard'
}
function capture(i:number,t:number,from:V,radius:number,origin:Orbit|undefined,start:number,limit:number,maxArc:number,pass?:string,weatherT?:number){
  if(pass){
    const {radial,tangent}=passFrame(i,pass,t,radius,weatherT)
    return {...makeOrbit(i,t,radial,tangent,radius),pass}
  }
  if(origin){
    // Change orbital height in the existing orbital plane. Propagate the
    // original reference through the transfer to keep its direction of travel.
    const r=Math.max(radius,origin.radius)
    const rate=Math.min(Math.sqrt(bodies[i].mu/r**3),.35*limit/r)
    const phase=(start-origin.start)*Math.sqrt(bodies[i].mu/origin.radius**3)+Math.min((t-start)*rate,maxArc)
    const x=new V().fromArray(origin.radial),y=new V().fromArray(origin.tangent)
    const n=x.clone().multiplyScalar(Math.cos(phase)).addScaledVector(y,Math.sin(phase))
    return makeOrbit(i,t,n,y.multiplyScalar(Math.cos(phase)).addScaledVector(x,-Math.sin(phase)),radius)
  }
  const c=center(i,t),inbound=from.clone().sub(c).normalize()
  if(!inbound.lengthSq())inbound.set(0,0,1)
  const sun=sunward(i,t)
  // Choose a lit shoulder of the ridge. Bennu's final approach below
  // can round the limb even when the ship comes from the night side.
  if(bodies[i].id==='sol.bennu'){
    const axis=planeAxis(i,t),side=axis.clone().cross(sun).normalize()
    if(side.dot(inbound)<0)side.negate()
    const radial=sun.multiplyScalar(.56).addScaledVector(side,.83).normalize()
    return makeOrbit(i,t,radial,axis.cross(radial),radius)
  }
  const shoulder=radius<bodies[i].guard*1.42?1.044:1.31
  const theta=!sun.lengthSq()||bodies[i].type==='star'||bodies[i].hole?0:Math.min(shoulder,inbound.angleTo(sun)*.66)
  let toLight=sun.clone().projectOnPlane(inbound)
  if(toLight.lengthSq()<1e-10)toLight=perpendicular(inbound)
  let radial=inbound.clone().multiplyScalar(Math.cos(theta)).addScaledVector(toLight.normalize(),Math.sin(theta))
  const pole=planeAxis(i,t)
  if(bodies[i].hole){
    const across=inbound.clone().projectOnPlane(pole)
    if(across.lengthSq()<.001)across.copy(perpendicular(pole))
    radial=across.normalize().addScaledVector(pole,pole.dot(inbound)<0?-.24:.24).normalize()
  }else if(bodies[i].rings){
    const side=pole.dot(sun)>=0?1:-1
    const equator=radial.clone().projectOnPlane(pole).normalize()
    if(equator.lengthSq()<.1)equator.copy(perpendicular(pole))
    radial=equator.applyAxisAngle(pole,.94).multiplyScalar(.936).addScaledVector(pole,side*.352).normalize()
    if(radial.dot(inbound)<.12)radial.addScaledVector(inbound,.13-radial.dot(inbound)).normalize()
  }
  if(!bodies[i].rings&&!bodies[i].hole&&bodies[i].type!=='star'&&radial.dot(sun)>.69){
    const across=pole.clone().cross(sun).normalize()
    if(across.dot(inbound)<-.1)across.negate()
    const view=sun.clone().multiplyScalar(.56).addScaledVector(across,.83).normalize()
    if(view.dot(inbound)>Math.cos(shoulder))radial=view
  }
  return makeOrbit(i,t,radial,pole.clone().cross(radial),radius)
}

export function profile(distance:number,limit:number){
  const peak=Math.min(limit,Math.sqrt(distance*light/165))
  const up=30*peak/light,down=10*up
  const flat=Math.max(0,distance/peak-(up+down)/2)
  return {peak,up,down,flat,total:up+flat+down}
}
type Leg=ReturnType<typeof profile>&{start:number,from:Point,to:Point,v0:Point,v1:Point,cruise:Point}
export type Trip=ReturnType<typeof profile>&{
  body:number, start:number, destination:Orbit, legs:Leg[],distance:number,limit:number,
  valid:boolean,reason:string,departure?:Orbit
}
// Hold the real moving orbit until the final alignment burn. Both the
// preview and the committed plan target the intercept from that later state.
export const clearanceTime=(body:number)=>bodies[body].rings?5.8:bodies[body].type==='moon'?5.25:4.6
// Every ramp blends two velocity vectors with a cubic smoothstep. Integrating
// that blend exactly gives both position continuity and a convex speed bound.
const easeIntegral=(x:number)=>x*x*x*(1-.5*x)
const ease=(x:number)=>x*x*(3-2*x)
function leg(start:number,a:State,b:State,limit:number,minSeconds=0):Leg{
  const d=b.position.clone().sub(a.position)
  // Both ends of a short local transfer get a gentle ramp. Extend the
  // plateau continuously as the speed ceiling starts to bind. A hard
  // switch from 12 s to a shorter triangle can defeat the ETA iteration.
  const timing=(distance:number)=>{
    const q=profile(Math.max(.001,distance),limit)
    q.up=Math.max(q.up,minSeconds/2)
    q.down=Math.max(q.down,minSeconds/2)
    return q
  }
  let p=timing(d.length())
  const v=new V()
  for(let k=0;k<15;k++){
    v.copy(d).addScaledVector(a.velocity,-.5*p.up).addScaledVector(b.velocity,-.5*p.down)
    p=timing(v.length())
  }
  v.copy(d).addScaledVector(a.velocity,-.5*p.up).addScaledVector(b.velocity,-.5*p.down)
  // Lengthen the constant segment by the same rounding allowance so
  // integration still reaches the intercept, even at extreme range.
  const bounded=v.length()/vectorCeiling(limit)
  const scale=Math.max((p.up+p.down)*.5,bounded)
  p.total=scale+(p.up+p.down)*.5
  p.flat=Math.max(0,p.total-p.up-p.down)
  v.divideScalar(scale)
  p.peak=scale===bounded?limit:Math.min(limit,v.length())
  return {...p,start,from:a.position.toArray(),to:b.position.toArray(),v0:a.velocity.toArray(),v1:b.velocity.toArray(),cruise:v.toArray()}
}
// Match the last evaluated ephemeris sample exactly. At distant epochs
// a few ulps of UTC can correspond to metres of orbital travel near a
// compact object. Holding the last instant fixed and extending the flat
// part by that tiny residual avoids a jump at capture. The cruise vector
// integrates to the same endpoints and can only decrease in magnitude.
function alignPlateau(l:Leg,total:number){
  const half=(l.up+l.down)/2
  const v=new V().fromArray(l.to).sub(new V().fromArray(l.from))
    .addScaledVector(new V().fromArray(l.v0),-.5*l.up)
    .addScaledVector(new V().fromArray(l.v1),-.5*l.down)
  l.total=total
  l.flat=Math.max(0,total-2*half)
  l.cruise=v.divideScalar(half+l.flat).toArray()
  l.peak=v.length()
}
function legState(l:Leg,t:number):State{
  const x=Math.max(0,t-l.start),r=Math.max(0,l.total-x),drive=new V().fromArray(l.cruise)
  if(x<l.up||r<=l.down){
    const rising=x<l.up,dur=rising?l.up:l.down,u=dur?(rising?x:r)/dur:0
    const velocity=new V().fromArray(rising?l.v0:l.v1)
    const dt=(rising?1:-1)*dur
    const position=new V().fromArray(rising?l.from:l.to).addScaledVector(velocity,dt*(u-easeIntegral(u))).addScaledVector(drive,dt*easeIntegral(u))
    return {position,velocity:velocity.lerp(drive,ease(u))}
  }
  return {position:new V().fromArray(l.from).addScaledVector(new V().fromArray(l.v0),l.up*.5).addScaledVector(drive,x-l.up*.5),velocity:drive}
}
export function stateOnTrip(p:Trip,t:number){
  if(t>=p.destination.start)return stateInOrbit(p.destination,t)
  if(p.departure&&t<p.legs[0].start)return stateInOrbit(p.departure,Math.max(p.start,t))
  const sample=legState(p.legs.find(l=>t<l.start+l.total)??p.legs.at(-1)!,t)
  // Historical trajectories retain their original time and positions.
  capVelocity(sample.velocity)
  return sample
}
export function closest(a:V,b:V){
  const ab=b.clone().sub(a)
  return a.clone().addScaledVector(ab,MathUtils.clamp(-a.dot(ab)/(ab.lengthSq()||1),0,1))
}
type Hazard={id:number,at:number,approach:V}
// A depth limit alone can still visit an exponential number of intervals.
// Share one finite work allowance over all bodies, bends and trial legs.
// An unresolved interval can only reject a course, never certify one.
const unresolved=Symbol('clearance not established')
const allowance=()=>({left:32768})
type Allowance=ReturnType<typeof allowance>
type Clearance=Hazard|null|typeof unresolved
// A ramp is a quartic Bezier whose velocity controls are A,A,B,B.
// Its control hull bounds the whole segment. Subdivide only where that hull
// and a moving body's protected sphere may meet.
function sweep(points:V[],a:number,b:number,i:number,work:Allowance,depth=0):Clearance{
  if(--work.left<0)return unresolved
  const ca=center(i,a),cb=center(i,b)
  const x=points[0].clone().sub(ca),y=points.at(-1)!.clone().sub(cb)
  const near=closest(x,y)
  const span=b-a
  // Bound chord error by the sum of periapsis accelerations along the
  // parent chain. The speed bound tightens it for long cruise segments.
  const {speedBound,accelerationBound}=bodies[i]
  const drift=Math.min(span*speedBound,span*span*accelerationBound/8)
  const n=points.length-1
  let deviation=0
  for(let k=1;k<n;k++){
    const ab=points[0].clone().lerp(points[n],k/n)
    deviation=Math.max(deviation,points[k].distanceTo(ab))
  }
  const guard=bodies[i].guard
  if(near.length()>guard+deviation+drift+.005)return null
  if(depth>=33||span<.00001||deviation+drift<.02){
    return {id:i,at:a+span*x.distanceTo(near)/Math.max(1e-30,x.distanceTo(y)),approach:near}
  }
  const left=[points[0]],right=[points[n]]
  for(let k=n;k>=1;k--){
    points=points.slice(1).map((p,j)=>p.clone().lerp(points[j],.5))
    left.push(points[0]);right.unshift(points[k-1])
  }
  const mid=(a+b)/2
  return sweep(left,a,mid,i,work,depth+1)??sweep(right,mid,b,i,work,depth+1)
}
function check(l:Leg,work:Allowance):Clearance{
  const {start,up,down,total}=l
  const a=new V().fromArray(l.from),b=new V().fromArray(l.to)
  const va=new V().fromArray(l.v0),vb=new V().fromArray(l.v1),v=new V().fromArray(l.cruise)
  const x=a.clone().addScaledVector(va,up/2).addScaledVector(v,up/2)
  const y=b.clone().addScaledVector(vb,-down/2).addScaledVector(v,-down/2)
  const upHull=[a,a.clone().addScaledVector(va,up/4),a.clone().addScaledVector(va,up/2),x.clone().addScaledVector(v,-up/4),x]
  const downHull=[y,y.clone().addScaledVector(v,down/4),b.clone().addScaledVector(vb,-down/2),b.clone().addScaledVector(vb,-down/4),b]
  for(const i of ids){
    const threat=(up>0?sweep(upHull,start,start+up,i,work):null)??
      (l.flat>0?sweep([x,y],start+up,start+total-down,i,work):null)??
      (down>0?sweep(downHull,start+total-down,start+total,i,work):null)
    if(threat)return threat
  }
  return null
}
export function clear(p:Trip){
  const work=allowance()
  return p.legs.every(l=>check(l,work)===null)
}

function redirect(start:number,a:State):Leg{
  // A high-speed replot first dissipates the old heading. Limit the stopping
  // distance by the nearest protected surface, even during a close approach.
  const speed=a.velocity.length()
  const time=Math.min(...ids.map(i=>(a.position.distanceTo(center(i,start))-bodies[i].guard)/(speed+Math.max(100,bodies[i].speedBound))))
  const up=Math.max(1e-6,Math.min(4*speed/light+.15,time))
  const to=a.position.clone().addScaledVector(a.velocity,up/2)
  return {start,from:a.position.toArray(),v0:a.velocity.toArray(),to:to.toArray(),v1:[0,0,0],cruise:[0,0,0],up,down:0,flat:0,total:up,peak:speed}
}
function connect(start:number,from:State,to:State,limit:number,work:Allowance,depth=0,minSeconds=0):Leg[]{
  const direct=leg(start,from,to,limit,minSeconds)
  const hit=check(direct,work)
  if(!hit||hit===unresolved||depth>=5)return [direct]
  const i=hit.id,c=center(i,hit.at),guard=bodies[i].guard
  const line=to.position.clone().sub(from.position).normalize()
  let outward=hit.approach.clone().projectOnPlane(line).normalize()
  if(outward.lengthSq()<.01)outward=perpendicular(line)
  const closeA=from.position.distanceTo(c)<to.position.distanceTo(c)
  const near=(closeA?from:to).position.clone().sub(c)
  if(near.dot(outward)<0)outward.negate()
  // Move the bend outside the tangent from a low orbit. Keep a continuous
  // tangential velocity through the bend and validate both new sweeps.
  const along=near.length()<3*guard?near.clone().projectOnVector(line).multiplyScalar(.95):new V()
  const waypoint={position:c.clone().addScaledVector(outward,guard*1.92).add(along),
    velocity:line.multiplyScalar(Math.min(limit*.89,Math.sqrt(guard*65)))}
  const first=connect(start,from,waypoint,limit,work,depth+1)
  const last=first.at(-1)!
  return first.concat(connect(last.start+last.total,waypoint,to,limit,work,depth+1))
}
// For the introductory Earthrise pass, round the far side facing along
// the flight path. These pairs specify a true polar angle around the Moon
// and the Moon's apparent half-angle, in degrees. Converting the latter to
// range shapes the approach without changing the lens or the size of a body.
// Start well outside the Moon and slow to a crawl as Earth clears the rim.
const lunarArc=[
  [0,6],[8,11],[29,17],[55,22],[83,26],[112,30],[142,35],[172,41],
  [200,48],[224,56],[238,62],[242,64],[243.4,64.8],[245.45,64.95]
] as const
const arcStep=6,captureTime=8,arcDuration=arcStep*(lunarArc.length-1)+captureTime
const radians=Math.PI/180
export function earthriseApproach(p:Trip){
  if(active.solar&&p.destination.pass==='earthrise'&&p.departure?.body===active.home&&
    p.legs.length>lunarArc.length&&levelFor(p.destination)==='low'){
    return p.legs[p.legs.length-lunarArc.length].start
  }
}
// The segment beyond 90 degrees is over the far hemisphere. The last
// four legs slow over the pole for the emergence of Earth.
export function lunarStage(p:Trip,t:number){
  const gate=earthriseApproach(p)
  if(gate===undefined||t<gate)return
  if(t>=p.legs.at(-4)!.start)return 'Earthrise'
  return t>=p.legs.at(-9)!.start?'Far side':'Approach'
}
function moonGate(i:number,t:number,scale:number):State{
  const towards=center(i,t).negate().normalize()
  return {position:center(i,t).addScaledVector(towards,bodies[i].radius/Math.sin(lunarArc[0][1]*radians)),
    velocity:motion(i,t).addScaledVector(towards,-1250/scale)}
}
function farSide(o:Orbit,t:number,first:State,limit:number,scale:number){
  const i=o.body,step=arcStep*scale,last=captureTime*scale
  const earth=center(i,o.start).negate().normalize()
  const across=new V().fromArray(o.radial).projectOnPlane(earth).normalize().negate()
  const offsets=lunarArc.map(([a,size])=>earth.clone().multiplyScalar(Math.cos(a*radians))
    .addScaledVector(across,Math.sin(a*radians)).multiplyScalar(bodies[i].radius/Math.sin(size*radians)))
  offsets.push(new V().fromArray(o.radial).multiplyScalar(o.radius))
  const legs:Leg[]=[]
  let from=first
  for(let k=1;k<=lunarArc.length;k++){
    const final=k===lunarArc.length,span=final?last:step
    const at=t+(k-1)*step
    // Share the velocity at each join. The existing integrated ramps,
    // sweep tests and saved-flight validation still apply to every leg.
    const interval=step+(k===lunarArc.length-1?last:step)
    const to=final?stateInOrbit(o,o.start):{
      position:center(i,at+span).add(offsets[k]),
      velocity:motion(i,at+span).addScaledVector(offsets[k+1].clone().sub(offsets[k-1]),1/interval)
    }
    legs.push(leg(at,from,to,limit,span))
    from=to
  }
  return legs
}

type DepartureState=State&{t:number,anchor?:Orbit|null,weatherT?:number}
export function planFlight(f:DepartureState,body:number,speed:number,level:Level=arrivalLevel(body),arrivalPass?:string):Trip{
  if(!Number.isInteger(body)||!bodies[body]||!Number.isFinite(speed)||!levels.includes(level))throw Error('Invalid destination or speed')
  const work=allowance()
  const proposal=intercept(f,body,speed,level,arrivalPass,work,Infinity)
  // An unnamed height change can arrive at any longitude in the
  // original plane. Around a fast body each detour can move a projected
  // intercept back behind the guard. Try a nearer prograde point with
  // the remaining clearance budget. Never retarget a named pass.
  if(!proposal.valid&&!active.solar&&f.anchor?.body===body&&!arrivalPass&&work.left>0){
    const near=intercept(f,body,speed,level,arrivalPass,work,Math.PI/2)
    if(near.valid)return near
  }
  return proposal
}
function intercept(f:DepartureState,body:number,speed:number,level:Level,arrivalPass:string|undefined,work:Allowance,maxArc:number):Trip{
  const radius=bodies[body].radius+bodies[body].heights[level]
  const origin=f.anchor?.body===body?f.anchor:undefined
  const limit=MathUtils.clamp(speed,1,light)
  const dest=bodies[body],circular=Math.sqrt(dest.mu/radius)
  const minimum=active.solar?0:Math.max(0,(dest.minimumSpeed??0)-circular,circular-dest.speedBound)
  const tooSlow=(required:number)=>'Orbit needs '+(Math.ceil(1000*required/light)/10).toFixed(1)+'% c or more'
  const orbit=!origin&&f.anchor?f.anchor:undefined
  const release=f.t+(orbit?clearanceTime(orbit.body):0)
  const exit=orbit?stateInOrbit(orbit,release):f
  // Do not discard the departure sequence in a fast parking orbit.
  // A speed change begins at the end of the actual alignment interval.
  const lead=exit.velocity.length()>(orbit?limit:Math.min(450,limit*1.02))?[redirect(release,exit)]:[]
  const prefix=lead.slice()
  let start=release+(lead[0]?.total??0)
  let from=lead.length?{position:new V().fromArray(lead[0].to),velocity:new V()}:exit
  const scenic=active.solar&&orbit?.body===active.home&&arrivalPass==='earthrise'&&level==='low'&&dest.id==='sol.moon'&&limit>=light*.001-1e-8
  // Stretch both ends of the trip together for slower speed selections.
  const scale=scenic?Math.max(1,1850/limit):1
  if(scenic){
    // Move around the departure limb before the long burn. When the
    // Moon lies behind Earth, a straight boost can skim the atmosphere
    // and sweep the entire planet across the windscreen in one second.
    const r=from.position.length(),outward=from.position.clone().normalize()
    const line=center(body,start).normalize()
    const axis=outward.clone().cross(line)
    if(axis.lengthSq()<1e-10)axis.copy(perpendicular(outward))
    axis.normalize()
    const turn=Math.max(0,outward.angleTo(line)-1.26)
    const lift=(span:number,angle:number,height:number,radial:number,along:number)=>{
      const ray=outward.clone().applyAxisAngle(axis,angle)
      const next={position:ray.clone().multiplyScalar(r+height),velocity:ray.clone().multiplyScalar(radial/scale)
        .addScaledVector(axis.clone().cross(ray),along/scale)}
      const climb=leg(start,from,next,limit,span*scale)
      prefix.push(climb)
      start+=climb.total
      from=next
    }
    lift(12,.27*turn,3400,510,360*turn)
    lift(11,.635*turn,9900,690,550*turn)
    lift(11,turn,18200,810,480*turn)
  }
  const departure=from.position
  // Decelerate to a co-moving rendezvous first. A single interplanetary
  // braking ramp crosses the last few kilometres in less than a second.
  // Two short legs give the pilot a continuous view of the final approach.
  const local=dest.id==='sol.bennu'&&departure.distanceTo(center(body,start))<=dest.captureRadius
  const rendezvous=dest.id==='sol.bennu'&&(!local||!!arrivalPass)
  const closing=scenic?arcDuration*scale:rendezvous?24:0
  let goal=start+profile(Math.max(1,departure.distanceTo(center(body,start))),limit).total
  let last!:Trip
  // Resolve a true moving endpoint before each sweep. If a detour is needed,
  // commit only its first clear leg and solve the remaining intercept again.
  // Otherwise a rejected trial can change the duration, which moves the
  // endpoint and may put it on the opposite side of a moving body.
  for(let pass=0;pass<16;pass++){
    let final!:Leg,destination!:Orbit,target!:State,eta=goal,converged=false
    // At low selected speeds the apparent target velocity can exceed the
    // cruise ceiling. Then fixed point iteration need not contract. Bracket
    // a zero of (required time - elapsed time) and bisect on that interval.
    let lower=start,upper=Infinity
    for(let k=0;k<(active.solar?40:88);k++){
      destination=capture(body,goal+closing,departure,radius,origin,f.t,limit,maxArc,arrivalPass,f.weatherT??f.t)
      if(rendezvous){
        const inbound=departure.clone().sub(center(body,local?start:goal)).normalize()
        const end=new V().fromArray(destination.radial)
        const axis=inbound.clone().cross(end)
        if(axis.lengthSq()<1e-12)axis.copy(perpendicular(inbound))
        const bearing=inbound.applyAxisAngle(axis.normalize(),Math.min(local ? .30 : .76,inbound.angleTo(end)))
        target={position:center(body,goal).addScaledVector(bearing,2.8),velocity:motion(body,goal)}
      }else target=scenic?moonGate(body,goal,scale):stateInOrbit(destination,goal)
      final=leg(start,from,target,limit,origin||local?12:0)
      eta=start+final.total
      if(minimum>limit+.00001)break
      const tolerance=Math.max(8e-8,16*Number.EPSILON*Math.abs(eta))
      // Only stretch a ramp's constant-speed segment. Even a sub-ulp
      // shortfall stays on the lower side of the time bracket. Stepping
      // past the root by a fixed epsilon can oscillate indefinitely on
      // fast orbits while a good upper endpoint is already available.
      const short=active.solar?eta>goal:final.total>goal-start
      const close=Math.abs(eta-goal)<=tolerance
      const resolved=goal===upper&&upper-lower<=tolerance
      if(active.solar?close:!short&&(close||resolved)){
        if(!active.solar){
          alignPlateau(final,goal-start)
          eta=goal
        }
        destination.start=eta+closing
        converged=true
        break
      }
      if(short)lower=Math.max(lower,goal)
      else upper=Math.min(upper,goal)
      // A moving target can have several valid intercepts. Once a
      // sign bracket exists, never let the next trial leave it.
      if(!active.solar&&Number.isFinite(upper)&&(k>=16||close||eta<=lower||eta>=upper)){
        goal=upper-lower<=tolerance?upper:.5*(lower+upper)
      }else if(!active.solar&&!Number.isFinite(upper)&&(k>=16||close)){
        goal=close?eta+tolerance*.32:start+2*(goal-start)
      }else goal=eta
    }
    const legs=prefix.concat(final)
    if(rendezvous&&converged){
      // A bend through the angular bisector keeps even the far-side
      // sampling sites clear of the rock. Check both sweeps below.
      const radial=target.position.clone().sub(center(body,eta)).normalize()
      const end=new V().fromArray(destination.radial),axis=radial.clone().cross(end).normalize()
      radial.applyAxisAngle(axis,.62*radial.angleTo(end))
      const mid={position:center(body,eta+10).addScaledVector(radial,Math.max(1.45,radius+.65)),velocity:motion(body,eta+10)}
      legs.push(leg(eta,target,mid,limit,10),leg(eta+10,mid,stateInOrbit(destination,eta+closing),limit,14))
      if(legs.at(-2)!.total!==10||legs.at(-1)!.total!==14)converged=false
    }
    if(scenic&&converged){
      const arc=farSide(destination,eta,target,limit,scale)
      if(Math.abs(arc.reduce((dt,l)=>dt+l.total,0)-closing)>1e-6)converged=false
      legs.push(...arc)
    }
    const peak=Math.max(...legs.slice(lead.length).map(l=>l.peak))
    const distance=legs.reduce((d,l)=>d+new V().fromArray(l.to).distanceTo(new V().fromArray(l.from)),0)
    last={legs,destination,distance,body,start:f.t,...(orbit?{departure:orbit}:{}),up:legs[lead.length].up+(lead[0]?.total??0),
      down:legs.at(-1)!.down,flat:legs.reduce((d,l)=>d+l.flat,0),peak,total:eta+closing-f.t,limit,valid:false,reason:'No clear arrival corridor'}
    if(minimum>limit+.00001){last.reason=tooSlow(minimum);return last}
    if(!isFlightTime(eta+closing)){
      last.reason='Arrival beyond supported dates · raise the speed'
      return last
    }
    if(!converged||!Number.isFinite(last.total)||last.total<=.01){
      if(!active.solar&&limit<light)last.reason='No intercept · try a higher speed'
      return last
    }
    const insertion=target.velocity.length()
    if(insertion>limit+.00001){
      last.reason=tooSlow(insertion)
      return last
    }
    if(!active.solar)last.peak=Math.max(last.peak,insertion)
    const obstacle=check(final,work)
    if(obstacle===null){
      last.valid=clear(last)
      if(last.valid)last.reason=''
      return last
    }
    const bypass=obstacle===unresolved?[]:connect(start,from,target,limit,work,0,origin?12:0)
    if(bypass.length<2||check(bypass[0],work)){
      if(work.left<0)last.reason='Clearance unverified · adjust speed or orbit'
      return last
    }
    const safe=bypass[0]
    prefix.push(safe)
    start=safe.start+safe.total
    from={position:new V().fromArray(safe.to),velocity:new V().fromArray(safe.v1)}
    goal=bypass.at(-1)!.start+bypass.at(-1)!.total
  }
  return last
}
