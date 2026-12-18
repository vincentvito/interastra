import {inOrbit,orbitAccess} from '../orbitAccess.ts'

// Only the separate loopback test build enables this flag. Every
// route in the full site, including Moonshot and practice, uses the gate.
declare const __RALLY_PREVIEW__:boolean
const preview=__RALLY_PREVIEW__&&
  ['127.0.0.1','localhost','[::1]'].includes(location.hostname)

if(preview||orbitAccess(raw=>inOrbit(raw,'sol.moon'))){
  document.body.dataset.state='loading'
  void import('./main.ts')
}else{
  document.body.dataset.state='locked'
  document.title='Moon orbit required · Interastra'
  document.querySelector('#menu')!.remove()
  document.querySelector('#actions')!.remove()
  document.querySelector('#settings')!.remove()
  document.querySelector('footer')!.remove()
  document.querySelector<HTMLElement>('#panel')!.hidden=false
  document.getElementById('eyebrow')!.textContent='Moon experiences'
  document.getElementById('heading')!.textContent='Moon orbit required'
  document.getElementById('summary')!.textContent='Choose the Moon on the cockpit map and fly there at light speed or via wormhole. Moon Rally and Moonshot open once you arrive in orbit.'
  const link=document.createElement('a')
  link.href='/'
  link.id='go-flight'
  link.className='primary'
  link.textContent='Go to flight'
  document.querySelector('#panel')!.append(link)
}
