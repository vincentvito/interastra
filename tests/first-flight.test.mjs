import test from 'node:test'
import assert from 'node:assert/strict'
import {experiences,earthrise,invitation} from '../src/experiences.ts'
import {active,bodyIndex} from '../src/system.ts'
import {Flight,light} from '../src/flight.ts'
import {passFor} from '../src/passes.ts'
import {validate} from '../analytics/worker.mjs'

test('First flight offers expire, dismiss immediately and cannot reappear on the same page',()=>{
  const prompt=invitation()
  assert.equal(prompt.visible(0),false)
  prompt.offer(100)
  assert.equal(prompt.visible(150),true)
  assert.equal(prompt.visible(45100),false)
  prompt.offer(50000)
  assert.equal(prompt.visible(50001),false)
  const skipped=invitation()
  skipped.dismiss()
  skipped.offer(200)
  assert.equal(skipped.visible(201),false)
  const dismissed=invitation()
  dismissed.offer(100)
  dismissed.dismiss()
  assert.equal(dismissed.visible(150),false)
})

test('The Earthrise preview uses the supported lunar orbit and leaves control with the pilot',()=>{
  const flight=new Flight(31000000)
  const start=flight.save()
  const i=bodyIndex(earthrise.body)
  const plan=flight.plan(i,light,earthrise.level,earthrise.pass)
  assert(plan.valid)
  assert.equal(plan.destination.pass,'earthrise')
  assert.equal(Math.round(plan.destination.radius-active.bodies[i].radius),180)
  assert.deepEqual(flight.save(),start)
  assert(flight.engage(plan))
  const committed=flight.save()
  const keys=new Set()
  for(const entry of experiences){
    assert(!keys.has(entry.key))
    keys.add(entry.key)
    assert(validate(['experience',entry.key]))
    if(!entry.body){
      assert.equal(entry.key,'wormhole')
      continue
    }
    if(!active.index.has(entry.body)){
      assert.equal(entry.key,'bennu')
      continue
    }
    const j=bodyIndex(entry.body)
    if(entry.pass)assert(passFor(j,entry.pass))
    flight.plan(j,light,entry.level??active.bodies[j].preferred,entry.pass)
    assert.deepEqual(flight.save(),committed)
  }
})

test('Earthrise metrics allow only fixed, anonymous milestones',()=>{
  for(const stage of ['offered','preview','engaged','arrived','games'])assert(validate(['earthrise',stage]))
  assert(validate(['experience','menu']))
  assert(!validate(['experience','private world']))
  assert(!validate(['earthrise','offered','pilot']))
  assert(!validate(['earthrise','lunar']))
})
