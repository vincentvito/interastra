export function isClockOrigin(){
  return location.origin==='https://interastra.online'||['127.0.0.1','localhost','[::1]'].includes(location.hostname)
}

export class InvalidTicket extends Error {}

export async function postFlight(endpoint:string,body:unknown){
  const res=await fetch('/_flight/'+endpoint,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body),signal:AbortSignal.timeout(3500),credentials:'omit',cache:'no-store',redirect:'error'})
  if(!res.ok){
    if(res.status===403)throw new InvalidTicket()
    throw Error('Timing unavailable')
  }
  const data=await res.json()
  if(!Number.isSafeInteger(data?.now))throw Error('Missing server clock')
  return data
}

let pendingTime:Promise<{now:number,at:number}>|undefined

export function warmClock(){
  pendingTime??=postFlight('time',{}).then(data=>({now:data.now as number,at:performance.now()}))
  // Prevent unhandled rejection if startup aborts before FlightClock consumes it.
  void pendingTime.catch(()=>{})
  return pendingTime
}

export function consumeWarmClock(){
  const next=pendingTime
  pendingTime=undefined
  return next
}
