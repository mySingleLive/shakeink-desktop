import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import postcss from "postcss"
import tailwindcss from "@tailwindcss/postcss"
import { test, type TestContext } from "node:test"
import { build } from "esbuild"
import { chromium, expect } from "@playwright/test"
import sharp from "sharp"

const fixture = `
import { ImagePreviewTrigger } from "./src/components/content/ImagePreviewTrigger"
window.mountImageChat = () => {
  const assets = window.fetch.bind(window)
  const fixture = mountChatDiagram()
  const id = "0e0dad30-31e8-40bb-9f0d-deda8a0a8690"
  const src = "/_desktop/assets/"+id+"/"+id+".png"
  const root = createRoot(document.getElementById("preview"))
  root.render(<ImagePreviewTrigger title="测试头像" novelId="book" kind="avatar" src={src} />)
  const requests = [], send = window.fetch
  const clipboard = { id:null, text:"", reads:0, checks:0, copies:0, fail:false, pause:null, release:null }
  const waitFor = step => clipboard.pause === step && new Promise(resolve => {
    clipboard.release = () => {clipboard.release=null; clipboard.pause=null; resolve()}
  })
  window.desktop = {
    ...window.desktop,
    async previewImageAction(input) {
      if (input.action !== "copy" || clipboard.fail) return "failed"
      clipboard.copies++
      clipboard.id = input.copyId
      clipboard.text = ""
      return "copied"
    },
    async readClipboardText() {
      clipboard.reads++
      await waitFor("text")
      return clipboard.text
    },
    async matchesPreviewClipboard(id) {
      clipboard.checks++
      await waitFor("image")
      return !!id && id === clipboard.id
    },
  }
  const platform = platform => useDesktopStore.setState(s => ({bootstrap:{...s.bootstrap,platform}}))
  const external = () => {
    const url = i => "/_desktop/chat-images/00000000-0000-4000-8000-"+String(i).padStart(12,"0")+".png"
    clipboard.external = {kind:"images",images:[{title:"粘贴的图片",src:url(1)}],skipped:0}
    clipboard.imports = 0
    window.desktop.readChatClipboard = async () => {
      clipboard.checks++
      await waitFor("external")
      return clipboard.external
    }
    window.desktop.importChatImage = async bytes => {
      clipboard.imports++
      await waitFor("file")
      if (!bytes[0]) throw Error("不可用")
      return url(bytes[0])
    }
  }
  let rejectNext = false
  const edit = () => {
    fixture.response("edited", {
      conversation:{ id:"edited", novelId:"book", modelId:"11111111-1111-4111-8111-111111111111" },
      messages:[{ id:"original",role:"USER",turnId:"original-turn",content:"初稿",createdAt:new Date().toISOString(),
        parts:[{type:"image-reference",image:{src,title:"测试头像",novelId:"book",kind:"avatar"}}] }],
    })
    fixture.request("edited")
    rejectNext = true
  }
  window.fetch = async(path,init) => {
    if (path === src) return assets(path,init)
    if (path === "/api/chat/conversations/edited/withdraw") return Response.json({removed:0})
    if (path === "/api/chat" && init?.method === "POST") {
      requests.push(JSON.parse(init.body))
      if (requests.length === 3 || rejectNext) {
        rejectNext = false
        return Response.json({error:"发送结果未知"},{status:500})
      }
    }
    return send(path,init)
  }
  return {...fixture, edit, requests, chat:useChatStore, clipboard, platform, external, select:() => useChatStore.getState().setModelChoice({modelId:"11111111-1111-4111-8111-111111111111",effort:null})}
}
`

