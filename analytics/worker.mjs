// This Worker owns only /_metrics/*, independently of all static site deployments.
const root = 'https://interastra.online'
const places=['Earth','Moon','Sun','Mercury','Venus','Mars','Jupiter','Saturn','Uranus','Neptune','Bennu','Other system']
const games=['saturn-run','moon-rally','moonshot']
const allowed = {
  earthrise:['offered','preview','engaged','arrived','games'],
  experience:['menu','earthrise','impact','wormhole','lunar','rings','storm','lights','bennu'],
  fallback:['archive'],phase:['compact','archive','build','scenery'],
  step:['open','new','resume','map','engaged','arrived'],
  firstTarget:places,exit:['loading','before-boarding'],cancel:['takeover','replan','reset'],
  wormhole:['opened','crossed'],donate:['cockpit','menu','five','ten','custom'],
  gameStart:games,gameFinish:games,
  page:['home','creator','play','library','preview'],
  play:['hero','nav','link'], cockpit:['new','resume'], ready:['solar','preview'],
  start:['solar','preview'], course:['solar','preview','other'],
  arrival:places,
  failure:['graphics','orbits','startup','preview','library','render','context','scenery'],
  creator:['kit','tools','examples','source','evaluations'],
  world:['trappist-1','iridal','glass-sea','pale-wake','salt-loom','proxima-flint','still-measure','lacemakers','last-tide','still-measure-answering-seas','winter-without-noon','kiln-sound','corona-noctis','the-long-supper','caleta','other'],
  usage:['solar','preview']
}
const sources=['Direct or unknown','Internal','Search','Reddit','YouTube','Instagram','Facebook','TikTok','X','GitHub','Other']
const between=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max
export function validate(row){
  if(!Array.isArray(row))return false
  const [event,detail,a,b]=row
  if(typeof event!=='string'||!Object.hasOwn(allowed,event)||!allowed[event].includes(detail))return false
  if(event==='usage')return row.length===4&&between(a,300000)&&a>0&&between(b,Math.ceil(a*.5)+1)
  if(event==='ready'||event==='phase')return row.length===3&&between(a,600000)
  if(event==='arrival')return row.length===3&&(a==='first'||a==='repeat')
  if(event==='page')return row.length===3&&sources.includes(a)
  return row.length===2
}
function deviceInfo(agent){
  const device=/iPad|Tablet|Android(?!.*Mobile)/i.test(agent)?'Tablet':/Mobile|iPhone|Android/i.test(agent)?'Mobile':'Desktop'
  const browser=/Edg/i.test(agent)?'Edge':/Firefox|FxiOS/i.test(agent)?'Firefox':/Chrome|CriOS/i.test(agent)?'Chrome':/Safari/i.test(agent)?'Safari':'Other'
  const os=/Android/i.test(agent)?'Android':/iPhone|iPad|iPod/i.test(agent)?'iOS':/Windows/i.test(agent)?'Windows':/Macintosh/i.test(agent)?'macOS':/Linux/i.test(agent)?'Linux':'Other'
  return {device,browser,os}
}
const empty=status=>new Response(null,{status,headers:{'Cache-Control':'no-store'}})
async function ingest(req,env){
  const h=req.headers
  if(h.get('origin')!==root||h.get('sec-fetch-site')&&h.get('sec-fetch-site')!=='same-origin')return empty(403)
  if(h.get('dnt')==='1'||h.get('sec-gpc')==='1')return empty(204)
  if(h.get('content-type')!=='application/json'||!between(Number(h.get('content-length')),256)||!h.has('content-length')||h.has('content-encoding'))return empty(400)
  const row=await req.json().catch(()=>null)
  if(!validate(row))return empty(400)
  // Only Cloudflare's transient rate limiter sees this key. Never write it to the dataset.
  if(!(await env.RATE.limit({key:h.get('cf-connecting-ip')||'unknown'})).success)return empty(429)
  const [event,detail,a,b]=row
  const agent=h.get('user-agent')||''
  const check=h.get('x-interastra-check')==='1'||agent.endsWith(' InterastraQA/1')||/HeadlessChrome|Playwright|Googlebot|bingbot/i.test(agent)
  const {device,browser,os}=deviceInfo(agent)
  const country=req.cf?.country||'XX',page=event==='page'
  // Store a fixed histogram in an otherwise unused field on ready events.
  const band=event!=='ready'?'':a<2000?'under2':a<4000?'2to4':a<7000?'4to7':a<=10000?'7to10':a<=20000?'10to20':'over20'
  env.EVENTS.writeDataPoint({
    indexes:[event],
    blobs:[event,detail,device,check?'check':'live',
      page&&/^[A-Z]{2}$/.test(country)?country:'',page?a:band,page?browser:'',page?os:''],
    doubles:[typeof a==='number'?a:0,b||0,Number(event==='arrival'&&a==='first')]
  })
  return empty(204)
}
async function report(req,env){
  // Never accept SQL, date expressions, or arbitrary dataset names from the browser.
  const [stamp,mode,signature]=String(req.headers.get('authorization')).split('.')
  if(!/^Report \d{13}$/.test(stamp)||!['live','check'].includes(mode)||!signature||Math.abs(Date.now()-Number(stamp.slice(7)))>90000)return empty(401)
  try{
    const key=await crypto.subtle.importKey('jwk',env.VERIFY,{name:'ECDSA',namedCurve:'P-256'},false,['verify'])
    const ok=await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,Uint8Array.from(atob(signature),c=>c.charCodeAt(0)),new TextEncoder().encode(stamp+'.'+mode))
    if(!ok)return empty(401)
  }catch{return empty(401)}
  try{
    // Exclude pre-launch diagnostics, including unload beacons that
    // outlived the browser's original test request interception.
    const windowStart=new Date(Date.now()-29*86400000).toISOString().slice(0,10)+'T00:00:00Z'
    const launch='2026-12-14T08:15:20Z'
    const start=mode==='live'&&windowStart<launch?launch:windowStart
    const {data}=await env.REPORTS.query({query:`SELECT toDate(timestamp) AS day, blob1 AS kind, blob2 AS detail, blob3 AS device, blob5 AS country, blob6 AS source, blob7 AS browser, blob8 AS os, sum(_sample_interval) AS n, sum(double1 * _sample_interval) AS ms, sum(double2 * _sample_interval) AS frames, sum(double3 * _sample_interval) AS firsts
      FROM events.analyticsEngine.interastra_events
      WHERE timestamp >= $start AND blob4 = $mode
      GROUP BY day, kind, detail, device, country, source, browser, os LIMIT 50000`,params:{start,mode}})
    return Response.json({data,at:Date.now(),partial:data.length>=50000},{headers:{'Cache-Control':'private, no-store'}})
  }catch{return empty(503)}
}
export default {
  async fetch(req,env){
    const url=new URL(req.url)
    if(url.origin!==root||url.search)return empty(404)
    if(url.pathname==='/_metrics/event'&&req.method==='POST')return ingest(req,env)
    if(url.pathname!=='/_metrics/report')return empty(404)
    if(req.headers.get('origin')!=='null')return empty(403)
    const res=req.method==='OPTIONS'?empty(204):req.method==='GET'?await report(req,env):empty(405)
    res.headers.set('Access-Control-Allow-Origin','null')
    res.headers.set('Access-Control-Allow-Methods','GET')
    res.headers.set('Access-Control-Allow-Headers','Authorization')
    return res
  }
}
