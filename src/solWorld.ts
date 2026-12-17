import * as T from 'three'
import {Vector3 as V} from 'three'
import {bodies,center,Flight} from './flight.ts'
import {bennuSurface,unpackSurvey} from './bennuSurface.ts'
import {ids,basis,bodyIndex} from './system.ts'
import {planetVS,planetFS,haloFS,ringVS,ringFS} from './planetShaders.ts'
import {initialPose} from './attitude.ts'
import {blackMarble} from './blackMarble.ts'
import {footpoints,prominences,solarFS} from './solar.ts'
import {createSky} from './sky.ts'
import {pairLight} from './illumination.ts'
import {polarLights} from './aurora.ts'
import {earthTerrain} from './earthTerrain.ts'
import {terrain,type Solid} from './terrain.ts'

let profile:Uint8ClampedArray|undefined
export const belts=new T.TextureLoader().load('/maps/voyager.png',texture=>{
  const strip=document.createElement('canvas')
  strip.width=texture.image.width;strip.height=1
  const ctx=strip.getContext('2d')
  if(!ctx)return
  ctx.drawImage(texture.image,0,0)
  profile=ctx.getImageData(0,0,strip.width,1).data
})
belts.minFilter=T.LinearMipmapLinearFilter
export function rings(){
  const disk=new T.Mesh(new T.RingGeometry(1.11,2.451,1024),new T.ShaderMaterial({
    vertexShader:ringVS,fragmentShader:ringFS,uniforms:{
      figure:{value:bodies[7].figure},sunlight:{value:new V(-.81,.28,.49).normalize()},exposure:{value:1},belts:{value:belts}},
    transparent:true,side:T.DoubleSide,depthWrite:false,forceSinglePass:true
  }))
  disk.renderOrder=3
  return disk
}