async function setup(t: TestContext) {
  const source = await readFile("tests/browser/ai-markdown-rich-chat-fixture.tsx","utf8")
  const bundle = await build({
    stdin:{loader:"tsx",contents:source + fixture,resolveDir:process.cwd()},
    bundle:true, platform:"browser", format:"esm", outfile:"image-chat.js", write:false,
    loader:{".woff2":"dataurl",".woff":"dataurl",".ttf":"dataurl"}, external:["/brand/*"],
    define:{"process.env.NODE_ENV":'"development"',"process.env":"{}"},minify:true,tsconfig:"tsconfig.json",
  })
  const png = await sharp({create:{width:120,height:60,channels:3,background:"white"}}).png().toBuffer()
  const browser = await chromium.launch({ headless:true, executablePath:process.env.SHAKEINK_TEST_CHROMIUM || undefined })
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(10000)
  const errors: string[] = []
  page.on("pageerror",error => errors.push(error.message))
  await page.route("**/*", route => {
    if (route.request().isNavigationRequest()) return route.fulfill({contentType:"text/html",body:"<div id='preview'></div><div id='app'></div>"})
    if (route.request().url().includes("/_desktop/")) return route.fulfill({contentType:"image/png",body:png})
    return route.abort()
  })
  const from = resolve("src/app/globals.css")
  const sheet = await postcss([tailwindcss()]).process(await readFile(from, "utf8"), {from})
  const mount = async () => {
    await page.goto("http://localhost/")
    await page.addStyleTag({ content: sheet.css + "\n" + await readFile("src/app/desktop.css","utf8") })
    for (const asset of bundle.outputFiles) {
      if (asset.path.endsWith(".css")) await page.addStyleTag({ content:asset.text })
      if (asset.path.endsWith(".js")) await page.addScriptTag({ content:asset.text,type:"module" })
    }
    await page.waitForFunction("typeof window.mountImageChat === 'function'")
    await page.evaluate("window.f=mountImageChat();void 0")
    await page.waitForFunction("f.modelsLoaded() && f.state().recoveryStatus==='ready'")
  }
  await mount()
  const editor = page.getByTestId("composer-editor")
  return { page, editor, mount, errors }
}

test("684 外部截图、混合粘贴和多文件拖放保留选区，空会话手动发送、去重和预览", async t => {
  const { page, editor, errors } = await setup(t)
  const images = page.getByTestId("composer-images").getByRole("img")
  const send = page.getByRole("button",{name:"发送",exact:true})
  await page.evaluate("f.external();f.select()")
  await editor.fill("图片分析")
  await editor.selectText()
  for (const [platform, mod] of [["win32","Control"],["darwin","Meta"]]) {
    await page.evaluate(`f.platform("${platform}")`)
    await page.keyboard.press(mod+"+v")
    await expect(images).toHaveCount(1)
    assert.equal(await page.evaluate("getSelection().toString()"),"图片分析")
    await page.getByRole("button",{name:"移除粘贴的图片"}).click()
    await editor.focus()
    await editor.selectText()
  }
  await editor.evaluate(el => {
    const data = new DataTransfer()
    data.setData("text/plain","https://invalid.example/not-requested")
    data.items.add(new File([new Uint8Array([2])],"网页.png",{type:"image/png"}))
    el.dispatchEvent(new ClipboardEvent("paste",{clipboardData:data,bubbles:true,cancelable:true}))
  })
  await expect(images).toHaveCount(1)
  await expect(editor).toHaveText("图片分析")
  await page.evaluate("f.clipboard.pause='file'")
  const pane = page.locator(".chatpane")
  const files = await page.evaluateHandle(() => {
    const data = new DataTransfer()
    for (const n of [2,3,4,0]) data.items.add(new File([new Uint8Array([n])],n+".png",{type:"image/png"}))
    data.items.add(new File(["not an image"],"其他.txt",{type:"text/plain"}))
    return data
  })
  await pane.dispatchEvent("dragover",{dataTransfer:files})
  await expect(page.getByTestId("chat-image-drop")).toBeVisible()
  await editor.dispatchEvent("drop",{dataTransfer:files})
  await expect(page.getByTestId("chat-image-drop")).toHaveCount(0)
  await expect(page.getByTestId("chat-image-importing")).toBeVisible()
  await expect(send).toBeDisabled()
  await page.waitForFunction("!!f.clipboard.release")
  await page.evaluate("f.clipboard.release()")
  await expect(images).toHaveCount(3)
  await expect(page.getByTestId("chat-image-importing")).toHaveCount(0)
  await expect(editor).toHaveText("图片分析")
  await expect(editor.locator("img")).toHaveCount(0)
  await page.getByRole("button",{name:"预览3.png"}).click()
  await expect(page.getByRole("dialog").getByRole("img")).toBeVisible()
  await page.keyboard.press("Escape")
  assert.equal(await page.evaluate("f.requests.length"),0)
  await send.click()
  await page.waitForFunction("f.requests.length===1 && f.streamOpen()")
  assert.deepEqual(await page.evaluate("f.requests.map(r=>[r.novelId??null,r.message,r.images.map(i=>i.novelId)])"),
    [[null,"图片分析",[null,null,null]]])
  await expect(page.getByTestId("message-images").getByRole("img")).toHaveCount(3)
  await page.evaluate("f.push({type:'finish'});f.end()")
  assert.deepEqual(errors,[])
})

