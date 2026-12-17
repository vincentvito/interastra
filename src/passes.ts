import {Vector3 as V,MathUtils as M} from 'three'
import {active,basis,bodies,center,stellarElevationSine,sunward,systemTable} from './system.ts'
import {horizonPitch} from './pointing.ts'

// Planetographic landmarks are approximate regions, measured north and
// east. Weather entries address the simulated texture in its own frame.
// Passes choose the plane and phase of insertion, never the clock.
type Pass={id:string,name:string,region?:[number,number]}
export function coordinates([lat,lon]:[number,number]){
  return Math.abs(lat).toFixed(1)+'° '+(lat<0?'S':'N')+'  '+Math.abs(lon).toFixed(1)+'° '+(lon<0?'W':'E')
}
const solarPasses:Pass[][]=[
  [
    {id:'aurora',name:'Northern lights'},
    {id:'dubai',name:'Dubai coast',region:[25.2,55.27]},
    {id:'nile',name:'Nile Delta',region:[30.8,31.08]},
    {id:'alps',name:'Alps',region:[46.39,9.38]},
    {id:'tokyo',name:'Tokyo Bay',region:[35.42,139.82]},
    {id:'amazon',name:'Amazon River',region:[-3.1,-60.02]}
  ],
  [
    {id:'earthrise',name:'Earthrise'},
    {id:'tycho',name:'Tycho crater',region:[-43.3,-11.22]},
    {id:'tranquility',name:'Tranquility Base',region:[.674,23.473]},
    {id:'relief',name:'Crater shadows'}
  ],
  [{id:'loop',name:'Prominence'},{id:'sunspots',name:'Sunspots',region:[26,-19]}],
  [{id:'caloris',name:'Caloris basin',region:[31.65,161.98]},{id:'scarps',name:'Raking light'}],
  [{id:'collar',name:'Polar collar'},{id:'veils',name:'Cloud bands'}],
  [
    {id:'olympus',name:'Olympus Mons',region:[18.4,226]},
    {id:'marineris',name:'Valles Marineris',region:[-11,289]},
    {id:'ice',name:'North polar cap',region:[85,173]},
    {id:'tharsis',name:'Tharsis',region:[2,250]}
  ],
  [{id:'spot',name:'Great Red Spot',region:[-20.16,-47.88]},{id:'jets',name:'Cloud belts'}],
  [{id:'rings',name:'Sunlit rings'},{id:'shadow',name:'Planet shadow'},{id:'hexagon',name:'Polar hexagon'}],
  [{id:'haze',name:'Polar haze'},{id:'cobalt',name:'Blue limb'}],
  [{id:'vortex',name:'Dark vortex'},{id:'cirrus',name:'High clouds'}],
  [{id:'nightingale',name:'Nightingale',region:[56.044,42.051]},{id:'osprey',name:'Osprey',region:[11.620,88.628]}]
]
export let passes:Pass[][]
systemTable(()=>{
  passes=active.solar?solarPasses:bodies.map(b=>
    b.source!.passes?.map(p=>({id:p.id,name:p.name,region:[p.latitudeDeg,p.longitudeDeg] as [number,number]}))??[])
})
export const passFor=(i:number,id?:string)=>passes[i]?.find(p=>p.id===id)
const rad=Math.PI/180
const local=(lat:number,lon:number)=>new V().setFromSphericalCoords(1,(90-lat)*rad,(lon+90)*rad)

