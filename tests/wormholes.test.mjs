import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Quaternion,Vector3 as V} from 'three'
import {active,bindFrame,bodies,center,ids,inFrame,levels,bodyIndex} from '../src/system.ts'
import {Flight,light} from '../src/flight.ts'
import {stateInOrbit} from '../src/navigation.ts'
import {orbitalAttitude} from '../src/orbitalAttitude.ts'
import {chartSpace} from '../src/chartProjection.ts'
import {passes} from '../src/passes.ts'
import {report} from '../src/companion.ts'
import {readPreview} from '../src/packages/archive.ts'
import {compileSystem} from '../src/universe/registry.ts'
import {builtins,savedDestination} from '../src/wormholes/destinations.ts'
import {arrival,placeGate,crossing} from '../src/wormholes/course.ts'
import {matches} from '../src/wormholes/search.ts'
import catalogue from '../src/catalogue.json' with {type:'json'}

const solar={model:active}
const t=349*86400+18563
const forward=new V(0,0,-1)

test('Searching by name or type keeps every object tied to its actual package',()=>{
  const items=builtins(),index=new Map()
  const results=term=>matches(items,index,term).map(({row,object})=>row.id+'.'+(object?.id??''))
  assert.deepEqual(results('black hole').sort(),['corona-noctis.umbra','iridal.calyx'])
  assert.deepEqual(results('Wick').sort(),['iridal.wick','last-tide.wick'])
  assert.deepEqual(results('TRAPPIST-1 g'),['trappist-1.g'])
  assert.deepEqual(results('Earth'),[])
  const installed={source:'installed',id:'local',name:'Aurora'}
  items.push(installed)
  index.set(installed,[{id:'accented',name:'Nácar',type:'rocky'}])
  assert.ok(results('nacar').includes('local.accented'))
  assert.ok(results('planet').includes('local.accented'))
})
async function packageFrame(row){
  const archive=new Blob([await readFile(new URL('../public/worlds/'+row.file,import.meta.url))])
  const data={...await readPreview(archive),channel:'gallery'}
  assert.equal(data.digest,row.digest)
  return {data,model:compileSystem(data.world)}
}

test('A mouth is tied to the undisturbed orbit. Opening, waiting or a near miss never counts as a crossing',()=>{
  const f=new Flight(t)
  const gate=placeGate(f,new Quaternion())
  const initial=gate.position(t).sub(f.position)
  assert.ok(initial.length()>1&&initial.length()<5)
  const p=f.position.clone()
  f.step(75)
  assert.ok(f.position.distanceTo(p)>500)
  assert.ok(gate.position(f.t).sub(f.position).distanceTo(initial)<1e-8)
  const a=gate.normal.clone().negate(),b=gate.normal.clone()
  assert.equal(crossing(gate,a,a),undefined)
  assert.equal(crossing(gate,b,a),undefined)
  const graze=gate.up.clone().cross(gate.normal).setLength(gate.radius-.01)
  assert.equal(crossing(gate,a.clone().add(graze),b.clone().add(graze)).inside,false)
  assert.equal(crossing(gate,a.clone().multiplyScalar(200),b.clone().multiplyScalar(100)).inside,true)
  assert.equal(crossing(gate,a,b).fraction,.5)
  assert.equal(active.id,'sol')
})

test('A local transfer, emergency or unsafe drift cannot be silently turned into a jump',()=>{
  const f=new Flight(t)
  assert.ok(f.engage(f.plan(1,light,'standard')))
  assert.throws(()=>placeGate(f,new Quaternion()),/take over/)
  assert.equal(f.trip.body,1)
  f.brake()
  assert.throws(()=>placeGate(f,new Quaternion()),/braking/)
  f.takeOver()
  f.velocity.add(new V(2,0,0))
  assert.throws(()=>placeGate(f,new Quaternion()),/Brake/)
  assert.throws(()=>arrival({id:'sol.invalid',level:'high'},t,t))
  assert.throws(()=>arrival({id:'sol.moon',level:'typo'},t,t))
  assert.throws(()=>arrival({id:'sol.earth',level:'low',pass:'earthrise'},t,t))
})

