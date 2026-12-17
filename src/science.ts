// Offline reference and small, bounded topic selector. The optional model
// can phrase an explanation but never produces a command or a flight fact.
import notes from './science.json' with {type:'json'}
import {references} from './observing.ts'

export type Topic={body:number,card:number,related?:number}
const stop=new Set('what are why where does how the from there only this that have would could between its and can you about which me they these those more any with our for now will was very were name them different tell'.split(' '))
const token=(s:string)=>s.replace(/(?:ies|s)$/,'').replace(/(?:ing|ed)$/,'')
const keys=(s:string)=>new Set(s.split(/[^a-z]+/).filter(w=>w.length>2&&!stop.has(w)).map(token))
const index=notes.map(world=>world.notes.map(note=>keys(note.keywords)))
const flightTopic=notes.findIndex(n=>n.name==='Flight')
const iconic:[RegExp,number][]=[
  [/\b(aurora\w*|sunset|sunrise|hurricane|storm|northern lights|southern lights|isabel|atmosphere of earth|city lights)\b/,0],
  [/\b(earthshine|earthrise|tycho|libration|maria|far side|phases)\b/,1],
  [/\b(sunspots?|prominences?|photosphere|solar flares?|granules?|fusion)\b/,2],
  [/\b(caloris)\b/,3],[/\b(olympus|marineris)\b/,5],[/\b(red spot|jovian|belts and zones)\b/,6],
  [/\b(cassini|hexagon|mimas|encke|rings)\b/,7],
  [/\b(microgravity|weightless\w*|float\w*|relativity|time dilation|vacuum|stellar|stars|streak\w*|(?:space|sky) (?:so )?(?:dark|black))\b/,flightTopic]
]
export function scienceQuestion(s:string,context:number,landmark?:number){
  if(!/\b(whats?|why|how|does|do|is|are|can|could|tell|explain|describe|facts?|learn|more|about|which|where did|compare the)\b/.test(s))return
  if(/\b(guide|controls?|manual|drift|press|stop|slow down|brakes?|braking|land|landing|keys?|sound|lights off|turn (?:to|towards?|the ship)|reset|recenter|board|look back|take over|take me|take us|assist|course|trip|fly|go|plot|flight|show|travel|journey|arrival|eta|arrive|autopilot|when|how long (?:to|until|would|will|if|before|at|for us)|how fast|time to|how soon|will we|if we|which direction|how far|how big|how close|current|diameter|radius|bearing|where is|looking at|see ahead|straight ahead|whats ahead|in front of|below us|above us|through the|how much.*lit|distance|status|heading|ephemeris|coordinates|period|passes|landmarks|what can (?:i|we) see)\b/.test(s))return
  const bodies=references(s)
  const inferred=iconic.find(([re])=>re.test(s))?.[1]
  const general=/\bspeed limit\b/.test(s)||/\b(light speed|speed of light)\b/.test(s)&&/\b(real|really|possible|actually|faster)\b/.test(s)
  const body=general?flightTopic:landmark??bodies[0]??inferred??context
  // If a second body is the subject of a known comparison, include both
  // source groups. Keep a lunar or planetary moon out of navigation.
  const related=bodies.find(id=>id!==body)
  const words=keys(s.replace(/\b(earth|moon|sun|mercury|venus|mars|jupiter|saturn|uranus|neptune|bennu)\b/g," "))
  const scores=index[body].map((terms,i)=>{
    let score=0
    for(const word of words)if(terms.has(word))score+=word.length>4?3:2
    return {score,i}
  }).sort((a,b)=>b.score-a.score)
  const best=scores[0]
  const explicit=bodies.length||inferred!==undefined||landmark!==undefined
  const curious=/\b(facts?|tell me more|why|explain|what else|describe|tell me about|what is it|how does|how do they|whats it like)\b/.test(s)
  if(!best.score&&(!explicit&&!curious||/\b(speed|date|utc|altitude|clock|orbit|gravity|weight|position|how much|how long|where|when|time|height|light travel)\b/.test(s)))return
  if(!explicit&&!best.score&&!/\b(more|else|it|its|that|they|them|this|there|here)\b/.test(s))return
  if(!explicit&&!curious&&!/\b(are|is|how|what|which|does|do)\b/.test(s))return
  if(!general&&body!==flightTopic&&/\b(altitude|flight|gravity|speed|period|light to|light from|light take|travel time|how long.*to reach)\b/.test(s))return
  const topic:Topic={body,card:best.i,related}
  return {topic,text:best.score?notes[body].notes[best.i].text:undefined}
}
export const note=(topic:Topic)=>notes[topic.body].notes[topic.card].text
