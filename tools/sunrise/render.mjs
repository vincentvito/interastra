// From the website root, run node tools/sunrise/render.mjs with Playwright
// Chromium and FFmpeg (libx264) available. Set FFMPEG to override the binary.
import {createServer} from 'vite'
import {chromium} from 'playwright'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {writeFile} from 'node:fs/promises'

const server=await createServer({server:{host:'127.0.0.1',port:4598,strictPort:true,hmr:false}})
await server.listen()
const url=server.resolvedUrls.local[0]
const browser=await chromium.launch({args:process.platform==='darwin'?['--use-gl=angle','--use-angle=metal']:[]})
try{
  if(!process.argv.includes('--posters')){
    const page=await browser.newPage()
    page.on('pageerror',e=>console.error(e.message))
    await page.goto(url+'#worlds')
    const fps=24,duration=16
    await page.evaluate(async ()=>{
      const {camera}=await import('/tools/sunrise/camera.js')
      window.shot=await camera(768,1024)
    })
    const frame=async (t,quality=.97)=>Buffer.from(await page.evaluate(
      ([t,d,q])=>window.shot(t,t-d,q),[t,duration,quality]),'base64')
    await writeFile('public/views/sunrise.jpg',await frame(8,.86))
    const encoder=spawn(process.env.FFMPEG||'ffmpeg',[
      '-hide_banner','-loglevel','error','-framerate',String(fps),'-f','image2pipe','-vcodec','mjpeg','-i','pipe:0',
      '-an','-vf','scale=in_range=full:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p',
      '-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',
      '-vcodec','libx264','-preset','slow','-crf','25','-movflags','+faststart','-y','public/views/sunrise.mp4'
    ],{stdio:['pipe','inherit','inherit']})
    const done=once(encoder,'close')
    // The last 1.5 s dissolve into the lead-in before frame zero.
    for(let i=0;i<duration*fps;i++){
      if(!encoder.stdin.write(await frame(1.5+i/fps)))await once(encoder.stdin,'drain')
    }
    encoder.stdin.end()
    if((await done)[0]!==0)throw Error('Sunrise encoding failed')
    await page.close()
  }
  if(!process.argv.includes('--video')){
    for(const [name,width,height] of [['wide',1920,1080],['tablet',900,1080],['tall',840,1664]]){
      const page=await browser.newPage({viewport:{width,height}})
      await page.goto(url)
      await page.waitForSelector('#orbit.ready')
      await page.click('#motion')
      await page.addStyleTag({content:'header,.hero-inner{visibility:hidden!important}.hero:after{display:none!important}#orbit-view{transition:none!important}'})
      await page.locator('#orbit').screenshot({path:'public/views/orbit-'+name+'.jpg',quality:89})
      await page.close()
    }
  }
}finally{await browser.close();await server.close()}
