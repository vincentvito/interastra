import {active,levels,inFrame,type Level} from '../system.ts'
import {passes} from '../passes.ts'
import {builtins,installations,resolveDestination,type Listing,type Destination} from './destinations.ts'
import type {Stop} from './course.ts'
import type {WebGLRenderer} from 'three'
import {renderPortrait} from './portrait.ts'
import {destinationSearch} from './search.ts'
import {typeName} from '../universe/lexicon.ts'
import './chart.css'

export interface Links {
  confirm:(target:Destination,stop:Stop,signal:AbortSignal)=>Promise<void>
  approach:()=>{ready:boolean,message:string}
  current:()=>string|undefined
  cancel:()=>void
}

const findIcon='<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>'
const html=`
  <aside class="systems">
    <div class="kicker">Destination systems</div>
    <div class="search-bar">
      <select id="system-picker" aria-label="Destination system"></select>
      <button id="find-button" aria-label="Find a system or object" aria-expanded="false" aria-controls="find-world">${findIcon}</button>
      <label id="search-box">${findIcon}<input type="search" id="find-world" autocomplete="off" spellcheck="false"
        aria-label="Find a system or object" aria-controls="found-places" placeholder="Find a system or object" enterkeyhint="search"></label>
      <button id="end-search" aria-label="Close search">Back</button>
    </div>
    <div id="systems-list"></div>
    <div id="found-places" aria-label="Matching destinations" hidden></div>
    <small id="systems-warning" hidden></small>
  </aside>
  <section id="match-preview" hidden>
    <img id="match-image" alt="" hidden>
    <div class="match-copy">
      <div class="kicker" id="match-place"></div>
      <h2 id="match-title"></h2>
      <p id="match-description"></p>
      <button id="match-select">Choose orbit <span aria-hidden="true">→</span></button>
    </div>
  </section>
  <section id="survey">
    <img id="portrait" alt="" hidden>
    <canvas id="survey-globe" aria-hidden="true" hidden></canvas>
    <div class="survey-head"><span id="survey-kind"></span><span id="survey-range"></span></div>
    <div class="survey-name"><div id="survey-system"></div><h2 id="survey-body"></h2><p id="survey-detail"></p></div>
  </section>
  <section id="gate-plan">
    <div class="kicker">Wormhole route</div>
    <h2 id="gate-name"></h2>
    <p id="gate-summary"></p>
    <div class="gate-fields">
      <label>Destination<select id="gate-body"></select></label>
      <label>Arrival orbit<select id="gate-level"></select></label>
      <label id="gate-pass-label">Pass<select id="gate-pass"></select></label>
    </div>
    <div class="gate-actions">
      <button id="cancel-gate" hidden>Close active wormhole</button>
      <div id="gate-info" role="status" tabindex="-1"></div>
      <button id="open-gate" disabled><span>Open wormhole</span>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><ellipse cx="15" cy="12" rx="6" ry="10"/><path d="M1 12h14m-4-4 4 4-4 4"/></svg>
      </button>
    </div>
  </section>`
const capitalize=(s:string)=>s.charAt(0).toUpperCase()+s.slice(1)
const distance=new Intl.NumberFormat('en-US',{maximumFractionDigits:2})
const problem=(e:unknown)=>e instanceof Error?e.message.slice(0,210):'Could not prepare this route. Try again.'

