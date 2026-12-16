import type {Flight} from './flight.ts'
import {levelFor,type Orbit,type Trip} from './navigation.ts'
import {epoch} from './universe/physics.ts'

type Timing={ticket:string,due:number,receipt?:string}
type Route={from:Orbit,start:number,limit:number,weatherT:number,destination:Orbit}
type Reply=Route&{now:number,due:number,ticket?:string,receipt?:string}
type Post=(endpoint:string,body:unknown)=>Promise<Reply>

async function post(endpoint:string,body:unknown){
  const res=await fetch('/_flight/'+endpoint,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body),signal:AbortSignal.timeout(3500),credentials:'omit',cache:'no-store',redirect:'error'})
  if(!res.ok){
    if(res.status===403)throw new InvalidTicket()
    throw Error('Timing unavailable')
  }
  const data=await res.json()
  if(!Number.isSafeInteger(data?.now))throw Error('Missing server clock')
  return data
}
class InvalidTicket extends Error {}

// The same clock drives the map, flight, orbit, save and both views.
// Once synchronized, a wall-clock adjustment cannot advance the simulation.
export class FlightClock {
  private offset?:number
  private sample=0
  private synced=false
  private wallGap=Date.now()-performance.now()
  private retry=0
  readonly enabled:boolean
  readonly request:Post
  constructor(enabled:boolean,request:Post=post){this.enabled=enabled;this.request=request}
  get online(){return this.synced}
  now(){return this.offset===undefined?Date.now():this.offset+performance.now()}
  useSavedTime(t:number){
    if(this.offset===undefined)this.offset=(epoch+t)*1000-performance.now()
  }
  observe(now:number){
    this.sample++
    const mono=performance.now()
    this.offset=now-mono
    this.wallGap=Date.now()-mono
    this.synced=true
  }
  async sync(){
    if(!this.enabled)return
    const version=++this.sample
    try{
      const {now}=await this.request('time',{})
      if(version!==this.sample)return
      // A local session begun far in the future must not freeze on reconnect.
      // Keep that session local until the next launch.
      if(version>1&&this.offset===undefined&&now<Date.now()-3000)return
      this.observe(now)
    }catch{/* A missing service never costs the pilot a playable flight. */}
  }
  // performance.now can pause during OS sleep. A discontinuity asks the
  // server for elapsed time. The wall clock itself never supplies the gap.
  checkSleep(){
    if(!this.enabled||this.offset===undefined)return
    const mono=performance.now(),gap=Date.now()-mono
    if(gap-this.wallGap<1500||mono<this.retry)return
    // Leave the gap outstanding on failure so waking offline is recoverable.
    this.retry=mono+30000
    void this.sync()
  }
}

function sameOrbit(a:Orbit,b:Orbit){
  return a.body===b.body&&a.pass===b.pass&&Math.abs(a.start-b.start)<.001&&
    a.radius===b.radius&&a.radial.every((x,i)=>Math.abs(x-b.radial[i])<1e-6)&&
    a.tangent.every((x,i)=>Math.abs(x-b.tangent[i])<1e-6)
}
function matches(route:Route,destination:Orbit,trip?:Trip|null){
  return sameOrbit(destination,route.destination)&&(!trip||
    route.start===trip.start&&route.limit===trip.limit&&(!trip.departure||sameOrbit(trip.departure,route.from)))
}
const token=(s:unknown):s is string=>typeof s==='string'&&s.length<3200&&/^flight1\.[\w-]+\.[\w-]{43}$/.test(s)
export function hasTicket(data:unknown):data is Timing{
  return !!data&&typeof data==='object'&&'ticket' in data&&token(data.ticket)
}

