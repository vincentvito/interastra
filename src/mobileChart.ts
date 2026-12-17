import type {Texture} from 'three'
import type {BodyRecord} from './universe/registry.ts'

// Phone viewports also work with a mouse, including responsive browser previews.
export const mobileChart='(max-width:720px), (max-height:540px) and (max-width:1100px), (pointer:coarse) and (max-width:1180px)'
const icon=(path:string)=>`<svg class="handset" aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`
export const speedIcon=icon('<path d="M3 18a10 10 0 1 1 18 0M6 14h.5M12 7v1M7 9l.7.7M18 14h-.5M13 13l4-5"/><circle cx="12" cy="14" r="1.7"/>')
export const orbitIcon=icon('<ellipse cx="12" cy="12" rx="10.8" ry="6.6" transform="rotate(-36 12 12)"/><circle cx="12" cy="12" r="2.7"/><circle cx="17.5" cy="5" r="2" fill="currentColor"/>')
export const passIcon=icon('<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0Z"/><circle cx="12" cy="10" r="2.6"/>')

// Only one touch owns orbiting. Two fingers own the zoom until both have
// lifted, even if one started over a body label. A pinch cannot choose a body.
export function bindPinch(stage:HTMLElement,zoom:(scale:number)=>void,cancel:()=>void){
  const fingers=new Map<number,{x:number,y:number}>()
  let distance=0,pinching=false
  function span(){
    const [a,b]=fingers.values()
    return Math.max(12,Math.hypot(a.x-b.x,a.y-b.y))
  }
  const reset=()=>{fingers.clear();distance=0;pinching=false}
  stage.addEventListener('pointerdown',e=>{
    if(e.pointerType!=='touch'||!(e.target instanceof Element)||!e.target.closest('#orrery,.label'))return
    fingers.set(e.pointerId,{x:e.clientX,y:e.clientY})
    if(fingers.size===2){
      cancel();pinching=true;distance=span()
      for(const id of fingers.keys())stage.setPointerCapture(id)
    }
    if(pinching){stage.setPointerCapture(e.pointerId);e.stopPropagation()}
  },true)
  stage.addEventListener('pointermove',e=>{
    const finger=fingers.get(e.pointerId)
    if(!finger)return
    finger.x=e.clientX;finger.y=e.clientY
    if(!pinching)return
    e.stopPropagation()
    if(fingers.size!==2)return
    const next=span()
    zoom(distance/next);distance=next
  },true)
  function lift(e:PointerEvent){
    if(!fingers.delete(e.pointerId))return
    if(pinching)e.stopPropagation()
    if(fingers.size===2)distance=span()
    if(!fingers.size)reset()
  }
  stage.addEventListener('pointerup',lift,true)
  stage.addEventListener('pointercancel',lift,true)
  return {reset}
}

// Sample the chart's existing textures once per revision. No additional
// image requests or WebGL contexts for the swipe strip.
const versions=new WeakMap<HTMLElement,number>()
export function drawGlobe(button:HTMLElement,texture:Texture,body:BodyRecord){
  if(!texture.version||versions.get(button)===texture.version)return
  const source=texture.image as HTMLCanvasElement
  if(!source?.width)return
  versions.set(button,texture.version)
  const host=button.firstElementChild!
  const canvas=host.querySelector('canvas')??document.createElement('canvas')
  const size=80
  canvas.width=canvas.height=size
  canvas.setAttribute('aria-hidden','true')
  const c=canvas.getContext('2d',{willReadFrequently:true})!
  c.drawImage(source,0,0,size,size)
  const src=c.getImageData(0,0,size,size).data
  const out=c.createImageData(size,size)
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=(x+.5)/40-1,v=(y+.5)/40-1,z=Math.sqrt(1-u*u-v*v)
    if(!(z>0))continue
    const sx=Math.floor(size*(.5+Math.atan2(u,z)/(2*Math.PI)))
    const sy=Math.floor(size*(.5+Math.asin(v)/Math.PI))
    const from=4*(sy*size+sx),to=4*(y*size+x)
    const light=body.type==='star'?1.24:.25+1.07*Math.sqrt(Math.max(0,.73*z-.52*u-.43*v))
    for(let k=0;k<3;k++)out.data[to+k]=src[from+k]*light+(1-z)**3*36
    out.data[to+3]=255
  }
  c.putImageData(out,0,0)
  host.classList.toggle('ringed',!!body.rings)
  if(!canvas.parentElement)host.append(canvas)
}
