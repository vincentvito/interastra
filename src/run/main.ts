import {metrics} from '../analytics.ts'
import {createSupportDialog} from '../donations.ts'
import '../supportDialog.css'
import {speedLimit} from './motion.ts'
import {Run,step,clamp,daySeed,sector,sectors,survivalTime} from './course.ts'
import {stage} from './scene.ts'
import {AudioDeck} from './sound.ts'
import {FlightTape,pace,saveGhost,loadGhost,type Recording} from './recorder.ts'
import {Replay,type Cue} from './replay.ts'
import {saveClip,type Movie} from './clip.ts'
import {drag,keyboard,pilotKeys} from './steering.ts'
import {canEnterRun} from './access.ts'
import {orbitAccess} from '../orbitAccess.ts'

const el=(id:string)=>document.getElementById(id)!
const button=(id:string)=>el(id) as HTMLButtonElement
const canvas=el('flight') as HTMLCanvasElement
const compact=matchMedia('(pointer:coarse)')
const reduce=matchMedia('(prefers-reduced-motion: reduce)')
const audio=new AudioDeck()
type State='loading'|'title'|'help'|'flying'|'paused'|'result'|'replay'|'failed'
let state:State='loading'
let run=new Run(daySeed())
let game:Awaited<ReturnType<typeof stage>>
let last=0,accumulator=0,clock=0,transition=1,lastPaint=0
let best=0,toastUntil=0,recordUntil=0
let tape=new FlightTape(),ghost:Recording|undefined=loadGhost(run.course.seed)
let cues:Cue[]=[],ghostOn=false,impactTime=0
let replay:Replay|undefined,movie:Movie|undefined
let newBest=false
try{ghostOn=localStorage.getItem('interastra.run.ghostOn')==='1'}catch{}
const recordKey='interastra.run.survival.1'
try{
  const value=Number(localStorage.getItem(recordKey))
  if(Number.isFinite(value)&&value>0)best=value
}catch{}
const target={x:0,y:0}
const keys=new Set<string>()
let pointer:number|undefined,move:ReturnType<typeof drag>|undefined
const km=(s:number)=>(s/1000).toFixed(2)
function text(id:string,value:string){
  const node=el(id)
  if(node.textContent!==value)node.textContent=value
}
function icon(id:string,svg:string,label:string,key:string){
  const node=button(id)
  node.querySelector('use')!.setAttribute('href','#'+svg)
  node.title=label+' ('+key+')'
  node.setAttribute('aria-label',label)
}
function volume(){
  icon('sound',audio.enabled?'volume':'muted',audio.enabled?'Mute sound':'Enable sound','M')
}
volume()
button('sound').hidden=typeof AudioContext==='undefined'
button('sound').onclick=()=>{audio.toggle();volume()}
if(document.fullscreenEnabled){
  el('fullscreen').hidden=false
  button('fullscreen').onclick=()=>void (document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()).catch(()=>{})
  document.addEventListener('fullscreenchange',()=>{
    const active=!!document.fullscreenElement
    icon('fullscreen',active?'shrink':'expand',active?'Exit fullscreen':'Enter fullscreen','F')
  })
}
function ghostLabel(){
  el('ghost-toggle').hidden=!ghost
  button('ghost-toggle').setAttribute('aria-pressed',String(ghostOn))
  button('ghost-toggle').querySelector('span')!.textContent=ghostOn?'Ghost on':'Ghost off'
}
button('ghost-toggle').onclick=()=>{
  ghostOn=!ghostOn
  try{localStorage.setItem('interastra.run.ghostOn',ghostOn?'1':'0')}catch{}
  ghostLabel()
}
function resetInput(){
  keys.clear()
  target.x=run.pose.x;target.y=run.pose.y
  pointer=undefined
  move=undefined
}
function show(next:State){
  resetInput()
  state=next
  document.body.dataset.state=next
  const racing=next==='flying'
  const title=next==='title'||next==='loading'
  el('menu').hidden=el('daily').hidden=!title
  document.querySelector<HTMLElement>('.brand')!.hidden=racing
  el('pause').hidden=!racing
  el('cockpit').hidden=!racing&&next!=='replay'
  el('stop-replay').hidden=next!=='replay'
  el('eyebrow').hidden=el('finish-actions').hidden=next!=='result'
  el('manual-copy').hidden=true
  text('share-status','')
  ghostLabel()
  el('failure').hidden=next!=='failed'
  el('panel').hidden=!['help','paused','result'].includes(next)
  text('best',survivalTime(best))
  text('date',new Date().toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'}))
  if(!racing)audio.drive()
  if(document.activeElement instanceof HTMLButtonElement)document.activeElement.blur()
  last=0
  lastPaint=0
}
function panel(heading:string,summary:string,label:string,action:()=>void){
  text('heading',heading)
  text('announce',heading)
  text('summary',summary)
  text('go',label)
  button('go').onclick=action
}
function clearMovie(){
  if(movie)URL.revokeObjectURL(movie.url)
  movie=undefined
  el('save-clip').hidden=true
}
function courseToday(){
  run=new Run(daySeed())
  if(ghost?.seed!==run.course.seed)ghost=loadGhost(run.course.seed)
}
function home(){
  transition=1
  courseToday()
  clearMovie()
  show('title')
}
function hint(){
  return compact.matches?'Drag and hold to steer · Lift to level out':'Mouse or WASD  ·  ↓ / S pulls up'
}
function help(){
  show('help')
  const controls=compact.matches?'Drag anywhere. Hold to keep steering and lift to fly straight.':'Use the mouse, arrows or WASD. Drag and hold to keep turning. ↓ or S climbs. ↑ or W dives.'
  panel('How to play',controls+'\n\nFly through any gap. Stay alive as long as you can. Ice glows amber on a collision course. A close pass gives you a burst of speed.\n\nA new course opens daily at midnight UTC.','Start run',start)
}
function start(){
  const fromTitle=state==='title'||state==='help'
  courseToday()
  clearMovie()
  tape=new FlightTape()
  tape.record(run.pose)
  impactTime=0;cues=[]
  target.x=target.y=accumulator=toastUntil=recordUntil=0
  transition=fromTitle&&!reduce.matches?1:0
  show('flying')
  metrics.game('gameStart','saturn-run')
  audio.unlock();audio.cue('start')
  text('hint',hint())
}
function pause(){
  if(state!=='flying')return
  show('paused')
  panel('Paused',survivalTime(run.pose.t)+'  ·  '+sectors[sector(run.pose.s)],'Resume',resume)
}
function resume(){
  show('flying')
  audio.unlock()
}
function result(){
  metrics.game('gameFinish','saturn-run')
  try{
    const value=Number(localStorage.getItem(recordKey))
    if(Number.isFinite(value))best=Math.max(value,best)
  }catch{}
  newBest=run.pose.t>best
  if(newBest){
    best=run.pose.t
    try{localStorage.setItem(recordKey,String(best))}catch{}
  }
  if(!ghost||run.pose.t>ghost.seconds){
    ghost={seed:run.course.seed,seconds:run.pose.t,points:tape.points}
    saveGhost(ghost)
  }
  scorecard()
}
function scorecard(){
  show('result')
  text('eyebrow',newBest?'New personal best':'Best  '+survivalTime(best))
  const count=(n:number,noun:string)=>n+' '+noun+(n===1?'':'s')
  panel(survivalTime(run.pose.t),km(run.pose.s)+' km  ·  '+count(run.skims,'skim')+'  ·  '+Math.round(run.topSpeed)+' m/s peak','Try again',start)
  button('share-score').querySelector('span')!.textContent=typeof navigator.share==='function'?'Share score':'Copy score'
}
function watch(){
  if(!tape.duration||state!=='result')return
  audio.unlock()
  replay=new Replay(tape,cues,canvas,audio,!movie)
  show('replay')
  el('feedback').hidden=el('hint').hidden=true
  text('stageName','Replay')
  text('chain','')
}
function stopReplay(keep=false){
  if(!replay)return
  const old=replay,source=run
  replay=undefined
  impactTime=1
  scorecard()
  void old.close(keep).then(result=>{
    if(!result)return
    if(source!==run||movie){URL.revokeObjectURL(result.url);return}
    movie=result;el('save-clip').hidden=false
  })
}
button('watch').onclick=watch
const supportDialog=createSupportDialog(()=>metrics.donate('menu'),id=>metrics.donate(id))
button('support-run').onclick=()=>supportDialog.open()
button('stop-replay').onclick=()=>stopReplay()
button('save-clip').onclick=()=>{if(movie)saveClip(movie)}
button('share-score').onclick=async()=>{
  const day=String(run.course.seed)
  const date=new Date(Date.UTC(+day.slice(0,4),+day.slice(4,6)-1,+day.slice(6)))
  const dayLabel=date.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})
  const score='Saturn Run · '+dayLabel+'\nI survived '+survivalTime(run.pose.t)+'. Can you last longer?'
  const share={title:'Saturn Run · Interastra',text:score}
  if(navigator.share){
    try{
      const file=movie?new File([movie.blob],movie.name,{type:movie.blob.type}):undefined
      if(file&&navigator.canShare?.({files:[file]}))await navigator.share({...share,files:[file]})
      else await navigator.share(share)
      return
    }catch(error){if(error instanceof Error&&error.name==='AbortError')return}
  }
  try{await navigator.clipboard.writeText(score);text('share-status','Score copied')}
  catch{
    const area=el('manual-copy') as HTMLTextAreaElement
    area.value=score;area.hidden=false;area.select()
  }
}
function failure(message:string){
  if(replay)stopReplay()
  show('failed')
  text('message',message)
  button('reload').onclick=()=>location.reload()
}
button('back').onclick=home
button('start').onclick=start
button('instructions').onclick=help
button('pause').onclick=pause
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){
    if(state==='replay')stopReplay()
    else pause()
  }
  last=0
})
window.addEventListener('blur',pause)
matchMedia('(orientation: portrait)').addEventListener('change',()=>{
  if(compact.matches&&state==='flying')pause()
})
window.addEventListener('resize',()=>{
  move=undefined
  game?.resize()
  lastPaint=0
  if(game&&state==='paused')game.draw(run.pose,run.course,run.pose.t,transition,{calm:reduce.matches})
})
window.addEventListener('keydown',e=>{
  if(e.altKey||e.metaKey||e.ctrlKey||state==='loading'||state==='failed')return
  if((e.code==='Space'||e.code==='Enter')&&(e.target instanceof HTMLButtonElement||e.target instanceof HTMLAnchorElement))return
  if(state==='flying'&&pilotKeys.includes(e.code)){
    keys.add(e.code);e.preventDefault();return
  }
  if(e.repeat)return
  if(e.code==='Escape'||e.code==='KeyP'){
    if(state==='replay')stopReplay()
    else if(state==='flying')pause()
    else if(state==='paused')resume()
    else if(state==='help'||state==='result')home()
  }else if(e.code==='KeyM')button('sound').click()
  else if(e.code==='KeyF')button('fullscreen').click()
  else if(e.code==='Space'||e.code==='Enter'){
    if(state==='title'||state==='result'||state==='help')start()
    else if(state==='paused')resume()
    else if(state==='replay')stopReplay()
    else pause()
  }else if(e.code==='KeyR'&&(state==='result'||state==='paused'))start()
  else return
  e.preventDefault()
})
window.addEventListener('keyup',e=>keys.delete(e.code))
function anchor(e:PointerEvent,held:boolean){
  return drag(innerWidth,innerHeight,e.pointerType!=='mouse',{x:e.clientX,y:e.clientY},held)
}
canvas.onpointerdown=e=>{
  if(state!=='flying'||!e.isPrimary||e.button!==0)return
  try{canvas.setPointerCapture(e.pointerId)}catch{/* The canvas already fills the viewport. */}
  pointer=e.pointerId;move=anchor(e,true)
}
canvas.onpointermove=e=>{
  if(state!=='flying'||!e.isPrimary||e.pointerType!=='mouse'&&e.pointerId!==pointer)return
  if(!move)move=anchor(e,pointer===e.pointerId)
  move.move(e.clientX,e.clientY,target)
}
canvas.onpointerleave=()=>{if(pointer===undefined)move=undefined}
canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
  if(e.pointerId===pointer){pointer=undefined;move=undefined}
}
function tick(){
  if(keys.size&&keyboard(keys,target,step,run.pose.speed))move=undefined
  else move?.tick(target,step,run.pose.speed)
  // Large pointer jumps should never queue seconds of movement.
  const p=run.pose
  const gap=Math.hypot(target.x-p.x,target.y-p.y)
  if(gap>78){
    target.x=p.x+(target.x-p.x)*78/gap
    target.y=p.y+(target.y-p.y)*78/gap
  }
  const event=run.tick(target)
  tape.record(run.pose)
  if(best&&!recordUntil&&run.pose.t>best&&!run.crashed){
    recordUntil=run.pose.t+.94
    toastUntil=recordUntil
    text('feedback','New best')
    audio.cue('record')
  }
  if(!event)return
  if(cues.length>32)cues.shift()
  cues.push({t:run.pose.t,chain:run.chain,event})
  audio.cue(event,run.chain)
  if(event==='crash'){result();return}
  if(run.pose.t<recordUntil)return
  toastUntil=run.pose.t+.62
  text('feedback',run.chain>1?'Skim ×'+run.chain:'Skim boost')
}
function meters(p=run.pose){
  text('speed',Math.round(p.speed).toString())
  text('elapsed',survivalTime(p.t))
  text('distance',km(p.s))
  el('throttle').style.transform='scaleX('+clamp(p.speed/speedLimit,0,1)+')'
}
function instruments(){
  const p=run.pose
  meters()
  text('stageName',sectors[sector(p.s)])
  text('chain',run.skims?run.skims+(run.skims===1?' skim':' skims'):'')
  el('hint').hidden=p.t>3.25
  el('feedback').hidden=p.t>toastUntil||!toastUntil
  audio.drive(p)
}
function frame(now:number){
  if(state==='failed')return
  requestAnimationFrame(frame)
  if(document.hidden||state==='paused')return
  const flying=state==='flying'
  if(!flying&&!replay&&lastPaint&&(reduce.matches||now-lastPaint<32))return
  const dt=last?Math.min(.12,(now-last)*.001):0
  last=lastPaint=now
  clock+=dt
  const calm=reduce.matches
  if(replay){
    replay.advance(dt,audio)
    const {pose,hit,progress}=replay
    meters(pose)
    game.draw(pose,run.course,pose.t,0,{calm,tape,replay:progress,impact:Math.max(0,hit),contact:hit>=0?run.contact:undefined})
    if(replay.paint())stopReplay(true)
    return
  }
  if(flying){
    if(transition>0)transition=Math.max(0,transition-dt/.68)
    else{
      if(dt>0)game.budget(dt)
      accumulator+=dt
      while(accumulator>=step&&!run.crashed){tick();accumulator-=step}
    }
    if(!run.crashed)instruments()
  }
  const blend=transition*transition*(3-2*transition)
  const p=run.pose
  const other=ghost&&ghostOn&&!run.crashed&&flying?pace(ghost,p.t):undefined
  if(run.crashed)impactTime+=dt
  game.draw(p,run.course,blend&&!calm?clock:p.t,blend,{calm,tape,impact:impactTime,contact:run.contact,ghost:other})
}
async function boot(){
  canvas.addEventListener('webglcontextlost',e=>{
    e.preventDefault();failure('The graphics context was interrupted. Reload to restart the simulator.')
  })
  try{
    game=await stage(canvas)
    game.draw(run.pose,run.course,0,1)
    if(document.body.dataset.state==='failed')return
    button('start').disabled=false
    button('instructions').disabled=false
    button('start').querySelector('span')!.textContent='Start run'
    home()
    requestAnimationFrame(frame)
  }catch(error){
    console.error(error)
    failure('Saturn Run needs WebGL 2. Enable hardware acceleration and reload in a recent browser.')
  }
}
if(orbitAccess(raw=>canEnterRun(location.hostname,raw)))void boot()
else{
  failure('Choose Saturn on the cockpit map and fly there at light speed or via wormhole. Saturn Run opens once you arrive in orbit.')
  button('reload').textContent='Go to flight'
  button('reload').onclick=()=>location.assign('/')
}
