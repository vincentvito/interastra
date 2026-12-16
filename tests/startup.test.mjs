import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {sliceOrbits} from '../verification/slice.mjs'
import {verify,inWindow,fitsSave} from '../src/orbitFile.ts'
import {epoch} from '../src/universe/physics.ts'

const from=Date.UTC(2025,0,1)/1000,until=Date.UTC(2031,0,1)/1000
const pack={from,until}
test('Startup series preserves all 16 original JPL record streams, padding and shared date bounds',async()=>{
  const original=await readFile(new URL('../public/maps/orbits.bin',import.meta.url))
  const bytes=new Uint8Array(original).buffer
  const compact=sliceOrbits(bytes,from,until)
  assert.ok(compact.length<original.length*.2)
  const head=buf=>new Float64Array(buf.buffer,buf.byteOffset,4+9*16)
  const a=head(original),b=head(compact)
  assert.deepEqual(a.slice(0,4),b.slice(0,4))
  for(let i=4;i<a.length;i+=9){
    const [id,origin,start,step,order,count,width,unit,offset]=b.subarray(i,i+9)
    assert.deepEqual([id,origin,step,order,width,unit],[a[i],a[i+1],a[i+3],a[i+4],a[i+6],a[i+7]])
    const pos=(start-a[i+2])/step, stride=order*3*width
    assert.ok(Number.isInteger(pos)&&pos>=0)
    assert.ok(start+946728000<=from-86400&&start+step*count+946728000>=until+86400)
    assert.equal(offset%8,0)
    assert.deepEqual(compact.subarray(offset,offset+count*stride),original.subarray(a[i+8]+pos*stride,a[i+8]+(pos+count)*stride))
  }
  const hash=createHash('sha256').update(compact).digest('hex')
  const buffer=new Uint8Array(compact)
  await verify(buffer.buffer,hash)
  buffer[500]^=4
  await assert.rejects(verify(buffer.buffer,hash),/ephemeris/)
  assert.throws(()=>sliceOrbits(bytes,until,from))
})
test('Stale dates, remote positions, old weather epochs and long saved plans select the archive',()=>{
  const data=flight=>JSON.stringify({flight:{t:65000,position:[0,0,7000],...flight}})
  assert(inWindow(pack,epoch))
  assert(!inWindow(pack,from-1))
  assert(!inWindow(pack,until-86400))
  assert(fitsSave(pack,null))
  assert(fitsSave(pack,data({anchor:{start:0}})))
  for(const raw of ['{','{}',data({position:[1e11,0,0]}),data({t:from-epoch}),data({weatherT:from-epoch}),
    data({trip:{destination:{start:until-epoch}}}),data({trip:{departure:{start:from-epoch}}})]){
    assert.equal(fitsSave(pack,raw),false)
  }
})
