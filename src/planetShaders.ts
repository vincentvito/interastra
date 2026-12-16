import {pairShader} from './illumination.ts'
import {winds} from './atmospheres.ts'
import {cloudDeck} from './cloudDeck.ts'
// The planet pass uses calibrated display-referred textures and linear ray
// directions. It bypasses the local cabin's ACES conversion.
const terrainPages=`
uniform sampler2D reliefPages;
uniform highp sampler2DArray reliefMap;
uniform float fineRelief;
vec4 pageFor(vec2 uv){
  vec2 coord=vec2(fract(uv.x),clamp(uv.y,0.,.999999))*vec2(16.,8.);
  vec2 index=texelFetch(reliefPages,ivec2(coord),0).rg;
  return vec4((fract(coord)*1440.+16.)/1472.,floor(index.r*255.+.5)-1.,index.g*fineRelief);
}
float reliefSample(vec4 page,vec2 delta){
  return textureLod(reliefMap,vec3(page.xy+delta/1472.,page.z),0.).r;
}
`
export const planetVS=`
varying vec2 st;
varying vec3 N;
varying vec3 E;
varying vec3 L;
uniform sampler2D elevation;
uniform vec3 figure;
uniform int kind;
#ifdef USE_INSTANCING
`+terrainPages+`
#endif
void main() {
  st=uv;
  L=position;
  vec3 p=position*figure;
  vec3 dir=normal;
  float h=0.;
  #ifdef USE_INSTANCING
    st=(uv+instanceMatrix[3].xy)/vec2(16.,8.);
    vec2 arc=(st-.5)*vec2(6.283185307,3.141592654);
    L=vec3(cos(arc.x)*cos(arc.y),sin(arc.y),-sin(arc.x)*cos(arc.y));
    dir=L;p=L;
    vec4 page=pageFor(st);
    h=textureLod(elevation,st,0.).r;
    if(page.w>.0)h=mix(h,reliefSample(page,vec2(0.)),page.w);
  #else
    if(kind==1||kind==3||kind==5)h=textureLod(elevation,uv,1.).r;
  #endif
  if(kind==1)p=L*(1.+h/1737.4);
  if(kind==3){
    // USGS MDIS elevations refer to a 2,439.4 km sphere.
    p=L*((2439.4+h)/2440.);
    dir=normalize(L)*figure;
  }
  if(kind==5){
    // MOLA grid coordinates are planetocentric. The JPL ellipsoid is
    // the reference for placement of relief relative to the areoid.
    p=L*(1./length(L/figure)+h/3390.);
    dir=L/figure;
  }
  vec4 world=modelMatrix*vec4(p,1.);
  E=cameraPosition-world.xyz;
  N=mat3(modelMatrix)*(dir/figure);
  gl_Position=projectionMatrix*viewMatrix*world;
}`

