import {light} from './navigation.ts'
import {active,utc} from './system.ts'
const whole=new Intl.NumberFormat('en-US',{maximumFractionDigits:0})
const small=new Intl.NumberFormat('en-US',{maximumFractionDigits:3})
const slow=new Intl.NumberFormat('en-US',{maximumSignificantDigits:3})
// A complete orbit around a small body can fit inside a single kilometre.
// Sol's asteroid instruments use metres below one kilometre.
export const km=(n:number)=>active.solar&&Math.abs(n)<1?whole.format(n*1000)+' m':
  (Math.abs(n)<10?small:whole).format(n)+' km'
// Keep orbital speeds legible and reserve 100% for cruise at the cap.
export function lightPercent(v:number){
  const pct=v/light*100
  if(pct>=100-1e-10)return '100% c'
  if(pct>=99.995)return '>99.99% c'
  if(pct<=0)return '0% c'
  if(pct<.00001)return '<0.00001% c'
  return pct.toFixed(Math.min(5,Math.max(2,1-Math.floor(Math.log10(pct)))))+'% c'
}
export function speed(v:number){
  if(v>0&&v<.01)return slow.format(v*1000)+' m/s'
  return v>=light*.01?(v/light*100).toFixed(v>light*.99995?0:2)+'% c':v>=100?whole.format(v)+' km/s':
    v>=1?v.toFixed(2)+' km/s':whole.format(v*1000)+' m/s'
}
export function duration(s:number){
  const n=Math.ceil(Math.max(s,0)),two=(v:number)=>v.toString().padStart(2,'0')
  return (n>=86400?Math.floor(n/86400)+'d ':'')+[Math.floor(n/3600)%24,Math.floor(n/60)%60,n%60].map(two).join(':')
}
export const clock=(t:number)=>utc(t).toISOString().slice(11,19)
export const year=(t:number)=>utc(t).getUTCFullYear()
export const date=(t:number)=>utc(t).toLocaleDateString('en-GB',{timeZone:'UTC',day:'2-digit',month:'short'})
export function arrival(now:number,when:number){
  const later=year(when)!==year(now)
  const day=later||date(when)!==date(now)?date(when)+(later?' '+year(when):'')+'  ·  ':''
  return day+clock(when)+' UTC'
}
export const short=(r:number)=>r>1e9?(r/1e9).toFixed(3)+' B km':r>1e6?(r/1e6).toFixed(2)+' M km':km(r)
