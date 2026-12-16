import * as T from 'three'
import {Vector3 as V} from 'three'
import {parts,lit,paint,steel,gray,graphite,deep,ivory,orange,lamp,drives} from './ship.ts'
import {cowl} from './engineCowl.ts'
import {ring,conduit,chamfer,jacket,type Tools} from './metalwork.ts'

const basalt=paint(0x181a1e,.57,.61),rim=paint(0x736a5d,.83,.32)
const ceramic=paint(0xc6bda9,.34,.38),coil=paint(0x59534e,.86,.3)
function throat(){
  const pulse={value:0},excitation={value:0},reverse={value:0}
  const material=new T.ShaderMaterial({
    uniforms:{pulse,excitation,reverse},
    vertexShader:`
      varying vec2 st;
      void main(){st=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
    `,
    fragmentShader:`
      uniform float pulse,excitation,reverse;
      varying vec2 st;
      void main(){
        float r=length(st),a=atan(st.y,st.x);
        float magnetic=.67+.33*smoothstep(-.73,.745,cos(28.*a));
        float curl=.027*cos(48.*r-3.*pulse+sin(a*5.));
        float rim=1.-smoothstep(.48,.952,r+curl*.231);
        float edge=exp(-pow(abs(r-.929)*43.,2.));
        float trace=.25+.75*smoothstep(-.48,.3,cos(56.*a+.17));
        float segments=magnetic*(.4+.6*smoothstep(.26,.64,r));
        float rings=exp(-pow(abs(r-.62)*25.,2.))+.48*exp(-pow(abs(r-.46)*37.,2.));
        vec3 blue=vec3(.18,.57,1.),amber=vec3(1.,.31,.061);
        vec3 tint=mix(blue,amber,reverse);
        float open=excitation*(1.-reverse);
        vec3 light=vec3(.011,.025,.047)+tint*(.043+.73*excitation)*segments;
        light+=tint*(.48+1.65*excitation)*(edge*trace+rings*magnetic);
        light+=amber*reverse*(1.7+3.3*excitation)*segments*rings;
        light+=mix(blue,vec3(.94,.986,1.),smoothstep(.1,.68,open))
              *(.024+open*open*6.8+curl*open)*pow(rim,1.95);
        gl_FragColor=vec4(light,1.);
      }
    `
  })
  return {material,drive(t:number,value:number,brake:number){
    pulse.value=t;excitation.value=value;reverse.value=brake
  }}
}

// Twin hard points run from beneath the nacelle exchanger to the pressure
// vessel's aft ring. Keep the middle of the exchanger open between them.
function yoke(tool:Tools,x:number){
  const {bar,tube,box}=tool
  const side=Math.sign(x)
  const a=new V(3.268*side,-.062,2.428),b=new V(x-.269*side,-.047,4.218)
  const delta=b.clone().sub(a)
  const span=(u:number,y:number,out=0)=>a.clone().addScaledVector(delta,u).add(new V(out*side,y,-out*.942))
  for(const dir of [-1,1]){
    const h=dir*.57
    const lower=span(.095,h),upper=span(.919,h)
    bar(basalt,lower,upper,.356,.341,.059)
    bar(coil,span(.127,h+.15*dir),span(.837,h+.15*dir),.286,.074,.019)
    bar(rim,span(.152,h,.132),span(.868,h,.132),.098,.083,.013)
    for(const [u,depth] of [[.126,.207],[.297,.082],[.718,.066],[.842,.183]]){
      bar(u===.297?rim:graphite,span(u,h),span(u+depth*.344,h),.424,.403,.021)
      const p=span(u+.023,h+.183*dir)
      tube(steel,p.x,p.y,p.z,.046,.103,0,0,.046,8)
    }
    const p=span(.884,h)
    box(basalt,p.x,p.y,p.z,.718,.421,.494,.061,0,side*.31)
    tube(steel,p.x+.24*side,p.y,p.z-.138,.132,.189,Math.PI/2,-side*.421,.102)
    tube(deep,p.x+.283*side,p.y,p.z-.23,.071,.093,Math.PI/2,-side*.421,.069,8)
    bar(rim,span(.276,h*.72),span(.677,-h*.72),.092,.109,.016)
  }
  const q=span(.239,0)
  box(coil,q.x,q.y,q.z,.376,1.474,.421,.058,0,side*.793)
  for(const h of [-.209,0,.209]){
    const p=span(.246,h,.218)
    tube(h?basalt:orange,p.x,p.y,p.z,.064,.086,Math.PI/2,-side*.794,.057,8)
  }
  const clamp=(u:number,y:number,out:number):[number,number,number]=>span(u,y,out).toArray()
  conduit(tool,steel,[clamp(-.02,-.286,.23),clamp(.211,-.278,.23),clamp(.392,-.228,.192),
    clamp(.634,-.235,.187),clamp(.792,-.324,.216),clamp(.993,-.225,.308)],.039,8)
}