test('A stopped ship can depart from deep space without entering a local orbit first',()=>{
  const f=new Flight(t)
  f.takeOver()
  f.position.set(8e8,2e8,-4e8)
  f.velocity.set(0,0,0)
  const gate=placeGate(f,new Quaternion())
  assert.ok(gate.position(t).equals(gate.position(t+10)))
  assert.equal(gate.velocity(t).length(),0)
  f.matchFrame(gate.velocity)
  const start=f.position.clone().sub(gate.position(f.t))
  f.step(1,forward.clone().multiplyScalar(90))
  const finish=f.position.clone().sub(gate.position(f.t))
  assert.ok(finish.length()>gate.distance*5)
  assert.equal(crossing(gate,start,finish).inside,true)
  assert.ok(f.velocity.length()<=light)
  assert.equal(f.trip,null)
})

test('Preflight exceptions restore the source, its avionics and flight. Revision and system boundaries are strict',async()=>{
  const frame=await packageFrame(catalogue[1])
  const f=new Flight(t),original=f.save()
  const iris=inFrame(frame,()=>arrival({id:'iridal.calyx',level:'low'},t,t).save())
  assert.equal(f.restore(iris,0),false)
  assert.deepEqual(f.save(),original)
  assert.throws(()=>inFrame(frame,()=>{
    assert.equal(bodyIndex('iridal.calyx'),iris.anchor.body)
    assert.throws(()=>bodyIndex('sol.earth'))
    assert.equal(new Flight(t).restore(original,0),false)
    assert.equal(new Flight(t).restore({...iris,packageDigest:'0'.repeat(64)},0),false)
    throw Error('cancel')
  }),/cancel/)
  assert.equal(active,solar.model)
  assert.equal(bodyIndex('sol.earth'),0)
  assert.ok(passes[1].some(p=>p.id==='earthrise'))
  assert.equal(savedDestination(JSON.stringify({flight:original})),undefined)
  assert.throws(()=>savedDestination(JSON.stringify({flight:iris,source:'cli'})))
  assert.throws(()=>bindFrame({model:frame.model}))
  assert.equal(active,solar.model)
  assert.deepEqual(savedDestination(JSON.stringify({flight:iris,source:'gallery'})),{
    id:frame.model.id,source:'gallery',digest:frame.data.digest
  })
})

function checkStop(stop){
  const f=arrival(stop,t,t-500),i=f.anchor.body,b=bodies[i]
  const proof=f.save()
  assert.ok(f.position.distanceTo(center(i,t))>b.guard)
  assert.ok(f.velocity.length()<=light)
  assert.equal(proof.bodyIds[i],stop.id)
  assert.equal(f.anchor.pass,stop.pass)
  assert.ok(f.restore(proof,10),stop.id+' save')
  assert.ok(f.position.distanceTo(stateInOrbit(proof.anchor,t+10).position)<1e-7)
  assert.ok(Number.isFinite(chartSpace(f.position,f.t,false).length()))
  assert.match(report(f),new RegExp(b.name.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g,'\\$&'),'i'))
  const attitude=orbitalAttitude(f.anchor,f.t,'Horizon',false,1).rotation
  const g=placeGate(f,attitude)
  const input=forward.clone().applyQuaternion(attitude).multiplyScalar(g.distance/4.6)
  if(input.angleTo(g.normal)>.19)input.copy(g.normal).multiplyScalar(g.distance/4.6)
  f.matchFrame(g.velocity)
  let hit
  for(let k=0;k<62&&!hit;k++){
    const p=f.position.clone().sub(g.position(f.t))
    f.step(.1,input)
    assert.ok(f.velocity.length()<=light)
    assert.ok(g.clear(f.t),stop.id+' blocked')
    hit=crossing(g,p,f.position.clone().sub(g.position(f.t)))
  }
  assert.ok(hit?.inside,stop.id+' '+stop.level+' '+(stop.pass??'')+' '+f.phase+' approach failed')
}

test('Every bundled object, parking level and named pass supports arrival, reload, and a manually flown return',async context=>{
  const failures=[]
  let systems=0,objects=0,stops=0
  function verify(){
    systems++
    for(const i of ids){
      const {id}=bodies[i]
      objects++
      const choices=levels.flatMap(level=>[{id,level},...passes[i].map(({id:pass})=>({id,level,pass}))])
      for(const stop of choices){
        try{checkStop(stop);stops++}
        catch(e){failures.push([id,stop.level,stop.pass,e.message])}
      }
    }
  }
  assert.equal(builtins().length,catalogue.length)
  verify()
  for(const row of catalogue){
    const frame=await packageFrame(row)
    inFrame(frame,verify)
    frame.model.dispose()
  }
  assert.deepEqual(failures,[])
  assert.equal(systems,16)
  assert.equal(objects,75)
  context.diagnostic(stops+' level/pass combinations on '+objects+' objects')
  assert.ok(stops>=360)
})
