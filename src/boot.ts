import './style.css'
import {metrics} from './analytics.ts'
import {status,failedGraphics,orbitProgress,progress} from './status.ts'
import {PRIMARY_SPACE_GL,FALLBACK_SPACE_GL,clearGraphicsFailure,createWebGL2,rememberSpaceContext,resolveGraphicsFailure} from './webgl.ts'
import {orbitFile} from './orbitFile.ts'
import {journeyKey} from './universe/session.ts'
import {isClockOrigin,warmClock} from './clockWarm.ts'

// Match Three's anonymous image requests. Leave the first network slots to
// the module graph and orbit pack. Don't warm Earth over a different save.
function preloadEarth(){
  try{if(localStorage.getItem(journeyKey('sol')))return}catch{return}
  for(const name of ['blue/overview.jpg','2k_earth_nightmap.jpg']){
    const link=document.createElement('link')
    link.rel='preload';link.as='image';link.crossOrigin='anonymous'
    link.fetchPriority='low';link.href='/maps/'+name
    document.head.append(link)
  }
}

const worlds=document.getElementById('recover-worlds')!
async function library(pick?:string){
  try{
    const {showLibrary}=await import('./library.ts')
    showLibrary(pick)
  }catch{
    metrics.failure('library')
    status('Cannot open the local world library. Check your connection and try again.',true)
  }
}
worlds.onclick=()=>void library()

// Exercise the actual canvas before loading the simulation. Three reuses the
// same WebGL2 context. A failed start must never overwrite a saved journey.
async function start(){
  // Bookmarks to the old gallery must not take control from a flying tab.
  if(!location.search&&(location.pathname==='/'||location.pathname==='/index.html')){
    if(location.hash==='#worlds')return location.replace('/creator/#worlds')
    if(location.hash==='#create')return location.replace('/creator/')
  }
  const query=new URLSearchParams(location.search)
  const preview=query.has('preview')||query.has('development')
  // A library link can be opened alongside a live flight. Even importing
  // main.ts here would claim ownership of the pilot's Solar System journey.
  metrics.open(!preview&&query.has('worlds'))
  if(!preview&&query.has('worlds')){
    document.title='Worlds — Interastra'
    status('Manage your local worlds here. You can close this tab when you’re done.')
    document.getElementById('startup')!.setAttribute('aria-busy','false')
    worlds.hidden=false
    await library(query.get('worlds')||undefined)
    return
  }
  const view=document.querySelector<HTMLCanvasElement>('#space')!
  const gl=createWebGL2(view,PRIMARY_SPACE_GL,FALLBACK_SPACE_GL)
  if(!gl.context||!gl.attrs){
    metrics.failure('graphics')
    failedGraphics(resolveGraphicsFailure({eventFired:gl.eventFired,unsupported:gl.unsupported}))
    return
  }
  clearGraphicsFailure()
  rememberSpaceContext(view,gl.context,gl.attrs)
  performance.mark('flight.webgl')
  if(!preview&&isClockOrigin())warmClock()
  if(preview){
    const controller=new AbortController()
    const cancel=document.getElementById('cancel-start')!
    cancel.onclick=()=>controller.abort()
    cancel.hidden=false
    progress(5,'Validating development preview…')
    try{
      const {launchPreview}=await import('./preview.ts')
      await launchPreview(query,controller.signal)
      progress(52,'Loading flight systems')
    }catch(error){
      if(!controller.signal.aborted)metrics.failure('preview')
      const problem=controller.signal.aborted?'Preview cancelled.':
        error instanceof Error?error.message.slice(0,440):'Cannot open the selected world.'
      status(problem+' Saved flights are unchanged.',true)
      worlds.hidden=query.has('development')
      return
    }finally{cancel.hidden=true}
  }
  try{
    const series=preview?undefined:orbitFile(orbitProgress()).then(data=>{
      performance.mark('flight.orbits')
      metrics.phase(Number.isFinite(data.until)?'compact':'archive')
      if(performance.getEntriesByName('flight.orbit-fallback').length)metrics.fallback()
    }).catch(()=>{throw Error('ephemeris')})
    const game=import('./main.ts')
    if(!preview)preloadEarth()
    await Promise.all([series,game])
  }catch(e){
    if(e instanceof Error&&e.message==='Saved destination unavailable')return
    if(e instanceof Error&&/WebGL context/i.test(e.message)){
      metrics.failure('graphics')
      failedGraphics(resolveGraphicsFailure({eventFired:true}))
      return
    }
    if(e instanceof Error&&e.message==='ephemeris'){
      metrics.failure('orbits')
      status('The orbit data could not be loaded. Your saved flight is safe. Check your connection and try again.',true)
      return
    }
    metrics.failure('startup')
    console.error(e)
    status('The flight deck could not start. Check your connection and try again.',true)
  }
}
void start()