test("684 已有图片时拖入剩余名额，防止迟到图片串入新草稿，普通文本仍可粘贴", async t => {
  const { page, editor, errors } = await setup(t)
  await page.evaluate("f.external();f.clipboard.pause='external'")
  await editor.focus()
  await page.keyboard.press("Control+v")
  await page.waitForFunction("!!f.clipboard.release")
  await page.evaluate("f.chat.setState({draftId:'next'});f.clipboard.release()")
  await expect(page.getByTestId("chat-image-importing")).toHaveCount(0)
  await expect(page.getByTestId("composer-images")).toHaveCount(0)
  await page.evaluate("f.clipboard.external={kind:'text',text:'普通文字'}")
  await page.evaluate("f.clipboard.pause='external'")
  await page.keyboard.press("Control+v")
  await page.waitForFunction("!!f.clipboard.release")
  await page.evaluate("f.chat.setState({draftId:'different'});f.clipboard.release()")
  await expect(page.getByTestId("chat-image-importing")).toHaveCount(0)
  await expect(editor).toHaveText("")
  await page.evaluate("f.clipboard.pause='file'")
  await editor.evaluate(el=>{
    const data=new DataTransfer()
    data.items.add(new File([new Uint8Array([1])],"过期.png",{type:"image/png"}))
    el.dispatchEvent(new ClipboardEvent("paste",{clipboardData:data,bubbles:true,cancelable:true}))
  })
  await page.waitForFunction("!!f.clipboard.release")
  await editor.evaluate(el=>{el.blur();el.focus()})
  await page.evaluate("f.clipboard.release()")
  await expect(page.getByTestId("chat-image-importing")).toHaveCount(0)
  await expect(page.getByTestId("composer-images")).toHaveCount(0)
  await page.keyboard.press("Control+v")
  await expect(editor).toHaveText("普通文字")
  const drop = async (ids:number[]) => page.locator(".chatpane").evaluate((pane,ids) => {
    const data = new DataTransfer()
    for (const id of ids) data.items.add(new File([new Uint8Array([id])],id+".png",{type:"image/png"}))
    pane.dispatchEvent(new DragEvent("drop",{dataTransfer:data,bubbles:true,cancelable:true}))
  },ids)
  await drop([1,2,3,4,5,6,7])
  await expect(page.getByTestId("composer-images").getByRole("img")).toHaveCount(7)
  await drop([7,8,9])
  await expect(page.getByTestId("composer-images").getByRole("img")).toHaveCount(8)
  await expect(page.getByRole("button",{name:"移除8.png"})).toBeVisible()
  await expect(editor).toHaveText("普通文字")
  assert.deepEqual(errors,[])
})

for (const [platform, mod] of [["darwin","Meta"], ["win32","Control"]]) {
  test(`681 ${platform} 预览复制后 ${mod}+V 保留选区和附件，重复去重、复看、移除，手动发送才带图`, async t => {
    const { page, editor, errors } = await setup(t)
    await page.evaluate(`f.platform("${platform}")`)
    const attachments = page.getByTestId("composer-images")
    await editor.fill("保留选中的草稿")
    await page.locator("#preview button").click()
    const dialog = page.getByRole("dialog")
    await expect(dialog.getByRole("button",{name:"图片菜单"})).toBeVisible()
    if (platform === "darwin") {
      await dialog.getByRole("img").click({button:"right"})
      await page.getByRole("menuitem",{name:/复制图片/}).click()
    } else await page.keyboard.press(mod + "+c")
    await expect(dialog.locator(".viewer-feedback")).toHaveText("图片已复制")
    await page.keyboard.press("Escape")
    await expect(dialog).toHaveCount(0)
    await editor.focus()
    await editor.evaluate(el => getSelection()!.selectAllChildren(el))
    const paste = () => page.keyboard.press(mod + "+v")
    await page.keyboard.press(mod + "+Shift+v")
    await page.waitForFunction("f.clipboard.reads===1")
    assert.equal(await page.evaluate("f.clipboard.checks"),0)
    await expect(attachments).toHaveCount(0)
    await paste()
    await expect(attachments.getByRole("img")).toHaveCount(1)
    await expect(editor).toBeFocused()
    await expect(editor).toHaveText("保留选中的草稿")
    await expect(editor.locator("img")).toHaveCount(0)
    assert.equal(await page.evaluate("getSelection().toString()"),"保留选中的草稿")
    await paste()
    await page.waitForFunction("f.clipboard.checks===2")
    await expect(attachments.getByRole("img")).toHaveCount(1)
    await attachments.getByRole("button",{name:"预览测试头像"}).click()
    await expect(dialog.getByRole("img")).toBeVisible()
    await page.keyboard.press("Escape")
    await attachments.getByRole("button",{name:"移除测试头像"}).click()
    await expect(attachments).toHaveCount(0)
    await editor.focus()
    await paste()
    await expect(attachments.getByRole("img")).toHaveCount(1)
    assert.equal(await page.evaluate("f.requests.length"),0)
    await page.evaluate("f.select()")
    await page.getByRole("button",{name:"发送",exact:true}).click()
    await page.waitForFunction("f.requests.length===1 && f.streamOpen()")
    assert.deepEqual(await page.evaluate("f.requests.map(r=>[r.novelId,r.message,r.images.map(i=>[i.kind,i.title])])"),
      [["book","保留选中的草稿",[["avatar","测试头像"]]]])
    await expect(attachments).toHaveCount(0)
    await page.evaluate("f.push({type:'finish'});f.end()")
    assert.deepEqual(errors,[])
  })
}

