import assert from 'node:assert/strict'
import {test} from 'node:test'
import {build} from 'esbuild'
import {chromium,type Browser,type Page} from 'playwright-core'
import type {editor as MonacoEditor} from 'monaco-editor'

// This fixture runs the installed Monaco and the production adapter/controller.
// Only Electron menu IPC is held in memory. Clipboard is Chromium's real API;
// these checks do not claim native Electron popup/OS acceptance.
const contents=`
import * as monaco from 'monaco-editor';
import {bindMonacoTextContext} from './src/lib/desktop/monaco-text-context';
import {createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {captureRegisteredTextContext,protectTextContextMouseDown} from './src/lib/desktop/text-context-adapters';
import {installTextContextMenu} from './src/lib/desktop/text-context-menu';
import {openTextContextMenu,cancelTextContextMenu} from './src/lib/desktop/text-context-menu-store';
import {TextContextMenuHost} from './src/components/desktop/TextContextMenuHost';
import {registerTextQuoteTarget} from './src/lib/desktop/text-quote-target';
self.MonacoEnvironment={getWorker:()=>new Worker('/monaco-worker.js',{type:'module'})};
const host=document.getElementById('editor');
const model=monaco.editor.createModel('Alpha Ω\\nSecond line\\nThird 中','markdown');
const editor=monaco.editor.create(host,{model,minimap:{enabled:false},scrollBeyondLastLine:false,automaticLayout:true,fontSize:16,lineHeight:24});
let disposeAdapter=bindMonacoTextContext(editor),disposeController=null,clipboardGate=null,clipboardResolve=null,quoteGate=null,quoteResolve=null,quoteUsesFocus=false;
let capture=null,quotes=[],errors=[],reads=0,quoteCalls=0,quoteFinished=0;
const quoteDispose=registerTextQuoteTarget({identity:()=> 'fixture-chat',available:()=>true,append:async(text,assertCurrent,focus)=>{quoteCalls++;try{if(quoteGate)await quoteGate;assertCurrent();if(quoteUsesFocus){focus(()=>document.getElementById('quote-target').focus());assertCurrent()}quotes.push(text)}finally{quoteFinished++}}});
window.desktop={readClipboardText:async()=>{reads++;return clipboardGate?await clipboardGate:navigator.clipboard.readText()}};
const menuHost=document.createElement('div');menuHost.id='text-menu-host';document.body.appendChild(menuHost);
const menuRoot=createRoot(menuHost);
flushSync(()=>menuRoot.render(createElement(TextContextMenuHost)));
function controller(){disposeController=installTextContextMenu({document,show:request=>openTextContextMenu(request),cancel:requestId=>{cancelTextContextMenu(requestId)},writeText:text=>navigator.clipboard.writeText(text),readText:()=>navigator.clipboard.readText(),nativeEdit:async()=>{throw Error('Ordinary input edit is outside this Monaco fixture')},onError:error=>errors.push(String(error))})}
controller();
editor.addAction({id:'fixture.contextAction',label:'Fixture editor action',contextMenuGroupId:'navigation',contextMenuOrder:1.5,run:()=>{window.f.specialActions++}});
const point=(line,column)=>{const at=editor.getScrolledVisiblePosition({lineNumber:line,column});if(!at)throw Error('Model position not visible');const box=editor.getDomNode().getBoundingClientRect();return {x:box.left+at.left+1,y:box.top+at.top+at.height/2}};
const targetAt=at=>document.elementFromPoint(at.x,at.y);
const take=()=>{capture=captureRegisteredTextContext(editor.getDomNode());if(!capture)throw Error('Monaco did not capture');return {text:capture.text,commands:capture.commands,current:capture.isCurrent(),editorActions:capture.editorActions?.()??[]}};
window.f={editor,model,quotes,errors,specialActions:0,point,targetAt,take,
 setSelections:rows=>editor.setSelections(rows.map(([a,b,c,d])=>new monaco.Selection(a,b,c,d))),
 select:(a,b,c,d)=>editor.setSelection(new monaco.Selection(a,b,c,d)),
 execute:async id=>{await capture.execute(id,()=>{if(!capture.isCurrent())throw Error('Snapshot changed')})},
 current:()=>capture.isCurrent(),restore:()=>capture.restore(),
 value:()=>editor.getValue(),selections:()=>editor.getSelections().map(s=>[s.selectionStartLineNumber,s.selectionStartColumn,s.positionLineNumber,s.positionColumn]),
 editorActions:()=>{const captured=captureRegisteredTextContext(editor.getDomNode());return captured?.editorActions?.()??[]},
 deferClipboard:()=>{clipboardGate=new Promise(resolve=>clipboardResolve=resolve)},releaseClipboard:text=>{clipboardResolve(text);clipboardGate=null},reads:()=>reads,
 deferQuote:useFocus=>{quoteUsesFocus=!!useFocus;quoteGate=new Promise(resolve=>quoteResolve=resolve)},releaseQuote:()=>{quoteResolve();quoteGate=null},quoteCalls:()=>quoteCalls,quoteFinished:()=>quoteFinished,
 modelABA:()=>{const ranges=editor.getSelections(),replacement=monaco.editor.createModel(model.getValue(),'markdown');editor.setModel(replacement);editor.setModel(model);editor.setSelections(ranges);replacement.dispose()},
 captureAt:at=>{const captured=captureRegisteredTextContext(targetAt(at),at);return captured?{text:captured.text,kind:captured.kind,editorActions:captured.editorActions?.()??[],current:captured.isCurrent()}:null},
 executeAction:async(id,assertCurrent)=>capture?.executeAction?capture.executeAction(id,assertCurrent):undefined,
 protectAt:at=>protectTextContextMouseDown(targetAt(at),at),
 stopController:()=>{disposeController?.();disposeController=null},startController:controller,
 unmount:()=>{disposeController?.();disposeAdapter();quoteDispose();flushSync(()=>menuRoot.unmount());editor.dispose();model.dispose()},
};
editor.focus();
`
const bundled=Promise.all([
 build({stdin:{contents,resolveDir:process.cwd(),loader:'ts'},bundle:true,write:false,platform:'browser',format:'esm',outfile:'monaco-context-fixture.js',loader:{'.ttf':'dataurl'},define:{'process.env.NODE_ENV':'"development"'},tsconfig:'tsconfig.json',minify:true}),
 build({entryPoints:['node_modules/monaco-editor/esm/vs/editor/editor.worker.js'],bundle:true,write:false,platform:'browser',format:'esm',minify:true}),
]).then(([main,worker])=>({script:main.outputFiles!.find(file=>file.path.endsWith('.js'))!.text,css:main.outputFiles!.find(file=>file.path.endsWith('.css'))?.text??'',worker:worker.outputFiles![0].text}))
let browser:Browser
test.before(async()=>{browser=await chromium.launch({headless:true,executablePath:process.env.SHAKEINK_TEST_CHROMIUM??'C:/Program Files/Google/Chrome/Application/chrome.exe'})})
test.after(async()=>{await browser?.close()})
async function frames(page:Page){await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))}
async function scenario(run:(page:Page)=>Promise<void>){
 const context=await browser.newContext({viewport:{width:1000,height:600},permissions:['clipboard-read','clipboard-write']}),page=await context.newPage(),pageErrors:string[]=[]
 page.setDefaultTimeout(15000);page.on('pageerror',error=>pageErrors.push(error.message))
 try{
  const built=await bundled
  await context.route('**/*',async route=>{const path=new URL(route.request().url()).pathname;if(path==='/monaco-worker.js'){await route.fulfill({contentType:'text/javascript',body:built.worker});return}if(route.request().isNavigationRequest()){await route.fulfill({contentType:'text/html',body:'<style>body{margin:20px}#editor{width:800px;height:300px}</style><div id="editor"></div><button id="outside">Other control</button><textarea id="quote-target" aria-label="Delayed quote receiver"></textarea>'});return}await route.abort()})
  await page.goto('http://127.0.0.1:1/monaco-text-context');await page.addStyleTag({content:built.css});await page.addScriptTag({content:built.script,type:'module'})
  await page.waitForFunction(()=>!!(window as any).f);await page.bringToFront();await frames(page)
  await run(page);assert.deepEqual(pageErrors,[])
 }finally{await page.evaluate(()=>(window as any).f?.unmount()).catch(()=>{});await context.close()}
}
const LABELS:Record<string,string>={'text.quote':'引用到对话','text.undo':'撤销','text.redo':'重做','text.cut':'剪切','text.copy':'复制','text.paste':'粘贴','text.pastePlain':'粘贴为纯文本','text.delete':'删除','text.selectAll':'全选'}
const menuPanel=(page:Page)=>page.locator('[data-text-context-menu="true"]:not([data-submenu="true"])')
const menuItem=(page:Page,label:string)=>menuPanel(page).locator('.ui-menu-item',{has:page.locator('.ui-menu-text',{hasText:new RegExp('^'+label+'$')})}).first()
const submenu=(page:Page)=>page.locator('[data-submenu="true"]')
async function isDisabled(page:Page,label:string){const item=menuItem(page,label);await item.waitFor();return await item.getAttribute('data-disabled')!==null}
async function menuAt(page:Page,line=1,column=3){
 const at=await page.evaluate(([line,column])=>(window as any).f.point(line,column),[line,column])
 await page.mouse.click(at.x,at.y,{button:'right'});await menuPanel(page).waitFor();await frames(page)
 return menuPanel(page)
}
async function choose(page:Page,command:string|null){
 if(command===null){if(await menuPanel(page).count()){await page.keyboard.press('Escape');await menuPanel(page).waitFor({state:'detached'}).catch(()=>{});await frames(page)}return}
 const panel=menuPanel(page);if(!(await panel.count()))return
 const item=menuItem(page,LABELS[command])
 if(await item.getAttribute('data-disabled')!==null){await page.keyboard.press('Escape');await panel.waitFor({state:'detached'}).catch(()=>{});await frames(page);return}
 await item.click();await panel.waitFor({state:'detached'}).catch(()=>{});await frames(page)
}
async function value(page:Page){return page.evaluate(()=>(window as any).f.value())}