function earthrise(t:number,alpha:number,r:number,pole:V){
  const earth=center(1,t).negate(),distance=earth.length()
  earth.normalize()
  // Allow for parallax. The near limb of Earth just clears the lunar
  // horizon on arrival. Offset its disc sideways from the centreline to
  // place it under the windscreen header as it continues to rise.
  const delta=alpha+.029,theta=delta+Math.asin(Math.sin(delta)*r/distance)
  const roll=Math.asin(.176/Math.sin(delta))
  const tilt=Math.atan(Math.cos(theta)*Math.tan(roll))
  // In low orbit favor a raking solar angle on the rim, keeping the
  // natural lunar phase and the actual direction and scale of Earth.
  const low=Math.abs(r-bodies[1].radius-bodies[1].heights.low)<.01
  const across=pole.clone().projectOnPlane(earth).normalize()
  const side=earth.clone().cross(across)
  across.applyAxisAngle(earth,low?.09*side.dot(sunward(1,t)):tilt)
  const radial=across.multiplyScalar(Math.sin(theta)).addScaledVector(earth,-Math.cos(theta)).normalize()
  // Keep Earth straight ahead on the low pass. Higher orbits still
  // leave room for the bank into orbit.
  const tangent=earth.projectOnPlane(radial).normalize().applyAxisAngle(radial,low?0:-.14)
  return {radial,tangent,hint:'Earth above the lunar horizon'}
}
export function passFrame(i:number,id:string,t:number,r:number,weatherT=t){
  const item=passFor(i,id)
  if(!item)throw Error('Unknown arrival pass')
  const {quaternion:q,pole}=basis(i,t),size=bodies[i].radius
  const alpha=Math.asin(size/r)
  if(active.solar&&id==='earthrise')return earthrise(t,alpha,r,pole)
  const sun=sunward(i,t)
  const s=sun.clone().applyQuaternion(q.clone().invert())
  const south=s.y<0?-1:1
  const noon=Math.atan2(-s.z,s.x)/rad
  let loc=item.region,radial:V,hint=''
  if(active.solar&&id==='vortex'){
    const time=t-weatherT
    loc=[(.115-.025*Math.sin(time*.000034))/rad,360*(.434+time*.00000191*.218)]
  }
  if(loc){
    const [lat,lon]=loc
    const illumination=(inc:number)=>bodies[i].type==='star'?'Filtered view of active regions':
      !sun.lengthSq()?'No luminous star':
      inc>.145?'Daylight at arrival':inc>.015?(active.solar?'Low Sun at arrival':'Low light at arrival'):inc>-.105?'Twilight at arrival':'Night side at arrival'
    if(!active.solar){
      // Use the same parametric latitude as the mesh and the authored
      // equirectangular map. The radius to the site and its outward normal
      // differ on an oblate globe. Work in a meridian plane so the view can
      // cross either pole, where projecting geographic north is singular.
      const n=local(lat,lon),figure=bodies[i].figure
      const site=n.clone().multiply(figure)
      const length=size*site.length()
      const angle=M.clamp(horizonPitch(i,alpha)+.157,0,.93*Math.asin(Math.min(1,length/r)))
      const arc=Math.asin(M.clamp(Math.sin(angle)*r/length,0,1))-angle
      const east=local(0,lon+90)
      radial=site.normalize().applyAxisAngle(east,arc).applyQuaternion(q)
      const tangent=radial.clone().cross(east.applyQuaternion(q)).normalize()
      return {radial,tangent,hint:illumination(stellarElevationSine(i,t,n))}
    }
    // Aim through the clear central pane at the site, allowing for the
    // different apparent sizes of a world on a low and a high pass.
    const angle=M.clamp(horizonPitch(i,alpha)+.157,0,.845*alpha)
    const phi=(Math.asin(Math.sin(angle)*r/size)-angle)/rad
    radial=local(M.clamp(lat-phi,-82,82),lon).applyQuaternion(q)
    hint=illumination(local(lat,lon).dot(s))
  }else if(id==='loop'){
    const foot=local(26,-19).applyQuaternion(q)
    radial=foot.clone().multiplyScalar(size/r).addScaledVector(pole.clone().cross(foot).normalize(),Math.cos(alpha))
    hint='Filtered view of the solar limb'
  }else if(id==='aurora'){
    // Look across the oval from the magnetic night side. The same tilted
    // dipole and altitude range are used for the light volume in aurora.ts.
    const magnetic=new V(.047606,.987143,.152584).normalize()
    const midnight=s.negate().projectOnPlane(magnetic).normalize()
    const lat=(r<7000?55:60)*rad
    radial=midnight.multiplyScalar(Math.cos(lat)).addScaledVector(magnetic,Math.sin(lat)).applyQuaternion(q)
    hint=radial.dot(sun)<-.16?'Magnetic night side':'Summer twilight at arrival'
  }else{
    let longitude=0,lat=0
    switch(id){
      case 'relief': case 'scarps': longitude=-73;lat=-7;hint='Low Sun over the terrain';break
      case 'veils': longitude=-49;lat=-18;hint='Daylight over the clouds';break
      case 'collar': longitude=24;lat=61*south;hint='Polar cloud deck';break
      case 'jets': longitude=-37;lat=-6;hint='Daylight over the cloud belts';break
      case 'rings': longitude=58;lat=south*23;hint='Lit face of the main rings';break
      case 'shadow': longitude=141;lat=south*26;hint='Saturn’s shadow on the rings';break
      case 'hexagon': longitude=-28;lat=78;hint=s.y<-.085?'Polar night at arrival':'North polar region';break
      case 'haze': longitude=20;lat=south*49;hint='Sunward polar region';break
      case 'cobalt': longitude=-76;lat=3;hint='Low Sun on the cloud tops';break
      case 'cirrus': longitude=-39;lat=-16;hint='Sunlit methane clouds';break
    }
    radial=local(lat,noon+longitude).applyQuaternion(q)
  }
  return {radial:radial.normalize(),tangent:pole.clone().cross(radial).normalize(),hint}
}
