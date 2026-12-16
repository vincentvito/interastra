import * as T from 'three'
import {Vector3 as V} from 'three'
import {visibleDisc,ringScreen} from './illumination.ts'
import {firmament} from './firmament.ts'
import {speedTrails} from './speedTrails.ts'
import {Flight,bodies} from './flight.ts'
import {active,lightSource,planeAxis} from './system.ts'
import {shadowAngle,solarPower} from './universe/physics.ts'

export function createSky(scene:T.Scene,ringProfile:()=>Uint8ClampedArray|undefined){
  const dome=new T.SphereGeometry(36000,64,32)
  const sky=firmament(scene,dome)
  const trails=speedTrails(scene)
  const transmission:number[]=[]
  const lights=active.lights.map(index=>{
  const sun={value:new V()},angular={value:.0046},shine={value:1}
  const star=bodies[index],tint=new T.Color(star.color).convertLinearToSRGB()
  const ratio=active.solar?1:T.MathUtils.clamp(Math.pow(star.luminosity/solarPower*(695700/star.radius)**2,.24),.27,2.1)
  // A lens response evaluated in angular space. Attenuate at conjunctions and
  // keep the apparent radius of the Sun independent of camera FOV.
  const glare=new T.Mesh(dome,new T.ShaderMaterial({
    uniforms:{sun,angular,shine,tint:{value:tint},custom:{value:!active.solar},ratio:{value:ratio}},side:T.BackSide,transparent:true,depthWrite:false,depthTest:false,blending:T.AdditiveBlending,
    vertexShader:`varying vec3 ray;
      void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 ray;uniform vec3 sun;uniform float angular;uniform float shine;
    uniform bool custom;uniform vec3 tint;uniform float ratio;
    void main(){
      vec3 d=normalize(ray);
      float r=2.*asin(clamp(.5*length(d-sun),0.,1.));
      float a=clamp(angular,.000035,.02);
      float k=max(0.,r-angular);
      float t=k/(a+.0012);
      float gain=min(1.,pow(angular/.003,.56));
      float haze=.188*exp(-7.*k)+.073*exp(-3.6*k);
      float glow=1.28*exp(-1.08*t)+.287*exp(-.185*t)+.108*exp(-.073*t);
      vec3 color=vec3(1.,.597,.286)*(haze+glow)+vec3(.96,.99,1.)*exp(-1.27*t);
      // Low-energy aperture rays, fixed in the lens rather than the sky.
      vec3 frame=mat3(viewMatrix)*(d-sun);
      float phi=atan(frame.y,frame.x);
      float ray=pow(abs(cos(4.*(phi-.235))),41.);
      color+=vec3(.158,.109,.064)*ray*exp(-t*.283);
      color*=gain;
      if(angular>.011){
        // Switch smoothly into the near-Sun optical filter. The additive
        // response then lives in the corona, leaving the actual disc visible.
        float visibility=smoothstep(.011,.051,angular);
        float h=k/max(.015,angular);
        vec3 side=normalize(cross(sun,vec3(.013,1.,.127)));
        float az=atan(dot(d,side),dot(d,cross(side,sun)));
        float ray=sin(33.*az+.79*sin(71.*az)+sin(11.*az)*2.71);
        float filaments=.64+.13*ray+.097*sin(132.*az+h*5.)+.11*cos(254.*az-2.*ray)+.072*sin(521.*az+h*16.);
        float plume=1.+(.52+.38*cos(11.*az))*(sin(7.*az)+.32*ray);
        float width=clamp(filaments*plume,.16,1.65);
        float widthPx=min(.002,fwidth(r));
        float outwards=smoothstep(-widthPx-.0007,.00015,r-angular);
        vec3 outer=vec3(1.,.36,.098)*(.44*exp(-h*29./width)+.071*exp(-h*4.)*plume);
        outer+=vec3(.95,.766,.593)*(.37*exp(-h*143.)+.048*exp(-h*3.6/width)*plume);
        outer+=vec3(1.,.217,.049)*.29*exp(-h*92./width)*filaments;
        color=mix(color,vec3(.008,.003,.001)+outwards*outer,visibility);
      }
      if(custom){
        // Stellar temperature colours the optical response. Luminosity
        // separately controls the physical irradiance at the surface.
        // A cool sapphire or white photosphere should not inherit an
        // amber rim from the near-Sun filter. Preserve the same filament
        // structure and exposure rolloff, with a temperature-based hue.
        float white=smoothstep(-.25,.14,tint.b-tint.r);
        vec3 warm=color*mix(tint/vec3(1.,.79,.61),vec3(1.),.13);
        float envelope=max(color.r,max(color.g,color.b));
        color=mix(warm,envelope*mix(tint*tint,vec3(1.),.12),white);
        color*=mix(ratio,1.,smoothstep(.008,.036,angular));
      }
      gl_FragColor=vec4(color,shine);
    }`
  }))
  glare.renderOrder=10;glare.frustumCulled=false;scene.add(glare)
  return {index,sun,angular,shine}
  })
  const update=(f:Flight,intensity:number,camera:T.PerspectiveCamera,height:number,orients:{quaternion:T.Quaternion}[],positions:V[],seat:boolean,lamps:number,rush=0,crest=0)=>{
    for(const {index,sun,angular,shine} of lights){
      const target=positions[index]
      sun.value.copy(target).normalize()
      const distance=target.length()
      angular.value=Math.asin(Math.min(1,bodies[index].radius/distance))
      shine.value=1
      for(const [i,b] of bodies.entries()){
        if(i===index||positions[i].length()>distance)continue
        const delta=positions[i].clone()
        const inv=orients[i].quaternion.clone().invert()
        const optical=sun.value.clone().applyQuaternion(inv).divide(b.figure)
        if(b.rings&&!active.solar){
          const normal=planeAxis(i,f.t),s=normal.dot(sun.value)
          const path=normal.dot(delta)/s
          if(path>0&&path<distance){
            const hit=sun.value.clone().multiplyScalar(path).sub(delta).length()
            if(hit>b.rings.innerKm&&hit<b.rings.outerKm&&!b.rings.gaps?.some(([a,c])=>hit>=a&&hit<=c))
              shine.value*=(1-b.rings.opacity)**(1/Math.max(.06,Math.abs(s)))
          }
        }
        delta.applyQuaternion(inv)
        const profile=b.slot===7&&ringProfile()
        if(profile)shine.value*=ringScreen(delta.clone().negate(),sun.value.clone().applyQuaternion(inv),angular.value,profile)
        delta.divide(b.figure)
        const cover=b.hole?shadowAngle(b.radius,delta.length()):Math.asin(Math.min(1,b.radius/delta.length()))
        shine.value*=visibleDisc(delta.angleTo(optical),angular.value,cover)
      }
      transmission[index]=shine.value
    }
    const key=lightSource(f.position,f.t)
    const amount=key===undefined?0:transmission[key]
    sky(f,intensity,active.solar?amount:transmission,camera,height,positions,seat,lamps)
    trails(f,height,rush,crest)
    return amount
  }
  return Object.assign(update,{catalogue:sky.catalogue,transmission,field:sky.field,north:sky.north,aperture:sky.aperture})
}
