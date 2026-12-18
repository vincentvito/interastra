// Browser acceptance checks. Uses only public controls and a disposable storage partition.
import {chromium,webkit} from 'playwright'
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import catalogue from '../src/catalogue.json' with {type:'json'}
import {readPackage,readFiles} from '../src/packages/archive.ts'

const [port='4736',suite='chain',label=suite,engine='chromium']=process.argv.slice(2)
const root='http://127.0.0.1:'+Number(port)+'/',out='../artifacts/wormholes/'+label
await mkdir(out,{recursive:true})
const browser=engine==='webkit'?await webkit.launch():await chromium.launch({args:['--use-gl=angle','--use-angle=metal']})
const touch=suite==='touchFlight'
const ctx=await browser.newContext({viewport:touch?{width:390,height:844}:{width:1366,height:768},
  hasTouch:touch,isMobile:touch,extraHTTPHeaders:{DNT:'1'},reducedMotion:suite==='interrupt'?'no-preference':'reduce'})
const events=[],errors=[]
const note=(...a)=>{events.push(a);console.log(...a)}
ctx.on('page',tab=>{
  tab.setDefaultTimeout(15000)
  tab.on('pageerror',e=>{note('script',e.message);errors.push(e.message)})
  tab.on('console',m=>{
    if(['warning','error'].includes(m.type()))note(m.type(),m.text().slice(0,350))
    if(m.type()==='error')errors.push(m.text().slice(0,350))
  })
})
const p=await ctx.newPage()
// ElementHandles retain whole retired charts. Use handle-free waits.
const waitVisible=(selector,options)=>p.locator(selector).first().waitFor(options)
const shot=async(name,page=p)=>page.screenshot({path:out+'/'+name+'.jpg',quality:92,type:'jpeg'})
const pause=ms=>p.waitForTimeout(ms),key=code=>p.keyboard.press(code)
const click=sel=>touch?p.tap(sel):p.click(sel)
const saveKey='space-explorer.flight.2'
const saved=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),saveKey)
const state=()=>p.evaluate(()=>[document.body.dataset.wormhole,...['status-line','gate-info','gate-range','notice','session'].map(id=>document.getElementById(id)?.textContent)])
const phase=(value,timeout=16000)=>waitVisible(value?'body[data-wormhole='+value+']':'body:not([data-wormhole])',{state:'attached',timeout})
async function ready(page=p){
  await page.waitForSelector('#startup',{state:'hidden',timeout:32000})
  await page.waitForSelector('#space')
}
async function open(){
  await key('n')
  await waitVisible('#chart.expanded')
  await click('#wormholes')
}
async function choose(id,body){
  const selector='#systems-list [data-system="'+id+'"]'
  await waitVisible(selector,{state:'attached'})
  if(await p.isVisible('#system-picker')){
    const index=await p.locator(selector).evaluate(b=>Array.from(b.parentElement.children).indexOf(b))
    await p.selectOption('#system-picker',String(index))
  }else await click(selector)
  await waitVisible('#open-gate:enabled')
  if(body)await p.selectOption('#gate-body',id+'.'+body)
  return p.inputValue('#gate-body')
}
async function arm(id,body){
  const previous=(await saved()).flight
  await open()
  const target=await choose(id,body)
  assert.equal(await p.locator('#systems-list [data-system="'+previous.systemId+'"]').count(),0)
  await click('#open-gate')
  await phase('approach',26000)
  await waitVisible('#gate-guide')
  await pause(240)
  const bearing=await p.textContent('#gate-range')
  assert.equal((await saved()).flight.systemId,previous.systemId)
  note(previous.systemId,'=>',target,bearing)
  return target
}
async function enter(){
  await p.keyboard.down('Shift')
  await p.keyboard.down('w')
  await phase('transit',9300)
  await p.keyboard.up('w')
  await p.keyboard.up('Shift')
}
async function landed(target){
  await phase(null)
  await pause(225)
  const {flight:f}=await saved()
  assert.equal(f.bodyIds[f.anchor?.body],target)
  assert.equal(f.trip,null)
  assert.equal(p.url(),root)
  return f
}
async function chain(){
  const start=(await saved()).flight,zero=performance.now()
  let t=start.t
  for(const [i,system] of [...catalogue,{id:'sol'}].entries()){
    const target=await arm(system.id)
    if(i%4===2)await key('c')
    await enter()
    if(i%3===0){
      await key('n')
      assert.equal(await p.isVisible('#chart.expanded'),false)
    }
    const f=await landed(target)
    await shot(i+'-'+system.id)
    assert.ok(f.t>t)
    t=f.t
    assert.equal(ctx.pages().length,1)
    const heap=await p.evaluate(()=>Math.round(performance.memory?.usedJSHeapSize/1048576))
    note('arrived',f.systemId,'Δt',Math.round((f.t-start.t)*10)/10,'s',heap,'MiB JS')
  }
  assert.ok(Math.abs(t-start.t-(performance.now()-zero)/1000)<2)
  await p.reload()
  await ready()
  assert.equal((await saved()).flight.systemId,'sol')
}

