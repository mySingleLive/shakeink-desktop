import assert from "node:assert/strict"
import { test as nodeTest } from "node:test"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { build } from "esbuild"
import postcss from "postcss"
import tailwindcss from "@tailwindcss/postcss"
import { chromium, type Browser, type Page } from "playwright-core"

const test = Object.assign((name: string, run: () => Promise<void>) => nodeTest(name, { timeout: 120_000 }, run), { before: nodeTest.before, after: nodeTest.after })

// The production WorkEntryDialog, its store and the real ThemeProvider/QueryClient run in Chromium. The desktop
// bridge and the two local HTTP routes are controlled fixtures. Component evidence only, not Electron acceptance.
const cssPath = resolve("src/app/globals.css")
const stylesheet = (async () => (await postcss([tailwindcss()]).process(await readFile(cssPath, "utf8"), { from: cssPath })).css + "\n" + await readFile("src/app/desktop.css", "utf8"))()
const bundle = build({ stdin: { loader: "tsx", sourcefile: "work-entry-fixture.tsx", resolveDir: process.cwd(), contents: `
import React from 'react';import {createRoot} from 'react-dom/client';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {ThemeProvider} from 'next-themes';import {Toaster} from 'sonner';
import {WorkEntryDialog} from './src/components/desktop/WorkEntryDialog';
import {openWorkEntry,useWorkEntryStore,observeWorkEntryTargets} from './src/lib/desktop/work-entry';
import {useNovelImportStore} from './src/lib/desktop/novel-import';
import {useChatStore} from './src/stores/chat';
import {useDesktopStore} from './src/stores/desktop';
globalThis.mountWorkEntry=(options={})=>{
 const calls=[],fetches=[],queue={choose:[],confirm:[],title:[]};
 window.desktop={
  workEntry:async action=>{calls.push(structuredClone(action));if(action.type==='choose'){const next=queue.choose.shift();if(next instanceof Error)throw next;return next??null}
   if(action.type==='confirm'){const next=queue.confirm.shift();if(typeof next==='function')return next();if(next instanceof Error)throw next;return next}return null},
  novelImport:async action=>{calls.push({novelImport:structuredClone(action)});return {view:null}},
  pathForFile:file=>(globalThis.__emptyPaths||[]).includes(file.name)?'':('/dropped/'+file.name),
 };
 const realFetch=window.fetch;
 window.fetch=async(url,init={})=>{const path=String(url);fetches.push({path,body:init.body?JSON.parse(init.body):null});
  if(path==='/api/models')return Response.json(options.models??{defaultModelId:'m1',models:[{id:'m1',name:'受控模型',provider:'openai',modelId:'x',tier:'NORMAL',contextWindow:0,free:false,thinkingEfforts:[]}]});
  if(path==='/api/generate/title'){const next=queue.title.shift()??{title:'雾港来信'};if(next.wait)await new Promise((done,fail)=>{const t=setTimeout(done,next.wait);init.signal?.addEventListener('abort',()=>{clearTimeout(t);fail(Object.assign(new Error('aborted'),{name:'AbortError'}))})});return next.status?Response.json({error:next.error},{status:next.status}):Response.json({title:next.title})}
  return realFetch(url,init)};
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 useDesktopStore.setState({bootstrap:{platform:options.platform||'darwin'}});
 if(options.novels)client.setQueryData(['novels'],{novels:options.novels,unavailableWorks:[]});
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const stop=observeWorkEntryTargets();
 root.render(<ThemeProvider attribute='class' themes={['paper','ink']} enableSystem={false} forcedTheme={options.theme||'paper'}><QueryClientProvider client={client}><button id='trigger' onClick={()=>openWorkEntry('sidebar',options.preset)}>入口</button><WorkEntryDialog/><Toaster/></QueryClientProvider></ThemeProvider>);
 return {calls,fetches,queue,state:()=>JSON.parse(JSON.stringify({...useWorkEntryStore.getState(),trigger:null})),importState:()=>({screen:useNovelImportStore.getState().screen,open:useNovelImportStore.getState().open}),
  chat:useChatStore,unmount(){stop();root.unmount();host.remove()}};
};` }, bundle: true, platform: "browser", format: "esm", outfile: "work-entry-fixture.js", loader: { ".ttf": "dataurl" }, define: { "process.env.NODE_ENV": '"development"', "process.env": "{}" }, minify: true, write: false, tsconfig: "tsconfig.json" }).then(result => ({ script: result.outputFiles!.find(file => file.path.endsWith(".js"))!.text, css: result.outputFiles!.find(file => file.path.endsWith(".css"))?.text ?? "" }))

let browser: Browser
test.before(async () => { browser = await chromium.launch({ headless: true, timeout: 60_000, ...(process.env.SHAKEINK_TEST_CHROMIUM ? { executablePath: process.env.SHAKEINK_TEST_CHROMIUM } : {}) }) })
test.after(async () => { await browser?.close() })

const base = { folderName: "雾港来信", displayPath: "~/Documents/雾港来信" }
const probes = {
  empty: { ...base, kind: "empty" },
  work: { ...base, folderName: "长夜灯", displayPath: "~/Documents/长夜灯", kind: "work", work: { title: "长夜灯", novelId: "n-1" } },
  novel: { ...base, folderName: "青崖剑录", displayPath: "~/Downloads/青崖剑录", kind: "novel", novel: { count: 14, formats: ["txt", "docx"], samples: ["正文/第001章.txt", "人物设定.docx"], suggestedTitle: "青崖剑录", unsupported: 1, truncated: false }, unsupported: 1, excerpt: "第一章 山门" },
  other: { ...base, kind: "other" },
  epub: { ...base, kind: "unsupported-only", unsupported: 2 },
  protectedInWork: { ...base, kind: "protected", inWork: true },
  incomplete: { ...base, kind: "work-incomplete", work: { title: "x", novelId: null } },
  limited: { ...base, kind: "other", limited: true },
}
const ID = "7d2f8c1a-4b3e-4f6a-9c8d-1e2f3a4b5c6d"

async function scenario(options: Record<string, unknown>, run: (page: Page) => Promise<void>) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } }), errors: string[] = []
  page.on("pageerror", error => errors.push(error.message))
  try {
    await page.route("**/*", route => route.request().isNavigationRequest() ? route.fulfill({ contentType: "text/html", body: "<div></div>" }) : route.abort())
    await page.goto("http://127.0.0.1:1/work-entry")
    const fixture = await bundle
    await page.addStyleTag({ content: await stylesheet }); if (fixture.css) await page.addStyleTag({ content: fixture.css })
    await page.addScriptTag({ content: fixture.script, type: "module" })
    await page.waitForFunction(() => typeof (window as any).mountWorkEntry === "function")
    await page.evaluate(options => { (window as any).f = (window as any).mountWorkEntry(options) }, options)
    await run(page)
    assert.deepEqual(errors, [])
  } finally { await page.evaluate(() => (window as any).f?.unmount()).catch(() => {}); await page.close() }
}
const dialog = (page: Page) => page.getByRole("dialog").first()
const primary = (page: Page, name: string) => dialog(page).locator(".we-footer").getByRole("button", { name })
async function open(page: Page) { await page.click("#trigger"); await dialog(page).waitFor() }
async function pick(page: Page, probe: unknown) {
  await page.evaluate(([probe, id]) => (window as any).f.queue.choose.push({ id, probe }), [probe, ID] as const)
  await dialog(page).getByRole("button", { name: /^(打开|更换)$/ }).click()
  await page.waitForFunction(() => (window as any).f.state().phase === "idle" && (window as any).f.state().folder)
}
const state = (page: Page) => page.evaluate(() => (window as any).f.state())
const calls = (page: Page) => page.evaluate(() => (window as any).f.calls)

