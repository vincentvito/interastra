const layer=document.getElementById('startup')!
const text=document.getElementById('status-line')!
const retry=document.getElementById('retry') as HTMLButtonElement
const films=document.getElementById('watch-films') as HTMLAnchorElement|null
const meter=document.getElementById('load-progress') as HTMLProgressElement
const percent=document.getElementById('load-percent')!
const size=document.getElementById('load-size')!
const time=document.getElementById('load-time')!
let dismiss=0,waiting=0
retry.onclick=()=>location.reload()

// The percentage covers the work needed to start flying. High-resolution
// surveys continue streaming after the first frame and never hold the pilot.
export function progress(value:number,line:string){
  if(layer.hidden||!retry.hidden||value<meter.value)return
  clearTimeout(waiting)
  if(text.textContent!==line)text.textContent=line
  meter.value=value
  percent.textContent=value+'%'
  size.textContent=time.textContent=''
}

export function orbitProgress(){
  const start=performance.now()
  let last=-1,previousTotal=0
  progress(5,'Loading orbital data')
  function watchTransfer(){
    clearTimeout(waiting)
    waiting=window.setTimeout(()=>{
      time.textContent='Waiting for data'
      last=-1
    },3500)
  }
  watchTransfer()
  return (loaded:number,total:number)=>{
    if(!retry.hidden)return
    if(previousTotal&&previousTotal!==total){
      meter.value=5;last=-1
    }
    previousTotal=total
    if(loaded===total){progress(78,'Verifying flight data');return}
    const value=5+Math.floor(72*loaded/total)
    if(value===last){watchTransfer();return}
    last=value
    progress(value,'Loading orbital data')
    watchTransfer()
    size.textContent=(loaded/1e6).toFixed(1)+' / '+(total/1e6).toFixed(1)+' MB'
    // Estimate only the active download, after enough bytes have arrived.
    const seconds=(performance.now()-start)/1000
    if(seconds>=1&&loaded>total*.04){
      const left=Math.ceil(seconds*(total-loaded)/loaded)
      time.textContent=left>90?'~'+Math.ceil(left/60)+' min left':'~'+left+' s left'
    }
  }
}

export function flightReady(){
  progress(100,'Flight deck ready')
  layer.classList.add('ready')
  dismiss=window.setTimeout(()=>status(''),280)
}

export function status(line:string,action=false,label='Try again',busy=!!line&&!action){
  clearTimeout(dismiss)
  clearTimeout(waiting)
  layer.classList.remove('ready')
  text.textContent=line
  layer.hidden=!line
  if(films)films.hidden=true
  retry.textContent=label
  retry.hidden=!action
  layer.setAttribute('aria-busy',busy?'true':'false')
  if(action)retry.focus({preventScroll:true})
}
export function failedGraphics(options?:{persistent?:boolean,message?:string}){
  const persistent=!!options?.persistent
  status(options?.message??'Interastra needs WebGL 2. Enable hardware acceleration or try another browser on this device.',!persistent,'Try again',false)
  if(films){
    films.hidden=false
    if(persistent)films.focus({preventScroll:true})
  }
}
