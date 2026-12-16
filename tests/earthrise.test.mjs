import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Flight,light} from '../src/flight.ts'
import {epoch,center,bodies} from '../src/system.ts'
import {initialPose} from '../src/attitude.ts'
import {departureCourse} from '../src/departure.ts'
import {approachAttitude,orbitalAttitude} from '../src/orbitalAttitude.ts'
import {earthLimb,visualAngle} from '../src/pointing.ts'
import {clear,earthriseApproach,lunarStage,stateOnTrip} from '../src/navigation.ts'

const start=Date.UTC(2026,11,16,10,53)/1000-epoch
const deg=Math.PI/180
test('First flight holds the opening frame, aligns once and settles before Earthrise',()=>{
  for(const day of [0,4,8,13,19,22,27,31]){
    const t=start+86400*day
    const f=new Flight(t),trip=f.plan(1,light,'low','earthrise')
    const pose=initialPose(t).rotation
    const d=departureCourse(trip,pose)
    assert.ok(f.engage(trip))
    assert.ok(d.rotation(t+7,1).angleTo(pose)<1e-6)
    const sample=d.sample(t+2,0)
    assert.equal(sample.bank,0)
    assert.equal(sample.puff,0)
    let prev=pose.clone(),lastEarth
    const rate=20
    for(let i=1;i<=rate*(trip.total+3);i++){
      const now=t+i/rate,remaining=trip.destination.start-now
      const {position}=stateOnTrip(trip,now)
      const aim=remaining>0?d.rotation(now,1)??approachAttitude(trip,position,now,'Horizon',1):
        orbitalAttitude(trip.destination,now,'Horizon',true,1).rotation
      const turn=aim.angleTo(prev)*rate/deg
      assert.ok(turn<(i<=rate*10?1.7:remaining<24?1.5:5),day+' day, '+i/rate+'s, '+turn+' deg/s')
      prev.copy(aim)
      // A calm camera alone cannot prevent a close flyby racing across
      // the glass. Check the apparent motion of Earth through the climb.
      if(i<=rate*36){
        const earth=position.clone().negate().applyQuaternion(aim.clone().invert())
        if(lastEarth)assert.ok(earth.angleTo(lastEarth)*rate<8*deg)
        lastEarth=earth
      }
    }
  }
})
test('A real occultation ends with a slow, centered reveal above the moving lunar limb',()=>{
  for(let day=0;day<32;day++){
    const t=start+day*86400
    const p=new Flight(t).plan(1,light,'low','earthrise')
    assert.ok(p.valid&&clear(p))
    const end=p.destination.start
    assert.ok(end-earthriseApproach(p)>=80)
    assert.equal(lunarStage(p,end-42),'Far side')
    assert.equal(lunarStage(p,end-15),'Earthrise')
    const before=stateOnTrip(p,end-16).position
    assert.ok(earthLimb(before,1,end-16)<0)
    let first,full
    for(let i=150;i>=0;i--){
      const now=end-i/10,{position}=stateOnTrip(p,now)
      const edge=earthLimb(position,1,now)
      if(edge>0){
        first??=now
        if(edge>2*visualAngle(0,position.length()))full??=now
        const rotation=approachAttitude(p,position,now,'Horizon',1)
        const local=position.negate().applyQuaternion(rotation.invert())
        assert.ok(local.z<0&&Math.abs(local.x/local.z)<.01&&local.y/-local.z>.18)
      }
    }
    assert.ok(full-first>=6&&end-full>4)
  }
})
test('The scenic route honors slower speed limits and a save during the far-side arc',()=>{
  for(const ratio of [.001,.005,.01,.1,1]){
    const f=new Flight(start)
    const p=f.plan(1,light*ratio,'low','earthrise')
    assert.ok(p.valid&&f.engage(p)&&clear(p))
    const gate=earthriseApproach(p)
    for(const leg of p.legs){
      for(const v of [leg.v0,leg.v1,leg.cruise])assert.ok(new Vector3(...v).length()<=p.limit+.00001)
    }
    f.step((gate+p.destination.start)/2-start)
    const restored=new Flight(start)
    assert.ok(restored.restore(JSON.parse(JSON.stringify(f.save())),0))
    assert.equal(earthriseApproach(restored.trip),gate)
    assert.ok(f.position.distanceTo(restored.position)<1e-5)
    restored.step(restored.remaining+.01)
    assert.equal(restored.anchor.pass,'earthrise')
    assert.ok(Math.abs(restored.position.distanceTo(center(1,restored.t))-bodies[1].radius-180)<.001)
  }
  const f=new Flight(start)
  assert.equal(earthriseApproach(f.plan(1,light,'low')),undefined)
  assert.equal(earthriseApproach(f.plan(1,light,'standard','earthrise')),undefined)
})
