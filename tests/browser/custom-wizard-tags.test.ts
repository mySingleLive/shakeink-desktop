import assert from "node:assert/strict"
import { test } from "node:test"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { build } from "esbuild"
import postcss from "postcss"
import tailwindcss from "@tailwindcss/postcss"
import { chromium, type Browser, type Page } from "playwright-core"
import { WIZARD_BACKGROUNDS } from "../../src/lib/creation-wizard/taxonomy"

// docs/628 浏览器层：真实 CreateNovelDialog + 真实 Tailwind 样式表；桌面桥与模板接口为夹具桩。
// 本层只证明会话内行为与写入调用/回滚，不证明持久化（由真实 Electron 验证）。
const stylesheet = (async () => {
  const path = resolve("src/app/globals.css")
  return (await postcss([tailwindcss()]).process(await readFile(path, "utf8"), { from: path })).css
})()

const bundle = build({
  stdin: {
    loader: "tsx",
    resolveDir: process.cwd(),
    contents: `
import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {CreateNovelDialog} from './src/components/layout/CreateNovelDialog';
import {useChatStore} from './src/stores/chat';
import {useDesktopStore,flushDesktopSettings} from './src/stores/desktop';
import {useCreationTagsStore} from './src/stores/creation-tags';
import {defaultState} from './desktop/core/settings';
import {customTagsSchema,emptyCustomTags} from './src/lib/creation-wizard/custom-tags';
globalThis.mountWizard=(options={})=>{
 const calls=[];let revision=0;let settings=structuredClone(defaultState.settings);
 if(options.tags)settings={...settings,creationWizard:{customTags:options.tags}};
 const bootstrap={revision,settings,models:[],platform:'darwin',version:'0.1.0',dataRoot:'/isolated',draftSessionId:crypto.randomUUID(),systemDark:false};
 window.desktop={
  bootstrap:async()=>bootstrap,
  settings:async(action)=>{
   calls.push(action);
   if(options.failSave)throw new Error('自定义标签保存失败');
   if(action.type==='save-creation-tags')settings={...settings,creationWizard:{customTags:customTagsSchema.parse(action.customTags)}};
   revision++;
   return {revision,settings:structuredClone(settings),models:[]};
  },
 };
 const rows=[
  {template:{id:'t1',cat:'theme',title:'本地主题卡',summary:'摘要一',channels:['男频'],genres:['玄幻'],tags:['热血'],prompt:'提示词一'},version:1,enabled:true,source:'user'},
  {template:{id:'t2',cat:'theme',title:'仙侠主题卡',summary:'摘要二',channels:[],genres:['仙侠'],tags:['升级流'],prompt:'提示词二'},version:1,enabled:true,source:'user'},
  {template:{id:'w1',cat:'world',title:'通用世界观卡',summary:'摘要三',channels:[],genres:[],tags:[],prompt:'提示词三'},version:1,enabled:true,source:'user'},
 ];
 window.fetch=async(input,init={})=>{
  const path=String(input),method=init.method||'GET';
  if(path.startsWith('/api/templates/wizard')&&method==='GET')return new Response(JSON.stringify({templates:path.includes('enabled=true')?rows.filter(p=>p.enabled):rows,revision:1}),{status:200,headers:{'content-type':'application/json'}});
  throw Error('unexpected local call '+path);
 };
 useDesktopStore.setState({bootstrap:options.noBootstrap?null:bootstrap,saving:0,error:null});
 useChatStore.setState({draft:'',accountId:'local-author',recoveryStatus:'ready',newConversationRequested:false,newConversationPayload:null});
 const client=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}}),root=createRoot(document.getElementById('app'));
 flushSync(()=>root.render(React.createElement(QueryClientProvider,{client},React.createElement(CreateNovelDialog,{open:true,onOpenChange:()=>{},novels:[]}))));
 return {calls,desktopError:()=>useDesktopStore.getState().error,flush:()=>flushDesktopSettings(),tags:()=>useCreationTagsStore.getState()};
};`,
  },
  bundle: true,
  platform: "browser",
  format: "iife",
  write: false,
  tsconfig: "tsconfig.json",
}).then(r => r.outputFiles![0].text)

