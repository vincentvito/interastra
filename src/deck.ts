import type {OrbitMode} from './orbitalAttitude.ts'
import type {Departure} from './departure.ts'
import {readout} from './readout.ts'
import {mobileDeck} from './mobileDeck.ts'
import type {AudioState} from './sound.ts'
import {powder} from './trim.ts'
import {grip,sidestick} from './handsets.ts'
import {pedestal,dial,panel,brushed,stripLights} from './pedestal.ts'
import {chamfer} from './metalwork.ts'
import {fastening} from './pressure.ts'
import * as T from 'three'
import {parts,paint,lit,ivory,gray,steel,graphite,deep,orange,lamp,pilot} from './ship.ts'
import {Flight,bodies,center} from './flight.ts'
import {screen as display,cluster,keyLegends,dialLegends,type Weather} from './instruments.ts'

const black=paint(0x16191d,.24,.63),silver=powder(0xc7bfae,.77,.308),soft=powder(0x454343,.25,.451)
export type Action='view'|'orbit'|'map'|'terminal'|'assist'|'brake'|'takeover'|'slower'|'faster'|'help'|'donate'|'mute'|'throttle'|'light'|'stick'
export interface PanelState{earthrise?:'orbit'|'verified',firstFlight?:number,takeover?:number,touchAudio?:AudioState,orbitMode:OrbitMode,departure?:Departure,aligned?:boolean,power?:number,meter?:()=>Float32Array|undefined,setting:number,motion:number,invertPitch:boolean,brake?:boolean,mute:boolean,hidden:boolean,lever:number,lights:number,computer?:string,steerX:number,steerY:number}
export function deck(f:Flight,textures:T.Texture[],weather?:Weather){
  const group=new T.Group(),targets:T.Object3D[]=[]
  group.position.copy(pilot)
  function mount(x:number,y:number,z:number,rx=0,ry=0,rz=0){
    const g=new T.Group()
    g.rotation.set(rx,ry,rz,'YXZ');g.position.set(x,y,z);group.add(g);return g
  }
  function hot(parent:T.Group,action:Action,x:number,y:number,z:number,w:number,h:number,depth=.016,list=targets){
    const proxy=new T.Mesh(new T.BoxGeometry(w,h,depth),new T.MeshBasicMaterial({visible:false}))
    proxy.position.set(x,y,z);proxy.userData.action=action
    parent.add(proxy);list.push(proxy)
  }
  const indicator=stripLights()
  const consoleBase=pedestal(indicator.material)
  group.add(consoleBase)
  let compact:T.Group|undefined
  function fit(eye=pilot,scale=1,custom=false){
    group.position.copy(eye);group.scale.setScalar(scale)
    readout.station.value.set(eye.x,eye.y,eye.z,scale)
    if(custom&&!compact){compact=pedestal(indicator.material,true);group.add(compact)}
    consoleBase.visible=!custom
    if(compact)compact.visible=custom
  }
  const rot=-.81
  function console(x:number,y:number,z:number,w:number,h:number,swivel=0){
    const g=mount(x,y,z,rot,swivel)
    const k=parts()
    chamfer(k,black,0,0,-.076,w+.043,h+.039,.139,.038,.011)
    chamfer(k,soft,0,0,-.029,w+.029,h+.029,.049,.03,.007)
    chamfer(k,panel,0,0,-.015,w+.012,h+.012,.032,.023,.006)
    chamfer(k,deep,0,0,-.004,w-.022,h-.021,.014,.016,.003)
    chamfer(k,black,0,0,.001,w-.046,h-.039,.008,.012,.002)
    for(const dx of [-1,1])for(const dy of [-1,1]){
      fastening(k,dx*(w/2-.009),dy*(h/2-.012),.004,.006)
    }
    g.add(k.finish())
    return g
  }
  const centre=console(0,-.278,-1.133,.727,.353)
  const primary=display(centre,.666,.295,1152,480,0,0,.006)
  hot(centre,'map',0,0,.001,.72,.36)
  hot(centre,'help',.242,-.122,.013,.19,.055)
  const lowerKey=targets.at(-1)!
  hot(centre,'orbit',.181,.063,.013,.239,.049)
  const orbitControl=targets.at(-1)!
  const right=console(.602,-.223,-1.145,.348,.206,-.241)
  const terminal=display(right,.303,.148,624,296,0,0,.006)
  hot(right,'terminal',0,0,.001,.36,.208)
  hot(right,'donate',.094,-.048,.013,.105,.042)
  const donateControl=targets.at(-1)!
  const keys=mount(.558,-.349,-1.019,-1.032,-.19)
  const k=parts()
  k.box(deep,0,0,-.014,.296,.122,.03,.01)
  for(let j=0;j<4;j++)for(let i=0;i<11;i++){
    k.box(i===10&&j===3?orange:black,(i-5)*.025,.039-j*.026,.004,.023,.022,.012,.003)
  }
  keys.add(k.finish());keyLegends(keys);hot(keys,'terminal',0,0,.004,.296,.13)
  const left=console(-.602,-.268,-1.121,.345,.339,.231)
  const legends=display(left,.317,.047,768,100,0,.121,.008)
  const switches:T.Group[]=[]
  // A separate amber collar on the Assist toggle indicates autopilot.
  const contact=lit(0xff9e37),unlit=new T.Color(0x31281f),energized=contact.color.clone()
  const a=parts()
  for(let i=0;i<4;i++){
    const x=(i-1.5)*.079
    chamfer(a,graphite,x,.035,.006,.065,.093,.015,.008,.003)
    chamfer(a,black,x,.032,.016,.045,.069,.021,.006,.004)
    a.tube(brushed,x,.034,.025,.02,.013,Math.PI/2,0,.02,6)
    if(i===0)a.tube(contact,x,.034,.032,.018,.0025,Math.PI/2,0,.0175,32)
    a.tube(black,x,.034,.032,.014,.01)
    const lever=new T.Group(),l=parts()
    l.tube(silver,0,0,.017,.006,.041,Math.PI/2,0,.0042)
    l.tube(i===1?orange:brushed,0,0,.041,.0062,.029)
    l.tube(i===1?orange:gray,0,0,.056,.0067,.006)
    l.tube(silver,0,0,.059,.006,.002)
    lever.add(l.finish());lever.position.set(x,.026,.034);switches.push(lever);left.add(lever)
    hot(left,(['assist','brake','mute','light'] as Action[])[i],x,.069,.027,.078,.149,.066)
  }
  const knobs:T.Group[]=[]
  for(let i=0;i<3;i++){
    const x=(i-1)*.102
    const knob=dial(a,x,-.092,i===1)
    left.add(knob);knobs.push(knob)
    hot(left,(['slower','takeover','faster'] as Action[])[i],x,-.082,.028,.1,.126,.061)
  }
  dialLegends(left)
  left.add(a.finish())
  const throttle=mount(-.759,-.417,-.892)
  throttle.add(grip());throttle.scale.x=.899;hot(throttle,'throttle',0,.187,0,.214,.073,.069)
  const stick=mount(.75,-.402,-.92)
  stick.add(sidestick())
  hot(stick,'stick',-.018,.161,0,.117,.193,.102)
  const updateCluster=cluster(primary,terminal,legends,textures,weather)
  let mobile:ReturnType<typeof mobileDeck>|undefined
  const touchTargets:T.Object3D[]=[]
  let last=-100,tick=-100,position=0,pressed=-1e4,lastSetting:number|undefined,checking=false
  let chartBodies=bodies
  function actuate(action:Action){
    mobile?.press(action)
    if(action==='takeover'||action==='stick')pressed=performance.now()
  }
  function update(s:PanelState,now:number,attitude:T.Quaternion){
    if(s.touchAudio&&!mobile){
      mobile=mobileDeck()
      group.add(mobile.group)
      for(const {key,action} of mobile.keys){
        hot(key,action,0,0,.02,.106,.084,.016,touchTargets)
      }
    }
    if(mobile){
      mobile.group.visible=!!s.touchAudio&&!s.hidden
      if(s.touchAudio){
        mobile.update(s.touchAudio,innerHeight,now)
        // Expand each invisible hit area outwards from the centre seam.
        // The switches remain easy to press even with short browser bars.
        const min=48/(innerHeight*mobile.group.scale.x)
        for(const target of touchTargets){
          const width=Math.max(.106,min)
          target.scale.set(width/.106,Math.max(1,min/.084),1)
          target.position.x=Math.sign(target.parent!.position.x)*(width-.106)/2
        }
      }
    }
    const dt=T.MathUtils.clamp((now-tick)*.001,0,.08)
    tick=now
    const d=f.trip?s.departure:undefined
    const strength=f.trip&&!s.hidden?1.32+1.55*(d?.ignition??0):0
    contact.color.copy(energized).multiplyScalar(strength).add(unlit)
    indicator.set(s.power??0,f.trip?2:f.assist?1:0,!!s.brake,s.lights,s.hidden,dt)
    lowerKey.userData.action=f.trip?'takeover':'help'
    // Cover the full legend, with extra vertical tolerance for thumbs.
    lowerKey.scale.set(f.trip?1.23:1,f.trip&&s.touchAudio?T.MathUtils.clamp(960/innerHeight,1.4,2.5):1,1)
    orbitControl.userData.action=f.anchor&&!s.hidden?'orbit':'map'
    donateControl.userData.action=s.hidden||d?.checklist?'terminal':'donate'
    const index=T.MathUtils.clamp((Math.log10(s.setting)+3)/8.48,0,1)
    if(lastSetting!==undefined&&s.setting!==lastSetting){
      const dir=Math.sign(s.setting-lastSetting)
      const knob=knobs[dir>0?2:0]
      knob.rotation.z-=dir*.91
    }
    lastSetting=s.setting
    position=T.MathUtils.damp(position,index-.354,14,dt)
    let angle=f.trip?(f.phase==='Braking'?-.26:f.phase==='Cruise'?.33:.65):
      f.stopping?-.38:T.MathUtils.clamp(s.lever+position*.42,-1,1)
    if(d&&angle>0){
      // Follow the actual drive envelope. The time ramp keeps the lever
      // from jumping to its first detent as the map closes.
      const advance=T.MathUtils.smootherstep(d.elapsed,.16,1.22)
      angle=advance*Math.min(1,angle+.14*d.ignition+.35*d.burn)
    }
    throttle.rotation.x=T.MathUtils.damp(throttle.rotation.x,-angle*.43,d?8:23,dt)
    stick.rotation.x=T.MathUtils.damp(stick.rotation.x,s.steerY*.23,25,dt)
    stick.rotation.z=T.MathUtils.damp(stick.rotation.z,-s.steerX*.28,25,dt)
    knobs[0].rotation.z=T.MathUtils.damp(knobs[0].rotation.z,.16-position*1.95,13,dt)
    const latch=d?T.MathUtils.smoothstep(d.elapsed,.12,.4)*(1-T.MathUtils.smoothstep(d.elapsed,.42,.76)):0
    knobs[1].position.z=-.008*Math.max(latch,Math.max(0,1-(now-pressed)/270)**2)
    knobs[1].rotation.z=T.MathUtils.damp(knobs[1].rotation.z,f.trip?-.79:0,14,dt)
    knobs[2].rotation.z=T.MathUtils.damp(knobs[2].rotation.z,-.16-position*1.95,13,dt)
    const states=[f.assist,s.brake,s.touchAudio?s.touchAudio==='playing':!s.mute,s.lights>.45]
    switches.forEach((g,i)=>{g.rotation.x=T.MathUtils.damp(g.rotation.x,states[i]?-.345:.497,39,dt)})
    const checklist=!!d?.checklist
    // A handoff retires the previous globe texture. Bind the new one on
    // the first frame even when the normal dial cadence would skip it.
    if(chartBodies===bodies&&checklist===checking&&now-last<(s.takeover?32:checklist?50:f.anchor||f.trip?100:45))return
    chartBodies=bodies
    checking=checklist
    last=now
    updateCluster(f,s,attitude)
  }
  return {group,targets,touchTargets,update,fit,actuate}
}
