import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3 as V} from 'three'
import {HelioState,RotateState,Rotation_EQJ_ECL,KM_PER_AU} from 'astronomy-engine'
import {Flight,light,profile,bodies,center} from '../src/flight.ts'
import {basis,epoch,helio,ids,motion,utc,previousFrame} from '../src/system.ts'
import {clear,closest,stateOnTrip,stateInOrbit} from '../src/navigation.ts'

const t=Date.UTC(2026,11,13,3,5,22)/1000-epoch
const clone=x=>JSON.parse(JSON.stringify(x))
const near=(x,y,e=1e-5)=>assert.ok(Math.abs(x-y)<e,x+' ≠ '+y)
const same=(a,b,epsilon=.0001)=>near(a.distanceTo(b),0,epsilon)
function arrive(i){
  const f=new Flight(t)
  if(i!==0){
    const p=f.plan(i,light)
    assert.ok(f.engage(p))
    f.step(p.total+.003)
  }
  assert.equal(f.anchor?.body,i)
  return f
}

test('UTC epoch, ecliptic conversion, withheld interpolation samples and axial rotation',()=>{
  assert.equal(utc(0).toISOString(),'2026-01-01T00:00:00.000Z')
  const rotation=Rotation_EQJ_ECL()
  for(const time of [t,t+37.512,t+2223,t+7e6,-173.5]){
    for(const i of ids){
      // Astronomy Engine covers only the original survey. Bennu has
      // independent Horizons checkpoints in bennu.test.mjs.
      if(bodies[i].id!=='sol.bennu'){
        const d=RotateState(rotation,HelioState(bodies[i].name,utc(time)))
        const actual=new V(d.x,d.z,-d.y).multiplyScalar(KM_PER_AU)
        same(actual,previousFrame(()=>helio(i,time)),.12)
      }
      same(center(i,time),helio(i,time).sub(helio(0,time)),.000001)
      near(basis(i,time).quaternion.length(),1,1e-6)
    }
    const nearSide=center(1,time).negate().normalize().applyQuaternion(basis(1,time).quaternion.invert())
    assert.ok(nearSide.x>.96)
  }
  const noon=Date.UTC(2026,11,13,12)/1000-epoch
  const local=center(2,noon).normalize().applyQuaternion(basis(0,noon).quaternion.invert())
  assert.ok(local.x>.88&&Math.abs(local.z)<.09&&local.y<0)
})

test('short profile sets a peak, long profile accelerates for 30 s and brakes for 300 s',()=>{
  const long=profile(1.3e9,light),short=profile(384400,light)
  near(long.up,30);near(long.down,300);near(long.peak,light)
  assert.ok(short.peak<light*.15&&short.down<30&&short.total<31)
  for(const p of [short,long])near(p.up+p.flat+p.down,p.total)
  const f=new Flight(t),p=f.plan(7,light)
  near(p.down,300)
  assert.ok(f.engage(p))
  f.step(p.total-300.1)
  assert.equal(f.phase,'Cruise')
  near(f.velocity.length(),light)
  f.step(.15);assert.equal(f.phase,'Braking')
  f.step(298);assert.ok(f.velocity.length()<100)
  f.step(f.remaining);assert.equal(f.phase,'Orbit')
})

test('all destinations and extremes of the slider engage, are continuous, speed limited and keep out of every protected region',()=>{
  for(const i of ids){
    const f=arrive(i===0?1:0)
    for(const speed of [light,.1*light,.001*light]){
      const plan=f.plan(i,speed)
      assert.ok(plan.valid&&clear(plan),bodies[i].name)
      const copy=new Flight(t)
      assert.ok(copy.restore(f.save(),0)&&copy.engage(plan))
      same(copy.velocity,f.velocity)
      for(const leg of plan.legs){
        for(const boundary of [leg.start,leg.start+leg.up,leg.start+leg.up+leg.flat,leg.start+leg.total]){
          const u=stateOnTrip(plan,Math.max(plan.start,boundary-.00001))
          const v=stateOnTrip(plan,boundary+.00001)
          assert.ok(u.position.distanceTo(v.position)<=.0000201*light)
          assert.ok(u.velocity.distanceTo(v.velocity)<.5)
        }
        for(let n=0;n<=180;n++){
          const time=leg.start+leg.total*(.5-.5*Math.cos(Math.PI*n/180))
          const sample=stateOnTrip(plan,time)
          assert.ok(sample.velocity.length()<=speed+.0001)
          for(const b of ids)assert.ok(sample.position.distanceTo(center(b,time))>=bodies[b].guard)
        }
      }
      copy.step(plan.total)
      assert.equal(copy.anchor.body,i)
      const start=copy.save()
      const r=copy.anchor.radius
      for(const dt of [1,60,3600,86400,604800,365*86400]){
        const orbit=stateInOrbit(copy.anchor,start.t+dt)
        near(orbit.position.distanceTo(center(i,start.t+dt)),r,.00001)
        near(orbit.velocity.sub(motion(i,start.t+dt)).length(),Math.sqrt(bodies[i].mu/r))
      }
    }
  }
})

test('swept cruise detects a crossing even with two safe endpoints, including a translating body',()=>{
  for(const body of ids){
    const r=bodies[body].guard
    const start=center(body,t).add(new V(-1.25*r,0,0))
    const total=2.5*r/(.85*light)
    const end=center(body,t+total).add(new V(1.25*r,0,0))
    const v=end.clone().sub(start).divideScalar(total).toArray()
    const segment={from:start.toArray(),to:end.toArray(),v0:v,v1:v,cruise:v,up:0,down:0,flat:total,total,start:t}
    assert.ok(!clear({legs:[segment]}))
  }
})