let browser: Browser
test.before(async () => { browser = await chromium.launch({ headless: true, ...(process.env.SHAKEINK_TEST_CHROMIUM ? { executablePath: process.env.SHAKEINK_TEST_CHROMIUM } : {}) }) })
test.after(async () => { await browser?.close() })

async function scenario(options: Record<string, unknown>, run: (page: Page) => Promise<void>) {
  const page = await browser.newPage()
  const errors: string[] = []
  page.setDefaultTimeout(4000)
  page.on("pageerror", e => errors.push(e.message))
  try {
    await page.route("**/*", route => route.request().isNavigationRequest() ? route.fulfill({ contentType: "text/html", body: '<div id="app"></div>' }) : route.abort())
    await page.goto("http://127.0.0.1:1/custom-tags")
    await page.addStyleTag({ content: await stylesheet })
    await page.addScriptTag({ content: await bundle })
    await page.evaluate(opts => { (window as any).f = (window as any).mountWizard(opts) }, options)
    await page.getByTestId("wizard-filters").waitFor()
    await run(page)
    assert.deepEqual(errors, [], "页面不得出现未捕获错误")
  } finally {
    await page.close()
  }
}

const addButton = (page: Page, label: string) => page.getByRole("button", { name: `添加自定义${label}`, exact: true })
const popup = (page: Page, label: string) => page.getByRole("dialog", { name: `添加自定义${label}`, exact: true })
const chip = (page: Page, name: string) => page.getByRole("button", { name, exact: true })
const removeButton = (page: Page, name: string) => page.getByRole("button", { name: `删除自定义标签「${name}」`, exact: true })
const popupAdd = (page: Page) => page.getByRole("button", { name: "添加", exact: true })
const wizard = (page: Page) => page.getByRole("dialog", { name: "创作向导", exact: true })

async function addTag(page: Page, label: string, name: string, submit: "enter" | "button" = "button") {
  await addButton(page, label).click()
  await popup(page, label).waitFor()
  await page.getByPlaceholder(`${label}名称`).fill(name)
  if (submit === "enter") await page.keyboard.press("Enter")
  else await popupAdd(page).click()
}

const styleSignature = (page: Page, name: string) => chip(page, name).evaluate(el => {
  const c = getComputedStyle(el)
  return [c.borderTopWidth, c.borderTopStyle, c.borderTopColor, c.borderTopLeftRadius, c.paddingTop, c.paddingLeft, c.fontSize, c.lineHeight, c.color, c.backgroundColor, c.fontWeight].join("|")
})

test("CTB-01 五类标签行末尾有 [+]，频道与篇幅没有", async () => scenario({}, async page => {
  for (const label of ["题材", "背景", "风格", "情节"]) assert.equal(await addButton(page, label).count(), 1, label)
  assert.equal(await addButton(page, "题材子类").count(), 0, "未选中具体题材时不出现子类行")
  assert.equal(await addButton(page, "频道").count(), 0)
  assert.equal(await addButton(page, "篇幅").count(), 0)
}))

