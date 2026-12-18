import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3 as V} from 'three'
import {Flight,light} from '../src/flight.ts'
import {makeOrbit,stateInOrbit,stateOnTrip} from '../src/navigation.ts'
import {orbitModes,orbitalAttitude,approachAttitude} from '../src/orbitalAttitude.ts'
import {companion,eta} from '../src/companion.ts'
import {duration} from '../src/format.ts'
import {arrivalLevel,basis,bodies,center,epoch,ids,levels,motion} from '../src/system.ts'
import {passes} from '../src/passes.ts'

const t=Date.UTC(2026,11,13,5,20)/1000-epoch
test('Default arrival levels use High everywhere except Earth, explicit and saved orbit heights take priority',()=>{
  const f=new Flight(t)
  assert.equal(arrivalLevel(0),'standard')
  for(const i of ids)if(i!==0)assert.equal(arrivalLevel(i),'high')
  const voice=companion(f)
  assert.equal(voice.reply('Plot a course to the Moon').level,'high')
  assert.equal(voice.reply('Plot a course to Earth').level,'standard')
  assert.equal(voice.reply('Plot a low orbit around the Moon').level,'low')
  assert.equal(voice.reply('Take me to the Moon in a standard orbit').level,'standard')
  assert.equal(eta(f,1,100).detail,duration(f.plan(1,light,'high').total))
  const original=f.plan(1,light,'standard')
  assert.ok(f.engage(original))
  const restored=new Flight(t)
  assert.ok(restored.restore(JSON.parse(JSON.stringify(f.save())),original.total+120))
  assert.equal(restored.anchor.radius,bodies[1].radius+2100)
})
test('Guidance is continuous through every insertion and leaves the committed orbit untouched',()=>{
  const f=new Flight(t)
  for(const body of ids)for(const level of levels)for(const pass of [undefined,...passes[body].map(p=>p.id)]){
    if(!body&&level==='standard'&&!pass)continue
    const p=f.plan(body,light,level,pass)
    assert.ok(p.valid)
    const o=p.destination,old=JSON.stringify(p)
    for(const mode of orbitModes){
      const before=approachAttitude(p,stateOnTrip(p,o.start).position,o.start,mode,1)
      const first=orbitalAttitude(o,o.start,mode,true,1)
      assert.ok(before.angleTo(first.rotation)<1e-6,body+' '+pass+' '+mode)
      assert.equal(first.elevation,0)
      let prev=before
      for(let k=1;k<=240;k++){
        const {rotation}=orbitalAttitude(o,o.start+k/10,mode,true,1)
        assert.ok(Math.abs(rotation.length()-1)<1e-9)
        assert.ok(rotation.angleTo(prev)<.045,'abrupt insertion at '+body+' '+pass+' '+mode)
        prev=rotation
      }
      const settled=orbitalAttitude(o,o.start+24,mode,false,0)
      assert.ok(settled.settled&&prev.angleTo(settled.rotation)<1e-6)
    }
    assert.equal(JSON.stringify(p),old)
  }
})
test('Horizon follows local velocity and projects foreground moving down the windshield',()=>{
  const f=new Flight(t)
  for(const i of [1,0,3,4,5,6,8,9]){
    const o=f.plan(i,light,'low').destination
    const r=bodies[i].radius
    const period=Math.PI*2*Math.sqrt(o.radius**3/bodies[i].mu)
    const sample=dt=>{
      const clock=o.start+dt
      const {position,velocity}=stateInOrbit(o,clock)
      const up=position.sub(center(i,clock)).normalize()
      const along=velocity.sub(motion(i,clock)).normalize()
      const q=orbitalAttitude(o,clock,'Horizon',false,1).rotation
      const nose=new V(0,0,-1).applyQuaternion(q)
      assert.ok(nose.clone().projectOnPlane(up).normalize().dot(along)>.999999)
      const surface=orbitalAttitude(o,clock,'Surface',false,1).rotation
      const view=new V(0,0,-1).applyQuaternion(surface)
      assert.ok(view.dot(up)<nose.dot(up))
      return {up,along,q,nose}
    }
    const start=sample(0)
    for(let j=1;j<=24;j++){
      const next=sample(period*j/24)
      const expected=j<=12?j:24-j
      assert.ok(Math.abs(next.q.angleTo(start.q)-Math.PI*expected/12)<1e-6)
    }
    if(i===1){
      const next=sample(10)
      const a=o.radius*start.up.dot(start.nose)
      const feature=start.up.clone().multiplyScalar(o.radius).addScaledVector(start.nose,-a-Math.sqrt(a*a-o.radius**2+r*r))
      const local=feature.sub(next.up.multiplyScalar(o.radius)).applyQuaternion(next.q.invert())
      assert.ok(local.z<0&&local.y/-local.z<-.018)
    }
  }
})
test('Earthrise remains in the forward glass and the pole crossing has no sudden roll',()=>{
  for(let day=0;day<31;day++){
    const f=new Flight(t+86400*day)
    const p=f.plan(1,light,'low','earthrise'),o=p.destination
    let prev
    for(let k=-600;k<=0;k++){
      const time=o.start+k/60,position=stateOnTrip(p,time).position
      const q=approachAttitude(p,position,time,'Horizon',1)
      if(prev)assert.ok(prev.angleTo(q)<.018,'day '+day+' tick '+k)
      if(k===-132){
        const resume=approachAttitude(structuredClone(p),position,time,'Horizon',1)
        assert.ok(q.angleTo(resume)<1e-6)
      }
      prev=q
    }
    for(const dt of [0,2,5,10,20,40]){
      const now=o.start+dt
      const {rotation}=orbitalAttitude(o,now,'Horizon',true,1)
      const disc=stateInOrbit(o,now).position.negate().applyQuaternion(rotation.invert())
      assert.ok(disc.z<0&&Math.abs(disc.x/disc.z)<.39&&disc.y/-disc.z>.22&&disc.y/-disc.z<.435)
    }
  }
})
test('A polar orbit does not flip at either crossing, even in Observation',()=>{
  const pole=basis(1,t).pole
  const o=makeOrbit(1,t,pole,new V(1,0,0),1917.4)
  const half=Math.PI*Math.sqrt(o.radius**3/bodies[1].mu)
  for(const mode of orbitModes)for(const dt of [half,half*2]){
    const a=orbitalAttitude(o,t+dt-.5,mode,false,1).rotation
    const b=orbitalAttitude(o,t+dt+.5,mode,false,1).rotation
    assert.ok(Math.abs(a.angleTo(b)-Math.PI/half)<1e-7)
  }
})
test('Saturn keeps the broad ring axis across the window after insertion',()=>{
  const o=new Flight(t).plan(7,light,'standard','rings').destination
  for(const mode of orbitModes){
    const now=o.start+33
    const normal=basis(7,now).pole
    const axis=normal.cross(stateInOrbit(o,now).position.sub(center(7,now))).normalize()
    axis.applyQuaternion(orbitalAttitude(o,now,mode,true,1).rotation.invert())
    assert.ok(Math.abs(axis.x)>.93)
  }
})
