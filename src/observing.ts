import {type Quaternion, Vector3 as V,MathUtils} from 'three'
import {blockedBy,visualAngle} from './pointing.ts'
import {stateInOrbit,light,type Orbit} from './navigation.ts'
import {active,arrivalLevel,basis,bodies,center,ids,au,helio,velocity,spokenName,lightSource,fluxAt,stellarElevationSine} from './system.ts'
import {label,phrases,searchKey,quantity} from './universe/lexicon.ts'
import {arrival,duration,km,speed} from './format.ts'
import type {Flight} from './flight.ts'

type Reading={line:string,world?:number,reading?:()=>string}
export type Look=()=>Quaternion
const deg=MathUtils.radToDeg
const worldName=spokenName
const subject=(i:number)=>label(worldName(i))
const period=(o:Orbit)=>2*Math.PI*Math.sqrt(o.radius**3/bodies[o.body].mu)

// Geometric sunlight at the ship. Scale both rays into the unit sphere
// of the orbiting body's reference ellipsoid. Only the Sun's centre and
// the parent are considered. Ignore air, refraction, rings and terrain.
export function shadowMargin(o:Orbit,t:number,source=lightSource(center(o.body,t),t,o.body)){
  if(active.lights.includes(o.body))return 1
  if(source===undefined)return -1
  const b=bodies[o.body],spin=basis(o.body,t).quaternion.invert()
  const {position}=stateInOrbit(o,t)
  const from=center(o.body,t).sub(position).applyQuaternion(spin).divide(b.figure)
  const ray=center(source,t).sub(position).applyQuaternion(spin).divide(b.figure).normalize()
  const nearest=Math.max(0,from.dot(ray))
  return from.addScaledVector(ray,-nearest).length()-(b.hole?.shadow??b.radius)
}
export function horizonEvents(o:Orbit,t:number,source=lightSource(center(o.body,t),t,o.body)){
  const cycle=period(o)
  let rise:number|undefined,set:number|undefined
  if(active.lights.includes(o.body))return {cycle,rise,set,day:true}
  if(source===undefined)return {cycle,rise,set,day:false}
  const day=shadowMargin(o,t,source)>=0
  let was=day
  // Bracket both limb crossings and refine independently, even on an
  // inclined, long orbit where the Sun moves appreciably during one lap.
  const n=128
  for(let k=1;k<=n&&(!rise||!set);k++){
    let right=t+k*cycle/n
    const now=shadowMargin(o,right,source)>=0
    if(now!==was){
      let left=t+(k-1)*cycle/n
      for(let j=0;j<25&&right-left>.002;j++){
        const mid=(left+right)/2
        if((shadowMargin(o,mid,source)>=0)===was)left=mid
        else right=mid
      }
      if(now)rise??=right
      else set??=right
      was=now
    }
  }
  return {cycle,rise,set,day}
}
function daylight(f:Flight,wanted?:"rise"|"set"):Reading{
  const o=f.anchor
  const source=lightSource(f.position,f.t)
  if(source===undefined)return {line:active.name+' has no luminous star. There is no sunrise in this model.'}
  const star=worldName(source)
  if(!o){
    const obstruction=blockedBy(f.position,source,f.t)
    return {line:(obstruction===undefined?'We have a direct line to '+star+'.':subject(obstruction)+' blocks '+star+'’s centre.')+' I can predict the next sunrise and sunset once we’re holding orbit.'}
  }
  if(bodies[o.body].hole)return {line:'A black hole has no surface horizon for a conventional sunrise forecast. The visible shadow and disk distort the background.'}
  if(active.lights.includes(o.body))return {line:'We’re orbiting '+worldName(o.body)+' itself. Turn toward it on Navigation to look back at the photosphere.'}
  const id=o.body
  let prediction=horizonEvents(o,f.t,source),checked=f.t
  const reading=():string=>{
    if(f.anchor!==o)return 'The orbit changed. Ask again for the new horizon times.'
    if(f.t>=Math.min(prediction.rise??Infinity,prediction.set??Infinity,checked+prediction.cycle)){
      checked=f.t
      prediction=horizonEvents(o,checked,source)
    }
    const {rise,set,day}=prediction
    const dawn=wanted==='rise'&&rise!==undefined||(!day&&!(wanted==='set'&&set!==undefined))
    const next=dawn?rise:set,second=dawn?set:rise
    const first=dawn?'Sunrise':'Sunset',after=dawn?'sunset':'sunrise'
    if(!next)return label(star)+'’s centre should stay '+(day?'above the limb of ':'behind ')+worldName(id)+' for the next orbit.'
    const tail=second?'. Next '+after+' at '+arrival(f.t,second):''
    return first+' in '+duration(next-f.t)+' at '+arrival(f.t,next)+tail+'. Times use '+star+'’s centre at the limb of '+worldName(id)+'.'
  }
  return {line:reading(),reading}
}

