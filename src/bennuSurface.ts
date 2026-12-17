import * as T from 'three'
import {unbind} from './context.ts'

async function geometry(name:string,radius:number){
  const response=await fetch('/maps/bennu/'+name+'.bin.gz')
  if(!response.ok||!response.body)throw Error('Missing Bennu survey')
  const bytes=await unpackSurvey(response)
  const [count,length]=new Uint32Array(bytes,0,2)
  if(bytes.byteLength!==8+4*length+6*count)throw Error('Incomplete Bennu survey')
  const positions=new Int16Array(bytes,8+4*length,3*count)
  const indices=new Uint32Array(bytes,8,length)
  if(name==='ola'){
    // Decode the full OLA model in place, with unsigned wraparound.
    for(let j=1;j<length;j++)indices[j]+=indices[j-1]
    for(let j=3;j<positions.length;j++)positions[j]+=positions[j-3]
  }
  return makeGeometry(positions,radius,indices)
}

export async function unpackSurvey(response:Response){
  // Some static servers set Content-Encoding on .gz assets, so fetch
  // may have already inflated the bytes before they reach the client.
  const payload=await response.arrayBuffer()
  return new DataView(payload).getUint16(0)===0x1f8b?
    await new Response(new Blob([payload]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer():payload
}

function makeGeometry(positions:Int16Array,radius:number,indices:Uint32Array){
  // Both the schematic and the flight renderer scale by the mean radius.
  const coords=Float32Array.from(positions,x=>x/(radius*1e5))
  const g=new T.BufferGeometry()
  g.setIndex(new T.BufferAttribute(indices,1))
  g.setAttribute('position',new T.BufferAttribute(coords,3))
  g.computeVertexNormals()
  g.computeBoundingSphere()
  return g
}

let preview:Promise<T.BufferGeometry>|undefined
export function bennuPreview(radius:number){
  return preview??=geometry('chart',radius).catch(e=>{preview=undefined;throw e})
}

// Evaluate the longitude per fragment so polygons crossing the date line
// never smear the OCAMS map. Unwrap just the texture derivatives there.
export const sampleBennu=`
vec2 ocams(vec3 p){
  vec3 d=normalize(p);
  return vec2(.5+atan(-d.z,d.x)/6.283185307,.5+asin(clamp(d.y,-1.,1.))/3.141592654);
}
float regolith(sampler2D atlas,vec3 p){
  vec2 coord=ocams(p);
  vec2 dx=dFdx(coord),dy=dFdy(coord);
  dx.x-=round(dx.x);dy.x-=round(dy.x);
  return textureGrad(atlas,coord,dx,dy).r;
}`

// Four OCAMS tiles straddle the nearest point on the ground. As the
// observer moves, reuse overlapping tiles and retire those out of sight.
// Keep the 8K survey behind them during the fetch or a network failure.
function closeSurvey(){
  const tiles=Array.from({length:4},()=>({
    key:'',image:null as T.Texture|null,loaded:Infinity
  }))
  const maps=tiles.map(()=>null as T.Texture|null)
  const areas=tiles.map(()=>new T.Vector3(-2,-2,0))
  const aim=new T.Vector2()
  function clear(k:number){
    const tile=tiles[k]
    tile.image?.dispose()
    tile.image=maps[k]=null
    tile.key=''
    tile.loaded=Infinity
    areas[k].z=0
  }
  return {
    uniforms:{patches:{value:maps},areas:{value:areas},aim:{value:aim}},
    update(eye:T.Vector3){
      const distance=eye.length()
      if(distance>2.7){
        if(tiles.some(t=>t.image))tiles.forEach((_,k)=>clear(k))
        return
      }
      const now=performance.now()
      const x=12*(.5+Math.atan2(-eye.z,eye.x)/(2*Math.PI))
      const y=6*(.5+Math.asin(eye.y/distance)/Math.PI)
      aim.set(x,y)
      const col=Math.round(x)-1,row=T.MathUtils.clamp(Math.round(y)-1,0,4)
      for(let i=col;i<=col+1;i++)for(let j=row;j<=row+1;j++){
        const u=(i+12)%12,k=(u%2)*2+j%2,tile=tiles[k],key=u+'-'+j
        if(tile.key!==key){
          clear(k)
          tile.key=key
          tile.image=new T.TextureLoader().load('/maps/bennu/near/'+key+'.jpg',tex=>{
            if(tile.image!==tex)return
            maps[k]=tex
            tile.loaded=performance.now()
          },undefined,()=>{ /* retain the global survey */ })
          tile.image.format=T.RedFormat
          tile.image.anisotropy=4
        }
        const strength=T.MathUtils.smoothstep(now-tile.loaded,0,360)*(1-T.MathUtils.smoothstep(distance,1.7,2.5))
        areas[k].set(i,j,strength)
      }
    },
    dispose(){tiles.forEach((_,k)=>clear(k))}
  }
}

export function bennuSurface(radius:number,overview:T.Texture){
  const rock=new T.BufferGeometry()
  const localSun=new T.Vector3(),oldSun=new T.Vector3(),shadowMatrix=new T.Matrix4()
  const light=new T.OrthographicCamera(-1.21,1.21,1.21,-1.21,1,4)
  const terrain=new T.Scene()
  const caster=new T.Mesh(rock,new T.MeshBasicMaterial({colorWrite:false,side:T.DoubleSide}))
  terrain.add(caster)
  const edge=2048,close=closeSurvey()
  let shadows:T.WebGLRenderTarget|undefined
  const surface={value:overview},depth={value:null as T.Texture|null}
  const material=new T.ShaderMaterial({
    uniforms:{...close.uniforms,localSun:{value:localSun},surface,depth,shadowMatrix:{value:shadowMatrix},eye:{value:new T.Vector3()}},
    vertexShader:`
      varying vec3 p,n;
      void main(){
        p=position;n=normal;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:sampleBennu+`
      varying vec3 p,n;
      uniform vec3 localSun,eye;
      uniform mat4 shadowMatrix;
      uniform sampler2D surface,depth;
      uniform sampler2D patches[4];
      uniform vec3 areas[4];
      uniform vec2 aim;
      float survey(){
        vec2 xy=ocams(p)*vec2(12.,6.);
        xy.x-=12.*round((xy.x-aim.x)/12.);
        vec2 dx=dFdx(xy),dy=dFdy(xy),offset=abs(xy-aim);
        float cover=1.-smoothstep(.34,.50,max(offset.x,offset.y));
        float base=regolith(surface,p);
        // Constant sampler indices are required in GLSL ES. The 8-pixel
        // gutters keep the anisotropic footprint inside the patch.
        #pragma unroll_loop_start
        for ( int i = 0; i < 4; i ++ ) {
          {
            vec2 uv=xy-areas[i].xy;
            if(cover*areas[i].z>0. && all(equal(floor(uv),vec2(0.)))){
              const float span=2048./2064.;
              float value=textureGrad(patches[i],uv*span+vec2(8./2064.),dx*span,dy*span).r;
              return mix(base,value,cover*areas[i].z);
            }
          }
        }
        #pragma unroll_loop_end
        return base;
      }
      float sunlight(vec3 point,vec3 normal,float cosine){
        vec3 coord=(shadowMatrix*vec4(point+normal*.0011,1.)).xyz*.5+.5;
        vec2 texel=coord.xy*2048.-.5;
        vec2 base=(floor(texel)+.5)/2048.;
        float z=coord.z-.00018-.00042*(1.-cosine);
        vec4 s=step(vec4(z),vec4(texture2D(depth,base).r,
          texture2D(depth,base+vec2(1.,0.)/2048.).r,
          texture2D(depth,base+vec2(0.,1.)/2048.).r,
          texture2D(depth,base+vec2(1.)/2048.).r));
        vec2 f=fract(texel);
        return mix(mix(s.x,s.y,f.x),mix(s.z,s.w,f.x),f.y);
      }
      void main(){
        vec3 normal=normalize(n),view=normalize(eye-p);
        vec3 facet=normalize(cross(dFdx(p),dFdy(p)));
        normal=normalize(mix(normal,facet,.24));
        float albedo=survey();
        float mu0=max(0.,dot(normal,localSun));
        float mu=max(.03,dot(normal,view));
        // A dark particulate surface, with a Lommel-Seeliger disc term
        // and subdued indirect light. Expose for the sunlit regolith.
        float disk=mu0/(mu0+mu);
        float direct=sunlight(p,normal,mu0)*(.70*disk+.30*mu0);
        float level=pow(max(.005,albedo),1.16);
        vec3 color=level*(vec3(1.,.991,.986)*1.68*pow(direct,.70)+vec3(.027,.029,.033));
        gl_FragColor=vec4(color,1.);
      }`
  })
  const mesh=new T.Mesh(rock,material)
  let detail:T.BufferGeometry|undefined,coarse:T.BufferGeometry|undefined
  const models=new Map<string,T.BufferGeometry>()
  const loading=new Set<string>()
  let requested=false,disposed=false,full=false
  void bennuPreview(radius).then(g=>{coarse=g}).catch(e=>console.warn('Bennu preview unavailable',e))
  function loadMesh(name:string){
    if(loading.has(name))return
    loading.add(name)
    void geometry(name,radius).then(g=>{
      if(disposed)g.dispose()
      else models.set(name,g)
    }).catch(e=>{
      if(name==='ola')loadMesh('surface')
      console.warn('Reduced Bennu relief',e)
    })
  }
  function request(useFullSurvey:boolean){
    full=useFullSurvey
    loadMesh(full?'ola':'surface')
    if(requested)return
    requested=true
    const texture=new T.TextureLoader().load('/maps/bennu/regolith.jpg',t=>{
      if(disposed)t.dispose()
      else surface.value=t
    },undefined,()=>console.warn('Using Bennu overview image'))
    texture.format=T.RedFormat
    texture.wrapS=T.RepeatWrapping
    texture.anisotropy=8
  }
  function release(){
    shadows?.dispose();shadows=undefined;depth.value=null
    unbind(terrain)
    oldSun.set(0,0,0)
  }
  return {mesh,request,
    update(direction:T.Vector3,scale:number,q:T.Quaternion,sun:T.Vector3){
      const reduced=models.get('surface'),original=models.get('ola')
      detail=(full?original:reduced)??reduced??original
      const visible=!!(detail||coarse)&&radius/direction.length()>.0000035
      if(mesh.visible&&!visible)close.dispose()
      mesh.visible=visible
      if(!mesh.visible)return
      mesh.geometry=detail??coarse!
      mesh.position.copy(direction).multiplyScalar(scale)
      mesh.scale.setScalar(radius*scale)
      mesh.quaternion.copy(q)
      const inv=q.clone().invert()
      localSun.copy(sun).applyQuaternion(inv)
      material.uniforms.eye.value.copy(direction).applyQuaternion(inv).multiplyScalar(-1/radius)
      close.update(material.uniforms.eye.value)
    },
    shadow(renderer:T.WebGLRenderer){
      if(!mesh.visible)return
      // The depth atlas is in body coordinates. Motion of the observer
      // never invalidates it, only rotation relative to the Sun does.
      if(caster.geometry===mesh.geometry&&oldSun.distanceToSquared(localSun)<1e-7)return
      if(!shadows){
        shadows=new T.WebGLRenderTarget(edge,edge,{depthTexture:new T.DepthTexture(edge,edge,T.UnsignedIntType)})
        depth.value=shadows.depthTexture
      }
      caster.geometry=mesh.geometry
      light.position.copy(localSun).multiplyScalar(2.5)
      light.lookAt(0,0,0)
      light.updateMatrixWorld()
      shadowMatrix.multiplyMatrices(light.projectionMatrix,light.matrixWorldInverse)
      oldSun.copy(localSun)
      const previous=renderer.getRenderTarget()
      renderer.setRenderTarget(shadows)
      renderer.clearDepth()
      renderer.render(terrain,light)
      renderer.setRenderTarget(previous)
    },
    release,
    dispose(){
      disposed=true;close.dispose();release()
      if(surface.value!==overview)surface.value.dispose()
      models.forEach(g=>g.dispose())
      coarse?.dispose();rock.dispose();material.dispose()
    }}
}
