import {test} from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,sign} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import worker,{validate} from '../analytics/worker.mjs'
import catalog from '../src/catalogue.json' with {type:'json'}

const host='https://interastra.online'
function post(row,options={}){
  const body=JSON.stringify(row)
  const request=new Request(host+'/_metrics/event',{method:'POST',body,headers:{
    origin:host,'content-type':'application/json','content-length':String(body.length),'sec-fetch-site':'same-origin',
    'user-agent':'Mozilla/5.0 (iPhone) Mobile Safari/605.1.15','cf-connecting-ip':'192.0.2.1',...options}})
  request.cf={country:'AE'}
  return request
}
const bind=out=>({EVENTS:{writeDataPoint(point){out.push(point)}},RATE:{limit(){return {success:true}}}})

test('Only fixed event shapes and published worlds are accepted',()=>{
  for(const world of catalog)assert(validate(['world',world.id]))
  for(const row of [['arrival','Moon','first'],['arrival','Other system','repeat'],['usage','solar',60000,1800],['ready','preview',50],['page','creator','GitHub']])assert(validate(row))
  for(const row of [null,{},[],['__proto__',''],[{},'home'],['page','home','secret.example'],['page','play','Search','id'],
    ['usage','solar',100,501],['usage','solar',-1,9],['ready','preview',Infinity],['creator','private path'],['world','my-world'],['arrival','my planet'],['failure','Error at URL']])assert(!validate(row))
})
test('The collector stores coarse categories and keeps test traffic separate',async()=>{
  const out=[]
  for(const headers of [{},{'x-interastra-check':'1'}])assert.equal((await worker.fetch(post(['page','play','Search'],headers),bind(out))).status,204)
  assert.deepEqual(out[0],{indexes:['page'],blobs:['page','play','Mobile','live','AE','Search','Safari','iOS'],doubles:[0,0,0]})
  assert.equal(out[1].blobs[3],'check')
  assert.equal((await worker.fetch(post(['usage','solar',10000,300]),bind(out))).status,204)
  assert.deepEqual(out[2].doubles,[10000,300,0])
  assert.deepEqual(out[2].blobs.slice(4),['','','',''])
  await worker.fetch(post(['usage','solar',800,23],{'user-agent':'Browser InterastraQA/1'}),bind(out))
  assert.equal(out[3].blobs[3],'check')
  await worker.fetch(post(['arrival','Moon','first']),bind(out))
  assert.deepEqual(out[4].doubles,[0,0,1])
})
test('Opt out, cross-site, malformed, oversized and throttled requests never write',async()=>{
  const out=[],env=bind(out)
  for(const [headers,status] of [[{dnt:'1'},204],[{'sec-gpc':'1'},204],[{origin:'null'},403],[{'sec-fetch-site':'cross-site'},403],[{'content-length':'2048'},400],[{'content-type':'text/plain'},400]]){
    assert.equal((await worker.fetch(post(['cockpit','new'],headers),env)).status,status)
  }
  assert.equal((await worker.fetch(post(['arrival','secret']),env)).status,400)
  env.RATE.limit=()=>({success:false})
  assert.equal((await worker.fetch(post(['cockpit','new']),env)).status,429)
  assert.equal(out.length,0)
})
test('Report access requires a current signature covering the selected stream',async()=>{
  const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'})
  const calls=[]
  const env={VERIFY:publicKey.export({format:'jwk'}),REPORTS:{query(q){calls.push(q);return {data:[]}}}}
  const read=(authorization,origin='null')=>worker.fetch(new Request(host+'/_metrics/report',{headers:{origin,authorization}}),env)
  function signed(time){
    const msg='Report '+time+'.live'
    return msg+'.'+sign('sha256',Buffer.from(msg),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64')
  }
  const token=signed(Date.now())
  assert.equal((await read('',host)).status,403)
  for(const invalid of ['',signed(Date.now()-100000),token.replace('live','check'),token.replace('live','unexpected')])assert.equal((await read(invalid)).status,401)
  assert.equal(calls.length,0)
  const res=await read(token)
  assert.equal(res.status,200)
  assert.match(res.headers.get('cache-control'),/no-store/)
  assert.equal(calls[0].params.mode,'live')
  assert.match(calls[0].query,/events\.analyticsEngine\.interastra_events/)
})
test('Private signing material is excluded from the dashboard template',async()=>{
  const template=await readFile(new URL('../analytics/dashboard.html',import.meta.url),'utf8')
  assert.match(template,/const key=\/\*PRIVATE_KEY\*\/null/)
  assert.doesNotMatch(template,/BEGIN PRIVATE KEY|<script src=/)
})

test('New events accept only coarse milestones, bounded times and fixed destinations',()=>{
  for(const row of [['step','open'],['step','map'],['step','resume'],['step','arrived'],['firstTarget','Moon'],['firstTarget','Other system'],
    ['exit','loading'],['phase','compact',784],['phase','scenery',600000],['cancel','replan'],['donate','custom'],
    ['wormhole','crossed'],['gameStart','moonshot'],['gameFinish','saturn-run']])assert.ok(validate(row))
  for(const row of [['step','map','id'],['firstTarget','User planet'],['phase','unknown',200],['phase','build',-1],['phase','scenery',600001],
    ['phase','compact',1.1],['gameStart','other'],['exit','other'],['donate','five',42],['wormhole','file']])assert(!validate(row))
})
test('Successful load timing bands and automated traffic stay separate from page referrers',async()=>{
  const out=[],env=bind(out)
  for(const [ms,band] of [[0,'under2'],[2000,'2to4'],[4000,'4to7'],[7000,'7to10'],[10000,'7to10'],[10001,'10to20'],[20001,'over20']]){
    await worker.fetch(post(['ready','solar',ms]),env)
    assert.equal(out.at(-1).blobs[5],band)
    assert.deepEqual(out.at(-1).doubles,[ms,0,0])
  }
  for(const ua of ['HeadlessChrome/159.0','Playwright','Googlebot/2.1']){
    await worker.fetch(post(['step','open'],{'user-agent':ua}),env)
    assert.equal(out.at(-1).blobs[3],'check')
    assert(!JSON.stringify(out.at(-1)).includes(ua))
  }
})
test('Report query weights metrics by _sample_interval and flags partial at 50000 groups',async()=>{
  const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'})
  const calls=[]
  let rowCount=49999
  const env={VERIFY:publicKey.export({format:'jwk'}),REPORTS:{query(q){calls.push(q);return {data:Array.from({length:rowCount},()=>({}))}}}}
  function signed(time){
    const msg='Report '+time+'.live'
    return msg+'.'+sign('sha256',Buffer.from(msg),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64')
  }
  const read=()=>worker.fetch(new Request(host+'/_metrics/report',{headers:{origin:'null',authorization:signed(Date.now())}}),env)

  const belowRes=await read()
  assert.equal(belowRes.status,200)
  const belowJson=await belowRes.json()
  assert.equal(belowJson.partial,false)

  rowCount=50000
  const atLimitRes=await read()
  assert.equal(atLimitRes.status,200)
  const atLimitJson=await atLimitRes.json()
  assert.equal(atLimitJson.partial,true)

  const query=calls[0].query
  assert.match(query,/sum\(_sample_interval\)\s+AS\s+n\b/)
  assert.match(query,/sum\(double1\s*\*\s*_sample_interval\)\s+AS\s+ms\b/)
  assert.match(query,/sum\(double2\s*\*\s*_sample_interval\)\s+AS\s+frames\b/)
  assert.match(query,/sum\(double3\s*\*\s*_sample_interval\)\s+AS\s+firsts\b/)
  assert.match(query,/LIMIT\s+50000\b/)
  assert.doesNotMatch(query,/count\(\*\)|LIMIT\s+10000\b/)
})
