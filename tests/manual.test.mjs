import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3 as V} from 'three'
import {Flight,bodies,center,light} from '../src/flight.ts'
import {motion,ids,au} from '../src/system.ts'
import {closest} from '../src/navigation.ts'

const t=29873117
function arrive(i){
  const f=new Flight(t)
  if(i){
    assert.ok(f.engage(f.plan(i,light)))
    f.step(f.remaining)
  }
  assert.equal(f.anchor?.body,i)
  return f
}

test('manual release settles into a stable circular orbit around every body',()=>{
  for(const i of ids){
    const f=arrive(i)
    const forward=f.velocity.clone().sub(motion(i,f.t)).setLength(1)
    f.step(1,forward)
    for(let n=0;n<11;n++)f.step(.5)
    assert.equal(f.anchor?.body,i,bodies[i].name)
    const r=f.altitude
    f.step(86400)
    assert.ok(Math.abs(f.altitude-r)<.00001)
  }
})

test('drift retains momentum, applies gravity, and brake/assist arrest an offset',()=>{
  const f=new Flight(t)
  const pos=f.position.clone(),initial=f.velocity.clone()
  f.takeOver();f.assist=false
  for(let n=0;n<60;n++)f.step(1/60)
  assert.ok(f.velocity.clone().sub(initial).dot(pos.normalize())<-.008)
  f.step(1,f.position.clone().normalize())
  f.step(.25)
  assert.ok(f.velocity.distanceTo(f.circular())>.61)
  f.step(1,new V(),true)
  assert.ok(f.velocity.distanceTo(f.circular())<.02)
  assert.equal(f.phase,'Drift')
})

test('unassisted high-speed braking guards all bodies and the whole Saturn ring plane',()=>{
  for(const i of ids)for(const distance of [bodies[i].guard+5,bodies[i].guard+90000]){
    const f=arrive(i)
    f.takeOver();f.assist=false
    const radial=new V(1,0,0)
    f.position.copy(center(i,t)).addScaledVector(radial,distance);f.t=t
    // Aim at the moving centre. A geocentric -X ray misses a body
    // Bennu's size by kilometres in the 90,000 km case.
    f.velocity.copy(center(i,t+distance/light)).sub(f.position).setLength(light)
    let heard=false
    for(let n=0;n<120;n++){
      const start=f.position.clone().sub(center(i,f.t))
      f.step(.1)
      const end=f.position.clone().sub(center(i,f.t))
      assert.ok(closest(start,end).length()>=bodies[i].guard,'swept path '+i)
      assert.ok(f.velocity.length()<=light+1e-6)
      heard ||= f.phase==='Safety brake'
    }
    assert.ok(heard)
    if(f.altitude<bodies[i].radius*6)assert.ok(f.velocity.distanceTo(f.circular())<.004,i+' residual '+f.velocity.distanceTo(f.circular()))
  }
})

test('a held inward command cannot burn through the safety margin',()=>{
  const f=new Flight(t);f.assist=false
  for(let n=0;n<1100;n++){
    f.step(1/60,f.position.clone().setLength(-light))
    assert.ok(f.altitude>134.999)
  }
  const h=f.altitude
  f.step(1,f.position.clone().setLength(75))
  assert.ok(f.altitude>h)
})

test('manual drift and emergency event match across 15, 30, 48, 60, 90, 120, 144 and 240 Hz',()=>{
  let prior
  for(const rate of [15,30,48,60,90,120,144,240]){
    const f=new Flight(t)
    f.assist=false
    for(let n=0;n<rate*10;n++)f.step(1/rate,new V(2,1.2,5))
    for(let n=0;n<rate*30;n++)f.step(1/rate)
    assert.ok(Math.abs(f.t-t-40)<1e-7)
    if(prior){
      assert.ok(f.position.distanceTo(prior.position)<.001)
      assert.ok(f.velocity.distanceTo(prior.velocity)<.00001)
    }
    prior=f
  }
})

test('after a break a manual save keeps body-local position and velocity with no repeated input',()=>{
  const f=arrive(7);f.assist=false
  f.step(1,new V(1,2,3))
  const local=f.position.clone().sub(center(7,f.t)),speed=f.velocity.clone().sub(motion(7,f.t))
  const other=new Flight(t)
  for(const gap of [.125,5,600,86400]){
    assert.ok(other.restore(f.save(),gap))
    assert.ok(other.position.clone().sub(center(7,other.t)).distanceTo(local)<.00001)
    assert.ok(other.velocity.clone().sub(motion(7,other.t)).distanceTo(speed)<.00001)
    assert.equal(other.phase,'Drift')
  }
})

