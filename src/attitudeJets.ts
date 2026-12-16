import * as T from 'three'
import type {Drive} from './driveState.ts'
import type {Airframe} from './airframe.ts'

// Short gas jets at the outboard drive rims. Cast rays through a flared
// volume so the edge softens when the chase camera swings abeam.
export function attitudeJets(){
  const group=new T.Group(),pressure={value:0}
  const shape=new T.BoxGeometry(2,1,2).translate(0,.5,0)
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,premultipliedAlpha:true,side:T.BackSide,uniforms:{pressure},
    vertexShader:`
      varying vec3 eye,point;
      void main(){
        eye=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;
        point=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec3 eye,point;
      uniform float pressure;
      uniform mat4 projectionMatrix,modelViewMatrix;
      void main(){
        vec3 ray=normalize(point-eye);
        vec3 inv=1./(ray+vec3(.0000001));
        vec3 a=(vec3(-1.,0.,-1.)-eye)*inv,b=(vec3(1.)-eye)*inv;
        vec3 lo=min(a,b);
        float first=max(0.,max(lo.x,max(lo.y,lo.z)));
        float dt=max(0.,length(point-eye)-first)/14.;
        vec4 front=projectionMatrix*modelViewMatrix*vec4(eye+ray*first,1.);
        gl_FragDepth=clamp(.5+.5*front.z/front.w,0.,1.);
        float gas=0.;
        for(int i=0;i<14;i++){
          vec3 p=point-ray*(float(i)+.5)*dt;
          float d=clamp(p.y,0.,1.);
          float r=length(p.xz)/(.146+d*.64);
          gas+=exp(-r*r*3.-d*3.7)*(1.-smoothstep(.54,1.,d));
        }
        float energy=gas*pressure*dt*16.;
        if(energy<.001)discard;
        gl_FragColor=vec4(vec3(.47,.72,1.)*energy,1.-exp(-energy));
      }`
  })
  const plume=new T.Mesh(shape,material)
  plume.renderOrder=5
  const glow=new T.PointLight(0x8fd9ff,0,5)
  group.add(plume,glow)
  const axis=new T.Vector3(0,1,0),dir=new T.Vector3()
  function update(ports:Airframe['ports'],power:number,side:number,lateral?:Drive['lateral']){
    pressure.value=power
    glow.intensity=0
    if(!power||!ports.length)return
    glow.color.setHex(0x8fd9ff)
    if(lateral)dir.set(-lateral.x,-lateral.y,0).normalize()
    else dir.set(.85*side,.53,.14).normalize()
    const port=ports.reduce((a,b)=>a.position.x*dir.x>b.position.x*dir.x?a:b)
    const r=port.radius
    plume.position.copy(port.position).addScaledVector(dir,r*1.12)
    plume.quaternion.setFromUnitVectors(axis,dir)
    plume.scale.set(.74,1.71+1.67*power,.74).multiplyScalar(r)
    glow.position.copy(plume.position).addScaledVector(dir,r*.52)
    glow.distance=3.6*r
    glow.intensity=13.2*power*r*r
  }
  return {group,plume,glow,update}
}