export const ringBands=`
uniform sampler2D belts;
float band(float x,float a,float b,float w){
  return smoothstep(a-w,a+w,x)*(1.-smoothstep(b-w,b+w,x));
}
// Normal, oblique and grazing transmission from one occultation. All
// three are pre-integrated before mip filtering to retain fine divisions.
// Appearance in visible light is an interpretation of the UV profile.
vec2 ringIce(float r,float cosine){
  float km=r*58232.;
  float w=clamp(fwidth(km)*.63,6.,3000.);
  float u=(km-72000.)/70500.;
  vec3 p=texture2D(belts,vec2(u,.5)).rgb;
  float b=band(km,91950.,117600.,w);
  float a=band(km,122130.,136800.,w);
  float c=band(km,74650.,91950.,w);
  // Wide bands also serve as a fallback until the lossless radial map loads.
  if(textureSize(belts,0).x<4){
    float tau=.1*c+1.64*b+.5*a;
    p=1.-exp(-tau/vec3(1.,.34,.082));
  }
  float v=clamp(cosine,.013,1.);
  float opacity=mix(p.r,p.g,clamp((1.-v)*1.51515,0.,1.));
  opacity=mix(opacity,p.b,clamp((.34-v)*3.876,0.,1.));
  opacity*=band(km,72000.,142490.,w);
  // A suggestion of dust interior to the measured profile.
  opacity+=band(km,66600.,74750.,w)*.011/max(.25,v);
  float lobes=textureLod(belts,vec2(u,.5),max(6.7,log2(w*.185)+.9)).r;
  float contrast=clamp(p.r-lobes,-.115,.115)*(1.-smoothstep(490.,2700.,w));
  float tone=.463+.349*sqrt(p.r)+.13*c+.152*b+.113*a;
  tone+=.76*contrast+.133*b*(p.r-.75);
  return vec2(clamp(opacity,0.,1.),tone);
}`
export const ringVS=`
varying vec3 pos;
varying vec3 eye;
varying vec3 plane;
void main(){
  pos=vec3(position.x,0.,-position.y);
  vec4 mv=modelViewMatrix*vec4(position,1.);
  eye=-mv.xyz;
  plane=normalize(normalMatrix*normal);
  gl_Position=projectionMatrix*mv;
}`
export const ringFS=ringBands+`
varying vec3 pos;
varying vec3 eye;
varying vec3 plane;
uniform vec3 sunlight;
uniform vec3 figure;
uniform float exposure;
void main(){
  float r=length(pos);
  // Vary incidence across the disk, particularly at low orbit.
  float view=dot(normalize(eye),plane);
  vec2 ice=ringIce(r,abs(view));
  // Cast the shadow in a frame where the oblate planet is a unit sphere.
  vec3 ray=normalize(sunlight/figure),p=pos/figure;
  float proj=max(0.,-dot(p,ray));
  float margin=length(p+ray*proj);
  float blur=clamp(fwidth(margin)*.75,.0014,.021);
  float shade=smoothstep(1.-blur,1.+blur,margin);
  if(ice.x<.001)discard;
  float b=smoothstep(1.554,1.602,r)*(1.-smoothstep(1.989,2.025,r));
  vec3 col=mix(vec3(.753,.695,.656),vec3(1.013,.948,.844),b);
  col=mix(col,vec3(.987,.94,.878),smoothstep(2.061,2.151,r));
  // Light reflected towards the Sun-facing hemisphere favours dense
  // material. On the underside thin veils scatter transmitted light.
  float lit=smoothstep(-.009,.009,view*sign(sunlight.y));
  float scattered=mix(1.47-.89*smoothstep(.65,.98,ice.y),1.,lit);
  float illumination=.832+.168*smoothstep(.0,.235,abs(sunlight.y));
  col*=ice.y*mix(.136+.061/r,illumination*scattered,shade)*exposure;
  gl_FragColor=vec4(col,ice.x);
}`

