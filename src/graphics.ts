import * as T from 'three'
import {retire,unbind} from './context.ts'
import {active,au,lightSource} from './system.ts'
import {solarPower} from './universe/physics.ts'
import {orbitalAttitude} from './orbitalAttitude.ts'
import {directLight} from './illumination.ts'
import {Flight,center,bodies} from './flight.ts'
import {boarding} from './boarding.ts'
import {changeover} from './changeover.ts'
import {exteriorWeather,resolution} from './resolution.ts'
import {optics} from './optics.ts'
import {environment} from './finish.ts'
import {worldBounce} from './bounce.ts'
import type {seatResponse} from './seat.ts'
import {glazing} from './windows.ts'
import {pressureCell} from './pressure.ts'
import {details} from './fuselage.ts'
import type {Drive} from './driveState.ts'
import {propulsion} from './drives.ts'
import {attitudeJets} from './attitudeJets.ts'
import {passage} from './passage.ts'
import type {Departure} from './departure.ts'
import {deck} from './deck.ts'
import {orbitBeacon} from './orbitBeacon.ts'
import type {GameOrbit} from './orbitAccess.ts'
import {shell} from './ship.ts'
import {meridian} from './airframe.ts'
import {world,type Scenery} from './world.ts'
import {wormholeLens,type LensFrame} from './wormholes/lens.ts'
import {innerGlass} from './laminate.ts'
import {angles,initialPose} from './attitude.ts'
import {setExterior,type ExteriorPose} from './pointing.ts'
import {takeSpaceContext} from './webgl.ts'
export function graphics(canvas:HTMLCanvasElement,flight:Flight,firstEarth=false){
  const gl=takeSpaceContext(canvas)
  const render=new T.WebGLRenderer({
    canvas,
    context:gl?.context,
    antialias:gl?.attrs.antialias??true,
    powerPreference:gl?.attrs.powerPreference??'high-performance',
    alpha:false
  })
  render.autoClear=false
  render.shadowMap.enabled=true
  render.shadowMap.type=T.PCFShadowMap
  render.toneMapping=T.ACESFilmicToneMapping
  render.toneMappingExposure=1.13
  let space=world(firstEarth)
  const post=optics(render),secondary=optics(render,true),lensEffect=wormholeLens(render)
  const cut=changeover(render,()=>{
    if(active.solar)return false
    const b=bodies[flight.nearest],a=b.source?.atmosphere
    return flight.altitude<2*b.radius&&!!(a?.cloudCoverage??a?.cloudMap)
  })
  let interior:T.Texture|undefined,exterior=environment(render,false)
  const ensureInterior=()=>interior??=environment(render,true)
  const craft=new T.Scene(),eye=new T.PerspectiveCamera(57,1,.009,160)
  const sun=new T.DirectionalLight(0xffe0b7,4.62)
  sun.shadow.mapSize.set(2048,2048)
  sun.shadow.camera.left=sun.shadow.camera.bottom=-20
  sun.shadow.camera.right=sun.shadow.camera.top=20
  sun.shadow.camera.near=1;sun.shadow.camera.far=87
  sun.shadow.normalBias=.006;sun.shadow.bias=-.00009
  sun.castShadow=true
  let sourceColors=bodies.map(body=>new T.Color(body.color))
  const companion=new T.DirectionalLight(0xffffff,0)
  craft.add(companion,companion.target)
  const fill=new T.HemisphereLight(0xffefe7,0x8db5e5,.53)
  const earthshine=new T.DirectionalLight(0x83b5ff,.37)
  craft.add(earthshine,earthshine.target)
  const textures:T.Texture[]=[...space.tex]
  const weather={clouds:{value:space.clouds.value as T.Texture},night:{value:space.night.value as T.Texture}}
  const panes=glazing(textures,weather.clouds,weather.night),cell=pressureCell()
  const hull=shell(panes.material),cabin=deck(flight,textures,weather),motors=propulsion()
  const jets=attitudeJets()
  craft.add(jets.group)
  const glass=innerGlass(hull,panes.material)
  const beacon=orbitBeacon(hull,hitsGlass)
  hull.add(motors.group,details(),cell.group)
  const transit=passage(craft,hull)
  craft.add(sun,sun.target,fill,hull,cabin.group)
  const warm=new T.PointLight(0xffc286,2.4,5,2)
  warm.position.set(0,1.22,-13.35)
  const bounce=new T.PointLight(0xffe4cf,.7,4)
  bounce.position.set(.22,.27,-12.94)
  // Diffuse light returned to the instruments by the forward sill.
  const rim=new T.SpotLight(0xffc18a,0,3.1,.728,.732,1.94)
  // A low, broad secondary source is the warm patch of the lit
  // side return. It tracks the Sun left to right across the console.
  const spill=new T.SpotLight(0xffb779,0,2.024,1.125,.89,1.62)
  craft.add(warm,bounce,rim,rim.target,spill,spill.target)
  const attitude=active.solar?initialPose(flight.t).rotation:
    orbitalAttitude(flight.anchor!,flight.t,'Horizon',false,0).rotation
  const view:ExteriorPose & {inside:boolean,yaw:number,pitch:number}={inside:false,yaw:0,pitch:0,shoulder:0,...boarding(0)}
  const maxEdge=Math.min(render.capabilities.maxTextureSize,render.getContext().getParameter(render.getContext().MAX_RENDERBUFFER_SIZE),8192)
  const display=resolution(canvas,maxEdge,(width,height,samples,weatherExtra)=>{
    const aspect=Math.max(1,innerWidth)/Math.max(1,innerHeight)
    space.cloudSteps.value=samples
    space.cloudExtra.value=weatherExtra
    if(width!==canvas.width||height!==canvas.height){
      cut.invalidate()
      render.setSize(width,height,false)
    }
    post.resize(canvas.width,canvas.height)
    for(const c of [space.camera,eye])c.aspect=aspect
  })
  let prevInside:boolean|null=null
  let last=flight.t,loadClass=0
  const fit=meridian
  // PMREM data lives solely in GPU render targets, so rebuild both light
  // probes after a context restore. The cockpit and hull
  // stay mounted and the active simulation is untouched.
  function releaseBindings(){
    lensEffect.dispose()
    cut.unbind()
    unbind(craft,space.scene)
    space.unbind()
    post.unbind();secondary.unbind()
    sun.shadow.map?.dispose()
    interior?.dispose();interior=undefined;exterior.dispose()
  }
  function recover(){
    if(view.inside)interior=environment(render,true)
    exterior=environment(render,false)
    prevInside=null
    render.resetState()
  }
  function warmCockpit(){
    if(interior)return
    const env=ensureInterior()
    if(prevInside===null)craft.environment=env
    render.compile(craft,eye)
    if(!view.inside)craft.environment=exterior
  }
  function replaceSpace(next:Scenery){
    next.camera.aspect=space.camera.aspect
    next.cloudSteps.value=space.cloudSteps.value
    next.cloudExtra.value=space.cloudExtra.value
    space=next
    textures.splice(0,textures.length,...space.tex)
    weather.clouds.value=space.clouds.value
    weather.night.value=space.night.value
    sourceColors=bodies.map(b=>new T.Color(b.color))
    rim.color.set(0xffc18a)
    spill.color.set(0xffb779)
    prevInside=null
  }
  function draw(lights:number,engines:Drive,response:ReturnType<typeof seatResponse>,departure?:Departure,motion=1,beaconFrame?:{place:GameOrbit,rotation:T.Quaternion},link?:LensFrame){
    if(!link)lensEffect.release()
    const pilot=fit.eye,ratio=fit.length/meridian.length
    const surge=departure?.rush??0
    const crest=(departure?.crest??0)*motion
    const load=Math.max(departure?.ignition??0,departure?.burn??0)
    // Diagonal input shares one thrust budget between the two axes.
    const side=engines.lateral
    const sideAmount=side?Math.hypot(side.x,side.y):0
    const unit=side?engines.power/Math.hypot(sideAmount,side.z):engines.power
    const pressure=side?unit*sideAmount:departure?.puff??0
    const u=link?.phase??-1
    const tunnel=u<0?0:T.MathUtils.smootherstep(u,0,.17)*(1-T.MathUtils.smootherstep(u,.78,1))
    const pull=!link?0:u<0?T.MathUtils.smoothstep(link.age,0,1.25)*Math.min(1,1.45*link.gate.radius/link.offset.length()):u<.17?1-tunnel:0
    lights*=1-.27*load-.14*surge-.34*tunnel
    motors.update(flight.t,side?unit*Math.abs(side.z):unit,engines.reverse,flight.t-last)
    last=flight.t
    cut.draw(view.inside,(seat,target)=>{
      jets.update(fit.ports,pressure,departure?.side??1,engines.lateral)
      jets.plume.visible=!seat&&pressure>0
      transit(flight,attitude,target?.height??canvas.height,ratio,seat||pressure>0?0:motion,surge,jets.glow)
      glass(seat,lights)
      eye.far=Math.max(160,160*ratio)
      if(seat){
        eye.position.copy(pilot).addScaledVector(response.offset,fit.deskScale)
        eye.quaternion.copy(response.rotation).multiply(angles(view.yaw,view.pitch-.024))
        if(departure&&motion>0){
          const t=departure.elapsed
          eye.position.z+=fit.deskScale*motion*(.025*departure.burn+.007*surge)
          eye.position.x-=fit.deskScale*motion*.0019*pressure*departure.side
          eye.position.y+=fit.deskScale*motion*.00047*load*(Math.sin(t*57.55)+.34*Math.sin(t*83.14))
          eye.rotateX(motion*(.007*departure.burn+.00049*load*Math.sin(t*39.67)))
        }
        eye.near=.009;eye.fov=59+5.9*(1-T.MathUtils.smoothstep(eye.aspect,1.32,1.704))
      }else{
        setExterior(eye,view,ratio,attitude)
        // Shorten the boom if it would swing through a boulder.
        const i=flight.nearest
        if(bodies[i].id==='sol.bennu'){
          const rel=flight.position.clone().sub(center(i,flight.t))
          const inward=-rel.clone().normalize().dot(eye.position.clone().applyQuaternion(attitude).normalize())
          if(inward>0)eye.position.clampLength(0,1000*(rel.length()-.296)/inward)
        }
      }
      eye.fov+=motion*((seat?3.8:6.4)*surge-1.23*(departure?.ignition??0))+2.7*crest
      if(link){
        eye.fov+=motion*(12*tunnel+3*pull)
        eye.rotateZ(motion*tunnel*.067*Math.sin(6.28*u))
      }
      eye.updateProjectionMatrix()
      if(beaconFrame&&!cut.active)beacon.draw(beaconFrame.place,attitude,eye,seat,beaconFrame.rotation)
      else beacon.hide()
      warm.intensity=(seat?1.392:2.32)*lights*fit.deskScale**2
      bounce.intensity=((seat?.363:.65)+.279*response.load+1.45*crest)*lights*fit.deskScale**2
      bounce.color.setRGB(1-.23*surge-.46*crest,.777+.105*response.load,.624+.334*response.load+.33*surge+.86*crest)
      if(seat!==prevInside){
        prevInside=seat
        const size=seat?3.8:21*ratio
        const sc=sun.shadow.camera
        sc.left=sc.bottom=-size;sc.right=sc.top=size
        sc.far=Math.max(87,87*ratio)
        sc.updateProjectionMatrix()
        sun.target.position.copy(seat?pilot:new T.Vector3())
        sun.shadow.normalBias=seat?.0015:.013
        sun.shadow.bias=seat?-.000009:-.000067
        sun.shadow.radius=seat?2.2:1.45
        craft.environment=seat?ensureInterior():exterior
      }
      const c=space.camera
      if('eyeOffset' in space){
        space.eyeOffset.copy(eye.position).applyQuaternion(attitude).multiplyScalar(.001)
        space.survey.full=display.fullSurvey
      }
      c.quaternion.copy(attitude).multiply(eye.quaternion)
      c.fov=eye.fov;c.updateProjectionMatrix()
      const main=lightSource(flight.position,flight.t)
      const source=main===undefined?new T.Vector3(.5,.25,-1):center(main,flight.t).sub(flight.position)
      const illumination=(i:number,distance:number)=>directLight(distance/au/Math.sqrt(bodies[i].luminosity/solarPower))
      const irradiance=main===undefined?0:illumination(main,source.length())
      const visible=space.update(flight,target?.height??canvas.height,seat,lights)*irradiance
      craft.environmentIntensity=seat?.66*lights:.88*(.23+.77*irradiance)
      panes.update(flight,attitude,visible,true)
      cell.light(lights)
      const nearby=flight.nearest
      const relative=center(nearby,flight.t).sub(flight.position)
      const radius=bodies[nearby].radius
      const body=bodies[nearby]
      const solidAngle=body.hole?0:(radius/relative.length())**2
      loadClass=(seat?64:0)+(solidAngle>1/9?nearby:50)
      const phase=relative.clone().normalize().dot(source.normalize())
      earthshine.intensity=(body.luminosity||main===undefined?0:solidAngle*(.145+.63*(1-phase)))*(seat?.45:.93)
      earthshine.color.set(active.solar?(body.slot===0?0x83b7ff:body.slot===5?0xff9169:0xdcd4c8):body.color)
      earthshine.position.copy(relative).normalize().applyQuaternion(attitude.clone().invert()).multiplyScalar(21)
      sun.intensity=visible*(seat?6.62:4.94)
      sun.color.set(seat?0xffcd99:0xffdebd)
      if(!active.solar&&main!==undefined){
        const tint=sourceColors[main]
        sun.color.lerp(tint,.81)
        // Filtered daylight reaches both the outer hull and the sill.
        // Keep a little warmth from the bronze trim and the fixed lamps.
        rim.color.set(0xffc18a).lerp(tint,.86)
        spill.color.set(0xffb779).lerp(tint,.74)
      }
      companion.intensity=0
      if(active.lights.length>1){
        const other=active.lights.find(j=>j!==main)!
        const secondary=center(other,flight.t).sub(flight.position)
        companion.color.copy(sourceColors[other])
        companion.intensity=illumination(other,secondary.length())*space.transmission[other]*(seat?3.75:3.2)
        companion.position.copy(secondary).normalize().applyQuaternion(attitude.clone().invert()).multiplyScalar(47*ratio)
      }
      fill.intensity=seat?.23:.358*(.33+.67*irradiance)
      const key=source.applyQuaternion(attitude.clone().invert())
      worldBounce(body,earthshine.position.clone().normalize(),key,seat?0:Math.sqrt(solidAngle),irradiance,seat?-1:motors.power,motors.reverse)
      sun.position.copy(key).multiplyScalar(Math.max(47,47*ratio)).add(sun.target.position)
      const direct=T.MathUtils.smoothstep(-key.z,.34,.737)*(1-T.MathUtils.smoothstep(Math.abs(key.y-.09),.067,.472))
      const size=fit.deskScale
      rim.position.set(key.x*2.14,.528,-1.784).multiplyScalar(size).add(pilot)
      rim.target.position.set(key.x*1.142,-.352,-.838).multiplyScalar(size).add(pilot)
      rim.intensity=direct*visible*(seat?10.257:6.17)*size*size
      spill.position.set(key.x*1.92,.358,-.69).multiplyScalar(size).add(pilot)
      spill.target.position.set(key.x*.388,-.347,-1.017).multiplyScalar(size).add(pilot)
      spill.intensity=seat?direct*visible*1.59*size*size*T.MathUtils.smoothstep(Math.abs(key.x),.092,.576):0
      if(link){
        const shine=.63*pull+tunnel
        const angle=u<0?0:u*11.5*motion
        sun.intensity*=1-.97*tunnel
        // Follow the mouth even when the pilot yaws away. In binaries,
        // keep the secondary star's contribution as the aperture opens.
        const bearing=u<0?link.offset.clone().applyQuaternion(attitude.clone().invert()):
          new T.Vector3(31*Math.sin(angle),14*Math.cos(angle),-38)
        const tint=new T.Color(0x84dcff).lerp(new T.Color(0xffb982),.5-.5*Math.cos(angle))
        const glow=shine*(seat?4.1:6.3)
        companion.intensity=companion.intensity*(1-tunnel)+glow
        const share=glow/Math.max(companion.intensity,1e-8)
        companion.position.lerp(bearing.setLength(47*ratio),share)
        companion.color.lerp(tint,share)
        earthshine.intensity*=1-tunnel
        bounce.color.lerp(tint,.94*shine)
        bounce.intensity+=shine*(seat?.83:1.05)
        craft.environmentIntensity*=1-.61*tunnel
      }
      const lens=target?secondary:post
      if(target)lens.resize(target.width,target.height)
      const steps=space.cloudSteps.value,extra=space.cloudExtra.value
      if(target){
        space.cloudSteps.value=Math.min(steps,9)
        space.cloudExtra.value=0
      }else if(!seat){
        const weather=exteriorWeather(display.mode,canvas.width*canvas.height,steps,extra)
        space.cloudSteps.value=weather.steps
        space.cloudExtra.value=weather.extra
      }
      lens.composite(craft,eye,seat,hull=>{
        if('prepareClouds' in space)space.prepareClouds(render,c,target,display.cloudPixels,hull)
        space.render(render)
        if(link)lensEffect.paint(link,eye,c,attitude,seat)
      },target,!link)
      space.cloudSteps.value=steps;space.cloudExtra.value=extra
    })
  }
  function dispose(){
    releaseBindings()
    beacon.dispose()
    space.dispose()
    retire(render)
    active.dispose()
  }
  function hitsGlass(ray:T.Raycaster){
    return ray.intersectObject(glass.pane,false).length>0
  }
  return {view,attitude,draw,eye,get space(){return space},replaceSpace,render,cabin,beacon,hitsGlass,cut,display,recover,warmCockpit,releaseBindings,dispose,get loadClass(){return loadClass}}
}
