import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3 as V} from 'three'
import {Flight,bodies,light} from '../src/flight.ts'
import {center,ids,levels,motion} from '../src/system.ts'
import {clear,stateOnTrip,levelFor} from '../src/navigation.ts'
const t=29894800
const radius=(i,band)=>bodies[i].radius+bodies[i].heights[band]
const plane=o=>new V().fromArray(o.radial).cross(new V().fromArray(o.tangent)).normalize()
function check(f,p){
  assert.ok(p.valid&&clear(p),p.reason+' on route to '+bodies[p.body].name)
  assert.ok(p.peak<=p.limit)
  for(const leg of p.legs){
    for(let j=0;j<=96;j++){
      const now=leg.start+leg.total*(.5-.5*Math.cos(j/96*Math.PI))
      const state=stateOnTrip(p,now)
      assert.ok(state.velocity.length()<=p.limit+.0001,'ceiling exceeded by '+(state.velocity.length()-p.limit)+' near '+p.body)
      for(const i of ids)assert.ok(state.position.distanceTo(center(i,now))>bodies[i].guard)
    }
  }
  assert.ok(f.engage(p))
  f.step(p.total*.38)
  assert.ok(f.restore(JSON.parse(JSON.stringify(f.save())),p.total*.62+.02))
  assert.equal(f.anchor?.body,p.body)
  assert.ok(Math.abs(f.anchor.radius-p.destination.radius)<.0001)
}
test('all arrival choices are safe, speed limited, restorable orbits',()=>{
  for(const i of ids)for(const band of levels)for(const speed of [light,.001*light]){
    const f=new Flight(t)
    if(!i)check(f,f.plan(1,speed))
    const p=f.plan(i,speed,band)
    assert.equal(p.destination.radius,radius(i,band))
    assert.equal(levelFor(p.destination),band)
    check(f,p)
    const r=f.anchor.radius
    f.step(72000)
    const b=bodies[i]
    assert.ok(Math.abs(f.altitude-(r-b.radius))<.0001)
    assert.ok(Math.abs(f.velocity.distanceTo(motion(i,f.t))-Math.sqrt(b.mu/r))<.00001)
  }
})
test('changing height preserves the plane, direction of travel and orbital velocity after capture',()=>{
  for(const i of ids){
    const f=new Flight(t)
    if(i)check(f,f.plan(i,light))
    const axis=plane(f.anchor)
    for(const band of ['low','high','standard','high','low','standard']){
      const selected=f.plan(i,light,band)
      f.step(.03)
      assert.ok(f.engage(selected))
      assert.equal(levelFor(f.trip.destination),band)
      assert.ok(f.remaining>=11.99)
      f.step(f.remaining)
      assert.equal(f.anchor?.radius,radius(i,band))
      assert.ok(plane(f.anchor).dot(axis)>.99999)
      assert.ok(!f.plan(i,light,band).valid)
    }
  }
})
