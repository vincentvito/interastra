import * as T from 'three'
import {inFrame} from '../system.ts'
import {miniature} from '../chartArtwork.ts'
import {chartRings} from '../chartSymbols.ts'
import {bennuPreview} from '../bennuSurface.ts'
import {rings} from '../world.ts'
import {unbind} from '../context.ts'
import {chartWidth,parameters} from '../surfaces/parameters.ts'
import type {Job,Reply} from '../surfaces/worker.ts'
import type {Destination} from './destinations.ts'

// Installed worlds have no trusted portrait URL. Bake only the selected
// miniature in the same worker as the local chart, never on the flight loop.
async function surface(target:Destination,i:number,signal:AbortSignal){
  const b=target.model.bodies[i]
  if(target.model.solar)return new T.TextureLoader().loadAsync(b.texture)
  if(b.hole)return new T.DataTexture(new Uint8Array(4),1,1)
  const params=parameters(b.source!)
  const job:Extract<Job,{kind:'surface'}>={kind:'surface',params,width:chartWidth,files:{}}
  for(const key of ['albedo','height','cloudMap'] as const){
    const name=params[key]
    if(name)job.files[key]=target.data!.files.get(name)
  }
  const worker=new Worker(new URL('../surfaces/worker.ts',import.meta.url),{type:'module'})
  try{
    const pixels=await new Promise<Uint8Array>((resolve,reject)=>{
      signal.addEventListener('abort',()=>reject(signal.reason),{once:true})
      worker.onmessage=({data}:MessageEvent<Reply>)=>{
        if(data.kind==='surface'&&data.atlas.miniature)resolve(data.atlas.miniature)
        else reject(Error('No chart image'))
      }
      worker.onerror=reject
      worker.postMessage(job)
    })
    return new T.DataTexture(pixels,chartWidth,chartWidth/2)
  }finally{worker.terminate()}
}

// Reuse the orrery's context for a single exposure. The canvas holds a
// static copy so there is no extra draw cost once the chart is visible.
export async function renderPortrait(renderer:T.WebGLRenderer,canvas:HTMLCanvasElement,
  target:Destination,i:number,signal:AbortSignal){
  const b=target.model.bodies[i],earth=b.id==='sol.earth',rock=b.id==='sol.bennu'
  const [map,clouds,relief]=await Promise.all([surface(target,i,signal),
    earth?new T.TextureLoader().loadAsync('/maps/clouds.jpg'):undefined,
    rock?bennuPreview(b.radius):undefined])
  signal.throwIfAborted()
  map.wrapS=T.RepeatWrapping
  map.magFilter=map.minFilter=T.LinearFilter
  map.needsUpdate=true
  const size=768,scene=new T.Scene(),camera=new T.PerspectiveCamera(30,1,.1,120)
  const shot=new T.WebGLRenderTarget(size,size,{samples:4})
  const previous=renderer.getRenderTarget()
  try{
    const globe=new T.SphereGeometry(1,128,80)
    const mesh=inFrame(target,()=>{
      const mesh=miniature(i,map,globe,clouds??map)
      chartRings(i,mesh)?.(0)
      if(target.model.solar&&b.rings){
        const disk=rings()
        // This renderer owns its own binding to the shared Voyager strip.
        disk.material.uniforms.belts.value=disk.material.uniforms.belts.value.clone()
        disk.rotation.x=-Math.PI/2
        mesh.add(disk)
      }
      return mesh
    })
    scene.add(mesh)
    if(relief)mesh.geometry=relief
    mesh.rotation.set(.31,earth?-.48:1.32,-.24,'ZXY')
    const rim=b.rings?Math.max(1.6,b.rings.outerKm/b.radius):b.source?.disk?1.74:rock?1.21:1
    camera.position.z=4.83*rim
    camera.far=Math.max(120,8*rim)
    camera.updateProjectionMatrix()
    renderer.setRenderTarget(shot)
    renderer.render(scene,camera)
    const bytes=new Uint8Array(size*size*4)
    renderer.readRenderTargetPixels(shot,0,0,size,size,bytes)
    canvas.width=canvas.height=size
    canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(bytes.buffer),size,size),0,0)
    canvas.hidden=false
  }finally{
    renderer.setRenderTarget(previous)
    shot.dispose()
    unbind(scene)
  }
}
