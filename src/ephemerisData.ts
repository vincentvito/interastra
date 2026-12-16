import {orbitHash} from './orbitHash.ts'
import {orbitFile,verify} from './orbitFile.ts'

export async function ephemerisData(){
  if(typeof window==='undefined'&&'process' in globalThis){
    const node='node:fs/promises'
    const {readFile}=await import(/* @vite-ignore */node)
    const folder='../public/maps/orbits.bin'
    const bytes=new Uint8Array(await readFile(new URL(/* @vite-ignore */folder,import.meta.url))).buffer
    await verify(bytes,orbitHash)
    return {bytes,from:-Infinity,until:Infinity}
  }
  return orbitFile()
}
