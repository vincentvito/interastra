import {MathUtils,Vector3 as V,type PerspectiveCamera} from 'three'
import {orientation,angles,north} from './attitude.ts'
import {center,bodies,basis,ids,planeAxis} from './system.ts'
import {shadowAngle} from './universe/physics.ts'

export function visualAngle(i:number,distance:number){
  const b=bodies[i]
  return b.hole?shadowAngle(b.radius,distance):Math.asin(Math.min(1,b.radius/distance))
}

// The flight computer may turn the bow while station keeping. Directions
// and intervening worlds are evaluated in physical space, never map space.
export function blockedBy(position:V,target:number,t:number){
  return intervening(position,center(target,t).sub(position),t,target)
}
export function intervening(position:V,line:V,t:number,target=-1){
  let closest=1,obstacle:number|undefined
  for(const other of ids){
    if(other===target)continue
    const b=bodies[other],rel=center(other,t).sub(position)
    const frac=rel.dot(line)/line.lengthSq()
    if(frac<=0||frac>=closest)continue
    const dx=rel.clone().addScaledVector(line,-frac)
    if(b.hole){
      if(dx.length()<Math.sin(visualAngle(other,rel.length()))*rel.length()){closest=frac;obstacle=other}
      continue
    }
    if(dx.length()>Math.max(b.equator,b.pole))continue
    // Test against the same ellipsoid as the optical renderer.
    const spin=basis(other,t).quaternion.invert()
    const a=rel.applyQuaternion(spin).divide(b.figure)
    const d=line.clone().applyQuaternion(spin).divide(b.figure)
    const u=a.dot(d)/d.lengthSq()
    if(a.addScaledVector(d,-u).length()<b.radius){closest=u;obstacle=other}
  }
  return obstacle
}
export const horizonPitch=(target:number,size:number)=>bodies[target].rings?Math.max(-.117,size-.31):Math.max(-.15,size-.35)
// The exterior camera stays on its ship-centred sphere. A distant target
// sits above the starboard shoulder, with clear space below the approach
// notice. As the disc grows we follow its limb, preserving the true size.
export function chase(position:V,target:number,t:number,pass?:string){
  const range=center(target,t).distanceTo(position)
  const size=visualAngle(target,range)
  const coming=MathUtils.smootherstep(size,.028,.232)
  const angle=discAngle(target,size,pass)
  // Lower the limb a little in very low orbit. The ringed planet and
  // its wide shadow need a shorter bearing to leave room on the right.
  const near=MathUtils.smootherstep(size,.5,1.25)
  const az=.314+(bodies[target].rings ? .027 : .094)*coming-.096*near
  return {az,elevation:angle-size+.213+.014*coming-.044*near,bank:.031+.054*coming,shoulder:1}
}
export interface ExteriorPose{az:number,elevation:number,bank:number,distance:number,shoulder:number}
export function setExterior(eye:PerspectiveCamera,view:ExteriorPose,ratio:number){
  const scaled=23+(view.distance-23)*.735
  eye.position.setFromSphericalCoords(scaled*ratio,Math.PI/2-view.elevation,view.az)
  eye.lookAt(0,0,0)
  // Bias the guided composition toward the destination. Allow a little
  // extra horizontal field for Saturn's rings, even on a 4:3 display.
  eye.rotateY(-.159*view.shoulder);eye.rotateX(.019*view.shoulder)
  eye.rotateZ(view.bank)
  eye.near=.32
  const width=Math.max(1+.082*view.shoulder,(1.56+.365*view.shoulder)/eye.aspect)
  eye.fov=2*Math.atan(Math.tan(21*Math.PI/180)*width)*180/Math.PI
}
function auroraLift(i:number,pass:string|undefined,size:number){
  return bodies[i].id==='sol.earth'&&pass==='aurora'?Math.min(.155,size*.19):0
}
export function discAngle(target:number,size:number,pass?:string){
  if(pass==='earthrise'&&bodies[target].id==='sol.moon')return Math.max(-.098,size-.22)
  return horizonPitch(target,size)+auroraLift(target,pass,size)
}
// Signed separation of the upper edge of Earth from the lunar limb.
// Only sampled during the last, near-polar part of the Earthrise pass.
export function earthLimb(position:V,moon:number,t:number){
  const earth=position.clone().negate(),luna=center(moon,t).sub(position)
  return earth.angleTo(luna)+visualAngle(0,earth.length())-visualAngle(moon,luna.length())
}
export function projectedNorth(target:number,t:number,look:V){
  const up=planeAxis(target,t).projectOnPlane(look)
  if(up.lengthSq()<1e-10)up.copy(Math.abs(look.y)<.99?north:new V(0,0,1)).projectOnPlane(look)
  return up.normalize()
}
export function sight(position:V,target:number,t:number,pass?:string,reference?:V){
  const look=center(target,t).sub(position)
  const size=visualAngle(target,look.length())
  look.normalize()
  const up=reference??projectedNorth(target,t,look)
  // Give the illuminated upper atmosphere room above the limb on the
  // aurora pass. The ship pitches up, the eye point and lens never move.
  const angle=discAngle(target,size,pass)
  look.multiplyScalar(Math.cos(angle)).addScaledVector(up,Math.sin(angle))
  const rotation=orientation(look,up)
  if(bodies[target].rings)rotation.multiply(angles(0,0,-.19))
  return rotation
}
