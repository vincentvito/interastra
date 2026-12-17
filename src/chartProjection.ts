import {Vector3 as V} from 'three'
import {au,helio,center,bodies,active,planeAxis,systemTable} from './system.ts'
import {orbitalAtlas,type ChartLens} from './chartLens.ts'

// Keep the calibrated Sol atlas keyed to trusted survey slots. An imported
// world's ordinal can never pick up artwork or projection rules from Sol.
export let atlas:ReturnType<typeof orbitalAtlas>|undefined
export let moon:number
let main:number[]
export type Scope=boolean|ChartLens
const baseline=[.035,.017,.073,.024,.03,.027,.058,.048,.036,.033,.018]
export let size:number[]
const atlases=new WeakMap<typeof active,NonNullable<typeof atlas>>()
systemTable(()=>{
  atlas=atlases.get(active)
  if(!active.solar&&!atlas){
    atlas=orbitalAtlas(active,planeAxis)
    atlases.set(active,atlas)
  }
  moon=active.solar?active.index.get('sol.moon')!:-1
  main=active.order.filter(i=>i!==moon)
  size=atlas?.system.size??bodies.map(b=>baseline[b.slot!])
})
export function symbol(i:number,scope:Scope){
  if(typeof scope!=='boolean')return scope.size[i]
  if(!scope)return size[i]
  if(atlas)return atlas.nearby(active.home).size[i]
  return i===active.home?.116:.044
}
const compress=(km:number)=>1.05*Math.log1p(km*9.8/au)/Math.log1p(30*9.8)
const localR=(r:number)=>1.38*r/384400+.158*r/(r+1750)
// Fade the extra display radius to zero with zero slope at the boundary.
// Outside the neighborhood an orbit must coincide with its Kepler ellipse.
function falloff(r:number,extent:number){
  const u=Math.min(1,r/extent)
  return (1-u)*(1-u)*(1+2*u)
}
export function chartSpace(pos:V,t:number,local:Scope){
  if(typeof local!=='boolean')return local.project(pos,t)
  if(atlas)return (local?atlas.nearby(active.home):atlas.system).project(pos,t)
  const d=pos.length()
  if(local){
    const base=pos.clone().setLength(localR(d))
    if(d>50000&&d<750000){
      const rel=pos.clone().sub(center(moon,t)),r=rel.length()
      const push=.064*r/(r+835)*Math.exp(-r/52000)*falloff(r,290000)
      base.add(rel.setLength(push))
    }
    return base
  }
  const earth=helio(active.home,t)
  const system=pos.clone().add(earth)
  const base=system.clone().setLength(compress(system.length()))
  // Inflate each symbol's immediate neighborhood in *display* radius. An
  // additive displacement in km that drops off too soon can fold a straight
  // transfer back on itself. Blend overlapping fields by inverse distance.
  const correction=new V()
  let weight=0
  for(const i of main){
    const anchor=i===active.home?earth:helio(i,t)
    const offset=system.clone().sub(anchor),distance=offset.length()
    if(distance<1e-7)return base
    const b=bodies[i],r=b.radius+b.altitude
    const scale=i===active.home?.12:size[i]*(b.rings?3.6:1.91)
    const chartAnchor=anchor.clone().setLength(compress(anchor.length()))
    const dir=base.clone().sub(chartAnchor),length=dir.length()
    if(length>=scale*2.4)continue
    const extra=i===active.home?.051*d/(d+1400)+.069*d/(d+112000):
      scale*distance/(distance+r*.25)
    const alpha=falloff(length,scale*2.4)
    const radius=Math.cbrt(length**3+extra**3*alpha)
    const mapped=dir.clone().normalize().lerp(offset.normalize(),alpha).setLength(radius)
    const k=alpha*alpha/(length**3+1e-22)
    correction.addScaledVector(mapped.sub(dir),k)
    weight+=k
  }
  if(weight>0)base.addScaledVector(correction,1/weight)
  if(d>50000&&d<750000){
    const relative=pos.clone().sub(center(moon,t)),r=relative.length()
    base.add(relative.setLength(.032*r/(r+883)*Math.exp(-r/47000)*falloff(r,290000)))
  }
  return base
}
export const heliocentricR=compress
export const pairR=localR

export type Marker={x:number,y:number,r:number,z:number,visible:boolean}
export function locateName(p:Marker,objects:Marker[],occupied:{x:number,y:number}[],w:number,h:number,preferred=1){
  let best={x:p.x,y:p.y+p.r+20}
  let cost=Infinity
  for(let ring=0;ring<6;ring++)for(const [k,a] of [0,Math.PI,Math.PI/2,-Math.PI/2,.69,-.69,2.45,-2.45].entries()){
    const dx=Math.sin(a),dy=Math.cos(a)*preferred
    const x=Math.min(Math.max(p.x+dx*(p.r+42+ring*24),44),w-44)
    const y=Math.min(Math.max(p.y+dy*(p.r+21+ring*23),17),h-19)
    let score=ring*4+k*.45
    for(const q of occupied){
      if(Math.abs(x-q.x)<91&&Math.abs(y-q.y)<33)score+=140
    }
    for(const q of objects){
      if(!q.visible)continue
      const margin=Math.hypot(Math.max(0,Math.abs(x-q.x)-32),Math.max(0,Math.abs(y-q.y)-11))-q.r
      if(margin<4)score+=50
    }
    if(y>h-62&&(x<365||x>w-168))score+=220
    if(score<cost){cost=score;best={x,y}}
  }
  occupied.push(best)
  return best
}
