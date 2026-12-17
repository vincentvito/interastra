import * as T from 'three'
import {readout,coatVertex,coatPoint,coatShader,terminalCoating} from './readout.ts'
import {Flight,center,bodies,light} from './flight.ts'
import {attitudeShader,manualReference,dialAttitude} from './attitudeDial.ts'
import {active,basis,frameName,lightSource,motion} from './system.ts'
import {ribbon} from './chartSymbols.ts'
import {palette} from './atmospheres.ts'
import {ringBands} from './planetShaders.ts'
import {belts} from './world.ts'
import {dialFrame,obliquity,angleZero} from './orbitDial.ts'
import {lunarStage} from './navigation.ts'
import {orbitLabel} from './orbitalAttitude.ts'
import {clock,speed,short,duration,lightPercent} from './format.ts'
import type {PanelState} from './deck.ts'

export type Screen=ReturnType<typeof screen>
export function screen(parent:T.Group,w:number,h:number,W:number,H:number,x:number,y:number,z:number){
  const cv=document.createElement('canvas')
  cv.width=W;cv.height=H
  const texture=new T.CanvasTexture(cv)
  texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=8
  const mesh=new T.Mesh<T.PlaneGeometry,T.Material>(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:texture,toneMapped:false}))
  mesh.position.set(x,y,z);parent.add(mesh)
  return {mesh,c:cv.getContext('2d')!,texture}
}
const amber='#ffba68',ice='#9bb1bf',chalk='#e2e7e5',faint='#718795'
type Ctx=CanvasRenderingContext2D
function font(ctx:Ctx,str:string,x:number,y:number,size:number,fill=chalk,weight=480,align:CanvasTextAlign='left',mono=false,maxWidth?:number){
  ctx.fillStyle=fill;ctx.textAlign=align;ctx.textBaseline='alphabetic'
  ctx.font=weight+' '+size+'px '+(mono?'"SFMono-Regular",Menlo,monospace':'-apple-system,system-ui,Arial,sans-serif')
  if(maxWidth===undefined)ctx.fillText(str,x,y)
  else ctx.fillText(str,x,y,maxWidth)
}
function title(ctx:Ctx,text:string,deep:boolean){
  const width=449
  if(active.solar||deep){font(ctx,text,653,93,deep?57:62,chalk,510);return}
  ctx.font='510 62px -apple-system,system-ui,Arial,sans-serif'
  const measured=ctx.measureText(text).width
  if(measured<width*1.55){
    font(ctx,text,653,93,Math.min(62,Math.round(62*width/measured)),chalk,510,'left',false,width)
    return
  }
  // Allow two lines on the real instrument rather than squeezing a long
  // name into unreadable slivers. Keep combining marks with their base.
  const words=text.match(/\P{M}\p{M}*/gu)??[text]
  const split=Math.floor(words.length/2)
  let m=split
  for(let d=0;d<Math.ceil(words.length*.17);d++){
    if(words[split+d]===' '){m=split+d;break}
    if(words[split-d]===' '){m=split-d;break}
  }
  font(ctx,words.slice(0,m).join('').trim(),653,55,35,chalk,510,'left',false,width)
  font(ctx,words.slice(m).join('').trim(),653,94,35,chalk,510,'left',false,width)
}
function line(c:Ctx,x:number,y:number,end:number,fill='#425461',width=2){
  c.fillStyle=fill;c.fillRect(x,y,end-x,width)
}
function clear(d:Screen,color='#0d161c'){
  const {c}=d
  c.fillStyle=color;c.fillRect(0,0,c.canvas.width,c.canvas.height)
  d.texture.needsUpdate=true
}
const departureChecks=['Trajectory','Propulsion','Navigation','Orbital clearance']
// This is a readout of the accepted flight plan. Time and speed keep
// advancing while the computer reports the checks in sequence.
function clearance(c:Ctx,progress:number,velocity:number){
  const green='#80edb3'
  font(c,'DEPARTURE',34,53,34,amber,570,'left',true)
  font(c,speed(velocity),590,54,44,chalk,550,'right')
  line(c,34,68,590)
  c.save()
  c.lineCap='round';c.lineJoin='round'
  for(const [i,label] of departureChecks.entries()){
    const y=112+49*i
    const stage=T.MathUtils.clamp(progress*departureChecks.length-i,0,1)
    const passed=stage===1
    font(c,label,34,y,40,passed?green:stage?chalk:ice,510)
    const start=52+c.measureText(label).width
    line(c,start,y-14,528,'#334750',3)
    if(!passed)line(c,start,y-14,T.MathUtils.lerp(start,528,stage),amber,4)
    if(passed){
      c.strokeStyle=green;c.lineWidth=7
      c.beginPath();c.moveTo(548,y-12);c.lineTo(560,y-2);c.lineTo(583,y-26);c.stroke()
    }else line(c,553,y-16,583,stage?amber:faint,6)
  }
  c.restore()
}
const navVertex=coatVertex+`
varying vec2 st;
void main(){
 ${coatPoint}
 st=uv;
 gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`
