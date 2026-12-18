import * as T from 'three'
import {active,inFrame,bodies,center} from '../system.ts'
import {world,prepareWorld,type Scenery} from '../world.ts'
import {unbind} from '../context.ts'
import {orientation} from '../attitude.ts'
import {projectedNorth,visualAngle} from '../pointing.ts'
import {arrival,type Stop} from './course.ts'
import {checkInstallation,type Destination} from './destinations.ts'

export function discard(space:Scenery){
  unbind(space.scene)
  space.dispose()
}

// A small offscreen exposure of the actual destination gives the mouth
// its image and warms the real scene, generators and shaders before entry.
// Reuse those resources at handoff. Only the two ship cameras are playable.
export async function prepareExit(renderer:T.WebGLRenderer,target:Destination,stop:Stop,
  time:()=>number,weather:number,signal:AbortSignal){
  await Promise.all([prepareWorld(target.model.solar),checkInstallation(target,signal)])
  signal.throwIfAborted()
  const start=time()
  const far=inFrame(target,()=>{
    const sample=arrival(stop,start,weather)
    const space=world()
    return {sample,space}
  })
  const {sample,space}=far,i=sample.trip?.body??sample.nearest
  const image=new T.WebGLRenderTarget(768,768,{generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter})
  let last=-Infinity
  function expose(t:number){
    if(t-last<.45)return
    last=t
    const output=renderer.getRenderTarget()
    const previous=renderer.getClearColor(new T.Color()),alpha=renderer.getClearAlpha()
    try{
      inFrame(target,()=>{
        sample.step(t-sample.t)
        const b=bodies[i],ray=center(i,t).sub(sample.position)
        const angle=visualAngle(i,ray.length())
        const north=projectedNorth(i,t,ray.normalize())
        const camera=space.camera
        camera.aspect=1
        camera.fov=T.MathUtils.clamp(angle*180/Math.PI*(b.rings||b.hole?5:2.85),9,84)
        if(angle>.56)ray.applyAxisAngle(ray.clone().cross(north).normalize(),angle-.31)
        camera.quaternion.copy(orientation(ray,north))
        camera.updateProjectionMatrix()
        space.update(sample,image.height,false,0)
        renderer.setRenderTarget(image)
        renderer.setClearColor(0x02050b,1)
        renderer.clear()
        if('prepareClouds' in space)space.prepareClouds(renderer,camera,image,150000)
        space.render(renderer)
      })
    }finally{
      renderer.setRenderTarget(output)
      renderer.setClearColor(previous,alpha)
    }
  }
  function dispose(keepScene=false){
    image.dispose()
    if(!keepScene){
      discard(space)
      if(target.model!==active)target.model.dispose()
    }
  }
  try{
    const deadline=performance.now()+15000
    expose(start)
    while(!space.ready(i)){
      signal.throwIfAborted()
      if(performance.now()>deadline)throw Error('Arrival scenery took too long to load. Please retry.')
      await new Promise(resolve=>setTimeout(resolve,36))
    }
    signal.throwIfAborted()
    last=-Infinity
    expose(time())
    return {target,stop,space,texture:image.texture,expose,dispose}
  }catch(e){
    dispose()
    throw e
  }
}
export type Exit=Awaited<ReturnType<typeof prepareExit>>