const helpers=`
const float PI=3.14159265;
float sat(float x){return clamp(x,0.,1.);}
float square(float x){return x*x;}
vec2 worldUV(vec3 n){return vec2(.5+atan(-n.z,n.x)/(2.*PI),.5+asin(clamp(n.y,-.999999,.999999))/PI);}
vec2 smear(vec2 uv, float factor, float t){
  vec2 p=uv*vec2(factor,factor*.5);
  p.y+=sin(p.x*6.283185+t)*.007;
  p.x+=cos(p.y*5.1-t)*.009;
  return p;
}
vec3 tangentEast(vec3 n){return normalize(vec3(n.z,0.,-n.x)+vec3(.0000001,0.,0.));}
// Relative ground sample spacing, compared with the lunar grid.
float spacing(){return kind==5?3390./1737.4:kind==3?2440./1737.4:1.;}
vec4 detailPage(){
  vec4 page=vec4(0.);
  if(fineRelief>.0){
    page=pageFor(st);
    vec2 footprint=fwidth(st)*vec2(23040.,11520.);
    page.w*=1.-smoothstep(1.35,6.8,length(footprint));
  }
  return page;
}
vec3 reliefNormal(vec3 l,vec4 page){
  float stepSize=kind==1?2.:1.;
  vec2 d=stepSize*vec2(1./5760.,1./2880.);
  float e=texture2D(elevation,st+vec2(d.x,0.)).r-texture2D(elevation,st-vec2(d.x,0.)).r;
  float n=texture2D(elevation,st+vec2(0.,d.y)).r-texture2D(elevation,st-vec2(0.,d.y)).r;
  float e2=texture2D(elevation,st+vec2(2.*d.x,0.)).r-texture2D(elevation,st-vec2(2.*d.x,0.)).r;
  float n2=texture2D(elevation,st+vec2(0.,2.*d.y)).r-texture2D(elevation,st-vec2(0.,2.*d.y)).r;
  vec3 east=tangentEast(l),north=cross(l,east);
  float width=max(.12,length(l.xz));
  float strength=(kind==5?1.09:kind==3?.964:1.)/spacing();
  vec3 broad=normalize(l-((e+.17*e2)*east/width+(n+.17*n2)*north)*(.344*strength/stepSize));
  if(page.w<.001)return broad;
  float u1=reliefSample(page,vec2(1.,0.))-reliefSample(page,vec2(-1.,0.));
  float v1=reliefSample(page,vec2(0.,1.))-reliefSample(page,vec2(0.,-1.));
  float u2=reliefSample(page,vec2(2.,0.))-reliefSample(page,vec2(-2.,0.));
  float v2=reliefSample(page,vec2(0.,2.))-reliefSample(page,vec2(0.,-2.));
  // A lunar interval at the equator is 474 m. Reduce the span toward
  // both poles. Wider taps suppress aliasing across the distant ridges.
  vec3 fine=normalize(l-((u1+.134*u2)*east/width+(v1+.134*v2)*north)*(1.14*strength));
  return normalize(mix(broad,fine,page.w));
}
float reliefShade(vec3 l,vec3 sun,vec4 page){
  vec3 east=tangentEast(l),north=cross(l,east);
  float incidence=dot(l,sun);
  float fade=1.-smoothstep(.03,.58,incidence);
  vec2 shift=vec2(dot(sun,east)/max(.1,length(l.xz)),dot(sun,north))*vec2(1./5760.,1./2880.);
  float h=texture2D(elevation,st).r;
  float mask=0.;
  for(int i=0;i<5;i++){
    float offset=1.27*exp2(float(i)*.91);
    float diff=texture2D(elevation,st+shift*offset).r-h;
    mask=max(mask,smoothstep(.015,.19,diff/offset-incidence*1.9*spacing()));
  }
  float wide=1.-mask*fade*.82;
  if(page.w<.001)return wide;
  float origin=reliefSample(page,vec2(0.));
  vec2 ray=vec2(dot(sun,east)/max(.15,length(l.xz)),dot(sun,north));
  float dim=0.;
  for(int i=0;i<6;i++){
    float dist=1.36*exp2(float(i)*.811);
    vec2 offset=ray*dist;
    if(max(abs(offset.x),abs(offset.y))>14.5)break;
    float height=reliefSample(page,offset)-origin;
    dim=max(dim,smoothstep(.012,.129,height/dist-incidence*.474*spacing()));
  }
  float ambient=0.;
  for(int i=0;i<4;i++){
    float a=.42+1.570796*float(i);
    float height=reliefSample(page,vec2(cos(a),sin(a))*3.)-origin;
    ambient+=max(0.,height);
  }
  float near=1.-.89*dim*(1.-smoothstep(.34,.75,incidence));
  near*=1.-.21*sat(ambient*.82);
  return mix(wide,min(wide,near),page.w);
}
`
const earth=`
uniform sampler2D earthPages;
uniform highp sampler2DArray earthAtlas;
uniform float fineEarth;

vec4 earthSample(vec2 pos,vec2 dx,vec2 dy){
  float spread=sqrt(length(dx)*length(dy));
  float blend=(1.-smoothstep(2.87,10.71,spread))*fineEarth;
  if(blend<.002)return vec4(0.);
  vec2 coord=clamp(pos/1080.,vec2(0.),vec2(79.99994,39.99994));
  vec2 slot=texelFetch(earthPages,ivec2(coord),0).rg;
  if(slot.r==0.)return vec4(0.);
  float layer=floor(slot.r*255.+.5)-1.;
  vec2 uv=(fract(coord)*1080.+12.)/1104.;
  vec2 x=clamp(.26*dx,vec2(-5.),vec2(5.))/1104.;
  vec2 y=clamp(.26*dy,vec2(-5.),vec2(5.))/1104.;
  vec3 base=textureLod(earthAtlas,vec3(uv,layer),0.).rgb;
  vec3 box=textureLod(earthAtlas,vec3(uv-x-y,layer),0.).rgb+
           textureLod(earthAtlas,vec3(uv+x+y,layer),0.).rgb+
           textureLod(earthAtlas,vec3(uv+x-y,layer),0.).rgb+
           textureLod(earthAtlas,vec3(uv-x+y,layer),0.).rgb;
  return vec4(base*.26+box*.185,slot.g*blend);
}
float districts(vec2 p){
  vec2 cell=floor(p/24.);
  vec3 target=floor(texelFetch(cityIndex,ivec2(cell),0).rgb*255.+.5);
  if(target.z<.5)return 0.;
  vec2 loc=(target.xy*28.+p-cell*24.+2.)/1792.;
  return textureLod(cityAtlas,vec3(loc,target.z-1.),0.).r;
}
float hashfield(vec2 p){
  return texture2D(scatter,p/512.).r;
}
float skyfield(vec2 p){
  return .31*hashfield(p)+.247*hashfield(p.yx*2.13)+.19*hashfield(p*4.74)+.138*hashfield(p.yx*9.3)+.115*hashfield(p*19.);
}
`+cloudDeck+`
vec3 globe(vec3 n,vec3 l,vec3 v,float mu,float sunCos,vec3 color){
  vec2 p=vec2(st.x,1.-st.y)*vec2(86400.,43200.);
  vec2 dx=dFdx(p),dy=dFdy(p);
  vec4 tiles=earthSample(p,dx,dy);
  tiles.a*=1.-smoothstep(.951,.996,abs(l.y));
  color=mix(color,tiles.rgb,tiles.a);
  // The source mosaic has fill pixels at the date line where the north
  // pole collapses to one point. Continue the measured surrounding water.
  color=mix(color,vec3(.00784,.01961,.07843),smoothstep(.995,.9973,l.y));
  vec3 geo=texture2D(surface,st).rgb;
  vec3 east=tangentEast(l),north=cross(l,east);
  vec2 slope=(geo.rg*255.-128.)/127.;
  vec3 relief=normalize(l+(east*slope.x+north*slope.y)*.68*detail);
  float diffuse=max(0.,dot(relief,localSun));
  float sea=1.-smoothstep(.002,.069,color.r-color.b*.417);
  float ocean=mix(sea,geo.b,detail*(1.-.934*tiles.a));
  vec3 seaColor=vec3(.016,.069,.132)+color*vec3(.132,.215,.241);
  vec3 ground=mix(color*vec3(1.116,1.124,1.07),seaColor,ocean);
  vec3 localEye=toLocal*v;
  float solar=smoothstep(-.535,.083,sunCos);
  float day=smoothstep(-.095,.203,sunCos);
  float toward=sat(dot(-v,sun));
  float nearSun=pow(toward,22.);
  float dusk=exp(-square((sunCos+.024)/.186));
  float response=sat(dot(reflect(-sun,n),v));
  vec3 wave=l*94.607+fract(vec3(.03,-.02,.011)*weather);
  vec3 swell=texture(mist,wave).rga;
  float chop=dot(swell,vec3(.43,.41,.16));
  // Vary the water lobe with the local wave field. At large distances
  // the pixel footprint averages many facets, leaving a softer reflection.
  vec3 wind=texture(mist,l*vec3(3.996,8.311,4.991)+fract(weather*vec3(.0021,.0017,.00082))).rba;
  float rough=smoothstep(.204,.723,.574*wind.g+.426*wind.b);
  float contrast=smoothstep(.247,.735,chop+.379*(swell.b-.5));
  float glint=pow(response,83.+101.*rough)*(.27+.845*contrast)
    +pow(response,384.+524.*rough)*(.24+.95*contrast);
  float smear=dot(normalize(cross(n,v)+vec3(.000001)),sun);
  float trail=exp(-square(smear*20.7))*pow(toward,99.)*exp(-square((mu-.115)/.152));
  float flecks=sat((wind.r+chop-.671)*1.48+.167*rough);
  trail*=.124+.76*flecks*flecks+.335*contrast;
  vec3 dxKm=dFdx(l)*6371.,dyKm=dFdy(l)*6371.;
  float level=log2(max(.005,sqrt(length(dxKm)*length(dyKm))/4.87));
  vec3 city=texture2D(night,st).rgb;
  vec3 lamps=max(vec3(0.),city-vec3(.023,.03,.053));
  float halo=textureLod(night,st,2.1).r;
  float network=smoothstep(.018,.13,lamps.r);
  float nightfall=1.-smoothstep(-.285,-.078,sunCos);
  lamps*=vec3(1.26,.953,.7)*(.8+.4*hashfield(st*vec2(24576.,12288.)));
  lamps+=vec3(1.,.59,.22)*max(0.,halo-.054)*.45;
  float area=length(vec2(length(dx),length(dy)));
  float strength=cityDetail*(1.-smoothstep(3.51,16.,area));
  if(strength>.002&&nightfall>.001){
    vec2 h=clamp(dx*.23,vec2(-1.41),vec2(1.41)),k=clamp(dy*.23,vec2(-1.41),vec2(1.41));
    float near=.47*districts(p)+.1325*(districts(p+h+k)+districts(p-h-k)+districts(p+h-k)+districts(p-h+k));
    float variance=hashfield(p*.917);
    float small=hashfield(p*.114);
    float white=smoothstep(.66,.989,near*.72+small*.4)*.46;
    vec3 heat=mix(vec3(1.18,.629,.235),vec3(1.18,1.016,.875),white);
    near*=.707+.551*variance;
    vec3 blocks=heat*near+vec3(1.,.492,.12)*pow(max(.0,near),3.)*.166;
    lamps=mix(lamps,blocks+.113*lamps+vec3(.17,.075,.01)*max(0.,halo-.03),strength);
  }
  vec4 fog=airColumn(l,localEye,mu,sunCos,level,lamps.r);
  float cloud=fog.a;
  float dim=cloudShadow(l,sunCos,level);
  vec3 direct=vec3(1.032,.973,.819)*pow(mix(diffuse,max(0.,sunCos),ocean),.58);
  vec3 twilight=vec3(.04,.079,.137)+vec3(.195,.27,.428)*solar;
  ground*=twilight+direct;
  ground*=1.-dim*(.308+.243*day);
  vec3 highlight=mix(vec3(1.31,.664,.254),vec3(1.,.96,.91),day);
  ground+=highlight*ocean*glint*solar*(.436+.514*day)*(1.-dim*.93);
  // Raking sunrise reflected in the upper air and fragmented on the sea.
  ground+=vec3(1.258,.597,.146)*ocean*trail*solar*(1.-dim*.822)*(1.-.52*day);
  ground+=lamps*nightfall*(1.+cloud*.26);
  ground+=vec3(.025,.012,.005)*nightfall*network;
  vec3 c=ground*(1.-cloud)+fog.rgb;
  float edge=pow(1.-mu,5.426);
  float optical=1.-exp(-.088/(mu+.015));
  vec3 haze=mix(vec3(.011,.036,.093),vec3(.253,.452,.656),.042+.958*max(solar,day));
  haze+=vec3(.383,.494,.56)*edge*(.217+.783*solar);
  haze+=vec3(.336,.178,.064)*nearSun*dusk;
  c=mix(c,haze,optical*.9);
  c+=vec3(.018,.076,.144)*solar*(1.-mu);
  c+=vec3(.043,.095,.14)*exp(-square((sunCos+.237)/.143))*(1.-cloud*.734);
  c+=vec3(.779,.311,.097)*(edge*.422+glint*.245)*nearSun;
  c+=vec3(.177,.109,.036)*pow(toward,167.)*(.42+.58*cloud);
  c+=vec3(.183,.121,.062)*trail*nearSun*(.29+.71*cloud);
  // A soft highlight shoulder preserves cloud detail at noon and keeps
  // the response below the separate glare and atmospheric passes.
  vec3 excess=max(vec3(0.),c-.653);
  return min(c,vec3(.653))+.359*(1.-exp(-excess*2.75));
}
`
export const planetFS=`
varying vec2 st;
varying vec3 N;
varying vec3 E;
varying vec3 L;
uniform sampler2D tex;
uniform sampler2D elevation;
uniform sampler2D clouds;
uniform sampler2D night;
uniform highp sampler2DArray cityAtlas;
uniform sampler2D cityIndex;
uniform float cityDetail;
uniform sampler2D surface;
uniform float detail;
uniform sampler2D scatter;
uniform vec3 sun;
uniform vec3 localSun;
uniform mat3 toLocal;
uniform vec3 storm;
uniform float weather;
uniform vec3 figure;
uniform int kind;
`+terrainPages+helpers+ringBands+earth+winds+pairShader+`
void main(){
  vec3 l=normalize(L),n=normalize(N),v=normalize(E);
  float mu=sat(dot(n,v)),inc=dot(n,sun);
  vec3 c=texture2D(tex,st).rgb;
  if(kind==0){
    c=globe(n,l,v,mu,inc,c);
    if(conjunction&&inc>-.05){
      float beam=directBeam(l*figure*6371.,1737.4);
      float penumbra=smoothstep(-.05,.06,inc);
      vec3 light=mix(vec3(.081,.109,.167),vec3(1.),pow(beam,.635));
      c*=mix(vec3(1.),light,penumbra);
    }
  }else if(kind==1){
    vec4 page=detailPage();
    // The compact height field resolves ridges more reliably than the
    // penumbra of small craters. Soften the finite-difference normals.
    vec3 norm=normalize(mix(l,reliefNormal(l,page),.78));
    // A faint small-grain surface response breaks up the broad albedo
    // between measured posts. The relief and cast shadows stay surveyed.
    float dust=0.;
    if(page.w>.002){
      vec2 grainUV=st*vec2(31327.,15663.);
      dust=(skyfield(grainUV)-.5)*page.w;
      vec2 grain=vec2(dust,hashfield(grainUV.yx*1.94)-.5);
      vec3 east=tangentEast(l);
      norm=normalize(norm+(east*grain.x+cross(l,east)*grain.y)*.088*page.w);
    }
    float sunlight=dot(norm,localSun);
    float phase=dot(sun,v);
    float diffuse=pow(sat(sunlight),.58)*.49+.64*sat(sunlight)/(sat(sunlight)+mu+.042);
    float shade=mix(1.,reliefShade(l,localSun,page),.81)*smoothstep(-.095,.065,inc);
    vec3 point=l*1737.4;
    float beam=directBeam(point,6378.);
    vec3 indirect=vec3(.025,.029,.039);
    // Earthshine is exposed for the dark side. Its strength follows the
    // visible illuminated phase of Earth, distance and terrain occlusion.
    // Keep the same albedo and surface normals as in direct sunlight.
    vec3 earthDir=normalize(pairCaster-point);
    float earthCos=dot(l,earthDir);
    float bounce=phaseLight*smoothstep(-.04,.034,earthCos)*(1.-smoothstep(-.01,.09,inc));
    if(bounce>.006){
      float slope=sat(dot(earthDir,norm));
      float occlusion=reliefShade(l,earthDir,page);
      indirect+=vec3(.124,.155,.185)*bounce*occlusion*(.17+.83*pow(slope,.63));
    }
    // A soft copper component stands in for atmospheric refraction through
    // the terrestrial limb in the umbra. Colour is an artistic estimate.
    vec3 lighting=vec3(1.,.982,.956);
    if(conjunction){
      float nearEdge=length(normalize(pairSun-point)-earthDir);
      float fringe=smoothstep(.001,.0131,nearEdge);
      vec3 copper=mix(vec3(.139,.032,.011),vec3(.405,.114,.043),fringe);
      lighting=mix(copper,lighting,pow(beam,.59));
    }
    c=pow(c,vec3(1.26))*1.44*(indirect+diffuse*shade*lighting);
    c+=.065*pow(sat(phase),12.)*shade*beam;
    c*=1.+.21*dust;
    c=min(c,vec3(.727))+.264*(1.-exp(-max(c-.727,vec3(0.))*3.84));
  }else{
    float edge=pow(1.-mu,3.);
    float light=sat(inc);
    float shade=1.;
    float backfill=0.;
    if(kind==4||kind>=6)c=atmosphere(c,l,kind);
    if(kind==7){
      float y=abs(localSun.y)<.0001?.0001:localSun.y;
      float u=-l.y*figure.y/y;
      vec3 r=l*figure+u*localSun;
      float opacity=ringIce(length(r),abs(y)).x;
      shade=1.-step(0.,u)*.788*opacity;
    }
    if(kind==3||kind==5){
      vec4 page=detailPage();
      vec3 norm=reliefNormal(l,page);
      if(kind==5)norm=normalize(norm+l/(figure*figure)-l);
      vec3 east=tangentEast(l),north=cross(l,east);
      vec2 uv=st*vec2(24576.,12288.);
      float grit=skyfield(uv)-.5;
      vec2 sand=vec2(grit,skyfield(uv.yx+vec2(25.,5.))-.5);
      norm=normalize(norm+(east*sand.x+north*sand.y)*(.094*page.w));
      float slope=dot(norm,localSun);
      // The wide penumbra of suspended dust softens canyon walls on Mars.
      float margin=kind==5?.064:.012;
      light=(.5*(slope+sqrt(slope*slope+margin*margin)))*smoothstep(-.089,.082,inc);
      float shadows=reliefShade(l,localSun,page);
      shade*=shadows;
      if(kind==3){
        float diffuse=light/(max(.021,light+mu));
        float veil=.83+.19*sat(2.1*diffuse);
        c*=vec3(1.031,1.,.977)*veil;
        c*=1.+grit*.23*page.w;
        c+=vec3(.061,.054,.05)*smoothstep(.76,1.,dot(sun,v));
      }else{
        float elevationKm=texture2D(elevation,st).r;
        if(page.w>.01)elevationKm=mix(elevationKm,reliefSample(page,vec2(0.)),page.w);
        // Fine suspended dust warms the horizon and pools more strongly
        // in the lowlands. Thin, pale clouds cross the large volcanic peaks.
        float w=weather*.00000754;
        vec2 flux=mat2(cos(w),sin(w),-sin(w),cos(w))*l.xz;
        vec2 wind=vec2(flux.x-.478*flux.y,l.y+.046*flux.y);
        float ice=skyfield(wind*vec2(27.,58.))-.5;
        float wisp=skyfield(vec2(flux.y+.53*flux.x,wind.y)*vec2(64.,193.)+ice*2.1)-.5;
        float plume=smoothstep(.042,.264,ice+.36*wisp+.034*grit);
        float clouds=plume*(.093+.176*smoothstep(3.,11.,elevationKm)+.078*smoothstep(.72,.96,abs(l.y)));
        c=mix(c*vec3(.98,1.09,1.136),vec3(.873,.796,.751),clouds);
        float dust=(.11+.036*ice+.31*edge)*exp(-.093*max(-6.,elevationKm));
        c=mix(c,vec3(.716,.389,.211),dust*.83);
        c*=1.+.14*grit*page.w;
        shade=mix(shade,1.,dust*.57);
        backfill=.044+.15*dust;
      }
    }
    float twilight=smoothstep(-.185,.092,inc);
    float ambient=(kind==4||kind>=6)?.085*twilight:0.;
    ambient+=backfill*twilight;
    float intensity=(kind==7?.865:1.)*(.925*pow(light,.535)+ambient)*shade;
    c*=vec3(.038,.047,.065)+intensity*vec3(1.,.989,.961);
    c+=vec3(.049,.031,.021)*backfill*twilight*max(0.,1.-light);
    if(kind>=4){
      vec3 haze=kind==5?vec3(.384,.231,.154):kind==4?vec3(.495,.371,.21):
        kind==7?vec3(.268,.238,.187):vec3(.204,.265,.328);
      c+=haze*edge*smoothstep(-.14,.55,inc);
      c+=haze*.083*twilight*(1.-mu);
    }
    vec3 excess=max(vec3(0.),c-.8);
    c=min(c,vec3(.8))+.202*(1.-exp(-excess*4.86));
  }
  gl_FragColor=vec4(c,1.);
}`