// On transfers the dial sweeps from departure to the insertion bearing.
const transferStart=-angleZero-1.69*Math.PI
const navFragment=coatShader+palette+ringBands+`
varying vec2 st;
uniform sampler2D globe;
uniform sampler2D clouds,cityLights;
uniform vec3 lightAxis,secondAxis;
uniform float secondLight;
uniform sampler2D overlay;
uniform mat3 spin;
uniform float tilt;
uniform float angle;
uniform bool transfer;
uniform vec3 figure;
uniform int kind;
uniform bool stellar,compactObject;
uniform sampler2D ringStrip;
uniform vec2 ringLimits;
uniform vec3 ringPole,ringColor,tint;
uniform float hidden;
const float PI=3.14159265;
float line(float x,float w){return 1.-smoothstep(w,w+max(.5,fwidth(x)),abs(x));}
${attitudeShader}
vec3 planet(vec3 local){
  vec3 n=normalize((local/figure)*spin);
  vec2 uv=vec2(.5+atan(-local.z,local.x)/(PI*2.),.5+asin(clamp(local.y,-1.,1.))/PI);
  vec3 color=iceColor(kind,texture2D(globe,uv).rgb);
  float d=dot(normalize(local/figure),lightAxis);
  float edge=pow(1.-n.z,2.);
  if(kind==0){
    color=mix(color+vec3(.02,.082,.19),vec3(.95,.98,1.),min(1.,texture2D(clouds,uv).r*1.57));
    color=mix(color,vec3(.18,.41,.64),.117);
    color+=vec3(.047,.129,.287)*(1.-n.z);
  }
  float diffuse=smoothstep(-.106,.071,d)*(.28+.688*sqrt(max(0.,d)));
  if(kind<0){
    float d2=dot(normalize(local/figure),secondAxis);
    float other=smoothstep(-.106,.071,d2)*(.28+.688*sqrt(max(0.,d2)));
    diffuse=dot(lightAxis,lightAxis)>.5?mix(diffuse,other,secondLight):0.;
  }
  // Low chart illumination keeps the night hemisphere navigable. The
  // boundary and lights turn with the actual subsolar meridian.
  vec3 chartLight=kind<0?vec3(.25,.28,.34):vec3(.194,.228,.28);
  color*=chartLight+vec3(1.,.981,.948)*diffuse;
  if(kind==0){
    vec3 towns=max(vec3(0.),texture2D(cityLights,uv).rgb-.025);
    color+=towns*vec3(.9,.675,.449)*(1.-smoothstep(-.17,.015,d));
    color+=vec3(.161,.084,.022)*exp(-abs(d)*13.);
  }
  if(kind==2)color=texture2D(globe,uv).rgb;
  if(stellar)return (.22*tint+.78*texture2D(globe,uv).rgb)*(1.01-.29*edge);
  if(compactObject)return vec3(.005,.008,.012)+tint*(.03*edge+.95*smoothstep(.36,.56,edge));
  return color+vec3(.08,.18,.248)*edge+vec3(.011,.029,.046);
}
void main(){
  vec2 p=(st-vec2(.289,.496))*vec2(1254.,480.);
  float r=length(p);
  float a=atan(p.y,p.x);
  vec3 c=vec3(.034,.062,.084)+vec3(.023,.037,.058)*exp(-r*.004);
  float tracks=(line(r-218.,.57)+line(r-276.,.46)+line(r-313.,.44))*step(0.,sin(a*164.));
  c+=vec3(.146,.179,.185)*tracks;
  if(manual)c=ball(c,p,r,a);
  else{
  float radius=kind==7?111.:min(184.,262./max(1.,ringLimits.y));
  vec2 q=mat2(cos(tilt),-sin(tilt),sin(tilt),cos(tilt))*p;
  float ellipse=length(q*vec2(1.,4.06));
  vec3 xy=spin*vec3(p/radius,0.),z=spin*vec3(0.,0.,1.);
  vec3 o=xy/figure,dir=z/figure;
  float z0=-dot(o,dir)/dot(dir,dir);
  vec3 closest=o+dir*z0;
  float k=1.-smoothstep(.993,1.007,length(closest));
  float depth=z0+sqrt(max(0.,(1.-dot(closest,closest))/dot(dir,dir)));
  if(k>0.)c=mix(c,planet(normalize(o+dir*depth)),k);
  vec3 rim=kind==7?vec3(.27,.19,.083):vec3(.081,.194,.344);
  if(stellar||compactObject)rim=tint*.55;
  c+=rim*exp(-abs(length(closest)-1.)*radius/5.)*max(.12,.73+.31*sin(a-1.4));
  if(kind==7&&abs(z.y)>.002){
    float level=-xy.y/z.y;
    vec2 ice=ringIce(length(xy+z*level),abs(z.y));
    vec3 ringPoint=(xy+z*level)/figure;
    vec3 beam=normalize(lightAxis/figure);
    float shadow=length(ringPoint-beam*min(0.,dot(ringPoint,beam)));
    float direct=.374+.626*smoothstep(.95,1.06,shadow);
    if(level>depth||k==0.)c=mix(c,vec3(.92,.84,.678)*ice.y*direct,ice.x);
  }
  float sight=dot(z,ringPole);
  if(ringLimits.y>ringLimits.x&&abs(sight)>.002){
    float level=-dot(xy,ringPole)/sight;
    vec3 hit=xy+z*level;
    float u=(length(hit)-ringLimits.x)/(ringLimits.y-ringLimits.x);
    vec4 strip=texture2D(ringStrip,vec2(u,.5));
    float opacity=mix(strip.r,strip.g,clamp((1./max(.14,abs(sight))-1.)/6.14,0.,1.));
    if(u>=0.&&u<=1.&&(level>depth||k==0.)){
      float shade=length(hit-lightAxis*min(0.,dot(hit,lightAxis)));
      float second=length(hit-secondAxis*min(0.,dot(hit,secondAxis)));
      float beam=compactObject?1.:.39+.61*mix(smoothstep(.89,1.1,shade),smoothstep(.89,1.1,second),secondLight);
      c=mix(c,ringColor*beam*(.49+.88*strip.b),opacity);
    }
  }
  float glow=line(ellipse-317.,1.62);
  float front=1.-smoothstep(-2.,2.,q.y)*k;
  vec3 ink=vec3(.944,.573,.206);
  if(transfer){
    // Unwrap the ellipse at departure so the colour break tracks the dot.
    float start=${transferStart};
    float bearing=mod(atan(q.y*4.06,q.x)-start,2.*PI)+start;
    ink=bearing<=angle?vec3(1.,.698,.256):vec3(.397,.799,1.);
    if(bearing>-${angleZero})ink=vec3(.164,.218,.257);
  }
  c+=ink*glow*(.06+.86*front);
  float dotR=distance(q,vec2(cos(angle)*317.,sin(angle)*78.1));
  c+=vec3(1.34,.789,.21)*(exp(-dotR*.091)+1.-smoothstep(5.,8.,dotR));
  }
  vec4 alpha=texture2D(overlay,st);
  vec3 value=mix(c*c,alpha.rgb,alpha.a);
  value+=vec3(.003,.004,.0048)*smoothstep(.55,1.,st.y)*(.7+.3*st.x);
  gl_FragColor=vec4(cover(mix(value,vec3(.0026,.0033,.0041),hidden)),1.);
}`
export type Weather={clouds:{value:T.Texture},night:{value:T.Texture}}
export function cluster(nav:Screen,terminal:Screen,labels:Screen,textures:T.Texture[],weather?:Weather){
  terminalCoating(terminal.mesh.material)
  const uniforms={...readout,manual:{value:false},attitude:{value:new T.Matrix3()},travel:{value:new T.Vector3()},globe:{value:textures[active.home]},overlay:{value:nav.texture},
    clouds:weather?.clouds??{value:null},cityLights:weather?.night??{value:null},lightAxis:{value:new T.Vector3()},spin:{value:new T.Matrix3()},
    secondAxis:{value:new T.Vector3()},secondLight:{value:0},
    stellar:{value:false},compactObject:{value:false},tint:{value:new T.Color()},ringPole:{value:new T.Vector3()},
    ringColor:{value:new T.Color()},ringStrip:{value:null as T.Texture|null},ringLimits:{value:new T.Vector2()},
    belts:{value:belts},figure:{value:new T.Vector3(1,1,1)},angle:{value:0},transfer:{value:false},tilt:{value:obliquity},kind:{value:-1},hidden:{value:0}}
  nav.mesh.material.dispose()
  nav.mesh.material=new T.ShaderMaterial({vertexShader:navVertex,fragmentShader:navFragment,uniforms})
  const spin=new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),-.24)
  function orbit(f:Flight,attitude:T.Quaternion,s:PanelState){
    const i=f.trip?.body??f.nearest
    const m=nav.c
    m.clearRect(0,0,1152,480)
    const track=f.anchor
    const trip=f.trip
    const reference=!track&&!trip?manualReference(f,i):undefined
    const deep=reference&&!reference.local
    uniforms.manual.value=!!reference
    if(reference){
      const {rotation,travel}=dialAttitude(reference,attitude)
      uniforms.attitude.value.copy(rotation);uniforms.travel.value.copy(travel)
    }
    const dt=track?f.t-track.start:0
    const phase=track?dt*Math.sqrt(bodies[track.body].mu/track.radius**3):0
    const arg=track?phase-angleZero:trip?T.MathUtils.lerp(transferStart,-angleZero,1-f.remaining/trip.total):Math.PI
    uniforms.transfer.value=!!trip
    const insertion=track??trip?.destination
    const b=bodies[i],frame=basis(i,f.t),strip=ribbon(i)
    uniforms.figure.value.copy(b.figure)
    uniforms.kind.value=active.solar?b.slot!:-1
    uniforms.stellar.value=!active.solar&&b.type==='star'
    uniforms.compactObject.value=b.type==='black-hole'
    uniforms.tint.value.set(b.color).convertLinearToSRGB()
    uniforms.ringStrip.value=strip?.map??null
    uniforms.ringLimits.value.set(strip?.inner??0,strip?.outer??0)
    if(strip){
      uniforms.ringPole.value.set(0,0,1).applyEuler(strip.orient(frame.spinRad))
      uniforms.ringColor.value.copy(strip.color)
    }
    uniforms.globe.value=textures[i]
    uniforms.angle.value=arg
    const bodyFrame=frame.quaternion.invert()
    const origin=center(i,f.t),primary=lightSource(origin,f.t,i)
    const secondary=active.lights.find(j=>j!==primary&&j!==i)
    function irradiance(star:number|undefined,axis:T.Vector3){
      if(star===undefined){axis.setScalar(0);return 0}
      axis.copy(center(star,f.t)).sub(origin)
      const flux=bodies[star].luminosity/axis.lengthSq()
      axis.normalize().applyQuaternion(bodyFrame)
      return flux
    }
    const a=irradiance(primary,uniforms.lightAxis.value),b2=irradiance(secondary,uniforms.secondAxis.value)
    uniforms.secondLight.value=b2?b2/(a+b2):0
    uniforms.spin.value.setFromMatrix4(new T.Matrix4().makeRotationFromQuaternion(bodyFrame.multiply(insertion?dialFrame(insertion):spin)))
    const range=f.position.distanceTo(origin)
    // Use body-relative velocity close in and the system's reference frame outside.
    title(m,deep?'Deep space':b.name,!!deep)
    const status=(trip&&lunarStage(trip,f.t))??f.phase
    font(m,status.toUpperCase(),655,146,34,amber,530,'left',true)
    if(track){
      m.fillStyle='#293238'
      m.beginPath();m.roundRect(789,108,316,52,9);m.fill()
      const mode=s.aligned?orbitLabel(s.orbitMode,track.body).toUpperCase():'ALIGN'
      font(m,(s.touchAudio?'':'O  ')+mode+' ›',947,146,mode.length>9?29:33,amber,540,'center',true)
    }
    line(m,653,173,1097)
    const rate=reference?.velocity.length()??f.velocity.clone().sub(motion(i,f.t)).length()
    const compact=s.touchAudio&&innerHeight<520
    const offer=track&&b.id==='sol.earth'&&s.firstFlight
    if(offer){
      // A single key on the existing navigation display. Preserve the
      // globe, attitude and map controls, and move live telemetry below it.
      m.fillStyle='#2b2925'
      m.beginPath();m.roundRect(650,186,452,173,16);m.fill()
      m.strokeStyle='#ffba6899';m.lineWidth=2.8;m.stroke()
      font(m,'FIRST FLIGHT',674,229,30,amber,550,'left',true)
      font(m,'Earthrise',671,290,55,chalk,560)
      font(m,'Moon  ·  '+Math.floor(offer/60)+'m '+String(offer%60).padStart(2,'0')+'s',674,335,32,'#c0d5e3',480)
      m.strokeStyle=amber;m.lineWidth=5.5;m.lineJoin='round'
      m.beginPath();m.moveTo(1037,253);m.lineTo(1056,272);m.lineTo(1037,291);m.stroke()
    }else{
      const rangeLabel=deep?(active.solar?'SUN RANGE':'FRAME RANGE'):b.type==='black-hole'?'ABOVE HORIZON':b.id==='sol.bennu'?'MEAN ALTITUDE':'ALTITUDE'
      font(m,trip?'ORBIT IN':rangeLabel,655,compact?208:222,30,ice,450,'left',true)
      const altitude=range-b.radius
      const reading=trip?duration(f.remaining):deep?(active.solar?reference.solarDistance.toFixed(3)+' AU':short(f.position.length())):
        altitude<1?(altitude*1000).toFixed(0)+' m':short(altitude)
      font(m,reading,651,compact?267:286,reading.length>11?46:54,chalk,520,'left',false,449)
      if(s.touchAudio){
        // Match the flight computer during a transfer. In orbit use the same
        // local velocity as the regular km/s readout.
        font(m,lightPercent(trip?f.velocity.length():rate),653,compact?352:347,compact?78:55,amber,540,'left',true,compact?450:393)
      }else if(track){
        font(m,speed(rate),655,338,38,'#acc2cf',460,'left',false,235)
        // Travel along the current circular path, measured from insertion.
        const distance=Math.max(0,dt)*Math.sqrt(bodies[track.body].mu/track.radius)
        const tripKm=(!active.solar||b.id==='sol.bennu')&&distance<1?Math.round(distance*1000)+' m':distance<100?distance.toFixed(1)+' km':short(distance)
        font(m,'+'+tripKm,1096,338,tripKm.length>9?29:34,ice,480,'right',true,195)
      }else font(m,trip?short(range)+'  range':speed(rate)+(deep?'  ·  '+frameName:''),655,338,38,'#acc2cf',460,'left',false,442)
    }
    line(m,655,373,1097)
    font(m,s.touchAudio?'MAP ›':'N / MAP',653,436,39,amber,550,'left',true)
    const edge=s.touchAudio&&!compact?1048:1095
    if(trip){
      font(m,'HOLD TAKE OVER',edge,436,compact?39:29,s.takeover?amber:ice,500,'right',true,edge-791)
      if(s.takeover)line(m,791,455,791+(edge-791)*s.takeover,amber,8)
    }else font(m,s.touchAudio?'HELP':'?  HELP',edge,436,29,ice,490,'right',true)
    for(let k=0;k<5;k++)line(m,38,41+k*10,k%2?103:136,k===1?amber:'#496272',k===1?3:2)
    for(let k=0;k<5;k++)line(m,37,424+k*7,69-k*4,k<2?amber:'#63727e',3)
    if(s.earthrise)font(m,s.earthrise==='verified'?'EARTHRISE  ·  TIME VERIFIED':'EARTHRISE  ·  LUNAR ORBIT',88,448,31,amber,540,'left',true,526)
    else if(offer)font(m,short(range-b.radius)+'  ·  '+speed(rate),94,448,30,ice,490,'left',true,505)
    else if(s.touchAudio)font(m,trip?short(range)+'  range':speed(rate),105,450,31,ice,490,'left',true,495)
    else font(m,clock(f.t)+' Z',105,446,23,'#92a5ae',430,'left',true)
    nav.texture.needsUpdate=true
  }
  function secondary(f:Flight,s:PanelState){
    const c=terminal.c
    clear(terminal)
    if(s.hidden)return
    if(f.trip&&s.departure?.checklist){
      clearance(c,s.departure.checks,f.velocity.length())
      return
    }
    // Small engraved conversation glyph and response/activity lamps.
    c.strokeStyle='#ffcf96';c.lineWidth=4
    c.beginPath();c.roundRect(34,33,54,34,8);c.stroke()
    c.beginPath();c.moveTo(53,68);c.lineTo(43,80);c.lineTo(44,68);c.stroke()
    line(c,47,46,77,amber,3);line(c,47,55,68,amber,3)
    font(c,'COMPUTER',116,66,38,ice,520,'left',true)
    const spectrum=s.meter?.()
    // Actual Web Audio bus spectrum in logarithmic bands. Keep the
    // telemetry scale available even if no audio context was granted.
    for(let k=0;k<22;k++){
      const energy=spectrum?.[k]??0
      c.fillStyle=spectrum?energy>.16?amber:'#a98963':'#425057'
      const h=spectrum?4+Math.min(54,59*energy):3
      c.fillRect(368+10*k,53-h*.5,5,h)
    }
    if(s.computer){
      font(c,s.computer.slice(0,22),34,161,41,chalk,500,'left',false,552)
    }else{
      font(c,f.trip?'SPEED':'THRUST',35,144,32,ice,480,'left',true)
      font(c,speed(f.trip?f.velocity.length():s.setting),585,152,53,chalk,520,'right')
    }
    const factor=f.trip?f.velocity.length()/light:Math.max(0,Math.min(1,(Math.log10(s.setting)+3)/8.48))
    for(let k=0;k<54;k++){
      c.fillStyle=k<=factor*53?amber:'#40505a'
      c.fillRect(37+10.25*k,182,6,k%5===0?13:8)
    }
    font(c,s.touchAudio?'ASK ›':'ENTER / ASK',36,257,38,amber,550,'left',true)
    // Subtle Donate button pill on the right display's bottom-right corner.
    c.fillStyle='#242f36'
    c.beginPath();c.roundRect(410,217,178,52,9);c.fill()
    c.strokeStyle='#ffba6855';c.lineWidth=2;c.stroke()
    font(c,'♥ DONATE',499,253,27,amber,540,'center',true)
  }
  function indicate(f:Flight,s:PanelState){
    if(s.hidden){clear(labels,'#0e1216');return}
    clear(labels,'#161b21')
    const c=labels.c
    const data=[['ASSIST',f.assist],['BRAKE',s.brake],['AUDIO',s.touchAudio?s.touchAudio==='playing':!s.mute],['LIGHT',s.lights>.4]]
    for(let k=0;k<4;k++){
      const x=k*192+96
      font(c,String(data[k][0]),x,42,33,'#dfdbce',510,'center',true)
      c.fillStyle=data[k][1]?amber:'#353a3c'
      c.fillRect(x-31,64,62,8)
    }
  }
  return function update(f:Flight,s:PanelState,attitude:T.Quaternion){
    readout.overhead.value=s.lights
    uniforms.hidden.value=+s.hidden
    if(!s.hidden)orbit(f,attitude,s)
    secondary(f,s)
    indicate(f,s)
  }
}
export function dialLegends(group:T.Group){
  const d=screen(group,.302,.026,1080,96,0,-.025,.008)
  const c=d.c
  const mat=d.mesh.material as T.MeshBasicMaterial
  mat.transparent=true;mat.depthWrite=false
  font(c,'−',175,68,78,'#e2ceaf',560,'center',true)
  font(c,'TAKE OVER',540,63,46,'#d7c7ae',560,'center',true)
  font(c,'+',905,68,78,'#e2ceaf',560,'center',true)
  d.texture.needsUpdate=true
}
export function keyLegends(group:T.Group){
  const d=screen(group,.275,.104,1100,400,0,0,.0106)
  const c=d.c
  const mat=d.mesh.material as T.MeshBasicMaterial
  mat.transparent=true;mat.depthWrite=false
  const rows=['1234567890−','QWERTYUIOP+','ASDFGHJKL •',' ZXCVBNM   ']
  for(let j=0;j<4;j++)for(let k=0;k<11;k++)font(c,rows[j][k],50+k*100,68+j*100,35,'#d8cbb2',520,'center',true)
  font(c,'ENT',1050,368,31,'#d8cbb2',520,'center',true)
  d.texture.needsUpdate=true
}