test('TCM14 real Monaco selected copy/cut use the actual Chromium clipboard and preserve edit history',{timeout:180000},()=>scenario(async page=>{
 await page.evaluate(()=>{(window as any).f.select(1,1,1,6)})
 await menuAt(page);assert.equal(await isDisabled(page,'复制'),false);assert.equal(await menuItem(page,'编辑器操作').count(),1,'editor source has an editor actions submenu')
 await choose(page,'text.copy');assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'Alpha');assert.equal(await value(page),'Alpha Ω\nSecond line\nThird 中')
 await menuAt(page);await choose(page,'text.cut');await page.waitForFunction(()=>(window as any).f.value()===' Ω\nSecond line\nThird 中')
 assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'Alpha')
 await menuAt(page,1,2);assert.equal(await isDisabled(page,'撤销'),false);await choose(page,'text.undo');assert.equal(await value(page),'Alpha Ω\nSecond line\nThird 中')
 await menuAt(page);assert.equal(await isDisabled(page,'重做'),false);await choose(page,'text.redo');assert.equal(await value(page),' Ω\nSecond line\nThird 中')
 assert.deepEqual(await page.evaluate(()=>(window as any).f.errors),[])
}))
test('TCM14 multi-cursor non-primary right-click preserves all ranges and quotes in model order',{timeout:180000},()=>scenario(async page=>{
 await page.evaluate(()=>(window as any).f.setSelections([[3,1,3,8],[1,1,1,8]]))
 const before=await page.evaluate(()=>(window as any).f.selections())
 await menuAt(page,1,3);assert.equal(await isDisabled(page,'引用到对话'),false);assert.deepEqual(await page.evaluate(()=>(window as any).f.selections()),before)
 assert.equal(await page.evaluate(()=>(window as any).f.take().text),'Alpha Ω\n\nThird 中')
 await choose(page,'text.quote');assert.deepEqual(await page.evaluate(()=>(window as any).f.quotes),['> Alpha Ω\n> \n> Third 中\n\n'])
 assert.equal(await value(page),'Alpha Ω\nSecond line\nThird 中')
 await menuAt(page);await choose(page,'text.copy');assert.equal((await page.evaluate(()=>navigator.clipboard.readText())).replace(/\r\n/g,'\n'),'Alpha Ω\nThird 中')
 await menuAt(page);await choose(page,'text.cut');assert.equal(await value(page),'\nSecond line\n');await menuAt(page,1,1);await choose(page,'text.undo');assert.equal(await value(page),'Alpha Ω\nSecond line\nThird 中')
}))
test('TCM14 paste and delete modify the real model and native undo/redo restores each edit',{timeout:180000},()=>scenario(async page=>{
 await page.evaluate(async()=>{await navigator.clipboard.writeText('Pasted 中');(window as any).f.select(1,1,1,6)})
 await menuAt(page);await choose(page,'text.pastePlain');assert.equal(await value(page),'Pasted 中 Ω\nSecond line\nThird 中')
 await menuAt(page);assert.equal(await isDisabled(page,'撤销'),false);await choose(page,'text.undo');assert.equal(await value(page),'Alpha Ω\nSecond line\nThird 中')
 await menuAt(page);await choose(page,'text.redo');assert.equal(await value(page),'Pasted 中 Ω\nSecond line\nThird 中')
 await page.evaluate(()=>(window as any).f.select(2,1,2,7));await menuAt(page,2,3);await choose(page,'text.delete');assert.equal(await value(page),'Pasted 中 Ω\n line\nThird 中')
 await menuAt(page,2,3);await choose(page,'text.undo');assert.equal(await value(page),'Pasted 中 Ω\nSecond line\nThird 中')
 assert.deepEqual(await page.evaluate(()=>(window as any).f.errors),[])
}))
test('TCM14 readonly real Monaco permits selected copy and quote while all modifications are disabled',{timeout:180000},()=>scenario(async page=>{
 await page.evaluate(()=>{const f=(window as any).f;f.editor.updateOptions({readOnly:true});f.select(1,1,1,6)})
 await menuAt(page)
 for(const label of ['剪切','粘贴','粘贴为纯文本','删除','撤销','重做'])assert.equal(await isDisabled(page,label),true,label)
 assert.equal(await isDisabled(page,'复制'),false);assert.equal(await isDisabled(page,'引用到对话'),false)
 assert.equal(await isDisabled(page,'编辑器操作'),false,'readonly editor still shows the editor actions item')
 await choose(page,'text.copy');assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'Alpha')
 await menuAt(page);await choose(page,'text.quote');assert.deepEqual(await page.evaluate(()=>(window as any).f.quotes),['> Alpha\n\n']);assert.equal(await value(page),'Alpha Ω\nSecond line\nThird 中')
}))
test('TCM12/13 real Monaco invalidates delayed paste after model selection or readonly ABA',{timeout:180000},()=>scenario(async page=>{
 await page.evaluate(()=>{const f=(window as any).f;f.select(1,1,1,6);f.deferClipboard()});await menuAt(page);await choose(page,'text.paste')
 await page.waitForFunction(()=>(window as any).f.reads()===1)
 await page.evaluate(()=>{const f=(window as any).f;f.select(2,1,2,4);f.select(1,1,1,6);f.releaseClipboard('LATE')});await frames(page)
 assert.equal(await value(page),'Alpha Ω\nSecond line\nThird 中');assert.ok((await page.evaluate(()=>(window as any).f.errors)).length>0)
 await page.evaluate(()=>(window as any).f.deferClipboard());await menuAt(page);await choose(page,'text.paste');await page.waitForFunction(()=>(window as any).f.reads()===2)
 await page.evaluate(()=>{const f=(window as any).f;f.editor.updateOptions({readOnly:true});f.editor.updateOptions({readOnly:false});f.releaseClipboard('LATE')});await frames(page)
 assert.equal(await value(page),'Alpha Ω\nSecond line\nThird 中')
}))
test('TCM14 text hits are intercepted once; real find and comment ViewZone input are ordinary sources',{timeout:180000},()=>scenario(async page=>{
 await page.evaluate(()=>(window as any).f.select(1,1,1,6));await menuAt(page)
 assert.equal(await menuPanel(page).count(),1);await choose(page,'text.copy')
 const margin=await page.locator('.margin').first().boundingBox();assert.ok(margin);assert.equal(await page.evaluate(at=>(window as any).f.captureAt(at),{x:margin.x+5,y:margin.y+10}),null)
 await page.evaluate(()=>{const editor=(window as any).f.editor;editor.focus();editor.trigger('fixture','actions.find',{})});const input=page.locator('.find-widget textarea').first();await input.waitFor({state:'visible'});await input.fill('Alpha');await input.press('Control+a')
 await input.click({button:'right'});await menuPanel(page).waitFor();await frames(page)
 assert.equal(await menuItem(page,'编辑器操作').count(),0,'find input is an ordinary source without editor actions')
 await page.keyboard.press('Escape');await menuPanel(page).waitFor({state:'detached'});await frames(page)
 await input.press('Escape');await frames(page);assert.equal(await page.locator('.find-widget').getAttribute('aria-hidden'),'true')
 await page.evaluate(()=>{const f=(window as any).f,node=document.createElement('div');node.style.zIndex='20';node.innerHTML='<input id="comment-zone" value="Comment text"/>';f.editor.changeViewZones((accessor:MonacoEditor.IViewZoneChangeAccessor)=>accessor.addZone({afterLineNumber:2,heightInPx:40,domNode:node}))});await frames(page)
 const zone=page.locator('#comment-zone');await zone.focus();await zone.press('Control+a');await zone.click({button:'right'});await menuPanel(page).waitFor();await frames(page)
 assert.equal(await menuItem(page,'编辑器操作').count(),0,'view-zone input is an ordinary source')
 await page.keyboard.press('Escape');await menuPanel(page).waitFor({state:'detached'});await frames(page)
 assert.equal(await value(page),'Alpha Ω\nSecond line\nThird 中')
}))
const WHITELIST=['格式化文档','切换行注释','向上移动行','向下移动行','向下复制行','删除行','增加缩进','减少缩进','在下方插入行','在上方插入行','转置字符','查找替换']
test('TCM14 self-drawn editor actions submenu lists only supported whitelist actions and executes via executeAction',{timeout:180000},()=>scenario(async page=>{
 await page.evaluate(()=>(window as any).f.select(1,1,1,6))
 await menuAt(page)
 const trigger=menuItem(page,'编辑器操作');assert.equal(await trigger.count(),1);assert.equal(await trigger.getAttribute('data-disabled'),null)
 const expected=await page.evaluate(()=>(window as any).f.editorActions().map((row:any)=>row.label))
 assert.ok(expected.length>0,'editor must expose supported whitelist actions')
 await trigger.hover();await submenu(page).waitFor();await frames(page)
 const labels=await submenu(page).locator('.ui-menu-item .ui-menu-text').allTextContents()
 assert.deepEqual(labels,expected,'submenu lists exactly the supported whitelist actions')
 assert.ok(labels.every(label=>WHITELIST.includes(label)),'submenu contains no action outside the whitelist')
 assert.ok(!labels.includes('Fixture editor action'),'custom editor action must not appear in the submenu')
 assert.ok(labels.includes('删除行'),'delete-line whitelist action should be available for execution')
 await submenu(page).locator('.ui-menu-item',{has:page.locator('.ui-menu-text',{hasText:/^删除行$/})}).first().click();await frames(page)
 await page.waitForFunction(()=>(window as any).f.value()==='Second line\nThird 中')
 assert.equal(await page.evaluate(()=>(window as any).f.specialActions),0,'custom action must never execute')
 assert.deepEqual(await page.evaluate(()=>(window as any).f.errors),[])
}))
test('TCM14 self-drawn editor action is not executed when assertCurrent fails',{timeout:180000},()=>scenario(async page=>{
 await page.evaluate(()=>(window as any).f.select(1,1,1,6))
 await menuAt(page)
 const before=await value(page)
 await page.evaluate(()=>{const editor=(window as any).f.editor;editor.updateOptions({readOnly:true});editor.updateOptions({readOnly:false})});await frames(page)
 const trigger=menuItem(page,'编辑器操作');assert.equal(await trigger.count(),1)
 await trigger.hover();await submenu(page).waitFor();await frames(page)
 await submenu(page).locator('.ui-menu-item',{has:page.locator('.ui-menu-text',{hasText:/^删除行$/})}).first().click();await frames(page)
 assert.equal(await value(page),before,'stale snapshot must not execute the editor action')
 assert.ok((await page.evaluate(()=>(window as any).f.errors)).length>0,'assertCurrent failure must be reported')
 assert.equal(await page.evaluate(()=>(window as any).f.specialActions),0)
}))
test('TCM14 real Monaco scrollbar is not captured and retains its original behavior',{timeout:180000},()=>scenario(async page=>{
 await page.evaluate(()=>{const f=(window as any).f;f.model.setValue(Array.from({length:100},(_,index)=>'Synthetic line '+index).join('\n'));f.editor.setPosition({lineNumber:1,column:1})});await frames(page)
 const scrollbar=page.locator('#editor .monaco-scrollable-element > .scrollbar.vertical').first();await scrollbar.waitFor({state:'visible'});const box=await scrollbar.boundingBox();assert.ok(box)
 const point={x:box.x+box.width/2,y:box.y+box.height-20};assert.equal(await page.evaluate(at=>(window as any).f.captureAt(at),point),null)
 await page.mouse.click(point.x,point.y,{button:'right'});await frames(page)
 assert.equal(await page.locator('[data-text-context-menu="true"]').count(),0,'scrollbar right click must not open the self-drawn text menu')
 assert.deepEqual(await page.evaluate(()=>(window as any).f.errors),[])
}))
test('TCM14 keyboard menu and selectAll stay on the real editor model',{timeout:180000},()=>scenario(async page=>{
 await page.evaluate(()=>{const f=(window as any).f;f.select(1,3,1,3);f.editor.focus()});await page.keyboard.press('Shift+F10');await menuPanel(page).waitFor();await frames(page)
 for(const label of ['复制','剪切','引用到对话'])assert.equal(await isDisabled(page,label),true,label)
 assert.equal(await isDisabled(page,'全选'),false)
 await choose(page,'text.selectAll');assert.deepEqual(await page.evaluate(()=>(window as any).f.selections()),[[1,1,3,8]])
 await menuAt(page);await choose(page,'text.copy');assert.equal((await page.evaluate(()=>navigator.clipboard.readText())).replace(/\r\n/g,'\n'),'Alpha Ω\nSecond line\nThird 中')
}))
test('TCM12 real Monaco snapshots survive internal focus but reject model, selection and lifecycle changes',{timeout:180000},()=>scenario(async page=>{
 await page.evaluate(()=>{const f=(window as any).f;f.select(1,1,1,6);f.take();f.restore()});assert.equal(await page.evaluate(()=>(window as any).f.current()),true)
 await page.evaluate(()=>{const f=(window as any).f;f.select(2,1,2,4);f.select(1,1,1,6)});assert.equal(await page.evaluate(()=>(window as any).f.current()),false)
 await page.evaluate(()=>{const f=(window as any).f;f.take();f.editor.trigger('fixture','type',{text:'Replacement'});f.editor.trigger('fixture','undo',{})});assert.equal(await page.evaluate(()=>(window as any).f.current()),false)
 await page.evaluate(()=>{const f=(window as any).f;f.take();f.editor.setModel(null);f.editor.setModel(f.model)});assert.equal(await page.evaluate(()=>(window as any).f.current()),false)
 await page.evaluate(()=>{const f=(window as any).f;f.take();f.editor.dispose()});assert.equal(await page.evaluate(()=>(window as any).f.current()),false)
}))
for(const mutation of ['selection','readonly','model'] as const){
 test('TCM12/13 real Monaco delayed quote rejects '+mutation+' ABA',{timeout:180000},()=>scenario(async page=>{
  await page.evaluate(()=>{const f=(window as any).f;f.select(1,1,1,6);f.deferQuote()});await menuAt(page);assert.equal(await isDisabled(page,'引用到对话'),false)
  await choose(page,'text.quote');await page.waitForFunction(()=>(window as any).f.quoteCalls()===1)
  await page.evaluate(mutation=>{const f=(window as any).f;if(mutation==='selection'){f.select(2,1,2,4);f.select(1,1,1,6)}else if(mutation==='readonly'){f.editor.updateOptions({readOnly:true});f.editor.updateOptions({readOnly:false})}else f.modelABA();f.releaseQuote()},mutation)
  await page.waitForFunction(()=>(window as any).f.quoteFinished()===1);await frames(page)
  assert.deepEqual(await page.evaluate(()=>(window as any).f.quotes),[],'A cancelled source must not reach the delayed receiver append')
  assert.equal(await value(page),'Alpha Ω\nSecond line\nThird 中')
 }))
}
test('TCM12/13 real Monaco delayed quote permits layout configuration and receiver focus',{timeout:180000},()=>scenario(async page=>{
 await page.evaluate(()=>{const f=(window as any).f;f.select(1,1,1,6);f.deferQuote(true)});await menuAt(page);await choose(page,'text.quote');await page.waitForFunction(()=>(window as any).f.quoteCalls()===1)
 await page.evaluate(()=>{const f=(window as any).f;f.editor.updateOptions({lineNumbers:'off',wordWrap:'on',fontSize:18});f.releaseQuote()});await page.waitForFunction(()=>(window as any).f.quoteFinished()===1);await frames(page)
 assert.deepEqual(await page.evaluate(()=>(window as any).f.quotes),['> Alpha\n\n']);assert.equal(await page.evaluate(()=>document.activeElement?.id),'quote-target')
 assert.deepEqual(await page.evaluate(()=>(window as any).f.selections()),[[1,1,1,6]]);assert.equal(await value(page),'Alpha Ω\nSecond line\nThird 中');assert.deepEqual(await page.evaluate(()=>(window as any).f.errors),[])
}))
for(const configuration of ['layout','options'] as const){
 test('TCM14 real Monaco pending copy survives '+configuration+' changes',{timeout:180000},()=>scenario(async page=>{
  await page.evaluate(async()=>{await navigator.clipboard.writeText('Before copy');(window as any).f.select(1,1,1,6)});await menuAt(page)
  await page.evaluate(configuration=>{const editor=(window as any).f.editor;if(configuration==='layout')editor.layout({width:700,height:300});else editor.updateOptions({lineNumbers:'off',wordWrap:'on',fontSize:18})},configuration)
  await choose(page,'text.copy');assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'Alpha');assert.deepEqual(await page.evaluate(()=>(window as any).f.errors),[])
  assert.equal(await value(page),'Alpha Ω\nSecond line\nThird 中');assert.deepEqual(await page.evaluate(()=>(window as any).f.selections()),[[1,1,1,6]])
 }))
}
