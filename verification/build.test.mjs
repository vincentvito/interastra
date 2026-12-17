import test from 'node:test'
import assert from 'node:assert/strict'
import {epoch} from '../src/system.ts'
import {Flight,light} from '../src/flight.ts'
import {bundle} from './build.mjs'

async function load(entry){
  const {code,from,until}=await bundle(import.meta.dirname+'/'+entry,2026)
  // An isolated ES module has no project-relative imports or disk context.
  const module=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))
  return {module,from,until}
}

test('The Worker planner matches the full JPL series across the baked years',async()=>{
  const {module,from,until}=await load('../src/flight.ts')
  assert.equal(from,Date.UTC(2024,0,1)/1000)
  assert.equal(until,Date.UTC(2032,0,1)/1000)
  for(const utc of [from,epoch+30011372.579,until-365*86400]){
    const reference=new Flight(utc-epoch),compact=new module.Flight(utc-epoch)
    for(const body of [1,2,3,4,5,6,7,8,9,10]){
      const speed=body===9?.001*light:light
      const args=[body,speed,'low',body===1?'earthrise':undefined]
      const plan=reference.plan(...args)
      assert.deepEqual(compact.plan(...args),plan)
      if(body===9)assert.ok(plan.valid&&plan.total>100*86400)
    }
  }
  for(const utc of [from-300,until,Date.UTC(2100,0,1)/1000]){
    assert.throws(()=>new module.Flight(utc-epoch),/Outside the verification ephemeris/)
  }
  await assert.rejects(bundle(import.meta.dirname+'/worker.mjs',2050),/build year/)
})

test('The standalone Worker issues tickets matching the full planner',async t=>{
  const {module}=await load('worker.mjs')
  const now=Date.UTC(2026,11,14,9)
  t.mock.method(Date,'now',()=>now)
  const f=new Flight(now/1000-epoch),limit=light*.001
  const plan=f.plan(9,limit,'low','vortex')
  const body=JSON.stringify({from:f.anchor,start:f.t,weatherT:f.weatherT,body:9,level:'low',pass:'vortex',limit})
  const origin='https://interastra.online'
  const request=new Request(origin+'/_flight/depart',{method:'POST',body,
    headers:{origin,'content-type':'application/json','content-length':String(Buffer.byteLength(body))}})
  const response=await module.default.fetch(request,{
    FLIGHT_SECRET:'a'.repeat(64),RATE:{limit:async()=>({success:true})}
  })
  assert.equal(response.status,200)
  const result=await response.json()
  assert.deepEqual(result.destination,plan.destination)
  assert.equal(result.due-result.issued,Math.ceil(plan.total*1000))
  assert.ok(result.ticket)
})