async function unpack(file:string){
  const res=await fetch('/maps/'+file+'.gz')
  if(!res.ok||!res.body)throw Error('Surface data unavailable')
  return unpackSurvey(res)
}
function weatherVolume(bytes=new ArrayBuffer(4),edge=1){
  if(bytes.byteLength!==edge**3*4)throw Error('Incomplete cloud density field')
  if(edge===1)new Uint8Array(bytes).fill(128)
  const texture=new T.Data3DTexture(new Uint8Array(bytes),edge,edge,edge)
  texture.format=T.RGBAFormat
  texture.wrapS=texture.wrapT=texture.wrapR=T.RepeatWrapping
  texture.minFilter=T.LinearMipMapLinearFilter;texture.magFilter=T.LinearFilter
  texture.generateMipmaps=true;texture.needsUpdate=true
  return texture
}
async function loadStorm(){
  const buffer=await unpack('storm')
  if(buffer.byteLength!==1280*1280*2)throw Error('Incomplete storm data')
  const tex=new T.DataTexture(new Uint8Array(buffer),1280,1280,T.RGFormat)
  tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearMipmapLinearFilter
  tex.generateMipmaps=true;tex.needsUpdate=true
  return tex
}
export function world(firstEarth=false){
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(58,1,.51,42000)
  const sky=createSky(scene,()=>profile)
  const loader=new T.ImageLoader()
  const deferred:(()=>void)[]=[]
  const essential:Promise<boolean>[]=[sky.catalogue]
  function load(name:string,local=true){
    const tex=new T.Texture<HTMLImageElement>()
    const start=(done?:(ok:boolean)=>void)=>loader.load('/maps/'+name,image=>{
      tex.image=image
      tex.needsUpdate=true
      done?.(true)
    },undefined,()=>done?.(false))
    if(!firstEarth)start()
    else if(local)essential.push(new Promise(resolve=>start(resolve)))
    else deferred.push(()=>start())
    if(name.endsWith('clouds.jpg')){tex.format=T.RedFormat;tex.wrapT=T.RepeatWrapping}
    tex.wrapS=T.RepeatWrapping;tex.anisotropy=6
    return tex
  }
  const random=new Uint8Array(512*512)
  let seed=8117
  for(let k=0;k<random.length;k++)random[k]=256*(seed=seed*16807%2147483647)/2147483647
  const scatter=new T.DataTexture(random,512,512,T.RedFormat)
  scatter.wrapS=scatter.wrapT=T.RepeatWrapping
  scatter.minFilter=T.LinearMipMapLinearFilter;scatter.magFilter=T.LinearFilter
  scatter.generateMipmaps=true;scatter.needsUpdate=true
  const cities=blackMarble(),coast=earthTerrain()
  const solids=[1,3,5] as const
  const heights=Object.fromEntries(solids.map(i=>[i,terrain(scene,i)]))

  const cloudSteps={value:12},cloudExtra={value:0},mist={value:weatherVolume()},motion={value:new T.Vector3()}
  const clouds={value:load('clouds.jpg')},night={value:load('2k_earth_nightmap.jpg')}
  const tex=bodies.map((b,i)=>load(b.texture.slice(6),i===0||i===2))
  const time={value:0},storm={value:new V()},weather={value:0}
  let weatherStart=-Infinity
  // The giant planets use the surface-detail sampler for a shared jet
  // field. Earth has its own normal/water map in the same sampler slot.
  const atmosphereDetail=(i:number)=>i===4||i>=6
  const neutral=new T.DataTexture(new Uint8Array([128,128,128,255]),1,1)
  neutral.needsUpdate=true
  const pattern={value:neutral as T.Texture}
  const flat=new T.DataTexture(new Uint8Array([0]),1,1,T.RedFormat)
  flat.needsUpdate=true
  const stormMap={value:flat as T.Texture},surface={value:flat as T.Texture},detail={value:0}
  const fine=new T.SphereGeometry(1,320,184),coarse=new T.SphereGeometry(1,64,36)
  let terrainSphere:T.SphereGeometry|undefined
  const bennu=bodyIndex('sol.bennu')
  const asteroid=bennuSurface(bodies[bennu].radius,tex[bennu])
  scene.add(asteroid.mesh)
  const eyeOffset=new V(),survey={full:false}
  const planets=Object.fromEntries(ids.filter(i=>i!==bennu).map(i=>{
    const mesh=new T.Mesh(coarse,new T.ShaderMaterial({
      vertexShader:planetVS,fragmentShader:i===2?solarFS:planetFS,
      uniforms:{pairCaster:{value:new V()},pairSun:{value:new V()},conjunction:{value:false},phaseLight:{value:0},
        figure:{value:bodies[i].figure},...cities.uniforms,...(heights[i]??heights[1]).uniforms,...coast.uniforms,clouds,night,cloudSteps,cloudExtra,mist,motion,surface:atmosphereDetail(i)?pattern:surface,detail,storm,stormMap,weather,belts:{value:belts},scatter:{value:scatter},tex:{value:tex[i]},sun:{value:new V()},localSun:{value:new V()},
        toLocal:{value:new T.Matrix3()},time,spots:{value:footpoints},kind:{value:i},elevation:{value:flat as T.Texture}}
    }))
    scene.add(mesh)
    return [i,mesh] as const
  }))
  // Start only on a lunar flight or near the Moon. The normal colour
  // texture remains usable if the optional height field is unavailable.
  let lunarRequested=false,disposed=false
  async function loadLunarHeights(){
    lunarRequested=true
    const buffer=await unpack('lunar-heights')
    if(disposed||buffer.byteLength!==2880*1440*2)return
    const map=new T.DataTexture(new Uint16Array(buffer),2880,1440,T.RedFormat,T.HalfFloatType)
    map.wrapS=T.RepeatWrapping;map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter
    map.generateMipmaps=true;map.needsUpdate=true
    planets[1].material.uniforms.elevation.value=map
  }
  const activity=prominences(planets[2],scatter,time)
  const aurora=polarLights(planets[0])
  const atmos=[
    {i:0,ratio:1.022,tint:0x176ddb,strength:1.02},
    {i:4,ratio:1.024,tint:0xe2af78,strength:.45},
    {i:5,ratio:1.014,tint:0x925747,strength:.29},
    {i:6,ratio:1.014,tint:0xd2ad87,strength:.19},
    {i:7,ratio:1.011,tint:0xcea677,strength:.16},
    {i:8,ratio:1.013,tint:0x74d3dc,strength:.28},
    {i:9,ratio:1.015,tint:0x507ccc,strength:.33}
  ].map(({i,ratio,tint,strength})=>{
    const layer=new T.Mesh(fine,new T.ShaderMaterial({
      vertexShader:planetVS,fragmentShader:haloFS,uniforms:{kind:{value:-1},elevation:{value:flat},figure:{value:bodies[i].figure},
        toLocal:planets[i].material.uniforms.toLocal,localSun:planets[i].material.uniforms.localSun,
        tint:{value:new T.Color(tint).convertLinearToSRGB()},strength:{value:strength},ratio:{value:ratio},sun:planets[i].material.uniforms.sun},
      side:T.BackSide,transparent:true,depthWrite:false,blending:T.AdditiveBlending
    }))
    layer.scale.setScalar(ratio);layer.renderOrder=2
    planets[i].add(layer);return {i,layer}
  })
  const ice=rings()
  ice.rotation.x=-Math.PI/2
  planets[7].add(ice)
  const orients=ids.map(i=>basis(i,0))
  let last=-Infinity
  // Keep the inexpensive storm profile and the overview textures throughout.
  essential.push(loadStorm().then(tex=>{stormMap.value=tex;return true},()=>{
    console.warn('Using procedural storm')
    return false
  }))
  // Only delay off-screen worlds on a fresh Earth launch. Map requests,
  // slow connections, and failed textures must all release the queue.
  let timeout:number|undefined
  function loadRest(){
    clearTimeout(timeout)
    for(const start of deferred.splice(0))start()
  }
  const opening=firstEarth?Promise.all(essential).then(results=>{
    loadRest()
    return results.every(Boolean)
  }):undefined
  if(firstEarth)timeout=window.setTimeout(loadRest,8000)
  let effect=1,rush=0,crest=0
  return {scene,camera,tex,clouds,night,opening,loadRest,cloudSteps,cloudExtra,transmission:sky.transmission,
    ready:(i:number)=>!!tex[i].image?.width,
    eyeOffset,survey,unbind(){aurora.unbind();asteroid.release()},
    render(renderer:T.WebGLRenderer){asteroid.shadow(renderer);renderer.render(scene,camera);aurora.composite(renderer,camera)},
    dispose(){
      disposed=true
      const lunar=planets[1].material.uniforms.elevation.value
      if(lunar!==flat)lunar.dispose()
      clearTimeout(timeout);deferred.length=0
      aurora.unbind()
      cities.stop()
      asteroid.dispose()
      coast.dispose()
      for(const i of solids)heights[i].dispose()
      fine.dispose();coarse.dispose();terrainSphere?.dispose()
    },
    setEffect:(v:number,surge=0,peak=0)=>{effect=v;rush=surge;crest=peak},update(f:Flight,height:number,seat:boolean,lamps:number){
    const now=performance.now()
    cities.update()
    time.value=(f.t/133)%(2*Math.PI)
    if(weatherStart!==f.weatherT){weatherStart=f.weatherT;storm.value.copy(initialPose(f.weatherT).storm)}
    weather.value=f.t-weatherStart
    // Independent layers drift at about 11 and 24 m/s at the equator.
    const west=weather.value*.000001782
    motion.value.set(Math.cos(west),Math.sin(west),(weather.value*.000000608)%1)
    const positions=ids.map(i=>center(i,f.t).sub(f.position))
    const distances=positions.map(p=>p.length())
    // Flight positions refer to the ship centre. At metre scales we also
    // need parallax from the actual seat or exterior camera, in kilometres.
    const delta=positions[bennu]
    if(f.trip?.body===bennu||delta.length()<200)asteroid.request(survey.full)
    const direction=delta.clone().sub(eyeOffset)
    orients[bennu]=basis(bennu,f.t)
    asteroid.update(direction,320/direction.length(),orients[bennu].quaternion,
      positions[2].clone().sub(delta).normalize())
    if(!lunarRequested&&(f.trip?.body===1||distances[1]<24000)){
      void loadLunarHeights().catch(()=>console.warn('Using base lunar surface'))
    }
    const spin=Math.abs(f.t-last)>.35
    if(spin)last=f.t
    for(const i of ids){
      if(i===bennu)continue
      const mesh=planets[i]
      if(spin)orients[i]=basis(i,f.t)
      const rank=distances.reduce((a,d)=>a+Number(d<distances[i]),0)
      const scale=320*(1+rank*3)/distances[i]
      mesh.position.copy(positions[i]).multiplyScalar(scale)
      const angular=bodies[i].radius/distances[i]
      mesh.visible=angular>.0000035
      if(!mesh.visible)continue
      mesh.geometry=angular>.06?heights[i]?(terrainSphere??=new T.SphereGeometry(1,544,288)):fine:coarse
      mesh.scale.setScalar(bodies[i].radius*scale)
      mesh.quaternion.copy(orients[i].quaternion)
      const {sun,localSun,toLocal}=mesh.material.uniforms
      const inv=mesh.quaternion.clone().invert()
      sun.value.copy(positions[2]).sub(positions[i]).normalize()
      localSun.value.copy(sun.value).applyQuaternion(inv)
      toLocal.value.setFromMatrix4(new T.Matrix4().makeRotationFromQuaternion(inv))
      if(i<2){
        const light=pairLight(i,f.t,inv)
        const u=mesh.material.uniforms
        u.pairCaster.value.copy(light.caster)
        u.pairSun.value.copy(light.sun)
        u.conjunction.value=light.eclipse
        u.phaseLight.value=light.phase
      }
      if(i===2)activity(angular)
      if(i===7){
        ice.material.uniforms.sunlight.value.copy(localSun.value)
        const top=positions[i].dot(orients[i].pole)*localSun.value.y<0
        ice.material.uniforms.exposure.value=top?.965:.795
      }
    }
    aurora.update(positions[0],f.t)
    for(const {layer,i} of atmos)layer.visible=bodies[i].radius/distances[i]>.0025
    return sky(f,effect,camera,height,orients,positions,seat,lamps,rush,crest)
  }}
}