async function controls(){
  // No thrust, repeated selection, replacement, steering, and a clear miss.
  await arm('trappist-1')
  await pause(6000)
  assert.equal((await state())[0],'approach')
  await key('Escape')
  await phase(null)
  await arm('iridal')
  await open()
  await choose('pale-wake')
  assert.match(await p.textContent('#open-gate'),/Replace/)
  await click('#open-gate')
  await p.waitForFunction(()=>document.querySelector('#gate-label')?.textContent?.split('·')[0].trim()==='Sivra')
  await pause(320)
  await p.keyboard.down('ArrowRight')
  await pause(820)
  await p.keyboard.up('ArrowRight')
  await waitVisible('#gate-guide.off-course')
  await shot('off-course')
  await key('r')
  await waitVisible('#gate-guide:not(.off-course)')
  await pause(100)
  await p.keyboard.down('ArrowRight')
  await pause(770)
  await p.keyboard.up('ArrowRight')
  await waitVisible('#gate-guide.off-course')
  await p.keyboard.down('Shift')
  await p.keyboard.down('w')
  await phase(null,10000)
  await p.keyboard.up('w')
  await p.keyboard.up('Shift')
  note('miss',await state())
  assert.match(await p.textContent('#notice'),/Missed/)
  assert.equal((await saved()).flight.systemId,'sol')
  await key('x')
  await p.waitForFunction(()=>/Orbit stabilized|Braking complete/.test(document.getElementById('notice')?.textContent??''))
  await arm('iridal')
  await open()
  await click('#cancel-gate')
  await phase(null)
  assert.equal((await saved()).flight.systemId,'sol')
  await open()
  await choose('iridal')
  await click('#open-gate')
  await key('Escape')
  await pause(1800)
  assert.equal((await state())[0],undefined)
  note('confirmed cancellation',await state())
  const target=await arm('proxima-flint','b')
  await p.keyboard.down('a')
  await pause(1150)
  await p.keyboard.up('a')
  await pause(580)
  await waitVisible('#gate-guide.off-course')
  await click('#gate-align')
  await waitVisible('#gate-guide:not(.off-course)')
  await enter()
  await landed(target)
  await shot('recovered')
  await key('n')
  await waitVisible('#chart.expanded')
  await shot('local-map')
  await key('Escape')
}