test("WE-70/71/72 initial state, empty folder without a tag, name required, confirm hands the folder to the wizard", () => scenario({}, async page => {
  await open(page)
  assert.equal(await dialog(page).getByRole("heading").first().textContent().catch(() => null) ?? await dialog(page).locator("[data-slot=dialog-title]").textContent(), "创建作品")
  await dialog(page).getByText("选择或拖入文件夹", { exact: true }).waitFor()
  assert.equal(await primary(page, "创建作品").isDisabled(), true)
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "作品名称")
  await pick(page, probes.empty)
  assert.equal(await dialog(page).locator(".we-detect").count(), 0, "empty folders show no tag or explanation")
  await dialog(page).getByText("~/Documents/雾港来信").waitFor()
  await dialog(page).getByText("填写作品名称后即可继续。").waitFor()
  assert.equal(await primary(page, "创建作品").isDisabled(), true)
  await dialog(page).getByLabel("作品名称").fill("   ")
  assert.equal(await primary(page, "创建作品").isDisabled(), true)
  await dialog(page).getByLabel("作品名称").fill("  雾港来信  ")
  await page.evaluate(() => (window as any).f.queue.confirm.push({ kind: "empty", target: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d" }))
  await primary(page, "创建作品").click()
  await page.waitForFunction(() => !(window as any).f.state().open)
  const s = await state(page)
  assert.equal(s.wizardRequest.title, "雾港来信")
  assert.equal(s.wizardRequest.target, "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d")
  assert.deepEqual((await calls(page)).find((c: any) => c.type === "confirm"), { type: "confirm", id: ID, title: "雾港来信" })
}))

test("WE-73/74/75/121 work folder: 打开作品, title filled when empty, AI hidden, confirm reveals the work", () => scenario({ novels: [{ id: "n-1", title: "长夜灯" }] }, async page => {
  await open(page)
  await pick(page, probes.work)
  assert.equal(await dialog(page).locator("[data-slot=dialog-title]").textContent(), "打开作品")
  assert.equal(await dialog(page).getByLabel("作品名称").inputValue(), "长夜灯")
  assert.equal(await dialog(page).locator(".we-ai").count(), 0)
  await dialog(page).getByText("《长夜灯》已在作品列表中，打开后在侧栏定位到它。").waitFor()
  await dialog(page).getByLabel("作品名称").fill("")
  assert.equal(await primary(page, "打开作品").isDisabled(), true)
  await dialog(page).getByLabel("作品名称").fill("长夜灯")
  await page.evaluate(() => (window as any).f.queue.confirm.push({ kind: "work", novelId: "n-1" }))
  await primary(page, "打开作品").click()
  await page.waitForFunction(() => !(window as any).f.state().open)
  assert.equal((await state(page)).revealRequest.novelId, "n-1")
}))

test("WE-57 a typed name is kept for a work folder; unlisted work text", () => scenario({}, async page => {
  await open(page)
  await dialog(page).getByLabel("作品名称").fill("我的书")
  await pick(page, probes.work)
  assert.equal(await dialog(page).getByLabel("作品名称").inputValue(), "我的书")
  await dialog(page).getByText("这是玄印写作的作品《长夜灯》。").waitFor()
}))

test("WE-76/77/58/60 novel folder: 导入作品, suggested title, counts and EPUB note; confirm starts the import with the entry", () => scenario({}, async page => {
  await open(page)
  await pick(page, probes.novel)
  assert.equal(await dialog(page).locator("[data-slot=dialog-title]").textContent(), "导入作品")
  assert.equal(await dialog(page).getByLabel("作品名称").inputValue(), "青崖剑录")
  await dialog(page).getByText("找到 14 个可导入的文件，将作为《青崖剑录》导入。").waitFor()
  await dialog(page).getByText("⚠ 另有 1 个 MOBI/AZW 暂不支持，不会导入。").waitFor()
  await dialog(page).getByText("正文/第001章.txt").waitFor()
  // Still auto-filled: another novel folder replaces it; a typed name survives.
  await pick(page, { ...probes.novel, novel: { ...probes.novel.novel, suggestedTitle: "电子书", truncated: true } })
  assert.equal(await dialog(page).getByLabel("作品名称").inputValue(), "电子书")
  await dialog(page).getByText("找到至少 14 个可导入的文件，将作为《电子书》导入。").waitFor()
  await dialog(page).getByLabel("作品名称").fill("我的长篇")
  await pick(page, probes.novel)
  assert.equal(await dialog(page).getByLabel("作品名称").inputValue(), "我的长篇")
  await page.evaluate(id => (window as any).f.queue.confirm.push({ kind: "novel", source: id }), ID)
  await primary(page, "导入作品").click()
  await page.waitForFunction(() => (window as any).f.calls.some((c: any) => c.novelImport?.type === "choose"))
  assert.deepEqual((await calls(page)).find((c: any) => c.novelImport)?.novelImport, { type: "choose", entry: ID, title: "我的长篇" })
  assert.equal((await state(page)).open, false)
}))

for (const theme of ["paper", "ink"] as const) test(`WE-79/91/119 unusable folders are disabled with warning, never destructive, colors (${theme})`, () => scenario({ theme }, async page => {
  await open(page)
  const cases: [unknown, string, string][] = [
    [probes.other, "不能使用", "文件夹里有其他内容，但没有可导入的小说文件。创建新作品请选择空文件夹。"],
    [probes.epub, "暂不支持", "文件夹中只有 MOBI、AZW 文件，暂不支持导入。请先转换为 TXT 或 DOCX，或选择其他文件夹。"],
    [probes.protectedInWork, "不能使用", "不能使用作品内部的文件夹。"],
    [probes.incomplete, "未完成", "这个作品还没有创建完成，请回到原来的对话重试创建。"],
    [probes.limited, "不能使用", "文件夹层级过深或内容过多，没有找到可导入的小说文件。"],
  ]
  await dialog(page).getByLabel("作品名称").fill("任意")
  for (const [probe, tag, text] of cases) {
    await pick(page, probe)
    await dialog(page).getByText(text, { exact: true }).waitFor()
    assert.equal(await primary(page, "创建作品").isDisabled(), true)
    const colors = await page.evaluate(() => {
      const tag = document.querySelector(".we-tag")!, probe = document.createElement("span"); document.querySelector(".we-dialog")!.append(probe)
      probe.style.color = "var(--warning)"; const warning = getComputedStyle(probe).color
      probe.style.color = "var(--destructive)"; const destructive = getComputedStyle(probe).color
      probe.remove(); return { tag: getComputedStyle(tag).color, text: tag.textContent, warning, destructive }
    })
    assert.equal(colors.text, tag); assert.equal(colors.tag, colors.warning); assert.notEqual(colors.tag, colors.destructive)
  }
}))

test("WE-80 a changed folder shows the 已变化 state and keeps the name", () => scenario({}, async page => {
  await open(page)
  await pick(page, probes.empty)
  await dialog(page).getByLabel("作品名称").fill("雾港来信")
  await page.evaluate(() => (window as any).f.queue.confirm.push(new Error("Error invoking remote method 'desktop:work-entry': Error: WORK_ENTRY_CHANGED:所选文件夹的内容已变化，请重新选择。")))
  await primary(page, "创建作品").click()
  await dialog(page).getByText("已变化", { exact: true }).waitFor()
  await dialog(page).getByText("所选文件夹的内容已变化，请重新选择。").waitFor()
  assert.equal(await primary(page, "创建作品").isDisabled(), true)
  assert.equal(await dialog(page).getByRole("button", { name: "更换" }).isDisabled(), false)
  assert.equal(await dialog(page).getByLabel("作品名称").inputValue(), "雾港来信")
  assert.equal(await dialog(page).getByText("WORK_ENTRY_CHANGED").count(), 0)
}))

test("WE-83/86/89/92b/92e clicking the AI icon is quick naming; busy state; exclusions; keyboard", () => scenario({}, async page => {
  await open(page)
  await pick(page, probes.novel)
  await page.evaluate(() => (window as any).f.queue.title.push({ title: "青崖问剑", wait: 300 }))
  const ai = dialog(page).locator(".we-ai-button")
  await ai.click()
  await page.waitForFunction(() => document.querySelector(".we-ai-button")?.getAttribute("aria-label") === "正在起名")
  assert.equal(await dialog(page).getByLabel("作品名称").getAttribute("readonly"), "")
  await ai.click({ force: true })
  await page.waitForFunction(() => (document.querySelector("[aria-label=作品名称]") as HTMLInputElement).value === "青崖问剑")
  const titleCalls = (await page.evaluate(() => (window as any).f.fetches)).filter((f: any) => f.path === "/api/generate/title")
  assert.equal(titleCalls.length, 1, "a second click while busy does nothing")
  assert.deepEqual(titleCalls[0].body, { mode: "quick", context: { folderName: "青崖剑录", files: ["正文/第001章.txt", "人物设定.docx"], excerpt: "第一章 山门" }, exclude: [] })
  assert.equal(await page.evaluate(() => { const i = document.querySelector("[aria-label=作品名称]") as HTMLInputElement; return i.selectionStart === 0 && i.selectionEnd === i.value.length }), true, "result is selected")
  await ai.focus(); await page.keyboard.press("Enter")
  await page.waitForFunction(() => (window as any).f.fetches.filter((f: any) => f.path === "/api/generate/title").length === 2)
  await page.waitForFunction(() => !(window as any).f.state().naming.busy)
  await ai.focus(); await page.keyboard.press("Space")
  await page.waitForFunction(() => (window as any).f.fetches.filter((f: any) => f.path === "/api/generate/title").length === 3)
  const third = (await page.evaluate(() => (window as any).f.fetches)).filter((f: any) => f.path === "/api/generate/title")[2]
  assert.deepEqual(third.body.exclude, ["青崖问剑", "雾港来信"])
  // AI names are typed names: a new novel folder keeps them.
  await page.waitForFunction(() => !(window as any).f.state().naming.busy)
  const named = await dialog(page).getByLabel("作品名称").inputValue()
  await pick(page, probes.novel)
  assert.equal(await dialog(page).getByLabel("作品名称").inputValue(), named)
}))

test("WE-84/85/92c/92d hover menu, keyboard menu, brief popup", () => scenario({ preset: "仙侠" }, async page => {
  await open(page)
  await pick(page, probes.empty)
  const ai = dialog(page).locator(".we-ai-button")
  await ai.hover()
  await page.getByRole("menuitem", { name: /快速起名/ }).waitFor()
  assert.equal(await ai.getAttribute("aria-expanded"), "true")
  await page.mouse.move(5, 5)
  await page.waitForFunction(() => !document.querySelector("#we-ai-menu"))
  await ai.focus(); await page.keyboard.press("ArrowDown")
  await page.waitForFunction(() => document.activeElement?.textContent?.startsWith("快速起名"))
  await page.keyboard.press("ArrowDown"); assert.match(await page.evaluate(() => document.activeElement?.textContent ?? ""), /^按要求起名/)
  // docs/627: 暂不起名 is the third item of a new work's menu.
  await page.keyboard.press("ArrowDown"); assert.match(await page.evaluate(() => document.activeElement?.textContent ?? ""), /^暂不起名/)
  await page.keyboard.press("ArrowDown"); assert.match(await page.evaluate(() => document.activeElement?.textContent ?? ""), /^快速起名/)
  await page.keyboard.press("Escape")
  await page.waitForFunction(() => !document.querySelector("#we-ai-menu"))
  assert.equal(await page.evaluate(() => document.activeElement?.className.includes("we-ai-button")), true)
  assert.equal((await state(page)).open, true, "Esc in the menu keeps the dialog")
  await ai.hover(); await page.getByRole("menuitem", { name: /按要求起名/ }).click()
  const area = dialog(page).getByLabel("起名要求")
  await area.waitFor()
  const go = dialog(page).locator(".we-pop").getByRole("button", { name: "起名" })
  assert.equal(await go.isDisabled(), true)
  await area.fill("东方玄幻\n四个字")
  await page.keyboard.press("Escape")
  await page.waitForFunction(() => !document.querySelector(".we-pop"))
  assert.equal((await state(page)).open, true, "Esc in the popup keeps the dialog")
  await ai.hover(); await page.getByRole("menuitem", { name: /按要求起名/ }).click()
  assert.equal(await area.inputValue(), "东方玄幻\n四个字", "the brief is kept")
  await area.focus(); await area.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(el.value.length, el.value.length)); await page.keyboard.press("Enter")
  assert.equal(await area.inputValue(), "东方玄幻\n四个字\n", "Enter is a newline")
  await page.keyboard.press(process.platform === "darwin" ? "Meta+Enter" : "Control+Enter")
  await page.waitForFunction(() => (window as any).f.fetches.some((f: any) => f.path === "/api/generate/title"))
  const body = (await page.evaluate(() => (window as any).f.fetches)).find((f: any) => f.path === "/api/generate/title").body
  assert.deepEqual(body, { mode: "brief", brief: "东方玄幻\n四个字", context: { preset: "题材：仙侠" }, exclude: [] })
}))

test("WE-87 failure is a neutral grey line", () => scenario({}, async page => {
  await open(page)
  await page.evaluate(() => (window as any).f.queue.title.push({ status: 502, error: "起名未完成，请重试" }))
  await dialog(page).locator(".we-ai-button").click()
  const line = dialog(page).getByText("起名未完成，请重试")
  await line.waitFor()
  const colors = await page.evaluate(() => { const el = document.querySelector(".we-help")!, p = document.createElement("span"); el.append(p); p.style.color = "var(--muted-foreground)"; const muted = getComputedStyle(p).color; p.style.color = "var(--destructive)"; const red = getComputedStyle(p).color; p.remove(); return { color: getComputedStyle(el).color, muted, red } })
  assert.equal(colors.color, colors.muted); assert.notEqual(colors.color, colors.red)
}))

for (const [name, models] of [["no model", { defaultModelId: null, models: [] }], ["disabled default", { defaultModelId: "gone", models: [{ id: "m1", name: "x", provider: "openai", modelId: "x", tier: "NORMAL", contextWindow: 0, free: false, thinkingEfforts: [] }] }]] as const)
  test(`WE-88/117 AI naming is unavailable with ${name}`, () => scenario({ models }, async page => {
    await open(page)
    const ai = dialog(page).locator(".we-ai-button")
    await page.waitForFunction(() => (window as any).f.fetches.some((f: any) => f.path === "/api/models"))
    await page.waitForFunction(() => (document.querySelector(".we-ai-button") as HTMLButtonElement).disabled)
    assert.equal(await ai.getAttribute("title"), "先在设置中添加文本模型")
  }))

test("WE-118/90 closing while naming drops the late result; reopening starts fresh", () => scenario({}, async page => {
  await open(page)
  await page.evaluate(() => (window as any).f.queue.title.push({ title: "迟到的书名", wait: 400 }))
  await dialog(page).locator(".we-ai-button").click()
  await page.keyboard.press("Escape")
  await page.waitForFunction(() => !(window as any).f.state().open)
  await page.waitForTimeout(500)
  await open(page)
  assert.equal(await dialog(page).getByLabel("作品名称").inputValue(), "")
  assert.equal((await state(page)).naming.busy, false)
}))

test("WE-109/115f Esc while confirming: the late empty result is revoked, no wizard", () => scenario({}, async page => {
  await open(page)
  await pick(page, probes.empty)
  await dialog(page).getByLabel("作品名称").fill("a")
  await page.evaluate(() => (window as any).f.queue.confirm.push(() => new Promise(done => setTimeout(() => done({ kind: "empty", target: "1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e" }), 300))))
  await primary(page, "创建作品").click()
  assert.equal(await dialog(page).getByRole("button", { name: "更换" }).isDisabled(), true)
  await page.keyboard.press("Escape")
  await page.waitForFunction(() => (window as any).f.calls.some((c: any) => c.type === "revoke"))
  const s = await state(page)
  assert.equal(s.wizardRequest, null)
  assert.deepEqual((await calls(page)).filter((c: any) => c.type === "release"), [], "a folder being confirmed is not released")
}))

test("WE-109 cancel releases the chosen folder", () => scenario({}, async page => {
  await open(page)
  await pick(page, probes.empty)
  await dialog(page).getByRole("button", { name: "取消" }).click()
  await page.waitForFunction(() => (window as any).f.calls.some((c: any) => c.type === "release"))
  assert.deepEqual((await calls(page)).find((c: any) => c.type === "release"), { type: "release", id: ID })
  await page.waitForFunction(() => document.activeElement?.id === "trigger")
}))

test("WE-92g Tab stays inside the dialog; Esc returns focus to the entry", () => scenario({}, async page => {
  await page.focus("#trigger"); await page.keyboard.press("Enter"); await dialog(page).waitFor()
  for (let i = 0; i < 8; i++) { await page.keyboard.press("Tab"); await page.waitForTimeout(50); // Base UI focus guards bounce focus back into the popup; they count as inside the trap.
    const where = await page.evaluate(() => ({ inside: !!document.activeElement?.closest(".we-dialog"), html: document.activeElement?.outerHTML.slice(0, 120) })); assert.equal(where.inside, true, `tab ${i}: ${JSON.stringify(where)}`) }
  assert.equal(await page.evaluate(() => document.activeElement?.id), "", "focus never reached the page behind")
  await page.keyboard.press("Escape")
  await page.waitForFunction(() => document.activeElement?.id === "trigger")
}))

test("WE-63/105 a token stays live only while it matches the creation request", () => scenario({}, async page => {
  await page.evaluate(() => { const chat = (window as any).f.chat; chat.setState({ novelCreationRequestId: "req-1", pendingNovelTarget: { token: "2c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f", requestId: "req-1" } }) })
  await page.evaluate(() => { const chat = (window as any).f.chat; chat.setState({ novelCreationRequestId: "req-2" }) })
  await page.waitForFunction(() => (window as any).f.calls.some((c: any) => c.type === "revoke"))
  assert.deepEqual((await calls(page)).filter((c: any) => c.type === "revoke"), [{ type: "revoke", target: "2c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f" }])
}))

// ── docs/626 创作向导 / 对话创建 menu on the 创建作品 button ──
const TARGET = "3d4e5f6a-7b8c-4d9e-8f0a-1b2c3d4e5f6a"
const goButton = (page: Page) => dialog(page).locator("[data-create-button]")
const menuShown = (page: Page) => page.evaluate(() => !!document.getElementById("we-go-menu"))
async function readyEmpty(page: Page, name = "雾港来信") { await open(page); await pick(page, probes.empty); await dialog(page).getByLabel("作品名称").fill(name) }

test("CM-10/11/12 the menu exists only for a confirmable empty folder", () => scenario({}, async page => {
  await open(page)
  assert.equal(await primary(page, "创建作品").getAttribute("aria-haspopup"), null, "no folder yet")
  await pick(page, probes.empty)
  assert.equal(await goButton(page).isDisabled(), true)
  assert.equal(await goButton(page).getAttribute("aria-haspopup"), null)
  assert.equal(await dialog(page).locator(".we-chev").count(), 0)
  await goButton(page).hover({ force: true }); await page.waitForTimeout(80); assert.equal(await menuShown(page), false)
  await dialog(page).getByLabel("作品名称").fill("雾港来信")
  assert.equal(await primary(page, "创建作品").isDisabled(), false, "the accessible name stays 创建作品")
  assert.equal(await goButton(page).getAttribute("aria-haspopup"), "menu")
  assert.equal(await goButton(page).getAttribute("aria-expanded"), "false")
  assert.equal(await dialog(page).locator(".we-chev[aria-hidden=true]").count(), 1)
  for (const [probe, label] of [[probes.work, "打开作品"], [probes.novel, "导入作品"]] as const) {
    await pick(page, probe)
    assert.equal(await primary(page, label).getAttribute("aria-haspopup"), null, label)
    assert.equal(await dialog(page).locator(".we-chev, [data-create-button]").count(), 0, label)
  }
}))

test("CM-13/14/14a/14b hover opens an upward right-aligned menu; the gap keeps it; leaving closes after 160ms; clearing the name closes it", () => scenario({}, async page => {
  await readyEmpty(page)
  await goButton(page).hover()
  await page.getByRole("menuitem", { name: /创作向导/ }).waitFor()
  assert.equal(await goButton(page).getAttribute("aria-expanded"), "true")
  const items = await page.getByRole("menuitem").allTextContents()
  assert.deepEqual(items, ["创作向导选择题材和模板，逐步生成提示词", "对话创建直接在对话中和 AI 商量"])
  const box = await page.evaluate(() => { const m = document.getElementById("we-go-menu")!.getBoundingClientRect(), b = document.querySelector("[data-create-button]")!.getBoundingClientRect(); return { mb: m.bottom, bt: b.top, mr: m.right, br: b.right, rows: [...document.querySelectorAll("#we-go-menu .ui-menu-item")].map(r => ({ svg: !!r.querySelector(".ui-menu-icon svg"), lines: r.querySelectorAll(".ui-menu-text--two > span").length })) } })
  assert.ok(box.mb <= box.bt, "menu above the button"); assert.ok(Math.abs(box.mr - box.br) <= 1, "right aligned")
  assert.deepEqual(box.rows, [{ svg: true, lines: 2 }, { svg: true, lines: 2 }])
  // Move through the 4px gap to the first item.
  const b = (await goButton(page).boundingBox())!, first = (await page.getByRole("menuitem").first().boundingBox())!
  await page.mouse.move(b.x + b.width - 10, b.y + 1); await page.mouse.move(b.x + b.width - 10, b.y - 2); await page.waitForTimeout(200)
  assert.equal(await menuShown(page), true, "the gap keeps the menu")
  await page.mouse.move(first.x + 20, first.y + first.height / 2); await page.waitForTimeout(200); assert.equal(await menuShown(page), true)
  await page.mouse.move(5, 5); await page.waitForTimeout(100); assert.equal(await menuShown(page), true, "still open at 100ms")
  await page.waitForTimeout(150); assert.equal(await menuShown(page), false, "closed at 250ms")
  await goButton(page).hover(); await page.getByRole("menuitem").first().waitFor()
  await page.evaluate(() => { const input = document.querySelector<HTMLInputElement>("[aria-label=作品名称]")!; const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!; set.call(input, ""); input.dispatchEvent(new Event("input", { bubbles: true })) })
  await page.waitForFunction(() => !document.getElementById("we-go-menu"))
  assert.equal(await goButton(page).isDisabled(), true); assert.equal(await dialog(page).locator(".we-chev").count(), 0)
}))

for (const how of ["click", "enter", "menu"] as const) test(`CM-15/16/17 创作向导 by ${how} records route wizard`, () => scenario({}, async page => {
  await readyEmpty(page, "  雾港来信 ")
  await page.evaluate(t => (window as any).f.queue.confirm.push({ kind: "empty", target: t }), TARGET)
  if (how === "click") await goButton(page).click()
  else if (how === "enter") { await dialog(page).getByLabel("作品名称").focus(); await page.keyboard.press("Enter") }
  else { await goButton(page).hover(); await page.getByRole("menuitem", { name: /创作向导/ }).click() }
  await page.waitForFunction(() => !(window as any).f.state().open)
  const s = await state(page)
  assert.deepEqual({ route: s.wizardRequest.route, title: s.wizardRequest.title, target: s.wizardRequest.target, origin: s.wizardRequest.origin }, { route: "wizard", title: "雾港来信", target: TARGET, origin: "sidebar" })
  assert.equal((await calls(page)).filter((c: any) => c.type === "confirm").length, 1)
}))

test("CM-18 对话创建 with an empty composer confirms at once with route chat and the preset", () => scenario({ preset: "仙侠" }, async page => {
  await readyEmpty(page)
  await page.evaluate(() => (window as any).f.chat.setState({ draft: "   " })) // CM-24c: whitespace is empty
  await page.evaluate(t => (window as any).f.queue.confirm.push({ kind: "empty", target: t }), TARGET)
  await goButton(page).hover(); await page.getByRole("menuitem", { name: /对话创建/ }).click()
  await page.waitForFunction(() => !(window as any).f.state().open)
  const s = await state(page)
  assert.deepEqual({ route: s.wizardRequest.route, preset: s.wizardRequest.preset, title: s.wizardRequest.title }, { route: "chat", preset: "仙侠", title: "雾港来信" })
}))

test("CM-19/19a/20 keyboard: ↓ opens, ↑↓ cycle, Esc closes only the menu, ↩ and space choose", () => scenario({}, async page => {
  await readyEmpty(page)
  const activeText = () => page.evaluate(() => document.activeElement?.textContent ?? "")
  await goButton(page).focus(); await page.keyboard.press("ArrowDown")
  await page.waitForFunction(() => document.activeElement?.textContent?.startsWith("创作向导"))
  await page.keyboard.press("ArrowDown"); assert.match(await activeText(), /^对话创建/)
  await page.keyboard.press("ArrowDown"); assert.match(await activeText(), /^创作向导/)
  await page.keyboard.press("ArrowUp"); assert.match(await activeText(), /^对话创建/)
  await page.keyboard.press("Escape")
  await page.waitForFunction(() => !document.getElementById("we-go-menu"))
  assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute("data-create-button")), true)
  assert.equal((await state(page)).open, true, "Esc in the menu keeps the dialog")
  await page.evaluate(t => (window as any).f.queue.confirm.push({ kind: "empty", target: t }), TARGET)
  await page.keyboard.press("ArrowDown"); await page.waitForFunction(() => document.activeElement?.textContent?.startsWith("创作向导"))
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter")
  await page.waitForFunction(() => !(window as any).f.state().open)
  assert.equal((await state(page)).wizardRequest.route, "chat")
}))

