import {metrics} from './analytics.ts'
import './orbitMenu.css'
import {donationCopy,donationOptions,markSupportPromptSeen,supportMessages} from './donations.ts'
import {experiences,type Experience} from './experiences.ts'

const arrow=`<svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M2 10h16m-7-7 7 7-7 7"/></svg>`
const externalArrow=`<svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M4 16 16 4M5 4h11v11"/></svg>`
const heart=`<svg class="donate-mark" aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10 17.2 3.3 10.7a4.3 4.3 0 0 1 6.1-6.1l.6.6.6-.6a4.3 4.3 0 0 1 6.1 6.1Z"/></svg>`

interface Controls {
  release:()=>void
  switchView:()=>void
  exterior:()=>void
  moonGames?:()=>void
  resumeCourse?:()=>void
  experiences?:{
    orbit:()=>string|undefined
    available:(item:Experience)=>boolean
    impactReady:()=>boolean
    choose:(item:Experience)=>void
  }
}

export function orbitMenu({release,switchView,exterior,moonGames,resumeCourse,experiences:activities}:Controls){
  document.body.classList.add('orbit-home')
  const tools=document.createElement('div')
  tools.id='flight-tools'
  const camera=document.createElement('button')
  camera.id='switch-view'
  camera.type='button'
  camera.hidden=true
  camera.setAttribute('aria-keyshortcuts','C')
  camera.innerHTML=`<svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4">
    <path d="M2 7V3h4M14 3h4v4M18 13v4h-4M6 17H2v-4"/><circle cx="10" cy="10" r="3.2"/>
  </svg><span></span>`
  const label=camera.querySelector('span')!
  const trigger=document.createElement('button')
  trigger.id='orbit-menu-trigger'
  trigger.type='button'
  trigger.textContent='MENU'
  trigger.setAttribute('aria-haspopup','dialog')
  trigger.setAttribute('aria-expanded','false')
  trigger.setAttribute('aria-controls','orbit-menu')

  const menu=document.createElement('dialog')
  menu.id='orbit-menu'
  menu.setAttribute('aria-label','Main menu')
  menu.innerHTML=`
    <button type="button" id="orbit-menu-close" aria-label="Close menu">×</button>
    <nav aria-label="Destinations">
      <button type="button" id="orbit-menu-flight" aria-current="page">FLIGHT</button>
      <button type="button" id="orbit-menu-experiences" aria-controls="experiences">EXPERIENCES</button>
      <a href="/creator/">CREATOR</a>
      <button type="button" id="orbit-menu-donate" aria-controls="donate">${heart}<span class="donate-label"><span>SUPPORT</span><small>Free &amp; ad-free</small></span></button>
    </nav>
    <section id="experiences" aria-labelledby="experiences-title" hidden>
      <header>
        <button type="button" aria-label="Back to main menu">${arrow}</button>
        <h2 id="experiences-title" tabindex="-1">EXPERIENCES</h2>
      </header>
    </section>
    <section id="donate" aria-labelledby="donate-title" hidden>
      <header>
        <button type="button" id="donate-back" aria-label="Back to main menu">${arrow}</button>
        <h2 id="donate-title" tabindex="-1">${donationCopy.title}</h2>
      </header>
      <p class="donate-summary">${donationCopy.summary}</p>
      <div class="donate-options"></div>
      <p class="donate-note">${donationCopy.note}</p>
    </section>`
  const nav=menu.querySelector('nav')!
  const browse=menu.querySelector<HTMLButtonElement>('#orbit-menu-experiences')!
  const donateTrigger=menu.querySelector<HTMLButtonElement>('#orbit-menu-donate')!
  const list=menu.querySelector<HTMLElement>('#experiences')!
  const donateSection=menu.querySelector<HTMLElement>('#donate')!
  const donateOptionsBox=donateSection.querySelector<HTMLElement>('.donate-options')!
  const title=list.querySelector('h2')!
  const donateTitle=donateSection.querySelector('h2')!
  const back=list.querySelector('button')!
  const donateBack=donateSection.querySelector<HTMLButtonElement>('#donate-back')!
  for(const option of donationOptions){
    const link=document.createElement('a')
    link.href=option.url
    link.target='_blank'
    link.rel='noopener noreferrer'
    link.dataset.tier=option.id
    link.addEventListener('click',()=>metrics.donate(option.id))
    link.addEventListener('auxclick',e=>{if(e.button===1)metrics.donate(option.id)})
    link.setAttribute('aria-label',`${option.action} via Stripe in a new tab`)
    link.innerHTML=`
      <span><strong>${option.label}</strong><small>${option.description}</small></span>
      <span class="action">${option.action}</span>${externalArrow}`
    donateOptionsBox.append(link)
  }
  browse.hidden=!activities
  const rows=activities?experiences.map((item:Experience)=>{
    const row=document.createElement('button')
    row.type='button'
    if(item.body)row.dataset.id=item.body
    row.dataset.experience=item.key
    row.innerHTML=`
      <svg class="place" viewBox="0 0 56 56" aria-hidden="true">${item.icon}</svg>
      <span>${item.key==='earthrise'?'<span class="featured">First flight</span>':''}<strong>${item.title}</strong><small>${item.description}</small></span>
      <span class="action"></span>${arrow}`
    row.onclick=()=>{
      menu.close()
      metrics.experience(item.key)
      activities.choose(item)
    }
    list.append(row)
    return {item,row,action:row.querySelector<HTMLElement>('.action')!}
  }):[]
  function refreshExperiences(){
    if(list.hidden||!activities)return
    const orbit=activities.orbit()
    for(const {item,row,action} of rows){
      row.hidden=!activities.available(item)
      const localAction=(item.key==='impact'?activities.impactReady():!!item.body&&orbit===item.body)?item.here:undefined
      action.textContent=localAction??item.action??'Open map'
      action.classList.toggle('local',!!localAction)
    }
  }
  let directDonate=false
  function showExperiences(open:boolean){
    directDonate=false
    nav.hidden=open
    list.hidden=!open
    donateSection.hidden=true
    menu.scrollTop=0
    refreshExperiences()
    if(open){metrics.experience('menu');title.focus()}
    else if(menu.open)browse.focus()
  }
  function showDonate(open:boolean,direct=false){
    directDonate=open&&direct
    if(open&&donateSection.hidden)metrics.donate(direct?'cockpit':'menu')
    nav.hidden=open
    list.hidden=true
    donateSection.hidden=!open
    donateBack.hidden=directDonate
    menu.scrollTop=0
    if(open)donateTitle.focus()
    else if(menu.open)donateTrigger.focus()
  }
  browse.onclick=()=>showExperiences(true)
  donateTrigger.onclick=()=>showDonate(true,false)
  back.onclick=()=>showExperiences(false)
  donateBack.onclick=()=>showDonate(false)
  menu.oncancel=event=>{
    if(!list.hidden){
      event.preventDefault()
      showExperiences(false)
    }else if(!donateSection.hidden&&!directDonate){
      event.preventDefault()
      showDonate(false)
    }
  }
  const invitation=document.createElement('button')
  invitation.id='watch-impact'
  invitation.type='button'
  invitation.hidden=true
  invitation.textContent='Watch impact'
  invitation.setAttribute('aria-label','Watch asteroid impact simulation with one bright flash')
  invitation.onclick=()=>{
    const item=experiences.find(e=>e.key==='impact')
    if(item&&activities?.impactReady())activities.choose(item)
  }
  const moonPill=document.createElement('button')
  moonPill.id='play-moon-games'
  moonPill.type='button'
  moonPill.hidden=true
  moonPill.textContent='Moon games'
  moonPill.setAttribute('aria-label','Play Moon Rally or Moonshot')
  moonPill.onclick=()=>{
    moonPill.blur()
    moonGames?.()
  }
  const resumePrompt=document.createElement('aside')
  resumePrompt.id='resume-course'
  resumePrompt.hidden=true
  resumePrompt.setAttribute('aria-label','Resume autopilot course')
  resumePrompt.innerHTML=`
    <span class="rc-text">Autopilot disengaged</span>
    <button type="button" class="rc-cta"></button>
    <button type="button" class="rc-close" aria-label="Dismiss">×</button>`
  const resumeCta=resumePrompt.querySelector<HTMLButtonElement>('.rc-cta')!
  resumeCta.onclick=()=>{
    resumePrompt.hidden=true
    resumeCourse?.()
  }
  resumePrompt.querySelector<HTMLButtonElement>('.rc-close')!.onclick=()=>{
    resumePrompt.hidden=true
  }
  const supportPrompt=document.createElement('aside')
  supportPrompt.id='support-prompt'
  supportPrompt.hidden=true
  supportPrompt.setAttribute('aria-label','Support Interastra')
  supportPrompt.innerHTML=`
    ${heart}
    <span class="sp-text"></span>
    <button type="button" class="sp-cta">Support</button>
    <button type="button" class="sp-close" aria-label="Dismiss">×</button>`
  const supportText=supportPrompt.querySelector<HTMLElement>('.sp-text')!
  supportPrompt.querySelector<HTMLButtonElement>('.sp-cta')!.onclick=()=>{
    markSupportPromptSeen()
    supportPrompt.hidden=true
    openDonate()
  }
  supportPrompt.querySelector<HTMLButtonElement>('.sp-close')!.onclick=()=>{
    markSupportPromptSeen()
    supportPrompt.hidden=true
  }
  tools.append(invitation,moonPill,camera,trigger)
  document.body.append(tools,menu,supportPrompt,resumePrompt)

  camera.onclick=event=>{
    if(event.detail)camera.blur()
    switchView()
  }
  trigger.onclick=event=>{
    if(menu.open)return
    release()
    if(event.detail)trigger.blur()
    menu.showModal()
    trigger.setAttribute('aria-expanded','true')
  }
  menu.onclose=()=>{
    showExperiences(false)
    showDonate(false)
    trigger.setAttribute('aria-expanded','false')
  }
  menu.querySelector<HTMLButtonElement>('#orbit-menu-close')!.onclick=()=>menu.close()
  menu.querySelector<HTMLButtonElement>('#orbit-menu-flight')!.onclick=()=>{
    menu.close()
    exterior()
  }
  menu.onclick=event=>{if(event.target===menu)menu.close()}
  function openDonate(){
    release()
    if(!menu.open){
      menu.showModal()
      trigger.setAttribute('aria-expanded','true')
    }
    showDonate(true,true)
  }
  return {
    menu,tools,refreshExperiences,openDonate,
    showSupport(kind:'arrival'|'resume'){
      supportText.textContent=supportMessages[kind]
      supportPrompt.hidden=false
    },
    hideSupport(){
      supportPrompt.hidden=true
    },
    inviteImpact(visible:boolean){
      if(invitation.hidden===visible)invitation.hidden=!visible
    },
    inviteMoonGames(visible:boolean){
      if(moonPill.hidden===visible)moonPill.hidden=!visible
    },
    showResume(destination:string){
      resumeCta.textContent='Resume '+destination
      resumePrompt.hidden=false
    },
    hideResume(){
      if(!resumePrompt.hidden)resumePrompt.hidden=true
    },
    openImpact(){
      const selected=rows.find(({item})=>item.key==='impact')
      if(!selected||!activities?.available(selected.item))return
      if(!menu.open)trigger.click()
      showExperiences(true)
      selected.row.focus()
    },
    localGames(_solar:boolean){browse.hidden=!activities;refreshExperiences()},
    update(started:boolean,inside:boolean){
      camera.hidden=!started
      label.textContent=inside?'Exterior':'Cockpit'
      const action=inside?'Switch to exterior view':'Enter cockpit'
      camera.setAttribute('aria-label',action)
      camera.title=action+'  ·  C'
    }
  }
}