async function installed(){
  // Two harmless, in-memory test revisions derived from a CC0 gallery world.
  const {files}=await readPackage(new Blob([await readFile('public/worlds/'+catalogue.find(i=>i.id==='pale-wake').file)]))
  const fixture='qa-lantern',manifest=JSON.parse(await files.get('manifest.json').text())
  manifest.id=fixture
  manifest.name='Lantern'
  async function revision(version){
    files.set('manifest.json',new Blob([JSON.stringify({...manifest,version})]))
    const {packed,digest}=await readFiles(files)
    return {digest,buffer:Buffer.from(await packed.arrayBuffer())}
  }
  const a=await revision('1.0.0'),b=await revision('1.0.1')
  const library=await ctx.newPage()
  await library.goto(root+'play/?worlds')
  const row=library.locator('.lib-row[data-id="'+fixture+'"]')
  async function install(data){
    await library.locator('input[accept=".interastra"]').setInputFiles({name:'qa.interastra',mimeType:'application/octet-stream',buffer:data.buffer})
    await library.getByRole('button',{name:/^(Install world|Replace installed version)$/}).click()
    await row.waitFor()
    assert.ok((await row.locator('.lib-preview').getAttribute('href')).includes(data.digest))
    await p.bringToFront()
  }
  async function remove(){
    await row.getByText('Details').click()
    await library.getByRole('button',{name:'Remove',exact:true}).click()
    await library.getByRole('button',{name:'Remove package'}).click()
    await library.waitForSelector('#select-package')
    await p.bringToFront()
  }
  await install(a)
  const preview=await ctx.newPage()
  await preview.goto(new URL(await row.locator('.lib-preview').getAttribute('href'),root).href)
  await ready(preview)
  await preview.click('#enter')
  await preview.keyboard.press('n')
  await preview.waitForSelector('#chart.expanded')
  assert.equal(await preview.isVisible('#wormholes'),false)
  await shot('preview',preview)
  await preview.close()
  assert.equal((await saved()).flight.systemId,'sol')
  note('Development preview isolated')
  await open()
  await p.fill('#find-world','sivra')
  await waitVisible('[data-place="qa-lantern.sivra"]')
  await shot('search-installed')
  await click('[data-place="qa-lantern.sivra"]')
  await waitVisible('#survey-globe')
  await shot('installed')
  await install(b)
  await click('#open-gate')
  await p.waitForFunction(()=>/changed/.test(document.getElementById('gate-info')?.textContent??''))
  note('rejected stale selection',await state())
  await key('Escape')
  await arm(fixture)
  await install(a)
  await p.keyboard.down('Shift')
  await p.keyboard.down('w')
  await phase(null)
  await p.keyboard.up('w')
  await p.keyboard.up('Shift')
  assert.equal((await saved()).flight.systemId,'sol')
  assert.match(await p.textContent('#notice'),/changed/)
  note('rejected stale aperture',await state())
  await pause(1350)
  await key('x')
  await pause(2400)
  await p.emulateMedia({reducedMotion:'no-preference'})
  await arm(fixture)
  await enter()
  await install(b)
  await phase(null)
  assert.equal((await saved()).flight.systemId,'sol')
  assert.match(await p.textContent('#notice'),/changed/)
  note('rejected replacement during transit',await state())
  await p.emulateMedia({reducedMotion:'reduce'})
  await install(a)
  await pause(1200)
  const target=await arm(fixture)
  await enter()
  await landed(target)
  assert.equal((await saved()).flight.packageDigest,a.digest)
  assert.equal((await saved()).source,'installed')
  await p.reload()
  await ready()
  await shot('arrived')
  assert.equal((await saved()).flight.systemId,fixture)
  await remove()
  await p.reload()
  await waitVisible('#recover-worlds')
  note('missing package',await state())
  assert.equal((await saved()).flight.systemId,fixture)
  await shot('missing')
  await install(a)
  await p.click('#retry')
  await ready()
  assert.equal((await saved()).flight.systemId,fixture)
  await open()
  await choose('sol')
  for(const id of await p.locator('#gate-body option').evaluateAll(options=>options.map(o=>o.value))){
    await p.selectOption('#gate-body',id)
    await waitVisible('#survey-globe')
    await shot(id)
  }
  await key('Escape')
  const back=await arm('sol','mars')
  await enter()
  await landed(back)
  await shot('returned')
  const again=await arm(fixture)
  await enter()
  await landed(again)
  await remove()
  await p.reload()
  await p.getByRole('button',{name:'Recover last Solar System departure'}).click()
  await ready()
  assert.equal((await saved()).flight.systemId,'sol')
  const archive=await p.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('interastra.recovery.')).map(k=>JSON.parse(localStorage[k]).flight.systemId))
  assert.deepEqual(archive,[fixture])
  note('exact package reinstalled, returned via Mars, archived missing flight and restored Sol')
  await library.close()
}

