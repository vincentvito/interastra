import {Color,Vector3,Vector4} from 'three'
import type {bodies} from './system.ts'

// Diffuse albedos and approximate broad-band reflected colours for the
// exterior BRDF. A moving, rough reflection of the illuminated hemisphere
// replaces the fixed bright half-dome at the bottom of the environment.
const colours=[0x82b9fc,0xe1d5cc,0xffe4c7,0xbcb3aa,0xffdfad,0xff895f,0xffdfc2,0xffe9ba,0xa7e4eb,0x7ba9ee,0xc4c0bd].map(c=>new Color(c))
const reflectance=[.42,.14,0,.12,.73,.22,.54,.47,.47,.42,.044]
export const radianceInputs={
  bounceBody:{value:new Vector4(0,0,0,0)},
  bounceSource:{value:new Vector3()},
  bounceLight:{value:new Color()},
  reverseLight:{value:0},serviceLight:{value:-1},bounceAir:{value:0}
}

export function worldBounce(b:(typeof bodies)[number],axis:Vector3,key:Vector3,sine:number,flux:number,lamps=-1,reverse=0){
  const u=radianceInputs,slot=b.slot
  u.serviceLight.value=lamps
  u.reverseLight.value=reverse
  u.bounceBody.value.set(axis.x,axis.y,axis.z,b.luminosity||b.hole?0:Math.min(.99999,sine))
  u.bounceSource.value.copy(key)
  if(slot!==undefined){
    u.bounceLight.value.copy(colours[slot]).multiplyScalar(reflectance[slot]*flux)
    u.bounceAir.value=slot===0?1:slot>3&&slot<=9?.45:0
  }else{
    u.bounceLight.value.set(b.color).multiplyScalar((b.source?.surface?.reflectivity??.37)*flux)
    u.bounceAir.value=Math.min(1,b.source?.atmosphere?.density??(b.source?.atmosphere?1:0))
  }
}

