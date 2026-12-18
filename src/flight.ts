import {Vector3 as V} from 'three'
import {active,arrivalLevel,session,bodies,center,ids,motion,epoch,previousFrame,type Level} from './system.ts'
import {capVelocity,closest,clear,clearanceTime,firstOrbit,levelFor,light,makeOrbit,orbitalTangent,planFlight,stateInOrbit,stateOnTrip,type Orbit,type Trip} from './navigation.ts'
import {passFor} from './passes.ts'
import {isFlightTime as isTime} from './universe/physics.ts'
export {bodies,center}
export {light,profile} from './navigation.ts'
const stepLength=1/60
const orbitalTolerance=(circular:number)=>Math.min(.0001,.001*circular)
const strong=(n:number)=>Number.isFinite(n)
export const gravity=(p:V,t:number)=>{
  const force=new V()
  for(const j of ids){
    const c=center(j,t),r=c.clone().sub(p),mu=bodies[j].mu
    if(r.lengthSq())force.addScaledVector(r,mu/r.length()**3)
    // Remove the acceleration of the Earth-relative origin, retaining tides.
    if(active.solar&&j!==active.home)force.addScaledVector(c,-mu/c.length()**3)
  }
  return force
}
interface ManualSample{
  t:number
  pos:V
  positionRemainder:V
  vel:V
  emergency:number
  safetyBody:number
  brake:boolean
  assist:boolean
  input:V
}
const triplet=(a:number[])=>Array.isArray(a)&&a.length===3&&a.every(strong)
const asVector=(a:number[])=>new V().fromArray(a)
const close=(a:number,b:number,tolerance=.000002)=>Math.abs(a-b)<=tolerance
export function validOrbit(o:Orbit){
  const b=bodies[o?.body]
  if(!b||!Number.isInteger(o.body)||!isTime(o.start)||!strong(o.radius)||o.radius<=b.guard||o.radius>b.captureRadius+.001||
    (o.pass!==undefined&&!passFor(o.body,o.pass))||!triplet(o.radial)||!triplet(o.tangent))return false
  const x=asVector(o.radial),y=asVector(o.tangent)
  const xx=x.lengthSq(),yy=y.lengthSq(),xy=x.dot(y)
  if(Math.abs(Math.sqrt(xx)-1)>=.00001||Math.abs(Math.sqrt(yy)-1)>=.00001||Math.abs(xy)>=.00001)return false
  // The saved basis can put the ship at a safe point now and inside the
  // guard later. For x cos(a) + y sin(a), the extrema of squared length
  // are the two eigenvalues of its 2 × 2 Gram matrix. Check both, including
  // frames held for departure or to be reached after a restored transfer.
  const mean=.5*(xx+yy),span=Math.hypot(.5*(xx-yy),xy)
  const tolerance=Math.max(.001,8*Number.EPSILON*o.radius)
  return o.radius*Math.sqrt(mean-span)>b.guard&&o.radius*Math.sqrt(mean+span)<=b.captureRadius+tolerance
}
function validTrip(p:Trip,t:number){
  if(!p||p.valid!==true||!validOrbit(p.destination)||p.destination.body!==p.body||!isTime(p.start)||p.start>t||t>p.destination.start||
    ![p.total,p.down,p.up,p.flat,p.distance,p.peak,p.limit].every(x=>strong(x)&&x>=0)||p.peak>p.limit+.00001||p.limit>light||p.limit<1||
    p.total<=0||!close(p.start+p.total,p.destination.start)||!Array.isArray(p.legs)||!p.legs.length||p.legs.length>34)return false
  let end=p.start
  let pos:V|undefined,vel:V|undefined,distance=0,peak=0,flat=0
  if(p.departure!==undefined){
    const o=p.departure
    if(!validOrbit(o)||o.body===p.body||o.start>p.start+.00001)return false
    end+=clearanceTime(o.body)
    const exit=stateInOrbit(o,end)
    pos=exit.position;vel=exit.velocity
  }
  for(const [index,l] of p.legs.entries()){
    if(!close(l.start,end)||![l.total,l.up,l.down,l.flat,l.peak].every(n=>strong(n)&&n>=0)||l.total<=0||
      !close(l.total,l.up+l.down+l.flat)||l.peak>light+.00001||![l.from,l.to,l.v0,l.v1,l.cruise].every(triplet))return false
    const a=asVector(l.from),b=asVector(l.to),v0=asVector(l.v0),v1=asVector(l.v1),v=asVector(l.cruise)
    if(a.length()>1e17||b.length()>1e17||v0.length()>light+.00001||v1.length()>light+.00001||v.length()>p.limit+.00001)return false
    if((pos&&a.distanceTo(pos)>.00001)||(vel&&v0.distanceTo(vel)>.00001))return false
    const redirect=l.down===0
    if(redirect&&(index!==0||v1.lengthSq()!==0||v.lengthSq()!==0||l.flat!==0))return false
    if(!redirect){
      if(l.up<=0||l.down<=0||!close(l.peak,v.length(),.00001))return false
      peak=Math.max(peak,l.peak)
    }
    const expected=a.clone().addScaledVector(v0,l.up/2).addScaledVector(v,l.flat+(l.up+l.down)/2).addScaledVector(v1,l.down/2)
    // Endpoint reconstruction sums up to four terms. Rounding scales
    // with BOTH endpoints. An outward trip can start near zero and end
    // trillions of km away, where one binary64 ulp already exceeds 2 cm.
    if(expected.distanceTo(b)>Math.max(.00002,2e-15*Math.max(a.length(),b.length())))return false
    distance+=a.distanceTo(b)
    flat+=l.flat
    pos=b;vel=v1;end=l.start+l.total
  }
  const target=stateInOrbit(p.destination,p.destination.start)
  if(!active.solar)peak=Math.max(peak,target.velocity.length())
  return close(end,p.destination.start)&&close(peak,p.peak,.00001)&&close(distance,p.distance,.0001)&&close(flat,p.flat)&&
    close(p.up,p.legs[0].up+(p.legs[0].down===0?p.legs[1]?.up:0))&&close(p.down,p.legs.at(-1)!.down)&&
    pos!.distanceTo(target.position)<.001&&vel!.distanceTo(target.velocity)<.0001&&clear(p)
}
export class Flight {
  t:number
  weatherT:number
  position=new V()
  velocity=new V()
  trip:Trip|null=null
  anchor:Orbit|null=null
  assist=true
  stopping=false
  emergency=0
  private safetyBody=-1
  private boundary?:ManualSample
  private timeRemainder=0
  private positionRemainder=new V()
  // During a manual rendezvous match only the velocity of the reference
  // frame. Never steer or translate the ship toward the aperture.
  private referenceVelocity?:(t:number)=>V
  matchFrame(reference?:(t:number)=>V){
    this.boundary=undefined
    this.referenceVelocity=reference
  }
  constructor(t=Date.now()/1000-epoch,orbit=firstOrbit(t)){
    this.t=this.weatherT=t
    this.anchor=orbit
    this.sync()
  }
  private sync(){
    const state=this.anchor?stateInOrbit(this.anchor,this.t):this.trip?stateOnTrip(this.trip,this.t):null
    if(state){this.position.copy(state.position);this.velocity.copy(state.velocity);this.positionRemainder.set(0,0,0)}
  }
  get nearest(){
    if(this.anchor)return this.anchor.body
    let i=active.home,d=Infinity
    for(const j of ids){
      const range=this.position.distanceTo(center(j,this.t))-bodies[j].radius
      if(range<d){i=j;d=range}
    }
    return i
  }
  get altitude(){const i=this.nearest;return this.position.distanceTo(center(i,this.t))-bodies[i].radius}
  plan(body:number,limit:number,level:Level=arrivalLevel(body),pass?:string){
    const p=planFlight(this,body,limit,level,pass)
    if(!pass&&this.anchor?.body===body&&Math.abs(p.destination.radius-this.anchor.radius)<.01){
      p.valid=false;p.reason='Already at this altitude'
    }
    return p
  }
  engage(p:Trip){
    if(this.t!==p.start)p=this.plan(p.body,p.limit,levelFor(p.destination),p.destination.pass)
    if(!validTrip(p,this.t))return false
    const initial=stateOnTrip(p,p.start)
    if(this.position.distanceTo(initial.position)>.0001||this.velocity.distanceTo(initial.velocity)>.00001)return false
    this.boundary=undefined
    this.trip=p;this.anchor=null;this.assist=true;this.stopping=false;this.emergency=0;this.safetyBody=-1
    return true
  }
  get remaining(){return this.trip?Math.max(0,this.trip.destination.start-this.t):0}
  // A route around the far limb may end with a brief extra leg after
  // the main deceleration. Time the one arrival alert against the ETA
  // using the longest braking ramp. Keep each segment's real velocity,
  // controls and phase independent of the alert and the voice service.
  get approaching(){
    if(!this.trip)return false
    const remaining=this.remaining
    return this.trip.legs.some(leg=>remaining<=leg.down)
  }
  get phase(){
    if(this.safetyBody>=0&&this.t<this.emergency)return 'Safety brake'
    const p=this.trip
    if(p){
      if(p.departure&&this.t<p.legs[0].start)return 'Aligning'
      if(this.remaining<=p.down)return 'Braking'
      const leg=p.legs.find(l=>this.t<l.start+l.total)??p.legs.at(-1)!
      if(!leg.down)return 'Redirecting'
      if(this.t<leg.start+leg.up)return this.approaching?'Turning':'Accelerating'
      if(this.t<leg.start+leg.up+leg.flat)return 'Cruise'
      return this.approaching||leg.down>=p.down?'Braking':'Turning'
    }
    return this.anchor?'Orbit':this.stopping?'Braking':this.assist?'Assisted':'Drift'
  }
  takeOver(){this.trip=null;this.anchor=null;this.stopping=false}
  brake(){
    this.takeOver()
    this.stopping=true
  }
  circular(i=this.nearest,pos=this.position,t=this.t,velocity=this.velocity){
    const b=bodies[i],r=pos.clone().sub(center(i,t)),speed=motion(i,t)
    const radius=r.length()
    if(radius>b.captureRadius||!radius)return new V()
    const circular=Math.sqrt(b.mu/radius)
    // A perfectly viable orbit around a small rock can be slower than
    // the usual 0.1 m/s deadband. Retain its sense of motion on braking.
    const tangent=orbitalTangent(r.divideScalar(radius),velocity.clone().sub(speed),orbitalTolerance(circular))
    return tangent.multiplyScalar(circular).add(speed)
  }
  stabilize(){
    const i=this.nearest,b=bodies[i],r=this.position.clone().sub(center(i,this.t))
    if(r.length()<=b.captureRadius&&r.length()>b.guard+.01){
      this.boundary=undefined
      this.anchor=makeOrbit(i,this.t,r,this.circular(i).sub(motion(i,this.t)),r.length())
      this.sync()
    }
  }
  private manual(h:number,input:V,brake:boolean){
    const start=this.position.clone(),t=this.t,i=this.nearest,vel=this.velocity
    // Kick – drift – kick. Target local tangential motion at mid-step, so
    // assistance does not fight the circular acceleration it is preserving.
    capVelocity(vel.addScaledVector(gravity(start,t),h*.5))
    const mid=start.clone().addScaledVector(vel,h*.5)
    const coast=vel.clone(),beforeCommand=vel.clone()
    if(brake||this.assist){
      const desired=this.referenceVelocity?.(t+h*.5)??this.circular(i,mid,t+h*.5,vel)
      if(!brake)capVelocity(desired.add(input))
      const delta=desired.sub(vel)
      const rate=brake?4.5:bodies[i].id==='sol.bennu'&&start.distanceTo(center(i,t))<=bodies[i].captureRadius?3.4:2.2
      const fraction=Math.min(1-Math.exp(-rate*h),h*light/(brake?5:30)/Math.max(1e-8,delta.length()))
      vel.addScaledVector(delta,fraction)
      // Average the exact exponential response instead of advancing the
      // entire frame at its final speed. The saturated section is linear.
      const w=fraction===1-Math.exp(-rate*h)?1-fraction/(rate*h):fraction*.5
      coast.addScaledVector(delta,w)
    }else{
      capVelocity(vel.addScaledVector(input,Math.min(h*.62,h*light/30/Math.max(1e-8,input.length()))))
      coast.lerp(vel,.5)
    }
    capVelocity(vel);capVelocity(coast)
    // Predict the entire possible stopping corridor in each body's frame.
    let danger=-1,soon=Infinity
    for(const j of ids){
      const c=center(j,t),rel=start.clone().sub(c)
      const r=bodies[j].guard,room=rel.length()-r
      const look=h+Math.min(16,.48+(vel.length()+bodies[j].speedBound)/18200)
      if(room>look*(vel.length()+Math.max(120,bodies[j].speedBound))+2)continue
      const drift=vel.clone().sub(motion(j,t))
      const closing=-rel.dot(drift)/rel.length()
      const end=rel.clone().addScaledVector(drift,look)
      const margin=active.solar?(bodies[j].id==='sol.bennu'?.023:2):Math.min(2,r*.06)+.5*bodies[j].accelerationBound*look*look
      if(closing>0&&closest(rel,end).length()<r+margin&&room/closing<soon){danger=j;soon=room/closing}
    }
    if(danger>=0){
      this.safetyBody=danger
      // Leave enough time to scrub residual radial speed even in drift.
      const error=vel.distanceTo(this.circular(danger))
      this.emergency=Math.max(this.emergency,t+Math.max(2,Math.log(Math.max(.00001,error)/.00003)/3))
    }
    if(this.emergency>t+1e-7&&this.safetyBody>=0){
      const j=this.safetyBody
      const safe=this.circular(j)
      // Apply the emergency decelerator before translation, and always leave
      // the pilot a way out of the guard zone via outward thrust.
      const outward=start.clone().sub(center(j,t)).normalize()
      if(input.dot(outward)>0&&!brake)safe.addScaledVector(outward,Math.min(input.dot(outward),Math.max(0,vel.clone().sub(motion(j,t)).dot(outward))))
      else vel.copy(beforeCommand)
      const rate=Math.max(3,2.4/Math.max(h,soon))
      const blend=1-Math.exp(-rate*h)
      capVelocity(coast.copy(vel).lerp(safe,1-blend/(rate*h)))
      capVelocity(vel.lerp(safe,blend))
    }
    // At 2 × 10^12 km an ulp can exceed a small moon's entire local
    // displacement per step. Carry discarded low bits into the next step,
    // just as for time, instead of rounding away a sustained velocity.
    const offset=coast.clone().multiplyScalar(h).sub(this.positionRemainder)
    const next=start.clone().add(offset)
    this.positionRemainder.copy(next).sub(start).sub(offset)
    // Final swept fail-safe, including intentionally impossible injected
    // velocities. Transport the last safe relative position with the body.
    for(const j of ids){
      const a=center(j,t),r=bodies[j].guard
      const curvature=h*h*bodies[j].accelerationBound/8
      if(a.distanceTo(start)>r+h*(coast.length()+Math.max(130,bodies[j].speedBound))+.1)continue
      const b=center(j,t+h),x=start.clone().sub(a),y=next.clone().sub(b)
      if(closest(x,y).length()<r+.02+curvature){
        const buffer=bodies[j].id==='sol.bennu'?.0201:.06
        next.copy(b).add(x.setLength(Math.max(r+buffer,x.length())))
        this.positionRemainder.set(0,0,0)
        vel.copy(this.circular(j));this.safetyBody=j;this.emergency=Math.max(t+2,this.emergency)
      }
    }
    this.t+=h
    this.position.copy(next)
    capVelocity(vel.addScaledVector(gravity(next,this.t),h*.5))
  }
  step(dt:number,input=new V(),brake=false){
    if(!Number.isFinite(dt)||dt<=0)return
    if(input.lengthSq()>0||brake)this.takeOver()
    brake=brake||this.stopping
    // Compensate for adding sub-frame increments to a multi-million second
    // epoch. This prevents a render rate from shifting an event by one step.
    const adjusted=dt-this.timeRemainder,end=this.t+adjusted
    this.timeRemainder=(end-this.t)-adjusted
    if(this.trip&&end>=this.trip.destination.start-1e-8){
      this.anchor=this.trip.destination;this.trip=null
    }
    if(this.anchor||this.trip){this.boundary=undefined;this.t=end;this.sync();return}
    if(dt>5){this.rebase(end);return}
    // Commit whole 60 Hz steps. A fractional sample is evaluated for the
    // exact display time and only committed early when a command changes.
    const b=this.boundary
    if(b&&b.brake===brake&&b.assist===this.assist&&b.input.equals(input)){
      this.t=b.t;this.safetyBody=b.safetyBody;this.emergency=b.emergency
      this.position.copy(b.pos);this.velocity.copy(b.vel)
      this.positionRemainder.copy(b.positionRemainder)
    }
    this.boundary=undefined
    const fixedStart=this.t
    const steps=Math.floor((end-fixedStart)/stepLength+1e-6)
    for(let n=0;n<steps;n++){
      this.manual(stepLength,input,brake)
      this.t=fixedStart+(n+1)*stepLength
    }
    if(end-this.t>1e-8){
      this.boundary={t:this.t,brake,assist:this.assist,input:input.clone(),pos:this.position.clone(),
        positionRemainder:this.positionRemainder.clone(),
        vel:this.velocity.clone(),emergency:this.emergency,safetyBody:this.safetyBody}
      this.manual(end-this.t,input,brake)
    }
    this.t=end
    if(this.referenceVelocity&&this.stopping&&this.velocity.distanceTo(this.referenceVelocity(this.t))<.0001)
      this.stopping=false
    if(!this.referenceVelocity&&(this.assist||this.stopping)&&!input.lengthSq()&&(this.safetyBody<0||this.t>this.emergency)){
      const i=this.nearest,b=bodies[i],target=this.circular(i)
      const radius=this.position.distanceTo(center(i,this.t))
      // Near a planet remove only the extra velocity. Farther out, end a
      // braking command at the local residual imposed by gravity. Releasing
      // the brake in drift mode restores an unpowered trajectory.
      const tolerance=radius>0&&radius<=b.captureRadius?orbitalTolerance(Math.sqrt(b.mu/radius)):
        Math.max(.0001,gravity(this.position,this.t).length()*.26)
      if(this.velocity.distanceTo(target)<tolerance){
        this.stopping=false
        if(this.assist)this.stabilize()
      }
    }
  }
  private rebase(end:number){
    // A suspended manual flight keeps its state in the nearby body's frame.
    // Outside those local frames keep the current system's inertial state.
    this.boundary=undefined
    this.positionRemainder.set(0,0,0)
    const i=this.nearest
    if(this.position.distanceTo(center(i,this.t))<Math.max(bodies[i].radius*30,bodies[i].captureRadius)){
      this.position.sub(center(i,this.t)).add(center(i,end))
      capVelocity(this.velocity.sub(motion(i,this.t)).add(motion(i,end)))
    }
    this.t=end
    // A moving body may now occupy a former deep-space coordinate.
    for(const j of ids){
      const c=center(j,this.t)
      const r=this.position.clone().sub(c)
      if(r.length()<bodies[j].guard+.02){
        if(!r.lengthSq())r.set(1,0,0)
        this.position.copy(c).add(r.setLength(bodies[j].guard+1))
        this.velocity.copy(this.circular(j));this.emergency=this.t+2;this.safetyBody=j
      }
    }
  }
  save(){
    // Each compact index resolves through a stable, qualified identifier.
    // Original Sol readers can still consume the numerical version-2 data.
    return {version:active.solar?2:3,systemId:active.id,bodyIds:bodies.map(b=>b.id),
      ...(session?{packageDigest:session.digest}:{}),ephemeris:active.solar?'de440s':'kepler-1',t:this.t,weatherT:this.weatherT,position:this.position.toArray(),velocity:this.velocity.toArray(),trip:this.trip,anchor:this.anchor,
      assist:this.assist,stopping:this.stopping,emergency:this.emergency,safetyBody:this.safetyBody}
  }
  private upgrade(data:ReturnType<Flight['save']>,elapsed:number){
    const old=new Flight(0)
    // Validate the entire earlier save, including clearance, before moving
    // to the updated frame. Consume elapsed wall time exactly once.
    const reference=previousFrame(()=>{
      if(!old.restore({...data,ephemeris:'de440s'},elapsed))return
      const i=old.nearest
      return {i,center:center(i,old.t),motion:motion(i,old.t)}
    })
    if(!reference)return false
    const {i}=reference
    if(old.anchor)old.sync()
    else{
      // Near a body, keep the local altitude and velocity. Preserve the
      // original Earth-relative state of a distant traveller.
      if(old.position.distanceTo(reference.center)<Math.max(300000,24*bodies[i].radius)){
        old.position.sub(reference.center).add(center(i,old.t))
        capVelocity(old.velocity.sub(reference.motion).add(motion(i,old.t)))
      }
      if(old.trip){
        const {body,limit,destination}=old.trip
        const corrected=old.plan(body,limit,levelFor(destination),destination.pass)
        if(!old.engage(corrected))return false
      }
    }
    return this.restore(old.save(),0)
  }
  restore(data:ReturnType<Flight['save']>,elapsed:number):boolean{
    try{
      if(!data||data.version!==(active.solar?2:3)||data.packageDigest!==session?.digest)return false
      // Only genuine Sol v2 records can omit the identity table. New data
      // binds every index, including departure and the emergency reference.
      if(!active.solar||data.systemId!==undefined||data.bodyIds!==undefined){
        if(data.systemId!==active.id||!Array.isArray(data.bodyIds))return false
        const count=data.bodyIds.length
        // Original Sol tables end at Neptune. Accept only that exact
        // prefix, and only for flights referring to those original slots.
        if(count!==bodies.length&&!(active.solar&&count===10))return false
        if(bodies.some((b,i)=>i<count&&b.id!==data.bodyIds[i])||
          [data.safetyBody,data.anchor?.body,data.trip?.body,data.trip?.departure?.body].some(i=>i!==undefined&&i>=count))return false
      }
      if(active.solar&&data.ephemeris===undefined)return this.upgrade(data,elapsed)
      if(data.ephemeris!==(active.solar?'de440s':'kepler-1')||!isTime(data.t)||!strong(elapsed)||elapsed<0||!isTime(data.t+elapsed)||
        !isTime(data.weatherT??data.t)||data.weatherT>data.t+1||
        !triplet(data.position)||!triplet(data.velocity)||new V().fromArray(data.velocity).length()>light+1e-8||
        typeof data.assist!=='boolean'||data.stopping!==undefined&&typeof data.stopping!=='boolean'||
        !!data.stopping&&!!(data.trip||data.anchor)||!strong(data.emergency)||!Number.isInteger(data.safetyBody)||
        data.safetyBody< -1||data.safetyBody>=bodies.length||!!(data.trip&&data.anchor)||data.emergency>Math.max(0,data.t+8.1)||
        (data.anchor!==null&&(!validOrbit(data.anchor)||data.anchor.start>data.t+.00001))||
        (data.trip!==null&&!validTrip(data.trip,data.t)))return false
      const p=asVector(data.position)
      if(p.length()>1e17||ids.some(i=>p.distanceTo(center(i,data.t))<bodies[i].guard))return false
      const reference=data.anchor?stateInOrbit(data.anchor,data.t):data.trip?stateOnTrip(data.trip,data.t):null
      if(reference&&(p.distanceTo(reference.position)>.001||asVector(data.velocity).distanceTo(reference.velocity)>.00001))return false
      this.timeRemainder=0;this.boundary=undefined;this.t=data.t;this.weatherT=strong(data.weatherT)?data.weatherT:data.t;this.trip=data.trip;this.anchor=data.anchor;this.assist=data.assist
      this.safetyBody=data.safetyBody;this.emergency=data.emergency;this.stopping=!!data.stopping
      this.position.copy(p);this.positionRemainder.set(0,0,0);capVelocity(this.velocity.fromArray(data.velocity))
      this.sync()
      if(this.anchor||this.trip)this.step(elapsed)
      else if(elapsed>0)this.rebase(this.t+elapsed)
      return true
    }catch{return false}
  }
}