async function touchFlight(){
  const input=engine==='chromium'?await ctx.newCDPSession(p):null
  async function touchDown(){
    const {x,y,width,height}=await p.locator('#gate-thrust').boundingBox()
    if(input)await input.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x+width/2,y:y+height/2,id:2}]})
    else{await p.mouse.move(x+width/2,y+height/2);await p.mouse.down()}
  }
  const release=()=>input?input.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]}):p.mouse.up()
  for(const [width,height,id] of [[320,568],[360,740],[520,320],[568,320],[390,844,'glass-sea'],[844,390,'sol'],[1024,768]]){
    await p.setViewportSize({width,height})
    await pause(450)
    await click('#orbit-menu-trigger')
    await click('#orbit-menu-experiences')
    await click('[data-experience="wormhole"]')
    await waitVisible('#chart.expanded')
    await waitVisible('#wormhole-chart')
    await click('#system')
    await pause(300)
    const bounds=await p.evaluate(()=>{
      const root=document.querySelector('#chart .glass header')
      const nodes=['#pair','#system','#wormholes','#locate','#face','#activeFlight','.dismiss']
      return [root.clientWidth,root.scrollWidth,...nodes.map(n=>[n,...['x','width','right'].map(k=>Math.round(root.querySelector(n).getBoundingClientRect()[k]))])]
    })
    note('header',width,JSON.stringify(bounds))
    await shot(width+'-navigation')
    assert.ok(bounds[1]<=bounds[0]+1)
    assert.ok(await p.isVisible('#locate'))
    await click('#wormholes')
    if(width===390){
      await click('#find-button')
      await p.fill('#find-world','moon')
      await waitVisible('[data-place="glass-sea.flint"]')
      await shot('touch-search')
      await click('[data-place="glass-sea.flint"]')
      await waitVisible('#open-gate:enabled')
      assert.equal(await p.inputValue('#gate-body'),'glass-sea.flint')
    }
    const target=await choose(id??'iridal',id==='sol'?'saturn':undefined)
    if(id==='sol')await waitVisible('#survey-globe')
    else{
      await waitVisible('#portrait')
      const image=await p.locator('#portrait').evaluate(async img=>{
        await img.decode()
        return {width:img.naturalWidth,content:getComputedStyle(img).content}
      })
      assert.ok(image.width>0)
      // WebKit replaces the bitmap if an empty content string is applied.
      assert.doesNotMatch(image.content,/^["']/)
    }
    for(const field of ['#system-picker','#gate-body','#gate-level']){
      if(field==='#system-picker'&&!await p.isVisible(field))continue
      const box=await p.locator(field).boundingBox()
      assert.ok(box?.height>=34,field+' too small at '+width)
    }
    await pause(330)
    await shot(width+'-chart')
    if(!id){
      await click('#chart .dismiss')
      continue
    }
    await click('#open-gate')
    await phase('approach')
    await waitVisible('#gate-thrust')
    await pause(900)
    await shot(width+'-mouth')
    await click('#gate-align')
    await touchDown()
    await pause(650)
    await release()
    await pause(900)
    await phase('approach')
    await shot(width+'-pilot')
    await touchDown()
    await phase('transit')
    await release()
    await landed(target)
    await shot(width+'-landed')
    note('touch hold',width,!!input,target)
  }
}

async function interrupt(){
  const id='trappist-1'
  await arm(id)
  await enter()
  assert.equal((await saved()).flight.systemId,'sol')
  await p.reload()
  await ready()
  await phase(null)
  assert.equal((await saved()).flight.systemId,'sol')
  await shot('before-commit')
  note('reloaded on departure side')
  await pause(2500)
  const target=await arm(id)
  await enter()
  await key('c')
  await key('n')
  assert.equal(await p.isVisible('#chart.expanded'),false)
  await phase('exit')
  assert.equal((await saved()).flight.systemId,id)
  await p.reload()
  await ready()
  await landed(target)
  await shot('after-commit')
  note('reloaded on arrival side')
  await arm('sol')
  await p.keyboard.down('w')
  await pause(850)
  await p.keyboard.up('w')
  const takeover=await ctx.newPage()
  await takeover.goto(root+'play/')
  await ready(takeover)
  await waitVisible('#startup:not([hidden])')
  await phase(null)
  await shot('older-tab')
  assert.equal((await saved()).flight.systemId,id)
  await p.bringToFront()
  await key('n')
  assert.equal(await p.isVisible('#chart.expanded'),false)
  assert.match(await p.textContent('#status-line'),/tab|control/)
  const current=(await saved()).flight
  await takeover.close()
  assert.ok((await saved()).flight.t>=current.t)
  note('another tab takes control without changing system')
}

async function resources(){
  const dev=await ctx.newCDPSession(p)
  await dev.send('Performance.enable')
  async function measured(label){
    await pause(950)
    await dev.send('HeapProfiler.collectGarbage')
    const counters=await dev.send('Memory.getDOMCounters')
    const {usedSize,embedderHeapUsedSize,backingStorageSize}=await dev.send('Runtime.getHeapUsage')
    const mb=n=>Math.round(n/1048576)
    const gl=await p.evaluate(()=>({...window.allocations,lost:window.retained.filter(x=>!x.ref.deref()).length}))
    const sample={workers:p.workers().length,...counters,heap:mb(usedSize),native:mb(embedderHeapUsedSize),
      buffers:mb(backingStorageSize),...gl}
    note(label,JSON.stringify(sample))
    return sample
  }
  await measured('Earth launch')
  for(let i=0;i<3;i++){
    await arm('glass-sea','flint')
    await measured('staged '+i)
    await key('Escape')
    await phase(null)
    await measured('cancelled '+i)
  }
  let first,last
  for(let i=0;i<4;i++){
    const target=await arm('glass-sea','flint')
    await enter()
    await landed(target)
    await measured('Flint '+i)
    const back=await arm('sol','earth')
    await measured('both '+i)
    await enter()
    await landed(back)
    last=await measured('Earth '+i)
    first??=last
  }
  assert.equal(last.workers,first.workers)
  await writeFile(out+'/textures.json',JSON.stringify(await p.evaluate(()=>window.retained.filter(x=>!x.ref.deref()).map(({ref,...x})=>x)),null,2))
  assert.ok(last.nodes<first.nodes+80)
  assert.ok(last.buffers<first.buffers+10)
  assert.ok(last.heap<first.heap+8)
  assert.equal(last.lost,0)
}
if(suite==='resources')await p.addInitScript(()=>{
  window.allocations={}
  window.retained=[]
  const gl=WebGL2RenderingContext.prototype
  for(const method of ['texStorage2D','texImage2D','texSubImage2D']){
    const op=gl[method]
    gl[method]=function(...args){
      if(args[0]===this.TEXTURE_2D){
        const meta=this.getParameter(this.TEXTURE_BINDING_2D)?.__trace
        if(meta&&!meta[method]){
          const image=args.at(-1)
          meta[method]=[image?.constructor.name,image?.currentSrc||image?.id||'',image?.width,image?.height]
          if(method==='texStorage2D')meta.dimensions=args.slice(3)
        }
      }
      return op.apply(this,args)
    }
  }
  for(const kind of ['Texture','Program','Buffer','Framebuffer','Renderbuffer','VertexArray']){
    const owned=new WeakSet()
    const create=gl['create'+kind],dispose=gl['delete'+kind]
    window.allocations[kind]=0
    gl['create'+kind]=function(...args){
      const item=create.apply(this,args)
      if(item){
        owned.add(item);window.allocations[kind]++
        if(kind==='Texture'){
          const entry={ref:new WeakRef(item),context:this.canvas.id,state:document.body?.dataset.wormhole}
          window.retained.push(entry)
          item.__trace=entry
        }
      }
      return item
    }
    gl['delete'+kind]=function(item){
      if(owned.delete(item)){
        window.allocations[kind]--
        if(item.__trace)window.retained.splice(window.retained.indexOf(item.__trace),1)
      }
      return dispose.call(this,item)
    }
  }
})

async function contextLoss(){
  async function lose(id){
    await p.evaluate(id=>{
      const api=document.getElementById(id).getContext('webgl2').getExtension('WEBGL_lose_context')
      if(!api)throw Error('Context loss unavailable')
      window.restoreView=()=>api.restoreContext()
      api.loseContext()
    },id)
    await waitVisible('#startup:not([hidden])')
    await phase(null)
    await pause(200)
    await p.evaluate(()=>window.restoreView())
    await ready()
    await pause(450)
    note(id,'restored',await state())
  }
  await arm('iridal')
  await lose('orrery')
  assert.equal((await saved()).flight.systemId,'sol')
  await arm('trappist-1')
  await lose('space')
  assert.equal((await saved()).flight.systemId,'sol')
  const target=await arm('iridal')
  await enter()
  await phase('exit')
  await lose('space')
  await landed(target)
  await shot('callee-recovered')
  const back=await arm('sol','moon')
  await enter()
  await landed(back)
  await shot('returned')
}

async function local(){
  async function route(id){
    await key('n')
    await waitVisible('#chart.expanded')
    await click('.destination[data-id="'+id+'"]')
    await waitVisible('#engage:enabled')
    await pause(500)
    const eta=await p.textContent('#duration')
    note('local flight',id,eta)
    await shot(id+'-route')
    await click('#engage')
    await phase(null)
    const {flight:f}=await saved()
    assert.equal(f.bodyIds[f.trip.body],id)
    const started=f.trip.start
    await open()
    await waitVisible('#open-gate.blocked')
    assert.match(await p.textContent('#gate-info'),/take over/)
    await shot(id+'-blocked')
    assert.equal((await saved()).flight.trip.start,started)
    await key('Escape')
    await p.waitForFunction(({key,id})=>{
      const f=JSON.parse(localStorage.getItem(key)).flight
      return f.anchor&&f.bodyIds[f.anchor.body]===id
    },{key:saveKey,id},{timeout:140000})
    await pause(1500)
    await shot(id+'-landed')
    const {flight:result}=await saved()
    assert.ok(result.t>=started+f.trip.total-.001)
    note('local arrival',id,result.t-started,'s',result.anchor.body)
  }
  const first=await arm('glass-sea','flint')
  await enter()
  await landed(first)
  await arm('sol')
  await route('glass-sea.opal')
  const inbound=await arm('sol','earth')
  await enter()
  await landed(inbound)
  await route('sol.moon')
  await key('Enter')
  await waitVisible('#panel[open]')
  note('computer',await p.textContent('#answer'))
  assert.match(await p.textContent('#answer'),/Moon/i)
}

async function recovery(){
  await p.evaluate(()=>{
    const write=Storage.prototype.setItem
    Storage.prototype.setItem=function(key,value){
      if(key==='interastra.wormhole.sol.1')throw new DOMException('QA storage limit','QuotaExceededError')
      return write.call(this,key,value)
    }
    window.endQuota=()=>{Storage.prototype.setItem=write}
  })
  await arm('glass-sea')
  await enter()
  await phase(null)
  assert.match(await p.textContent('#notice'),/storage/)
  assert.equal((await saved()).flight.systemId,'sol')
  await shot('no-space')
  await p.evaluate(()=>window.endQuota())
  note('quota rejection leaves origin intact')
  await pause(1600)
  const target=await arm('glass-sea')
  await enter()
  await landed(target)
  const revision=(await saved()).flight.packageDigest
  await p.route('**/worlds/glass-sea-*.interastra',route=>route.fulfill({body:'incomplete'}))
  await p.reload()
  await waitVisible('#recover-worlds')
  assert.match(await p.textContent('#status-line'),/Incomplete/)
  assert.equal((await saved()).flight.packageDigest,revision)
  await shot('incomplete')
  await p.unroute('**/worlds/glass-sea-*.interastra')
  await click('#retry')
  await ready()
  await landed(target)
  note('incomplete data recovered with matching revision')
  const back=await arm('sol')
  await enter()
  await landed(back)
  await p.addInitScript(()=>{
    for(const name of ['localStorage','indexedDB'])Object.defineProperty(window,name,{get(){throw new DOMException('QA storage disabled','SecurityError')}})
  })
  await p.reload()
  await ready()
  await click('#enter')
  await pause(600)
  await open()
  await choose('iridal')
  await waitVisible('#systems-warning')
  await shot('blocked-storage')
  await click('#open-gate')
  await phase('approach')
  await enter()
  await phase(null)
  assert.match(await p.textContent('#notice'),/Session only/)
  assert.match(await p.textContent('#session'),/Iridal/)
  await shot('temporary')
  note('storage disabled, temporary flight still usable')
}

async function packages(){
  // Optional earlier worlds supplied with this workspace. No packaging or
  // installation occurs outside this disposable browser profile.
  const library=await ctx.newPage()
  await library.goto(root+'play/?worlds')
  const route=[]
  for(const id of ['aurelia','vesper','nadir','lumen','sorno-sound']){
    const path='../packages/'+id+'.interastra'
    const {world:w}=await readPackage(new Blob([await readFile(path)]))
    const row=library.locator('.lib-row[data-id="'+w.id+'"]')
    await library.locator('input[accept=".interastra"]').setInputFiles(path)
    await library.getByRole('button',{name:'Install world',exact:true}).click()
    await row.waitFor()
    route.push(w)
  }
  await library.close()
  for(const w of route){
    const target=await arm(w.id)
    assert.equal(target,w.id+'.'+w.entry.body)
    await enter()
    const flight=await landed(target)
    assert.equal(flight.anchor.pass,w.entry.pass)
    await shot(w.id)
  }
  await arm('sol')
  await enter()
  await landed('sol.earth')
}

// Simulate a failed package inspector and dropped presentation frames.
// Use the browser's real timestamps and only the ordinary pilot inputs.
async function stalls(){
  const workers='**/assets/worker-*.js'
  await key('n')
  await waitVisible('#chart.expanded')
  await p.route(workers,r=>r.fulfill({contentType:'text/javascript',body:'throw Error("QA inspector interruption")'}))
  await click('#wormholes')
  await p.waitForFunction(()=>/validation stopped/.test(document.querySelector('#gate-info')?.textContent??''))
  assert.ok(await p.isDisabled('#open-gate'))
  assert.equal((await saved()).flight.systemId,'sol')
  assert.equal((await state())[0],undefined)
  await shot('inspector')
  await p.unroute(workers)
  const target=await choose('glass-sea','flint')
  await click('#open-gate')
  await phase('approach')
  await waitVisible('#gate-guide')
  note('Worker failed before opening. A fresh selection recovered.')
  await p.evaluate(()=>{
    const raf=window.requestAnimationFrame.bind(window)
    const frames=window.presented=[]
    window.requestAnimationFrame=cb=>{
      const requested=performance.now()
      function draw(time){
        if(time-requested<400)return raf(draw)
        frames.push([Math.round(time-requested),document.body.dataset.wormhole??'local'])
        cb(time)
      }
      return raf(draw)
    }
    window.restorePresentation=()=>{window.requestAnimationFrame=raf}
  })
  await pause(850)
  const before=performance.now()
  await enter()
  await landed(target)
  const elapsed=(performance.now()-before)/1000
  const frames=await p.evaluate(()=>{window.restorePresentation();return window.presented})
  note('Slow presentation',target,elapsed,'seconds',frames)
  for(const phase of ['approach','transit','exit'])assert.ok(frames.some(f=>f[0]>=400&&f[1]===phase))
  assert.ok(elapsed>2&&elapsed<8)
  await shot('slow-arrival')
  await arm('sol','earth')
  await enter()
  await landed('sol.earth')
}

async function search(){
  await open()
  await p.fill('#find-world','black hole')
  await waitVisible('[data-place="iridal.calyx"]')
  await waitVisible('[data-place="corona-noctis.umbra"]')
  await shot('black-holes')
  assert.ok(await p.locator('#gate-plan').evaluate(el=>el.inert))
  await key('Escape')
  await waitVisible('#systems-list')
  await click('#find-world')
  await p.keyboard.type('no such planet')
  await shot('empty')
  assert.equal(await p.locator('#found-places button').count(),0)
  await p.fill('#find-world','TRAPPIST-1 g')
  await key('Enter')
  await p.waitForFunction(()=>document.querySelector('#gate-body').value==='trappist-1.g')
  await shot('non-home')
  await p.fill('#find-world','Wick')
  await waitVisible('[data-place="last-tide.wick"]')
  await waitVisible('[data-place="iridal.wick"]')
  await shot('same-name')
  await click('[data-place="iridal.wick"]')
  await waitVisible('#open-gate:enabled')
  assert.equal(await p.inputValue('#gate-body'),'iridal.wick')
  assert.equal((await saved()).flight.systemId,'sol')
  await shot('wick')
  await click('#open-gate')
  await phase('approach')
  await pause(850)
  await shot('star')
  await enter()
  await landed('iridal.wick')
  await shot('star-arrival')
  await open()
  await p.fill('#find-world','neptune')
  await waitVisible('[data-place="sol.neptune"]')
  await key('ArrowDown')
  await key('Enter')
  await p.waitForFunction(()=>document.querySelector('#gate-body').value==='sol.neptune')
  await waitVisible('#survey-globe')
  await shot('neptune')
  await click('#open-gate')
  await phase('approach')
  await enter()
  await landed('sol.neptune')
  note('Search by name, type, keyboard, duplicate object names, non-default body, star and home')
}

try{
  await p.goto(root)
  await ready()
  note('GPU',await p.locator('#space').evaluate(c=>{
    const gl=c.getContext('webgl2')
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL??gl.RENDERER)
  }))
  await click('#enter')
  await pause(650)
  await ({chain,controls,installed,touchFlight,interrupt,resources,contextLoss,local,recovery,packages,search,stalls})[suite]()
  assert.deepEqual(errors,[])
  note('PASS',suite)
}catch(e){
  note('failure',e.message,await state().catch(()=>null))
  await shot('failure').catch(()=>{})
  throw e
}finally{
  await writeFile(out+'/report.json',JSON.stringify({root,engine,version:browser.version(),suite,events,errors},null,2))
  await browser.close()
}
