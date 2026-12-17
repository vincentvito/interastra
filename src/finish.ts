import * as T from 'three'
import {radianceInputs,bounceLight,bounceVars} from './bounce.ts'

// Local material samples are projected in metres after mesh batching. A paint
// chip, brushed alloy scratch or grain of rubber keeps its apparent scale.
function makeGrain(){
  const side=1024,data=new Uint8Array(side*side*4)
  let seed=451
  const rnd=()=> (seed=seed*16807%2147483647)/2147483647
  for(let k=0;k<data.length;k+=4){
    data[k]=rnd()*255;data[k+1]=rnd()*255;data[k+2]=128;data[k+3]=255
  }
  for(let j=0;j<5200;j++){
    const x=rnd()*side,y=rnd()*side,a=rnd()*Math.PI*2
    const len=Math.floor(2+Math.pow(rnd(),6)*96)
    const value=128+(.5-rnd())*228
    for(let p=0;p<len;p++){
      const u=Math.floor(x+p*Math.cos(a))&1023,v=Math.floor(y+p*Math.sin(a))&1023
      data[(v*side+u)*4+2]=128+(value-128)*Math.sin(p/len*Math.PI)
    }
  }
  // The spare alpha channel carries small, clustered chips, picked up
  // by enamel around access edges. Leave glossy and rubber finishes clean.
  for(let i=0;i<4800;i++){
    const x=rnd()*side,y=rnd()*side,angle=rnd()*Math.PI*2
    const size=1+Math.floor(4*rnd()**2)
    const run=Math.floor(1+Math.pow(rnd(),5)*11)
    for(let j=0;j<run;j++)for(let k=0;k<size;k++){
      const u=Math.floor(x+j*Math.cos(angle)+rnd()*size)&1023
      const v=Math.floor(y+j*Math.sin(angle)+rnd()*size)&1023
      data[(v*side+u)*4+3]=rnd()*83
    }
  }
  const t=new T.DataTexture(data,side,side)
  t.wrapS=t.wrapT=T.RepeatWrapping;t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipMapLinearFilter
  t.generateMipmaps=true;t.anisotropy=4;t.needsUpdate=true;return t
}
let grain:T.DataTexture
export function surfaceGrain(){return grain??=makeGrain()}
export function painted(color:number,metalness=.28,roughness=.45,wear=1){
  grain??=makeGrain()
  const mat=new T.MeshStandardMaterial({color,metalness,roughness})
  mat.onBeforeCompile=s=>{
    Object.assign(s.uniforms,radianceInputs)
    s.uniforms.grain={value:grain}
    s.uniforms.wear={value:wear}
    s.vertexShader='varying vec3 shopPosition; varying vec3 shopNormal;\n'+s.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nshopPosition=position; shopNormal=normal;')
    s.fragmentShader=bounceVars+`
      uniform sampler2D grain;
      uniform float wear;
      varying vec3 shopPosition;
      varying vec3 shopNormal;
    `+s.fragmentShader.replace('#include <lights_fragment_maps>',bounceLight).replace('#include <map_fragment>',`
      #include <map_fragment>
      vec3 w=abs(normalize(shopNormal));
      vec2 toolUV=w.z>=max(w.x,w.y)?shopPosition.xy:(w.x>w.y?shopPosition.zy:shopPosition.xz);
      vec3 abrasion=texture2D(grain,toolUV*.94).rgb-.5;
      float grainFine=texture2D(grain,toolUV*2.91).r-.5;
      float enamel=texture2D(grain,toolUV*.099).r-.5;
      float blotch=texture2D(grain,toolUV*.0131).g-.5;
      float satin=texture2D(grain,toolUV*vec2(.095,.814)).g-.5;
      float accent=(1.-smoothstep(.71,.994,max(w.x,max(w.y,w.z))))*.34;
      diffuseColor.rgb*=1.+wear*(.076*abrasion.x+.091*enamel+.083*blotch+.14*satin*metalness+.235*grainFine+.46*abrasion.z);
      diffuseColor.rgb+=vec3(.11,.098,.082)*accent*wear;
    `).replace('#include <roughnessmap_fragment>',`
      #include <roughnessmap_fragment>
      roughnessFactor=clamp(roughnessFactor+(.13*abrasion.y+.11*blotch+.069*enamel-.36*accent+.17*grainFine)*wear,.113,.95);
    `).replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      normal=normalize(normal+vec3(grainFine,abrasion.x,abrasion.y)*.022*wear);
    `)
  }
  return mat
}

// A small procedural HDR light probe models reflected strip lighting in the
// cabin and subtle reflections of the ship’s own trim on the exterior.
export function environment(renderer:T.WebGLRenderer,inside:boolean){
  const width=512,height=256
  const data=new Uint16Array(width*height*4)
  const clamp=T.MathUtils.clamp
  const cosU=new Float64Array(width),sinU=new Float64Array(width)
  for(let i=0;i<width;i++){
    const phi=((i+.5)/width-.5)*Math.PI*2
    cosU[i]=Math.cos(phi);sinU[i]=Math.sin(phi)
  }
  for(let j=0;j<height;j++){
    const theta=(j+.5)/height*Math.PI
    const sinV=Math.sin(theta),y=-Math.cos(theta)
    const row=j*width*4
    for(let i=0;i<width;i++){
      const x=cosU[i]*sinV,z=sinU[i]*sinV
      let r=.011,g=.019,b=.027
      if(inside){
        const light=(value:number,red:number,green:number,blue:number)=>{r+=value*red;g+=value*green;b+=value*blue}
        const visor=clamp((-z-.47)*6,0,1)*clamp((.32-Math.abs(y-.03))*15,0,1)
        light(visor,.36,.54,.85)
        if(y>.24){
          const rail=Math.abs(Math.abs(x/y)-.88)
          const strip=Math.exp(-((z/y+.81)**2)*.62)
          light(strip*(4*Math.exp(-rail*rail*262)+.44*Math.exp(-rail*rail*4)),1,.63,.32)
        }
        if(z>.26){
          light(Math.abs(y/z-.38)<.024&&Math.abs(x/z)<1.06?3.1:.13,1,.72,.5)
        }
        light(Math.pow(Math.max(0.,x),6)*.19,1,.82,.58)
        light(y<-.5?.11:.046,.65,.52,.42)
      }else{
        const blue=clamp((-.02-y)*22,0,1)*.072
        r+=blue*.258;g+=blue*.253;b+=blue*.242
        const gleam=Math.exp(-((y+.11)**2)*150)*.085
        r+=gleam*.31;g+=gleam*.44;b+=gleam*.58
      }
      const offset=row+4*i
      data[offset]=T.DataUtils.toHalfFloat(r);data[offset+1]=T.DataUtils.toHalfFloat(g)
      data[offset+2]=T.DataUtils.toHalfFloat(b);data[offset+3]=T.DataUtils.toHalfFloat(1)
    }
  }
  const t=new T.DataTexture(data,width,height,T.RGBAFormat,T.HalfFloatType)
  t.mapping=T.EquirectangularReflectionMapping;t.needsUpdate=true
  const pm=new T.PMREMGenerator(renderer),result=pm.fromEquirectangular(t)
  t.dispose();pm.dispose()
  return result.texture
}
