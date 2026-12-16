import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Vector3 as V} from 'three'
import {Flight,light,center} from '../src/flight.ts'
import {driveState} from '../src/driveState.ts'
import {active,ids,inFrame,epoch} from '../src/system.ts'
import {readPreview} from '../src/packages/archive.ts'
import {compileSystem} from '../src/universe/registry.ts'
import catalogue from '../src/catalogue.json' with {type:'json'}

const time=Date.UTC(2026,11,16)/1000-epoch
const sample=(f,input=new V(),boost=false,setting=1,load=0)=>driveState(f,input,boost,setting,load)

test('An interplanetary burn peaks mid-ramp, coasts at light speed and uses reverse thrust on arrival',()=>{
  const f=new Flight(time)
  const p=f.plan(5,light)
  assert(f.engage(p))
  const leg=p.legs.find(l=>l.flat>30)
  assert.equal(sample(f).mode,'Aligning')
  const at=t=>{f.step(t-f.t);return sample(f)}
  const start=at(leg.start+.01*leg.up)
  const burn=at(leg.start+leg.up*.5)
  assert.equal(burn.mode,'Accelerating')
  assert(burn.power>.95&&burn.power>start.power*2)
  const cruise=at(leg.start+leg.up+leg.flat*.5)
  assert.equal(cruise.mode,'Cruise')
  assert(f.velocity.length()>.99*light&&cruise.power<.2)
  const braking=at(leg.start+leg.total-.5*leg.down)
  assert(braking.reverse&&braking.power>.7)
  const saved=new Flight(time)
  assert(saved.restore(JSON.parse(JSON.stringify(f.save())),0))
  assert.deepEqual(sample(saved),braking)
  const idle=at(p.destination.start+1)
  assert.equal(idle.mode,'In orbit')
  assert(idle.power<cruise.power&&!idle.reverse)
})

test('Earthrise samples its individual turns and braking ramps and leaves the course unchanged',()=>{
  const f=new Flight(time),p=f.plan(1,light,'low','earthrise')
  assert(f.engage(p))
  const before=JSON.stringify(p)
  const modes=new Set()
  for(const leg of p.legs){
    for(const t of [leg.start+leg.up/2,leg.start+leg.total-leg.down/2]){
      f.step(t-f.t)
      const state=sample(f)
      modes.add(state.mode)
      assert.equal(state.reverse,state.mode==='Braking')
    }
  }
  for(const mode of ['Accelerating','Turning','Braking'])assert(modes.has(mode))
  assert.equal(JSON.stringify(f.trip),before)
})

test('Manual translation, drift, boost and safety override use distinct drive states',()=>{
  const f=new Flight(time)
  f.takeOver()
  const ahead=new V(0,0,-1)
  assert(sample(f,ahead).power<sample(f,ahead,true).power)
  assert(sample(f,ahead,false,.1).power<sample(f,ahead,false,100).power)
  assert(sample(f,ahead.clone().negate()).reverse)
  assert.equal(sample(f,new V(1,0,0)).lateral.x,1)
  const diagonal=sample(f,new V(-1,0,1))
  assert(diagonal.reverse&&diagonal.lateral.x===-1)
  assert.equal(sample(f).mode,'Stabilizing')
  f.brake()
  assert(sample(f).reverse)
  f.takeOver()
  f.assist=false
  f.velocity.copy(center(0,f.t)).sub(f.position).setLength(light)
  assert.equal(sample(f).power,0)
  f.step(.1)
  const stop=sample(f,ahead,true)
  assert.equal(stop.mode,'Safety brake')
  assert(stop.reverse&&stop.power===1)
})

test('Each system has bounded drive feedback on its planned journeys',async t=>{
  let routes=0
  function check(){
    const f=new Flight(time)
    for(const i of ids){
      if(i===active.home)continue
      const p=f.plan(i,light)
      if(!p.valid)continue
      const ship=new Flight(time)
      assert(ship.engage(p))
      for(const l of p.legs){
        for(const at of [l.start,l.start+l.up/2,l.start+l.total-l.down/2]){
          ship.step(Math.max(0,at-ship.t))
          const {mode,power}=sample(ship)
          assert.ok(mode&&power>=0&&power<=1)
        }
      }
      routes++
    }
  }
  check()
  for(const row of catalogue){
    const archive=new Blob([await readFile(new URL('../public/worlds/'+row.file,import.meta.url))])
    const data={...await readPreview(archive),channel:'gallery'}
    const model=compileSystem(data.world)
    try{inFrame({data,model},check)}finally{model.dispose()}
  }
  t.diagnostic(routes+' transfers across '+(catalogue.length+1)+' systems')
  assert(routes>50)
})
