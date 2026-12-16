import {metrics} from '../analytics.ts'
import {AudioBus} from './sound.ts'
import {Attempt,Replay,finish,advice,lineCue} from './session.ts'
import {tick,degrees} from './physics.ts'
import {Race,field} from './race.ts'
import {clamp,finishLine,remaining,shoulder} from './terrain.ts'
import {stage,snapshot} from './scene.ts'
import {Pad} from './pad.ts'
import {LoopAttempt,steerCue,turboSeconds,recoverySeconds} from './arcade.ts'
import {CircuitRace} from './pack.ts'
import {jumps,length,sector} from './circuit.ts'
import {Moonshot} from './moonshot.ts'
import {fieldCount,tankSeconds} from './basin.ts'
import {lapMap} from './lapMap.ts'

const el=(id:string)=>document.getElementById(id)!
const btn=(id:string)=>el(id) as HTMLButtonElement
const text=(id:string,s:string)=>{if(el(id).textContent!==s)el(id).textContent=s}
const canvas=el('view') as HTMLCanvasElement
const audio=new AudioBus()
const pad=new Pad()
const primary=btn('start'),secondary=btn('secondary')
const coarse=matchMedia('(pointer:coarse)')
let scene:Awaited<ReturnType<typeof stage>>
type Mode='loading'|'title'|'help'|'driving'|'paused'|'result'|'error'
let state:Mode='loading',speed=70
let best=Infinity
const query=new URLSearchParams(location.search)
const moonshot=query.has('moonshot')
const loop=!moonshot&&!query.has('sprint')
const ordinal=['','1st','2nd','3rd','4th']
const metres=(m:number)=>Math.round(m).toLocaleString('en-US')+' m'
const courseTitle=moonshot?'Kepler Rim':loop?'Earthlight Circuit':'Earthlight Drop'
const jumpTitle=loop?'Big jump':'Straight jump'
const raceMode=(a:Attempt):a is Race|CircuitRace=>a instanceof Race||a instanceof CircuitRace
const drawMap=lapMap(el('lapMap') as HTMLCanvasElement)
document.body.dataset.loop=String(loop)
document.body.dataset.moonshot=String(moonshot)
if(moonshot){
  document.title='Moonshot · Interastra'
  document.querySelector('.wordmark')!.setAttribute('aria-label','Moonshot')
  canvas.setAttribute('aria-label','Moonshot solo distance challenge at Kepler Rim')
  text('blurb','Dodge rocks and craters. Hold '+(coarse.matches?'Boost':'Space')+' to fire the jets and jump as far as you can.')
  text('courseTitle',courseTitle)
  el('assist').hidden=true
  el('jet').hidden=false
  for(const button of document.querySelectorAll<HTMLButtonElement>('[data-key="KeyS"],[data-key="KeyW"]'))button.hidden=true
}
if(loop){
  text('blurb','Race one 5.23 km lap against three astronauts.')
  el('settings').insertBefore(btn('quick'),btn('assist'))
  text('quickText','Jump practice')
  btn('quick').title=jumpTitle+' (J)'
  text('courseTitle',courseTitle)
  canvas.setAttribute('aria-label','Moon Rally on Earthlight Circuit')
  el('drift').hidden=false
}
const bestKey=moonshot?'interastra.moonshot.1.distance':loop?'interastra.circuit.1.best':'interastra.earthlight.1.best'
try{
  const record=Number(localStorage.getItem(bestKey))
  if(Number.isFinite(record)&&record>0)best=record
}catch{}
function format(seconds:number){
  const hundredths=Math.round(seconds*100)
  if(loop&&hundredths>=6000)return Math.floor(hundredths/6000)+':'+((hundredths%6000)/100).toFixed(2).padStart(5,'0')
  return seconds.toFixed(2)+' s'
}
let run=new Attempt(),previous=snapshot(run.rover),current=previous
function pose(){return snapshot(run.rover,raceMode(run)?run.opponents:undefined)}
function wake(){
  scene.trail.tickWake(run.rover)
  if(raceMode(run))for(let i=1;i<run.grid.length;i++){
    const car=run.grid[i]
    if(!car.completed||car.rover.s<(loop?length+70:finishLine+90))scene.trail.tickWake(car.rover,i)
  }
}
let finishPose:ReturnType<typeof pose>|undefined
let replay:Replay|undefined
let auto=false,manual=false,last=0,accumulator=0
let fast=false,layout=-1
function canSpeedUp(){
  if(!(run instanceof Moonshot)||replay||run.wreck)return false
  const r=run.rover
  return r.flying&&!r.fuel&&r.flightTime>1.5&&r.clearance>Math.max(22,-r.velocity.y*2.4)
}
function accelerateTime(){
  if(state==='driving'&&canSpeedUp())fast=!fast
}
btn('fast').onclick=accelerateTime
let redraw=true,lastDraw=0
const keys=new Set<string>()
const held=new Map<number,HTMLElement>()
// Latch a single press until the next physics tick. Short keyboard taps
// and a second finger beside a held steering button must work equally.
let turboPending=false
function fireTurbo(){
  if(state==='driving'&&run instanceof LoopAttempt&&!replay&&!run.wreck&&
     !run.rover.recovery&&run.rover.turboAt===undefined)turboPending=true
}
btn('turbo').onclick=fireTurbo
btn('turbo').onpointerdown=e=>{if(e.button===0){e.preventDefault();fireTurbo()}}
function resetInput(keepThrottle=false){
  turboPending=false
  for(const key of keys)if(!keepThrottle||key!=='KeyW'&&key!=='ArrowUp')keys.delete(key)
  for(const [id,button] of held){
    if(keepThrottle&&button.dataset.key==='KeyW')continue
    button.classList.remove('held')
    held.delete(id)
  }
}
function mode(next:Mode){
  redraw=true
  state=next;document.body.dataset.state=next
  const driving=next==='driving',menu=next==='title'||next==='loading'
  document.querySelector('main')!.hidden=driving
  document.querySelector('footer')!.hidden=driving
  el('menu').hidden=!menu;el('brand').hidden=driving;el('hud').hidden=!driving
  el('pause').hidden=!driving
  el('reset').hidden=!driving||!!replay||!!run.wreck
  el('stop').hidden=!driving||!replay
  el('watch').hidden=next!=='result'||!run.replayable
  el('wreck').hidden=!driving||!run.wreck
  el('standings').hidden=next!=='result'||!raceMode(run)
  el('touch').hidden=!driving||!coarse.matches||!!replay||!!run.wreck
  el('panel').hidden=menu
  el('settings').hidden=driving||next==='error'||!!replay
  el('roll').hidden=loop||moonshot||next!=='help'&&(next!=='result'||run.trial)
  el('controls').hidden=!menu
  el('longJump').hidden=!loop||!menu
  el('toRally').hidden=!moonshot||!menu
  el('trial').hidden=el('quick').hidden=moonshot||!menu
  el('best').hidden=!Number.isFinite(best)||(!menu&&(next!=='result'||!run.trial||raceMode(run)))
  text('best',Number.isFinite(best)?'Best '+(moonshot?metres(best):format(best)):'')
  el('stats').hidden=next!=='result'||!run.rover.landing||raceMode(run)
  el('actions').hidden=next==='error'
  primary.querySelector('span')!.textContent=next==='result'?(raceMode(run)?'Race again':run.trial?'Try again':'Jump again'):next==='paused'?'Resume':moonshot?'Start jump':next==='help'&&!loop?jumpTitle:'Race'
  secondary.hidden=menu
  secondary.textContent=replay?'Exit replay':'Menu'
  primary.querySelector('use')!.setAttribute('href',next==='result'?'#retry':'#play')
  if(document.activeElement instanceof HTMLButtonElement)document.activeElement.blur()
  last=0
  if(!driving){resetInput();audio.drive()}
}
function panel(title:string,sub:string,desc:string){
  text('eyebrow',sub);text('heading',title);text('summary',desc);text('live',title)
}
type Start='race'|'trial'|'jump'
function start(assisted=true,kind:Start=state==='title'||state==='help'||raceMode(run)?'race':run.trial?'trial':'jump'){
  if(!scene)return
  replay=undefined
  turboPending=false
  audio.ready()
  scene.trail.reset()
  metrics.game('gameStart',moonshot?'moonshot':'moon-rally')
  const seed=Math.floor(Math.random()*2**32)
  // Retry the same field after a crash. A fresh start or a completed jump
  // shuffles the course. Never move obstacles underneath an active run.
  if(moonshot&&!run.wreck){
    layout=layout<0?seed%fieldCount:(layout+1+seed%(fieldCount-1))%fieldCount
  }
  run=moonshot?new Moonshot(layout):loop?(kind==='race'?new CircuitRace(seed):new LoopAttempt(kind==='jump')):
    kind==='race'?new Race(seed):kind==='trial'?new Attempt(36,true):new Attempt(speed)
  finishPose=undefined
  previous=current=pose()
  document.body.dataset.wreck='false'
  text('live',moonshot?'Moonshot':courseTitle)
  accumulator=0;auto=assisted
  if(moonshot)scene.markBest(best)
  fast=false
  mode('driving')
}
function watch(){
  if(state!=='result'||!run.replayable)return
  replay=new Replay(run)
  run=replay.attempt
  scene.trail.reset()
  while(run.rover.time<replay.start){
    replay.step()
    wake()
  }
  previous=current=pose()
  accumulator=0
  audio.ready()
  mode('driving')
}
function stop(){
  if(!replay)return
  if(!run.result)scene.trail.reset()
  run=replay.source
  replay=undefined
  previous=current=finishPose??pose()
  accumulator=0
  result(false)
}
btn('watch').onclick=watch
btn('stop').onclick=stop
function pause(){
  if(state!=='driving')return
  mode('paused')
  panel('Paused',courseTitle,replay?'Resume the replay or return to your result.':'Resume this run or press R to start again.')
}
function resume(){
  audio.unlock()
  mode('driving')
}
function action(){
  if(state==='paused')resume()
  else if(state==='driving')pause()
  else if(state==='help'&&!loop)start(true,'jump')
  else start()
}
primary.onclick=action
btn('quick').onclick=()=>start(true,'jump')
btn('trial').onclick=()=>start(true,'trial')
btn('controls').onclick=()=>{
  mode('help')
  if(moonshot){
    const steer=pad.active?'the left stick':coarse.matches?'the arrows':'A / D or the arrows'
    const jet=pad.active?'LB':coarse.matches?'Boost':'Space'
    panel('Long jump',courseTitle,'Steer with '+steer+'. Three hits wreck the rover. A head-on collision at full boost can do it in one.\n\nHold '+jet+' for '+tankSeconds+' seconds of thrust. Score from takeoff to first contact.')
    return
  }
  if(loop){
    const keys=pad.active?'Left stick   Steer     LB   Drift     X   Turbo\nRT / LT   Drive, brake or pitch\nA   Race     Y   Retry     Menu   Pause':coarse.matches?
      'Use the arrows to steer. Hold Drift through a turn and release for a boost. Tap Turbo once per race.':
      'A / D   Steer     Shift   Drift     Space   Turbo\nW / S   Drive, brake or pitch     T   Pitch assist\nR   Retry     Esc   Pause     P   Replay'
    const tip=coarse.matches?'':'Tap turbo once per race. Release a drift for a smaller boost. '
    panel('Controls',courseTitle,keys+'\n\n'+tip+'Land before the orange line. Miss it or leave the track and lose '+recoverySeconds+' seconds.')
    return
  }
  panel('Controls','Earthlight Drop',pad.active?
    'Left stick   Steer     RT   Drive     LT   Brake\nA   Race     X   Jump     Y   Retry     Menu   Pause\n\nUse the triggers in flight to pitch up or down. The right shoulder button toggles pitch assistance.':coarse.matches?
    'Steer toward the amber diamond with the arrows. Tap Drive or Brake to take over from auto throttle. In flight tap Up or Down to aim for −13°.':
    'W / ↑   Drive     S / ↓   Brake     A / D   Steer\nR   Retry     Esc   Pause     T   Pitch assist\nI   Time trial     J   Jump     P   Replay\n\nSteer toward the amber diamond until it turns white. In flight, release W and tap W or S to match the −13° slope.')
}
secondary.onclick=()=>{
  if(replay){stop();return}
  scene.trail.reset();run=new Attempt(speed);previous=current=pose();finishPose=undefined
  document.body.dataset.wreck='false'
  mode('title')
}
btn('reset').onclick=btn('again').onclick=()=>{resetInput();start()}
btn('leave').onclick=()=>secondary.click()
btn('pause').onclick=pause
function toggleAssist(){
  manual=!manual
  btn('assist').setAttribute('aria-pressed',String(!manual))
  btn('assist').querySelector('span')!.textContent=manual?'Off':'On'
}
btn('assist').onclick=toggleAssist
function volume(){
  const b=btn('sound')
  b.hidden=typeof AudioContext==='undefined'
  b.querySelector('use')!.setAttribute('href',audio.enabled?'#speaker':'#muted')
  const label=audio.enabled?'Mute sound':'Enable sound'
  b.setAttribute('aria-label',label)
  b.title=label+' (M)'
}
volume()
btn('sound').onclick=()=>{audio.toggle();volume()}
function roll(delta:number){
  speed=clamp(speed+delta,60,84)
  text('rolling',speed+' km/h')
  btn('slower').disabled=speed===60;btn('faster').disabled=speed===84
}
btn('slower').onclick=()=>roll(-2)
btn('faster').onclick=()=>roll(2)
const full=()=>void (document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()).catch(()=>{})
if(document.fullscreenEnabled){btn('screen').hidden=false;btn('screen').onclick=full}
const keysUsed=[...(loop?['ShiftLeft','ShiftRight']:[]),'KeyA','KeyD','KeyW','KeyS','ArrowLeft','ArrowRight','ArrowDown','ArrowUp']
window.addEventListener('keydown',e=>{
  if(e.metaKey||e.altKey||e.ctrlKey||!scene)return
  pad.active=false
  if((e.code==='Enter'||e.code==='Space')&&(e.target instanceof HTMLButtonElement||e.target instanceof HTMLAnchorElement)&&!((moonshot||loop)&&state==='driving'&&e.code==='Space'))return
  if(keysUsed.includes(e.code)||e.code==='Space')e.preventDefault()
  if(e.repeat)return
  if(e.code==='Escape'){
    if(state==='paused')resume()
    else if(state==='help')mode('title')
    else pause()
  }
  if(moonshot&&e.code.startsWith('Shift'))accelerateTime()
  if(e.code==='KeyM')btn('sound').click()
  if(e.code==='KeyT'&&!replay&&!moonshot)toggleAssist()
  if(e.code==='KeyP')replay?stop():watch()
  if(e.code==='KeyJ'&&['title','help','result'].includes(state))start(true,'jump')
  if(e.code==='KeyI'&&!moonshot&&['title','help','result'].includes(state))start(true,'trial')
  if(e.code==='KeyF'&&document.fullscreenEnabled)full()
  if(e.code==='KeyR')start(!keys.has('KeyW')&&!keys.has('ArrowUp'))
  if(e.code==='Space'){
    if(loop&&state==='driving'&&!run.wreck)fireTurbo()
    else if(moonshot&&state==='driving'){
      if(!replay&&!run.wreck)keys.add(e.code)
    }else action()
  }
  if(!keysUsed.includes(e.code)||replay)return
  if(!el('roll').hidden&&(e.code==='ArrowLeft'||e.code==='ArrowRight'))roll(e.code==='ArrowLeft'?-2:2)
  if(state==='title'&&!e.code.startsWith('Shift'))start(e.code!=='KeyW'&&e.code!=='ArrowUp')
  if(state==='driving'){
    if(['KeyW','KeyS','ArrowUp','ArrowDown'].includes(e.code)&&!inFlight())auto=false
    keys.add(e.code)
  }
})
window.addEventListener('keyup',e=>keys.delete(e.code))
for(const button of document.querySelectorAll<HTMLElement>('[data-key]')){
  button.onpointerdown=e=>{
    if(state!=='driving')return
    pad.active=false
    e.preventDefault()
    button.setPointerCapture(e.pointerId)
    if((button.dataset.key==='KeyW'||button.dataset.key==='KeyS')&&!inFlight())auto=false
    held.set(e.pointerId,button);button.classList.add('held')
  }
  button.onpointerup=button.onpointercancel=button.onlostpointercapture=e=>{
    held.delete(e.pointerId)
    if(!Array.from(held.values()).includes(button))button.classList.remove('held')
  }
}
function down(key:string,arrow:string){
  return keys.has(key)||keys.has(arrow)||Array.from(held.values()).some(b=>b.dataset.key===key)
}
function inFlight(){return !!run.rover.launch&&!run.rover.landing}
function input(){
  const airborne=inFlight()
  const steer=Number(down('KeyD','ArrowRight'))-Number(down('KeyA','ArrowLeft'))
  if(moonshot){
    const brake=down('KeyS','ArrowDown')
    const pedal=airborne?(brake?-1:down('KeyW','ArrowUp')?1:pad.pedal):brake||pad.pedal<-.1?-1:1
    return {pedal,steer:steer||pad.steer,boost:down('Space','Space')||pad.drift}
  }
  if(pad.pedal&&!airborne)auto=false
  const boost=turboPending
  turboPending=false
  return {manual,pedal:down('KeyS','ArrowDown')?-1:(auto&&!airborne)||down('KeyW','ArrowUp')?1:pad.pedal,
    boost,drift:loop&&(down('ShiftLeft','ShiftRight')||pad.drift),steer:steer||pad.steer}
}
function controller(){
  const command=pad.poll()
  if(!command||document.hidden||!document.hasFocus())return
  if(command==='pause'){if(state==='paused')resume();else pause()}
  if(command==='go'&&state!=='driving')action()
  if(command==='retry')start()
  if(command==='jump'&&state==='driving'){if(loop)fireTurbo();else accelerateTime()}
  if(command==='jump'&&state==='title')start(true,'jump')
  if(command==='jump'&&state==='result')watch()
  if(command==='pitch'&&!replay&&!moonshot)toggleAssist()
  if(command==='back'){
    if(replay)stop()
    else if(state==='driving')pause()
    else if(state!=='title')secondary.click()
  }
}
window.addEventListener('blur',pause)
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()})
function result(chime=true){
  if(chime)metrics.game('gameFinish',moonshot?'moonshot':'moon-rally')
  const r=run.rover,status=run.result!
  if(run instanceof Moonshot){
    if(chime&&(!Number.isFinite(best)||r.range>best)){
      best=r.range
      try{localStorage.setItem(bestKey,String(best))}catch{}
    }
    mode('result')
    if(chime)audio.finish(true)
    const hits=run.course.strikes.size
    const line=hits?hits+(hits===1?' impact':' impacts'):'Clean approach'
    const high=metres(r.peakClearance)+' above the basin'
    panel(metres(r.range),r.range===best?'Personal best':'Long jump',line+' · '+high)
    jumpStats('Best',best,r.flightTime,r.launch!.speed)
    return
  }
  const record=run.completed&&!raceMode(run)&&run.finishTime<best
  if(record){
    best=run.finishTime
    try{localStorage.setItem(bestKey,String(best))}catch{}
  }
  mode('result')
  if(chime)audio.finish(run.trial?run.completed:status==='soft')
  let summary=advice[status]
  if(r.landing){
    const diff=(r.landing.pitch-r.landing.slope)*degrees
    if(status==='soft')summary=Math.round(r.peakClearance)+' m above the crater floor · '+Math.round(r.peakCompression*100)+' cm of suspension travel'
    if(status==='heavy'&&Math.abs(diff)>7)summary='Nose '+Math.round(Math.abs(diff))+'° too '+(diff>0?'high. Tap '+(coarse.matches?'Down':'S'):'low. Tap '+(coarse.matches?'Up':'W'))+' in flight to match the slope.'
  }
  if(run.trial&&status==='miss'){
    summary=r.landing?'Turn left after landing and aim between the finish posts.':'Steer toward the amber diamond. Ease off when it turns white.'
  }else if(status==='heavy'&&r.landing&&Math.abs(r.landing.slope-r.landing.pitch)*degrees<=7){
    summary='Lift a little before the lip. Aim for 94–98 km/h at takeoff.'
  }
  if(run instanceof LoopAttempt){
    const best=run.rover.flights[0]
    const distance=Math.round(best.range)+' m'
    const drift=Math.round(run.rover.bestSlide)+' m drift'
    if(run instanceof CircuitRace){
      const delay=run.rover.recoveries*recoverySeconds
      panel(ordinal[run.place]+' place',courseTitle+' · One lap',format(run.finishTime)+' · '+distance+' jump · '+(delay?delay+' s off track':drift))
      standings(run)
    }else if(run.completed){
      panel(format(run.finishTime),record?'Personal best':courseTitle,'5.23 km · '+drift+' · '+run.rover.boosts+' boosts')
    }else panel(finish[status],'Earthlight Drop',Math.round(best.rise)+' m above takeoff · '+Math.round(best.clearance)+' m above the crater floor')
    jumpStats('Big jump',best.range,best.landing.time-best.launch.time,best.launch.speed)
    return
  }
  if(raceMode(run)){
    const place=run.place
    const distance=Math.round(r.range)+' m jump'
    panel(ordinal[place]+' place','Earthlight Drop',format(run.finishTime)+' · '+distance+' · '+r.flightTime.toFixed(1)+' s airborne')
    standings(run)
  }else if(run.completed)panel(format(run.finishTime),record?'Personal best':'Finish time',finish[status]+' · '+Math.round(r.speed*3.6)+' km/h at the line')
  else panel(finish[status],'Earthlight Drop',summary)
  if(r.landing)jumpStats('Distance',r.range,r.flightTime,r.launch!.speed)
}
function jumpStats(title:string,distance:number,duration:number,speed:number){
  const stats=el('stats')
  stats.replaceChildren()
  for(const [name,val] of [[title,Math.round(distance)+' m'],['Airtime',duration.toFixed(1)+' s'],['Takeoff',Math.round(speed*3.6)+' km/h']]){
    const line=document.createElement('div')
    const label=document.createElement('small'),v=document.createElement('strong')
    label.textContent=name;v.textContent=val;line.append(label,v);stats.append(line)
  }
}
const ranks=field.map((entry,i)=>{
  const row=document.createElement('li')
  const order=document.createElement('b'),driver=document.createElement('span'),value=document.createElement('strong')
  driver.textContent=entry.full
  row.style.setProperty('--driver',entry.color)
  if(!i)row.className='you'
  row.append(order,driver,value)
  el('standings').append(row)
  return {row,order,value}
})
function standings(race:Race|CircuitRace){
  const order=race.order,first=race.grid[order[0]].finishTime
  order.forEach((i,k)=>{
    const {row,order,value}=ranks[i],a=race.grid[i]
    const place=String(k+1)
    if(order.textContent!==place)order.textContent=place
    const rows=el('standings')
    if(rows.children[k]!==row)rows.insertBefore(row,rows.children[k])
    const gap=a.finishTime-first
    const label=a.completed?(k===0?format(first):'+'+gap.toFixed(gap<.1?3:2)+' s'):
      a.wreck||!race.timing?'DNF':Math.ceil(loop?length-a.rover.s:remaining(a.rover.s,finishLine))+' m left'
    if(value.textContent!==label)value.textContent=label
  })
}
const labels=field.slice(1).map(entry=>{
  const tag=document.createElement('span')
  tag.style.setProperty('--driver',entry.color)
  tag.textContent=entry.name
  el('tags').append(tag)
  return tag
})
function nameTags(){
  const w=canvas.clientWidth,h=canvas.clientHeight
  const placed:{x:number,y:number}[]=[]
  for(const [i,tag] of labels.entries()){
    if(run instanceof CircuitRace)tag.classList.toggle('firing',run.opponents[i].burning)
    const p=scene.tags[i]
    const x=(1+p.x)*w*.5
    let y=(1-p.y)*h*.5-6
    for(const other of placed)if(Math.abs(other.x-x)<64&&Math.abs(other.y-y)<26)y=other.y-28
    const nearTurbo=loop&&!el('turbo').hidden&&(coarse.matches?
      x>w-208&&y>h-185-Math.max(13,h*.04)&&y<h-104-Math.max(13,h*.04):
      x<215+w*.05&&y<190+h*.04)
    tag.hidden=nearTurbo||p.z>1||p.z<0||x<33||x>w-33||y<56||y>h*.76
      ||x<w*.5+55&&x>w*.5-55&&y<115
      ||x<160&&y<150||x>w-225&&y<94
    if(tag.hidden)continue
    placed.push({x,y})
    tag.style.transform='translate('+x.toFixed(1)+'px,'+y.toFixed(1)+'px) translate(-50%,-100%)'
  }
}
function raceHud(race:Race|CircuitRace){
  const order=race.order,place=order.indexOf(0)+1
  text('place',ordinal[place])
  const id=place===1?order[1]:order[place-2]
  const other=race.grid[id],gap=Math.abs(other.rover.s-race.rover.s)
  const note=other.wreck?'In front':other.completed?field[id].name+' finished':
    gap<.55?'Level with '+field[id].name:field[id].name+' · '+Math.round(gap)+' m '+(place===1?'behind':'ahead')
  text('gap',note)
}
function wreckHud(){
  const cause=run.wreck!.cause
  const message=cause==='miss'?'Missed the course':cause==='tumble'?'Rolled over':'Crashed'
  if(document.body.dataset.wreck!=='true'){
    document.body.dataset.wreck='true'
    text('live',message)
    resetInput()
  }
  text('cause',message)
  text('phase',run.settled?'Stopped':'Impact')
  const hit=run instanceof Moonshot&&run.course.strikes.size===3?'Third impact':'Rock impact'
  const leader=raceMode(run)?run.order[0]:0
  const lead=raceMode(run)&&run.grid[leader]
  text('outcome',lead&&lead.completed?field[leader].name+' won in '+format(lead.finishTime):
    lead&&!lead.wreck?field[leader].name+' leads':run.settled?'Rover stopped':moonshot?hit:'Earthlight Drop')
  el('retryKey').hidden=coarse.matches
  text('retryKey',pad.active?'Y':'R')
}
function hud(){
  const r=run.rover,air=!!r.launch&&!r.landing
  const trial=run.trial&&!replay,exit=trial&&r.landing
  const wreck=!!run.wreck
  const racing=raceMode(run)
  el('position').hidden=!racing||!!replay||wreck
  el('tags').hidden=!racing
  el('wreck').hidden=!wreck
  el('reset').hidden=wreck||!!replay
  el('touch').hidden=wreck||!!replay||!coarse.matches
  if(raceMode(run)&&!replay&&!wreck)raceHud(run)
  if(run instanceof Moonshot){
    shotHud(run)
    return
  }
  if(run instanceof LoopAttempt){
    circuitHud(run)
    return
  }
  text('phase',replay?'Replay · '+replay.speed.toFixed(2)+'×':exit?'To finish':r.landing?'Touchdown':air?'Jump distance':'To takeoff')
  text('range',String(Math.round(exit?remaining(r.s,finishLine):r.launch?r.range:remaining(r.s,0))))
  el('clock').hidden=!trial
  if(trial)text('clock',format(r.time))
  text('note',exit?(r.s<568?'← Left bend':'Finish'):r.launch?r.flightTime.toFixed(1)+' s airborne':!trial?'Earthlight Drop':r.s< -338?'Right bend →':r.s< -225?'← Left bend':'Line up')
  text('speed',String(Math.round(r.speed*3.6)))
  el('line').hidden=!trial||air||wreck
  if(!wreck&&!air&&!replay&&shoulder(r.position.x,r.s)>0)text('note','Off course')
  if(trial&&!air&&!wreck){
    const cue=lineCue(r)
    el('line').dataset.cue=cue<-.33?'left':cue>.33?'right':'center'
    el('diamond').setAttribute('transform','translate('+(112+78*cue).toFixed(1)+' 0)')
  }
  text('height',air?Math.max(0,r.clearance).toFixed(1)+' m above ground':replay?Math.round(Math.max(...r.wheels.map(w=>w.compression))*100)+' cm compression':r.contacts+' / 4 wheels down')
  el('tilt').hidden=!air
  if(air){
    const signed=(v:number)=>v>0?'+'+v:String(v).replace('-','−')
    text('angle',(replay?'Pitch':manual?'Manual':'Assist')+' · '+signed(Math.round(r.pitch*degrees))+'°')
    text('rate',signed(Math.round(r.pitchRate*degrees*10)/10)+'°/s')
  }
  let hint=auto?'Auto throttle   ·   A / D   Steer   ·   S   Brake':'W   Drive   ·   A / D   Steer   ·   S   Brake'
  if(pad.active)hint=(auto?'Auto throttle':'RT   Drive')+'   ·   Left stick   Steer   ·   LT   Brake'
  if(air){
    const pitch=pad.active?'RT / LT':'W / S'
    hint=r.released?pitch+'   Pitch   ·   Aim for −13°':'Release '+(pad.active?'RT':'W')+' to adjust pitch'
  }
  if(r.landing&&!trial)hint=(pad.active?'Y':'R')+'   Restart'
  if(replay)hint=(pad.active?'B':'P')+'   Back to result'
  if(!replay&&!air&&run.stopped>1.5)hint=pad.active?'RT   Drive   ·   Y   Retry':'W   Drive   ·   R   Retry'
  text('hint',coarse.matches||wreck?'':hint)
  if(wreck)wreckHud()
  if(coarse.matches){
    el('touch').classList.toggle('air',air)
    document.querySelector('[data-key="KeyS"]')!.textContent=air?'Down':'Brake'
    document.querySelector('[data-key="KeyW"]')!.textContent=air?(r.released?'Up':'Lift'):'Drive'
  }
}
function frame(ms:number){
  controller()
  const dt=last?Math.min((ms-last)/1000,.25):0
  last=ms
  const active=state==='driving'&&!run.quiet
  if(active){
    accumulator+=dt*(replay?.speed??(fast?3:1))
    while(accumulator>=tick&&!run.result){
      previous=current
      if(replay)replay.step()
      else run.step(input())
      wake();audio.contact(run.rover)
      current=pose();accumulator-=tick
    }
    hud()
    audio.drive(run.settled?undefined:run.rover)
    if(run.result||replay&&replay.untilImpact< -3.4){
      if(replay)stop()
      else {finishPose=previous=current;accumulator=0;result()}
    }else if(dt>0)scene.budget(dt)
  }else if(state==='result'&&raceMode(run)&&run.timing){
    accumulator+=dt
    while(accumulator>=tick&&run.timing){run.coast();accumulator-=tick}
    standings(run)
  }
  // Hold the last render in stopped states. Poll the controller normally.
  const cover=state==='title'||state==='help'
  if(redraw||active||(cover&&ms-lastDraw>=32)){
    scene.draw(previous,current,clamp(accumulator/tick),cover,ms/1000,run.course,replay?.untilImpact)
    if(state==='driving'&&raceMode(run))nameTags()
    redraw=false;lastDraw=ms
  }
  requestAnimationFrame(frame)
}
async function setup(){
  try{
    scene=await stage(canvas,loop,moonshot)
    window.addEventListener('resize',()=>{scene.resize();redraw=true})
    canvas.addEventListener('webglcontextlost',pause)
    canvas.addEventListener('webglcontextrestored',()=>{redraw=true})
    primary.disabled=btn('controls').disabled=btn('trial').disabled=btn('quick').disabled=false
    mode('title')
    frame(performance.now())
  }catch(e){
    console.error(e)
    mode('error')
    panel('Unable to start','Moon Rally','Use a browser with WebGL 2 and hardware acceleration. Reload to try again.')
  }
}
void setup()
function shotHud(a:Moonshot){
  const r=a.rover,air=r.flying,landed=!!r.landing
  const ramp=r.s>=-320&&!r.launch
  const skip=canSpeedUp()
  if(!skip)fast=false
  el('fast').hidden=!skip
  btn('fast').setAttribute('aria-pressed',String(fast))
  const event=r.event&&r.time-r.event.time<1.3&&!r.launch?r.event:undefined
  text('phase',replay?'Replay · '+replay.speed.toFixed(2)+'×':landed?'Touchdown':air?'Jump distance':'To takeoff')
  text('range',String(Math.round(r.launch?r.range:-r.s)))
  text('speed',String(Math.round(r.speed*3.6)))
  text('note',r.launch?r.flightTime.toFixed(1)+' s airborne':event?event.label+'  −'+Math.round(event.loss*3.6)+' km/h':
    ramp?'Launch ramp':'Field '+String(a.course.field.layout+1).padStart(2,'0'))
  el('note').classList.toggle('loss',!!event)
  el('hull').hidden=!!a.wreck||!!r.launch||!!replay
  el('hull').dataset.armor=String(r.armor)
  el('hull').setAttribute('aria-label',r.armor+' hull segments left')
  text('hullLabel',r.armor===1?'Critical':'Hull')
  text('height',air?metres(Math.max(0,r.clearance))+' above ground':landed?metres(r.peakClearance)+' peak':r.throttle<0?'Braking':'')
  const showBest=Number.isFinite(best)&&!a.wreck
  el('target').hidden=!showBest
  if(showBest){
    const passed=r.range>best
    el('target').classList.toggle('passed',passed)
    text('target',passed?'Best +'+metres(r.range-best):'Best '+metres(best))
  }
  const ratio=r.fuel/tankSeconds
  el('jetGauge').hidden=!!a.wreck||landed||air&&!r.fuel
  el('jetGauge').dataset.power=r.burning?'on':r.fuel>0?'ready':'empty'
  text('jetLabel',r.fuel?'Jet boost':'Jets spent')
  text('jetFuel',(Math.ceil(10*r.fuel)/10).toFixed(1)+' s')
  el('propellant').style.transform='scaleX('+ratio.toFixed(4)+')'
  btn('jet').style.setProperty('--tank',(ratio*360).toFixed(1)+'deg')
  btn('jet').setAttribute('aria-disabled',String(!r.fuel))
  btn('jet').hidden=air&&!r.fuel
  el('touch').hidden=!!a.wreck||landed||!!replay||!coarse.matches
  const steer=pad.active?'Stick':'A / D'
  const jet=pad.active?'LB':'Space'
  let cue=ramp?'Hold '+jet+' to boost up the ramp':steer+'   Steer   ·   Hold '+jet+'   Boost'
  if(air)cue=steer+'   Air steer   ·   '+(pad.active?'RT / LT':'W / S')+'   Pitch   ·   '+jet+'   Boost'
  if(!r.fuel)cue=air?'':steer+'   Steer'
  if(landed)cue='Touchdown'
  if(replay)cue=(pad.active?'B':'P')+'   Back to result'
  text('hint',coarse.matches||a.wreck?'':cue)
  if(a.wreck)wreckHud()
}