test("CM-19a space on 创作向导 chooses the wizard", () => scenario({}, async page => {
  await readyEmpty(page)
  await page.evaluate(t => (window as any).f.queue.confirm.push({ kind: "empty", target: t }), TARGET)
  await goButton(page).focus(); await page.keyboard.press("ArrowDown")
  await page.waitForFunction(() => document.activeElement?.textContent?.startsWith("创作向导"))
  await page.keyboard.press(" ")
  await page.waitForFunction(() => !(window as any).f.state().open)
  assert.equal((await state(page)).wizardRequest.route, "wizard")
}))

test("CM-21/22/23/24/24a/24b a composer draft asks before 对话创建 replaces it", () => scenario({}, async page => {
  await readyEmpty(page)
  await page.evaluate(() => (window as any).f.chat.setState({ draft: "写到一半的话" }))
  const ask = async () => { await goButton(page).hover(); await page.getByRole("menuitem", { name: /对话创建/ }).click(); await dialog(page).getByText("将替换输入框已有内容，确认？", { exact: true }).waitFor() }
  const confirms = async () => (await calls(page)).filter((c: any) => c.type === "confirm").length
  await ask()
  assert.equal(await confirms(), 0)
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "仍要替换")
  await dialog(page).getByRole("button", { name: "返回" }).click()
  await page.waitForFunction(() => document.activeElement?.hasAttribute("data-create-button"))
  await ask()
  await dialog(page).getByLabel("作品名称").fill("雾港来信二")
  await goButton(page).waitFor(); assert.equal(await dialog(page).getByText("将替换输入框已有内容，确认？").count(), 0, "a name change leaves the question")
  await ask()
  await dialog(page).getByLabel("作品名称").focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(100)
  assert.equal(await confirms(), 0, "↩ in the name field does not confirm while asking")
  await page.keyboard.press("Escape")
  await page.waitForFunction(() => document.activeElement?.hasAttribute("data-create-button"))
  assert.equal((await state(page)).open, true, "Esc only leaves the question")
  await ask()
  await pick(page, probes.empty)
  // The store settles before React runs the effect that leaves the question; wait for the footer, do not sample it.
  await dialog(page).getByText("将替换输入框已有内容，确认？").waitFor({ state: "detached", timeout: 2000 }).catch(() => {})
  assert.equal(await dialog(page).getByText("将替换输入框已有内容，确认？").count(), 0, "a new folder leaves the question")
  await ask()
  await page.evaluate(t => (window as any).f.queue.confirm.push({ kind: "empty", target: t }), TARGET)
  await dialog(page).getByRole("button", { name: "仍要替换" }).click()
  await page.waitForFunction(() => !(window as any).f.state().open)
  assert.equal((await state(page)).wizardRequest.route, "chat")
  assert.equal(await confirms(), 1)
}))

