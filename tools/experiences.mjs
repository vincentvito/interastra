// Exercise the menu and the real chart in a disposable local profile.
// Only this browser's offline clock skips ahead on long flights.
import {experiences} from '../src/experiences.ts'
import {chromium,webkit} from 'playwright'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {active,epoch,bodyIndex} from '../src/system.ts'

const [port='4748',engine='chromium',...sizes]=process.argv.slice(2)
const origin='http://127.0.0.1:'+port
const out=(process.env.OUT||'../experiences')+'/'+engine
await mkdir(out,{recursive:true})
const browser=engine==='webkit'?await webkit.launch():await chromium.launch({args:['--use-gl=angle','--use-angle=metal']})
const report={engine,version:browser.version(),origin,results:[]}
try{
  for(const size of sizes.length?sizes:['1440x900','390x844','844x390']){
    const [width,height]=size.split('x').map(Number),touch=width<960
    const ctx=await browser.newContext({viewport:{width,height},isMobile:touch,hasTouch:touch,extraHTTPHeaders:{DNT:'1'},
      storageState:{cookies:[],origins:[{origin,localStorage:[{name:'interastra.analytics.off',value:'1'}]}]}})
    const result={size,touch,visits:[],errors:[]}
    report.results.push(result)
    ctx.setDefaultTimeout(16000)
    ctx.on('page',p=>p.on('pageerror',e=>result.errors.push(e.message)))
    ctx.on('response',r=>{if(r.status()>=400)result.errors.push([r.url(),r.status()])})
    await ctx.route('**/_flight/**',route=>route.abort('internetdisconnected'))
    const p=await ctx.newPage()
    const tap=selector=>touch?p.tap(selector):p.click(selector)
    const shot=label=>p.screenshot({path:out+'/'+size+'-'+label+'.jpg',type:'jpeg',quality:92})
    const saved=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('space-explorer.flight.2')))
    const menu='#orbit-menu-trigger',list='#orbit-menu-experiences'
    const hasBennu=active.index.has('sol.bennu')
    const row=id=>id==='sol.moon'?'#experiences [data-experience=lunar]':'#experiences [data-id="'+id+'"]'
    const browse=async()=>{await tap(menu);await tap(list)}
    const closeMap=async()=>{
      await tap('#chart .dismiss')
      await p.waitForSelector('#chart',{state:'hidden'})
    }
    async function preview(id){
      await tap(row(id))
      await p.waitForSelector('#chart.expanded')
      assert.equal(await p.locator('.destination.active').getAttribute('data-id'),id)
      assert.ok(await p.isHidden('#orbit-menu'))
    }
    async function launch(selector,path){
      const [game]=await Promise.all([ctx.waitForEvent('page'),tap(selector)])
      await game.waitForSelector('body[data-state=title]',{timeout:45000})
      assert.equal(game.url(),origin+path)
      assert.equal(await game.evaluate(()=>window.opener),null)
      await game.close()
      await p.bringToFront()
    }
    try{
      await p.goto(origin)
      await p.waitForSelector('#startup',{state:'hidden',timeout:60000})
      result.gpu=await p.locator('#space').evaluate(c=>{
        const gl=c.getContext('webgl2')
        return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL??gl.RENDERER)
      })
      await tap(menu)
      await shot('menu')
      await tap(list)
      await shot('experiences')
      const rows=p.locator('#experiences>button:visible')
      assert.equal(await rows.count(),hasBennu?7:6)
      assert.equal(await p.locator('#experiences .local:visible').count(),1)
      assert.equal(await p.innerText('[data-experience=impact] .local'),'Watch now')
      assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth))
      for(const button of await p.locator('#experiences button:visible').all()){
        await button.scrollIntoViewIfNeeded()
        const box=await button.boundingBox()
        assert.ok(box.height>=44&&box.y>=0&&box.y+box.height<=height&&box.x>=0&&box.x+box.width<=width)
      }
      await p.keyboard.press('n')
      assert.ok(await p.isHidden('#chart'))
      await p.keyboard.press('Escape')
      await p.waitForSelector(list)
      assert.ok(await p.locator(list).evaluate(b=>document.activeElement===b))
      await p.locator(list).press('Enter')
      await tap('#experiences header button')
      await tap(list)
      await tap('#orbit-menu-close')
      assert.ok(await p.isVisible('#enter'))
      await tap('#enter')
      await p.waitForSelector('#space[aria-description]')
      await p.waitForTimeout(550)
      await shot('first')
      await p.keyboard.press('Escape')
      await p.waitForFunction(()=>!document.querySelector('#space').hasAttribute('aria-description'))
      await p.keyboard.press('n')
      await p.waitForSelector('#chart.expanded')
      assert.equal(await p.inputValue('#pass'),'')
      await closeMap()
      for(const item of experiences.filter(i=>active.index.has(i.body))){
        const id=item.body
        await browse()
        await tap('[data-experience="'+item.key+'"]')
        if(item.key==='impact'){
          await p.waitForSelector('#impact')
          assert.equal((await saved()).flight.anchor.body,bodyIndex(id))
          assert.ok(await p.isHidden('#chart'))
          await tap('.impact-exit')
          await p.waitForSelector('#impact',{state:'detached'})
          continue
        }
        await p.waitForSelector('#chart.expanded')
        assert.equal(await p.locator('.destination.active').getAttribute('data-id'),id)
        assert.equal(await p.inputValue('#pass'),item.pass||'')
        if(item.level)assert.equal(await p.inputValue('#level'),item.level)
        await p.waitForSelector('#engage:enabled')
        if(item.key==='earthrise'){
          await p.waitForTimeout(650)
          await shot('preview')
        }
        assert.equal((await saved()).flight.trip,null)
        if(!touch){
          await p.waitForTimeout(1000)
          await shot(id+'-chart')
        }
        await closeMap()
      }
      if(!touch){
        await tap('#switch-view')
        await p.waitForTimeout(550)
      }
      for(const id of (touch?['sol.moon']:['sol.moon','sol.saturn',...(hasBennu?['sol.bennu']:[])])){
        await browse()
        await preview(id)
        await tap('#engage')
        await p.waitForSelector('#chart',{state:'hidden'})
        const trip=(await saved()).flight.trip
        assert.equal(trip.body,bodyIndex(id))
        await browse()
        await preview(id==='sol.moon'?'sol.saturn':'sol.moon')
        await closeMap()
        assert.deepEqual((await saved()).flight.trip,trip)
        await browse()
        await p.clock.setFixedTime(new Date((epoch+trip.destination.start+30)*1000))
        await p.waitForSelector(row(id)+' .local')
        await p.waitForTimeout(600)
        await shot(id)
        const anchor=(await saved()).flight.anchor
        assert.equal(anchor.body,trip.body)
        if(id==='sol.moon'){
          await tap('#orbit-menu-close')
          await p.keyboard.press('h')
          for(const suffix of ['','?moonshot']){
            await browse()
            await tap(row(id))
            await p.waitForSelector('#moon-menu[open]')
            await launch('#moon-menu a[href="/moon-rally/'+suffix+'"]','/moon-rally/'+suffix)
          }
          await p.keyboard.press('h')
          await p.waitForSelector('#moonBeacon')
        }else if(id==='sol.saturn'){
          await launch(row(id),'/saturn-run/')
        }else{
          await tap('#orbit-menu-close')
          await tap('#switch-view')
          await browse()
          await tap(row(id))
          assert.equal((await saved()).view.inside,true)
          await p.waitForTimeout(1200)
          await shot('bennu-cockpit')
        }
        assert.deepEqual((await saved()).flight.anchor,anchor)
        result.visits.push(id)
      }
      await browse()
      await tap(row('wormhole'))
      await p.locator('#wormhole-chart').waitFor({state:'visible',timeout:15000})
      await closeMap()
      assert.deepEqual(result.errors,[])
      result.passed=true
      console.log(result)
    }catch(error){
      console.log('errors',result.errors,await p.locator('body').innerText().then(s=>s.slice(0,250)))
      await shot('failure')
      throw error
    }finally{await ctx.close()}
  }
}finally{
  await writeFile(out+'/report.json',JSON.stringify(report,null,2))
  await browser.close()
}
