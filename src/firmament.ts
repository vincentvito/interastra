import * as T from 'three'
import {DarkAdaptation,incidentLight,starExposure,apparentMagnitude,systemMagnitude} from './starlight.ts'
import {starBasis as ecliptic,stellarFrame,skyShift,installNames} from './stellar.ts'
import {Flight,bodies} from './flight.ts'
import {active,helio} from './system.ts'

const ink=`
  varying vec2 tilt;
  varying float stretch;
  varying vec3 color;
  varying float halo;
`
async function dataFile(filename:string){
  const data=await fetch('/maps/'+filename+'.bin')
  if(!data.ok)throw Error('Data unavailable')
  return data.arrayBuffer()
}
export function firmament(scene:T.Scene,geometry:T.SphereGeometry){
  const speed={value:0},direction={value:new T.Vector3()},eye={value:new T.Vector3()},year={value:0}
  const adapt=[new DarkAdaptation(),new DarkAdaptation()]
  const aperture={value:.84},pixel={value:1}
  const north={value:ecliptic.clone().transpose()}
  const field={value:new T.DataTexture(new Uint8Array([0]),1,1,T.RedFormat)}
  field.value.needsUpdate=true
  const dome=new T.Mesh(geometry,new T.ShaderMaterial({
    uniforms:{field,north,aperture,speed,direction},
    side:T.BackSide,depthWrite:false,
    vertexShader:`varying vec3 ray;
      void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`
      uniform sampler2D field;
      uniform mat3 north;
      uniform float aperture;
      uniform float speed;
      uniform vec3 direction;
      varying vec3 ray;
      void main(){
        // Analytic inverse of the stellar vertex shift, so stars and the
        // underlying Milky Way stay together, even at cruise speed.
        vec3 line=normalize(ray),motion=direction*(${skyShift}*speed);
        float projection=dot(line,motion);
        vec3 d=north*(line*(projection+sqrt(1.-dot(motion,motion)+projection*projection))-motion);
        vec2 st=vec2(.5-atan(d.y,d.x)*.15915494,.5+asin(clamp(d.z,-1.,1.))*.31830989);
        vec2 u=vec2(.5-abs(st.x-.5),st.y);
        float stars=textureGrad(field,st,dFdx(u),dFdy(u)).r;
        float haze=textureLod(field,st,3.).r;
        float light=.68*stars+.32*haze;
        vec3 ice=mix(vec3(.65,.79,1.),vec3(1.,.843,.679),smoothstep(.27,.89,haze));
        float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))-.5;
        float adapted=max(0.,aperture-.706);
        float beam=light*light*.37+stars*.016;
        float hazeLight=aperture*beam/(1.+2.87*adapted*beam);
        vec3 c=vec3(.004,.007,.013)+ice*hazeLight;
        gl_FragColor=vec4(c+grain*.0038,1.);
      }`
  }))
  dome.renderOrder=-6;scene.add(dome)
  const catalogue=dataFile('hyg41').then(buffer=>{
    if(!buffer.byteLength||buffer.byteLength%32!==0)throw Error()
    const records=new T.InterleavedBuffer(new Float32Array(buffer),8)
    // Labels refer to row numbers in this exact draw buffer. Reading
    // them is optional and cannot delay the first rendered star.
    void fetch('/maps/hyg-names.json').then(r=>r.json()).then(labels=>installNames(records.array as Float32Array,labels))
      .catch(()=>console.warn('Star names unavailable'))
    const points=new T.BufferGeometry()
    points.setAttribute('position',new T.InterleavedBufferAttribute(records,3,0))
    points.setAttribute('proper',new T.InterleavedBufferAttribute(records,3,3))
    points.setAttribute('mv',new T.InterleavedBufferAttribute(records,2,6))
    const stars=new T.Points(points,new T.ShaderMaterial({
      uniforms:{speed,direction,eye,year,aperture,pixel,frame:{value:ecliptic}},transparent:true,depthWrite:false,blending:T.AdditiveBlending,
      vertexShader:ink+`
      attribute vec3 proper;
      attribute vec2 mv;
      uniform mat3 frame;
      uniform vec3 direction,eye;
      uniform float speed,year,aperture,pixel;
      void main(){
        vec3 p=frame*(position+year*proper)-eye;
        float mag=mv.x+5.*log2(max(.001,length(p)/length(position)))*.30103;
        vec3 d=normalize(normalize(p)+direction*${skyShift}*speed);
        vec3 v=mat3(viewMatrix)*d;
        vec3 vel=mat3(viewMatrix)*direction;
        vec2 delta=vel.xy*v.z-v.xy*vel.z;
        tilt=normalize(delta+vec2(.00001));
        stretch=1.+speed*length(delta)*1.965;
        float bias=dot(d,direction)*speed;
        float flux=exp2(-.853*(mag-3.4));
        float opening=max(0.,aperture-.715);
        float size=clamp(1.745+sqrt(flux)*1.518,1.58,7.)+.285*sqrt(opening);
        vec3 tint=mix(vec3(.667,.81,1.),vec3(1.,.971,.89),smoothstep(-.27,.62,mv.y));
        tint=mix(tint,vec3(1.,.624,.39),smoothstep(.61,1.91,mv.y));
        float radiance=min(1.6,(1.67*flux)/(flux+1.14));
        halo=smoothstep(.65,3.,flux);
        // Roll off the bright sources as the pupil opens. Resolve fainter
        // stars without giving every bright one the same white centre.
        float response=radiance*aperture/(1.+.38*opening*radiance);
        color=tint*(1.+vec3(-.185,.012,.232)*bias)*response;
        gl_Position=projectionMatrix*vec4(v*29000.,1.);
        gl_PointSize=clamp(size*pixel*stretch,1.6,32.);
      }`,
      fragmentShader:ink+`
        void main(){
          vec2 p=(gl_PointCoord-.5)*vec2(2.,-2.);
          float a=dot(p,tilt),b=dot(p,vec2(tilt.y,-tilt.x))*stretch;
          float r=a*a+b*b;
          float source=exp(-(4.4+halo*3.)*r)+halo*.136*exp(-2.1*r);
          gl_FragColor=vec4(color,min(1.,source)*(.57+.43/stretch));
        }`
    }))
    stars.renderOrder=1;stars.frustumCulled=false;scene.add(stars)
  }).then(()=>true,()=>{console.warn('Star catalogue unavailable');return false})

  // Point spread for unresolved planets fades into the true disc as it
  // becomes resolvable. It never changes the size of the actual sphere.
  const pos=new T.BufferAttribute(new Float32Array(bodies.length*3),3)
  const intensity=new T.BufferAttribute(new Float32Array(bodies.length),1)
  const visible=new T.BufferGeometry()
  visible.setAttribute('position',pos);visible.setAttribute('strength',intensity)
  const points=new T.Points(visible,new T.ShaderMaterial({
    vertexShader:`attribute float strength; varying float gain;uniform float pixel;
    void main(){gain=strength;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_PointSize=pixel*(4.76+3.05*min(1.51,strength));}`,
    fragmentShader:`varying float gain;void main(){vec2 q=gl_PointCoord-.5;
      float r=dot(q,q);
      float source=exp(-61.*r)+.126*exp(-14.2*r);
      gl_FragColor=vec4(vec3(1.,.92,.784)*(source*gain),1.);}`,
    uniforms:{pixel},transparent:true,depthWrite:false,blending:T.AdditiveBlending
  }))
  points.renderOrder=1;points.frustumCulled=false;scene.add(points)
  const update=(f:Flight,effect:number,lighting:number|number[],camera:T.PerspectiveCamera,height:number,directions:T.Vector3[],seat:boolean,lamps:number)=>{
    const frame=stellarFrame(f,effect)
    eye.value.copy(frame.eye)
    direction.value.copy(frame.direction)
    speed.value=frame.speed
    year.value=frame.year
    const density=height/(2*Math.tan(camera.fov*Math.PI/360))
    pixel.value=T.MathUtils.clamp(Math.sqrt(height/930),.86,1.66)
    const lightLevel=typeof lighting==='number'?incidentLight(directions,camera,lighting):
      active.lights.reduce((v,j)=>Math.max(v,incidentLight(directions,camera,lighting[j],j)),0)
    const target=starExposure(lightLevel,lamps,seat)
    aperture.value=adapt[+seat].update(performance.now(),target)
    for(const [i,b] of bodies.entries()){
      const d=directions[i],r=d.length()
      const rank=directions.reduce((n,v)=>n+Number(v.length()<r),0)
      const px=density*b.radius/r
      const mag=active.solar?apparentMagnitude(i,d,helio(i,f.t)):systemMagnitude(i,directions)
      const flux=2**(-.853*(mag-3.4))
      const bright=1.78*flux/(flux+1.14)*(1-T.MathUtils.smoothstep(px,.33,2.13))
      const scale=317*(1+rank*(active.solar?3:1.65))/r
      pos.setXYZ(i,d.x*scale,d.y*scale,d.z*scale)
      intensity.setX(i,Math.min(2.2,bright*(.91+.202*aperture.value)))
    }
    pos.needsUpdate=intensity.needsUpdate=true
  }
  return Object.assign(update,{field,north,aperture,catalogue})
}