test("CM-25/25a/26 while confirming the same button stays mounted without the menu; Esc revokes the late result", () => scenario({}, async page => {
  await readyEmpty(page)
  await page.evaluate(() => { (window as any).btn = document.querySelector("[data-create-button]") })
  // The test resolves confirm itself after Esc, so slow steps cannot let the result arrive first.
  await page.evaluate(() => (window as any).f.queue.confirm.push(() => new Promise(done => { (window as any).finishConfirm = () => done({ kind: "empty", target: "4e5f6a7b-8c9d-4e0f-9a1b-2c3d4e5f6a7b" }) })))
  await goButton(page).hover(); await page.getByRole("menuitem", { name: /对话创建/ }).click()
  await page.waitForFunction(() => (window as any).f.state().phase === "confirming")
  assert.equal(await page.evaluate(() => (window as any).btn === document.querySelector("[data-create-button]")), true, "not remounted")
  assert.equal(await goButton(page).getAttribute("aria-haspopup"), null); assert.equal(await dialog(page).locator(".we-chev").count(), 0)
  await goButton(page).hover({ force: true }); await page.waitForTimeout(80); assert.equal(await menuShown(page), false)
  await goButton(page).click({ force: true }); assert.equal((await calls(page)).filter((c: any) => c.type === "confirm").length, 1)
  await page.keyboard.press("Escape")
  await page.waitForFunction(() => !(window as any).f.state().open)
  await page.evaluate(() => (window as any).finishConfirm())
  await page.waitForFunction(() => (window as any).f.calls.some((c: any) => c.type === "revoke"))
  assert.deepEqual((await calls(page)).filter((c: any) => c.type === "revoke"), [{ type: "revoke", target: "4e5f6a7b-8c9d-4e0f-9a1b-2c3d4e5f6a7b" }])
  assert.equal((await state(page)).wizardRequest, null)
}))

