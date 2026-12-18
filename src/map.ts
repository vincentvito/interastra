import {metrics} from './analytics.ts'
import {chartCourse,fitCourse,currentRoute,splitCourse,fitsPair,orbitalPath} from './chartCourse.ts'
import {passFor,passes,passFrame,coordinates} from './passes.ts'
import {blockedBy} from './pointing.ts'
import {retire,unbind} from './context.ts'
import {atlas,chartSpace,locateName,moon,symbol,heliocentricR as scaleR,pairR as localR,type Scope} from './chartProjection.ts'
import {chartRings,chartBelts} from './chartSymbols.ts'
import {breadth} from './chartLens.ts'
import {chartLabels,chartNames} from './chartLabels.ts'
import {profileDisplay} from './profileDisplay.ts'
import {miniature,chartInk,atlasTexture,courseColors} from './chartArtwork.ts'
import * as T from 'three'
import {Vector3 as V} from 'three'
import {active as system,ids,bodies,center,basis,levels,arrivalLevel,ephemerisLabel,type Level} from './system.ts'
import {light,levelFor,type Orbit,type Trip} from './navigation.ts'
import {Flight} from './flight.ts'
import {clock,duration,km,short,speed,arrival} from './format.ts'
import {rings} from './world.ts'
import './map.css'
import './mobileChart.css'
import {cameraPath,silentPath,soundPath} from './mobileDeck.ts'
import type {AudioState} from './sound.ts'
import {mobileChart,orbitIcon,passIcon,speedIcon,drawGlobe,bindPinch} from './mobileChart.ts'
import {wormholeChart,type Links} from './wormholes/chart.ts'
import type {Stop} from './wormholes/course.ts'
import {PRIMARY_MAP_GL,FALLBACK_MAP_GL,createWebGL2} from './webgl.ts'

const category={
  'star':'Star','black-hole':'Black hole','gas-giant':'Gas giant','ice-giant':'Ice giant',
  rocky:'Rocky planet',dwarf:'Dwarf planet',asteroid:'Asteroid',moon:'Moon',comet:'Comet'
}
const capital=(s:string)=>s.charAt(0).toUpperCase()+s.slice(1)
function reading(distance:number){
  if(system.solar||distance>=10)return km(distance)
  return distance<1?Math.round(distance*1000)+' m':Number(distance.toFixed(2))+' km'
}
const precise=new Intl.NumberFormat('en-US',{maximumFractionDigits:2})
function heightText(i:number,level:Level){
  const heights=bodies[i].heights
  const value=heights[level]
  if(system.solar||value<1)return reading(value)
  if(Math.min(heights.standard-heights.low,heights.high-heights.standard)<1)return precise.format(value)+' km'
  return value>=1e8?short(value):reading(value)
}
function identity(i:number){
  const b=bodies[i],s=b.source
  const kind=b.type==='moon'&&b.parent!==undefined?'Moon of '+bodies[b.parent].name:category[b.type]
  const orbit=b.period&&(s?.properties?.orbit??s?.provenance)
  const provenance=orbit?orbit+' orbit':s?.provenance
  const name=kind+(provenance?' · '+provenance:'')
  const host=b.parent!==undefined?'Orbiting '+bodies[b.parent].name:b.barycentric?'Binary barycentre':system.name
  const properties=Object.entries(s?.properties??{}).map(([key,value])=>capital(key)+' · '+value)
  return {name,description:[name,host,...properties,b.id].join('\n')}
}
const connect=(points:V[],color:T.ColorRepresentation,opacity:number)=>{
  const material=new T.LineBasicMaterial({color,opacity,transparent:true,depthWrite:false})
  return new T.Line(new T.BufferGeometry().setFromPoints(points),material)
}
const html=`
<div id="chart" class="instrument" hidden aria-label="Navigation" role="dialog" aria-modal="true">
  <div class="stud tl"></div><div class="stud tr"></div><div class="stud bl"></div><div class="stud br"></div>
  <div class="glass">
    <header>
      <div class="instrument-name"><img src="/insignia.svg" width="30" height="30" alt=""><span><span id="systemTitle">Navigation</span><small id="classification" hidden></small></span></div>
      <div class="modes">
        <button id="pair"><span>Local</span></button><button id="system">System</button>
        <button id="wormholes" hidden aria-controls="wormhole-chart" aria-expanded="false" aria-keyshortcuts="W" title="Search wormholes · W"><span>Wormholes</span></button>
      </div>
      <button id="locate" title="Center on ship" aria-label="Center on ship"><svg viewBox="0 0 22 22" width="19" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="11" cy="11" r="6.8"/><path d="M11 0v6m0 10v6M0 11h6m10 0h6"/></svg><span>Center on ship</span></button>
      <button id="face" type="button" hidden><svg viewBox="0 0 26 20" width="24" fill="none" stroke="currentColor" stroke-width="1.45" aria-hidden="true"><path d="M1 10Q13-5 25 10Q13 25 1 10Z"/><circle cx="13" cy="10" r="4.1"/></svg><span><span id="faceName"></span><small id="faceHint"></small></span></button>
      <button id="activeFlight" title="Show active flight" aria-label="Show active flight" hidden>
        <svg viewBox="0 0 26 20" width="25" height="20" fill="none" stroke="currentColor" stroke-width="1.45" aria-hidden="true"><circle cx="4" cy="15" r="2.5"/><path d="M6 14C12 14 11 4 18 4h1.5"/><circle cx="22" cy="4" r="2.5"/></svg>
        <span><span id="activeName"></span><small id="activeETA"></small></span>
      </button>
      <span id="boardtime"><span id="shipUtc"></span><small id="orbitData"></small></span><button class="dismiss" aria-label="Close map" title="Close  ·  Esc">×</button>
    </header>
    <div class="plot">
      <div class="sky" tabindex="-1" role="application" aria-label="Three dimensional orbit chart">
        <canvas id="orrery"></canvas>
        <canvas id="ink"></canvas><div id="labels"></div>
        <div id="pin"><span></span>Ship</div>
        <div id="intercept" hidden></div>
        <div id="ringHint" hidden>
          <svg aria-hidden="true" viewBox="0 0 20 16" width="20" height="16" fill="currentColor"><path d="M5 0h5L5 16H0z"/><path d="M12 0h3l-5 16H7z" opacity=".72"/><path d="M17 0h2l-5 16h-2z" opacity=".5"/></svg>
          <span>Saturn Run<small>Play in Saturn orbit</small></span>
        </div>
        <div class="map-tools"><button id="fitRoute" title="Fit route · R" aria-label="Fit route"><svg viewBox="0 0 20 20" width="19" fill="none" stroke="currentColor" stroke-width="1.45"><path d="M2 7V2h5m6 16h5v-5M4 15l12-10"/><circle cx="4" cy="15.5" r="2" fill="#09121a"/><circle cx="16" cy="4.5" r="2" fill="#09121a"/></svg></button><button id="zoomIn" title="Zoom in">+</button><button id="zoomOut" title="Zoom out">−</button></div>
        <div class="map-note">Schematic scale <i></i> <span id="plotGuide">Drag to orbit</span><i></i> <span id="plotHelp">Scroll to zoom</span></div>
        <div class="handset flight-keys">
          <button id="exteriorView" aria-label="Switch to exterior view"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="${cameraPath}"/></svg></button>
          <button id="chartSound" aria-label="Enable sound"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="${silentPath}"/></svg></button>
        </div>
        <div class="handset gestures" aria-hidden="true">Drag to orbit <i></i> Pinch to zoom</div>
      </div>
      <div class="plan">
        <div class="route-summary">
        <div class="kicker">Flight plan</div>
        <h1 id="target"></h1>
        <div id="bodyFacts" hidden></div>
        <div id="distance"></div>
        <div class="handset orbit-time">Time to orbit <strong id="mobileTime"></strong></div>
        <button type="button" class="handset" id="details" aria-controls="timing">Details <span aria-hidden="true">›</span></button>
        </div>
        <div class="rule"></div>
        <button type="button" class="handset route-control" id="editSpeed" aria-controls="timing">${speedIcon}Speed ceiling<span id="speedValue"></span></button>
        <div id="timing">
        <div class="handset" id="timingTitle"></div>
        <label for="limit">Speed ceiling <output id="percent"></output></label>
        <input type="range" value="1000" min="0" max="1000" step="1" id="limit" aria-label="Speed ceiling">
        <div class="presets"><button data-pct="1">1%</button><button data-pct="10">10%</button><button data-pct="50">50%</button><button data-pct="100">100%</button></div>
        <div class="metrics"><div><span id="speedName">Peak speed</span> <span id="peak"></span></div><div>Time to orbit <span id="duration"></span></div>
        <div>Arrival <span id="eta"></span></div></div>
        <div class="profile"><div id="profileCaption">Speed profile</div><canvas id="profile" tabindex="0" role="slider" aria-label="Inspect speed over the proposed flight" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"></canvas></div>
        </div>
        <label for="level" id="orbitinfo" class="route-control">${orbitIcon}Orbit
          <span class="handset" id="orbitValue"></span>
          <select id="level" aria-label="Arrival orbit altitude">
            <option value="low">Low</option>
            <option value="standard">Standard</option>
            <option value="high">High</option>
          </select>
        </label>
        <label for="pass" id="passinfo" class="route-control">${passIcon}Pass
          <span class="handset" id="passValue"></span>
          <select id="pass" aria-label="Arrival pass" title="Choose a view for orbital insertion"></select>
        </label>
        <div id="planhint"></div>
        <button type="button" class="handset" id="doneTiming">Done</button>
        <div class="plan-actions">
          <button id="engage"><span id="commitLabel">Fly at light speed</span> <svg width="20" height="14" viewBox="0 0 20 14" stroke="currentColor" stroke-width="1.5" fill="none" aria-hidden="true"><path d="M0 7h19m-6-6 6 6-6 6"/></svg></button>
          <button id="engageWormhole"><span id="wormholeLabel">Jump via wormhole</span> <svg width="20" height="16" viewBox="0 0 24 20" stroke="currentColor" stroke-width="1.5" fill="none" aria-hidden="true"><ellipse cx="15" cy="10" rx="5.5" ry="8.5"/><path d="M1 10h14m-4-4 4 4-4 4"/></svg></button>
        </div>
      </div>
    </div>
    <nav id="index" aria-label="Destinations"></nav>
  </div>
</div>`

