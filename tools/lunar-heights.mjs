// Build an optional lunar height field from NASA SVS CGI Moon Kit 4720.
// node tools/lunar-heights.mjs path/to/ldem_16_uint.tif
import {readFile,writeFile} from 'node:fs/promises'
import {DataUtils} from 'three'
import {gzipSync} from 'node:zlib'
const file=await readFile(process.argv[2])
const w=5760,h=2880
if(file.readUInt32LE()!==0x002a4949||file.readUInt32LE(4)!==w*h*2+8)throw Error('Expected the unsigned 16 ppd LOLA grid')
const raw=new Uint16Array(file.buffer,file.byteOffset+8,w*h)
const map=new Uint16Array(w*h/4)
// Average 2x2 posts, orient south to north for the sphere and store
// kilometres in GPU half floats at roughly 31 m vertical intervals.
for(let y=0;y<h;y+=2)for(let x=0;x<w;x+=2){
  const a=y*w+x
  const km=(raw[a]+raw[a+1]+raw[a+w]+raw[a+w+1])*.000125-10
  map[(h/2-1-y/2)*(w/2)+x/2]=DataUtils.toHalfFloat(Math.round(km*32)/32)
}
await writeFile(new URL('../public/maps/lunar-heights.gz',import.meta.url),gzipSync(map,{level:9}))
