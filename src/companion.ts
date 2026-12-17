import {bodies,center,Flight,light} from './flight.ts'
import {scienceQuestion,note,type Topic} from './science.ts'
import {observe,almanacQuestion,type Look} from './observing.ts'
import {starQuestion,type StarReply} from './stellar.ts'
import {manualReference} from './attitudeDial.ts'
import {passFor,passFrame,passes,coordinates} from './passes.ts'
import {levelFor} from './navigation.ts'
import {active,frameName,spokenName,helio,au,arrivalLevel,ephemerisLabel,isolated,type Level} from './system.ts'
import {readPhrases,searchKey,typeName,quantity} from './universe/lexicon.ts'
import {lore,passNote,suggestedBody,surveyQuestion,targetFor} from './universe/knowledge.ts'
import {arrival,clock,date,duration,km,speed} from './format.ts'

const solarNotes=[
  'An ocean covers much of Earth. Look near the sunlit horizon for a glint off open water. On the other side, cities trace the coasts.',
  'The dark patches on the Moon are old lava plains. Low sunlight along the edge of night casts the longest shadows across the craters.',
  'The Sun is a star made mostly of hydrogen and helium. Our arrival orbit stays well above the glowing photosphere.',
  'Mercury is the smallest planet and the fastest around the Sun. One circuit takes just 88 Earth days.',
  'Venus turns in the opposite direction to most planets. Its dense atmosphere traps enough heat to make it hotter than Mercury.',
  'Mars is a cold desert with thin air and polar caps. Its reddish dust settles over plains and extinct volcanoes.',
  'Jupiter is the largest planet. The pale bands and darker belts are clouds in an atmosphere rich in hydrogen and helium.',
  'Saturn’s rings are made of countless orbiting fragments, mostly water ice. Our arrival orbit gives us a view across the rings from above their plane.',
  'Uranus spins almost on its side. The orientation of its poles makes the seasons unusually long and extreme.',
  'Neptune is the outermost of the eight planets. From its distance the Sun is a very small, bright point.',
  'Bennu is a loose pile of carbon-rich rock. OSIRIS-REx collected a sample at Nightingale in 2020 and returned it to Earth in 2023.'
]
export type Instruction='recenter'|'dim'|'bright'|'mute'|'unmute'|'guide'
export type Answer=StarReply&{source?:string,system?:boolean,world?:number,options?:number[],preview?:number,action?:Instruction,level?:Level,turn?:boolean,live?:boolean,pass?:string,science?:Topic}
const alternate:Record<string,string[]>={
  aurora:['aurora','aurora borealis'],dubai:['dubai'],nile:['nile'],alps:['swiss alps'],
  tokyo:['tokyo'],amazon:['amazon'],earthrise:['earth rise'],tycho:['tycho'],
  tranquility:['apollo 11','apollo eleven','sea of tranquility','sea of tranquillity','tranquillity base'],
  loop:['solar flare','solar loop','prominences'],sunspots:['sun spots'],caloris:['caloris'],
  olympus:['olympus'],marineris:['marineris'],spot:['red spot'],rings:['lit rings'],
  shadow:['ring shadow','saturns shadow'],hexagon:['hexagon'],vortex:['great dark spot']
}
const tripRequest=/\b(?:reach|plot|route|course|visit|eta|fly|travel|take (?:me|us)|bring|navigate|go|return|head|how (?:long|soon)|get to|depart)\b/
const origin=/\b(?:from|leave|left|leaving) (?:the )?$/
const solarLocation=(s:string)=>{
  if(/\b(the moon|luna|lunar|moon)\b/.test(s)&&!/from (?:the )?moon/.test(s))return 1
  if(/\b(home|terra)\b/.test(s))return 0
  return bodies.findIndex(b=>new RegExp('\\b'+b.name.toLowerCase()+'\\b').test(s))
}