// The chart is an avionics display. Nothing in the flight model ever uses its
// exaggerated body sizes or compressed drawing coordinates.
export function navigation(f:Flight,textures:T.Texture[],onClose:(engaged:boolean,origin?:Orbit)=>void,sound:(kind?:'select'|'adjust')=>void,face:(i:number)=>void,
  controls:{exterior:()=>void,toggleSound:()=>void,audio:()=>AudioState},links?:Links,reuse?:T.WebGLRenderer,
  onWormhole?:(stop:Stop,signal:AbortSignal)=>Promise<void>){
  const order=system.order,depth=ids.map(()=>0)
  for(const i of order){
    const host=bodies[i].parent
    if(host!==undefined)depth[i]=depth[host]+1
    else if(bodies[i].barycentric&&!system.binary?.includes(i))depth[i]=1
  }
  const primaryFirst=order.slice().sort((a,b)=>depth[a]-depth[b])
  document.body.insertAdjacentHTML('beforeend',html)
  const el=document.querySelector<HTMLElement>('#chart')!
  const get=<E extends HTMLElement=HTMLElement>(name:string)=>el.querySelector<E>(name)!
  const write=(name:string,s:string)=>{const node=get(name);if(node.textContent!==s)node.textContent=s}
  if(reuse)get('#orrery').replaceWith(reuse.domElement)
  const canvas=get<HTMLCanvasElement>('#orrery'),stage=get('.sky')
  const bar=get('#index')
  const rail=document.createElement('div')
  rail.className='rail'
  const picker=document.createElement('select')
  const catalog=document.createElement('label')
  const classification=capital(system.classification)
  get('.instrument-name').title=system.name+' · '+classification
  if(system.solar)write('#pair span',bodies[system.home].name+' & '+bodies[moon].name)
  else{
    el.classList.add('custom')
    write('#systemTitle',system.name)
    write('#classification',classification+' · Navigation')
    get('#classification').hidden=false
    get('#bodyFacts').hidden=false
  }
  picker.id='catalog'
  picker.setAttribute('aria-label','All destinations')
  picker.onchange=()=>select(Number(picker.value))
  catalog.className='catalog';catalog.hidden=true
  catalog.append('All '+order.length,picker)
  bar.append(catalog,rail)
  const compact=matchMedia(mobileChart)
  let editing=false,previousControl:HTMLElement|undefined
  function timing(show:boolean,focus=false){
    editing=show
    el.classList.toggle('editing',show)
    for(const id of ['#editSpeed','#details'])get(id).setAttribute('aria-expanded',String(show))
    if(show){
      get('#timing').scrollTop=0
      if(focus)get('#limit').focus({preventScroll:true})
    }
  }
  for(const id of ['#details','#editSpeed'])get(id).onclick=e=>{
    sound();previousControl=get(id);timing(true,!e.detail)
  }
  function done(focus=true){
    sound();timing(false);if(focus)previousControl?.focus({preventScroll:true})
  }
  get('#doneTiming').onclick=e=>done(!e.detail)
  function layoutMode(){
    el.classList.toggle('mobile',compact.matches)
    if(!compact.matches)timing(false)
    catalog.hidden=!compact.matches
    w=0
  }
  // WebKit on macOS may leave the document body focused when a button
  // is clicked. Give navigation keys a deliberate owner across engines.
  el.addEventListener('click',e=>{
    const button=e.target instanceof Element?e.target.closest('button'):null
    if(button&&!button.disabled&&(!compact.matches||!e.detail))button.focus({preventScroll:true})
  },true)
  const profile=profileDisplay(get<HTMLCanvasElement>('#profile'),get('#profileCaption'))
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  const renderer=reuse??(()=>{
    const gl=createWebGL2(canvas,PRIMARY_MAP_GL,FALLBACK_MAP_GL)
    if(!gl.context)throw Error('Error creating WebGL context.')
    return new T.WebGLRenderer({
      canvas,
      context:gl.context,
      alpha:true,
      antialias:gl.attrs?.antialias??true,
      powerPreference:gl.attrs?.powerPreference??'high-performance'
    })
  })()
  const linksPage=links&&wormholeChart(el,links,renderer,()=>close(),sound)
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(36,1,.01,1100)
  const miniatures=new T.Group(),orbits=new T.Group()
  scene.add(miniatures,orbits)
  const globe=new T.SphereGeometry(1,64,40)
  const labels=get('#labels'),ink=chartInk(get<HTMLCanvasElement>('#ink'))
  const labelList:HTMLButtonElement[]=[],indexList:HTMLButtonElement[]=[]
  const skyLayer=system.solar?atlasTexture(new T.TextureLoader().load('/maps/clouds.jpg')):undefined
  const worlds=ids.map(i=>{
    const map=atlasTexture(textures[i])
    const mesh=miniature(i,map.texture,globe,skyLayer?.texture??map.texture)
    if(system.solar&&bodies[i].rings){const r=rings();r.rotation.set(-Math.PI/2,0,0);mesh.add(r)}
    const orient=chartRings(i,mesh)
    const group=new T.Group();group.add(mesh);miniatures.add(group)
    return {group,map,mesh,orient,highlight:0}
  })
  for(const i of order){
    const body=bodies[i],info=identity(i)
    const button=document.createElement('button'),dot=document.createElement('span')
    button.className='destination'
    dot.style.setProperty('--planet',body.color)
    if(atlas){
      const name=document.createElement('span')
      name.textContent=body.name
      button.setAttribute('aria-label',body.name)
      button.append(dot,name)
    }else button.append(dot,body.name)
    button.dataset.body=String(i)
    button.dataset.id=body.id
    button.title=body.name+'\n'+info.description
    button.onclick=()=>select(i)
    rail.append(button);indexList[i]=button
    const host=atlas&&body.parent!==undefined?' · '+bodies[body.parent].name:''
    picker.add(new Option(body.name+host,String(i)))
    const label=document.createElement('button')
    label.className='label'
    label.textContent=body.name
    label.title=button.title
    label.setAttribute('aria-label','Focus '+body.name)
    label.onclick=()=>select(i)
    labels.append(label);labelList[i]=label
  }
  const orbitLine=connect([],0xefb671,.68),future=connect([],courseColors.ahead,1)
  const approach=new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial({color:courseColors.ahead,transparent:true,opacity:0,depthWrite:false}))
  let approachPlan:typeof course
  approach.visible=false
  const past=connect([],courseColors.flown,1)
  past.visible=false
  const ship=new T.Mesh(new T.SphereGeometry(.013,16,10),new T.MeshBasicMaterial({color:0xffc786,depthTest:false}))
  ship.renderOrder=5
  scene.add(future,past,ship,orbitLine,approach)
  const dots=new T.BufferGeometry()
  let seed=84
  const random=()=> (seed=seed*16807%2147483647)/2147483647
  dots.setFromPoints(Array.from({length:4900},()=>new V().setFromSphericalCoords(320,Math.acos(random()*2-1),random()*Math.PI*2)))
  scene.add(new T.Points(dots,new T.PointsMaterial({size:1.25,color:0x668399,opacity:.52,transparent:true,sizeAttenuation:false})))
  let local=system.solar,selected=system.home,limit=light,preview:Trip|null=null,last=-Infinity,focused:number|null=null
  let vicinity=atlas?.nearby(selected)
  const lens=()=>local?vicinity:atlas?.system
  const scope=():Scope=>lens()??local
  const member=(i:number)=>vicinity?vicinity.included.has(i):i===system.home||i===moon
  const near=()=>vicinity?vicinity.near(f.position,f.t):f.position.length()<700000
  let az=0,tilt=.99,distance=4,goalDistance=4,w=0,h=0,lastDraw=0,initialized=false
  layoutMode()
  compact.addEventListener('change',layoutMode)
  const focus=new V(),aim=new V()
  let extent=0,fade=1,yawSpeed=0,tiltSpeed=0
  let flight:{start:number,span:number,extent:number,az:number,turn:number,tilt:number,goalTilt:number,aim:T.Vector3,distance:number,rotate:boolean}|null=null
  let follow=false,zoomTo=.35,overview=false
  let course:ReturnType<typeof chartCourse>|undefined
  let committed:typeof course
  let observed:Trip|null=null
  let jumpAbort:AbortController|undefined,jumping=false
  function abortJump(){
    jumpAbort?.abort()
    jumpAbort=undefined
    jumping=false
  }
  const activeButton=get<HTMLButtonElement>('#activeFlight')
  activeButton.onclick=()=>{
    const plan=f.trip
    if(!plan)return
    sound()
    selected=plan.body;displayed=-1
    limit=plan.limit
    slider.value=String(Math.round((Math.log10(limit/light)+3)*1000/3))
    frame(fitsPair(plan)&&f.position.length()<700000)
    fitRoute()
  }
  const faceButton=get<HTMLButtonElement>('#face')
  let bearings=bodies.map(b=>b.name)
  faceButton.onclick=()=>{
    if(!f.anchor)return
    sound();close();face(selected)
  }
  function updateFace(){
    faceButton.hidden=!f.anchor
    if(!f.anchor)return
    const blocked=blockedBy(f.position,selected,f.t)
    const label='Face '+bodies[selected].name
    const hint=blocked===undefined?'Keep orbit':'Behind '+bearings[blocked]
    write('#faceName','Face '+bearings[selected]);write('#faceHint',hint)
    faceButton.setAttribute('aria-label',label+' · '+(blocked===undefined?'Keep orbit':'Behind '+bodies[blocked].name))
    const title=label+' without leaving '+bodies[f.anchor.body].name+' orbit. R resumes your orbital attitude.'
    if(faceButton.title!==title)faceButton.title=title
  }
  const slider=get<HTMLInputElement>('#limit')
  const insertion=get<HTMLSelectElement>('#level')
  const overflight=get<HTMLSelectElement>('#pass')
  const chosen=()=>overflight.value||undefined
  overflight.onchange=()=>{sound();refresh()}
  const levelNames=['Low','Standard','High']
  let displayed=-1
  insertion.onchange=()=>{sound();refresh()}
  function band(){return insertion.value as Level}
  function convert(pos:V,t=f.t){return chartSpace(pos,t,scope())}
  function refresh(){
    last=f.t;updateFace()
    observed=f.trip
    activeButton.hidden=!observed
    if(observed){
      write('#activeName',bearings[observed.body]+' route')
      write('#activeETA',duration(f.remaining)+' left')
      activeButton.title='Show active flight to '+bodies[observed.body].name
      if(atlas)activeButton.setAttribute('aria-label',activeButton.title)
    }
    const body=bodies[selected]
    if(displayed!==selected){
      displayed=selected
      for(const [index,label] of levels.entries()){
        insertion.options[index].textContent=levelNames[index]+'   ·   '+heightText(selected,label)
      }
      insertion.value=f.trip?.body===selected?levelFor(f.trip.destination):arrivalLevel(selected)
      overflight.replaceChildren(new Option('Automatic',''),...passes[selected].map(p=>new Option(p.name,p.id)))
      overflight.value=f.trip?.body===selected?f.trip.destination.pass??'':''
      get('#passinfo').hidden=passes[selected].length===0
      if(atlas){
        const info=identity(selected)
        const nearby=atlas.nearby(selected)
        const title=nearby.members.length>1?' and satellites':''
        get('#pair').title='Frame '+bodies[nearby.focus!].name+title+' · L'
        write('#bodyFacts',info.name)
        get('#bodyFacts').title=info.description
        get('#target').title=body.name+'\n'+info.description
        get('#target').classList.toggle('lengthy',body.name.length>10)
        get('#target').classList.toggle('extended',body.name.length>18)
      }
    }
    const site=passFor(selected,chosen())
    overflight.title=site?site.name+(site.region?' · '+coordinates(site.region):''):'Choose a view for orbital insertion'
    insertion.title=capital(band())+' · '+heightText(selected,band())+(body.type==='black-hole'?' above the event horizon':'')
    const active=currentRoute(f.trip,selected,limit,band(),chosen())
    preview=active??f.plan(selected,limit,band(),chosen())
    const p=preview
    profile.select(p,active?f.t:undefined)
    activeButton.classList.toggle('active',!!active)
    write('#speedName',active?'Current speed':'Peak speed')
    write('#target',body.name)
    get('#ringHint').hidden=!system.solar||body.id!=='sol.saturn'
    write('#distance',reading(f.position.distanceTo(center(selected,f.t)))+' away')
    const pct=limit/light*100
    write('#percent',Number(pct.toFixed(pct<5?2:1))+'% c')
    const speedText=get('#percent').textContent!
    write('#commitLabel',active?'Back to cockpit':pct>=99.95?'Fly at light speed':'Fly at '+speedText)
    write('#wormholeLabel','Jump via wormhole')
    const sameOrbit=!chosen()&&f.anchor?.body===selected&&Math.abs(body.radius+body.heights[band()]-f.anchor.radius)<.01
    const canWormhole=!!onWormhole&&!sameOrbit&&f.phase!=='Safety brake'
    write('#peak',active?speed(f.velocity.length()):p.valid?speed(p.peak):'—')
    write('#duration',active?duration(f.remaining):p.valid?duration(p.total):'—')
    write('#mobileTime',get('#duration').textContent!)
    write('#speedValue',get('#percent').textContent!)
    write('#orbitValue',insertion.selectedOptions[0].textContent!)
    get('#orbitValue').classList.toggle('wide',insertion.selectedOptions[0].textContent!.replace(/ +/g,' ').length>18)
    write('#passValue',overflight.selectedOptions[0].textContent!)
    write('#timingTitle',body.name+(atlas?' · '+get('#bodyFacts').textContent:''))
    el.classList.toggle('invalid',!p.valid)
    el.classList.toggle('replacing',!!f.trip&&!active)
    const eta=p.destination.start
    const stamp=p.valid?arrival(f.t,eta):'—'
    write('#eta',stamp)
    get('#eta').classList.toggle('tomorrow',stamp.includes('·'))
    const change=f.anchor?.body===selected
    const hint=active?'Adjust the plan to change course':p.destination.pass?passFrame(selected,p.destination.pass,eta,p.destination.radius,f.weatherT).hint:
      body.type==='black-hole'?'Altitude above the event horizon':
      f.trip?'Engaging replaces your active route':change?'Transfer within your orbital plane':
      body.id==='sol.bennu'?'Asteroid · Height above mean radius':
      system.solar&&selected===moon&&band()==='low'?'Low pass over the lunar terrain':body.rings?'Arrival outside the main rings':
      band()==='high'?'Wide view of '+body.name:
      p.peak<limit*.99?'Braking limits peak speed on this leg':'Includes braking and orbit entry'
    const invalid=change&&p.reason.startsWith('Already')?passes[selected].length?'Select another orbit or pass':'Select another orbit':p.reason
    write('#planhint',p.valid?hint+(atlas&&site?.region?' · '+coordinates(site.region):''):invalid)
    write('.kicker',active?'Autopilot  ·  '+f.phase:f.trip?'Replace active route':system.solar&&site?.id==='earthrise'?'Earthrise':'Flight plan')
    get<HTMLButtonElement>('#engage').disabled=jumping||!p.valid
    const wb=get<HTMLButtonElement>('#engageWormhole')
    wb.hidden=!onWormhole
    wb.disabled=jumping||!canWormhole
    if(!course||course.route!==p||course.local!==scope())course=chartCourse(p,scope())
    if(atlas&&!local&&observed&&!active){
      if(committed?.route!==observed)committed=chartCourse(observed,atlas.system)
    }else committed=undefined
    if(!active){
      past.visible=false
      replace(future,course.path)
    }
    get<HTMLButtonElement>('#fitRoute').disabled=!p.valid
    if(!p.valid)overview=false
    get('#fitRoute').classList.toggle('active',overview)
    slider.style.setProperty('--value',String(+slider.value/10)+'%')
    slider.setAttribute('aria-valuetext',pct.toFixed(2)+' percent light speed')
    for(const b of el.querySelectorAll<HTMLButtonElement>('.presets button'))b.classList.toggle('active',Math.abs(+b.dataset.pct!-pct)<.05)
  }
  function replace(line:T.Line,points:V[]){
    line.visible=points.length>1
    if(line.visible){
      if(line.geometry.attributes.position?.count===points.length){
        line.geometry.setFromPoints(points)
        line.geometry.computeBoundingSphere()
      }else{
        line.geometry.dispose()
        line.geometry=new T.BufferGeometry().setFromPoints(points)
      }
    }
  }
  function paths(){
    for(const line of [...orbits.children] as T.Line<T.BufferGeometry,T.Material>[]){line.geometry.dispose();line.material.dispose()}
    orbits.clear()
    const current=lens()
    if(current){
      for(const belt of chartBelts(current))orbits.add(belt)
      for(const track of current.tracks){
        const line=connect(track.points,0x7b9bb1,.42)
        line.userData=track
        orbits.add(line)
      }
      return
    }
    const origin=center(local?system.home:system.root,f.t)
    for(const i of (local?[moon]:order.filter(i=>i!==moon&&i!==system.root))){
      const path=system.orbitPath(i,f.t,240).map(point=>{
        point.sub(origin)
        return point.setLength((local?localR:scaleR)(point.length()))
      })
      orbits.add(connect(path,0x7b9bb1,local?.58:.42))
    }
  }
  function defaultDistance(){
    const current=lens()
    if(current)return current.distance(f.t,az,tilt,stage.clientWidth,stage.clientHeight)
    return local?fit(.75,2.08):fit(2.19,2.5)
  }
  function frame(pair:boolean,reset=false){
    local=pair;focused=null;follow=false;overview=false
    if(pair&&atlas)vicinity=atlas.nearby(selected)
    const current=lens()
    const prevAz=az,prevTilt=tilt
    yawSpeed=tiltSpeed=0
    down=null
    if(current){
      const view=current.framing(f.t)
      az=view.az;tilt=view.tilt;aim.setScalar(0)
    }else if(pair){
      const m=center(moon,f.t)
      az=Math.atan2(-m.z,m.x)
      tilt=1.04
      aim.copy(convert(m)).multiplyScalar(.5)
    }else{
      az=.47;tilt=1.046;aim.set(0,-.164,0)
    }
    goalDistance=defaultDistance()
    get('#pair').setAttribute('aria-pressed',String(local))
    get('#system').setAttribute('aria-pressed',String(!local))
    get('#pair').classList.toggle('active',local)
    get('#system').classList.toggle('active',!local)
    const goal=local?0:1
    if(reset||reduced.matches){
      focus.copy(aim);distance=goalDistance;extent=goal;flight=null;fade=1
    }else{
      const delta=az-prevAz
      flight={start:performance.now(),span:460+320*Math.abs(extent-goal),
        extent,az:prevAz,turn:Math.atan2(Math.sin(delta),Math.cos(delta)),tilt:prevTilt,goalTilt:tilt,
        aim:focus.clone(),distance,rotate:true}
      az=prevAz;tilt=prevTilt
    }
    paths()
    if(local&&!member(selected))selected=f.nearest===moon?system.home:moon
    updateSelection()
    refresh()
  }
  function fit(height:number,width:number){
    return Math.max(height,width/Math.max(.5,stage.clientWidth/stage.clientHeight))/(2*Math.tan(Math.PI/10))
  }
  function updateSelection(){
    for(const i of ids){
      for(const node of [labelList[i],indexList[i]]){
        node.classList.toggle('active',selected===i)
        node.setAttribute('aria-pressed',String(selected===i))
      }
    }
    picker.value=String(selected)
    if(atlas||compact.matches)reveal()
  }
  function reveal(){
    const button=indexList[selected]
    if(compact.matches){
      rail.scrollLeft=button.offsetLeft+(button.offsetWidth-rail.clientWidth)/2
      return
    }
    if(button.offsetLeft<rail.scrollLeft)rail.scrollLeft=button.offsetLeft
    if(button.offsetLeft+button.offsetWidth>rail.scrollLeft+rail.clientWidth)
      rail.scrollLeft=button.offsetLeft+button.offsetWidth-rail.clientWidth
  }
  function select(i:number){
    abortJump()
    metrics.target(system.solar?bodies[i].name:undefined)
    sound('select')
    if(local&&!member(i))frame(false)
    if(system.solar&&!local&&i===moon&&selected===moon)frame(true)
    const close=focused===i
    selected=i;follow=false;overview=false;focused=i
    stage.focus({preventScroll:true})
    zoomTo=close?1:local?.79:.35
    const current=lens()
    if(current){
      const r=current.rim[i]
      const inspect=fit(4.8*r,5.6*r)
      goalDistance=close?inspect:Math.max(1.06*inspect,.79*defaultDistance())
    }else{
      const inspect=local?fit(.51,.73):Math.max(.48,fit(.52,.72)*Math.min(1,symbol(i,false)/.05))
      goalDistance=close?inspect:local?fit(.884,1.68):fit(1.75,2.15)
    }
    updateSelection();refresh()
  }
  function suggestion(){
    const i=f.nearest
    if(system.solar)return i===system.home?moon:i===moon?system.home:i
    return order.find(j=>bodies[j].parent===i)??bodies[i].parent??order.find(j=>j!==i)??i
  }
  function open(target?:number,pct?:number,altitude?:Level,turn=false,pass?:string){
    abortJump()
    clearTimeout(dismissTimer)
    linksPage?.hide()
    get('#wormholes').toggleAttribute('data-open',!!links?.current())
    timing(false)
    el.hidden=false
    el.classList.remove('departing')
    void el.offsetWidth
    el.classList.add('expanded')
    displayed=-1
    selected=target??f.trip?.body??suggestion()
    if(pct!==undefined)limit=T.MathUtils.clamp(pct,.1,100)*light/100
    else if(f.trip)limit=f.trip.limit
    slider.value=String(Math.round((Math.log10(limit/light)+3)*1000/3))
    frame(system.solar&&member(selected)&&member(f.nearest)&&f.position.length()<805000,true)
    if(target!==undefined&&(!system.solar||!member(target))){focused=target;zoomTo=.35}
    if(target===undefined&&altitude===undefined&&ids.length===1&&f.anchor&&band()===levelFor(f.anchor))
      altitude=band()==='high'?'low':'high'
    if(altitude!==undefined)insertion.value=altitude
    if(altitude!==undefined||pass)overflight.value=passFor(selected,pass)?.id??''
    if(pass||altitude!==undefined)refresh()
    if(turn&&f.anchor)faceButton.focus({preventScroll:true})
    else stage.focus({preventScroll:true})
  }
  let dismissTimer=0
  function close(engaged=false,origin?:Orbit,departing=engaged){
    if(!departing)abortJump()
    linksPage?.hide()
    down=null
    pinch.reset()
    el.classList.toggle('departing',departing&&!reduced.matches)
    el.classList.remove('expanded')
    if(document.activeElement instanceof HTMLElement)document.activeElement.blur()
    clearTimeout(dismissTimer)
    dismissTimer=window.setTimeout(()=>{if(!isOpen())el.hidden=true},departing?520:255)
    onClose(engaged,origin)
  }
  const isOpen=()=>el.classList.contains('expanded')
  function engage(){
    // Returning to the cockpit with no edits never re-engages, restarts
    // the braking announcement, or retargets the arrival point.
    if(preview&&preview===f.trip){sound();close();return}
    if(observed!==f.trip){refresh();return}
    const origin=f.anchor
    if(!preview?.valid||!f.engage(f.plan(selected,limit,band(),chosen()))){refresh();return}
    if(observed)metrics.cancel('replan')
    sound();close(true,origin??undefined)
  }
  function centerShip(){
    if(local&&!near())frame(false)
    follow=true;focused=null;overview=false
    get('#fitRoute').classList.remove('active')
    const current=lens()
    goalDistance=current?fit(.57,.78):local?fit(.6,.82):fit(.5,.85)
  }
  get('#engage').onclick=engage
  get('#engageWormhole').onclick=async()=>{
    if(jumping||!onWormhole)return
    abortJump()
    const controller=jumpAbort=new AbortController()
    jumping=true
    get<HTMLButtonElement>('#engage').disabled=true
    get<HTMLButtonElement>('#engageWormhole').disabled=true
    sound()
    write('#planhint','Opening wormhole to '+bodies[selected].name+'…')
    try{
      await onWormhole({id:bodies[selected].id,level:band(),pass:chosen()},controller.signal)
      if(controller.signal.aborted)return
      jumping=false;jumpAbort=undefined
      close(false,undefined,true)
    }catch(e){
      if(controller.signal.aborted)return
      jumping=false;jumpAbort=undefined
      el.classList.add('invalid')
      write('#planhint',e instanceof Error?e.message:'Wormhole unavailable')
      get<HTMLButtonElement>('#engage').disabled=!preview?.valid
      get<HTMLButtonElement>('#engageWormhole').disabled=false
    }
  }
  get('#wormholes').addEventListener('click',()=>timing(false))
  get('#system').onclick=()=>{linksPage?.hide();sound();frame(false)}
  get('#pair').onclick=()=>{linksPage?.hide();sound();frame(true)}
  get('#locate').onclick=centerShip
  get('.dismiss').onclick=()=>close()
  get('#exteriorView').onclick=()=>{close();controls.exterior()}
  const speaker=get('#chartSound')
  speaker.onclick=controls.toggleSound
  function displaySound(){
    const state=controls.audio()
    if(speaker.dataset.state===state)return
    const on=state==='playing'
    speaker.dataset.state=state
    speaker.setAttribute('aria-label',on?'Mute sound':state==='failed'?'Retry sound':'Enable sound')
    speaker.querySelector('path')!.setAttribute('d',on?soundPath:silentPath)
  }
  function fitRoute(fromKey=true){
    if(!preview?.valid)return
    if(local&&(!near()||(vicinity?!vicinity.near(new V().fromArray(preview.legs[0].from),preview.start):!fitsPair(preview))))frame(false)
    follow=false;focused=null;overview=true
    yawSpeed=tiltSpeed=0
    get('#fitRoute').classList.add('active')
    if(fromKey)stage.focus({preventScroll:true})
  }
  get('#fitRoute').onclick=()=>{sound();fitRoute(false)}
  function zoom(k:number){
    overview=false;get('#fitRoute').classList.remove('active')
    const current=lens()
    const min=current?Math.min(.48,Math.max(.03,current.rim[selected]*3.2)):.48
    goalDistance=T.MathUtils.clamp(goalDistance*k,min,Math.max(12,goalDistance))
  }
  get('#zoomIn').setAttribute('aria-label','Zoom in')
  get('#zoomOut').setAttribute('aria-label','Zoom out')
  get('#zoomIn').onclick=()=>{sound('adjust');zoom(.74)}
  get('#zoomOut').onclick=()=>{sound('adjust');zoom(1.35)}
  slider.oninput=()=>{sound('adjust');limit=light*10**((Number(slider.value)/1000-1)*3);refresh()}
  for(const b of el.querySelectorAll<HTMLButtonElement>('.presets button'))b.onclick=()=>{
    sound('adjust');limit=light*(+b.dataset.pct!)/100;slider.value=String((1+Math.log10(limit/light)/3)*1000);refresh()
  }
  stage.addEventListener('wheel',e=>{e.preventDefault();zoom(Math.exp(T.MathUtils.clamp(e.deltaY*.0013,-.4,.4)))},{passive:false})
  let down:{x:number,y:number,az:number,tilt:number,id:number,moved:boolean,time:number}|null=null
  const pinch=bindPinch(stage,zoom,()=>{
    down=null;yawSpeed=tiltSpeed=0;highlight()
  })
  let hover:number|undefined
  const ray=new T.Raycaster(),ndc=new T.Vector2()
  const ringed=atlas?ids.filter(i=>bodies[i].rings||bodies[i].source?.disk):[]
  const places=ids.map(()=>({x:0,y:0,r:0,z:0,visible:false}))
  const sites:{x:number,y:number,id:string,body:number,title:string}[]=[]
  let hoverSite:string|undefined
  function siteAt(e:PointerEvent){
    if(!sites.length)return
    const rect=canvas.getBoundingClientRect()
    const x=(e.clientX-rect.left)*w/rect.width,y=(e.clientY-rect.top)*h/rect.height
    return sites.filter(p=>p.body===selected&&Math.hypot(x-p.x,y-p.y)<10)
      .sort((p,q)=>Math.hypot(x-p.x,y-p.y)-Math.hypot(x-q.x,y-q.y))[0]
  }
  function pick(e:PointerEvent){
    const rect=canvas.getBoundingClientRect()
    const x=(e.clientX-rect.left)*w/rect.width,y=(e.clientY-rect.top)*h/rect.height
    const d=(i:number)=>Math.hypot(x-places[i].x,y-places[i].y)
    const candidates=ids.filter(i=>places[i].visible&&d(i)<Math.max(e.pointerType==='touch'?22:16,places[i].r+6))
    // A visible surface wins over another small world's padded tap target.
    const direct=candidates.filter(i=>d(i)<=places[i].r)
    if(!direct.length){
      for(const i of ringed){
        if(!places[i].visible||d(i)>places[i].r*breadth(bodies[i])+5)continue
        ray.setFromCamera(ndc.set(2*x/w-1,1-2*y/h),camera)
        if(ray.intersectObject(worlds[i].mesh,true).length)return i
      }
    }
    return direct.length?direct.sort((a,b)=>places[a].z-places[b].z)[0]:
      candidates.sort((a,b)=>d(a)-d(b))[0]
  }
  function highlight(i?:number,site?:typeof sites[number]){
    hover=i
    hoverSite=site?.id
    canvas.title=site?.title??''
    canvas.style.cursor=down?'grabbing':i===undefined&&!site?'grab':'pointer'
  }
  canvas.oncontextmenu=e=>e.preventDefault()
  canvas.onpointerdown=e=>{
    if(down)return
    yawSpeed=tiltSpeed=0
    if(flight)flight.rotate=false
    down={x:e.clientX,y:e.clientY,az,tilt,id:e.pointerId,moved:false,time:e.timeStamp}
    highlight()
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove=e=>{
    if(!down){highlight(pick(e),siteAt(e));return}
    if(down.id!==e.pointerId)return
    down.moved||=Math.hypot(e.clientX-down.x,e.clientY-down.y)>=5
    if(!down.moved)return
    const a=down.az-(e.clientX-down.x)*.006
    const b=T.MathUtils.clamp(down.tilt+(e.clientY-down.y)*.005,-1.55,1.55)
    const step=Math.max(.012,(e.timeStamp-down.time)/1000)
    yawSpeed=T.MathUtils.clamp((a-az)/step,-1.6,1.6)
    tiltSpeed=T.MathUtils.clamp((b-tilt)/step,-1.2,1.2)
    az=a;tilt=b;down.time=e.timeStamp
  }
  canvas.onpointercancel=()=>{down=null;highlight();yawSpeed=tiltSpeed=0}
  canvas.onpointerleave=()=>highlight()
  canvas.onpointerup=e=>{
    if(down?.id!==e.pointerId)return
    const click=!down.moved&&Math.hypot(e.clientX-down.x,e.clientY-down.y)<5&&e.button===0
    if(e.timeStamp-down.time>65||reduced.matches)yawSpeed=tiltSpeed=0
    down=null
    const i=pick(e),site=siteAt(e)
    if(click&&site){sound('select');overflight.value=site.id;refresh()}
    else if(click&&i!==undefined)select(i)
    highlight(i,site)
  }
  function keyboard(e:KeyboardEvent){
    if(linksPage&&e.code==='KeyW'&&!(e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement)){
      e.preventDefault();linksPage.find();return
    }
    if(linksPage?.isOpen()&&(!['Tab','Escape','KeyN'].includes(e.code)||e.code==='KeyN'&&e.target instanceof HTMLSelectElement))return
    if(editing&&e.code==='Escape'){e.preventDefault();done();return}
    if(e.target===picker&&e.code!=='Tab'&&e.code!=='Escape')return
    if(e.code==='Escape'||e.code==='KeyN'){e.preventDefault();close();return}
    if((e.target===insertion||e.target===overflight)&&e.code!=='Tab')return
    if(e.target===get('#profile')&&profile.key(e))return
    if(e.target===slider&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.code))return
    if(e.code==='Tab'){
      const list=Array.from(el.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),#profile')).filter(b=>b.offsetWidth&&!b.closest('[inert]'))
      const index=list.indexOf(document.activeElement as HTMLElement)
      const start=index<0&&e.shiftKey?0:index
      e.preventDefault();list[(start+(e.shiftKey?-1:1)+list.length)%list.length].focus()
      return
    }
    if(e.code==='Enter'||e.code==='NumpadEnter'){
      if(e.target instanceof HTMLButtonElement)return
      e.preventDefault()
      // Only the chart surface (initial preview or a destination pick)
      // and the actual Engage button may confirm the planned trajectory.
      if(e.target===stage&&!editing)engage()
      return
    }
    if(e.code==='KeyL')frame(true)
    if(e.code==='KeyY')frame(false)
    if(e.code==='Home')centerShip()
    if(e.code==='KeyR')fitRoute()
    if(e.code.startsWith('Arrow')){
      e.preventDefault()
      select(order[(order.indexOf(selected)+(/Left|Up/.test(e.code)?-1:1)+order.length)%order.length])
    }
    if(e.key==='+'||e.key==='=')zoom(.8)
    if(e.key==='-')zoom(1.25)
  }
  const labelWidths=ids.map(()=>0)
  function measure(){
    if(!atlas&&!compact.matches)return
    // Measure once per resize. Reading the DOM between each leader would
    // otherwise force a complete browser layout for every moving moon.
    const c=document.createElement('canvas').getContext('2d')!
    const names=bodies.map(b=>b.name)
    function type(node:HTMLElement){
      const style=getComputedStyle(node)
      c.font=style.fontWeight+' '+style.fontSize+' '+style.fontFamily
      const spacing=parseFloat(style.letterSpacing)||0
      return (s:string)=>c.measureText(s).width+(spacing+.08)*s.length
    }
    const width=type(labelList[selected])
    const captions=chartNames(names,s=>width(s)<=144)
    for(const i of ids){
      labelList[i].textContent=captions[i]
      labelWidths[i]=Math.ceil(26+width(captions[i]))
    }
    if(!atlas){reveal();return}
    // Allow for button padding, icon, gap and either action verb.
    const headerWidth=type(faceButton)
    const available=parseFloat(getComputedStyle(faceButton).maxWidth)-64
    bearings=chartNames(names,s=>headerWidth(s+' route')<=available)
    updateFace()
    if(observed)write('#activeName',bearings[observed.body]+' route')
    const button=indexList[selected]
    const room=(compact.matches?150:240)-20-2*parseFloat(getComputedStyle(button).paddingLeft)
    const indexWidth=type(button)
    const short=chartNames(names,s=>indexWidth(s)<=room)
    for(const i of ids)indexList[i].lastElementChild!.textContent=short[i]
    catalog.hidden=true
    catalog.hidden=!compact.matches&&rail.scrollWidth<=rail.clientWidth+1
    reveal()
  }
  // Prepare the home pair once seated. Other Solar sheets wait until
  // the first visit to navigation. High-quality image scaling can run
  // inside texSubImage2D, so update at most one ready sheet per frame.
  const pairArt=skyLayer?[worlds[system.home].map,skyLayer,worlds[moon].map]:[]
  const otherArt=skyLayer?worlds.filter((_,i)=>i!==system.home&&i!==moon).map(w=>w.map):[]
  function prepare(queue:typeof pairArt){
    for(let i=0;i<queue.length;i++){
      const entry=queue[i]
      if(!entry.update())continue
      renderer.initTexture(entry.texture)
      queue.splice(i,1)
      return true
    }
    return false
  }
  function draw(now:number,seated:boolean){
    if(linksPage?.isOpen()){
      linksPage.refresh(now)
      write('#shipUtc',clock(f.t)+' UTC')
      return
    }
    const loading=pairArt.length&&(seated||!el.hidden)&&prepare(pairArt)
    if(!loading&&otherArt.length&&initialized)prepare(otherArt)
    if(el.hidden)return
    if(compact.matches)displaySound()
    if(compact.matches)for(const i of ids)drawGlobe(indexList[i],worlds[i].map.texture,bodies[i])
    if(w!==stage.clientWidth||h!==stage.clientHeight){
      w=stage.clientWidth;h=stage.clientHeight
      if(!w||!h)return
      renderer.setPixelRatio(Math.min(devicePixelRatio,1.65))
      renderer.setSize(w,h,false)
      camera.aspect=w/h;camera.updateProjectionMatrix()
      measure()
      if(initialized&&!follow&&focused===null)goalDistance=defaultDistance()
    }
    if(!initialized)initialized=true
    const current=lens(),systemScope=atlas?.system??false,localScope=vicinity??true
    const dt=T.MathUtils.clamp((now-lastDraw)/1000,0,.05)
    const blend=reduced.matches?1:1-Math.exp(-dt*7.4)
    lastDraw=now
    if(!down){
      const decay=Math.exp(-dt*7.9)
      az+=yawSpeed*(1-decay)/7.9
      tilt=T.MathUtils.clamp(tilt+tiltSpeed*(1-decay)/7.9,-1.55,1.55)
      yawSpeed*=decay;tiltSpeed*=decay
    }
    let step=1
    if(flight){
      const u=reduced.matches?1:T.MathUtils.clamp((now-flight.start)/flight.span,0,1)
      step=u*u*(3-2*u)
      extent=T.MathUtils.lerp(flight.extent,local?0:1,step)
      if(flight.rotate){
        az=flight.az+flight.turn*step
        tilt=T.MathUtils.lerp(flight.tilt,flight.goalTilt,step)
      }
    }
    fade=T.MathUtils.smoothstep(1-Math.abs(extent-(local?0:1)),.55,.99)
    for(const l of orbits.children as T.Line<T.BufferGeometry,T.LineBasicMaterial>[]){
      const {parent,i,belt}=l.userData
      if(current&&parent!==undefined)l.position.copy(current.point(parent,f.t))
      const brightness=belt?.22:current?i===selected?.72:Math.max(.21,(local?.58:.42)*Math.sqrt(12/Math.max(12,current.members.length))):local?.58:.42
      l.material.opacity=brightness*fade
    }
    future.material.opacity=fade
    past.material.opacity=fade
    orbitLine.material.opacity=.68*fade
    if(observed!==f.trip||f.t-last>(f.trip?.body!==undefined ? .25 : .5))refresh()
    write('#shipUtc',clock(f.t)+' UTC')
    write('#orbitData',ephemerisLabel(f.t))
    for(const [i,{group,map,mesh,orient}] of worlds.entries()){
      const nearby=member(i)
      group.visible=nearby||extent>.135
      if(!group.visible)continue
      if(!system.solar)map.update()
      const point=(s:Scope)=>typeof s==='boolean'?chartSpace(center(i,f.t),f.t,s):s.point(i,f.t)
      if(nearby&&extent<1){
        group.position.copy(point(localScope))
        if(extent>0)group.position.lerp(point(systemScope),extent)
      }else group.position.copy(point(systemScope))
      const axis=basis(i,f.t)
      mesh.quaternion.copy(axis.quaternion)
      orient?.(axis.spinRad)
      const nominal=symbol(i,systemScope)
      const radius=nearby?T.MathUtils.lerp(symbol(i,localScope),nominal,extent):
        nominal*T.MathUtils.smoothstep(extent,.13,.84)
      worlds[i].highlight=T.MathUtils.lerp(worlds[i].highlight,i===selected?1:hover===i?.55:0,blend)
      group.scale.setScalar(radius*(1+.09*worlds[i].highlight))
    }
    const far=vicinity?!near():f.position.length()>1.5e6
    ship.visible=!far||extent>.94
    if(extent<1&&!far){
      ship.position.copy(chartSpace(f.position,f.t,localScope))
      if(extent>0)ship.position.lerp(chartSpace(f.position,f.t,systemScope),extent)
    }else ship.position.copy(chartSpace(f.position,f.t,systemScope))
    if(course&&course.route===f.trip){
      // Join the gold trail to the blue route at the live ship, even
      // between samples on a short lunar arc.
      const pin=convert(f.position)
      const split=splitCourse(course,f.t,pin)
      replace(past,split.past)
      replace(future,split.future)
    }
    if(f.anchor&&worlds[f.anchor.body].group.visible){
      replace(orbitLine,orbitalPath(f.anchor,f.t,scope()))
    }else orbitLine.visible=false
    if(overview&&course){
      aim.copy(course.origin)
      goalDistance=fitCourse(course.radius,camera.aspect)
    }
    if(follow)aim.copy(ship.position)
    if(focused!==null){
      const pos=worlds[focused].group.position
      if(system.solar&&local)aim.copy(convert(center(moon,f.t))).multiplyScalar(.5).lerp(pos,zoomTo)
      else aim.copy(pos).multiplyScalar(zoomTo)
    }
    if(flight){
      focus.lerpVectors(flight.aim,aim,step)
      distance=T.MathUtils.lerp(flight.distance,goalDistance,step)
      if(step>=1)flight=null
    }else{
      focus.lerp(aim,blend);distance+=(goalDistance-distance)*blend
    }
    camera.position.setFromSphericalCoords(distance,Math.PI/2-tilt,az).add(focus)
    camera.lookAt(focus)
    camera.updateMatrixWorld()
    // Avoid another line on wide maps. Reveal the plane on close
    // inspection only, when the planet and its future centre coincide.
    const obj=worlds[selected].group
    const relative=obj.scale.x/(2*Math.tan(Math.PI/10)*camera.position.distanceTo(obj.position))
    const strength=course?.route.valid&&(atlas||course.arrival.distanceTo(obj.position)<obj.scale.x*.32)?
      fade*(atlas?T.MathUtils.smoothstep(relative,.021,.071):T.MathUtils.smoothstep(relative,.047,.078)):0
    approach.visible=strength>.01
    if(approach.visible&&course&&approachPlan!==course){
      approachPlan=course
      const o=course.route.destination
      const path=atlas?course.insertion:orbitalPath(o,o.start,scope(),96)
      replace(approach,path.slice(0,-1))
    }
    approach.material.opacity=.86*strength
    const compare=committed&&strength<=.5
    write('#plotGuide',strength>.5?'Dashed arrival orbit':compare?'Dashed active flight':'Drag to orbit')
    write('#plotHelp',strength>.5?'Drag to rotate':compare&&preview?.valid?'Solid preview':'Scroll to zoom')
    ship.scale.setScalar(.36*distance)
    renderer.render(scene,camera)
    const project=(p:V)=>{
      const pt=p.clone().project(camera)
      return {x:(pt.x+1)*.5*w,y:(1-pt.y)*.5*h,z:pt.z}
    }
    ink.start(w,h)
    const pin=project(ship.position)
    const position=(node:HTMLElement,x:number,y:number)=>{node.style.transform='translate3d('+x.toFixed(1)+'px,'+y.toFixed(1)+'px,0) translate(-50%,-50%)'}
    const marker=get('#pin')
    marker.hidden=!ship.visible||pin.z<0||pin.x<0||pin.y<0||pin.x>w||pin.y>h||pin.z>1
    const occupied:{x:number,y:number}[]=[]
    for(const i of ids){
      const obj=worlds[i].group
      const {x,y,z}=project(obj.position)
      const r=h*.5*obj.scale.x/(Math.tan(Math.PI/10)*camera.position.distanceTo(obj.position))
      const visible=obj.visible&&(member(i)||extent>.53)&&z<1&&z>0&&x>=0&&x<=w&&y>0&&y<h
      places[i]={x,y,z,r,visible}
      if(!visible||!atlas)labelList[i].hidden=!visible
      ink.mark(places[i],selected===i,i,hover===i,strength)
    }
    sites.length=0
    const target=places[selected]
    if(atlas&&target.visible&&target.r>24){
      const rotation=worlds[selected].mesh.quaternion,figure=bodies[selected].figure
      for(const item of passes[selected]){
        if(!item.region||target.r<45&&chosen()!==item.id)continue
        const [lat,lon]=item.region
        const v=new V().setFromSphericalCoords(1,T.MathUtils.degToRad(90-lat),T.MathUtils.degToRad(90+lon))
        const normal=v.clone().divide(figure).normalize().applyQuaternion(rotation)
        v.multiply(figure).applyQuaternion(rotation).multiplyScalar(obj.scale.x).add(obj.position)
        if(normal.dot(camera.position.clone().sub(v))<=0)continue
        const {x,y}=project(v)
        ink.site(x,y,chosen()===item.id,hoverSite===item.id)
        sites.push({x,y,id:item.id,body:selected,title:item.name+' · '+coordinates(item.region)})
      }
    }
    const inspection=profile.draw()
    if(compare&&committed){
      const route=splitCourse(committed,f.t,ship.position)
      ink.committed(route.past.map(project),route.future.map(project),places,fade)
    }
    const obstacles=atlas?places.map((p,i)=>({...p,r:p.r*breadth(bodies[i])})):places
    if(future.visible&&fade>.7){
      const p=future.geometry.attributes.position
      const samples=Array.from({length:p.count},(_,i)=>project(new V().fromBufferAttribute(p,i)))
      ink.course(samples,places,inspection&&project(convert(inspection.pos,inspection.time)),fade)
      if(atlas){
        const stride=Math.max(1,Math.ceil(samples.length/64))
        for(let j=0;j<samples.length;j+=stride){
          const {x,y,z}=samples[j]
          if(z>0&&z<1&&x>0&&x<w&&y>0&&y<h)obstacles.push({x,y,z,r:1,visible:true})
        }
      }
    }
    const layout=atlas||compact.matches?chartLabels(w,h,obstacles,compact.matches):undefined
    const intercept=get('#intercept')
    intercept.hidden=true
    if(fade>.84&&future.visible&&course&&course.track.length){
      const spot=project(course.arrival)
      const current=places[selected]
      const radius=h*.5*worlds[selected].group.scale.x/(Math.tan(Math.PI/10)*camera.position.distanceTo(course.arrival))
      const distinct=Math.hypot(spot.x-current.x,spot.y-current.y)>Math.max(56,radius+current.r+16)
      if(distinct&&spot.z>0&&spot.z<1&&spot.x>0&&spot.y>0&&spot.x<w&&spot.y<h){
        const eta={...spot,r:Math.max(9,Math.min(72,radius)),visible:true}
        const probe=inspection&&project(convert(center(selected,inspection.time),inspection.time))
        ink.rendezvous(eta,course.track.map(project),probe)
        intercept.hidden=false
        write('#intercept',labelList[selected].textContent+' · ETA')
        intercept.title=bodies[selected].name+' · ETA'
        const place=layout?layout.place(eta,labelWidths[selected]+36,true,true):locateName(eta,[...places,eta],occupied,w,h,-1)
        if(place){
          ink.leader(eta,place,true,true)
          position(intercept,place.x,place.y)
        }else intercept.hidden=true
      }
    }
    if(!marker.hidden){
      const loc={...pin,r:7,visible:true}
      ink.halo(pin.x,pin.y,18,'#ffc579')
      const place=layout?layout.place(loc,74,true,true):locateName(loc,[...places,loc],occupied,w,h,-1)
      if(place){
        position(marker,place.x,place.y)
        ink.leader(loc,place,true,true)
      }else marker.hidden=true
    }
    const priority=layout?[selected,hover,bodies[selected].parent,f.nearest,f.trip?.body,...system.lights,...primaryFirst]:[selected,...order]
    let count=0
    for(const i of new Set(priority)){
      if(i===undefined)continue
      if(!places[i].visible)continue
      const p=places[i],q=system.solar&&bodies[i].rings?{...p,r:Math.min(p.r*1.68,p.r+34)}:obstacles[i]
      const place=layout?count<layout.limit&&layout.place(q,labelWidths[i],selected===i||hover===i):locateName(q,places,occupied,w,h)
      labelList[i].hidden=!place
      if(!place)continue
      count++
      ink.leader(p,place,i===selected)
      position(labelList[i],place.x,place.y)
    }
  }
  function openWormholes(){
    open()
    linksPage?.open(false)
  }
  return {open,openWormholes,close,draw,keyboard,isOpen,unbind:()=>unbind(scene),dispose(keepRenderer=false){
    clearTimeout(dismissTimer)
    linksPage?.hide()
    compact.removeEventListener('change',layoutMode)
    unbind(scene)
    el.remove()
    if(!keepRenderer)retire(renderer)
    return renderer
  }}
}
