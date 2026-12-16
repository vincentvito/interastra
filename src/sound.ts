import {Flight,light} from './flight.ts'
import {voiceTrack} from './voiceTrack.ts'
import {cabinResponse,horizonScore} from './acoustics.ts'
import {localVoices} from './narration.ts'
import type {Departure} from './departure.ts'

export interface Preferences {
  level:number
  speech:boolean
  voice:string
  music:boolean
}
export const defaultAudio:Preferences={level:.60,speech:true,voice:'',music:false}
export type Cue='key'|'switch'|'throttle'|'start'|'open'|'course'|'approach'|'orbit'|'alert'|'reply'|'select'|'adjust'|'close'|'brake'|'soundCheck'|'gate'|'tunnel'|'earthrise'
const at=(param:AudioParam,target:number,t:number,ramp=.16)=>param.setTargetAtTime(target,t,ramp)

// The oscillators and filtered noise share one master. Fans are filtered
// independently to keep the cabin wide without hard stereo effects.
function mix(ctx:AudioContext,mobile:boolean){
  const output=ctx.createGain()
  output.gain.value=0
  output.connect(ctx.destination)
  function gain(level:number,bus:AudioNode|AudioParam){
    const g=ctx.createGain()
    g.gain.value=level
    if('setValueAtTime' in bus)g.connect(bus);else g.connect(bus)
    return g
  }
  function pan(position:number,bus:AudioNode){
    const p=ctx.createStereoPanner()
    p.pan.value=position;p.connect(bus)
    return p
  }
  const cabin=gain(0,output),motors=gain(0,output),keys=gain(.75,output),music=gain(0,output)
  const score=horizonScore(ctx,music)
  const returns=cabinResponse(ctx,output)
  const voiceBus=gain(.77,output)
  const leftSeat=ctx.createBiquadFilter()
  leftSeat.type='highpass';leftSeat.frequency.value=84;leftSeat.Q.value=-3
  leftSeat.connect(voiceBus)
  voiceBus.connect(gain(.21,returns))
  const voice=voiceTrack()
  keys.connect(returns)
  const send=gain(.133,returns)
  motors.connect(send)
  const air=ctx.createBiquadFilter()
  air.type='lowpass';air.frequency.value=1560;air.Q.value=-1.9
  air.connect(cabin)
  // A monitor for the instrument only. No capture device is ever opened.
  const meter=ctx.createAnalyser()
  meter.fftSize=4096;meter.smoothingTimeConstant=.69;meter.minDecibels=-89;meter.maxDecibels=-28
  output.connect(meter)
  const bins=new Uint8Array(meter.frequencyBinCount)
  const levels=new Float32Array(22)
  const limits=Array.from({length:levels.length+1},(_,i)=>Math.max(i+1,Math.round(34*117**(i/levels.length)*meter.fftSize/ctx.sampleRate)))
  function spectrum(){
    meter.getByteFrequencyData(bins)
    for(let i=0;i<levels.length;i++){
      let raw=0
      for(let k=limits[i];k<limits[i+1];k++)raw=Math.max(raw,bins[k]??0)
      levels[i]=Math.max(.81*levels[i],Math.max(0,(raw-34)/221))
    }
    return levels
  }
  const noise=ctx.createBuffer(1,Math.floor(ctx.sampleRate*7.387),ctx.sampleRate)
  let seed=32
  const random=()=> (seed=seed*16807%2147483647)/2147483647
  const data=noise.getChannelData(0)
  for(let j=0;j<data.length;j++)data[j]=random()*2-1
  function breath(hz:number,q:number,volume:number,side:number,bus:AudioNode,sources?:AudioScheduledSourceNode[]){
    const b=ctx.createBufferSource(),filter=ctx.createBiquadFilter()
    sources?.push(b)
    b.buffer=noise;b.loop=true
    filter.type='bandpass';filter.frequency.value=hz;filter.Q.value=q
    b.connect(filter).connect(gain(volume,pan(side,bus)))
    b.start(0,random()*noise.duration)
    return filter.frequency
  }
  function tone(hz:number,level:number,bus:AudioNode|AudioParam){
    const osc=ctx.createOscillator()
    osc.frequency.value=hz;osc.connect(gain(level,bus));osc.start()
    return osc
  }
  // Keep the cabin audible on small speakers without raising the whole
  // mix, the low drive tones or the flight computer's voice.
  const fans=[breath(323,.756,mobile ? .082 : .053,-.676,air),breath(674,1.07,mobile ? .070 : .037,.77,air)]
  const duct=breath(163,1.05,.058,.11,air)
  tone(.099,11,duct)
  // A few RPM of offset between the amplifiers produces a slow beating tone.
  tone(.071,31,fans[0]);tone(.083,42,fans[1])
  tone(88.4,.0068,cabin);tone(87.93,.0058,cabin);tone(177,.0028,cabin)
  const hud=tone(221.7,.00198,pan(.32,cabin))
  tone(.166,.58,hud.frequency)
  const roar=breath(180,1.1,.15,0,motors)
  const banks=[tone(44,.093,pan(-.37,motors)),tone(44.26,.077,pan(.37,motors)),tone(88,.032,motors),tone(132,.016,motors),tone(220,.006,motors)]
  const coils=gain(0,motors),plasma=gain(0,motors),nozzles=gain(0,motors)
  const magnet=[tone(93,.044,pan(-.49,coils)),tone(93.62,.037,pan(.41,coils)),tone(186,.012,coils)]
  tone(.47,.29,magnet[0].frequency);tone(.57,.24,magnet[1].frequency)
  const wash=breath(840,.943,.047,.037,coils)
  // Follow the same envelopes as the hull and sky. The listener can move
  // between the two cameras without restarting a sweep or a valve pulse.
  function departureMix(){
    const sources:AudioScheduledSourceNode[]=[]
    const hull=gain(0,output)
    hull.connect(send)
    const charge=gain(0,hull),push=gain(0,hull),slip=gain(0,hull)
    const valve=pan(0,hull),jet=gain(0,valve)
    function oscillator(hz:number,level:number,bus:AudioNode|AudioParam){
      const osc=tone(hz,level,bus)
      sources.push(osc)
      return osc.frequency
    }
    // The two power supplies converge on a fifth as the drive locks.
    const primary=oscillator(103,.022,pan(-.44,charge))
    const secondary=oscillator(107,.017,pan(.43,charge))
    oscillator(13.2,1.8,primary)
    const overtone=oscillator(309,.006,charge)
    const core=oscillator(34,.076,push),frame=oscillator(68,.033,push)
    const rumble=breath(119,.56,.31,.03,push,sources)
    const port=breath(341,.78,.11,-.77,slip,sources)
    const starboard=breath(400,.82,.11,.77,slip,sources)
    // Two pairs of partials rising through different octaves resolve
    // to E and A. The local speed determines both pitch and stereo width.
    const sweep=gain(0,hull),left=pan(-.2,sweep),right=pan(.2,sweep)
    const ringing=[oscillator(110,.026,left),oscillator(110,.023,right),
      oscillator(165,.014,left),oscillator(165,.013,right)]
    const vent=breath(1420,.79,.22,0,jet,sources)
    breath(262,.72,.32,0,jet,sources)
    let previous:Departure|undefined
    return {
      update(t:number,d:Departure,speed:number,level:number){
        const {side,puff,ignition,burn,rush,settle}=d
        at(hull.gain,level,t,.082)
        // The short pressure impulse belongs to a real rising burn. A
        // resume half-way through a leg must not replay the ignition.
        const continuous=previous&&d.elapsed>previous.elapsed&&d.elapsed-previous.elapsed<.25
        if(previous&&continuous&&previous.burn<.18&&burn>=.18){
          ping(68,.094,t,.031,.98,hull,0,.46)
          ping(139,.043,t+.009,.018,.65,hull,-.09,.54)
        }
        previous=d
        at(valve.pan,side*.58,t,.06)
        at(jet.gain,puff,t,puff>.1?.012:.05)
        at(vent,870+980*puff,t,.032)
        at(charge.gain,ignition+.24*burn,t,.122)
        const hz=103+117*ignition+64*burn
        at(primary,hz,t,.174)
        at(secondary,hz*(1.038+.462*ignition),t,.212)
        at(overtone,hz*3.006,t,.182)
        // Weight in the centre channel, then a wide filtered rush that
        // opens with speed and dies away at the handoff to steady cruise.
        const bass=34+8*ignition+15*Math.sqrt(speed)
        at(core,bass,t,.187);at(frame,bass*2.009,t,.22)
        const bridge=(1-d.crest*.89)*(1-settle*.76)
        const lift=Math.pow(speed,1.48)
        const pitch=110*2**(2*lift)
        const detune=1+.021*(1-lift)
        at(left.pan,-.19-.65*lift,t,.12)
        at(right.pan,.19+.65*lift,t,.12)
        at(ringing[0],pitch,t,.122);at(ringing[1],pitch*detune,t,.124)
        at(ringing[2],pitch*1.5,t,.19);at(ringing[3],pitch*1.5/detune,t,.193)
        at(sweep.gain,rush*speed*(1.24-.78*d.crest)*(1-settle),t,.19)
        at(push.gain,(.42*ignition+.76*burn+.27*rush)*bridge,t,.117)
        at(rumble,113+195*burn+253*rush,t,.174)
        at(slip.gain,(.13*ignition+.27*burn+.78*rush+.14*settle)*bridge,t,.136)
        at(port,346+916*rush,t,.253);at(starboard,426+1018*rush,t,.326)
      },
      release(t:number){
        at(hull.gain,0,t,.05)
        for(const source of sources)source.stop(t+.46)
      }
    }
  }
  let departureBus:ReturnType<typeof departureMix>|undefined
  let last=-1,quietBefore=false
  function ping(hz:number,level:number,t:number,attack:number,tail:number,bus:AudioNode,side=0,bend=1){
    const osc=ctx.createOscillator(),envelope=gain(0,pan(side,bus))
    osc.connect(envelope)
    osc.frequency.setValueAtTime(hz,t)
    if(bend!==1)osc.frequency.exponentialRampToValueAtTime(hz*bend,t+attack+tail)
    envelope.gain.setValueAtTime(0,t)
    envelope.gain.linearRampToValueAtTime(level,t+attack)
    envelope.gain.exponentialRampToValueAtTime(.00001,t+attack+tail)
    osc.start(t);osc.stop(t+attack+tail+.01)
  }
  function tick(t:number,vol:number,hz:number,p:number){
    const buf=ctx.createBufferSource(),filter=ctx.createBiquadFilter()
    const envelope=gain(0,pan(p,keys))
    buf.buffer=noise;buf.connect(filter).connect(envelope)
    filter.type='bandpass';filter.frequency.value=hz;filter.Q.value=.89
    envelope.gain.setValueAtTime(0,t)
    envelope.gain.linearRampToValueAtTime(vol,t+.0012)
    envelope.gain.exponentialRampToValueAtTime(.00001,t+.067)
    buf.start(t,random()*6,.08)
    ping(hz*.195,.18*vol,t,.0011,.054,keys,p,.72)
  }
  function contact(t:number,p:number,level:number){
    const r=.964+.072*random()
    // The outer handle, relay contacts and their panel ring at separate
    // rates and die away at different speeds after a switch bottoms out.
    for(const [frequency,depth,duration] of [[192,.057,.119],[456,.026,.099],[1946,.008,.087],[3310,.003,.052]]){
      ping(frequency*r,depth*level,t,.0016,duration,keys,p,.942)
    }
  }
  let detent=-1
  function cue(which:Cue){
    const t=ctx.currentTime+.004
    if(which==='earthrise'){
      // Resolve the normal orbital chime slowly over the approach. The
      // longer harmony follows the music bus and its independent preference.
      for(const [i,hz] of [329.63,440,554.37,659.26].entries()){
        const side=(i-1.5)*.22
        ping(hz,.052,t+i*.31,.055,2.15,keys,side)
        ping(hz/2,.033,t+i*.53,.86,5.2,music,-side)
      }
      return
    }
    if(which==='gate'){
      for(const side of [-1,1]){
        ping(164.81+side*.4,.063,t,.46,2.9,keys,side*.48,1.5)
        ping(659.26,.026,t+.36,.45,2.3,keys,side*.33,1+side*.004)
      }
      return
    }
    if(which==='tunnel'){
      for(const side of [-1,1]){
        ping(104+side*.64,.14,t,.41,4.1,keys,side*.46,.38)
        ping(55+side*.25,.105,t+.18,1.18,3.8,keys,side*.28,1.53)
        const envelope=gain(0,keys)
        const sources:AudioBufferSourceNode[]=[]
        const wind=breath(120,.78,1,side*.72,envelope,sources)
        wind.setValueAtTime(120,t)
        wind.exponentialRampToValueAtTime(1540+side*165,t+1.32)
        wind.exponentialRampToValueAtTime(184,t+4.71)
        envelope.gain.linearRampToValueAtTime(.082,t+.72)
        envelope.gain.linearRampToValueAtTime(.028,t+2.95)
        envelope.gain.linearRampToValueAtTime(.1,t+4.4)
        envelope.gain.exponentialRampToValueAtTime(.0001,t+5.44)
        for(const source of sources)source.stop(t+5.5)
      }
      return
    }
    if(which==='soundCheck'){
      // Wait for the master fade, then play a brief fifth in the range of
      // small speakers. No sample download or voice interruption required.
      ping(587.33,.22,t+.08,.018,.56,keys)
      ping(880,.17,t+.25,.016,.65,keys)
      return
    }
    if(which==='adjust'){
      if(t-detent>.082){detent=t;tick(t,.107,1220,-.16)}
      return
    }
    if(which==='select'){
      ping(554,.042,t,.011,.31,keys,.06,1.012)
      return
    }
    if(which==='close'){
      return
    }
    if(which==='brake'){
      return
    }
    if(which==='throttle'&&t-detent<.056)return
    if(which==='throttle'){
      detent=t;tick(t,.227,1307+random()*212,-.688);tick(t+.018,.176,591,-.581)
      contact(t+.017,-.59,.542)
      ping(137,.035,t+.013,.009,.156,keys,-.512,.713)
    }else if(which==='switch'){
      tick(t,.226,3290,-.423);tick(t+.039,.312,1493,-.434)
      contact(t+.038,-.415,1)
      tick(t+.055,.08,2747,-.357)
    }else if(which==='key'){
      tick(t,.132,2530,.54);ping(714,.018,t+.009,.005,.117,keys,.41)
      contact(t+.018,.487,.29)
    }else{
      if(which==='start'){
        tick(t+.052,.096,893,-.28);contact(t+.061,-.254,.52)
        tick(t+.127,.065,1462,.156);contact(t+.126,.17,.31)
      }else if(which==='course'){
        tick(t,.139,1804,-.38);contact(t+.013,-.39,.67)
        tick(t+.077,.12,1131,.34);contact(t+.087,.29,.48)
      }
      const notes={
        start:[220,329.63,554.37],open:[440,659.26],course:[293.66,440.0,587.33],
        approach:[659.26,493.88],orbit:[329.63,440,554.37],alert:[329.63,329.63],reply:[587.33,659.26]
      }[which]
      const brief=which==='open'||which==='reply'
      notes.forEach((h,k)=>{
        const when=t+(which==='start'?.207:0)+k*(brief?.084:.178)
        ping(h,brief?.037:.061,when,.013,brief?.534:1.423,keys,.19*k-.16)
        ping(h*2.001,.0081,when,.006,.49,keys,.23)
        ping(h*1.004,.012,when+.018,.071,brief?.495:1.608,keys,-.325)
      })
    }
  }
  function update(f:Flight,lever:number,on:boolean,prefs:Preferences,speaking:boolean,departure?:Departure){
    const t=ctx.currentTime
    if(t-last<.032&&quietBefore===!on)return
    last=t;quietBefore=!on
    at(output.gain,on?prefs.level:0,t,on?.032:.012)
    const duck=speaking?.41:1
    at(keys.gain,speaking?.46:.75,t,speaking?.048:.29)
    at(cabin.gain,duck,t,.19)
    const v=Math.min(f.velocity.length()/light,1)
    if(departure&&on&&prefs.level>0){
      departureBus??=departureMix()
      departureBus.update(t,departure,v,duck)
    }else if(departureBus){
      departureBus.release(t)
      departureBus=undefined
    }
    const stress=Math.abs(lever)
    const thrust=.12+.21*Math.sqrt(v)+.64*stress
    at(plasma.gain,.18+.72*stress+.18*v,t,.154)
    at(nozzles.gain,.056,t,.185)
    const passage=1-.81*(departure?.crest??0)
    at(motors.gain,thrust*duck*passage,t,speaking||passage<1?.1:.32)
    const spin=76+18*Math.sqrt(v)+87*stress
    at(coils.gain,Math.sqrt(stress)*.67+v*.38,t,.392)
    at(wash,374+575*stress,t,.744)
    for(const [j,osc] of magnet.entries())at(osc.frequency,spin*[1,1.0069,2.017][j],t,.773)
    at(roar,138+282*thrust,t,.53)
    const pitch=41.2+7.8*Math.sqrt(v)+7*stress
    for(let j=0;j<5;j++)at(banks[j].frequency,pitch*[1,1.006,2,3,5][j],t,.82)
    const swell=departure?1-.43*Math.max(departure.ignition,departure.burn,departure.rush)+.35*departure.settle:1
    at(music.gain,prefs.music?.916*duck*swell:0,t,speaking?.11:.75)
    score(t,on&&prefs.music&&prefs.level>0,departure?.settle??0)
  }
  return {cue,update,spectrum,voice,dispose:()=>{}}
}