// The browser stores proofs only alongside their flight. Only the Worker
// can issue or authenticate them. Responses from an abandoned leg expire
// locally as soon as control changes, even when fetch finishes much later.
export class RouteTimer {
  private record?:Timing
  private destination?:Orbit
  private busy=false
  private verified=false
  private next=0
  private generation=0
  private clock:FlightClock
  private f:Flight
  private changed:(notice?:string)=>void
  constructor(clock:FlightClock,f:Flight,changed:(notice?:string)=>void){
    this.clock=clock;this.f=f;this.changed=changed
  }
  get save(){return this.record}
  get travelVerified(){return this.verified}
  get status(){
    if(!this.clock.enabled)return ''
    if(this.verified)return 'Travel time verified'
    if(this.busy)return 'Checking travel time'
    if(this.record)return this.f.trip&&this.record.due?'Server timing active':'Travel time unconfirmed'
    return this.f.trip?'Local flight · Time unverified':''
  }
  clear(){
    this.generation++
    this.destination=undefined
    this.record=undefined
    this.busy=this.verified=false
    this.next=0
  }
  async depart(from?:Orbit){
    this.clear()
    const p=this.f.trip
    if(!this.clock.enabled||!p)return
    if(!from||!this.clock.online){
      if(!this.clock.online)void this.clock.sync()
      this.changed('Local flight  ·  Time unverified')
      return
    }
    const version=this.generation
    this.destination=p.destination
    this.busy=true
    const {body,start,limit,destination}=p,weatherT=this.f.weatherT
    try{
      const result=await this.clock.request('depart',{from,start,body,limit,weatherT,
        level:levelFor(destination),pass:destination.pass})
      if(version!==this.generation)return
      if(!token(result.ticket)||!Number.isSafeInteger(result.due)||!matches(result,destination,p)||
        !sameOrbit(from,result.from)||result.weatherT!==weatherT)throw Error('Different route')
      this.record={ticket:result.ticket,due:result.due}
    }catch{/* Continue ordinary flight if departure could not be timed. */}
    if(version!==this.generation)return
    this.busy=false
    this.changed(this.record?undefined:'Local flight  ·  Time unverified')
  }
  restore(saved:unknown){
    this.clear()
    const destination=this.f.trip?.destination??this.f.anchor
    if(!this.clock.enabled||!destination||!hasTicket(saved))return
    this.destination=destination
    // The deadline and any receipt in local storage are hints only. Reopen
    // the signed ticket for this orbit, including on an after-arrival reload.
    this.record={ticket:saved.ticket,due:0}
    if(typeof saved.receipt==='string'&&/^arrival1\.[\w-]{1,3000}\.[\w-]{43}$/.test(saved.receipt))
      this.record.receipt=saved.receipt
    void this.check()
  }
  poll(){
    if(!this.record||this.verified||this.busy||performance.now()<this.next)return
    if(this.record.due&&this.f.trip)return
    if(this.clock.now()>=this.record.due)void this.check()
  }
  reconnect(){
    if(this.record&&!this.verified&&!this.busy)void this.check()
  }
  private async check(){
    const record=this.record,destination=this.destination
    if(!record||!destination)return
    this.busy=true
    const version=this.generation
    const hadReceipt=!!record.receipt
    try{
      const result=await this.clock.request('arrive',{ticket:record.ticket})
      if(version!==this.generation)return
      if(!matches(result,destination,this.f.trip)||result.weatherT!==this.f.weatherT||
        !Number.isSafeInteger(result.due))throw new InvalidTicket()
      this.clock.observe(result.now)
      record.due=result.due
      if(result.receipt&&result.now>=result.due&&this.f.anchor===destination){
        record.receipt=result.receipt
        this.verified=true
      }else{
        delete record.receipt
        // The due check uses server time. A long monotonic delay here
        // would defer verification again after a machine sleep.
        this.next=performance.now()+150
      }
    }catch(error){
      if(version!==this.generation)return
      if(error instanceof InvalidTicket)this.clear()
      else this.next=performance.now()+30000
    }
    this.busy=false
    this.changed(this.verified&&!hadReceipt?'Orbit established  ·  Travel time verified':undefined)
  }
}