export function wormholeChart(chart:HTMLElement,links:Links,renderer:WebGLRenderer,close:()=>void,sound:()=>void){
  const tab=chart.querySelector<HTMLButtonElement>('#wormholes')!
  tab.hidden=false
  const root=document.createElement('div')
  root.id='wormhole-chart'
  root.innerHTML=html
  root.hidden=true
  chart.querySelector('.glass')!.append(root)
  const get=<T extends HTMLElement=HTMLElement>(id:string)=>root.querySelector<T>('#'+id)!
  const list=get('systems-list'),picker=get<HTMLSelectElement>('system-picker')
  const body=get<HTMLSelectElement>('gate-body'),level=get<HTMLSelectElement>('gate-level'),pass=get<HTMLSelectElement>('gate-pass')
  const confirm=get<HTMLButtonElement>('open-gate'),info=get('gate-info'),cancel=get('cancel-gate')
  const picture=get<HTMLImageElement>('portrait')
  const globe=get<HTMLCanvasElement>('survey-globe')
  let exposure:AbortController|undefined
  function clearImage(){
    exposure?.abort()
    globe.hidden=true
    picture.hidden=true
  }
  let rows:Listing[]=[],current:Listing|undefined,destination:Destination|undefined
  let controller:AbortController|undefined,visit=0,busy=false,lastCheck=-Infinity,failed=false
  function choose(row:Listing,id:string|undefined,keyboard:boolean){
    sound()
    const item=list.children[rows.indexOf(row)] as HTMLButtonElement
    item?.scrollIntoView({block:'nearest'})
    // Keep Enter away from the system button while the object loads.
    // Activating that button would replace the object with its default.
    if(keyboard)info.focus({preventScroll:true})
    void select(row,id,keyboard)
  }
  const search=destinationSearch(root,()=>rows,choose)
  list.onkeydown=e=>{
    if(!(e.target instanceof HTMLButtonElement)||!['ArrowUp','ArrowDown','Home','End'].includes(e.code))return
    e.preventDefault()
    const next=e.code==='Home'?list.firstElementChild:e.code==='End'?list.lastElementChild:
      e.code==='ArrowDown'?e.target.nextElementSibling:e.target.previousElementSibling
    if(next instanceof HTMLButtonElement)next.focus()
    else if(e.code==='ArrowUp')search.focus()
  }
  function describe(){
    failed=false
    const now=links.current()
    cancel.hidden=!now
    if(now&&cancel.textContent!=='Close wormhole to '+now)cancel.textContent='Close wormhole to '+now
    const label=confirm.querySelector('span')!,title=now?'Replace wormhole':'Open wormhole'
    if(label.textContent!==title)label.textContent=title
    const {ready,message}=links.approach()
    if(info.textContent!==message)info.textContent=message
    confirm.disabled=!ready
    confirm.classList.toggle('blocked',!ready)
  }
  function showObject(){
    if(!destination||!current)return
    const {model}=destination
    const i=model.index.get(body.value)!,b=model.bodies[i]
    const entry=i===model.home?model.source?.entry:undefined
    level.replaceChildren(...levels.map(l=>{
      const h=b.heights[l]
      const km=innerWidth<390&&h>=1e6?distance.format(h/1e6)+'M':distance.format(h)
      return new Option(capitalize(l)+' · '+(h<1?distance.format(h*1000)+' m':km+' km'),l)
    }))
    level.value=entry?.level??b.preferred
    const sites=inFrame(destination,()=>passes[i])
    pass.replaceChildren(new Option('Automatic',''),...sites.map(p=>new Option(p.name,p.id)))
    pass.value=entry?.pass??''
    get('gate-pass-label').hidden=!sites.length
    get('survey-body').textContent=b.name
    get('survey-system').textContent=model.name
    const parent=b.parent===undefined?undefined:model.bodies[b.parent]
    get('survey-detail').textContent=capitalize(typeName(b))+(parent?'  ·  Orbiting '+parent.name:'')
    clearImage()
    if(current.source==='gallery'){
      picture.src='/portraits/'+model.id+'/'+b.source!.id+'.webp'
      picture.hidden=false
    }else{
      const {signal}=exposure=new AbortController()
      void renderPortrait(renderer,globe,destination,i,signal).catch(()=>{
        // Artwork is optional. Only the checked flight scene can open the mouth.
        if(!signal.aborted)globe.hidden=true
      })
    }
    get('survey').style.setProperty('--local-tint',b.color)
    get('survey-range').textContent=distance.format(active.positionPc.distanceTo(model.positionPc)*3.26156)+' ly · Chart distance'
    get('survey-kind').textContent=capitalize(model.classification)
    describe()
  }
  function release(){
    clearImage()
    controller?.abort()
    controller=undefined
    if(destination&&!destination.model.solar)destination.model.dispose()
    destination=undefined
  }
  function enabled(ok:boolean){
    for(const field of [level,pass,body])field.disabled=!ok
    confirm.disabled=!ok
    confirm.classList.remove('blocked')
  }
  async function select(row:Listing,object?:string,keyboard=false){
    release()
    busy=false
    search.disable(false)
    const {signal}=controller=new AbortController()
    current=row
    picker.value=String(rows.indexOf(row))
    for(const [index,button] of Array.from(list.children).entries())
      button.setAttribute('aria-pressed',String(rows[index]===row))
    get('gate-name').textContent=row.name
    get('gate-summary').textContent=row.summary
    get('survey-system').textContent=row.name
    get('survey-kind').textContent=capitalize(row.classification)
    get('survey-range').textContent=get('survey-body').textContent=get('survey-detail').textContent=''
    picture.hidden=!row.cover||row.source==='solar'
    if(row.cover)picture.src=row.cover
    enabled(false)
    for(const field of [body,pass,level])field.replaceChildren()
    get('gate-pass-label').hidden=true
    info.textContent='Checking system…'
    try{
      const next=await resolveDestination(row,signal)
      if(signal.aborted){if(!next.model.solar)next.model.dispose();return}
      destination=next
      const model=next.model
      search.remember(row,model)
      if(object&&!model.index.has(object))throw Error('This object is no longer listed. Select the system again.')
      body.replaceChildren(...model.order.map(i=>new Option(model.bodies[i].name,model.bodies[i].id)))
      body.value=object??model.bodies[model.home].id
      enabled(true)
      showObject()
      if(keyboard&&document.activeElement===info&&!confirm.disabled)confirm.focus()
    }catch(e){
      if(!signal.aborted){failed=true;info.textContent=problem(e)}
    }
  }
  function append(entries:Listing[]){
    for(const row of entries){
      const index=rows.push(row)-1
      const button=document.createElement('button')
      button.type='button'
      button.dataset.system=row.id
      button.dataset.source=row.source
      const art=document.createElement('span')
      art.className='system-icon'
      if(row.cover)art.style.backgroundImage='url("'+row.cover+'")'
      const text=document.createElement('span'),detail=document.createElement('small')
      detail.textContent=capitalize(row.classification)
      text.append(row.name,detail)
      button.append(art,text)
      button.onclick=e=>choose(row,undefined,e.detail===0)
      list.append(button)
      picker.add(new Option(row.name+(row.source==='installed'?' · Installed':''),String(index)))
    }
  }
  function hide(){
    if(root.hidden)return
    visit++
    search.reset()
    release()
    root.hidden=true
    chart.classList.remove('linking')
    tab.classList.remove('active')
    tab.setAttribute('aria-expanded','false')
  }
  function open(playSound=true){
    if(!root.hidden)return
    if(playSound)sound()
    const instance=++visit
    root.hidden=false
    chart.classList.add('linking')
    tab.classList.add('active')
    tab.setAttribute('aria-expanded','true')
    for(const id of ['#pair','#system']){
      const mode=chart.querySelector(id)!
      mode.classList.remove('active')
      mode.setAttribute('aria-pressed','false')
    }
    list.replaceChildren()
    picker.replaceChildren()
    rows=[]
    const warning=get('systems-warning')
    warning.hidden=true
    append(builtins())
    void select(rows[0])
    list.scrollTop=0
    get('gate-plan').scrollTop=0
    void installations().then(({extra,issues})=>{
      if(instance!==visit)return
      append(extra)
      search.refresh()
      if(issues){warning.hidden=false;warning.textContent='Some installed worlds need repair in Worlds.'}
    }).catch(()=>{
      if(instance!==visit)return
      warning.hidden=false;warning.textContent='Installed worlds unavailable. Check browser storage.'
    })
  }
  tab.onclick=()=>open(true)
  picture.onerror=()=>{picture.hidden=true}
  picker.onchange=()=>{sound();void select(rows[Number(picker.value)])}
  body.onchange=()=>{sound();showObject()}
  level.onchange=pass.onchange=()=>{sound();describe()}
  // On macOS the first arrow can open a native picker without changing
  // its value. Give the keyboard pilot one step per press on the chart.
  root.addEventListener('keydown',e=>{
    const field=e.target
    if(!(field instanceof HTMLSelectElement)||field.disabled||e.altKey||e.ctrlKey||e.metaKey)return
    if(e.code!=='ArrowDown'&&e.code!=='ArrowUp')return
    e.preventDefault()
    const next=field.selectedIndex+(e.code==='ArrowDown'?1:-1)
    if(next<0||next>=field.options.length)return
    field.selectedIndex=next
    field.dispatchEvent(new Event('change',{bubbles:true}))
  })
  cancel.onclick=()=>{links.cancel();close()}
  confirm.onclick=async()=>{
    if(busy||!destination||!controller||root.classList.contains('filtering'))return
    const {signal}=controller
    busy=true
    search.disable(true)
    enabled(false)
    sound()
    info.textContent='Checking clearance and preparing the far side…'
    try{
      await links.confirm(destination,{id:body.value,level:level.value as Level,pass:pass.value||undefined},signal)
      if(signal.aborted)return
      destination=undefined // Ownership passes to the physical gate.
      close()
    }catch(e){
      if(signal.aborted)return
      busy=false
      search.disable(false)
      failed=true
      enabled(true)
      info.textContent=problem(e)
    }
  }
  return {open,hide,isOpen:()=>!root.hidden,find(){
    if(root.hidden)open(true)
    if(!busy)search.focus()
  },refresh(now:number){
    if(!destination||busy||failed||now-lastCheck<500)return
    lastCheck=now
    describe()
  }}
}