function angularSize(km:number,d:number){
  const a=deg(2*Math.asin(Math.min(1,km/d)))
  return a>=1?a.toFixed(2)+'°':a*60>=1?(a*60).toFixed(1)+' arcmin':(a*3600).toPrecision(3)+' arcsec'
}
function relative(f:Flight,i:number,view:Quaternion){
  const rel=center(i,f.t).sub(f.position).applyQuaternion(view.clone().invert())
  const range=rel.length(),disc=visualAngle(i,range)
  rel.normalize()
  const separation=Math.acos(MathUtils.clamp(-rel.z,-1,1))
  return {i,range,disc,rel,separation}
}
export function ahead(f:Flight,view:Quaternion){
  const ray=new V(0,0,-1).applyQuaternion(view)
  const ranking=ids.map(i=>{
    const a=relative(f,i,view),b=bodies[i]
    let hit=false
    // Use the projected ellipsoid around the limb of an oblate world.
    if(b.hole)hit=a.separation<=a.disc
    else if(a.separation<=Math.asin(Math.min(1,Math.max(b.equator,b.pole)/a.range))){
      const spin=basis(i,f.t).quaternion.invert()
      const origin=center(i,f.t).sub(f.position).applyQuaternion(spin).divide(b.figure)
      const d=ray.clone().applyQuaternion(spin).divide(b.figure).normalize()
      const u=origin.dot(d)
      hit=u>=0&&origin.addScaledVector(d,-u).lengthSq()<=b.radius*b.radius
    }
    return {...a,hit}
  }).sort((a,b)=>{
    if(a.hit&&b.hit)return a.range-b.range
    if(a.hit!==b.hit)return a.hit?-1:1
    return Math.max(0,a.separation-a.disc)-Math.max(0,b.separation-b.disc)
  })
  return ranking[0]
}
function direction(f:Flight,i:number,view:Quaternion){
  const {rel,range,separation}=relative(f,i,view)
  const angle=deg(Math.atan2(rel.x,-rel.z)),up=deg(Math.asin(MathUtils.clamp(rel.y,-1,1)))
  const az=Math.abs(angle)<.5?'centred':Math.abs(angle).toFixed()+'° '+(angle<0?'left':'right')
  const alt=Math.abs(up)<.5?'level':Math.abs(up).toFixed()+'° '+(up<0?'down':'up')
  const obstruction=blockedBy(f.position,i,f.t)
  const sky=obstruction!==undefined?' Its centre is behind '+worldName(obstruction)+'.':''
  const line=separation<.009?'straight ahead':az+' and '+alt+' from the centre of your view'
  const size=bodies[i].hole?' Apparent shadow diameter is '+angularSize(range*Math.sin(visualAngle(i,range)),range):
    ' Apparent diameter is '+angularSize(bodies[i].radius,range)
  return subject(i)+' is '+line+'.'+sky+size+'.'
}
function lightTime(distance:number){
  const s=distance/light
  return s<.01?(s*1e3).toFixed(2)+' ms':s<60?s.toFixed(2)+' s':duration(s)
}
function separation(f:Flight,a:number,b:number){
  const d=center(a,f.t).distanceTo(center(b,f.t))
  const scale=d>1e7?' ('+(d/au).toFixed(3)+' AU)':''
  return subject(a)+' and '+worldName(b)+' are '+km(d)+scale+' apart, centre to centre. At the current separation, light takes '+lightTime(d)+' to cross that distance.'
}
function distanceTo(f:Flight,i:number){
  const d=f.position.distanceTo(center(i,f.t))
  return 'We’re '+km(d)+' from the centre of '+worldName(i)+'. At this range, light takes '+lightTime(d)+' to reach us.'
}

