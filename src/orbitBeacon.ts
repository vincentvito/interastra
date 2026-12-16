import * as T from 'three'
import type {GameOrbit} from './orbitAccess.ts'
import './orbitBeacon.css'

const play='<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="10" cy="10" r="9" fill="none" stroke="currentColor"/><path d="M8 6.3 14 10 8 13.7Z" fill="currentColor"/></svg>'
const arrow='<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M4 16 16 4M5 4h11v11"/></svg>'

function lunarMenu(){
  const menu=document.createElement('dialog')
  menu.id='moon-menu'
  menu.setAttribute('aria-labelledby','moon-title')
  menu.innerHTML=`
    <section>
      <header>
        <h2 id="moon-title" tabindex="-1" autofocus>Moon experiences</h2>
        <button type="button" aria-label="Close Moon experiences">
          <svg width="22" height="22" viewBox="0 0 22 22" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="m4 4 14 14M4 18 18 4"/></svg>
        </button>
      </header>
      <a href="/moon-rally/" target="_blank" rel="noopener" aria-label="Moon Rally, race three rivals in a new tab">
        <svg class="course-symbol" viewBox="0 0 48 48" aria-hidden="true">
          <path d="m8 40 7-33m-.5 2C24 4 30 17 42 10l-4 19c-12 7-18-6-28-1"/>
          <path fill="currentColor" stroke="none" d="M14.5 9Q18 7 21 9l-1 4.7q-3-1-6.5 0Zm11.8 2q4 2 8 2l-1 4.7q-4 0-8-2Zm-6.3 2.7 5.3 2-1 4.7-5.3-2Zm13.3 4q4 0 7.7-3l-1 4.7q-4 3-7.7 3Zm-20.8.8q3-1 6.5 0l-1 4.7q-3-1-6.5 0Zm11.8 2q4 2 8 2l-1 4.7q-4 0-8-2Zm-6.3 2.7 5.3 2-1 4.7-5.3-2Zm13.3 4q4 0 7.7-3l-1 4.7q-4 3-7.7 3Z"/>
        </svg>
        <span><strong>Moon Rally</strong><small>One lap against three rivals</small></span>${arrow}
      </a>
      <a href="/moon-rally/?moonshot" target="_blank" rel="noopener" aria-label="Moonshot, solo long jump in a new tab">
        <svg class="course-symbol" viewBox="0 0 48 48" aria-hidden="true">
          <path d="M3 35h6q5 0 10-11v11H3M31 35h14"/>
          <path d="M15 25Q27 2 42 21" stroke-dasharray="2 5"/><circle cx="41" cy="20" r="2.3" fill="currentColor" stroke="none"/>
        </svg>
        <span><strong>Moonshot</strong><small>Beat your longest solo jump</small></span>${arrow}
      </a>
    </section>`
  menu.querySelector('button')!.onclick=()=>menu.close()
  menu.onclick=e=>{if(e.target===menu)menu.close()}
  return menu
}

// Both controls follow the same bearing in the orbital frame. Keep the
// label at a readable size even when the player changes the exterior zoom.
export function orbitBeacon(hull:T.Group,hitsGlass:(ray:T.Raycaster)=>boolean){
  const shell=hull.children.slice()
  const link=document.createElement('a'),moon=document.createElement('button'),menu=lunarMenu()
  link.id='runBeacon'
  link.href='/saturn-run/'
  link.target='_blank'
  link.rel='noopener'
  link.draggable=false
  link.setAttribute('aria-label','Play Saturn Run in a new tab')
  link.innerHTML=play+'<span>Saturn Run</span>'
  moon.id='moonBeacon'
  moon.type='button'
  moon.innerHTML=play+'<span>Moon games</span>'
  moon.setAttribute('aria-haspopup','dialog')
  moon.setAttribute('aria-controls',menu.id)
  moon.setAttribute('aria-expanded','false')
  moon.setAttribute('aria-label','Open Moon experiences')
  menu.onclose=()=>moon.setAttribute('aria-expanded','false')
  for(const control of [link,moon]){
    control.className='orbit-game'
    control.hidden=true
  }
  document.body.append(link,moon,menu)
  const ray=new T.Raycaster(),point=new T.Vector3(),screen=new T.Vector3(),inverse=new T.Quaternion()
  function hide(){
    // The menu also opens from Experiences when the beacon is out of view.
    if(!link.hidden)link.hidden=true
    if(!moon.hidden)moon.hidden=true
  }
  function draw(place:GameOrbit,attitude:T.Quaternion,eye:T.PerspectiveCamera,seat:boolean,ref:T.Quaternion){
    const lunar=place==='sol.moon',button=lunar?moon:link
    if(menu.open)return
    const bearing=seat?Math.min(.485,eye.aspect*.34):.325
    const elevation=seat?.323:eye.aspect<.78?.51:.36
    point.set(bearing,elevation,-1).applyQuaternion(ref).applyQuaternion(inverse.copy(attitude).invert())
    point.setLength(120).add(eye.position)
    eye.updateMatrixWorld()
    screen.copy(point).applyMatrix4(eye.matrixWorldInverse)
    const depth=-screen.z
    if(depth<=eye.near||depth>=eye.far)return hide()
    screen.applyMatrix4(eye.projectionMatrix)
    const x=(screen.x+1)*innerWidth/2,y=(1-screen.y)*innerHeight/2
    if(Math.min(x,innerWidth-x,y,innerHeight-y)<25)return hide()
    ray.ray.origin.copy(eye.position)
    ray.far=ray.ray.direction.subVectors(point,eye.position).length()
    ray.ray.direction.normalize()
    if(seat?!hitsGlass(ray):ray.intersectObjects(shell,false).length>0)return hide()
    const other=lunar?link:moon
    if(!other.hidden)other.hidden=true
    const left=T.MathUtils.clamp(x,86,innerWidth-86)
    // Leave room for the exterior readout when the bearing crosses
    // the top right. Keep both game buttons reachable after camera drags.
    const floor=innerWidth<=700||innerHeight<=540?148:186
    const top=!seat&&left>innerWidth-400?Math.max(y,Math.min(floor,innerHeight-25)):y
    button.style.transform='translate3d('+Math.round(left)+'px,'+Math.round(top)+'px,0) translate(-50%,-50%)'
    if(button.hidden)button.hidden=false
  }
  function dispose(){hide();menu.close();link.remove();moon.remove();menu.remove()}
  return {link,moon,menu,hide,draw,dispose}
}
