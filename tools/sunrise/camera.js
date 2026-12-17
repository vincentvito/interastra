// Offline camera for the mobile clip. No game state or interactive scene.
import * as T from 'three'
import {orbitScene} from '../../src/orbitBackdrop.ts'

export async function camera(width,height){
  const eye=new T.PerspectiveCamera(61,width/height,.45,195)
  const sun=new T.Vector3().setFromSphericalCoords(-1,Math.PI/2-.338,.764)
  const renderer=new T.WebGLRenderer({alpha:false,preserveDrawingBuffer:true})
  const scene=await orbitScene(renderer,eye)
  renderer.setPixelRatio(1.5)
  renderer.setSize(width,height)
  scene.resize(renderer.domElement.width,renderer.domElement.height)
  const output=document.createElement('canvas')
  output.width=width
  output.height=height
  const ctx=output.getContext('2d',{alpha:false})
  ctx.imageSmoothingQuality='high'
  // Keep the bitrate for the horizon and cities above the title.
  const shade=ctx.createLinearGradient(0,height*.43,0,height*.82)
  shade.addColorStop(0,'transparent')
  shade.addColorStop(1,'rgba(4,8,13,.85)')
  // Keep Meridian to the right of landscape copy. Portrait crops pan right.
  eye.setViewOffset(width,height,-.204*width,.187*height,width,height)
  function expose(t,opacity){
    // Repeat the camera path so the hull stays aligned through the dissolve.
    const phase=t*Math.PI/8
    eye.position.setFromSphericalCoords(87+3*Math.cos(phase),Math.PI/2-.443,.93-.045*Math.sin(phase))
    eye.lookAt(0,0,0)
    eye.rotateZ(-.17+.016*Math.cos(phase))
    scene.draw(t*3-32,1/8,sun)
    ctx.globalAlpha=opacity
    ctx.drawImage(renderer.domElement,0,0,width,height)
  }
  return (t,overlap,quality)=>{
    expose(t,1)
    if(overlap>0){
      const f=overlap/1.5
      expose(overlap,f*f*(3-2*f))
    }
    ctx.globalAlpha=1
    ctx.fillStyle=shade
    ctx.fillRect(0,0,width,height)
    return output.toDataURL('image/jpeg',quality).split(',')[1]
  }
}