test('unbounded departure beyond Neptune at the speed limit',()=>{
  const f=new Flight(t)
  f.assist=false;f.takeOver()
  f.position.set(0,90*au,0);f.velocity.set(0,light,0)
  for(let n=0;n<60;n++){
    f.step(1,new V(0,light,0))
    assert.ok(f.velocity.length()<=light+1e-5)
  }
  assert.ok(f.position.y>90*au+59.99*light)
  assert.equal(f.phase,'Drift')
  const p=f.plan(0,light)
  assert.ok(f.engage(p))
  f.step(p.total+1)
  assert.equal(f.anchor.body,0)
})

test('a single brake command persists to a controlled stop after a lightspeed takeover',()=>{
  for(const drift of [true,false]){
    const f=arrive(0)
    assert.ok(f.engage(f.plan(7,light)))
    f.step(300)
    assert.ok(Math.abs(f.velocity.length()-light)<.0001)
    f.takeOver();f.assist=!drift
    f.brake()
    f.step(1.75)
    assert.equal(f.phase,'Braking')
    assert.ok(f.velocity.length()>100000)
    const saved=f.save(),other=new Flight(t)
    assert.ok(other.restore(saved,90))
    assert.ok(other.stopping)
    let prev=other.velocity.length()
    for(let n=0;n<130&&other.stopping;n++){
      other.step(.1)
      assert.ok(other.velocity.length()<=prev+.00001)
      prev=other.velocity.length()
    }
    assert.ok(prev<.0001)
    assert.equal(other.phase,drift?'Drift':'Assisted')
    assert.equal(other.stopping,false)
    assert.ok(other.restore(saved,0))
    other.step(.1,new V(0,1,0))
    assert.equal(other.stopping,false)
  }
})

test('a brake in orbit removes relative thrust without nullifying orbital velocity',()=>{
  for(const i of ids){
    const f=arrive(i)
    f.step(.4,f.position.clone().sub(center(i,f.t)).setLength(3))
    f.brake()
    for(let k=0;k<90&&f.stopping;k++)f.step(.1)
    assert.equal(f.anchor?.body,i)
    assert.equal(f.stopping,false)
    const orbitalSpeed=Math.sqrt(bodies[i].mu/f.anchor.radius)
    assert.ok(Math.abs(f.velocity.distanceTo(motion(i,f.t))-orbitalSpeed)<orbitalSpeed*1e-6)
    assert.ok(f.velocity.distanceTo(f.circular())<.000001)
  }
})

test('brake cannot be injected into a scheduled orbit and earlier version 2 saves load',()=>{
  const f=arrive(0)
  const data=f.save()
  assert.equal(f.restore({...data,stopping:true},0),false)
  delete data.stopping
  assert.equal(f.restore(data,0),true)
  assert.equal(f.stopping,false)
  f.brake()
  assert.ok(f.engage(f.plan(7,light)))
  f.step(360)
  const trip=f.plan(1,light*.01)
  assert.ok(f.engage(trip))
  assert.equal(f.phase,'Redirecting')
  assert.equal(f.stopping,false)
})

test('Manual thrust enforces c even for oblique components and a legacy last-bit excess',()=>{
  const f=new Flight(t)
  f.takeOver()
  f.position.set(10*au,-5*au,40*au)
  f.velocity.set(296905.4600948471,-13263.076893028634,-39328.824427874315)
  const old=f.save()
  assert.ok(f.restore(old,0))
  assert.ok(f.velocity.length()<=light)
  const invalid={...old,velocity:[0,light+.0001,0]}
  assert.ok(!f.restore(invalid,0))
  for(const assist of [false,true]){
    f.assist=assist
    for(let i=1;i<=128;i++){
      const thrust=new V(Math.sin(i),.61,Math.cos(i*3.52)).setLength(light)
      f.velocity.copy(thrust)
      f.step(1/60,thrust)
      assert.ok(f.velocity.length()<=light)
      assert.ok(Math.hypot(...f.velocity.toArray())<=light)
    }
  }
})