test("CTB-15 [+] 为虚线胶囊、加号居中、比标签更暗一档", async () => scenario({}, async page => {
  const info = await addButton(page, "题材").evaluate(el => {
    const cs = getComputedStyle(el)
    const box = el.getBoundingClientRect()
    const icon = el.querySelector("svg")!.getBoundingClientRect()
    return {
      borderStyle: cs.borderTopStyle, borderWidth: cs.borderTopWidth, color: cs.color,
      width: box.width, height: box.height,
      dx: icon.left + icon.width / 2 - (box.left + box.width / 2),
      dy: icon.top + icon.height / 2 - (box.top + box.height / 2),
    }
  })
  const chipBox = await chip(page, "玄幻").evaluate(el => el.getBoundingClientRect().height)
  const chipColor = await chip(page, "玄幻").evaluate(el => getComputedStyle(el).color)
  assert.equal(info.borderStyle, "dashed")
  assert.equal(info.borderWidth, "1px")
  assert.ok(info.width >= 48 && info.width <= 54, `宽度应在 48–54px，实际 ${info.width}`)
  assert.ok(Math.abs(info.dx) < 0.5 && Math.abs(info.dy) < 0.5, `加号必须居中，偏差 ${info.dx}/${info.dy}`)
  assert.ok(Math.abs(info.height - chipBox) < 0.5, `高度与标签一致（允许亚像素差），实际 ${info.height} / ${chipBox}`)
  assert.notEqual(info.color, chipColor, "颜色应比标签更暗一档")
  assert.ok(/60%|0\.6/.test(info.color), `应带 60% 不透明度：${info.color}`)
}))

test("CTB-16 自定义标签外观与内置一致，× 默认隐藏、悬停出现", async () => scenario({}, async page => {
  await addTag(page, "背景", "废土")
  await chip(page, "废土").waitFor()
  await chip(page, "废土").click()
  assert.equal(await chip(page, "废土").getAttribute("aria-pressed"), "false")
  await page.mouse.move(2, 2)
  await page.waitForTimeout(350)
  assert.equal(await styleSignature(page, "废土"), await styleSignature(page, "现代"), "未选中时与内置标签逐项一致")
  const remove = removeButton(page, "废土")
  assert.equal(await remove.evaluate(el => getComputedStyle(el).opacity), "0", "默认不可见")
  await chip(page, "废土").hover()
  await page.waitForTimeout(250)
  assert.equal(await remove.evaluate(el => getComputedStyle(el).opacity), "1", "悬停可见")
}))

test("CTB-02 浮框添加后自动选中", async () => scenario({}, async page => {
  await addTag(page, "题材", "赛博修仙", "enter")
  await popup(page, "题材").waitFor({ state: "detached" })
  assert.equal(await chip(page, "赛博修仙").getAttribute("aria-pressed"), "true")
}))

test("CTB-03 空值、重名、超长在浮框内提示且不新增", async () => scenario({}, async page => {
  await addButton(page, "背景").click()
  await popupAdd(page).click()
  assert.equal(await popup(page, "背景").getByRole("alert").textContent(), "请输入标签名称")
  await page.getByPlaceholder("背景名称").fill("现代")
  await popupAdd(page).click()
  assert.equal(await popup(page, "背景").getByRole("alert").textContent(), "已存在同名标签")
  const overlong = "字".repeat(31)
  await page.getByPlaceholder("背景名称").fill(overlong)
  await popupAdd(page).click()
  assert.equal(await popup(page, "背景").getByRole("alert").textContent(), "最多 30 字")
  assert.equal(await chip(page, overlong).count(), 0)
  assert.equal(await page.evaluate(() => (window as any).f.calls.length), 0, "校验失败不得写盘")
}))

test("CTB-04 自定义题材下出现子类行并可添加自定义子类", async () => scenario({}, async page => {
  await addTag(page, "题材", "赛博修仙")
  await addButton(page, "题材子类").waitFor()
  await addTag(page, "题材子类", "机甲修真")
  await chip(page, "机甲修真").waitFor()
  assert.equal(await chip(page, "机甲修真").getAttribute("aria-pressed"), "true")
}))

test("CTB-17 内置题材下也可添加自定义子类", async () => scenario({}, async page => {
  await chip(page, "玄幻").click()
  await addButton(page, "题材子类").waitFor()
  assert.equal(await chip(page, "东方玄幻").count(), 1, "内置子类仍在行内")
  await addTag(page, "题材子类", "自定义玄幻子类")
  await chip(page, "自定义玄幻子类").waitFor()
  assert.equal(await chip(page, "东方玄幻").count(), 1)
}))

