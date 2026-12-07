// docs/617 E2E setup: save the controlled image model through the app's own settings IPC (same call the model
// editor makes) and make it the default image model. Key is a placeholder for the local controlled endpoint.
import {launch} from './common-617.mjs'
import {PORT} from './image-server-617.mjs'
const {app,page,boot}=await launch()
try{
 if(boot.models.some(m=>m.kind==='IMAGE'))console.log('image model already present')
 else{
  let s=await page.evaluate(()=>window.desktop.bootstrap())
  s=await page.evaluate(([rev,port])=>window.desktop.settings({type:'save-model',revision:rev,model:{name:'受控图像端点（本机）',provider:'custom',protocol:'openai',modelId:'controlled-image',endpoint:`http://127.0.0.1:${port}/v1`,kind:'IMAGE',contextWindow:0,enabled:true,thinkingLevels:[],defaultThinking:'default',apiKey:'controlled-local-key'}}),[s.revision,PORT])
  const image=s.models.find(m=>m.kind==='IMAGE')
  s=await page.evaluate(([rev,settings,id])=>window.desktop.settings({type:'update',revision:rev,settings:{...settings,agent:{...settings.agent,imageModelId:id}}}),[s.revision,s.settings,image.id])
  console.log('saved',JSON.stringify(s.models.map(m=>[m.kind,m.name,m.enabled])),s.settings.agent.imageModelId===image.id)
 }
}finally{const exited=new Promise(r=>app.process().once('exit',r));await app.evaluate(({app})=>app.quit());await exited}