test("681 其他文字、已换图、切换草稿或迟到的剪贴板结果不误贴旧图", async t => {
  const { page, editor, errors } = await setup(t)
  const paste = () => page.keyboard.press("Control+v")
  const attachments = page.getByTestId("composer-images")
  await editor.focus()
  await paste()
  await page.waitForFunction("f.clipboard.reads===1")
  assert.equal(await page.evaluate("f.clipboard.checks"),0)
  await page.locator("#preview button").click()
  await page.getByRole("button",{name:"图片菜单"}).click()
  await page.getByRole("menuitem",{name:/复制图片/}).click()
  await expect(page.locator(".viewer-feedback")).toHaveText("图片已复制")
  await page.keyboard.press("Escape")
  await editor.focus()
  await page.evaluate("f.clipboard.text='普通文字'")
  await paste()
  await expect(editor).toHaveText("普通文字")
  assert.equal(await page.evaluate("f.clipboard.checks"),0)
  await page.evaluate("f.clipboard.text='';f.savedId=f.clipboard.id;f.clipboard.id='different'")
  await paste()
  await page.waitForFunction("f.clipboard.checks===1")
  await expect(attachments).toHaveCount(0)
  await page.evaluate("f.clipboard.id=f.savedId")
  for (const step of ["text","image"]) {
    await page.evaluate(`f.clipboard.pause="${step}"`)
    await editor.focus()
    await paste()
    await page.waitForFunction("!!f.clipboard.release")
    await page.evaluate(`f.chat.setState({draftId:'draft-${step}'});f.clipboard.release()`)
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())))
    await expect(attachments).toHaveCount(0)
  }
  await page.evaluate("f.clipboard.pause='image'")
  await paste()
  await page.waitForFunction("!!f.clipboard.release")
  await editor.fill("正在编辑")
  await page.evaluate("f.clipboard.release()")
  await expect(editor).toHaveText("正在编辑")
  await expect(attachments).toHaveCount(0)
  assert.equal(await page.evaluate("f.requests.length"),0)
  assert.deepEqual(errors,[])
})

