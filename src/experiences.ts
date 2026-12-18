import type {Level} from './universe/physics.ts'

// A suggested plan is only a set of chart inputs. The pilot remains free
// to edit it, close the chart or keep an existing course.
type Stop={
  key:string,body?:string,title:string,description:string,icon:string
  level?:Level,pass?:string,here?:string,action?:string
}
export const earthrise={
  key:'earthrise',body:'sol.moon',title:'Earthrise',level:'low',pass:'earthrise',
  description:'See Earth rise over the lunar horizon',
  icon:`<defs>
    <linearGradient id="earth-light" x2=".25" y2="1"><stop stop-color="#d7f3ff"/><stop offset=".35" stop-color="#67bff1"/><stop offset="1" stop-color="#162949"/></linearGradient>
    <linearGradient id="lunar-light" x2=".1" y2="1"><stop stop-color="#edf3f6"/><stop offset="1" stop-color="#697785" stop-opacity="0"/></linearGradient>
  </defs>
  <circle cx="28" cy="22" r="13" fill="url(#earth-light)" stroke="#beeaff" stroke-width=".8"/>
  <path d="M17 19q6-1 7-6l6 1 3 4 5 1M22 25l4-2 7 3" opacity=".73" stroke-width="2.2"/>
  <path d="M2 40Q28 24 54 40v10H2Z" fill="url(#lunar-light)" stroke="none"/>
  <path d="M2 40Q28 24 54 40"/><path class="accent" d="M43 8h7m-3.5-3.5v7M7 23h3"/>`
} as const
export const experiences=[
  earthrise,
  {key:'impact',body:'sol.earth',title:'Asteroid impact',level:'standard',here:'Watch now',
    description:'25 km asteroid · Simulation · One bright flash',
    icon:`<defs>
      <radialGradient id="impact-limb" cx=".61" cy="0" r=".8"><stop stop-color="#ffcd8c"/><stop offset=".32" stop-color="#b46e42"/><stop offset="1" stop-color="#5579ad" stop-opacity="0"/></radialGradient>
    </defs>
    <path d="M3 46Q23 25 53 38V51H3Z" fill="url(#impact-limb)" stroke="none"/>
    <path d="M3 46Q23 25 53 38"/><path d="M6 8l15 17m-5-20 12 15M4 15l12 13" opacity=".55"/>
    <path class="accent" d="M14 12l15 10 2 5-4 3-5-2ZM35 35l2-12m1 12 9-7m-16 6-13-4"/>
    <circle cx="34" cy="35" r="2.5" fill="#fff3cf" stroke="none"/>`},
  {key:'wormhole',title:'Wormhole',action:'Choose system',
    description:'Jump to another star system or black hole',
    icon:`<ellipse class="accent" cx="28" cy="28" rx="11" ry="18"/>
      <ellipse cx="28" cy="28" rx="6" ry="11" opacity=".6"/>
      <path d="M4 28h13m22 0h13M10 14q9 5 11 14-2 9-11 14M46 14q-9 5-11 14 2 9 11 14" opacity=".55"/>
      <circle cx="28" cy="28" r="2.2" fill="currentColor" stroke="none"/>`},
  {key:'lunar',body:'sol.moon',title:'Moon games',description:'Moon Rally and Moonshot',here:'Choose game',
    icon:`<circle cx="28" cy="28" r="19"/><path d="M29 9c-13 8-13 30 0 38" opacity=".55"/>
      <circle cx="33" cy="21" r="4.3"/><circle cx="27" cy="34" r="2.6"/><path d="M44 38a5 5 0 0 1 3-9"/>
      <path class="accent" d="M11 12h8m-4-4v8"/>`},
  {key:'rings',body:'sol.saturn',title:'Saturn Run',description:'Race through the rings of Saturn',pass:'rings',level:'standard',here:'Play now',
    icon:`<g transform="rotate(-28 28 28)">
      <circle cx="28" cy="28" r="15"/>
      <path class="accent" d="M13.5 24C6 25 2 26.4 2 28c0 3 11.6 5.5 26 5.5S54 31 54 28c0-1.6-4-3-11.5-4"/>
      <path d="M15 20q13 3.5 26 0M17.8 39q10.2 2 20.4 0" opacity=".55"/></g>`},
  {key:'storm',body:'sol.jupiter',title:'Great Red Spot',description:'Fly over Jupiter’s giant storm',level:'standard',pass:'spot',
    icon:`<circle cx="28" cy="28" r="20"/><path d="M13 15q13 6 30 0M8 24q20 6 40 0M9 34q4 2 9 1m21 0 8-2M14 42q14 4 28 0"/>
      <ellipse class="accent" cx="29" cy="34" rx="8" ry="4"/><path class="accent" d="M26 34h5"/>`},
  {key:'lights',body:'sol.earth',title:'Northern lights',description:'Trace Earth’s polar aurora',level:'low',pass:'aurora',
    icon:`<path d="M5 41q23-15 46 0M10 46q18-10 36 0"/><path class="accent" d="m9 23 9-10 4 9 12-12 4 10 10-7M10 29l6-7 4 6 12-11 4 10 10-7"/>`},
  {key:'bennu',body:'sol.bennu',title:'Visiting Bennu',description:'Explore a boulder-strewn asteroid',here:'View Bennu',
    icon:`<path d="m10 25 8-10 9-5 10 4 9 11 1 6-10 11-11 4-12-8-5-8Z"/>
      <path d="m10 25 12-3 15-8m-15 8 4 10 12 3 9-4m-21 1-12 6m12-6v14m12-11-1 7" opacity=".55"/>
      <path class="accent" d="M11 34C1 43 6 46 21 41M45 20c10-8 2-10-5-8"/>`}
] as const satisfies readonly Stop[]
export type Experience=Stop & {key:typeof experiences[number]['key']}

// Only a newly boarded Earth orbit can offer the introduction. Its lifetime
// belongs to this page. Resumes, reset, custom systems and takeovers skip it.
export function invitation(){
  let available=true,until=0
  return {
    offer(now:number){
      if(!available)return
      available=false
      until=now+45000
    },
    dismiss(){available=false;until=0},
    visible(now:number){return now<until}
  }
}
