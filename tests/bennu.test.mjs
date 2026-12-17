import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {Vector3 as V} from 'three'
import {Flight,light} from '../src/flight.ts'
import {bodies,bodyIndex,helio,velocity,motion,center,basis,ephemerisLabel} from '../src/system.ts'

const i=bodyIndex('sol.bennu'),b=bodies[i],t=30175130.816534042

test('Bennu follows a separate off-grid JPL Horizons observation and the v17 spin pole',()=>{
  // 2026-Dec-16 06:00 TDB, geometric state from Sun centre, ECLIPJ2000,
  // rotated into the simulation frame. This epoch is between table entries.
  const p=new V(4.281613426452462e7,-2.003583596962033e7,1.882205193168097e8)
  const v=new V(22.53652672340833,.8098621276623517,-8.440696465386152)
  assert.ok(helio(i,t).distanceTo(p)<.00005)
  assert.ok(velocity(i,t).distanceTo(v)<1e-7)
  const orientation=basis(i,t)
  assert.ok(orientation.pole.dot(p.cross(v).normalize())<-.98)
  const turn=orientation.quaternion.angleTo(basis(i,t+600).quaternion)
  assert.ok(Math.abs(2*Math.PI*600/turn/3600-4.2961)<.0002)
  assert.match(ephemerisLabel(t),/Horizons/)
  assert.match(ephemerisLabel(t+20*365.25*86400),/estimated/)
})

for(const asset of ['surface','ola'])test('OLA '+asset+' retains the measured scale, equatorial ridge and clearance',()=>{
  const bytes=gunzipSync(readFileSync(new URL('../public/maps/bennu/'+asset+'.bin.gz',import.meta.url)))
  const n=bytes.readUInt32LE(),count=bytes.readUInt32LE(4)
  assert.equal(bytes.length,8+count*4+n*6)
  assert.ok(count>600000*3)
  const p=new Int16Array(bytes.buffer,bytes.byteOffset+8+count*4,3*n)
  const indices=new Uint32Array(bytes.buffer,bytes.byteOffset+8,count)
  if(asset==='ola'){
    assert.equal(n,1683079)
    assert.equal(count,3366134*3)
    for(let j=1;j<indices.length;j++)indices[j]+=indices[j-1]
    for(let j=3;j<p.length;j++)p[j]+=p[j-3]
  }
  const lo=new V(Infinity,Infinity,Infinity),hi=lo.clone().negate(),point=new V()
  let extent=0
  for(let j=0;j<n;j++){
    point.fromArray(p,j*3).multiplyScalar(.01)
    lo.min(point);hi.max(point)
    extent=Math.max(extent,point.length())
  }
  assert.ok(hi.sub(lo).distanceTo(new V(566.588,499.267,545.278))<1)
  assert.ok(Math.abs(extent-290.36)<.1&&b.guard*1000-extent>25)
  const a=new V(),c=new V(),d=new V()
  let volume=0
  for(let j=0;j<count;j+=3){
    a.fromArray(p,indices[j]*3)
    c.fromArray(p,indices[j+1]*3)
    d.fromArray(p,indices[j+2]*3)
    volume+=a.dot(c.cross(d))/6
  }
  assert.ok(Math.abs(Math.cbrt(volume*3/(4*Math.PI))/1e5-b.radius)<.0001)
})

test('Final approach, held inward thrust, safety brake and withdrawal remain in the frame of Bennu',()=>{
  const f=new Flight(t)
  const trip=f.plan(i,light,'low')
  assert.ok(f.engage(trip))
  f.step(trip.total-24)
  const range=()=>f.position.distanceTo(center(i,f.t))
  assert.ok(Math.abs(range()-2.8)<.00001)
  assert.ok(f.velocity.distanceTo(motion(i,f.t))<.00001)
  for(let j=0;j<240;j++){
    f.step(.1)
    assert.ok(range()>=b.guard+.02)
  }
  assert.equal(f.anchor?.body,i)
  assert.ok(Math.abs(f.altitude-.110)<1e-6)
  const command=power=>center(i,f.t).sub(f.position).normalize().multiplyScalar(power)
  let brake=false
  for(let j=0;j<100;j++){
    const before=range()
    f.step(.1,command(.01))
    brake||=f.phase==='Safety brake'
    assert.ok(range()>=b.guard+.02&&Math.abs(range()-before)<.0011)
  }
  assert.ok(brake)
  const closest=range()
  f.step(3,command(-.01))
  assert.ok(range()>closest+.02)
  f.brake()
  f.step(4)
  assert.equal(f.anchor?.body,i)
  assert.ok(f.engage(f.plan(0,light)))
})

test('Saved flights retain the original Sol slots and reject missing or reassigned identifiers',()=>{
  for(const body of [bodyIndex('sol.mars'),i]){
    const f=new Flight(t)
    assert.ok(f.engage(f.plan(body,light)))
    f.step(12)
    const original=f.save(),loaded=new Flight(t)
    assert.ok(loaded.restore(original,1))
    assert.equal(loaded.trip?.body,body)
    original.bodyIds.pop()
    assert.equal(loaded.restore(original,1),body!==i)
    original.bodyIds[0]='sol.bennu'
    assert.equal(loaded.restore(original,1),false)
  }
})
