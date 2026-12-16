import {mkdir,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {gzipSync} from 'node:zlib'
import {rolldown} from 'rolldown'
import {ephemerisData} from '../src/ephemerisData.ts'

import {sliceOrbits} from './slice.mjs'

// The Worker has no filesystem or external data dependency. The same
// ephemeris parser and flight planner run in the game and at the edge.
export async function bundle(entry,year){
  const {bytes}=await ephemerisData()
  if(!Number.isInteger(year))throw Error('Check build year')
  const from=Date.UTC(year-2,0,1)/1000,until=Date.UTC(year+6,0,1)/1000
  const base64=sliceOrbits(bytes,from,until).toString('base64')
  const build=await rolldown({
    input:entry,platform:'neutral',
    plugins:[{
      name:'embedded-orbits',
      load(id){
        if(resolve(id)===resolve(import.meta.dirname,'../src/ephemerisData.ts'))return `
          export function ephemerisData(){
            const data=atob('${base64}')
            const array=new Uint8Array(data.length)
            for(let i=0;i<array.length;i++)array[i]=data.charCodeAt(i)
            return {bytes:array.buffer,from:${from},until:${until}}
          }`
      }
    }]
  })
  try{
    const {output}=await build.generate({format:'es',codeSplitting:false,minify:true})
    const [chunk]=output
    if(output.length!==1||chunk.type!=='chunk'||chunk.imports.length||chunk.dynamicImports.length||
      !chunk.code.includes(base64)||chunk.code.includes('node:fs'))throw Error('Expected one self-contained Worker')
    const gzip=gzipSync(chunk.code).length
    if(gzip>3000000)throw Error('Flight Worker exceeds the 3 MB project budget')
    return {code:chunk.code,gzip,from,until}
  }finally{await build.close()}
}

if(import.meta.main){
  const year=Number(process.argv[2]??new Date().getUTCFullYear())
  const {code,gzip,from,until}=await bundle(resolve(import.meta.dirname,'worker.mjs'),year)
  const dir=new URL('../.flight-worker/',import.meta.url)
  await mkdir(dir,{recursive:true})
  await writeFile(new URL('worker.mjs',dir),code)
  console.log('.flight-worker/worker.mjs',Buffer.byteLength(code),'bytes,',gzip,'gzip bytes')
  console.log('JPL range',new Date(from*1000).toISOString(),'until',new Date(until*1000).toISOString())
}