export function propulsion(){
  const tool=parts(),{box,tube}=tool
  const pair=[-1,1]
  const core=throat(),plasma=lit(0xffffff),vent=lit(0xffffff)
  const blue=new T.Color(.21,.59,1),amber=new T.Color(1,.31,.058)
  const retro:{position:V,radius:number,direction:V}[]=[]
  for(const port of drives){
    const {x,z}=port,s=Math.sign(x)
    // Insulated nacelle, bell housing, and three independent shell panels.
    jacket(tool,basalt,x,0,[[4.62,1.24,1.27],[5.62,1.94,2.01],[7.23,2.258,2.308],[14.06,2.282,2.301],[15.9,1.96,2.01]],.82)
    cowl(tool,x)
    yoke(tool,x)
    // Dark forward radiator cavity with separate heat exchanger elements.
    chamfer(tool,basalt,x,0,4.36,1.713,1.548,.116,.31,.027,0,Math.PI)
    chamfer(tool,coil,x,0,4.295,1.61,1.44,.061,.24,.017,0,Math.PI)
    chamfer(tool,deep,x,0,4.243,1.42,1.22,.09,.21,.017,0,Math.PI)
    for(let k=-3;k<=3;k++)box(steel,x,k*.14,4.175,1.26,.044,.081,.013,.34)
    box(lamp,x,.921,4.446,.58,.062,.091)
    for(const sign of pair){
      const outer=x+sign*2.36
      // Side louvers follow the cylinder shoulders.
      chamfer(tool,graphite,outer,.05,10.83,6.96,2.08,.18,.28,.039,0,sign*Math.PI/2)
      chamfer(tool,basalt,outer+sign*.138,.05,10.83,6.64,1.91,.15,.22,.023,0,sign*Math.PI/2)
      for(let k=0;k<36;k++){
        const p=7.72+k*.178
        box(k%6===0?gray:graphite,outer+sign*.22,.042,p,.14,k===0||k===35?1.49:1.78,.045,0,.062,-sign*.34)
      }
      for(const end of pair){
        const offset=end*3.37+10.83
        box(steel,outer+sign*.108,.05,offset,.114,1.49,.162,.028)
        box(lamp,outer+sign*.171,.36,offset,.038,.52,.034)
        for(let j=0;j<4;j++)tube(basalt,outer+sign*.176,-.076-j*.147,offset,.031,.024,Math.PI/2,Math.PI/2,.031,8)
      }
      // Ceramic panels are part of the curved nacelle cladding.
      box(blackSeam,x+sign*.83,2.386,10.44,.083,.094,7.42,.018)
      for(let k=0;k<5;k++)tube(steel,x+sign*.83,2.445,6.94+1.77*k,.042,.068,0,0,.042,8)
    }
    // Two counter-thrust ports splay forward past the outer louvers.
    // Their lateral components cancel and the streams clear the canopy.
    const angle=.68*s,dir=new V(Math.sin(angle),0,-Math.cos(angle))
    const mount=new V(x+2.45*s,0,14.09)
    const lip=mount.clone().addScaledVector(dir,.45)
    tube(basalt,mount.x,0,mount.z,.6,.88,Math.PI/2,-angle,.54,36)
    ring(tool,steel,lip.x,0,lip.z,.498,.061,0,-angle)
    ring(tool,vent,lip.x,0,lip.z,.415,.025,0,-angle)
    retro.push({position:lip,radius:.48,direction:dir})
    // Upper cooling channel and plumbing.
    chamfer(tool,basalt,x,2.445,10.29,1.43,6.21,.105,.13,.022,-Math.PI/2)
    for(let k=0;k<32;k++)box(k%8===0?rim:graphite,x,2.523,7.53+k*.179,1.28,.093,.062,0,.42)
    for(let j=0;j<3;j++)box(steel,x,2.56,7.79+j*2.51,1.44,.095,.08,.014)
    chamfer(tool,gray,x,2.454,13.987,1.29,.77,.09,.086,.015,-Math.PI/2)
    box(deep,x,2.501,13.987,.93,.028,.27)
    box(lamp,x,2.525,13.987,.74,.038,.082)
    box(orange,x,2.426,6.624,1.43,.131,.28,.019)
    for(let j=0;j<3;j++){
      const a=x+s*(1.11+j*.179)
      conduit(tool,j===1?rim:steel,[[a,-.78,5.2],[a,-1.01,5.55],[a,-1.78,6.57],[a,-1.99,7.5],[a,-1.99,11.8],[a,-1.76,13.32]],.065)
    }
    for(let j=0;j<3;j++){
      const px=x+s*(1.106+j*.281)
      box(deep,px,-1.724,12.82,.19,.135,3.52,.036)
    }
    // Nested circular exit hardware, inner light well and actuating ribs.
    tube(blackSeam,x,0,15.99,2.048,1.27,Math.PI/2,0,2.03,64)
    tube(steel,x,0,16.06,1.966,.9,Math.PI/2,0,1.885,64)
    for(let j=0;j<28;j++){
      const a=j*Math.PI/14,dx=Math.cos(a),dy=Math.sin(a)
      box(j%7===0?ceramic:coil,x+dx*2.046,dy*2.046,16.012,.16,.27,1.042,.031,0,-.112,a)
      box(rim,x+dx*2.012,dy*2.012,16.702,.178,.388,.61,.017,0,.086,a)
      tube(steel,x+dx*1.96,dy*1.96,17.027,.044,.09,Math.PI/2,0,.044,8)
      box(j%7===0?lamp:deep,x+dx*2.146,dy*2.146,15.95,.049,.071,.48,0,0,.061,a)
    }
    for(const [j,m] of [rim,deep,steel,coil,steel].entries())ring(tool,m,x,0,15.58+.288*j,2.081-j*.022,j===0?.109:.073)
    tube(deep,x,0,16.77,1.954,1.09,Math.PI/2,0,1.87,64)
    ring(tool,rim,x,0,17.304,1.812,.079)
    tube(basalt,x,0,z-.073,1.741,.064,Math.PI/2,0,1.74,64)
    ring(tool,plasma,x,0,z-.007,1.705,.021)
    ring(tool,steel,x,0,z-.011,1.624,.047)
    ring(tool,deep,x,0,z-.007,1.571,.038)
    for(let k=0;k<28;k++){
      const a=k*Math.PI/14
      box(coil,x+Math.cos(a)*1.659,Math.sin(a)*1.659,z+.009,.113,.059,.089,.009,0,0,a)
      box(plasma,x+Math.cos(a)*1.655,Math.sin(a)*1.655,z+.055,.066,.018,.014,0,0,0,a)
    }
    tool.add(core.material,new T.CircleGeometry(1.551,96),x,0,z+.027)
  }
  const group=tool.finish()
  const main=exhaust(drives.map(position=>({position,radius:1.535,direction:new V(0,0,1)})),false)
  const brake=exhaust(retro,true)
  group.add(main.group,brake.group)
  let power=0,reverse=0,first=true
  return {group,get power(){return power},get reverse(){return reverse},
    update(t:number,value:number,braking:boolean,dt:number){
      // One short spool response for the plume, hardware and light spill.
      // Restore the correct state immediately after a reload or a long pause.
      const blend=first||dt<0||dt>.75?1:1-Math.exp(-dt*8)
      first=false
      power+=(value-power)*blend
      reverse+=(Number(braking)-reverse)*blend
      core.drive(t%1000,power,reverse)
      plasma.color.copy(blue).lerp(amber,reverse).multiplyScalar(.54+2.7*power)
      vent.color.copy(amber).multiplyScalar(.074+5.5*power*reverse)
      main.update(t,power*(1-reverse))
      brake.update(t,power*reverse)
    }}
}
function exhaust(ports:{position:V,radius:number,direction:V}[],retro:boolean){
  const group=new T.Group()
  const exhausts:T.Mesh[]=[]
  const time={value:0},power={value:0},warm={value:retro?1:0}
  // The jet is a volume in the nozzle frame. Integrate through a finite
  // column of emissive plasma, with a hotter core and a diffuse blue fringe.
  const geo=new T.BoxGeometry(3.68,1,3.68)
  geo.translate(0,.5,0)
  const material=new T.ShaderMaterial({
    // Project the exit surface so every ray still has a fragment when the
    // orbiting camera or its near plane enters the volume. Depth testing
    // uses the analytic front intersection, never the rear box wall.
    uniforms:{time,power,warm},side:T.BackSide,blending:T.NormalBlending,
    depthWrite:false,transparent:true,forceSinglePass:true,premultipliedAlpha:true,
    vertexShader:`varying vec3 e;varying vec3 p;
    void main(){
      e=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;
      p=position;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
    }`,
    fragmentShader:`uniform float time;uniform float power,warm;
    uniform mat4 projectionMatrix,modelViewMatrix;
    varying vec3 e;varying vec3 p;
    vec3 gas(vec3 s){
      float t=s.y;
      vec2 axis=s.xz;
      float flow=t*43.-time*7.2;
      axis+=t*vec2(.105*sin(8.*t-.94*time)+.044*sin(10.*s.z+flow*.4),
                    .072*sin(28.*t-2.4*time)+.033*cos(s.x*11.+flow*.65));
      float r=length(axis);
      if(r>=1.79)return vec3(0.);
      float wave=.95+.048*cos(flow*.53+axis.x*3.+axis.y*2.);
      float streak=.12*sin(axis.x*33.+.9*sin(flow*.35))*cos(26.*axis.y+flow*.13);
      float burn=exp2(-t*5.423)*(1.-smoothstep(.52,1.,t));
      float focus=.552+.28*exp(-13.*t)+.079*cos(17.*t+.47)*exp(-t*7.);
      float gate=1.-smoothstep(1.17,1.79,r);
      float core=exp(-pow(r/focus,2.57)*1.72);
      float halo=exp(-r*r*1.67)*.136;
      float thread=exp(-r*r*13.4)*smoothstep(.059,.435,t)*1.75;
      float shell=exp(-pow(abs(r-focus)*6.2,2.))*.06*exp(-t*5.4);
      vec3 hot=mix(vec3(.731,.916,1.),vec3(1.,.808,.499),warm);
      vec3 fringe=mix(vec3(.059,.345,1.),vec3(1.,.214,.037),warm);
      vec3 hue=mix(hot,fringe,smoothstep(.014,.375,t));
      hue=mix(fringe,hue,smoothstep(.08,.58,power));
      float glimmer=.936+.064*cos(93.*t+flow*.37+4.*r);
      vec3 value=(core*1.83*glimmer+shell+thread)*hue+halo*fringe;
      return gate*value*(wave+streak)*burn;
    }
    void main(){
      vec3 rd=normalize(p-e);
      vec3 rcp=1./(sign(rd)*max(abs(rd),vec3(.000001))+vec3(.0000001));
      vec3 a=(-vec3(1.84,0.,1.84)-e)*rcp,b=(vec3(1.84,1.,1.84)-e)*rcp;
      vec3 lo=min(a,b),hi=max(a,b);
      float first=max(0.,max(lo.x,max(lo.y,lo.z)));
      float last=min(hi.x,min(hi.y,hi.z));
      vec3 cameraRay=(modelViewMatrix*vec4(rd,0.)).xyz;
      float z=max(.000001,-cameraRay.z);
      first=max(first,.32/z);
      if(last<=first)discard;
      vec4 front=projectionMatrix*vec4(cameraRay*first,1.);
      gl_FragDepth=clamp(.5+.5*front.z/front.w,0.,1.);
      float stepT=(last-first)/18.;
      vec3 samplePoint=e+rd*(first+.5*stepT);
      vec3 energy=vec3(0.);
      for(int k=0;k<18;k++){
        float distance=z*(first+(float(k)+.5)*stepT);
        energy+=gas(samplePoint)*smoothstep(.37,3.2,distance);
        samplePoint+=rd*stepT;
      }
      energy*=max(stepT,0.)*(.073+power*(1.54+1.38*power));
      energy*=length(rd*vec3(1.,2.08,1.));
      float alpha=1.-exp(-1.23*energy.g);
      if(alpha<.001)discard;
      gl_FragColor=vec4(energy,alpha);
    }`
  })
  for(const {position,radius,direction} of ports){
    const jet=new T.Mesh(geo,material)
    jet.quaternion.setFromUnitVectors(new V(0,1,0),direction)
    jet.position.copy(position);jet.renderOrder=4;jet.userData.radius=radius
    group.add(jet);exhausts.push(jet)
  }
  return {group,update(t:number,value:number){
    group.visible=value>.008
    if(!group.visible)return
    power.value=value
    time.value=t%1000
    const span=retro?1.8+16.4*value:2.4+29.5*value
    for(const jet of exhausts){
      const width=jet.userData.radius*(.66+.36*value)
      jet.scale.set(width,span,width)
    }
  }}
}
const blackSeam=paint(0x24252b,.75,.44)