// Only a follow-up such as "there at 50%" may borrow a prior destination.
// A new, unrecognized place in the request must never reuse a stale course.
function unknownPlace(s:string,named:number,pct?:number){
  if(tripRequest.test(s)){
    const dest=s.split(/\b(?:to|towards?|reach|visit|course for|head for|around)\s+/).at(-1)!
    if(dest!==s&&!dest.includes('@')&&
      !/^(?:the |a |an )?(?:there|here|that|it|this|same|us|me|our|home|arrive|go|land|orbit|brake|get|fly|take|travel|reach|change|transfer|low|high|standard|lower|higher|depart|stop|wait|confirm|enter)\b/.test(dest))return true
  }
  // A speed alone is a legitimate follow-up. "Mars at 50%" has its own subject.
  return named<0&&pct!==undefined&&/^[\p{L}\p{N} -]+ at /u.test(s)&&
    !/\b(?:and|again|now|there|it|that|this|the same|how|when|what|if|we|us|here|try|go|fly|instead|travel|compare)\b/.test(s)
}
function spokenNumbers(text:string){
  const small='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
  const tens='zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
  const names=[...small,...tens.slice(2),'hundred','point'].join('|')
  const phrase=new RegExp('\\b(?:'+names+')(?:[ -]+(?:'+names+'))*\\b(?=\\s*(?:%|per ?cent|times|c\\b))','g')
  return text.replace(phrase,s=>{
    let n=0,precision=0
    for(const word of s.split(/[ -]+/)){
      if(word==='point'){precision=.1;continue}
      if(word==='hundred'){n=Math.max(1,n)*100;continue}
      const part=small.includes(word)?small.indexOf(word):tens.indexOf(word)*10
      n+=part*(precision||1)
      if(precision)precision*=.1
    }
    return n.toString()
  })
}
function percent(s:string){
  s=spokenNumbers(s)
  if(/\b(minus|negative)\b/.test(s))return -1
  if(/\bhalf\b/.test(s))return 50
  if(/\bthree quarters?\b/.test(s))return 75
  if(/\bquarter\b/.test(s))return 25
  if(/\btenth\b/.test(s))return 10
  const m=s.match(/(-?\d*\.?\d+)\s*(%|percent|per cent|c\b|times? light)/)
  if(m)return +m[1]*(m[2]==='c'||m[2].startsWith('time')?100:1)
  if(/\b(full|maximum|max|light speed|speed of light)\b/.test(s))return 100
  return undefined
}
export function eta(f:Flight,i:number,pct:number,level?:Level,pass?:string){
  const p=f.plan(i,pct/100*light,level??arrivalLevel(i),pass)
  if(!p.valid)return {valid:false,detail:p.reason,when:'—'}
  const stamp=p.destination.start
  return {valid:true,detail:duration(p.total),when:arrival(f.t,stamp)}
}
export function report(f:Flight){
  if(!active.solar){
    const prefix=active.name+' system. '
    const i=f.nearest,b=bodies[i]
    const ref=manualReference(f,i)
    const pace=frameName+' frame speed is '+speed(f.velocity.length())+'.'
    if(f.trip)return prefix+f.phase+' toward '+bodies[f.trip.body].name+'. Orbit in '+duration(f.remaining)+' at '+arrival(f.t,f.trip.destination.start)+'. '+pace
    if(!ref.local)return prefix+f.phase+' flight in deep space, '+km(f.position.length())+' from the origin. '+pace
    const height=b.hole?km(f.altitude+b.radius)+' from the centre':(f.altitude<10&&b.id!=='sol.bennu'?quantity(f.altitude)+' km':km(f.altitude))+' above the mean radius'
    return prefix+(f.anchor?'Orbiting ':f.phase+' flight near ')+b.name+', '+height+'. Local speed is '+speed(ref.velocity.length())+'.'
  }
  if(f.trip)return f.phase+' toward '+bodies[f.trip.body].name+'. Orbit in '+duration(f.remaining)+' at '+arrival(f.t,f.trip.destination.start)+'. Earth-relative speed is '+speed(f.velocity.length())+'.'
  const i=f.nearest
  const ref=manualReference(f,i)
  if(!ref.local)return f.phase+' flight in deep space. The Sun is '+ref.solarDistance.toFixed(3)+' AU away. Earth-relative speed is '+speed(ref.velocity.length())+'.'
  const local=ref.velocity.length()
  return (f.anchor?'In orbit around ':f.phase+' flight near ')+bodies[i].name+'. Altitude is '+km(f.altitude)+'. Local speed is '+speed(local)+'.'
}
// Deterministic onboard phrase interpreter. It can prepare a chart, but is
// deliberately never given access to the action that commits a flight.
export function companion(f:Flight,view?:Look,motion=()=>1,invertPitch=()=>false){
  const notes=active.solar?solarNotes:bodies.map(b=>b.source!.description??b.name+' · '+typeName(b))
  const sites=passes.flatMap((group,body)=>group.map(item=>({body,item})))
  const landmarks=(active.solar?sites:[]).map(({body,item})=>({
    body,item,words:new RegExp('\\b(?:'+[item.name.toLowerCase(),...alternate[item.id]??[]].join('|')+')\\b')
  }))
  const chartNames=[...bodies.map(b=>b.name),active.name,...sites.map(({item})=>item.name)].map(searchKey)
  let previous:number|undefined,chosen:number|undefined,orbit:Level|undefined,pass:string|undefined
  let scienceContext:number|undefined
  let systemFocus=false
  function reset(){scienceContext=previous=chosen=orbit=pass=undefined;systemFocus=false}
  function unmatched(line:string):Answer{
    reset()
    return {line}
  }
  function remember(i:number){
    scienceContext=i
    if(i!==previous){
      chosen=undefined;orbit=undefined;pass=undefined;previous=i
    }
  }
  function interpret(text:string):Answer{
    const spoken=text.toLowerCase().trim().replace(/[’']/g,'').replace(/(?<=[a-z])-(?=[a-z])/g,' ').replace(/\s+/g,' ')
    if(!isolated&&(/\bworm[ -]?holes?\b/.test(spoken)||!active.solar&&/\b(?:back to (?:the )?(?:solar system|earth)|return (?:home|to sol))\b/.test(spoken))){
      return {line:'Press N, then W for Wormholes. Select '+(active.solar?'another system':'Solar System to return home')+
        ', choose an arrival orbit and open the wormhole. Aim with the arrows and hold Space to fly through.'}
    }
    const matched=active.solar?undefined:readPhrases(spoken,chartNames)
    const s=matched?.intent??spoken
    const names=matched?.ids.filter(i=>i<bodies.length)
    // Remove an explicitly named origin. “From Earth to Mars” and
    // “If we left Earth for Mars” both plan from the ship's real state.
    const destinationText=!active.solar?s:s.replace(/\b(?:from|leave|left|leaving)\s+(?:the\s+)?(?:earth|luna|moon|sun|mars|mercury|venus|jupiter|saturn|uranus|neptune|bennu)\b/g,'')
    const subjects=matched?.spans.filter(m=>!tripRequest.test(s)||!origin.test(s.slice(0,m.at))).map(m=>m.id)
    const identified=subjects?subjects.find(n=>n<bodies.length)??-1:solarLocation(destinationText)
    const namedSites=subjects?.filter(n=>n>bodies.length).map(n=>sites[n-bodies.length-1])
    const place=namedSites?namedSites.find(site=>identified<0||site.body===identified):landmarks.find(p=>p.words.test(destinationText))
    if(namedSites?.length&&!place)return unmatched('That pass belongs to a different body. Check the pass list on Navigation.')
    if(namedSites&&place&&identified<0&&sites.some(p=>p!==place&&searchKey(p.item.name)===searchKey(place.item.name)))
      return unmatched('More than one pass has that name. Include the name of the world.')
    const implied=active.solar||place||identified>=0?undefined:targetFor(s,f)
    if(typeof implied==='string')return unmatched(implied)
    const named=place?.body??(identified>=0?identified:implied??-1)
    if(named<0&&subjects?.includes(bodies.length)&&tripRequest.test(s))
      return unmatched('We’re in the '+active.name+' system. Select a body or named pass on Navigation.')
    const physics=/\b(speed of light|light speed)\b/.test(s)&&/\b(real|really|possible|actually|faster)\b/.test(s)&&!/\b(plot|plan|go|fly|take us|arrive|how long)\b/.test(s)
    const pct=physics?undefined:percent(s)
    if(matched&&implied===undefined&&unknownPlace(s.replace(/\bfrom (?:the )?@/g,''),named,pct))
      return unmatched('I couldn’t match that destination in '+active.name+'. Choose a body or a named pass on Navigation.')
    const word=s.match(/\b(low(?:er)?|standard|high(?:er)?)\b(?=[^?.!]{0,16}\borbit\b)/)?.[1]??
      s.match(/\b(?:orbit|altitude)\s+(?:to\s+)?(low|standard|high)\b/)?.[1]
    const level:Level|undefined=word?.startsWith('low')?'low':word?.startsWith('high')?'high':word?'standard':undefined
    const continuation=/\b(there|it|its|that|same|this world|this planet|this course|how (?:soon|long)|and at|what if|what about)\b/.test(s)
    const pointed=!active.solar&&/\b(this (?:world|moon|planet)|here|beneath us)\b/.test(s)
    const context=previous!==undefined&&(continuation||pct!==undefined||level!==undefined||
      !active.solar&&/\b(that world|this worlds|moons|history|does (?:it|that)|that planet|gravity|diameter|atmosphere)\b/.test(s))
    const i=named>=0?named:context?previous!:f.trip?.body??f.nearest
    // An imported body may be called "Mute" or "Dim". These are only
    // commands when requested as such, never inside a factual question.
    const control=/^(?:please )?(?:mute|unmute|dim|brighten|recenter|recentre|pilot guide|controls)[.!]?$/.test(spoken)?spoken:s
    const b=bodies[i],name=b.name,range=f.position.distanceTo(center(i,f.t))
    if(/\b(brighten|lights? up|lights? on|raise (?:the )?lights)\b/.test(control)||s==='bright')return {line:'Cabin lights are on.',action:'bright'}
    if(/\b(dimmer|dim|darken|lights? down|lights? off|lower (?:the )?lights)\b/.test(control))return {line:'Cabin lights dimmed.',action:'dim'}
    if(/\b(recentre|recenter|centre view|center view|look forward)\b/.test(control))return {line:'View centred.',action:'recenter'}
    if(/\b(unmute|sound on|audio on)\b/.test(control))return {line:'Sound enabled.',action:'unmute'}
    if(/\b(mute|sound off|audio off)\b/.test(control))return {line:'Sound muted.',action:'mute'}
    if(/\b(ephemeris|ephemerides|position data|planetary (?:data|positions)|astronomical data|jpl|how accurate|real positions|where.*positions.*from)\b/.test(s)){
      if(!active.solar)return {line:active.name+' is a '+active.classification+' system. I propagate the supplied orbital elements from '+active.source!.epoch+'. '+(active.binary?'Both massive components orbit their shared barycentre. ':'')+'The chart compresses distances. Perturbations and long-term stability are not modelled.'}
      const label=ephemerisLabel(f.t)
      return {line:label==='JPL DE440s'?'I use the JPL DE440s ephemeris and local planet-centre corrections for this date. The ship and chart share one clock. The chart compresses distances.':'I’m using '+label.toLowerCase()+' for this date. The full local JPL model covers 2019 to 2048.'}
    }
    if(/\b(pitch|steer|raise the nose|lower the nose|pull up)\b/.test(control)){
      const up=invertPitch()?'Down':'Up',down=invertPitch()?'Up':'Down'
      return {line:(f.trip?'Press B to take over first. ':'')+up+' arrow raises the nose. '+down+
        ' arrow lowers it. Left and right turn the ship. Release the arrows to hold your heading. To reverse pitch, open the pilot guide with ? and press P.'}
    }
    if(/\b(controls|pilot guide|keys|how (do i|to) fly)\b/.test(control))return {line:'Pilot guide',action:'guide'}
    if(/\b(land|landing|dock|teleport|warp|fast forward|skip)\b/.test(s))return {line:'I can set up a real-time approach to orbit. Choose a destination and confirm the route on Navigation.'}
    if(!active.solar){
      if(/\b(where (?:am i|are we)|current location|report position|where is the ship)\b/.test(s)){
        remember(f.nearest)
        return {line:report(f),live:true}
      }
      const answer=!place&&pct===undefined?surveyQuestion(f,s,i,named>=0,systemFocus,spoken):undefined
      if(answer){
        if(answer.world!==undefined)remember(answer.world)
        return answer
      }
    }
    if(f.anchor&&(named<0||named===f.anchor.body)&&!level&&pct===undefined&&/\b(?:our (?:current )?orbit|one orbit|one circuit|orbital period|this orbit)\b/.test(s)&&/\b(?:how long|period|how much time|duration|time for)\b/.test(s)){
      const a=f.anchor
      return {line:'A full circuit of '+bodies[a.body].name+' in this orbit takes '+duration(2*Math.PI*Math.sqrt(a.radius**3/bodies[a.body].mu))+'.'}
    }
    const stars=view&&(named<0||/\b(?:closest|nearest) star (?:to (?:earth|home|us|the sun))\b/.test(s))&&pct===undefined?starQuestion(f,s,view,motion):undefined
    if(stars)return stars
    const focus=context&&implied===undefined?previous!:i
    const calendar=pct===undefined&&!place?almanacQuestion(f,s,focus,level,names):undefined
    if(calendar){
      if(calendar.world!==undefined){remember(calendar.world);if(level)orbit=level}
      return calendar
    }
    const science=active.solar&&pct===undefined&&level===undefined?scienceQuestion(s,scienceContext??i,place?.body):undefined
    if(!place&&level===undefined&&!(science&&/\b(why|explain|causes?|colou?r|orange|red)\b/.test(s))){
      const observation=observe(f,s,focus,view,names)
      if(observation){
        if(observation.world!==undefined)remember(observation.world)
        return observation
      }
    }
    if(science){
      const {body}=science.topic
      const world=body<bodies.length?body:undefined
      if(world!==undefined)remember(world)
      scienceContext=body
      return {line:science.text??notes[body]??note(science.topic),world,science:science.topic}
    }
    if((pct===undefined&&/(%|per ?cent)/.test(s))||(pct!==undefined&&(!(pct>=.1&&pct<=100))))return {line:'Choose a speed from 0.1% to 100% of light speed.'}
    const turn=/\b(face|look (?:back )?(?:at|toward|towards)|point (?:the )?(?:bow|ship|nose)|turn (?:to|toward|towards))\b/.test(s)
    if(named>=0){
      remember(i)
      pass=place?.item.id
    }
    if(!place&&/\b(passes|sights|landmarks|overflights|what (?:can|could) (?:i|we) see)\b/.test(s)){
      remember(i)
      if(!passes[i].length)return {line:'There are no named passes at '+name+'. Choose an orbital height on Navigation.',world:i}
      return {line:'Passes at '+name+' include '+passes[i].map(p=>p.name).join(', ')+'. Choose one in Navigation or ask me to plot it.',world:i}
    }
    if(turn&&!place&&(named>=0||context)){
      if(!f.anchor)return {line:'The ship can turn toward a world while holding orbit. During a flight, use right-drag to look around or C for the exterior.'}
      return {line:'Choose Face '+name+' on Navigation to turn in place.',world:i,preview:chosen??100,turn:true}
    }
    const question=/\b(when|how long|time to|arrival|compare|if we|what if|eta|would(?! you)|duration|how soon)\b/.test(s)
    const course=/\b(plot|visit|return|take|go|navigate|course|chart|show|preview|fly|set|plan|route|travel|bring|engage|head|depart|lets|orbit around)\b/.test(s)||/^orbit /.test(s)
    const location=/\b(where|coordinates|latitude|longitude|light|daylight|sunlit|twilight|night|dark|darkness)\b/.test(s)
    const inquiry=/\b(tell|describe|about|what is|where is|daylight|sunlit|dark there)\b/.test(s)||
      !active.solar&&(location||/\b(whats|what|how|explain|story|history|lore|facts|information|gravity)\b/.test(s))
    const request=course||!!place&&!inquiry
    if(place&&!request&&!question&&pct===undefined&&level===undefined){
      const item=place.item
      if(!active.solar&&!location){
        const answer=surveyQuestion(f,s,i,true,false,spoken)??passNote(s,spoken,i,item.name)
        if(answer?.world===i)return {...answer,pass:item.id}
      }
      const plan=f.plan(i,light,arrivalLevel(i),item.id),estimate=plan.destination
      const note=plan.valid?passFrame(i,item.id,estimate.start,estimate.radius,f.weatherT).hint:plan.reason
      const region=!active.solar&&item.region?' · '+coordinates(item.region):''
      return {line:item.name+' is a pass at '+name+region+'. '+note+'. Preview the approach on the map.',world:i,pass:item.id}
    }
    if(!place&&f.trip&&(named===f.trip.body||(named<0&&!/\b(there|it|that|same)\b/.test(s)))&&question&&pct===undefined&&level===undefined&&
      !/\b(compare|would|if|instead|replan|departure)\b/.test(s))return {line:report(f),live:true}
    const currentTransfer=level!==undefined&&f.anchor!==null&&named<0&&!continuation
    const target=currentTransfer?f.anchor!.body:i
    const preparing=named>=0||context||pointed||currentTransfer||(f.trip&&pct!==undefined)
    if(preparing&&(request||question||pct!==undefined||level!==undefined)){
      remember(target)
      const to=bodies[target]
      if(level)orbit=level
      else if(!orbit&&target===f.trip?.body)orbit=levelFor(f.trip.destination)
      if(pct!==undefined)chosen=pct
      const altitude=orbit??arrivalLevel(target)
      const same=f.anchor?.body===target
      const sameHeight=same&&Math.abs(f.altitude-to.heights[altitude])<.01
      const passName=passFor(target,pass)?.name
      const stop=spokenName(target)+(passName?' · '+passName:'')
      if(!passName&&sameHeight&&question)return {line:'We’re already in orbit around '+to.name+', '+km(f.altitude)+(to.hole?' above the horizon radius':' above the surface')+'. Choose a different altitude on Navigation to transfer.',world:target}
      if(question||(!request&&pct!==undefined))return {
        line:'From here to '+stop+' at '+km(to.heights[altitude])+', including braking and orbit entry. Choose a speed to preview the route.',
        world:target,options:pct!==undefined?[pct]:[50,100],level:altitude,pass
      }
      const ceiling=pct??(continuation||context?chosen:undefined)??100
      chosen=ceiling
      return {line:stop.charAt(0).toUpperCase()+stop.slice(1)+' selected on Navigation. Confirm the flight plan to depart.',world:target,preview:ceiling,level:altitude,pass}
    }
    if(/\b(brake|brakes|braking|stop|slow down)\b/.test(s)&&/\b(how|what|can i|controls|safety|emergency)\b/.test(s)){
      return {line:'In assisted flight, release Space to brake. Press X to take over and brake in any mode. Automatic collision protection stays on in both assisted flight and drift.'}
    }
    if(/\b(drift|assistance|assist|manual)\b/.test(s)){
      return {line:'Press B to take over. Steer with the arrows and hold Space to fly. V switches between assisted flight and drift. Release Space to brake in assisted flight. In drift your momentum carries you on.'}
    }
    if(!active.solar){
      if(/\b(date|clock|utc|today)\b/.test(s))return {line:date(f.t)+' at '+clock(f.t)+' UTC. We’re flying in real time.'}
      if(named<0&&/\b(status|phase|how fast (?:are (?:we|you)|is (?:the|our) ship)|our speed|time remaining|position|altitude|where am i|our flight|eta|arrive|arrival|remaining|report)\b/.test(s))return {line:report(f),live:true}
      const knowledge=request?undefined:lore(spoken,i,named>=0)
      if(knowledge){
        if(knowledge.world!==undefined)remember(knowledge.world)
        return knowledge
      }
      const next=bodies[suggestedBody(f)]
      return {line:'I can describe '+active.name+' or prepare a flight. Try “Tell me about '+next.name+'” or “Plot a course to '+next.name+'”.'}
    }
    if(/\b(gravity|gravitational|weight)\b/.test(s)){
      const field=b.mu/(b.radius*b.radius)*1000
      return {line:name+' has a gravity of about '+(field<.01?field.toPrecision(3):field.toFixed(2))+' m/s² at its mean radius. At our distance its pull is '+(b.mu*1000/range**2).toPrecision(3)+' m/s².',world:i}
    }
    if(/\b(period|one orbit|orbital time|round trip)\b/.test(s)&&f.anchor&&(named<0||named===f.anchor.body)){
      const a=f.anchor
      return {line:'A full circuit of '+bodies[a.body].name+' in this orbit takes '+duration(2*Math.PI*Math.sqrt(a.radius**3/bodies[a.body].mu))+'.'}
    }
    if(named>=0||/\b(planet|facts|tell me|how far|how big|radius|diameter)\b/.test(s)){
      const fact=/\b(diameter|big|size)\b/.test(s)?'Mean diameter is '+km(2*b.radius)+'.':
        /\b(distance|far|how close)\b/.test(s)?'Our line-of-sight range to the centre of '+name+' is '+km(range)+'. Light covers that distance in '+duration(range/light)+'.':
        notes[i]
      return {line:fact,world:i}
    }
    if(/\b(date|clock|utc|today)\b/.test(s))return {line:date(f.t)+' at '+clock(f.t)+' UTC. We’re flying in real time.'}
    if(/\b(status|flight|where|phase|speed|fast|distance|time|eta|altitude|arrive|orbit|how long|remaining|position|report|heading|braking|travel|course)\b/.test(s))return {line:report(f)}
    if(request)return {line:'Which destination? Try “Plot a course to the Moon” or “Compare arrival times for Saturn”.'}
    return {line:'I can report our flight status, describe a planet or plan a route. Try “How far is Mars?” or “Take us to Saturn at half light speed”.'}
  }
  function reply(text:string){
    const result=interpret(text)
    if(result.system)reset()
    systemFocus=!!result.system
    return result
  }
  return {reply,reset}
}
export function almanac(f:Flight,i:number){
  const b=bodies[i],distance=km(f.position.distanceTo(center(i,f.t)))
  if(!active.solar){
    const scale=b.hole?'Horizon ':typeName(b)+' · radius '
    const radial=b.radius<10?quantity(b.radius)+' km':km(b.radius)
    const parent=b.parent!==undefined?'Orbits '+bodies[b.parent].name:b.barycentric?'Barycentric orbit':'System origin'
    return [scale+radial,distance+' to centre',parent]
  }
  return [b.name+' · radius '+km(b.radius),distance+' to centre',i===2?'Star':(helio(i,f.t).length()/au).toFixed(3)+' AU from Sun']
}