// Fraction of projected disc in direct daylight. A half-phase estimate
// based only on the phase angle breaks down this close to a surface.
// Integrate equal projected-area annuli. For each, solve the illuminated
// arc from the local surface normal. This is geometric, before eclipses.
export function litDisc(radius:number,eye:V,star:V){
  const scale=radius/eye.length(),threshold=radius/star.length()
  const c=MathUtils.clamp(eye.dot(star)/(eye.length()*star.length()),-1,1)
  const s=Math.sqrt(1-c*c)
  let sum=0
  const count=256
  for(let n=0;n<count;n++){
    const u=(n+.5)/count
    const z=Math.min(1,u*scale+Math.sqrt((1-u)*(1-u*scale*scale)))
    const span=s*Math.sqrt(1-z*z)
    const offset=threshold-z*c
    sum+=offset<=-span?1:offset>=span?0:Math.acos(offset/span)/Math.PI
  }
  return sum/count
}
function illumination(f:Flight,i:number){
  if(bodies[i].hole)return 'This object has no lit surface. Its apparent shadow is a result of light capture.'
  if(bodies[i].luminosity)return subject(i)+' emits its own light. The dark marks on its surface are simulated sunspots.'
  const target=center(i,f.t),j=lightSource(target,f.t)
  if(j===undefined)return 'No luminous star illuminates '+worldName(i)+'.'
  const lit=litDisc(bodies[i].radius,f.position.clone().sub(target),center(j,f.t).sub(target))
  const obstruction=blockedBy(f.position,i,f.t)
  return 'As seen from here, about '+Math.round(100*lit)+'% of the disc of '+worldName(i)+' faces '+worldName(j)+', ignoring eclipses and terrain.'+
    (obstruction!==undefined?' Its centre is behind '+worldName(obstruction)+'.':'')
}
function groundPoint(f:Flight,i:number){
  const spin=basis(i,f.t).quaternion.invert()
  const target=center(i,f.t)
  const dir=f.position.clone().sub(target).normalize()
  if(bodies[i].hole)return 'There is no physical surface to locate beneath the spacecraft. Ask for the horizon radius or our distance to the centre.'
  const a=dir.clone().applyQuaternion(spin)
  if(!active.solar)a.divide(bodies[i].figure).normalize()
  const lit=active.solar?active.lights.some(j=>dir.dot(center(j,f.t).sub(target))>bodies[i].radius):
    stellarElevationSine(i,f.t,a)>0
  const day=bodies[i].luminosity?'':lit?' in daylight':' on the night side'
  const lat=deg(Math.asin(MathUtils.clamp(a.y,-1,1)))
  const lon=deg(Math.atan2(-a.z,a.x))
  const fmt=(n:number,pos:string,neg:string)=>Math.abs(n).toFixed(2)+'° '+(n<0?neg:pos)
  return 'The point on '+worldName(i)+' directly beneath us is near '+fmt(lat,'N','S')+', '+fmt(lon,'E','W')+day+'. Coordinates follow the rotating globe.'
}
const aliases:Record<string,number>={earth:0,terra:0,home:0,moon:1,luna:1,lunar:1,sun:2,mercury:3,venus:4,mars:5,jupiter:6,saturn:7,uranus:8,neptune:9,bennu:10}
// Include the system in the longest-literal match. A star whose name is a
// prefix of the system name should not intercept a question about the system.
export function references(text:string){
  if(!active.solar)return phrases(text,[...bodies.map(b=>searchKey(b.name)),searchKey(active.name)]).filter(i=>i<bodies.length)
  const mentions=text.replace(/\bmoons\b/g,'').match(/\b(?:earth|terra|home|moon|luna|lunar|sun|mercury|venus|mars|jupiter|saturn|uranus|neptune|bennu)s?\b/g)??[]
  return Array.from(new Set(mentions.map(m=>aliases[m]??aliases[m.slice(0,-1)])))
}
const live=(reading:()=>string,world?:number):Reading=>({line:reading(),world,reading})
// JPL planetary physical parameters. Spin is signed sidereal days,
// orbital period is in years. Mean solar day follows angular rates.
const periods:[number,number][]=[
  [.99726968,1.0000174],[0,0],[0,0],[58.6462,.2408467],[-243.018,.61519726],
  [1.02595676,1.8808476],[.41354,11.862615],[.44401,29.447498],[-.71833,84.016846],[.67125,164.79132],[-4.296061/24,1.19548]
]
const span=(days:number)=>days<2?(days*24).toFixed(2)+' hours':days.toFixed(1)+' Earth days'
export function almanacQuestion(f:Flight,s:string,focus:number,level?:'low'|'high'|'standard',mentioned=references(s)):Reading|undefined{
  if(/\b(arrive|reach|visit|go|enter|engage|take (?:me|us)|trip|transfer|from here|flight to|to get|how long to|navigate|plot|cost|route|fly)\b/.test(s))return
  const i=mentioned[0]??focus
  const b=bodies[i]
  if(/\b(?:how long is (?:one |a |an |the )?(?:(?:high|low|standard) )?(?:orbit|lap|circuit) (?:of|around|above)|how long (?:would|does) (?:one |a |an )?(?:(?:high|low|standard) )?(?:orbit|lap|circuit) (?:of|around|above)|period (?:in|of) (?:a |an )?(?:(?:high|low|standard) )?orbit)\b/.test(s)){
    const height=f.anchor?.body===i&&level===undefined?f.anchor.radius-b.radius:b.heights[level??arrivalLevel(i)]
    const seconds=2*Math.PI*Math.sqrt((b.radius+height)**3/b.mu)
    return {line:'At '+km(height)+' above '+worldName(i)+', one circular orbit takes '+duration(seconds)+'. Flight time to reach it is separate.',world:i}
  }
  if(!active.solar)return
  if(i===1&&/\b(lunar day|lunar month|day on the moon|moon take to orbit|moon orbit earth)\b/.test(s)){
    return {line:'The Moon spins once and circles Earth once in about 27.3 Earth days. Because Earth also moves around the Sun, a lunar sunrise takes about 29.5 Earth days to repeat.',world:i}
  }
  if(i===1||i===2)return
  if(!/\b(year (?:on|for)|day (?:on|for)|sidereal (?:year|day)|solar day|length of (?:its|a) (?:day|year)|rotation period|long is (?:its|their|\w+s) (?:day|year)|long.*(?:orbit|around) the sun|days (?:make|in).*year|how fast.*(?:spin|rotate)|how long.*(?:rotation|rotate|spin))\b/.test(s))return
  const [spin,year]=periods[i]
  const orbit=year*365.25
  const day=1/Math.abs(1/spin-1/orbit)
  const full=year>2?year.toFixed(2)+' Earth years':span(orbit)
  return {line:subject(i)+' takes about '+full+' to circle the Sun. One rotation against the stars takes '+span(Math.abs(spin))+(spin<0?' in the retrograde direction':'')+'. The mean solar day is '+span(day)+'.',world:i}
}

