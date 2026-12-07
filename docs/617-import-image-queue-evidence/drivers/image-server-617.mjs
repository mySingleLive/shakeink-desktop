// docs/617 E2E: a controlled OpenAI-compatible image endpoint on 127.0.0.1 (custom provider). It returns a real PNG
// after a delay and logs every request (time, concurrency). It is not a real image model; evidence says so.
import {createServer} from 'node:http'
import {appendFile} from 'node:fs/promises'
import sharp from '/Users/dt_flys/Projects/shakeink-desktop/node_modules/sharp/lib/index.js'
export const PORT=19617
export async function startImageServer(logFile,{delayMs=Number(process.env.IIQ_IMAGE_DELAY_MS??1500)}={}){
 // ~3 MB noise PNG, close to a real 1024px provider image, so decoding and asset writes carry real weight.
 const size=Number(process.env.IIQ_IMAGE_PX??1024),noise=Buffer.alloc(size*size*3);for(let i=0;i<noise.length;i++)noise[i]=(i*2654435761>>>13)&255
 const png=(await sharp(noise,{raw:{width:size,height:size,channels:3}}).png({compressionLevel:1}).toBuffer()).toString('base64')
 const state={requests:0,active:0,max:0,paused:false}
 const server=createServer((req,res)=>{let body='';req.on('data',c=>body+=c);req.on('end',async()=>{
  if(req.method!=='POST'||req.url!=='/v1/images/generations'){res.writeHead(404).end('{}');return}
  state.requests++;state.active++;state.max=Math.max(state.max,state.active);const startedAt=new Date().toISOString()
  let closed=false;res.on('close',()=>{closed=true})
  await new Promise(r=>setTimeout(r,delayMs))
  state.active--
  await appendFile(logFile,JSON.stringify({startedAt,endedAt:new Date().toISOString(),active:state.active+1,promptChars:JSON.parse(body).prompt?.length??0,aborted:closed})+'\n')
  if(closed)return
  res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({data:[{b64_json:png}]}))
 })})
 await new Promise(r=>server.listen(PORT,'127.0.0.1',r))
 state.imageBytes=Buffer.from(png,'base64').length
 return {state,close:()=>new Promise(r=>server.close(()=>r()))}
}
