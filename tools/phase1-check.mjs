// Serve the built site and the two real Worker modules entirely in memory.
// No network or payment navigation, even when checking the official origin.
import {chromium,webkit} from 'playwright'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {resolve,extname} from 'node:path'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import analytics from '../analytics/worker.mjs'
import flight from '../verification/worker.mjs'

const engine=process.argv.includes('webkit')?webkit:chromium
const test=process.argv[2]||'trip'
const out=resolve(process.argv[3]||'../check')
await mkdir(out,{recursive:true})
const browser=await engine.launch({args:engine===chromium?['--use-gl=angle','--use-angle=metal']:[]})
const host='https://interastra.online'
const dist=resolve(process.env.BUILD_DIR||'dist')
const report={browser:browser.version(),test,checks:[]}
const options={FLIGHT_SECRET:randomBytes(32).toString('hex'),RATE:{limit:async()=>({success:true})}}
async function scenario(s){
 const agent=await browser.newPage()
 const ua=await agent.evaluate(()=>navigator.userAgent)
 await agent.close()
 const ctx=await browser.newContext({userAgent:ua+(s==='automation'?'':' InterastraQA/1'),viewport:{width:1440,height:900},serviceWorkers:'block'})
 const rows=[],errors=[],assets=[],api=[],saved={s,rows,errors,assets,api}
 report.checks.push(saved)
 const page=await ctx.newPage()
 page.on('pageerror',e=>errors.push(e.message))
 page.setDefaultTimeout(15000)
 const read=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('space-explorer.flight.2')||'null')?.flight)
 await ctx.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url()),p=url.pathname
   if(url.origin!==host){errors.push('unexpected host '+url.hostname);return route.abort()}
   // Simulate a good local clock followed by an out-of-window server sync.
   if(s==='sync'&&p==='/_flight/time')return route.fulfill({json:{now:Date.UTC(2033,0,1)}})
   if(s==='scenery'&&p==='/maps/clouds.jpg')return route.abort()
   if(p.startsWith('/_')){
     const body=req.postDataBuffer()||Buffer.alloc(0)
     const headers={...req.headers(),origin:host,'user-agent':ua+' InterastraQA/1','content-length':String(body.length),'cf-connecting-ip':'192.0.2.1'}
     const request=new Request(req.url(),{method:req.method(),headers,body})
     const isEvent=p==='/_metrics/event'
     const response=isEvent?await analytics.fetch(request,{...options,EVENTS:{writeDataPoint(pt){if(pt.blobs[3]!=='check')errors.push('live metric');rows.push(JSON.parse(body))}}}):await flight.fetch(request,options)
     if(!isEvent)api.push([p,response.status])
     if(!response.ok)errors.push([p,response.status, isEvent?String(body):''])
     return route.fulfill({status:response.status,contentType:'application/json',body:Buffer.from(await response.arrayBuffer())})
   }
   if(p.endsWith('.bin')||p.endsWith('.jpg')||p.endsWith('.gz'))assets.push(p)
   if(p.startsWith('/assets/orbits-')){
     if(s==='corrupt'||s==='both-bad'){
       const bytes=await readFile(dist+p);bytes[bytes.length-100]^=0xff
       return route.fulfill({body:bytes})
     }
     if(s==='exit')return route.abort()
   }
   if(s==='both-bad'&&p==='/maps/orbits.bin')return route.fulfill({body:'broken'})
   const file=dist+(p.endsWith('/')?p+'index.html':p)
   try{
     const body=await readFile(file)
     return route.fulfill({body,contentType:({'.js':'text/javascript','.css':'text/css','.html':'text/html','.jpg':'image/jpeg','.svg':'image/svg+xml','.png':'image/png','.json':'application/json'})[extname(file)]||'application/octet-stream'})
   }catch{errors.push('missing '+p);return route.fulfill({status:404})}
 })
 await page.addInitScript(s=>{
   if(s==='storage')Object.defineProperty(window,'localStorage',{get(){throw Error('storage denied')}})
   if(s==='optout')localStorage.setItem('interastra.analytics.off','1')
   if(s==='gpc')Object.defineProperty(navigator,'globalPrivacyControl',{value:true})
   if(s==='dnt')Object.defineProperty(navigator,'doNotTrack',{value:'1'})
   if(s==='no-gl')HTMLCanvasElement.prototype.getContext=()=>null
   if(s==='exit')addEventListener('DOMContentLoaded',()=>dispatchEvent(new PageTransitionEvent('pagehide')))
 },s)
 const ready=()=>page.waitForFunction(()=>performance.getEntriesByName('flight.frame').length)
 const count=(kind,detail)=>rows.filter(r=>r[0]===kind&&(!detail||r[1]===detail)).length
 const wait=async(kind,detail,ms=3500)=>{
   const end=Date.now()+ms
   while(!count(kind,detail)&&Date.now()<end)await page.waitForTimeout(100)
   assert.ok(count(kind,detail),kind+' '+detail+' missing in '+JSON.stringify(rows))
 }
 await page.goto(host+'/',{waitUntil:'domcontentloaded'})
 if(['both-bad','no-gl'].includes(s)){
   await page.waitForSelector('#retry:visible')
   await wait('failure',s==='no-gl'?'graphics':'orbits')
   assert.equal(count('failure'),1)
   assert.equal(count('ready'),0)
 }else{
   await ready()
   saved.renderer=await page.evaluate(()=>{
     const gl=document.querySelector('#space').getContext('webgl2')
     const info=gl.getExtension('WEBGL_debug_renderer_info')
     return gl.getParameter(info?.UNMASKED_RENDERER_WEBGL||gl.RENDERER)
   })
   await page.waitForTimeout(400)
   if(s==='earthrise'){
     const shot=name=>page.screenshot({path:out+'/'+name+'.jpg',quality:95})
     await page.click('#enter')
     await wait('earthrise','offered')
     await page.waitForTimeout(1400)
     await shot('cockpit')
     if(engine===chromium)await page.mouse.click(838,634)
     else await page.keyboard.press('n')
     await wait('earthrise','preview')
     await page.waitForTimeout(750)
     await shot('route')
     assert.equal(await page.inputValue('#pass'),'earthrise')
     assert.equal(await page.inputValue('#level'),'low')
     assert.equal(await page.innerText('#target'),'Moon')
     assert.equal(count('firstTarget'),0)
     assert.equal((await read()).trip,null)
     assert(!assets.includes('/maps/lunar-heights.gz'))
     await page.click('#engage')
     await wait('earthrise','engaged')
     const {trip}=await read()
     assert.equal(trip.destination.pass,'earthrise')
     assert(trip.total>120&&trip.total<180)
     const started=performance.now()
     const at=async(seconds,name)=>{
       await page.waitForTimeout(Math.max(0,seconds*1000-(performance.now()-started)))
       await shot(name)
     }
     await at(5.5,'departure')
     await at(14,'climb')
     await at(20,'earth')
     await at(24,'outbound')
     await at(31,'transfer')
     await at(37,'alignment')
     for(const seconds of [112,100,91,82,70,55,40,26,16,11,8,5,2])await at(trip.total-seconds,'approach-'+seconds)
     await wait('earthrise','arrived',15000)
     console.log('Earthrise flight seconds',Math.round((performance.now()-started)/100)/10)
     await page.waitForTimeout(450)
     await shot('insertion')
     assert.equal(assets.filter(p=>p==='/maps/lunar-heights.gz').length,1)
     assert.equal(await page.innerText('#notice'),'')
     assert.equal((await read()).anchor.pass,'earthrise')
     assert.equal(count('arrival','Moon'),1)
     assert(await page.isHidden('#moonBeacon'))
     await page.waitForTimeout(4800)
     await shot('horizon')
     await page.waitForTimeout(10300)
     assert(await page.isHidden('#moonBeacon'))
     await page.waitForSelector('#moonBeacon')
     await shot('games')
     await page.click('#orbit-menu-trigger')
     await page.click('#orbit-menu-experiences')
     await wait('experience','menu')
     await shot('experiences')
     await page.click('[data-experience=lunar]')
     await wait('earthrise','games')
     await page.waitForSelector('#moon-menu[open]')
     await shot('lunar')
     await page.keyboard.press('Escape')
     await page.reload()
     await ready()
     await wait('step','resume')
     await page.waitForTimeout(750)
     assert.equal(count('earthrise','offered'),1)
     assert.equal(count('earthrise','arrived'),1)
     assert.equal((await read()).anchor.pass,'earthrise')
   }else if(s==='trip'){
     await wait('phase','scenery')
     assert.equal(count('phase','compact'),1)
     assert(!assets.includes('/maps/orbits.bin'))
     await page.click('#orbit-menu-trigger')
     await page.click('#orbit-menu-donate')
     await page.evaluate(()=>document.querySelector('[data-tier="five"]').addEventListener('click',e=>e.preventDefault()))
     await page.click('[data-tier="five"]')
     await wait('donate','five')
     await page.click('#orbit-menu-close')
     await page.click('#enter')
     await wait('cockpit','new')
     await page.waitForTimeout(700)
     await page.mouse.click(1185,610)
     await wait('donate','cockpit')
     await page.keyboard.press('Escape')
     await page.keyboard.press('n')
     await page.waitForSelector('#chart.expanded')
     await page.keyboard.press('Escape')
     await page.waitForTimeout(350)
     await page.keyboard.press('n')
     await page.click('#engage')
     await wait('course')
     await page.waitForTimeout(500)
     await page.keyboard.press('b')
     await wait('cancel','takeover')
     await page.waitForTimeout(500)
     await page.keyboard.press('n')
     await page.click('#engage')
     await wait('firstTarget','Moon')
     await wait('arrival','Moon',80000)
     await page.waitForTimeout(1500)
     assert.equal((await read()).anchor.body,1)
     await page.screenshot({path:out+'/arrived.jpg',quality:90})
     assert.equal(count('step','map'),1)
     assert.equal(count('step','engaged'),1)
     assert.equal(count('step','arrived'),1)
     assert.equal(count('course'),2)
     assert.equal(count('firstTarget'),1)
     // Force a visible-time flush while interception is still active. Real
     // teardown requests can outlive the page's network instrumentation.
     await page.evaluate(()=>dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})))
     await wait('usage','solar')
     await page.reload()
     await ready()
     await wait('step','resume')
     assert.equal((await read()).anchor.body,1)
     assert.equal(count('arrival'),1)
     const game=await ctx.newPage()
     await game.goto(host+'/moon-rally/?moonshot')
     await game.waitForSelector('body[data-state=title]')
     await game.click('#start')
     await wait('gameStart','moonshot')
     await game.close()
   }else if(s==='sync'){
     await wait('phase','compact')
     await wait('ready','solar')
     assert(assets.includes('/maps/orbits.bin'))
     assert.equal(count('failure'),0)
     await page.click('#enter')
     await wait('cockpit','new')
     await page.keyboard.press('n')
     await page.waitForSelector('#chart.expanded')
     await page.screenshot({path:out+'/synced-map.jpg',quality:90})
   }else if(s==='scenery'){
     await wait('failure','scenery')
     assert.equal(count('phase','scenery'),0)
     await page.click('#enter')
     await wait('cockpit','new')
     await page.keyboard.press('n')
     await page.waitForSelector('#chart.expanded')
     assert(assets.includes('/maps/moon.jpg'))
   }else if(s==='corrupt'){
     await wait('phase','archive')
     await wait('fallback','archive')
     assert(assets.includes('/maps/orbits.bin'))
   }else if(s==='unboarded'||s==='exit'){
     await page.evaluate(()=>dispatchEvent(new PageTransitionEvent('pagehide')))
     await wait('exit',s==='exit'?'loading':'before-boarding')
     assert.equal(count('exit'),1)
   }else{
     await page.keyboard.press('Enter')
     await page.waitForTimeout(500)
     await page.keyboard.press('n')
     await page.waitForSelector('#chart.expanded')
     assert.deepEqual(rows,[])
   }
 }
 assert.deepEqual(errors,[])
 console.log(s,'passed',rows.map(([k,d])=>k+'/'+d).join(' '))
 await ctx.close()
}
try{
 for(const s of test==='edges'?['sync','scenery','corrupt','both-bad','no-gl','exit','unboarded','gpc','dnt','storage','optout','automation']:[test])await scenario(s)
}finally{
 await writeFile(out+'/report.json',JSON.stringify(report,null,2))
 await browser.close()
}
