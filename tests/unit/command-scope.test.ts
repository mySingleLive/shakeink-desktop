import assert from 'node:assert/strict'
import {test} from 'node:test'
import {commandScope} from '../../src/lib/desktop/command-scope'
const target=(surface:string,insideMonaco=true)=>({closest(selector:string){if(selector==='.monaco-editor')return insideMonaco?{}:null;if(selector==='input,textarea,[contenteditable="true"]')return this;return null},matches(selector:string){return selector.split(',').includes('.'+surface)}} as HTMLElement)
test('installed Monaco 0.56 edit and IME fallback surfaces all retain manuscript command scope',()=>{
 for(const surface of ['inputarea','native-edit-context','ime-text-area'])assert.equal(commandScope(target(surface)),'markdown',surface)
})
test('nested find and comment controls still receive ordinary input commands',()=>{
 for(const surface of ['find-input','comment-composer'])assert.equal(commandScope(target(surface)),'input')
 assert.equal(commandScope(target('outside-input',false)),'input')
})

// docs/641 (STW-U09): a selection toolbar portaled to the body keeps its editor's command scope.
import {registerFloatingLayer} from '../../src/lib/desktop/floating-layers'
test('STW-U09: 浮层内的控件仍按原编辑器作用域解析',()=>{
 const container={} as unknown as Element
 const inside=(control:boolean,owner:boolean)=>({closest(selector:string){if(selector==='[data-floating-owner]')return owner?container:null;if(selector==='input,textarea,[contenteditable="true"]')return control?this:null;return null},matches(){return false}} as unknown as HTMLElement)
 const off=registerFloatingLayer(container,()=>({} as HTMLElement))
 try{
  assert.equal(commandScope(inside(false,true)),'preview','浮层内的按钮')
  assert.equal(commandScope(inside(true,true)),'input','浮层内的输入框（链接地址行）')
 }finally{off()}
 assert.equal(commandScope(inside(false,false)),'none','未登记的浮层不归属任何编辑器')
})