test("CTB-05 悬停出现 ×，点击删除并取消选中", async () => scenario({}, async page => {
  await addTag(page, "背景", "废土")
  assert.equal(await chip(page, "废土").getAttribute("aria-pressed"), "true")
  await chip(page, "废土").hover()
  await page.waitForTimeout(250)
  await removeButton(page, "废土").click()
  await chip(page, "废土").waitFor({ state: "detached" })
  assert.equal(await page.evaluate(() => (window as any).f.calls.at(-1).customTags.bg.length), 0)
}))

test("CTB-06 删除当前选中的自定义题材：连带删除子类、题材复位、无确认层", async () => scenario({}, async page => {
  await addTag(page, "题材", "赛博修仙")
  await addTag(page, "题材子类", "机甲修真")
  const surfaces = await page.locator(".desktop-dialog-surface").count()
  await removeButton(page, "赛博修仙").click()
  await chip(page, "赛博修仙").waitFor({ state: "detached" })
  assert.equal(await chip(page, "机甲修真").count(), 0, "其子类一并删除")
  assert.equal(await addButton(page, "题材子类").count(), 0, "题材复位后子类行消失")
  assert.equal(await chip(page, "全部").getAttribute("aria-pressed"), "true")
  assert.equal(await page.locator(".desktop-dialog-surface").count(), surfaces, "不得出现确认层")
}))

test("CTB-07 自定义值不改变模板列表", async () => scenario({}, async page => {
  const titles = () => page.getByTestId("wizard-templates").locator("button").allInnerTexts()
  const before = await titles()
  await addTag(page, "题材", "赛博修仙")
  await addTag(page, "背景", "废土")
  assert.deepEqual(await titles(), before, "自定义题材与标签不参与筛选")
  await chip(page, "玄幻").click()
  assert.notDeepEqual(await titles(), before, "内置题材仍按现状筛选")
}))

test("CTB-08 Esc 只关浮框；点击浮框内部不关闭", async () => scenario({}, async page => {
  await addButton(page, "背景").click()
  await popup(page, "背景").waitFor()
  await page.keyboard.press("Escape")
  await popup(page, "背景").waitFor({ state: "detached" })
  assert.equal(await wizard(page).isVisible(), true, "向导保持打开")
  await addButton(page, "背景").click()
  await popup(page, "背景").getByText("添加自定义背景").click()
  assert.equal(await popup(page, "背景").isVisible(), true, "浮框内点击不关闭浮框")
}))

test("CTB-09 点击浮框外与背板只关浮框", async () => scenario({}, async page => {
  await addButton(page, "背景").click()
  await chip(page, "现代").click()
  await popup(page, "背景").waitFor({ state: "detached" })
  assert.equal(await wizard(page).isVisible(), true)
  await addButton(page, "背景").click()
  await popup(page, "背景").waitFor()
  await page.mouse.click(4, 4)
  await popup(page, "背景").waitFor({ state: "detached" })
  assert.equal(await wizard(page).isVisible(), true, "点背板不得关闭向导")
}))

test("CTB-10 浮框完整落在对话框内且未被裁切", async () => scenario({}, async page => {
  await addButton(page, "情节").click()
  const pop = await popup(page, "情节").boundingBox()
  const host = await page.locator('[data-slot="dialog-content"]').boundingBox()
  assert.ok(pop && host)
  assert.ok(pop.x >= host.x - 0.5 && pop.x + pop.width <= host.x + host.width + 0.5, "水平落在对话框内")
  assert.ok(pop.y >= host.y - 0.5 && pop.y + pop.height <= host.y + host.height + 0.5, "垂直落在对话框内")
  const visible = await popup(page, "情节").evaluate(el => {
    const r = el.getBoundingClientRect()
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    return !!hit && el.contains(hit)
  })
  assert.equal(visible, true, "浮框中心必须可见")
}))