test('cruise and brake saves, after-arrival recovery, repeated resume and orbit propagation use elapsed time once',()=>{
  const f=new Flight(t)
  const plan=f.plan(7,light)
  assert.ok(f.engage(plan))
  const end=plan.destination.start
  for(const at of [t+3,t+83,end-301,end-223,end-1,end+48,end+78000]){
    const prior=clone(f.save()),gap=at-f.t
    f.step(gap)
    const copy=new Flight(t)
    assert.ok(copy.restore(prior,gap))
    for(let n=0;n<8;n++)assert.ok(copy.restore(clone(copy.save()),0))
    same(f.position,copy.position);same(f.velocity,copy.velocity)
    near(copy.t,at,1e-7)
    assert.equal(f.phase,copy.phase)
  }
})

test('a preview never alters a course, stale plans recompute, high speed takeover and replot are continuous',()=>{
  for(const fraction of [.01,.3,.97,.9999]){
    const f=new Flight(t)
    assert.ok(f.engage(f.plan(7,light)))
    f.step(f.remaining*fraction)
    const before=clone(f.save())
    const preview=f.plan(5,light*.1)
    assert.deepEqual(f.save(),before)
    f.step(.1)
    const pos=f.position.clone(),vel=f.velocity.clone()
    f.takeOver()
    assert.ok(f.engage(preview))
    assert.equal(f.trip.start,f.t)
    same(pos,f.position);same(vel,f.velocity)
    same(stateOnTrip(f.trip,f.t).position,pos)
    same(stateOnTrip(f.trip,f.t).velocity,vel)
    assert.ok(clear(f.trip))
    const copy=new Flight(t)
    assert.ok(copy.restore(clone(f.save()),f.remaining+1))
    assert.equal(copy.anchor.body,5)
  }
})

test('malformed, unsafe and internally inconsistent saves are rejected atomically',()=>{
  const f=new Flight(t)
  const baseline=clone(f.save())
  const other=arrive(1)
  other.engage(other.plan(7,light));other.step(11)
  const mutations=[
    d=>d.version=13,d=>d.velocity[0]=light*2,d=>d.t=NaN,d=>d.weatherT=1e18,d=>d.assist='true',
    d=>d.trip.total+=200,d=>d.trip.body=-1,d=>d.trip.legs=[],d=>d.trip.legs[0].start-=1,d=>d.trip.legs[0].flat=-10,
    d=>d.trip.legs[0].to[1]+=5,d=>d.trip.destination.radial[0]=2,d=>d.trip.limit=Infinity,d=>d.position=[0,0,0],
    d=>d.position[1]+=10,d=>d.trip.legs[0].cruise[0]=light+1,d=>d.trip.destination.body=0,d=>d.anchor=baseline.anchor
  ]
  for(const modify of mutations){
    const bad=clone(other.save());modify(bad)
    assert.ok(!f.restore(bad,13),String(modify))
    assert.deepEqual(f.save(),baseline)
  }
  assert.ok(!f.restore(baseline,-.1));assert.ok(!f.restore(baseline,NaN))
  const corrupt=clone(baseline);corrupt.anchor.tangent=corrupt.anchor.radial
  assert.ok(!f.restore(corrupt,0))
})

test('reference ellipsoids and the outer edge of the rendered rings fit inside the guard spheres',()=>{
  for(const body of bodies){
    assert.ok(body.guard>body.equator&&body.equator>=body.pole)
    near(body.figure.x*body.radius,body.equator);near(body.figure.y*body.radius,body.pole)
    assert.ok(body.radius+body.altitude>body.guard)
  }
  assert.ok(bodies[7].radius*2.426<bodies[7].guard)
})

test('Cruise vectors stay inside the exact ceiling after normalization and JSON round trip',()=>{
  let plateaus=0
  for(let k=0;k<64;k++){
    const f=new Flight(29905200+k*15431.45)
    for(let i=2;i<=9;i++){
      const p=clone(f.plan(i,light))
      assert.ok(p.valid)
      for(const leg of p.legs){
        if(leg.flat<=1)continue
        plateaus++
        assert.ok(Math.hypot(...leg.cruise)<=light)
        for(const s of [-1e-8,0,leg.flat*.5,leg.flat,leg.flat+1e-8]){
          const sample=stateOnTrip(p,leg.start+leg.up+s)
          assert.ok(sample.velocity.length()<=light)
          assert.ok(Math.hypot(...sample.velocity.toArray())<=light)
        }
      }
    }
  }
  assert.ok(plateaus>=500)
})

test('A damaged parking frame cannot drift across either radius later in the orbit',()=>{
  for(const body of [0,2,7]){
    const f=new Flight(t)
    const b=bodies[body],original=clone(f.save())
    function record(radius,tangent){
      const anchor={body,start:t,radius,radial:[1,0,0],tangent}
      const {position,velocity}=stateInOrbit(anchor,t)
      return {...clone(original),anchor,position:position.toArray(),velocity:velocity.toArray()}
    }
    const inner=b.guard+.021,outer=b.captureRadius-.021
    // These almost-unit vectors pass a test of the current position alone.
    for(const [radius,tangent] of [[inner,[0,.999991,0]],[inner,[.000009,1,0]],[outer,[0,1.000009,0]]]){
      const data=record(radius,tangent)
      assert.ok(new V().fromArray(data.position).distanceTo(center(body,t))>b.guard)
      assert.equal(f.restore(data,0),false)
      assert.deepEqual(clone(f.save()),original)
    }
    for(const r of [inner,outer]){
      const good=record(r,[0,.6,.8])
      assert.ok(f.restore(good,.5*Math.PI*Math.sqrt(r**3/b.mu)))
      near(f.position.distanceTo(center(body,f.t)),r,.00001)
    }
  }
})
