import {MathUtils as M,Quaternion,Vector3 as V} from 'three'
import {angles,orientation} from './attitude.ts'
import {discAngle,projectedNorth,sight,visualAngle} from './pointing.ts'
import {active,bodies,center} from './system.ts'
import {levelFor,stateOnTrip,type Orbit,type Trip} from './navigation.ts'

export const orbitModes=['Horizon','Surface','Observation'] as const
export type OrbitMode=typeof orbitModes[number]
export function orbitLabel(mode:OrbitMode,body:number){
  return bodies[body].hole&&mode==='Surface'?'Shadow':mode
}

// The direction of the nose is independent of the velocity of the hull.
// Derive the local vertical and forward direction from the same orbital
// phase as stateInOrbit. Transporting the initial north reference with the
// orbit avoids a 180-degree roll when a polar pass crosses a pole.
const lowEarthrise=(o:Orbit)=>active.solar&&o.pass==='earthrise'&&levelFor(o)==='low'
export const framingPass=(o?:Orbit)=>o?.pass==='earthrise'&&!lowEarthrise(o)?undefined:o?.pass
function insertionUp(o:Orbit,radial:V){
  // Authored passes fly along the site's meridian. The saved tangent
  // stays well defined over either pole and leads straight to the site.
  if((o.pass&&!active.solar)||lowEarthrise(o))return new V().fromArray(o.tangent)
  return projectedNorth(o.body,o.start,radial)
}
function reference(o:Orbit){
  const radial=new V().fromArray(o.radial),tangent=new V().fromArray(o.tangent)
  const north=insertionUp(o,radial)
  const azimuth=Math.atan2(radial.dot(tangent.clone().cross(north)),tangent.dot(north))
  return {radial,tangent,azimuth}
}
function bank(azimuth:number,elapsed:number,span:number,motion:number){
  const amount=M.smootherstep(elapsed,-4,span*.32)*(1-M.smootherstep(elapsed,span*.32,span+2))
  return Math.sign(azimuth||1)*(.135+.105*Math.abs(azimuth)/Math.PI)*amount*motion
}
const duration=(azimuth:number)=>8+Math.abs(azimuth)*3.8

// Propagate a rotation-minimising up direction backwards along each route.
// Projecting geographic north again every frame is singular over a pole,
// especially on the last leg of Earthrise. Use short steps near capture,
// then progressively longer ones where a distant target moves more slowly.
type Mark={t:number,ray:V,up:V}
const routes=new WeakMap<Trip,Mark[]>()
function transport(mark:Mark,ray:V){
  return mark.up.clone().applyQuaternion(new Quaternion().setFromUnitVectors(mark.ray,ray))
}
function routeFrames(p:Trip){
  const o=p.destination,ray=new V().fromArray(o.radial).normalize()
  const frames:Mark[]=[{t:o.start,ray,up:insertionUp(o,ray)}]
  for(const leg of [...p.legs].reverse()){
    let mark=frames.at(-1)!
    while(mark.t>leg.start){
      const t=Math.max(leg.start,mark.t-Math.max(.4,.14*(o.start-mark.t)))
      const ray=stateOnTrip(p,t).position.sub(center(p.body,t)).normalize()
      mark={t,ray,up:transport(mark,ray)}
      frames.push(mark)
    }
  }
  frames.reverse()
  routes.set(p,frames)
  return frames
}
export function approachAttitude(p:Trip,position:V,t:number,mode:OrbitMode,motion:number){
  const frames=routes.get(p)??routeFrames(p)
  const mark=frames.find(k=>k.t>=t)??frames.at(-1)!
  const up=transport(mark,position.clone().sub(center(p.body,t)).normalize())
  const q=sight(position,p.body,t,framingPass(p.destination),up)
  const tilt=approachBank(p.destination,p.destination.start-t,mode,motion)
  return tilt?q.multiply(angles(0,0,tilt)):q
}

// Roll gently into the turn over the last four seconds of braking. Keep
// the target in the windscreen while the line of sight is moving rapidly.
function approachBank(o:Orbit,remaining:number,mode:OrbitMode,motion:number){
  if(lowEarthrise(o)||remaining>=4||mode!=='Horizon'||!motion)return 0
  const {azimuth}=reference(o)
  return bank(azimuth,-remaining,duration(azimuth),motion)
}

export function orbitalAttitude(o:Orbit,t:number,mode:OrbitMode,arrival:boolean,motion:number){
  const {radial,tangent,azimuth}=reference(o)
  const b=bodies[o.body],elapsed=Math.max(0,t-o.start)
  const phase=elapsed*Math.sqrt(b.mu/o.radius**3)
  const normal=radial.clone().cross(tangent).normalize()
  const up=radial.applyAxisAngle(normal,phase)
  const along=tangent.applyAxisAngle(normal,phase)
  const size=visualAngle(o.body,o.radius)
  // Aperture above the sill, in radians. At altitude the limb is well
  // below the horizontal. Depress the nose just enough to keep both the
  // terrain and the stars in view, while flying along the true tangent.
  const rim=lowEarthrise(o)?.22:.235+.037*M.smoothstep(size,.48,1.18)
  const horizon=mode==='Horizon',overview=mode==='Observation'
  // Looking straight down at a small disc puts the equator and Saturn's
  // rings vertically across the short axis of the canopy. Bank the hull
  // to carry them across the wide axis as we lead the limb instead.
  const wide=overview?0:b.rings?1:1-M.smootherstep(size,.22,.65)
  const desired=overview?-.15:M.lerp(horizon?size-rim:size*.46,horizon?.105:0,wide)
  const span=duration(azimuth)
  const u=arrival?M.smootherstep(elapsed,0,span):1
  const aim=M.lerp(discAngle(o.body,size,framingPass(o)),desired,u)
  // A turn about the local vertical keeps the disc in frame throughout.
  // Interpolating between two world quaternions could sweep through space.
  const bearing=overview?azimuth:azimuth*(1-u)
  const roll=(b.rings?-.19:0)*(overview?1:1-u)+
    (horizon&&arrival&&!lowEarthrise(o)?bank(azimuth,elapsed,span,motion):0)+wide*u*(azimuth+(horizon?.09:-.32))
  const heading=along.applyAxisAngle(up,bearing)
  const rotation=orientation(heading,up).multiply(angles(0,aim-Math.PI/2,roll))
  if(wide)rotation.multiply(angles(0,-wide*u*(horizon?.128:.072)))
  // Adjust only the ship-relative chase rig. Its original framing suits
  // the limb, but a surface survey benefits from seeing ground below us.
  const elevation=u*M.lerp(horizon?.35-rim:overview?.055:.23,horizon?0:.036,wide)
  return {rotation,elevation,settled:elapsed>=span+2}
}
