// Run from Interastra Beta. Source downloads and attribution in ASSETS.md.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
import {MeshoptSimplifier as meshopt} from 'three/examples/jsm/libs/meshopt_simplifier.module.js'
const src='../artifacts/bennu/source/',out='public/maps/bennu/'
mkdirSync(out,{recursive:true})
const ephemeris=readFileSync(src+'horizons.txt','utf8').split('$$SOE')[1].split('$$EOE')[0].trim().split('\n')
const vectors=ephemeris.flatMap((line,i)=>{
  const [jd,,x,y,z,vx,vy,vz]=line.split(',').map(Number)
  if(jd!==2458849.5+i*2||![x,y,z,vx,vy,vz].every(Number.isFinite))throw Error('Unexpected Horizons data')
  return [x,z,-y,vx,vz,-vy]
})
// The game and verification Worker both import this self-contained table.
writeFileSync('src/universe/bennuVectors.json',JSON.stringify(Buffer.from(new Float64Array(vectors).buffer).toString('base64'))+'\n')

const glb=readFileSync(src+'g_00880mm_alt_ptm_0000n00000_v020.glb')
const end=20+glb.readUInt32LE(12)
const {accessors,bufferViews,nodes}=JSON.parse(glb.toString('utf8',20,end))
function data(i,Type,components){
  const a=accessors[i],offset=glb.byteOffset+end+8+(bufferViews[a.bufferView].byteOffset??0)
  return new Type(glb.buffer,offset,a.count*components)
}
const faces=data(0,Uint32Array,1),points=data(1,Float32Array,3)
if(nodes[0].matrix.join()!=='1,0,0,0,0,0,-1,0,0,1,0,0,0,0,0,1')throw Error('Unexpected axes')
await meshopt.ready
for(const [name,budget] of [['chart',14000],['surface',660000],['ola',faces.length/3]]){
  // Preserve original positions in body coordinates. Apply the GLB node
  // transform (x,z,-y) and quantize to centimetres, without recentring.
  const [triangles,error]=name==='ola'?[faces.slice(),0]:meshopt.simplify(faces,points,3,3*budget,1)
  const [remap,n]=meshopt.compactMesh(triangles)
  const coords=new Int16Array(3*n)
  let extent=0
  for(let i=0;i<remap.length;i++){
    const j=remap[i]
    if(j>=n)continue
    const x=points[3*i],y=points[3*i+1],z=points[3*i+2]
    coords[3*j]=Math.round(x*1e5)
    coords[3*j+1]=Math.round(z*1e5)
    coords[3*j+2]=Math.round(-y*1e5)
    extent=Math.max(extent,Math.hypot(x,y,z))
  }
  if(extent>.291||extent<.288)throw Error('Unexpected radial extent')
  // Lossless differences for the full topology. Nearby faces reuse many
  // indices, and each coordinate usually moves only a few centimetres.
  if(name==='ola'){
    for(let j=triangles.length-1;j>0;j--)triangles[j]-=triangles[j-1]
    for(let j=coords.length-1;j>2;j--)coords[j]-=coords[j-3]
  }
  const raw=Buffer.concat([new Uint32Array([n,triangles.length]),triangles,coords].map(x=>Buffer.from(x.buffer,x.byteOffset,x.byteLength)))
  const file=gzipSync(raw,{level:7})
  console.log({name,vertices:n,triangles:triangles.length/3,extent,error,bytes:file.length})
  writeFileSync(out+name+'.bin.gz',file)
}