function circuitHud(a:LoopAttempt){
  const r=a.rover,air=r.sky,wreck=!!a.wreck,race=a instanceof CircuitRace
  const wait=r.recovery,rejoining=!!wait
  const lap=a.trial&&!replay,show=lap&&!wreck&&!rejoining
  const turbo=btn('turbo'),used=r.turboAt!==undefined
  turbo.hidden=wreck||rejoining||!!replay||!!r.landing&&a.quick
  if(!turbo.hidden){
    turbo.disabled=used
    turbo.dataset.state=r.burning?'active':used?'spent':'ready'
    text('turboKey',r.burning?(Math.ceil(r.turboLeft*10)/10).toFixed(1)+' s':used?'Used':pad.active?'X':coarse.matches?'×1':'Space')
    el('turboFuel').style.transform='scaleX('+(r.turboLeft/turboSeconds).toFixed(4)+')'
  }
  if(wait){
    if(el('returning').hidden){
      // Drop the turn that sent us wide. Keep a held accelerator live
      // so releasing it during the countdown also works.
      resetInput(true)
      document.body.dataset.wreck='false'
      text('live',wait.reason+'. Back on track in '+recoverySeconds+' seconds.')
    }
    const left=clamp((wait.until-r.time)/recoverySeconds)
    text('returnReason',wait.reason)
    text('returnTime',(Math.ceil(left*recoverySeconds*10)/10).toFixed(1)+' s')
    el('returnTimer').style.strokeDasharray=left.toFixed(4)+' 1'
    el('touch').hidden=true
  }
  el('returning').hidden=!wait
  const jump=jumps.find(j=>j.lip>=r.s)
  const landed=!!r.landing&&(a.quick||r.rejoinedAt<r.landing.time&&(rejoining||!!replay||r.time-r.landing.time<2.7))
  const next=jump&&jump.lip-r.s<645
  const remaining=next?jump!.lip-r.s:length-r.s
  const phase=air?'Jump distance':landed?'Touchdown':next?'To takeoff':'To finish'
  text('phase',replay?'Replay · '+replay.speed.toFixed(2)+'×':phase)
  text('range',String(Math.max(0,Math.round(air||landed?r.range:remaining))))
  const flight=r.flightTime.toFixed(1)+' s airborne'
  const zone=r.long?'Beyond limit':r.flightTime.toFixed(1)+' s · '+r.landingLimit+' m limit'
  const roadNote=landed?flight:next?jump!.name:sector(r.s)
  text('note',air?zone:!wait&&r.ghosted?'Back on track':roadNote)
  el('note').classList.toggle('loss',air&&r.long)
  el('clock').hidden=!lap
  if(lap)text('clock','Lap 1 of 1 · '+format(r.time))
  el('lapMap').hidden=!show
  if(show)drawMap(r,race?a.opponents:undefined)
  text('speed',String(Math.round(r.speed*3.6)))
  el('line').hidden=!show||air
  if(show&&!air){
    const cue=steerCue(r)
    el('line').dataset.cue=cue<-.22?'left':cue>.22?'right':'center'
    el('diamond').setAttribute('transform','translate('+(112+78*cue).toFixed(1)+' 0)')
  }
  const boost=r.boost>0,draft=r.draft>.19
  const slide=el('slide')
  slide.hidden=!show||air||!(boost||r.drifting||draft)
  if(!slide.hidden){
    slide.dataset.boost=String(boost)
    slide.dataset.ready=String(r.charge>=.45)
    const slideText=r.charge>=.45?'Drift · Ready':Math.round(r.driftMetres)+' m drift'
    text('skid',boost?'Boost':r.drifting?slideText:'Slipstream')
    const fill=boost?r.boost/1.32:r.drifting?r.charge:r.draft
    el('charge').style.transform='scaleX('+clamp(fill).toFixed(3)+')'
  }
  text('height',wait?'':air?Math.max(0,r.clearance).toFixed(1)+' m above ground':lap?
    (Math.min(length,r.s)/1000).toFixed(2)+' / 5.23 km':r.contacts+' / 4 wheels down')
  el('tilt').hidden=!air
  if(air){
    const pitch=Math.round(r.pitch*degrees)
    text('angle',(replay?'Pitch':manual?'Manual':'Assist')+' · '+(pitch>0?'+':'')+pitch+'°')
    text('rate',Math.round((r.position.y-r.launch!.y))+' m from lip')
  }
  const steer=pad.active?'Stick':'A / D',skid=pad.active?'LB':'Shift'
  const power=pad.active?'RT / LT':'W / S'
  let hint=(auto?'Auto throttle':power+'   Drive')+'   ·   '+steer+'   Steer   ·   '+skid+'   Drift'
  if(!air&&r.charge>=.45&&(down('ShiftLeft','ShiftRight')||pad.drift))hint='Release '+skid+' for a boost'
  if(air)hint=steer+'   Air steer   ·   '+(r.released?power+'   Pitch':'Release '+(pad.active?'RT':'W')+' to pitch')
  if(a.quick&&!air)hint=landed?'Touchdown':power+'   Pitch in flight'
  if(!used&&next&&!air&&!landed&&remaining<200)hint='Turbo can overshoot the landing'
  if(replay)hint=(pad.active?'B':'P')+'   Back to result'
  if(!replay&&!air&&a.stopped>1.5)hint=pad.active?'RT   Drive   ·   Y   Retry':'W   Drive   ·   R   Retry'
  text('hint',coarse.matches||wreck||rejoining?'':hint)
  if(wreck)wreckHud()
  if(coarse.matches){
    el('touch').classList.toggle('air',air)
    el('drift').hidden=a.quick
    document.querySelector('[data-key="KeyS"]')!.textContent=air?'Down':'Brake'
    document.querySelector('[data-key="KeyW"]')!.textContent=air?(r.released?'Up':'Lift'):'Drive'
  }
}
