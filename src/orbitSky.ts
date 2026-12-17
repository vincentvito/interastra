import * as T from 'three'
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js'

// The hero uses a circular orbit in the ship frame. +Y points away from
// Earth, and the velocity is along -Z. Distances here are kilometres.
export const radius=6371, altitude=425
export const rate=Math.sqrt(398600.44/(radius+altitude)**3)
const vertexShader=`
  uniform mat4 inverseProjection;
  uniform mat3 orientation;
  varying vec3 ray;
  void main(){
    vec4 point=inverseProjection*vec4(position.xy,0.,1.);
    ray=orientation*point.xyz;
    gl_Position=vec4(position.xy,1.,1.);
  }
`
const fragmentShader=`
  varying vec3 ray;
  uniform sampler2D dayMap, cloudMap, vortex, nightMap, cityMap;
  uniform vec3 sun;
  uniform float phase,spin,clockTime;
  const float R=${radius}.;
  const float D=${radius+altitude}.;
  const vec3 origin=vec3(0.,D,0.);
  const float PI=3.141592654;

  mat2 turn(float a){
    float c=cos(a),s=sin(a);
    return mat2(c,s,-s,c);
  }
  float rand(vec2 p){
    vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
    q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }
  vec3 sky(vec3 d){
    d.yz=turn(-phase)*d.yz;
    vec2 p=vec2(atan(d.x,-d.z),asin(d.y))*198.;
    vec2 cell=floor(p);
    float mag=rand(cell);
    vec2 pos=fract(p)-.2-.6*vec2(rand(cell+7.),rand(cell-17.));
    float star=exp(-dot(pos,pos)*58.)*smoothstep(.986,1.,mag);
    return vec3(.002,.004,.011)+star*mix(vec3(.5,.68,.92),vec3(.94,.81,.64),rand(cell+32.));
  }
  // Intersection with a spherical layer on the near side of the planet.
  vec3 layer(vec3 d,float h){
    float t=-D*d.y;
    return normalize(origin+d*(t-sqrt(max(t*t-D*D+(R+h)*(R+h),0.))));
  }
  vec2 coord(vec3 n){
    n.yz=turn(-phase)*n.yz;
    // Open over the western Mediterranean, heading east.
    n.xy=turn(-.855)*n.xy;
    return vec2(atan(-n.z,n.x)/(2.*PI)+.5+4./360.-spin,asin(clamp(n.y,-1.,1.))/PI+.5);
  }
  vec3 cityLights(vec2 uv,float lit,float cover,float mu){
    // Higher resolution VIIRS radiance for the opening pass. Fade into
    // the global map at the edges of the 0–32° E, 31–55° N tile.
    vec2 p=((uv-.5)*vec2(360.,180.)-vec2(0.,31.))/vec2(32.,24.);
    vec2 border=min(p,1.-p);
    float tile=smoothstep(0.,.07,min(border.x,border.y));
    float farField=texture2D(nightMap,uv).r;
    float local=texture2D(cityMap,p).r;
    float halo=texture2D(cityMap,p,2.8).r;
    float core=mix(farField,local,tile);
    float glow=mix(farField,halo,tile);
    float night=1.-smoothstep(-.18,-.015,lit);
    float strength=night*(1.-.72*cover)*smoothstep(.02,.24,mu);
    return strength*(vec3(1.57,.99,.53)*pow(core,1.45)+vec3(.41,.17,.046)*glow);
  }
  float clouds(vec3 n){
    vec2 uv=coord(n);
    float m=texture2D(cloudMap,uv).r;
    float ripple=texture2D(cloudMap,uv*vec2(13.,8.)).r;
    float detail=texture2D(cloudMap,uv*vec2(53.,43.)).r;
    m=m*.93+.32*ripple+.26*detail-.075;
    // Registered MODIS density field in a moving tangent plane.
    n.yz=turn(-phase)*n.yz;
    vec2 p=(n.xz+vec2(.113,.095))/.043;
    float r=length(p);
    vec2 wind=turn(.48+.55*log(1.+r*2.)-.0015*clockTime)*p;
    float storm=texture2D(vortex,.5+wind*.337).r;
    storm=storm*.96+.22*detail-.08;
    return smoothstep(.055,.89,mix(storm,m,smoothstep(.76,1.46,r)));
  }
  vec3 globe(vec3 d){
    vec3 n=layer(d,0.),c=layer(d,10.);
    float mu=max(0.,dot(n,-d)),lit=dot(n,sun);
    float twilight=smoothstep(-.25,.054,lit);
    float facing=clamp(lit,0.,1.);
    vec2 uv=coord(n);
    vec3 land=texture2D(dayMap,uv).rgb;
    float water=smoothstep(.012,.14,land.b-land.r);
    float h=clouds(c);
    vec3 tangent=sun-c*dot(c,sun);
    float shading=clouds(normalize(c+tangent*.00105));
    float shadow=clouds(normalize(n+tangent*.0032));
    vec3 halfway=normalize(sun-d);
    float sparkle=pow(max(0.,dot(halfway,n)),155.);
    vec3 sea=mix(land*.86,vec3(.013,.105,.21)+land*.43,water);
    vec3 warm=mix(vec3(1.,.44,.22),vec3(1.,.92,.81),smoothstep(-.01,.22,lit));
    vec3 ground=sea*(vec3(.24,.34,.54)+sqrt(facing)*warm*1.18);
    ground+=sparkle*water*warm*(.35+.42*(1.-mu))*twilight;
    ground*=1.-.57*shadow;
    float bevel=clamp(.72+2.7*(h-shading),.23,1.33);
    // Blue skylight keeps the cloud relief visible near the terminator.
    vec3 high=vec3(.055,.093,.16)+bevel*(vec3(.135,.19,.275)+warm*(.52*twilight+.78*sqrt(facing)));
    vec3 color=mix(ground,high,1.-pow(max(.0,1.-h),1.58));
    color*=mix(vec3(.47,.59,.74),vec3(1.),twilight);
    color+=cityLights(uv,lit,h,mu);
    float haze=exp(-mu*4.65);
    color=mix(color,vec3(.16,.41,.74)*(.48+.52*twilight),haze*.59);
    return color;
  }
  void main(){
    vec3 d=normalize(ray);
    float edge=(sqrt(max(0.,1.-d.y*d.y))*D-R);
    if(d.y>0.)edge=1000.;
    float dist=length(d-sun);
    vec3 color=edge<0.?globe(d):sky(d);
    float air=exp(-abs(edge)*.024);
    float nearSun=exp(-dist*4.6);
    float light=smoothstep(-.41,.25,dot(vec3(0.,1.,0.)+d*.35,sun));
    color+=mix(vec3(.08,.36,.84),vec3(.92,.54,.29),nearSun)*air*(.6+.54*light);
    color+=mix(vec3(.45,.73,1.),vec3(1.,.78,.52),nearSun)*exp(-abs(edge)*.088)*.52;
    float glare=.018/(dist+.015)+.49*exp(-dist*17.)+.76*exp(-dist*62.);
    float spike=exp(-abs(d.y-sun.y)*530.)*exp(-dist*11.);
    float rise=smoothstep(-.365,-.346,sun.y);
    float disc=(1.-smoothstep(.0046,.006,dist))*step(0.,edge);
    color+=vec3(1.,.54,.23)*(glare*mix(.21,1.,rise)+.33*spike*rise)+vec3(1.,.9,.67)*disc;
    color+=vec3((rand(gl_FragCoord.xy)-.5)*.008);
    gl_FragColor=vec4(color,1.);
  }
`