test("CM-27a 对话创建 with a changed folder or a failure keeps the dialog", () => scenario({}, async page => {
  await readyEmpty(page)
  await page.evaluate(() => (window as any).f.queue.confirm.push(new Error("WORK_ENTRY_CHANGED:所选文件夹的内容已变化，请重新选择。")))
  await goButton(page).hover(); await page.getByRole("menuitem", { name: /对话创建/ }).click()
  await dialog(page).getByText("已变化", { exact: true }).waitFor()
  assert.equal((await state(page)).open, true); assert.equal((await state(page)).wizardRequest, null)
  await pick(page, probes.empty)
  await page.evaluate(() => (window as any).f.queue.confirm.push(new Error("UNUSABLE:这个文件夹现在不能使用，请重新选择。")))
  await goButton(page).hover(); await page.getByRole("menuitem", { name: /对话创建/ }).click()
  await dialog(page).locator(".we-error").waitFor()
  assert.equal((await state(page)).open, true); assert.equal((await state(page)).wizardRequest, null)
}))

for (const theme of ["paper", "ink"] as const) test(`CM-27 menu uses theme tokens (${theme})`, () => scenario({ theme }, async page => {
  await readyEmpty(page)
  await goButton(page).hover(); await page.getByRole("menuitem").first().waitFor()
  // No named helpers inside evaluate: the test bundler would wrap them with __name, which the page lacks.
  const c = await page.evaluate(() => {
    const [popover, foreground] = ([["--popover", "backgroundColor"], ["--foreground", "color"]] as const).map(([v, prop]) => { const el = document.createElement("span"); el.style[prop] = `var(${v})`; document.querySelector(".we-dialog")!.append(el); const out = getComputedStyle(el)[prop]; el.remove(); return out })
    const menu = document.getElementById("we-go-menu")!, title = menu.querySelector(".ui-menu-text--two > span")!
    return { bg: getComputedStyle(menu).backgroundColor, popover, fg: getComputedStyle(title).color, foreground } })
  assert.equal(c.bg, c.popover); assert.equal(c.fg, c.foreground)
  await dialog(page).screenshot({ path: `docs/626-create-mode-menu-evidence/browser-menu-${theme}.png` })
}))

