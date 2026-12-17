// Test browser only. The UI plots and engages the actual flight. Advance
// the wall clock for the long cruise, then fly manually at normal speed.
import {chromium} from 'playwright'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {epoch,center,bodyIndex} from '../../src/system.ts'
import {Vector3} from 'three'
const [label='check',level='standard',pass='',device='desktop']=process.argv.slice(2)
const id=bodyIndex('sol.bennu'),dir='../artifacts/bennu/'+label
await mkdir(dir,{recursive:true})
const url=process.env.BENNU_ORIGIN??'http://127.0.0.1:4696/'
const browser=await chromium.launch({args:['--use-gl=angle','--use-angle=metal']})
const touch=device==='touch',viewport=touch?{width:390,height:844}:{width:1440,height:900}
const p=await browser.newPage({viewport,isMobile:touch,hasTouch:touch,extraHTTPHeaders:{DNT:'1'}})
const r={version:browser.version(),errors:[],level,pass,viewport,images:[],requests:[]}
p.on('pageerror',e=>r.errors.push(e.message))
p.on('console',m=>{if(['error','warning'].includes(m.type())&&!m.text().includes('ERR_INTERNET_DISCONNECTED'))r.errors.push(m.text().slice(0,800))})
p.on('response',res=>{const path=new URL(res.url()).pathname;if(path.includes('bennu'))r.requests.push([path,res.status()]);if(res.status()>=400)r.errors.push([path,res.status()])})
p.setDefaultTimeout(16000)
await p.route('**/_flight/**',route=>route.abort('internetdisconnected'))
await p.addInitScript(()=>{
  const clock=Date.now
  Date.now=()=>clock()+Number(sessionStorage.getItem('offset')??0)
  localStorage.setItem('interastra.analytics.off','1')
})
const read=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('space-explorer.flight.2')))
const advance=async t=>p.evaluate(utc=>sessionStorage.setItem('offset',String(Number(sessionStorage.getItem('offset')??0)+utc-Date.now())),(epoch+t)*1000)
const tap=sel=>touch?p.tap(sel):p.click(sel)
const view=()=>touch?p.touchscreen.tap(195,278):p.keyboard.press('c')
const map=()=>touch?p.touchscreen.tap(195,582):p.keyboard.press('n')
const shot=async name=>{
  await p.screenshot({path:dir+'/'+name+'.jpg',type:'jpeg',quality:94})
  r.images.push(name)
}
async function ready(){
  await p.waitForSelector('#startup',{state:'hidden',timeout:50000})
  if(await p.locator('#enter').isVisible())await tap('#enter')
  else await view()
  await p.waitForFunction(()=>performance.getEntriesByName('flight.seated').length>0)
}
try{
  await p.goto(url)
  await ready()
  r.gpu=await p.locator('#space').evaluate(c=>{
    const gl=c.getContext('webgl2')
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL??gl.RENDERER)
  })
  await map()
  await p.waitForSelector('#chart.expanded')
  await tap('.destination[data-id="sol.bennu"]')
  await p.selectOption('#level',level)
  if(pass)await p.selectOption('#pass',pass)
  await p.waitForSelector('#engage:enabled')
  await p.waitForTimeout(1200)
  await shot('chart')
  r.heights=await p.locator('#level option').allTextContents()
  await tap('#engage')
  await p.waitForSelector('#chart',{state:'hidden'})
  const trip=(await read()).flight.trip
  assert.equal(trip.body,id)
  r.seconds=trip.total
  const arrival=trip.destination.start
  await advance(arrival-11)
  await p.waitForTimeout(2200)
  await shot('approach')
  assert.equal((await read()).flight.trip.body,id)
  await advance(arrival+22)
  await p.waitForFunction(i=>JSON.parse(localStorage.getItem('space-explorer.flight.2')).flight.anchor?.body===i,id)
  await p.waitForTimeout(1600)
  await shot('cockpit')
  await view()
  await p.waitForTimeout(1600)
  await shot('exterior')
  const saved=(await read()).flight
  r.arrival=saved.anchor
  await p.reload()
  await ready()
  assert.equal((await read()).flight.anchor.body,id)
  await p.waitForTimeout(1300)
  await shot('restored')
  if(!touch){
    const relative=f=>new Vector3(...f.position).sub(center(id,f.t))
    await p.keyboard.down('d')
    await p.waitForTimeout(3000)
    await p.keyboard.up('d')
    await p.waitForTimeout(1400)
    await shot('strafe')
    const shifted=(await read()).flight
    r.displacement=relative(shifted).distanceTo(relative(saved))*1000
    await p.keyboard.down('w')
    await p.waitForTimeout(2000)
    await p.keyboard.up('w')
    await p.keyboard.press('x')
    await p.waitForTimeout(4500)
    const end=(await read()).flight
    r.range=relative(end).length()*1000
    r.braked=end.anchor
    await shot('closer')
    assert.ok(r.displacement>10&&r.displacement<70)
    assert.ok(r.range>=336&&r.range<saved.anchor.radius*1000-5)
    assert.equal(r.braked?.body,id)
    await map()
    await p.waitForSelector('#chart.expanded')
    await tap('.destination[data-id="sol.earth"]')
    await p.waitForSelector('#engage:enabled')
    await tap('#engage')
    assert.equal((await read()).flight.trip.body,0)
  }
  assert.deepEqual(r.errors,[])
  assert.ok(r.requests.some(([url])=>url.endsWith(touch?'surface.bin.gz':'ola.bin.gz')))
  if(level==='low')assert.ok(r.requests.some(([url])=>url.includes('/near/')))
  r.finished=true
}finally{
  console.log(r)
  await writeFile(dir+'/report.json',JSON.stringify(r,null,2))
  await browser.close()
}
