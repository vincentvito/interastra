import {orbitModes,orbitLabel,type OrbitMode} from './orbitalAttitude.ts'
import {active,isolated,type Level} from './system.ts'
import {suggestedBody} from './universe/knowledge.ts'
import {Flight,bodies} from './flight.ts'
import {report,companion,almanac,eta,type Instruction} from './companion.ts'
import {audio} from './sound.ts'
import type {Display} from './resolution.ts'
import type {PanelState} from './deck.ts'
import {dictation} from './voice.ts'
import {localVoices,voiceID} from './narration.ts'
import {clock,duration,speed} from './format.ts'
import type {Look} from './observing.ts'
import './panel.css'

export type Dialog='terminal'|'help'
interface Options {
  f:Flight
  timing:()=>string
  look:Look
  sound:ReturnType<typeof audio>
  settings:PanelState
  display:Display
  route:(i:number,pct:number,level?:Level,turn?:boolean,pass?:string)=>void
  command:(action:Instruction)=>void
  orient:(mode:OrbitMode)=>void
  reset:()=>void
  save:()=>void
  release:()=>void
}
const html=`
<dialog id="panel" aria-label="Flight deck">
  <button id="done" title="Close · Esc" aria-label="Close">×</button>
  <section id="computer" hidden>
    <div class="panel-head"><img width="30" height="30" src="/insignia.svg" alt="">Flight computer<div id="scienceActions">
        <button id="readAloud" type="button" hidden>Read aloud</button></div></div>
    <div id="reading"></div>
    <div id="conversation">
      <div id="lastquery"></div>
      <p id="answer" role="status"></p>
      <div id="sourceLine"><span id="answerType"></span></div>
      <div id="facts"></div><div id="compare"></div><div id="stellar"></div>
    </div>
    <div id="questions"></div>
    <form id="request">
      <input id="query" autocomplete="off" aria-label="Ask flight computer" placeholder="Ask about a world or plan a flight" maxlength="250" spellcheck="false">
      <button id="listen" type="button" aria-label="Speak on this device" title="Speak on this device · T">
        <svg viewBox="0 0 24 24" width="19" height="19" stroke="currentColor" stroke-width="1.65" fill="none" aria-hidden="true"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v1.7a7 7 0 1 0 14 0V10 M12 19v3"/></svg>
      </button>
      <button type="submit" id="send">Send</button>
    </form>
    <div id="voiceInfo" role="status"></div>
  </section>
  <section id="help" hidden>
    <div class="panel-head"><img width="30" height="30" src="/insignia.svg" alt="">Pilot guide</div>
    <aside id="save-problem" hidden>
      <strong>Saved flight unavailable</strong>
      <p>The original record is still here. This flight is temporary. Download a copy for recovery, or confirm a reset below to save a fresh orbit.</p>
      <button id="download-save">Download original record</button>
    </aside>
    <p class="opening">Try <b>Menu → Experiences → Earthrise</b>. Check the Moon pass on the map and fly at light speed or jump via wormhole. For any other flight, press <kbd>N</kbd> or touch the middle display. Time keeps moving while you plan.</p>
    <div class="bindings">
      <div>
        <span><b>N</b>Navigation map</span><span><b>C</b>Switch view</span>
        <span><b>Space</b>Hold to fly forward</span><span><b>↑ ↓</b><em id="pitch-keys">Nose up · Down</em></span>
        <span><b>← →</b>Turn left · Right</span><span><b>A D</b>Strafe left · Right</span>
        <span><b>W S</b>Forward · Reverse</span><span><b>I K</b>Rise · Descend</span>
        <span><b>Q E</b>Roll</span><span><b>− +</b>Thrust setting</span>
      </div>
      <div>
        <span><b>Shift</b>Boost thrust</span><span><b>V</b>Assist · Drift</span>
        <span><b>X</b>Brake</span><span><b>B</b>Take over · Or hold the dial</span>
        <span><b>F</b>Look with arrows</span><span><b>R</b>Recenter · Aim at gate</span>
        <span><b>Enter · T</b>Type · Speak</span>
        <span><b>H</b>Hide displays</span><span><b>M · L</b>Mute · Cabin lights</span>
        <span><b>? · Esc</b>Help · Close</span>
      </div>
    </div>
    <label class="pitch-option"><input type="checkbox" id="invert-pitch" aria-keyshortcuts="P">Invert pitch <kbd>P</kbd><small id="pitch-help"></small></label>
    <div id="attitudes" role="group" aria-label="Orbital attitude">
      <span>Orbital attitude <kbd>O</kbd></span>
      ${orbitModes.map(mode=>'<button type="button" data-orbit="'+mode+'">'+mode+'</button>').join('')}
      <small>Look along your orbit, down at the surface or toward the centre. This also sets your next arrival.</small>
    </div>
    <div class="pilot-audio">
      <label class="level"><span id="audiostate"></span><input type="range" id="volume" min="0" max="100" aria-label="Sound level"><output id="vol"></output></label>
      <div class="choices">
        <label><input type="checkbox" id="speech">Flight voice</label>
        <label><input type="checkbox" id="music">Ambient score</label>
      </div>
      <div class="narrator" hidden>
        <label for="narrator">Local voice</label><select id="narrator"></select>
        <button type="button" id="voiceTest">Test voice</button>
      </div>
      <small id="narratorStatus">Approach captions are always on.</small>
    </div>
    <div id="display-settings">
      <label for="quality">Rendering</label>
      <select id="quality" aria-describedby="resolution">
        <option value="auto">Auto · Aim for 30 FPS</option>
        <option value="fine">High detail</option>
        <option value="standard">Fixed · 1×</option>
        <option value="economy">Economy</option>
      </select>
      <output id="resolution" for="quality"></output>
      <label class="level motion"><span>Seat motion &amp; star trails</span><input type="range" id="motion" min="0" max="100"><output id="motionValue" for="motion"></output></label>
    </div>
    <footer><a href='/'>Home</a><button id="manage-worlds">Worlds</button><a href="/privacy/" target="_blank" rel="noopener">Privacy</a><a href="/credits.txt" target="_blank" rel="noopener">Credits &amp; sources</a><button id="reset">Reset to Earth orbit</button></footer>
  </section>
  <div id="alertLine" role="status"></div>
</dialog>`