test("CM-19b Tab out of the open menu closes it; items are not Tab stops; the button explains ↓", () => scenario({}, async page => {
  await readyEmpty(page)
  assert.equal(await page.evaluate(() => document.getElementById(document.querySelector("[data-create-button]")!.getAttribute("aria-describedby")!)?.textContent), "按 ↓ 选择创建方式")
  await goButton(page).focus(); await page.keyboard.press("ArrowDown")
  await page.waitForFunction(() => document.activeElement?.textContent?.startsWith("创作向导"))
  assert.equal(await goButton(page).getAttribute("aria-controls"), "we-go-menu")
  assert.deepEqual(await page.getByRole("menuitem").evaluateAll(els => els.map(el => el.getAttribute("tabindex"))), ["-1", "-1"])
  await page.keyboard.press("Shift+Tab")
  await page.waitForFunction(() => !document.getElementById("we-go-menu"))
  assert.equal(await page.evaluate(() => !!document.activeElement?.closest(".we-dialog")), true, "focus stays in the dialog")
}))

// ---- docs/627 暂不起名 and list hover ----
const DEFER_HINT = "创作中由 AI 根据主题、设定和剧情起名"
const aiItems = async (page: Page) => { await dialog(page).locator(".we-ai-button").hover(); await page.getByRole("menuitem").first().waitFor(); return page.locator("#we-ai-menu").getByRole("menuitem") }
async function defer(page: Page) { await (await aiItems(page)).filter({ hasText: "暂不起名" }).click(); await dialog(page).locator(".we-deferred").waitFor() }
const nameBox = (page: Page) => dialog(page).locator(".we-name input")

test("DT-30/31 the AI naming menu offers 暂不起名 for new works only", () => scenario({}, async page => {
  await open(page)
  assert.deepEqual(await (await aiItems(page)).allTextContents(), ["快速起名直接生成一个书名", "按要求起名写下要求后生成", `暂不起名${DEFER_HINT}`], "no folder yet")
  await page.mouse.move(5, 5); await page.locator("#we-ai-menu").waitFor({ state: "detached" })
  await pick(page, probes.empty)
  assert.equal(await (await aiItems(page)).count(), 3, "empty folder")
  await page.mouse.move(5, 5); await page.locator("#we-ai-menu").waitFor({ state: "detached" })
  await pick(page, probes.novel)
  assert.deepEqual(await (await aiItems(page)).allTextContents(), ["快速起名直接生成一个书名", "按要求起名写下要求后生成"], "import has no 暂不起名")
}))

test("DT-32/33/34/38 暂不起名 makes the name read-only with a hint, focuses ×, keeps 创建作品 usable; × restores it", () => scenario({}, async page => {
  await open(page); await pick(page, probes.empty)
  await dialog(page).getByText("填写作品名称后即可继续。").waitFor()
  await defer(page)
  assert.equal(await page.locator("#we-ai-menu").count(), 0, "menu closed")
  const box = nameBox(page)
  assert.deepEqual([await box.getAttribute("readonly"), await box.getAttribute("aria-label"), await box.inputValue(), await box.getAttribute("placeholder")], ["", "作品名称：暂不起名", "", null])
  assert.equal(await page.evaluate(() => document.getElementById(document.querySelector(".we-name input")!.getAttribute("aria-describedby")!)?.textContent), DEFER_HINT)
  const overlay = dialog(page).locator(".we-deferred")
  assert.deepEqual([await overlay.locator("b").textContent(), await overlay.locator("span").textContent(), await overlay.getAttribute("aria-hidden")], ["暂不起名", DEFER_HINT, "true"])
  assert.equal(await overlay.evaluate(el => getComputedStyle(el).pointerEvents), "none")
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "取消暂不起名")
  assert.equal(await dialog(page).getByText("填写作品名称后即可继续。").count(), 0)
  assert.equal(await goButton(page).isDisabled(), false, "DT-38")
  assert.equal(await goButton(page).getAttribute("aria-haspopup"), "menu")
  await box.click(); await page.keyboard.type("手打的字")
  assert.equal(await box.inputValue(), "", "DT-33 typing does nothing")
  await dialog(page).getByRole("button", { name: "取消暂不起名" }).click()
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "作品名称")
  assert.deepEqual([await box.getAttribute("readonly"), await dialog(page).locator(".we-deferred").count(), await goButton(page).isDisabled()], [null, 0, true])
  await page.keyboard.type("雾港"); assert.equal(await box.inputValue(), "雾港")
}))

test("DT-35/36/37 choosing an AI name leaves 暂不起名, also when it fails", () => scenario({}, async page => {
  await open(page); await pick(page, probes.empty)
  await defer(page)
  await page.evaluate(() => (window as any).f.queue.title.push({ title: "长灯照雪" }))
  await (await aiItems(page)).filter({ hasText: "快速起名" }).click()
  await page.waitForFunction(() => (document.querySelector(".we-name input") as HTMLInputElement).value === "长灯照雪")
  assert.equal(await nameBox(page).getAttribute("readonly"), null)
  await defer(page)
  await page.evaluate(() => (window as any).f.queue.title.push({ title: "青崖问剑" }))
  await (await aiItems(page)).filter({ hasText: "按要求起名" }).click()
  await dialog(page).getByLabel("起名要求").fill("古风"); await dialog(page).locator(".we-pop").getByRole("button", { name: "起名", exact: true }).click()
  await page.waitForFunction(() => (document.querySelector(".we-name input") as HTMLInputElement).value === "青崖问剑")
  assert.equal(await dialog(page).locator(".we-deferred").count(), 0, "DT-36")
  await defer(page)
  await page.evaluate(() => (window as any).f.queue.title.push({ status: 500, error: "模型暂不可用" }))
  await (await aiItems(page)).filter({ hasText: "快速起名" }).click()
  await dialog(page).locator(".we-help").filter({ hasText: /模型暂不可用|起名未完成/ }).waitFor()
  assert.deepEqual([await nameBox(page).inputValue(), await nameBox(page).getAttribute("readonly"), await goButton(page).isDisabled()], ["", null, true], "DT-37")
}))

test("DT-39/40 confirming 暂不起名 marks the request for the wizard and the chat", () => scenario({}, async page => {
  for (const how of ["click", "enter", "wizard", "chat"] as const) {
    await open(page); await pick(page, probes.empty); await defer(page)
    await page.evaluate(t => (window as any).f.queue.confirm.push({ kind: "empty", target: t }), TARGET)
    if (how === "click") await goButton(page).click()
    else if (how === "enter") { await nameBox(page).focus(); await page.keyboard.press("Enter") }
    else { await goButton(page).hover(); await page.getByRole("menuitem", { name: how === "wizard" ? /创作向导/ : /对话创建/ }).click() }
    await page.waitForFunction(() => !(window as any).f.state().open)
    const request = (await state(page)).wizardRequest
    assert.deepEqual([request.title, request.deferredTitle, request.route], ["未命名作品", true, how === "chat" ? "chat" : "wizard"], how)
    assert.equal((await calls(page)).filter((c: any) => c.type === "confirm").at(-1).title, "未命名作品")
    await page.evaluate(() => { (window as any).f.calls.length = 0 })
  }
}))

test("DT-41/42 a novel folder leaves 暂不起名; other folders keep it", () => scenario({}, async page => {
  await open(page); await pick(page, probes.empty); await defer(page)
  await pick(page, probes.other)
  assert.equal(await dialog(page).locator(".we-deferred").count(), 1, "other keeps it")
  await pick(page, probes.empty)
  assert.equal(await goButton(page).isDisabled(), false)
  await pick(page, probes.novel)
  assert.deepEqual([await dialog(page).locator(".we-deferred").count(), await nameBox(page).inputValue(), await primary(page, "导入作品").count()], [0, "青崖剑录", 1])
}))

