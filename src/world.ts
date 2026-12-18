import * as T from 'three'
import {active} from './system.ts'

// The built-in survey is trusted application code. Package data can only
// select published parameters of the fixed, reusable renderer.
let survey=active.solar?await import('./solWorld.ts'):undefined
let generated=active.solar?undefined:await import('./generatedWorld.ts')
export async function prepareWorld(solar:boolean){
  if(solar)survey??=await import('./solWorld.ts')
  else generated??=await import('./generatedWorld.ts')
}

// The pressure glass and dials share the original Voyager strip on Sol.
// Their built-in sampler is dormant for independent material definitions.
function blank(){
  const t=new T.DataTexture(new Uint8Array(4),1,1,T.RGBAFormat)
  t.needsUpdate=true
  return t
}
export const belts=survey?.belts??blank()
export function rings(){
  if(!survey)throw Error('The Voyager ring profile belongs to the Solar System.')
  return survey.rings()
}
export function world(firstEarth=false){
  return active.solar?survey!.world(firstEarth):generated!.world()
}
export type Scenery=ReturnType<typeof world>