export const haloFS=`
varying vec3 E;varying vec3 N;varying vec3 L;
uniform vec3 sun;
uniform mat3 toLocal;
uniform vec3 localSun;
uniform vec3 figure;
uniform float ratio;
uniform vec3 tint;
uniform float strength;
void main(){
 vec3 v=normalize(E),n=normalize(L);
 vec3 ray=normalize((toLocal*v)/figure);
 float chord=length(cross(n,ray))*ratio;
 float altitude=max(0.,(chord-1.)/(ratio-1.));
 vec3 closest=normalize((n-ray*dot(n,ray))/figure);
 float inc=dot(closest,localSun);
 float glow=.049+.951*smoothstep(-.33,.055,inc);
 float warm=pow(max(0.,dot(-v,sun)),22.);
 float depth=exp(-altitude*4.3);
 vec3 inner=strength>.99?vec3(.455,.797,1.):mix(tint,vec3(1.),.33);
 vec3 color=mix(tint*.79,inner,exp(-altitude*11.));
 color+=(strength>.99?vec3(.051,.168,.29):tint*.24)*depth;
 color=mix(color,vec3(1.22,.635,.22),warm*.81);
 // A much fainter airglow can still be seen beyond the terminator.
 if(strength>.99){
   float airglow=exp(-pow(abs(altitude-.634)*18.,2.));
   color+=vec3(.002,.201,.163)*airglow*(1.-glow)*58.;
   glow+=.13*(1.-glow)*exp(-altitude*2.);
 }
 gl_FragColor=vec4(color,(.94*depth+.14*exp(-altitude*3.))*glow*strength);
}`