test("DT-43 switching 暂不起名 leaves the replace question", () => scenario({}, async page => {
  await readyEmpty(page)
  await page.evaluate(() => (window as any).f.chat.setState({ draft: "写到一半的话" }))
  await goButton(page).hover(); await page.getByRole("menuitem", { name: /对话创建/ }).click()
  await dialog(page).getByText("将替换输入框已有内容，确认？", { exact: true }).waitFor()
  await defer(page)
  await dialog(page).getByText("将替换输入框已有内容，确认？").waitFor({ state: "detached", timeout: 2000 }).catch(() => {})
  assert.equal(await dialog(page).getByText("将替换输入框已有内容，确认？").count(), 0)
}))

test("DT-44/48 the keyboard reaches 暂不起名, × and back to the name", () => scenario({}, async page => {
  await open(page); await pick(page, probes.empty)
  await dialog(page).locator(".we-ai-button").focus(); await page.keyboard.press("ArrowDown")
  await page.waitForFunction(() => document.activeElement?.textContent?.startsWith("快速起名"))
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowDown")
  assert.equal(await page.evaluate(() => document.activeElement?.textContent?.startsWith("暂不起名")), true)
  await page.keyboard.press("ArrowDown")
  assert.equal(await page.evaluate(() => document.activeElement?.textContent?.startsWith("快速起名")), true, "DT-44 wraps")
  await page.keyboard.press("ArrowUp"); await page.keyboard.press("Enter")
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "取消暂不起名")
  await page.keyboard.press("Space")
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "作品名称")
  assert.equal(await dialog(page).locator(".we-deferred").count(), 0)
}))

test("DT-47 no 暂不起名 without a text model or when opening a work", () => scenario({ models: { defaultModelId: null, models: [] } }, async page => {
  await open(page)
  await page.waitForFunction(() => (document.querySelector(".we-ai-button") as HTMLButtonElement)?.disabled)
  await pick(page, probes.work)
  assert.equal(await dialog(page).locator(".we-ai-button").count(), 0)
}))

for (const theme of ["paper", "ink"] as const) {
  test(`DT-45 hovered list items are highlighted in ${theme}`, () => scenario({ theme }, async page => {
    await readyEmpty(page)
    const look = (selector: string) => page.evaluate(selector => {
      const item = document.querySelector(selector) as HTMLElement, menu = item.closest(".ui-menu") as HTMLElement
      const probe = document.createElement("div"); probe.style.background = "var(--menu-highlight)"; menu.append(probe)
      const expected = getComputedStyle(probe).backgroundColor; probe.remove()
      const siblings = [...menu.querySelectorAll('[role="menuitem"]')].filter(b => b !== item).map(b => getComputedStyle(b).backgroundColor)
      return { item: getComputedStyle(item).backgroundColor, menu: getComputedStyle(menu).backgroundColor, expected, siblings }
    }, selector)
    for (const [open, selector] of [
      [async () => { await aiItems(page) }, "#we-ai-menu [role=menuitem]:nth-child(2)"],
      [async () => { await goButton(page).hover(); await page.getByRole("menuitem", { name: /对话创建/ }).waitFor() }, "#we-go-menu [role=menuitem]:nth-child(2)"],
    ] as const) {
      await open()
      await page.hover(selector); await page.waitForTimeout(150)
      const seen = await look(selector)
      assert.equal(seen.item, seen.expected, selector)
      assert.notEqual(seen.item, seen.menu, `${selector} differs from the menu background`)
      for (const other of seen.siblings) assert.equal(other, "rgba(0, 0, 0, 0)", `${selector} siblings stay transparent`)
      await page.mouse.move(5, 5); await page.waitForTimeout(300)
    }
  }))
}

// 2026-12-10 (screenshot): no list or popup in this dialog has an outer glow; each keeps only its 1px ring.
for (const theme of ["paper", "ink"] as const) test(`GLOW-01 no outer glow on the dialog's lists and popup (${theme})`, () => scenario({ theme }, async page => {
  await readyEmpty(page)
  const shadow = (selector: string) => page.evaluate(s => getComputedStyle(document.querySelector(s)!).boxShadow, selector)
  const ringOnly = (value: string) => value.replace(/\([^)]*\)/g, "").split(",").length === 1 && / 0px 0px 0px 1px/.test(value)
  await goButton(page).hover(); await page.getByRole("menuitem", { name: /对话创建/ }).waitFor()
  const menuShadow = await page.evaluate(() => { const probe = document.createElement("div"); probe.style.boxShadow = "var(--menu-shadow)"; document.body.append(probe); const out = getComputedStyle(probe).boxShadow; probe.remove(); return out })
  const up = await shadow("#we-go-menu"); assert.equal(up, menuShadow, `创建作品 menu: ${up}`)
  await page.mouse.move(5, 5); await page.locator("#we-go-menu").waitFor({ state: "detached" })
  await aiItems(page)
  const ai = await shadow("#we-ai-menu"); assert.equal(ai, menuShadow, `AI naming menu: ${ai}`)
  await page.getByRole("menuitem", { name: /按要求起名/ }).click(); await dialog(page).locator(".we-pop").waitFor()
  const pop = await shadow(".we-pop"); assert.ok(ringOnly(pop), `按要求起名 popup: ${pop}`)
}))

// ── docs/631: 标题下拉、三种模式与拖入 ──
const fireDrop = (page: Page, names: string[], type: "dragenter" | "dragover" | "dragleave" | "drop" = "drop") => page.evaluate(([names, type]) => {
  const dt = new DataTransfer()
  for (const name of names) dt.items.add(new File(["x"], name))
  document.querySelector(".we-folder")!.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }))
}, [names, type] as const)
const zoneOver = (page: Page) => page.evaluate(() => document.querySelector(".we-folder")!.classList.contains("we-folder-over"))
const titleText = (page: Page) => dialog(page).locator("[data-slot=dialog-title]").textContent()
const titleMenu = (page: Page) => page.locator("#we-title-menu")
const chooseMode = async (page: Page, mode: string) => { await dialog(page).locator(".we-title-anchor").hover(); await titleMenu(page).locator(`[data-mode="${mode}"]`).click() }

test("WD-50/51/52/53 the title lists the three modes on hover and on click", () => scenario({}, async page => {
  await open(page)
  assert.equal(await titleText(page), "创建作品")
  assert.equal(await dialog(page).locator(".we-title-button").getAttribute("aria-haspopup"), "menu")
  await dialog(page).locator(".we-title-anchor").hover()
  await titleMenu(page).waitFor()
  assert.deepEqual(await titleMenu(page).locator("[role=menuitem]").allTextContents(), ["创建作品新建一部作品", "打开作品打开已有的玄印作品", "导入作品从文件夹或作品文件导入"])
  assert.equal(await titleMenu(page).locator('[aria-checked="true"]').getAttribute("data-mode"), "create")
  await page.mouse.move(5, 5); await page.waitForTimeout(100)
  assert.equal(await titleMenu(page).count(), 1, "still open 100ms after leaving")
  await page.waitForTimeout(200)
  assert.equal(await titleMenu(page).count(), 0, "closed after the 160ms delay")
  await dialog(page).locator(".we-title-button").click()
  await titleMenu(page).waitFor()
}))

test("WD-54/55/59 a manual switch drops the choice and changes the copy", () => scenario({}, async page => {
  await open(page)
  await pick(page, probes.novel)
  assert.equal(await titleText(page), "导入作品")
  await chooseMode(page, "open")
  assert.equal(await titleText(page), "打开作品")
  await dialog(page).getByText("选择或拖入作品文件夹", { exact: true }).waitFor()
  assert.equal(await dialog(page).locator(".we-picked").count(), 0, "a manual switch drops the choice")
  assert.equal(await dialog(page).locator(".we-ai-button").count(), 0, "AI naming is hidden in 打开作品")
  assert.ok((await calls(page)).some((c: any) => c.type === "release"), "the old entry is released")
  await chooseMode(page, "import")
  await dialog(page).getByText("选择或导入文件夹、作品文件", { exact: true }).waitFor()
  await dialog(page).getByText("把文件夹或作品文件拖到这里 · 支持 txt、md、doc、docx、pdf、epub、html", { exact: true }).waitFor()
  await chooseMode(page, "create")
  await dialog(page).getByText("选择或拖入文件夹", { exact: true }).waitFor()
  await dialog(page).getByText("把文件夹拖到这里", { exact: true }).waitFor()
}))

