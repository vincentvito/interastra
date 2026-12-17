// Optional offline preparation. Keep the mission originals out of the public tree.
import {mkdirSync,existsSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import sources from './sources.json' with {type:'json'}
const dest='../artifacts/bennu/source/'
mkdirSync(dest,{recursive:true})
for(const [name,url] of Object.entries(sources)){
  if(existsSync(dest+name))continue
  execFileSync('curl',['--fail','--location','--remove-on-error','--retry','2','--output',dest+name,url],{stdio:'inherit'})
}
