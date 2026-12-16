import {orbitBytes,orbitHash} from './orbitHash.ts'
import {epoch} from './universe/physics.ts'
import {journeyKey} from './universe/session.ts'

type Report=(loaded:number,total:number)=>void
type Pack={url:string,hash:string,size:number,from:number,until:number}
declare const __STARTUP_ORBITS__:Pack|undefined
const compact=typeof __STARTUP_ORBITS__!=='undefined'?__STARTUP_ORBITS__:undefined
const archive:Pack={url:'/maps/orbits.bin',size:orbitBytes,hash:orbitHash,from:-Infinity,until:Infinity}
export type Series={bytes:ArrayBuffer,from:number,until:number}
let request:Promise<Series>|undefined

// Leave years of lookahead for slow transfers. A restored orbit can refer
// to a much earlier departure, even if its current timestamp is recent.
export function inWindow(pack:Pick<Pack,'from'|'until'>,now:number){
  return now>=pack.from+86400&&now<pack.until-3*366*86400
}
export function fitsSave(pack:Pack,raw:string|null){
  if(!raw)return true
  try{
    const f=JSON.parse(raw).flight
    const dates=[f.t,f.weatherT,f.anchor?.start,f.trip?.start,f.trip?.departure?.start,f.trip?.destination?.start]
    return dates.every(t=>t===undefined||inWindow(pack,epoch+t))&&
      Array.isArray(f.position)&&Math.hypot(...f.position)<1.1e10
  }catch{return false}
}
function currentPack(){
  if(!compact||!inWindow(compact,Date.now()/1000))return
  try{if(fitsSave(compact,localStorage.getItem(journeyKey('sol'))))return compact}
  catch{/* Storage refusal also prevents save restoration. */return compact}
}
export async function verify(bytes:ArrayBuffer,hash:string){
  const digest=await crypto.subtle.digest('SHA-256',bytes)
  if(Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')!==hash)throw Error('ephemeris')
}
async function download(pack:Pack,report?:Report):Promise<Series>{
  const {url,hash,size,from,until}=pack
  const response=await fetch(url,{priority:'high',signal:AbortSignal.timeout(60000)})
  if(!response.ok)throw Error('ephemeris')
  let bytes:ArrayBuffer
  if(!response.body||!report)bytes=await response.arrayBuffer()
  else{
    const data=new Uint8Array(size)
    const reader=response.body.getReader()
    let offset=0
    for(;;){
      const {value,done}=await reader.read()
      if(done)break
      if(offset+value.length>size){
        await reader.cancel()
        throw Error('ephemeris')
      }
      data.set(value,offset)
      offset+=value.length
      report(offset,size)
    }
    if(offset!==size)throw Error('ephemeris')
    bytes=data.buffer
  }
  if(bytes.byteLength!==size)throw Error('ephemeris')
  await verify(bytes,hash)
  return {bytes,from,until}
}

export function fullOrbitFile(report?:Report){return download(archive,report)}
async function open(report?:Report){
  const pack=currentPack()
  if(pack)try{return await download(pack,report)}catch{
    // A partial rollout or damaged cache must not strand a pilot.
    performance.mark('flight.orbit-fallback')
  }
  return fullOrbitFile(report)
}
export function orbitFile(report?:Report){return request??=open(report)}

// Recheck after clock synchronization and before restoring a save. A laptop
// waking after a long sleep or a deep-space flight may outgrow this pack.
export async function orbitGuard(now:number){
  const series=await orbitFile()
  if(!Number.isFinite(series.until))return
  let extending:Promise<void>|undefined
  const check=(utc:number,distanceSq:number)=>{
    if(inWindow(series,utc)&&distanceSq<1.21e20)return
    return extending??=Promise.all([fullOrbitFile(),import('./ephemeris.ts')]).then(([full,model])=>{
      model.extendSeries(full)
      request=Promise.resolve(full)
    })
  }
  await check(now,currentPack()?0:Infinity)
  return extending?undefined:check
}