test("680 真实图片菜单 → 对话草稿保留文字/聚焦/复看/去重/移除 → 仅手动发送带图", async t => {
  const { page, editor, mount, errors } = await setup(t)
  await editor.fill("保留草稿")
  const enter = async () => {
    await page.getByRole("button",{name:"图片菜单"}).click()
    await page.getByRole("menuitem",{name:"引导到对话"}).click()
    await expect(page.getByRole("dialog")).toHaveCount(0)
    await expect(editor).toBeFocused()
    await expect(editor).toHaveText("保留草稿")
    await expect(page.getByTestId("composer-images").getByRole("button",{name:"预览测试头像"})).toHaveCount(1)
    assert.equal(await page.evaluate("f.requests.length"),0)
  }
  await page.locator("#preview button").click()
  await enter()
  await page.getByTestId("composer-images").getByRole("button",{name:"预览测试头像"}).click()
  await enter()
  await page.getByRole("button",{name:"移除测试头像"}).click()
  await expect(page.getByTestId("composer-images")).toHaveCount(0)
  await page.locator("#preview button").click()
  await enter()
  const send = page.getByRole("button",{name:"发送",exact:true})
  await expect(send).toBeDisabled()
  await page.evaluate("f.select()")
  await send.click()
  await page.waitForFunction("f.requests.length===1 && f.streamOpen()")
  assert.deepEqual(await page.evaluate("f.requests.map(r=>[r.novelId,r.message,r.images.map(i=>i.title)])"),[["book","保留草稿",["测试头像"]]])
  await expect(page.getByTestId("composer-images")).toHaveCount(0)
  await expect(page.getByTestId("message-images")).toHaveCount(1)
  // While streaming, a queued text and the draft for a later turn are separate.
  await page.evaluate("f.chat.getState().enqueueMessage({id:'queued',text:'已排队'})")
  await editor.fill("下条图文")
  await page.locator("#preview button").click()
  await page.getByRole("button",{name:"图片菜单"}).click()
  await page.getByRole("menuitem",{name:"引导到对话"}).click()
  await expect(page.getByTestId("composer-images")).toHaveCount(1)
  await page.evaluate("f.push({type:'finish'});f.end()")
  await page.waitForFunction("f.requests.length === 2")
  assert.deepEqual(await page.evaluate("f.requests.slice(1).map(r=>[r.message,!!r.images])"),[["已排队",false]])
  await expect(editor).toHaveText("下条图文")
  await expect(page.getByTestId("composer-images")).toHaveCount(1)
  await page.evaluate("f.chat.getState().enqueueMessage({id:'uncertain',text:'结果未知'});f.push({type:'finish'});f.end()")
  await page.waitForFunction("f.requests.length === 3 && !f.state().isGenerating")
  assert.equal(await page.evaluate("f.chat.getState().queuedMessages.length"),0)
  assert.equal(await page.evaluate("JSON.parse(f.chat.getState().pendingRequest.body).message"),"结果未知")
  await expect(editor).toHaveText("下条图文")
  await expect(page.getByTestId("composer-images")).toHaveCount(1)
  await mount()
  await page.locator("#preview button").click()
  await page.getByRole("button",{name:"图片菜单"}).click()
  await page.getByRole("menuitem",{name:"引导到对话"}).click()
  await expect(editor).toHaveText("")
  await page.evaluate("f.select()")
  await send.click()
  await page.waitForFunction("f.requests.length === 1 && f.streamOpen()")
  assert.deepEqual(await page.evaluate("[f.requests[0].message,f.requests[0].images.length]"),["图片",1])
  await expect(page.getByTestId("composer-images")).toHaveCount(0)
  await page.evaluate("f.push({type:'finish'});f.end()")

  for (const { original, userEdited } of [
    {original:"保留其他草稿", userEdited:false},
    {original:"保留其他草稿", userEdited:true},
    {original:"修改后的图文", userEdited:false},
    {original:"", userEdited:false},
  ]) {
    await mount()
    await page.evaluate("f.edit()")
    await page.waitForFunction("f.state().conversationId==='edited' && f.state().recoveryStatus==='ready'")
    await editor.fill(original)
    await page.locator("[data-mid=original]").hover()
    await page.locator("[data-action=edit]").click()
    await page.getByRole("textbox",{name:"编辑消息内容"}).fill("修改后的图文")
    await page.locator("[data-editor-action=send]").click()
    const retry = page.getByRole("button",{name:"核对上次发送"})
    await expect(retry).toBeVisible()
    assert.equal(await page.evaluate("f.state().draft"), original === "保留其他草稿" ? "保留其他草稿\n修改后的图文" : "修改后的图文")
    if (userEdited) {
      // Retyping exactly the automatic restoration still counts as a manual change.
      await editor.fill("自己写的内容")
      await editor.fill("保留其他草稿\n修改后的图文")
    }
    await retry.click()
    await page.waitForFunction("f.requests.length === 2 && f.streamOpen()")
    assert.equal(await page.evaluate("JSON.stringify(f.requests[0])===JSON.stringify(f.requests[1])"),true)
    assert.equal(await page.evaluate("f.state().draft"), userEdited ? "保留其他草稿\n修改后的图文" : original)
    await expect(page.getByTestId("composer-images")).toHaveCount(0)
    await page.evaluate("f.push({type:'finish'});f.end()")
  }
  assert.deepEqual(errors,[])
})