export function observe(f:Flight,s:string,focus:number,view?:Look,names=references(s)):Reading|undefined{
  // Do not turn an explicit flight request into an astronomy answer.
  if(/\b(plot|go|navigate|head|take me|take us|bring|chart|return|engage|fly|visit|route|face|look at|show me|orbit entry|eta|arriv\w*|depart\w*)\b/.test(s))return
  if(/\b(sunset|sunset time|sunrise|dawn|dusk|nightfall|daybreak|sun (?:set|rise)s?|in shadow|in sunlight|sunlit orbit)\b/.test(s))return daylight(f,/sunrise|daybreak|dawn|sun rise/.test(s)?'rise':/sunset|sun set|nightfall|dusk/.test(s)?'set':undefined)
  if(/\b(latitude|longitude|coordinates|underneath us|beneath (?:us|me)|below (?:us|me)|flying over|passing over)\b/.test(s)){
    if(!f.anchor)return {line:'We can track coordinates on the rotating surface once we’re holding orbit.'}
    const anchor=f.anchor
    return live(()=>f.anchor===anchor?groundPoint(f,anchor.body):'Our orbit has changed. Ask again for current coordinates.',anchor.body)
  }
  if(view&&/\b(in front of (?:me|us)|(?:see|is|lies|looking at|whats) (?:straight )?ahead|through (?:the |my )?(?:window|windshield)|looking at|straight ahead|out (?:there|the window))\b/.test(s)){
    const {i,hit}=ahead(f,view())
    const name=worldName(i)
    return {line:(hit?'Your sightline meets '+name+'. ':'The nearest disc to your sightline is '+name+'. ')+direction(f,i,view()),world:i}
  }
  const body=names[0]??focus
  const b=bodies[body]
  if(view&&(/\b(apparent|angular|visible|in view|in (?:the |our )?sky|find|bearing|which direction|where (?:is|can i see))\b/.test(s)&&
    (names.length||/\b(it|that|its|disc|target)\b/.test(s)))){
    return live(()=>direction(f,body,view()),body)
  }
  const timeOfLight=!/speed of light|light speed|half light|quarter light|%|per ?cent/.test(s)&&/\b(light time|light travel|light takes?|light reach|light to (?:get|travel|reach)|how long.*\blight (?:from|to|needs?|takes?|reach)|light minutes?|light seconds?|light hours?)\b/.test(s)
  if(timeOfLight||/\b(how (?:far|close|distant)|separation|distance between|how many (?:km|kilometres|kilometers|au)|distance from|distance to)\b/.test(s)){
    if(names.length>1)return live(()=>separation(f,body,names[1]),body)
    if(names.length===1&&focus!==body&&/\b(how far is it|from (?:it|there)|between it|that planet|that moon)\b/.test(s))return live(()=>separation(f,focus,body),focus)
    return live(()=>distanceTo(f,body),body)
  }
  if(/\b(illuminated|lit|lit up|sunlit|lit side|what fraction|how much.*lit|phase of|what phase is|moon phase|lunar phase|crescent|gibbous)\b/.test(s)){
    return live(()=>illumination(f,body),body)
  }
  if(/\b(orbital speed|how (?:fast|quickly).*(?:orbit\w*|mov\w+|travel\w*))\b/.test(s)&&names.length&&!/\b(we|us|ship)\b/.test(s)){
    const origin=names[1]??b.parent
    if(origin===undefined){
      if(b.barycentric)return live(()=>subject(body)+' moves at '+speed(velocity(body,f.t).length())+' relative to the barycentre.',body)
      return {line:subject(body)+' is stationary at the system origin in this model.',world:body}
    }
    if(origin===body)return {line:'Try asking for the orbital speed of a planet or the Moon.'}
    return live(()=>subject(body)+' is moving at '+speed(velocity(body,f.t).sub(velocity(origin,f.t)).length())+' relative to '+worldName(origin)+'.',body)
  }
  if(/\b(radius|diameter|how (?:big|wide|large|large across)|size of)\b/.test(s)){
    if(b.hole)return {line:subject(body)+' has a horizon radius of '+km(b.radius)+'. The apparent shadow radius for a distant observer is about '+km(b.hole.shadow)+'. There is no solid surface.',world:body}
    if(b.id==='sol.bennu')return {line:'Bennu has a mean radius of about 245 metres. It measures roughly 567 by 545 by 499 metres along its three axes. A sphere of equal volume would be 489 metres across.',world:body}
    const size=(r:number)=>r<10?quantity(r)+' km':km(r)
    return {line:subject(body)+' has a mean radius of '+size(b.radius)+' and a mean diameter of '+size(2*b.radius)+'.',world:body}
  }
  if(/\b(how bright.*sun|solar flux|solar intensity|sunlight intensity|intensity of sunlight)\b/.test(s)){
    if(!active.solar){
      const d=names.find(i=>!bodies[i].luminosity)
      return live(()=> 'Total incident stellar flux '+(d===undefined?'at the ship':'at '+worldName(d))+' is '+
        quantity(fluxAt(d===undefined?f.position:center(d,f.t),f.t,d))+' W/m² before eclipses or atmospheric losses.',d)
    }
    const d=names.find(i=>i!==2)
    const radial=d===undefined?f.position.distanceTo(center(2,f.t)):helio(d,f.t).length()
    const location=d===undefined?'our distance':worldName(d)
    return {line:'At '+location+', direct sunlight is about '+(100*(au/radial)**2).toPrecision(3)+'% as intense as at 1 AU, before any shadow or atmosphere.',world:d??2}
  }
}
