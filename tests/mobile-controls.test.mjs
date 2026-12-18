import test from 'node:test'
import assert from 'node:assert/strict'
import {stickVector,leverValue} from '../src/mobileControls.ts'

test('Mobile flight stick applies deadzone, smooth curve and circular clamping',()=>{
  assert.deepEqual(stickVector(0,0,40),{sx:0,sy:0,px:0,py:0})
  const inside=stickVector(2,1,40)
  assert.equal(inside.sx,0)
  assert.equal(inside.sy,0)
  const half=stickVector(20,0,40)
  assert.ok(half.sx>0&&half.sx<.5)
  assert.equal(half.sy,0)
  assert.equal(half.px,20)
  const full=stickVector(80,80,40)
  assert.ok(Math.abs(Math.hypot(full.sx,full.sy)-1)<1e-9)
  assert.ok(Math.abs(Math.hypot(full.px,full.py)-40)<1e-9)
})

test('Mobile thrust lever is positive upward, negative downward, and clamps cleanly',()=>{
  assert.deepEqual(leverValue(0,50),{thrust:0,py:0})
  assert.equal(leverValue(-4,50).thrust,0)
  const halfFwd=leverValue(-25,50)
  assert.ok(halfFwd.thrust>0&&halfFwd.thrust<.5)
  assert.equal(halfFwd.py,-25)
  const fullFwd=leverValue(-120,50)
  assert.equal(fullFwd.thrust,1)
  assert.equal(fullFwd.py,-50)
  const fullRev=leverValue(120,50)
  assert.equal(fullRev.thrust,-1)
  assert.equal(fullRev.py,50)
})
