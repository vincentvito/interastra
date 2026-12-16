import type {Drive} from './driveState.ts'
import type {Flight} from './flight.ts'
import {earthLimb} from './pointing.ts'
import {bodies} from './system.ts'
import {earthriseApproach,lunarStage} from './navigation.ts'
import {duration,km,speed} from './format.ts'
import './exteriorReadout.css'

function world(i:number){
  const b=bodies[i]
  return (b.id==='sol.moon'||b.id==='sol.sun'?'the ':'')+b.name
}

// Report milestones independently of the individual thrust ramps, which
// can be just a few seconds long during a close pass.
function explain(f:Flight,mode:Drive['mode']){
  const p=f.trip
  if(p){
    const target=world(p.body)
    const stage=lunarStage(p,f.t)
    if(stage==='Approach')return 'Following the curve of the Moon.'
    if(stage==='Far side')return 'Crossing the far side of the Moon.'
    if(stage==='Earthrise'){
      return earthLimb(f.position,p.body,f.t)<0?'Watch the lunar horizon for Earth.':'Earth is rising over the Moon.'
    }
    const gate=earthriseApproach(p)
    if(gate!==undefined&&mode!=='Aligning'){
      const transfer=p.legs.find(l=>l.start+l.total>=gate-.001)!
      if(f.t<transfer.start)return 'Climbing clear of Earth.'
      if(mode==='Braking')return 'Slowing for the lunar flyby.'
    }
    switch(mode){
      case 'Aligning':return 'Setting course for '+target+'.'
      case 'Redirecting':return 'Slowing to change course.'
      case 'Cruise':return f.remaining<p.down+30?'Preparing to brake for '+target+'.':'Coasting toward '+target+'.'
      case 'Turning':return 'Adjusting course for '+target+'.'
      case 'Braking':
        if(f.t<p.legs.at(-1)!.start)return 'Slowing for a course change.'
        return f.remaining<15?'Settling into orbit around '+target+'.':'Slowing for orbit around '+target+'.'
      default:return p.departure&&f.t<p.legs[0].start+p.legs[0].total?
        'Leaving '+world(p.departure.body)+' for '+target+'.':'Gaining speed toward '+target+'.'
    }
  }
  if(mode==='Safety brake')return 'Slowing to keep clear of the surface.'
  if(f.anchor)return 'Engines idle above '+world(f.anchor.body)+'.'
  switch(mode){
    case 'Braking':return 'Reducing speed to stabilize.'
    case 'Forward thrust':return 'Main engines are firing.'
    case 'Boost':return 'Main engines at full power.'
    case 'Reverse thrust':return 'Applying thrust in reverse.'
    case 'Maneuvering':return 'Adjusting the flight path.'
    case 'Stabilizing':return 'Flight assist is steadying the ship.'
    default:return 'Drifting with engines idle.'
  }
}

export function exteriorReadout(tools:HTMLElement){
  const panel=document.createElement('div')
  panel.id='exterior-readout'
  panel.hidden=true
  panel.innerHTML=`
    <div class="drive-heading" aria-hidden="true"><i></i><strong></strong></div>
    <div class="flight-line" aria-hidden="true"><span></span><span></span></div>
    <div class="flight-data"></div>
    <span class="flight-status" role="status" aria-atomic="true"></span>`
  tools.append(panel)
  const heading=panel.querySelector('strong')!,bar=panel.querySelector('i')!
  const [typed,rest]=panel.querySelectorAll('.flight-line span')
  const status=panel.querySelector('.flight-status')!,data=panel.querySelector('.flight-data')!
  let line='',letters:string[]=[],start=0,shown=0,refresh=0,meter=-1
  return function update(f:Flight,drive:Drive,now:number,visible:boolean,instant:boolean){
    if(!visible){
      if(!panel.hidden)panel.hidden=true
      return
    }
    const opening=panel.hidden
    if(opening)panel.hidden=false
    const changed=heading.textContent!==drive.mode
    const next=opening||changed||now>=refresh?explain(f,drive.mode):line
    if(changed){
      heading.textContent=drive.mode
      panel.dataset.tone=drive.mode==='Safety brake'?'alert':drive.reverse?'reverse':
        drive.mode==='In orbit'||drive.mode==='Drifting'||drive.mode==='Cruise'?'idle':'burn'
    }
    if(changed||line!==next)status.textContent=drive.mode+'. '+next
    if(opening||line!==next){
      line=next;letters=Array.from(line);start=now;shown=-1
    }
    // Use elapsed time, not chained timeouts. A changed course instantly
    // supersedes the old sentence. The transparent suffix reserves its width.
    const n=instant?letters.length:Math.min(letters.length,1+Math.floor((now-start)/24))
    if(n!==shown){
      typed.textContent=letters.slice(0,n).join('')
      rest.textContent=letters.slice(n).join('')
      typed.classList.toggle('typing',n<letters.length)
      shown=n
    }
    const bars=Math.round(12*drive.power)
    if(bars!==meter){bar.style.setProperty('--level',String(bars/12));meter=bars}
    if(opening||changed||now>=refresh){
      refresh=now+160
      const orbit=f.anchor
      const velocity=orbit?Math.sqrt(bodies[orbit.body].mu/orbit.radius):f.velocity.length()
      const detail=f.trip?duration(f.remaining).replace(/^00:/,'')+' TO ORBIT':
        orbit?km(orbit.radius-bodies[orbit.body].radius)+' ALTITUDE':''
      const reading=speed(velocity)+(detail?'  ·  '+detail:'')
      if(data.textContent!==reading)data.textContent=reading
    }
  }
}