export function secondsSpoken(s:number){
  const n=Math.ceil(s)
  const mins=Math.floor(n/60),seconds=n%60
  const plural=(k:number,noun:string)=>k+' '+noun+(k===1?'':'s')
  return [mins?plural(mins,'minute'):'',seconds?plural(seconds,'second'):''].filter(Boolean).join(' and ')||'zero seconds'
}
export type AudioState='muted'|'waiting'|'playing'|'failed'
export function audio(view:{readonly inside:boolean},mobile=false){
  let context:AudioContext|undefined,graph:ReturnType<typeof mix>|undefined
  const prefs={...defaultAudio}
  let muted=false,failed=false
  // Camera changes never overwrite the pilot's mute or volume settings.
  // System speech bypasses Web Audio, so it needs the same gate as the mix.
  const audible=()=>view.inside&&!muted&&!failed&&prefs.level>0&&!document.hidden
  // On mobile WebKit, a running Web Audio graph can be routed as ambient
  // audio. Ask for media playback only for an audible, foreground flight.
  let previousType:string|undefined
  function playback(active:boolean){
    if(!mobile||active===(previousType!==undefined))return
    try{
      const session=(navigator as Navigator&{audioSession?:{type:string}}).audioSession
      if(!session)return
      if(active){
        const old=session.type
        session.type='playback'
        previousType=old
      }else{
        if(session.type==='playback')session.type=previousType!
        previousType=undefined
      }
    }catch{/* Browsers without a writable session keep their default output. */}
  }
  let lastTime=-1,lastAdvance=0
  function stalled(){
    return !!context&&context.currentTime===lastTime&&performance.now()-lastAdvance>1200
  }
  function dispose(){
    playback(false)
    lastTime=-1
    stopVoice()
    graph?.dispose()
    graph=undefined
    try{if(context)void context.close().catch(()=>{})}catch{}
    context=undefined
  }
  function fail(){failed=true;dispose()}
  function activate(){
    if(!audible())return
    try{
      // A closed or frozen destination cannot play the confirmation tone.
      // Replace it inside a user gesture, never from the animation loop.
      if(context?.state==='closed'||mobile&&stalled())dispose()
      playback(true)
      if(!context){localVoices();context=new AudioContext({latencyHint:'interactive'});graph=mix(context,mobile)}
      if(context.state==='suspended'||String(context.state)==='interrupted')void context.resume().catch(()=>{})
    }catch{fail()}
  }
  function foreground(){
    if(!mobile||!context||!audible())return
    playback(true)
    if(context.state!=='running'&&context.state!=='closed')void context.resume().catch(()=>{})
  }
  // A saved mute can mean there is no graph at all. Unlock synchronously
  // during the user's tap, before the next animation frame updates the mix.
  function enable(){
    muted=failed=false
    if(!prefs.level)prefs.level=defaultAudio.level
    activate()
  }
  function state():AudioState{
    if(muted||!prefs.level)return 'muted'
    if(failed||context?.state==='closed'||mobile&&stalled())return 'failed'
    return context?.state==='running'?'playing':'waiting'
  }
  function stopVoice(manualOnly=false){graph?.voice.stop(manualOnly)}
  function speak(text:string,automatic=true){
    if(automatic&&!prefs.speech||!audible()||!graph)return false
    return graph.voice.speak(text,automatic,prefs.voice,prefs.level)
  }
  return {
    prefs,activate,enable,foreground,state,stopVoice,speak,dispose,
    get reading(){return !!graph?.voice.reading},
    get announcing(){return !!graph?.voice.announcing},
    get canSpeak(){return audible()},
    cue(c:Cue){try{if(audible())graph?.cue(c)}catch{fail()}},
    update(f:Flight,lever:number,quiet:boolean,departure?:Departure){
      muted=quiet
      const on=audible()
      if(mobile&&context){
        if(!on){
          playback(false)
          lastTime=-1
        }else if(context.currentTime!==lastTime){
          lastTime=context.currentTime
          lastAdvance=performance.now()
        }
      }
      if(!on||graph?.voice.automatic&&!prefs.speech)stopVoice()
      try{graph?.update(f,lever,on,prefs,graph.voice.active,departure)}catch{fail()}
    },
    spectrum(){
      try{return audible()&&context?.state==='running'?graph?.spectrum():undefined}catch{return undefined}
    },
    status(){
      if(state()==='failed')return 'Audio unavailable'
      if(muted||prefs.level===0)return 'Muted'
      if(!view.inside)return 'Cockpit only'
      return context?.state==='running'?'Audio on':'Tap or press a key to start sound'
    }
  }
}
