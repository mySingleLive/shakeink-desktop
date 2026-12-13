import {mainFunction} from "../helpers/main-function"
import assert from "node:assert/strict"
import {test} from "node:test"
import {readFileSync} from "node:fs"
import ts from "typescript"
import {transformSync} from "esbuild"
import {z} from "zod"
import {inputContextStateSchema,inputContextCommands,type InputContextState} from "../../desktop/shared/input-context-menu"
const source=readFileSync(new URL("../../desktop/main/index.ts",import.meta.url),"utf8")
const syntax=ts.createSourceFile("main.ts",source,ts.ScriptTarget.Latest,true)
const body=["trusted","registerIpc"].map(name=>{const node=syntax.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);assert.ok(node);return node.getText(syntax)}).join("\n")
function fixture(){
 const handlers=new Map<string,(...args:unknown[])=>Promise<unknown>>(),writes:string[]=[]
 const frame={url:"shakeink://app/"},contents={mainFrame:frame},event={sender:contents,senderFrame:frame}
 let focused=true,text="选中的正文",resolveRead:((value:string)=>void)|undefined
 const contents_:{text:string;html?:string}[]=[]
 const clipboard={readText:()=>new Promise<string>(resolve=>{resolveRead=resolve}),writeText:async(value:string)=>{writes.push(value)},write:async(data:{items:Record<string,string>}[])=>{for(const {items} of data)contents_.push(items["text/html"]===undefined?{text:items["text/plain"]}:{text:items["text/plain"],html:items["text/html"]})}}
 class ClipboardItem{constructor(readonly items:Record<string,string>){}}
 const menus:InputContextState[]=[];let resolveMenu!:()=>void
 const inputContextMenus={open:async(_owner:unknown,state:InputContextState)=>{menus.push(state);await new Promise<void>(resolve=>{resolveMenu=resolve});return "text.copy"}}
 mainFunction("ipcMain","window","clipboard","z","inputContextStateSchema","inputContextMenus","closingFlow","ClipboardItem",`${transformSync(body,{loader:"ts"}).code}\nregisterIpc()`)(
  {handle:(id:string,fn:(...args:unknown[])=>Promise<unknown>)=>handlers.set(id,fn),on(){}},{webContents:contents,isFocused:()=>focused},clipboard,z,inputContextStateSchema,inputContextMenus,null,ClipboardItem)
 return {handlers,event,writes,contents:contents_,menus,releaseMenu:()=>resolveMenu(),setFocus:(value:boolean)=>{focused=value},release:()=>resolveRead?.(text),setText:(value:string)=>{text=value},
  invoke:(id:string,...args:unknown[])=>{const handler=handlers.get(id);assert.ok(handler,`registered ${id}`);return handler(event,...args)}}
}
test("clipboard write only accepts bounded text from focused trusted main renderer",async()=>{
 const f=fixture()
 await f.invoke("desktop:clipboard-write","选中的正文");assert.deepEqual(f.writes,["选中的正文"])
 for(const value of [null,{text:"伪造"},"x".repeat(1024*1024+1)])await assert.rejects(f.invoke("desktop:clipboard-write",value))
 f.setFocus(false);await assert.rejects(f.invoke("desktop:clipboard-write","后台内容"),/聚焦/)
 f.setFocus(true);await assert.rejects(f.handlers.get("desktop:clipboard-write")!({sender:{},senderFrame:f.event.senderFrame},"跨窗口"),/不受信/)
 await assert.rejects(f.handlers.get("desktop:clipboard-write")!({sender:f.event.sender,senderFrame:{url:"shakeink://app/"}},"子框架"),/不受信/)
 assert.deepEqual(f.writes,["选中的正文"])
})
test("clipboard read rechecks focus and frame after the async native read",async()=>{
 const f=fixture();let result=f.invoke("desktop:clipboard-read");f.release();assert.equal(await result,"选中的正文")
 result=f.invoke("desktop:clipboard-read");f.setFocus(false);f.release();await assert.rejects(result,/聚焦/)
 f.setFocus(true);f.setText("x".repeat(1024*1024+1));result=f.invoke("desktop:clipboard-read");f.release();await assert.rejects(result,/过长/)
})
test("K07: actual main menu IPC checks trusted focused frame, strict booleans and focus again after selection",async()=>{
 const f=fixture(),state=Object.fromEntries(inputContextCommands.map(({id})=>[id,true]))
 for(const value of [null,{...state,apiKey:"public-fixture"},{...state,"text.copy":"yes"}])await assert.rejects(f.invoke("desktop:input-context-menu",value))
 await assert.rejects(f.handlers.get("desktop:input-context-menu")!({sender:{},senderFrame:f.event.senderFrame},state),/不受信/)
 f.setFocus(false);assert.equal(await f.invoke("desktop:input-context-menu",state),null);assert.equal(f.menus.length,0)
 f.setFocus(true);const pending=f.invoke("desktop:input-context-menu",state);f.releaseMenu();assert.equal(await pending,"text.copy")
 const late=f.invoke("desktop:input-context-menu",state);f.setFocus(false);f.releaseMenu();assert.equal(await late,null)
})
// docs/630 WU-84 (plan §4.7 HTML 剪贴板): desktop:clipboard-write-content writes text + optional HTML, same checks and
// 1 MiB limit as desktop:clipboard-write; the real preload exposes writeClipboardContent on that channel.
test("WU-84: clipboard write-content accepts bounded {text, html?} from the focused trusted main renderer",async()=>{
 const f=fixture()
 await f.invoke("desktop:clipboard-write-content",{text:"| 甲 |\n| --- |",html:"<table></table>"})
 await f.invoke("desktop:clipboard-write-content",{text:"只有文本"})
 assert.deepEqual(f.contents,[{text:"| 甲 |\n| --- |",html:"<table></table>"},{text:"只有文本"}])
 const big="x".repeat(1024*1024+1)
 for(const value of [null,"文本",{html:"<b>x</b>"},{text:big},{text:"t",html:big},{text:1},{text:"t",html:2},{text:"t",extra:"x"}])await assert.rejects(f.invoke("desktop:clipboard-write-content",value))
 await f.invoke("desktop:clipboard-write-content",{text:"x".repeat(1024*1024),html:"y".repeat(1024*1024)})
 f.setFocus(false);await assert.rejects(f.invoke("desktop:clipboard-write-content",{text:"后台"}),/聚焦/)
 f.setFocus(true);await assert.rejects(f.handlers.get("desktop:clipboard-write-content")!({sender:{},senderFrame:f.event.senderFrame},{text:"跨窗口"}),/不受信/)
 await assert.rejects(f.handlers.get("desktop:clipboard-write-content")!({sender:f.event.sender,senderFrame:{url:"shakeink://app/"}},{text:"子框架"}),/不受信/)
 assert.equal(f.contents.length,3)
 assert.deepEqual(f.writes,[])
})
test("WU-84: real preload exposes writeClipboardContent on desktop:clipboard-write-content",async()=>{
 let exposed:Record<string,(...args:unknown[])=>unknown>|undefined;const calls:unknown[][]=[]
 const stub={contextBridge:{exposeInMainWorld:(_name:string,bridge:typeof exposed)=>{exposed=bridge}},ipcRenderer:{on(){},invoke:(...args:unknown[])=>{calls.push(args);return Promise.resolve()},removeListener(){}}}
 new Function("require",transformSync(readFileSync(new URL("../../desktop/preload/index.ts",import.meta.url),"utf8"),{loader:"ts",format:"cjs"}).code)((name:string)=>{assert.equal(name,"electron");return stub})
 assert.equal(typeof exposed?.writeClipboardContent,"function")
 await exposed!.writeClipboardContent({text:"a",html:"<b>a</b>"})
 assert.deepEqual(calls,[["desktop:clipboard-write-content",{text:"a",html:"<b>a</b>"}]])
})