export const bounceVars=`
uniform vec4 bounceBody;
uniform vec3 bounceSource;
uniform vec3 bounceLight;
uniform float bounceAir;
uniform float serviceLight,reverseLight;
`
export const bounceLight=`
  #include <lights_fragment_maps>
  #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
  if(bounceBody.w>.0001){
    vec3 axis=bounceBody.xyz;
    float r=bounceBody.w;
    vec3 n=transformNormalByInverseViewMatrix(geometryNormal,viewMatrix);
    vec3 ray=transformDirectionByInverseViewMatrix(reflect(-geometryViewDir,geometryNormal),viewMatrix);
    float d=dot(axis,ray);
    float limb=sqrt(max(0.,1.-r*r));
    float delta=d-limb;
    // Broaden the edge over a glossy GGX lobe. As the disk shrinks
    // below the lobe width its energy drops with apparent solid angle.
    float sigma=material.roughness*material.roughness;
    float spread=sigma*(r+.57*sigma);
    float falloff=smoothstep(-spread,spread,delta)*r*r/(r*r+sigma*sigma);
    vec3 hit=(max(0.,d-sqrt(max(.0,(d-1.)*(d+1.)+r*r))))*ray-axis;
    float day=dot(normalize(hit),bounceSource);
    float air=exp(-abs(delta)/(.01+spread*.61))*bounceAir;
    float diffuse=smoothstep(-.895,.166,-dot(bounceSource,axis));
    float grazing=smoothstep(-.14,.071,dot(ray,n));
    radiance+=bounceLight*falloff*grazing*(.076+1.84*smoothstep(-.28,.91,day)+air*(.09+1.25*smoothstep(-.4,.24,day)));
    float band=max(0.,dot(n,axis)*(1.-.443*r)+.443*r);
    iblIrradiance+=bounceLight*band*r*r*(.086+1.969*diffuse);
  }
  // The exposed walk plates and major inspection points have short
  // shielded work strips, bolted into the cladding. All centres and
  // soft cones are in Meridian's own metre frame. Keep
  // every seated view independent of these fittings.
  if(serviceLight>=0.&&abs(shopPosition.x)>3.52){
    vec3 p=vec3(abs(shopPosition.x),shopPosition.yz);
    vec3 n=transformNormalByInverseViewMatrix(geometryNormal,viewMatrix);
    vec3 look=transformDirectionByInverseViewMatrix(reflect(-geometryViewDir,geometryNormal),viewMatrix);
    n.x*=sign(shopPosition.x);look.x*=sign(shopPosition.x);
    if(p.x<5.43&&p.z>-4.24&&p.z<3.98){
      for(int i=0;i<2;i++){
        vec3 led=i==0?vec3(4.914,1.323,-2.067):vec3(4.966,1.192,1.612);
        vec3 d=led-p;
        d.z-=clamp(d.z,-.293,.293);
        float length2=dot(d,d);
        vec3 l=d*inversesqrt(max(.000001,length2));
        float cosLamp=dot(l,i==0?vec3(.244,.970,0.):vec3(.271,.924,.268));
        float cone=smoothstep(.52,.928,cosLamp);
        float g=cone/(.246+length2)*(1.-smoothstep(3.1,6.4,length2));
        float spec=pow(max(0.,dot(l,look)),mix(47.,6.,material.roughness));
        vec3 work=i==0?vec3(1.145,.66,.34):vec3(.786,.842,1.044);
        iblIrradiance+=work*g*(.053+.897*max(0.,dot(n,l)));
        radiance+=work*g*(.026+1.99*spec)*smoothstep(-.14,.015,dot(n,l));
      }
    }
    if(p.z>6.1&&p.x>6.44){
      if(p.y>1.&&p.z>9.35&&p.z<13.01){
        // Low lamps illuminate the nacelle name via the curved skin.
        for(int i=0;i<2;i++){
          float s=i==0?-1.:1.;
          vec3 light=vec3(7.138,2.045,11.174+s*1.506)-p;
          float l2=dot(light,light);
          vec3 l=light*inversesqrt(max(.0001,l2));
          float cone=smoothstep(.67,.962,dot(l,vec3(-.121,.284,.951*s)));
          float cap=smoothstep(9.39,9.62,p.z)*(1.-smoothstep(12.84,13.,p.z))*smoothstep(1.,1.19,p.y);
          vec3 lamp=vec3(.921,.725,.514)*cap*cone*.426/(.287+l2);
          iblIrradiance+=lamp*(.146+max(0.,dot(l,n)));
          radiance+=lamp*pow(max(0.,dot(look,l)),12.)*1.93;
        }
      }
      // A pair of amber side markers grazes the louver edges.
      vec3 d=vec3(7.844,.36,10.83+sign(p.z-10.83)*3.37)-p;
      d.y-=clamp(d.y,-.216,.216);
      float l2=dot(d,d);
      vec3 unit=d*inversesqrt(max(.00001,l2));
      vec3 led=vec3(.83,.399,.12)*(.052/(.078+l2))*(1.-smoothstep(.29,1.06,l2));
      iblIrradiance+=led*(.082+max(0.,dot(n,unit)));
      radiance+=led*pow(max(0.,dot(look,unit)),14.);
    }
    if(p.z>11.73){
      vec3 plume=mix(vec3(5.22,0.,18.431),vec3(8.33,.0,13.62),reverseLight)-p;
      float range2=dot(plume,plume);
      vec3 l=normalize(plume);
      float fac=max(0.,dot(l,n));
      float scale=1.-smoothstep(13.,44.,range2);
      vec3 tint=mix(vec3(.49,.773,1.),vec3(1.,.422,.137),reverseLight);
      vec3 spill=tint*(1.6+20.*serviceLight)*scale/(1.9+range2);
      float gloss=smoothstep(.48,.96,dot(l,look));
      iblIrradiance+=spill*fac;
      radiance+=spill*gloss*(.43+2.25*fac);
    }
  }
  #endif
`
