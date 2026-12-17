import items from './catalogue.json'
import {website} from './analytics.ts'
website(items)

type Entry=typeof items[number]
const find=<T extends HTMLElement=HTMLElement>(selector:string)=>document.querySelector<T>(selector)!
// A visitor who opens the gallery directly need not load the 3D scene.
const hero=find('#orbit')
const canvas=find<HTMLCanvasElement>('#orbit-view')
const controls=find('#orbit-tools')
const motion=find<HTMLButtonElement>('#motion')
const mobile=matchMedia(find<HTMLSourceElement>('#sunrise-poster').media)
const video=find<HTMLVideoElement>('#sunrise')
const videoMotion=find<HTMLButtonElement>('#video-motion')
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const saveData=(navigator as Navigator & {connection?:{saveData?:boolean}}).connection?.saveData
let orbit:Awaited<ReturnType<typeof import('./orbitBackdrop.ts').startOrbit>>|undefined
let starting=false,visible=false
// Remember an explicit pause separately from suspending an offscreen video.
let allowVideo=!saveData&&!reduced.matches

function videoState(playing:boolean){
  videoMotion.classList.toggle('playing',playing)
  videoMotion.setAttribute('aria-label',playing?'Pause sunrise video':'Play sunrise video')
}
video.onplaying=()=>{
  video.classList.add('loaded')
  videoState(true)
}
video.onpause=()=>videoState(false)
video.onerror=()=>{
  video.classList.remove('loaded')
  videoMotion.hidden=true
}
videoMotion.onclick=()=>{
  allowVideo=video.paused
  visibility()
}
function visibility(){
  const active=visible&&!document.hidden&&!document.querySelector('dialog[open]')
  hero.classList.toggle('mobile',mobile.matches)
  videoMotion.hidden=!mobile.matches||!!video.error
  orbit?.setVisible(active&&!mobile.matches)
  if(active&&mobile.matches&&allowVideo&&!video.error){
    if(!video.src){
      video.muted=true
      video.src=video.dataset.src!
    }
    if(video.paused)void video.play().catch(error=>{
      // Low Power Mode can require a tap. Leave the still and play button visible.
      if(error.name!=='AbortError')allowVideo=false
    })
  }else video.pause()
  if(active&&!mobile.matches&&!starting){
    if(reduced.matches||saveData){
      motion.textContent='Start orbit'
      motion.onclick=()=>void begin()
      controls.hidden=false
    }else void begin()
  }
}
async function begin(){
  if(starting||orbit)return
  starting=true
  controls.hidden=true
  try{
    const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,powerPreference:'low-power'})
    if(!gl)return
    const {startOrbit}=await import('./orbitBackdrop.ts')
    orbit=await startOrbit(canvas,gl,motion,find('#reset-camera'),find('#gesture'))
    visibility()
  }catch{
    // Keep the poster and normal links usable without WebGL or texture access.
    canvas.hidden=true
    controls.hidden=true
  }
}
const watch=new IntersectionObserver(([entry])=>{
  visible=entry.isIntersecting&&entry.intersectionRatio>=.001
  visibility()
},{threshold:.001})
// Let the browser finish scrolling to deep links before requesting the scene.
if(location.hash&&location.hash!=='#top'&&document.readyState!=='complete'){
  window.addEventListener('load',()=>requestAnimationFrame(()=>watch.observe(hero)),{once:true})
}else watch.observe(hero)
document.addEventListener('visibilitychange',visibility)
window.addEventListener('pageshow',visibility)
mobile.addEventListener('change',visibility)
reduced.addEventListener('change',()=>{
  if(reduced.matches){
    allowVideo=false
    orbit?.pause()
    visibility()
  }
})

const detail=find<HTMLDialogElement>('#detail')
const list=find('#entries')
const more=find('#more')
const field=find<HTMLInputElement>('#search')
const filters=document.querySelectorAll<HTMLButtonElement>('.filters button')
let filter='all',expanded=false
function view(item:Entry){
  find<HTMLImageElement>('#portrait').src='/portraits/'+item.id+'/'+item.cover+'.webp'
  find('#category').textContent=item.mode+'  /  v'+item.version
  find('#world-name').textContent=item.name
  find('#stats').textContent=`Start at ${item.start} · ${item.bodies} ${item.bodies===1?'body':'bodies'} · ${item.notes} notes`
  find('#description').textContent=item.description
  find<HTMLAnchorElement>('#review').href='/play/?worlds='+encodeURIComponent(item.id)
  find<HTMLAnchorElement>('#destinations').href='/creator/#world/'+item.id+'/places/'+item.cover
  find<HTMLAnchorElement>('#package').href='/worlds/'+item.file
  find('#credit').textContent=item.by+' · '+item.license+' · '+Math.ceil(item.bytes/1024)+' KB'
  detail.showModal()
  visibility()
  detail.scrollTop=0
}
detail.addEventListener('close',visibility)
detail.onclick=e=>{
  if(e.target!==detail)return
  const r=detail.getBoundingClientRect()
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)detail.close()
}
function card(item:Entry){
  const card=document.createElement('button')
  card.className='world'
  card.setAttribute('aria-haspopup','dialog')
  const picture=new Image()
  picture.alt=''
  picture.loading='lazy'
  picture.src='/portraits/'+item.id+'/'+item.cover+'.webp'
  const image=document.createElement('span')
  image.className='frame'
  image.append(picture)
  const heading=document.createElement('span')
  heading.className='name'
  heading.textContent=item.name
  const line=document.createElement('span')
  line.className='tease'
  line.textContent=item.title
  const meta=document.createElement('small')
  meta.textContent=`${item.mode}  ·  ${item.bodies} ${item.bodies===1?'body':'bodies'}`
  card.append(image,meta,heading,line)
  card.onclick=()=>view(item)
  return card
}
function show(){
  const q=field.value.toLocaleLowerCase().trim()
  const results=items.filter(w=>(filter==='all'||w.mode===filter)&&
    [w.name,w.title,w.description,w.start,w.by].some(t=>t.toLocaleLowerCase().includes(q)))
  const limited=!expanded&&!q&&results.length>6
  list.replaceChildren(...(limited?results.slice(0,6):results).map(card))
  find('#empty').hidden=results.length>0
  more.hidden=!limited
  more.textContent='Show all '+results.length+' worlds'
}
for(const button of filters)button.onclick=()=>{
  for(const b of filters)b.setAttribute('aria-pressed',String(b===button))
  filter=button.dataset.mode!
  expanded=false
  show()
}
more.onclick=()=>{
  expanded=true
  show()
  list.querySelectorAll('button')[6]?.focus({preventScroll:true})
}
field.oninput=()=>{expanded=false;show()}
show()
const copy=find('#copy')
copy.onclick=async()=>{
  const text=find('#example')
  try{
    await navigator.clipboard.writeText(text.textContent!)
    copy.textContent='Copied ✓'
  }catch{
    window.getSelection()?.selectAllChildren(text)
    copy.textContent='Select and copy the prompt'
  }
  setTimeout(()=>{copy.textContent='Copy prompt'},2700)
}