test("WD-56 the keyboard opens, moves, chooses and closes the list", () => scenario({}, async page => {
  await open(page)
  await dialog(page).locator(".we-title-button").focus(); await page.keyboard.press("ArrowDown")
  await titleMenu(page).waitFor()
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-mode")), "create")
  await page.keyboard.press("ArrowDown")
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-mode")), "open")
  await page.keyboard.press("Enter"); await page.waitForTimeout(50)
  assert.equal(await titleText(page), "打开作品")
  assert.equal(await titleMenu(page).count(), 0)
  await dialog(page).locator(".we-title-button").focus(); await page.keyboard.press("ArrowDown"); await page.keyboard.press("Escape")
  assert.equal(await titleMenu(page).count(), 0)
  assert.equal(await page.evaluate(() => document.activeElement?.className), "we-title-button")
  assert.equal((await state(page)).open, true, "Esc only closes the list")
}))

test("WD-57 recognising blocks the title menu and new drops", () => scenario({}, async page => {
  await open(page)
  await page.evaluate(() => (window as any).f.queue.choose.push(new Promise(() => {})))
  await dialog(page).getByRole("button", { name: "打开", exact: true }).click()
  await page.waitForFunction(() => (window as any).f.state().phase === "choosing")
  await dialog(page).locator(".we-title-anchor").hover()
  assert.equal(await titleMenu(page).count(), 0)
  await fireDrop(page, ["a.txt"], "dragenter")
  assert.equal(await zoneOver(page), false)
  await fireDrop(page, ["a.txt"])
  assert.equal((await calls(page)).filter((c: any) => c.type === "choose").length, 1, "the pending choose is the only one")
}))

test("WD-60/61/62 the drop zone highlights while a file drag is over it", () => scenario({}, async page => {
  await open(page)
  await fireDrop(page, ["a.txt"], "dragenter")
  assert.equal(await zoneOver(page), true)
  await dialog(page).getByText("松开即可使用", { exact: true }).waitFor()
  await fireDrop(page, ["a.txt"], "dragleave")
  assert.equal(await zoneOver(page), false)
  await page.evaluate(() => { const dt = new DataTransfer(); dt.setData("text/plain", "x"); document.querySelector(".we-folder")!.dispatchEvent(new DragEvent("dragenter", { bubbles: true, cancelable: true, dataTransfer: dt })) })
  assert.equal(await zoneOver(page), false, "text drags do not highlight")
  await pick(page, probes.novel)
  await fireDrop(page, ["b.txt"], "dragenter")
  assert.equal(await zoneOver(page), true)
  await dialog(page).getByText("松开即可更换", { exact: true }).waitFor()
  assert.equal(await dialog(page).locator(".we-picked").count(), 1, "the current choice stays")
}))

test("WD-63/65 a drop sends paths; an unreadable item never reaches the main process", () => scenario({}, async page => {
  await open(page)
  await page.evaluate(probe => (window as any).f.queue.choose.push({ id: "7d2f8c1a-4b3e-4f6a-9c8d-1e2f3a4b5c6d", probe }), probes.novel)
  await fireDrop(page, ["a.txt", "b.txt"])
  await page.waitForFunction(() => (window as any).f.state().phase === "idle" && (window as any).f.state().folder)
  assert.deepEqual((await calls(page)).filter((c: any) => c.type === "choose").at(-1), { type: "choose", paths: ["/dropped/a.txt", "/dropped/b.txt"] })
  assert.equal(await titleText(page), "导入作品")
  await page.evaluate(() => { (window as any).__emptyPaths = ["bad.txt"] })
  await fireDrop(page, ["bad.txt"])
  await dialog(page).getByText("无法读取拖入的项目，请改用「打开」。", { exact: true }).waitFor()
  assert.equal((await calls(page)).filter((c: any) => c.type === "choose").length, 1)
}))

test("WD-64/66 what was recognised switches the mode; a rejected drop keeps everything", () => scenario({}, async page => {
  await open(page)
  await chooseMode(page, "import")
  await pick(page, probes.empty)
  assert.equal(await titleText(page), "创建作品", "an empty folder switches back to 创建作品")
  await pick(page, probes.work)
  assert.equal(await titleText(page), "打开作品")
  await chooseMode(page, "create")
  await pick(page, probes.other)
  assert.equal(await titleText(page), "创建作品", "an unusable source keeps the mode")
  await page.evaluate(() => (window as any).f.queue.choose.push(new Error("Error invoking remote method 'desktop:work-entry': Error: MIXED:一次只能拖入一个文件夹，或只拖入文件。")))
  await fireDrop(page, ["a.txt", "b.txt"])
  await dialog(page).getByText("一次只能拖入一个文件夹，或只拖入文件。", { exact: true }).waitFor()
  assert.equal(await dialog(page).locator(".we-picked").count(), 1)
  assert.equal(await titleText(page), "创建作品")
}))

test("WD-67/71/73 the unusable-source lines", () => scenario({}, async page => {
  await open(page)
  await dialog(page).getByLabel("作品名称").fill("任意")
  for (const [probe, text] of [
    [{ ...probes.protectedInWork, inWorkFiles: true }, "所选文件位于作品内部，不能导入。请一次只选择一个作品的文件。"],
    [probes.protectedInWork, "不能使用作品内部的文件夹。"],
    [{ ...base, kind: "protected" }, "不能使用应用数据所在的文件夹。"],
    [{ ...base, kind: "other", source: "files", folderName: "青崖剑录.mobi" }, "不支持此文件格式：青崖剑录.mobi。支持 txt、md、doc、docx、pdf、epub、html。"],
  ] as const) {
    await pick(page, probe)
    await dialog(page).getByText(text, { exact: true }).waitFor()
    assert.equal(await primary(page, "创建作品").isDisabled(), true)
  }
  await pick(page, { ...probes.novel, source: "files", folderName: "已选 3 个文件" })
  await dialog(page).getByText("⚠ 另有 1 个不支持的文件，不会导入。").waitFor()
  assert.equal(await primary(page, "导入作品").isDisabled(), false)
}))

test("WD-68/69/70 the platform buttons, 更换 and the item limit", () => scenario({ platform: "win32" }, async page => {
  await open(page)
  assert.deepEqual(await dialog(page).locator(".we-folder-buttons button").allTextContents(), ["选择文件夹", "选择文件"])
  await page.evaluate(() => (window as any).f.queue.choose.push({ id: "7d2f8c1a-4b3e-4f6a-9c8d-1e2f3a4b5c6d", probe: { kind: "empty", folderName: "f", displayPath: "~/f" } }))
  await dialog(page).getByRole("button", { name: "选择文件夹", exact: true }).click()
  await page.waitForFunction(() => (window as any).f.state().folder)
  assert.deepEqual((await calls(page)).filter((c: any) => c.type === "choose").at(-1), { type: "choose", kind: "folder" })
  await dialog(page).getByRole("button", { name: "更换", exact: true }).click()
  await page.waitForFunction(() => (window as any).f.state().phase === "idle")
  assert.deepEqual((await calls(page)).filter((c: any) => c.type === "choose").at(-1), { type: "choose", kind: "folder" })
  const before = (await calls(page)).length
  await page.evaluate(() => { const dt = new DataTransfer(); for (let i = 0; i < 5001; i++) dt.items.add(new File(["x"], `f${i}.txt`)); document.querySelector(".we-folder")!.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt })) })
  await dialog(page).getByText("一次最多选择 5000 个文件。", { exact: true }).waitFor()
  assert.equal((await calls(page)).length, before, "more than 5000 items never reach the main process")
}))

