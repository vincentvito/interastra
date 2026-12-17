// Only presentation is adaptive. Timings never enter flight or ephemeris math.
export const modes=['auto','fine','standard','economy'] as const
export type Quality=typeof modes[number]
export function quality(value:unknown):Quality{
  return modes.find(k=>k===value)??'auto'
}
const UHD=3840*2160
const stage=[1,.9,.8,.71,.63,.55,.48,.422] as const
const counts=[10,10,9,9,8,7,6,6] as const

export function raster(mode:Quality,tier:number,width:number,height:number,density:number,edge=8192){
  width=Math.max(1,width);height=Math.max(1,height)
  const index=mode==='auto'?Math.min(stage.length-1,Math.max(0,tier)):0
  const native=Math.max(1,Math.min(2,density||1))
  // Keep automatic mode within the 30 FPS web budget.
  const limit=mode==='auto'?1600*900:mode==='economy'?1920*1080:mode==='fine'?4096*2304:UHD
  const requested=mode==='fine'?Math.max(1.5,native):mode==='auto'?native:1
  const max=Math.min(Math.sqrt(limit/(width*height)),edge/width,edge/height,requested)
  const min=mode==='auto'?Math.min(.65,Math.sqrt(768*432/(width*height))):max
  const scale=Math.min(max,Math.max(max*stage[index],min))
  return {
    width:Math.max(1,Math.floor(width*scale+1e-5)),
    height:Math.max(1,Math.floor(height*scale+1e-5)),
    samples:mode==='economy'?6:counts[index]
  }
}

export class FrameBudget {
  tier=0
  private previous=0
  private span=0
  private frames=0
  private slow=0
  private missed=0
  private recovery=0
  private nextIncrease=0
  private scene=-1
  private lastUp=-Infinity
  private hold=0
  private clear(){
    this.span=this.frames=this.slow=this.missed=0
  }
  reset(now:number,keep=false){
    if(!keep)this.tier=0
    this.previous=0
    this.recovery=0
    this.hold=now+2200
    this.nextIncrease=now
    this.lastUp=-Infinity
    this.clear()
  }
  observe(now:number,suspend=false,scene=0){
    if(this.scene!==scene){
      this.scene=scene;this.nextIncrease=now
      this.lastUp=-Infinity;this.recovery=0;this.clear()
    }
    const dt=now-this.previous
    this.previous=now
    if(suspend||dt<=0||dt>300||now<this.hold){
      this.clear();this.recovery=0
      return false
    }
    // Clip a single large hitch, such as an image decode. Require sustained
    // load across a full window and use hysteresis for the reverse step.
    this.span+=Math.min(dt,60)
    this.frames++
    if(dt>38)this.slow++
    if(dt>48)this.missed++
    if(this.span<3600)return false
    const mean=this.span/this.frames,late=this.slow/this.frames,missed=this.missed/this.frames
    this.clear()
    if(mean>36.5&&late>.114&&this.tier<stage.length-1){
      this.tier+=mean>46&&this.tier<stage.length-2?2:1
      this.nextIncrease=now+(now-this.lastUp<9900?300000:34000)
      this.hold=now+550
      this.recovery=0
      return true
    }
    // Fractional refresh ratios can spread a 33 ms interval over multiple callbacks.
    // Require near-30 cadence and rare missed frames over four windows
    // before a recovery. Repeated long frames still hold the lower tier.
    const steady=mean<34.2&&missed<.015
    if(steady&&now>this.nextIncrease)this.recovery++
    else this.recovery=0
    if(this.recovery>=4&&this.tier>0){
      this.tier--;this.lastUp=now;this.hold=now+650
      this.recovery=0
      return true
    }
    return false
  }
}

// The sharpest outflow in a storm gets a finer integration grid when
// there is spare fill rate. Never add work during an adaptive reduction.
export function weatherDetail(mode:Quality,tier:number,pixels:number){
  if(mode==='fine')return 12
  if(mode==='economy'||mode==='auto')return 0
  return pixels<=4_100_000?12:pixels<=5_400_000?6:0
}
// With the narrower exterior lens a storm can span most of the screen.
// Budget the extra weather samples before dropping native hull resolution.
// Keep the full base grid and the second lighting sample at 1440p.
export function exteriorWeather(mode:Quality,pixels:number,steps:number,extra:number){
  if(mode!=='auto')return {steps,extra}
  const ceiling=pixels<=2_100_000?12:pixels<=3_000_000?7:pixels<=4_100_000?4:0
  return {steps:pixels>4_100_000?Math.min(10,steps):steps,extra:Math.min(extra,ceiling)}
}
// Cloud radiance and transmission can be integrated on a separate grid
// when a full-screen atmosphere is missing frames. Standard and Fine use
// the direct path, as does any device lacking HDR render targets.
const cloudGrid=[663552,589824,518400,442368,373248,331776,259200,207360] as const
export function cloudBudget(mode:Quality,tier:number){
  if(mode==='economy')return 331776
  if(mode!=='auto')return 0
  return cloudGrid[Math.min(7,tier)]
}
export function resolution(canvas:HTMLCanvasElement,maxEdge:number,apply:(w:number,h:number,samples:number,weatherExtra:number)=>void){
  let mode:Quality='auto',density=0
  let samples=0
  const budget=new FrameBudget()
  const touch=matchMedia('(pointer:coarse)').matches
  function fit(){
    density=devicePixelRatio
    const r=raster(mode,budget.tier,innerWidth,innerHeight,density,maxEdge)
    samples=r.samples
    apply(r.width,r.height,samples,weatherDetail(mode,budget.tier,r.width*r.height))
    canvas.dataset.quality=mode
    canvas.dataset.tier=String(budget.tier)
    canvas.dataset.samples=String(samples)
  }
  function resize(){
    budget.reset(performance.now());fit()
  }
  addEventListener('resize',resize)
  resize()
  return {
    get mode(){return mode},
    get fullSurvey(){return mode==='fine'||mode==='standard'||mode==='auto'&&!touch&&budget.tier<3},
    get cloudPixels(){return cloudBudget(mode,budget.tier)},
    set(value:unknown){
      const next=quality(value)
      if(next!==mode){mode=next;resize()}
    },
    readout:()=>canvas.width+' × '+canvas.height,
    frame(now:number,suspend:boolean,scene:number){
      if(density!==devicePixelRatio){resize();return}
      if(mode==='auto'&&budget.observe(now,suspend,scene))fit()
    }
  }
}
export type Display=ReturnType<typeof resolution>