export function panel({f,timing,look,sound,settings,display,route,command,orient,reset,save,release}:Options){
  document.body.insertAdjacentHTML('beforeend',html)
  const el=document.getElementById('panel') as HTMLDialogElement
  const q=<E extends HTMLElement=HTMLElement>(id:string)=>el.querySelector<E>('#'+id)!
  const input=q<HTMLInputElement>('query'),volume=q<HTMLInputElement>('volume')
  const {prefs}=sound
  let assistant:ReturnType<typeof companion>,resetLabel:string
  function changeSystem(){
    assistant=companion(f,look,()=>reduce.matches?0:settings.motion,()=>settings.invertPitch)
    lastQuestion=''
    resetLabel='Reset to '+bodies[active.home].name+' orbit'
    q('reset').textContent=resetLabel
    const local=active.solar?'Press N for Navigation. Try the Moon and select Earthrise under Pass.':'You’re in '+active.name+' ('+active.classification+'). Press N for local orbits.'
    el.querySelector<HTMLElement>('.opening')!.textContent=isolated?
      'Isolated development preview. '+local+' Each package revision keeps its own flight.':
      matchMedia('(pointer: coarse)').matches?
      local+' Choose Wormholes, pick an orbit and open the route. Hold Thrust to fly through and release to brake.':
      'Hold Space to fly. Release to brake in assisted flight. Steer with the arrows. Press N then W to search for a system or object. Press Enter to select and Enter again to open the wormhole.'
    input.placeholder=active.solar?'Ask about a world or plan a flight':'Ask about '+active.name+' or plan a flight'
  }
  let armed=false,which:Dialog|null=null,lastQuestion='',last=-Infinity
  changeSystem()
  let dynamic:(()=>void)|undefined
  const local='Local commands  ·  T for on-device speech  ·  Esc to close'
  const pick=q<HTMLSelectElement>('narrator')
  const sample=q<HTMLButtonElement>('voiceTest'),read=q<HTMLButtonElement>('readAloud')
  function voiceState(){
    const output=which==='terminal'?read:sample
    output.disabled=sound.announcing||!sound.canSpeak
    output.title=sound.announcing?'Flight announcement in progress':!sound.canSpeak?'Enable sound in the cockpit to use the local voice':''
    const label=sound.reading?'Stop reading':which==='terminal'?'Read aloud':'Test voice'
    if(label!==output.textContent)output.textContent=label
  }
  function refreshVoices(){
    const voices=localVoices()
    read.hidden=sample.hidden=pick.parentElement!.hidden=!voices.length
    q('narratorStatus').textContent=voices.length?'Voice playback stays on this device. Approach captions are always on.':'No English voice is installed. Approach captions are always on.'
    const ids=new Set<string>()
    pick.replaceChildren(new Option('Default device voice',''))
    for(const v of voices){
      const id=voiceID(v)
      if(ids.has(id))continue
      ids.add(id)
      pick.add(new Option((v.name||'English')+'  ·  '+v.lang,id))
    }
    if(prefs.voice&&!ids.has(prefs.voice)&&sound.reading)sound.stopVoice(true)
    pick.value=ids.has(prefs.voice)?prefs.voice:''
    voiceState()
  }
  try{window.speechSynthesis?.addEventListener?.('voiceschanged',()=>{if(which)refreshVoices()})}catch{}
  pick.onchange=()=>{sound.stopVoice();prefs.voice=pick.value;voiceState();save()}
  function readText(text:string){
    voice.stop()
    if(sound.reading)sound.stopVoice(true)
    else if(!sound.speak(text,false)){
      q(which==='help'?'narratorStatus':'voiceInfo').textContent='Speech unavailable. Captions remain on.'
    }
    voiceState()
  }
  sample.onclick=()=>readText('Flight computer ready. Navigation is on the centre display.')
  read.onclick=()=>readText(q('answer').textContent||report(f))
  const voice=dictation(s=>q('voiceInfo').textContent=s,s=>{input.value=s;ask(s)})
  function clearGuide(){
    q('answerType').textContent=''
  }
  function scienceState(){
    const suggestions=!active.solar?['What’s ahead?', 'Tell me about this system',
      bodies[f.nearest].hole?'How close is safe?':'What is its gravity?',
      'Compare times to '+bodies[suggestedBody(f)].name]:
      f.anchor?['What’s ahead?','Next sunset','Compare times to Saturn','Show Earthrise']:
      ['What’s ahead?','Find stars','Where is Earth?','How fast are we going?']
    q('questions').replaceChildren(...suggestions.map(name=>{
      const button=document.createElement('button')
      button.textContent=name;button.onclick=()=>ask(name)
      return button
    }))
  }
  function dismiss(){
    if(!which)return
    clearGuide()
    which=null;voice.stop();sound.stopVoice(true);el.close();release()
    armed=false;q('reset').textContent=resetLabel
    dynamic=undefined
  }
  function ask(raw:string){
    const text=raw.trim()
    if(!text)return
    voice.stop();sound.stopVoice(true);voiceState()
    clearGuide()
    const response=assistant.reply(text)
    lastQuestion=text;input.value=''
    if(response.world!==undefined&&response.preview!==undefined){
      dismiss();route(response.world,response.preview,response.level,response.turn,response.pass);return
    }
    if(response.action){
      if(response.action==='guide'){show('help');return}
      command(response.action)
    }
    sound.cue('reply')
    q('answer').textContent=response.line
    if(response.source)q('answerType').textContent=response.source
    q('lastquery').textContent=text
    q('compare').replaceChildren();q('facts').replaceChildren();q('stellar').replaceChildren()
    q('questions').hidden=true
    dynamic=undefined
    const i=response.world
    if(i!==undefined&&response.options){
      const actions=response.options.map(pct=>{
        const button=document.createElement('button')
        button.innerHTML='<b>'+pct+'% c</b><span></span><strong></strong>'
        button.onclick=()=>{dismiss();route(i,pct,response.level,false,response.pass)}
        q('compare').append(button)
        return ()=>{
          const estimate=eta(f,i,pct,response.level,response.pass)
          button.disabled=!estimate.valid
          button.querySelector('span')!.textContent=estimate.detail
          button.querySelector('strong')!.textContent=estimate.when
        }
      })
      dynamic=()=>{for(const act of actions)act()}
    }else if(i!==undefined){
      const button=document.createElement('button')
      button.textContent='Preview '+bodies[i].name
      button.onclick=()=>{dismiss();route(i,100,response.level,false,response.pass)}
      const info=document.createElement('div')
      const fields=Array.from({length:3},()=>document.createElement('span'))
      info.append(...fields)
      q('facts').append(info)
      if(f.anchor?.body===i)button.textContent='Change orbit'
      q('facts').append(button)
      dynamic=()=>almanac(f,i).forEach((value,j)=>{
        if(fields[j].textContent!==value)fields[j].textContent=value
      })
    }else if(response.live||response.line===report(f))dynamic=()=>{q('answer').textContent=report(f)}
    if(response.reading){
      const base=dynamic,reading=response.reading
      dynamic=()=>{
        base?.()
        const line=reading()
        if(q('answer').textContent!==line)q('answer').textContent=line
      }
    }
    if(response.stars){
      const base=dynamic,stars=response.stars
      const list=q('stellar')
      const items=Array.from({length:3},()=>{
        const row=document.createElement('button')
        const parts=['strong','span','span','span'].map(tag=>document.createElement(tag))
        row.append(...parts)
        row.onclick=()=>ask('Where is '+parts[0].textContent+'?')
        return {row,parts}
      })
      dynamic=()=>{
        base?.()
        const visible=stars()
        for(const [j,{row,parts}] of items.entries()){
          const star=visible[j]
          if(!star){row.remove();continue}
          if(!row.isConnected)list.append(row)
          row.style.setProperty('--tint',star.tint)
          const data=[star.name,star.region,star.direction,'mag '+star.mag]
          for(const [i,el] of parts.entries())if(data[i]!==el.textContent)el.textContent=data[i]
        }
      }
    }
    if(response.science){
      q('answerType').textContent='Onboard reference'
    }
    voiceState()
    dynamic?.();input.focus()
  }
  function refresh(){
    const status=timing()
    q('reading').textContent=[clock(f.t)+' UTC',f.phase,f.trip?bodies[f.trip.body].name+' in '+duration(f.remaining):'Near '+bodies[f.nearest].name,speed(f.velocity.length())].join('    /    ')+(status?'\n'+status:'')
    voiceState()
    q('audiostate').textContent=sound.status()
    q('vol').textContent=volume.value+'%'
    const size=display.readout()
    if(q('resolution').textContent!==size)q('resolution').textContent=size
    const caption=document.getElementById('notice')!.textContent||''
    q('alertLine').textContent=/Approaching|Safety brake|Orbit established/.test(caption)?caption:''
  }
  const modes=['speech','music'] as const
  for(const key of modes)q<HTMLInputElement>(key).onchange=()=>{
    prefs[key]=q<HTMLInputElement>(key).checked
    if(key==='speech'&&!prefs.speech)sound.stopVoice()
    sound.cue('key');save()
  }
  const motion=q<HTMLInputElement>('motion')
  const pitch=q<HTMLInputElement>('invert-pitch')
  function showPitch(){
    pitch.checked=settings.invertPitch
    q('pitch-keys').textContent=pitch.checked?'Nose down · Up':'Nose up · Down'
    q('pitch-help').textContent=pitch.checked?'↓ pulls up, like Saturn Run':'↑ raises the nose'
  }
  pitch.onchange=()=>{
    settings.invertPitch=pitch.checked
    showPitch();sound.cue('key');save()
  }
  // Some browsers skip checkboxes during Tab navigation on macOS.
  el.addEventListener('keydown',e=>{
    if(which!=='help'||e.code!=='KeyP'||e.altKey||e.metaKey||e.ctrlKey||e.repeat)return
    e.preventDefault()
    pitch.focus()
    pitch.click()
  })
  const reduce=matchMedia('(prefers-reduced-motion: reduce)')
  function showMotion(){
    motion.value=String(Math.round(settings.motion*100))
    motion.disabled=reduce.matches
    q('motionValue').textContent=reduce.matches?'Off · System preference':motion.value+'%'
  }
  reduce.addEventListener('change',showMotion)
  motion.oninput=()=>{settings.motion=Number(motion.value)*.01;showMotion();save()}
  const attitudeButtons=Array.from(el.querySelectorAll<HTMLButtonElement>('[data-orbit]'))
  for(const button of attitudeButtons)button.onclick=()=>{
    dismiss()
    orient(button.dataset.orbit as OrbitMode)
  }
  const preset=q<HTMLSelectElement>('quality')
  preset.onchange=()=>{
    display.set(preset.value)
    sound.cue('key');refresh();save()
  }
  volume.oninput=()=>{
    prefs.level=+volume.value/100
    if(prefs.level>0){settings.mute=false;sound.enable()}
    refresh();save()
  }
  function show(view:Dialog,listen=false){
    clearGuide()
    release();which=view;sound.stopVoice(true);refreshVoices()
    q('computer').hidden=view!=='terminal';q('help').hidden=view!=='help'
    el.className=view
    el.setAttribute('aria-label',view==='terminal'?'Flight computer':'Pilot guide')
    volume.value=String(prefs.level*100)
    preset.value=display.mode;showMotion()
    for(const button of attitudeButtons){
      button.setAttribute('aria-pressed',String(button.dataset.orbit===settings.orbitMode))
      button.textContent=orbitLabel(button.dataset.orbit as OrbitMode,f.trip?.body??f.anchor?.body??f.nearest)
    }
    for(const key of modes)q<HTMLInputElement>(key).checked=prefs[key]
    showPitch()
    refresh()
    if(!el.open)el.showModal()
    if(view==='terminal'){
      scienceState()
      input.value=''
      q('lastquery').textContent=''
      q('questions').hidden=false
      q('answer').textContent=report(f)
      q('facts').replaceChildren();q('stellar').replaceChildren();q('compare').replaceChildren()
      q('voiceInfo').textContent=local
      dynamic=()=>{q('answer').textContent=report(f)}
      input.focus()
      if(listen)void voice.start()
    }else q('done').focus()
  }
  q('done').onclick=dismiss
  el.oncancel=e=>{e.preventDefault();dismiss()}
  q('reset').onclick=()=>{
    if(!armed){armed=true;q('reset').textContent='Confirm reset and end current flight';return}
    dismiss();assistant.reset();lastQuestion='';reset()
  }
  q('listen').onclick=()=>{sound.stopVoice(true);voiceState();void voice.start()}
  q('request').onsubmit=e=>{e.preventDefault();ask(input.value)}
  input.onkeydown=e=>{
    if(e.code==='ArrowUp'&&!input.value){e.preventDefault();input.value=lastQuestion}
  }
  return {show,dismiss,changeSystem,isOpen:()=>which!==null,stop:voice.stop,
    draw(now:number){
      if(!which||now-last<450)return
      last=now;refresh()
      if(which==='terminal')dynamic?.()
    }}
}