test("CTB-11 有 bootstrap 时调用专用写入通道", async () => scenario({}, async page => {
  await addTag(page, "背景", "废土")
  const calls = await page.evaluate(() => (window as any).f.calls)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].type, "save-creation-tags")
  assert.deepEqual(calls[0].customTags.bg, ["废土"])
}))

test("CTB-12 写入失败回滚并提示，且不污染全局设置错误", async () => scenario({ failSave: true }, async page => {
  await addButton(page, "背景").click()
  await page.getByPlaceholder("背景名称").fill("废土")
  await popupAdd(page).click()
  await popup(page, "背景").getByRole("alert").waitFor()
  assert.match((await popup(page, "背景").getByRole("alert").textContent()) ?? "", /自定义标签保存失败/)
  assert.equal(await chip(page, "废土").count(), 0, "失败必须回滚")
  assert.equal(await page.evaluate(() => (window as any).f.desktopError()), null, "不得写全局设置错误")
  await page.evaluate(() => (window as any).f.flush())
}))

test("CTB-13 无 bootstrap 时不写盘，仅会话内有效", async () => scenario({ noBootstrap: true }, async page => {
  await addTag(page, "背景", "废土")
  await chip(page, "废土").waitFor()
  assert.equal(await page.evaluate(() => (window as any).f.calls.length), 0)
}))

test("CTB-14 已选 20 个标签时普通点击与浮框添加都被拒", async () => scenario({}, async page => {
  for (const name of WIZARD_BACKGROUNDS.slice(0, 20)) await chip(page, name).click()
  await chip(page, WIZARD_BACKGROUNDS[20]).click()
  assert.equal(await page.getByTestId("wizard-filters").getByRole("alert").textContent(), "最多选择 20 个标签")
  await addButton(page, "背景").click()
  await page.getByPlaceholder("背景名称").fill("废土")
  await popupAdd(page).click()
  assert.equal(await popup(page, "背景").getByRole("alert").textContent(), "最多选择 20 个标签")
  assert.equal(await chip(page, "废土").count(), 0, "达到上限时不得新增")
}))

test("CTB-19 添加自定义题材不得清空已选模板", async () => scenario({}, async page => {
  const selected = () => page.getByTestId("wizard-templates").locator("button[aria-pressed='true']").innerText()
  await page.getByTestId("wizard-templates").locator("button").nth(1).click()
  const before = await selected()
  assert.ok(!before.startsWith("空白模板"), "先选中一张真实模板卡")
  await addTag(page, "题材", "赛博修仙")
  assert.equal(await selected(), before, "已选模板不得因添加自定义题材被裁剪回空白")
}))
test("CTB-20 跨频道内置重名被拒", async () => scenario({}, async page => {
  await chip(page, "男频").click()
  await addButton(page, "题材").click()
  await page.getByPlaceholder("题材名称").fill("现代言情")
  await popupAdd(page).click()
  assert.equal(await popup(page, "题材").getByRole("alert").textContent(), "已存在同名标签", "女频内置题材在男频频道下也不得重复添加")
  await page.keyboard.press("Escape")
  await addButton(page, "风格").click()
  await page.getByPlaceholder("风格名称").fill("甜宠")
  await popupAdd(page).click()
  assert.equal(await popup(page, "风格").getByRole("alert").textContent(), "已存在同名标签")
}))
test("CTB-18 每类超过 100 个时浮框内提示", async () => scenario({ tags: { genres: [], sub: {}, bg: Array.from({ length: 100 }, (_, i) => `自定义背景${i}`), style: [], flow: [] } }, async page => {
  await addButton(page, "背景").click()
  await page.getByPlaceholder("背景名称").fill("第 101 个")
  await popupAdd(page).click()
  assert.equal(await popup(page, "背景").getByRole("alert").textContent(), "每类最多添加 100 个")
  assert.equal(await chip(page, "第 101 个").count(), 0)
}))