export async function orbitalSky(eye:T.PerspectiveCamera,sun:T.Vector3){
  const load=new T.TextureLoader()
  const [dayMap,cloudMap,vortex,nightMap,cityMap]=await Promise.all([
    'maps/orbit/continents.jpg','maps/orbit/weather.jpg','maps/orbit/cyclone.jpg','maps/2k_earth_nightmap.jpg','maps/orbit/cities.jpg'
  ].map(path=>load.loadAsync('/'+path)))
  for(const map of [dayMap,cloudMap,nightMap])map.wrapS=T.RepeatWrapping
  cloudMap.wrapT=T.RepeatWrapping
  cityMap.anisotropy=4
  const uniforms={
    dayMap:{value:dayMap},cloudMap:{value:cloudMap},vortex:{value:vortex},nightMap:{value:nightMap},cityMap:{value:cityMap},
    sun:{value:sun},phase:{value:0},spin:{value:0},clockTime:{value:0},
    inverseProjection:{value:eye.projectionMatrixInverse},orientation:{value:new T.Matrix3()}
  }
  const pass=new FullScreenQuad(new T.ShaderMaterial({
    uniforms,vertexShader,fragmentShader,depthWrite:false,depthFunc:T.LessEqualDepth,toneMapped:false
  }))
  return (render:T.WebGLRenderer,seconds:number)=>{
    uniforms.phase.value=seconds*rate
    uniforms.spin.value=seconds/86164
    uniforms.clockTime.value=seconds
    uniforms.orientation.value.setFromMatrix4(eye.matrixWorld)
    pass.render(render)
  }
}
