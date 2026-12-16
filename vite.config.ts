import {defineConfig,type Plugin} from 'vite'
import {resolve} from 'node:path'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {sliceOrbits} from './verification/slice.mjs'
import {orbitHash} from './src/orbitHash.ts'
import {localFlights} from './verification/local.mjs'

// Both the verification Worker and web client use the identical record cutter.
// Never give a changing asset a permanent URL.
function startupOrbits():Plugin|undefined{
  const year=new Date().getUTCFullYear()
  const from=Date.UTC(Math.min(2025,year-1),0,1)/1000,until=Date.UTC(year+5,0,1)/1000
  const source=readFileSync('public/maps/orbits.bin')
  const hash=(data:Buffer)=>createHash('sha256').update(data).digest('hex')
  if(hash(source)!==orbitHash)throw Error('Invalid JPL table')
  const header=new Float64Array(source.buffer,source.byteOffset,4)
  if(from<946728000+header[1]+86400||until>946728000+header[2]-86400)return
  const bytes=sliceOrbits(source.buffer.slice(source.byteOffset,source.byteOffset+source.byteLength),from,until)
  const digest=hash(bytes),fileName='assets/orbits-'+digest.slice(0,16)+'.bin'
  return {
    name:'startup-orbits',apply:'build',
    config(){return {define:{__STARTUP_ORBITS__:JSON.stringify({url:'/'+fileName,hash:digest,size:bytes.length,from,until})}}},
    buildStart(){this.emitFile({type:'asset',fileName,source:bytes})}
  }
}

export default defineConfig({
  appType:'mpa',
  define:{__RALLY_PREVIEW__:'false'},
  plugins:[startupOrbits(),localFlights],
  build:{
    rolldownOptions:{input:{home:resolve('index.html'),creator:resolve('creator/index.html'),play:resolve('play/index.html'),privacy:resolve('privacy/index.html'),saturnRun:resolve('saturn-run/index.html'),moonRally:resolve('moon-rally/index.html')}}
  }
})
