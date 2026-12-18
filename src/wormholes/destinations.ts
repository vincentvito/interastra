import catalogue from '../catalogue.json' with {type:'json'}
import {getWorld,listWorlds,sameArchive} from '../packages/catalogue.ts'
import {inspectPackage} from '../packages/workerClient.ts'
import {compileSystem} from '../universe/registry.ts'
import {active,isolated,type Frame} from '../system.ts'
import type {SystemData,TravelSession} from '../universe/session.ts'

type Source=TravelSession['channel']|'solar'
export type Address={id:string,digest?:string,source:Source}
export type Listing=Address&{name:string,summary:string,cover?:string,classification:string}
export type Destination=Frame&{archive?:Blob,address:{id:string,digest?:string,source:SystemData['channel']|'solar'}}

export function builtins():Listing[]{
  const items:Listing[]=catalogue.map(row=>({
    id:row.id,digest:row.digest,source:'gallery',name:row.name,summary:row.title,
    classification:row.mode,cover:'/portraits/'+row.id+'/'+row.cover+'.webp'
  }))
  items.unshift({id:'sol',source:'solar',name:'Solar System',summary:'Return home to Earth or choose another orbit.',
    classification:'Home',cover:'/views/earth.jpg'})
  return items.filter(row=>row.id!==active.id)
}

export async function installations(){
  const {items,unreadable}=await listWorlds()
  const extra:Listing[]=[]
  let issues=unreadable
  for(const row of items){
    if(row.damaged){issues++;continue}
    if(row.id===active.id||catalogue.some(c=>c.id===row.id&&c.digest===row.digest))continue
    extra.push({id:row.id,digest:row.digest,source:'installed',name:row.name,summary:row.description,
      classification:'Installed · v'+row.version})
  }
  return {extra,issues}
}

// Only the shipped manifest can supply a URL. Always check the inspected
// member digest, including after a browser restart or a library replacement.
export async function resolveDestination(address:Address,signal:AbortSignal):Promise<Destination>{
  if(isolated)throw Error('This is a development preview.')
  const {source,id,digest}=address
  if(source==='solar'&&id==='sol'&&!digest){
    const {sol}=await import('../universe/sol.ts')
    return {model:sol,address}
  }
  let archive:Blob|undefined
  if(source==='gallery'){
    const row=catalogue.find(c=>c.id===id&&c.digest===digest)
    if(!row)throw Error('The chart needs the original gallery revision.')
    const res=await fetch('/worlds/'+row.file,{signal,redirect:'error'})
    if(!res.ok)throw Error('World unavailable. Check the connection and retry.')
    archive=await res.blob()
    if(archive.size!==row.bytes)throw Error('Incomplete world package. Please retry.')
  }else if(source==='installed'&&/^[a-z][a-z0-9-]{0,39}$/.test(id)&&id!=='sol'){
    archive=await getWorld(id)
  }else throw Error('Invalid system address.')
  if(!archive)throw Error('Missing world. Reinstall the original package in Worlds.')
  const data=await inspectPackage({preview:archive},signal)
  signal.throwIfAborted()
  if(data.world.id!==id||data.digest!==digest)throw Error('World revision changed. Reopen the chart or restore the original package.')
  return {model:compileSystem(data.world),address,data:{...data,channel:source},archive}
}

export async function checkInstallation(target:Destination,signal:AbortSignal){
  if(target.model===active||target.address.source!=='installed')return
  const bytes=await getWorld(target.model.id)
  if(!await sameArchive(bytes,target.archive!,signal))throw Error('World changed in the library. Reopen the chart.')
  signal.throwIfAborted()
}

export function savedDestination(raw:string|null):Address|undefined{
  if(!raw)return
  const data=JSON.parse(raw)
  const f=data?.flight
  if(f?.version!==3)return
  const source=data.source
  if((source!=='gallery'&&source!=='installed')||typeof f.systemId!=='string'||f.systemId==='sol'||
     typeof f.packageDigest!=='string'||!/^[a-f0-9]{64}$/.test(f.packageDigest))throw Error('Unrecognized travel record.')
  return {source,id:f.systemId,digest:f.packageDigest}
}
