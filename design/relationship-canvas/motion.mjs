// Film the local review page with a visible pointer. No application data is used.
import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const tmp = await mkdtemp(join(tmpdir(),'relation-canvas-preview-'))
const browser = await chromium.launch()
try {
  const size = {width:1360,height:868}
  const page = await browser.newPage({viewport:size,recordVideo:{dir:tmp,size},offline:true})
  const video = page.video()
  const wait = t => page.waitForTimeout(t)
  await page.goto(new URL('index.html?layout=normal',import.meta.url).href)
  await page.evaluate(()=>{
    const el=document.createElement('div')
    el.id='pointer'
    el.style.cssText='position:fixed;width:18px;height:24px;top:0;left:0;pointer-events:none;z-index:200;filter:drop-shadow(0px 2px 2px #0008);color:white'
    el.innerHTML='<svg viewBox="0 0 18 24" style="width:18px;height:24px"><path d="M1 1 16 15 9.4 15.4 13 21.5 10 23 6.5 16.5 1 21Z" fill="white" stroke="#222" stroke-width="1.25" /></svg>'
    document.body.append(el)
    window.addEventListener('pointermove',e=>el.style.transform='translate('+e.clientX+'px,'+e.clientY+'px)')
    window.addEventListener('pointerdown',()=>el.animate([{scale:1},{scale:.73},{scale:1}],{duration:290}))
  })
  let x=1060,y=630
  async function at(selector,click=false,ms=500) {
    const rect = await page.locator(selector).first().boundingBox()
    if(!rect)throw Error(selector)
    const a=x,b=y
    const start=performance.now()
    let t=0
    while(t<1){
      t=Math.min(1,(performance.now()-start)/ms)
      const k=(1-Math.cos(Math.PI*t))/2
      x=a+(rect.x+rect.width/2-a)*k
      y=b+(rect.y+rect.height/2-b)*k
      await page.mouse.move(x,y)
      await wait(17)
    }
    if(click) {await wait(140);await page.mouse.click(x,y)}
  }
  await page.mouse.move(x,y)
  await wait(850)
  await at('#expand',true)
  await wait(850)
  await at('[data-avatar="1"]')
  await wait(2120)
  await at('[data-relation="3"]',true,700)
  await wait(350)
  await at('#percent',false,430)
  await wait(2000)
  await page.keyboard.press('Escape')
  await at('[data-relation="2"]')
  await wait(1600)
  await at('#review [data-layout="full"]',true)
  await wait(1600)
  await at('#review [data-layout="focus"]',true,280)
  await wait(350)
  await at('#scene',false,360)
  await page.locator('#scene').selectOption('dense')
  await wait(800)
  await at('[data-avatar="28"]',false,750)
  await wait(1970)
  await page.close()
  execFileSync('/opt/homebrew/bin/ffmpeg',['-loglevel','error','-y','-i',await video.path(),'-an','-c:v','libx264','-crf','17','-pix_fmt','yuv420p','-movflags','+faststart',fileURLToPath(new URL('motion.mp4',import.meta.url))])
}finally{
  await browser.close()
  await rm(tmp,{recursive:true,force:true})
}
