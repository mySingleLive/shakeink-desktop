import test from "node:test"
import { build } from "esbuild"
import { chromium, type Browser } from "playwright-core"
import { expect } from "@playwright/test"

// Real ArcStageEditor + Base UI Select; outline comes from a seeded React Query cache, no network.
const bundle = build({ stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
import React, {useState} from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
import {ArcStageEditor} from './src/components/content/character-arc/arc-stage-editor';
import {resolveStageChapter} from './src/components/content/character-arc/arc-chain';
const volumes=[{id:'cmwxuv9xh02jx6q6vol1',index:1,title:'小丑',chapters:[{id:'cmwxuv9xj02jy6q6vj69nalv1',index:3,title:'绯红之月'},{id:'cmwxuv9xj02jy6q6vj69nalv2',index:4,title:'占卜家'}]},{id:'cmwxuv9xh02jx6q6vol2',index:2,title:'无面人',chapters:[{id:'cmwxuv9xj02jy6q6vj69nalv3',index:1,title:'新的旅程'}]}];
const root=createRoot(document.getElementById('app'));
globalThis.mount=(start,outline=volumes)=>{const qc=new QueryClient({defaultOptions:{queries:{staleTime:Infinity,retry:false}}});qc.setQueryData(['outline','n1'],{volumes:outline});
globalThis.resolve=(ref)=>resolveStageChapter(ref,outline);
function Host(){const [stages,setStages]=useState([{id:'s1',name:'阶段',markers:[],startChapter:start,changes:[],description:'',tags:[],isDebut:false}]);globalThis.stages=stages;
return <ArcStageEditor novelId='n1' stage={stages[0]} stages={stages} selfId='c1' selfName='克莱恩' allCharacters={[]} onChange={s=>setStages(s)} onBlurSave={()=>{}} onBack={()=>{}}/>}
flushSync(()=>root.render(<QueryClientProvider client={qc}><Host/></QueryClientProvider>));};
globalThis.dispose=()=>flushSync(()=>root.unmount());
` }, bundle: true, write: false, platform: "browser", format: "esm", outfile: "arc-stage-chapter-picker.js", tsconfig: "tsconfig.json",
  minify: true, loader: { ".ttf": "dataurl", ".woff": "dataurl", ".woff2": "dataurl" } })
let browser: Browser
test.before(async () => { browser = await chromium.launch({ headless: true, ...(process.env.SHAKEINK_TEST_CHROMIUM ? { executablePath: process.env.SHAKEINK_TEST_CHROMIUM } : {}) }) })
test.after(async () => { await browser?.close() })
async function open(start: unknown, outline?: unknown) {
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  await page.route("**/*", route => route.abort())
  await page.setContent('<base href="https://fixture.invalid/"><div id="app"></div>')
  await page.evaluate("globalThis.__name = target => target")
  const files = (await bundle).outputFiles
  await page.addStyleTag({ content: files.find(f => f.path.endsWith(".css"))!.text })
  await page.addScriptTag({ content: files.find(f => f.path.endsWith(".js"))!.text, type: "module" })
  await page.waitForFunction(() => !!(window as any).mount)
  await page.evaluate(({ start, outline }) => (window as any).mount(start, outline), { start, outline })
  return page
}

test("707 角色弧按完整祖先路径区分同名卷，叶标题和保存快照均保留原题", async () => {
  const volumes = ["第一部", "第二部"].map((title, index) => ({
    id: "v" + index, index: index + 1, title: "内部卷" + index,
    parents: [{ title, start: index * 100 }, { title: "第一篇 春", start: index * 100 + 10 }],
    chapters: [{ id: "c" + index, index: 1, title: "第一回 初见" }],
  }))
  const page = await open(null, volumes)
  try {
    const group = page.getByRole("combobox", { name: /选择卷|选择分组/ })
    const chapter = page.getByRole("combobox", { name: "选择章" })
    await group.click()
    await expect(page.getByRole("option", { name: "第一部 · 第一篇 春", exact: true })).toBeVisible()
    await page.getByRole("option", { name: "第二部 · 第一篇 春", exact: true }).click()
    await chapter.click()
    await page.getByRole("option", { name: "第一回 初见", exact: true }).click()
    const ref = { chapterId: "c1", volumeId: "v1", label: "第二部 · 第一篇 春 · 第一回 初见" }
    expect(await page.evaluate(() => (window as any).stages[0].startChapter)).toEqual(ref)
    expect(await page.evaluate(r => (window as any).resolve(r), { ...ref, label: "旧快照" })).toEqual({ label: ref.label, broken: false })
    expect(await page.evaluate(r => (window as any).resolve(r), { ...ref, chapterId: "removed" })).toEqual({ label: ref.label, broken: true })
  } finally { await page.evaluate(() => (window as any).dispose()); await page.close() }
})

test("707 序言和分卷共存时直接切换到带完整路径的章节，保留目标 ID", async () => {
  const page = await open({ volumeId: "intro", chapterId: "p", label: "旧序言" }, [
    { id: "intro", title: "内部占位", index: 1, parents: [], chapters: [{ id: "p", index: 1, title: "正文序言" }] },
    { id: "v", title: "实际卷", index: 2, parents: [{ title: "上部", start: 30 }], chapters: [{ id: "c", index: 1, title: "第一目" }] },
  ])
  try {
    const chapter = page.getByRole("combobox", { name: "选择章" })
    await expect(chapter.locator("[data-slot=select-value]")).toHaveText("正文序言")
    await chapter.click()
    await page.getByRole("option", { name: "上部 · 第一目", exact: true }).click()
    expect(await page.evaluate(() => (window as any).stages[0].startChapter)).toEqual({ chapterId: "c", volumeId: "v", label: "上部 · 第一目" })
  } finally { await page.evaluate(() => (window as any).dispose()); await page.close() }
})

for (const [title, label] of [["第一目 归来", "第一目 归来"], ["未分章正文", "正文"]]) {
  test("707 角色弧无卷直接选择" + label, async () => {
    const page = await open(null, [{ id: "flat", title: "存储卷", index: 1, parents: [], chapters: [{ id: "leaf", index: 1, title }] }])
    try {
      await expect(page.getByRole("combobox", { name: "选择卷" })).toHaveCount(0)
      const chapter = page.getByRole("combobox", { name: "选择章" })
      await chapter.click()
      await page.getByRole("option", { name: label, exact: true }).click()
      await expect(chapter.locator("[data-slot=select-value]")).toHaveText(label)
      expect(await page.evaluate(() => (window as any).stages[0].startChapter)).toEqual({ chapterId: "leaf", volumeId: "flat", label })
      await page.getByRole("button", { name: "清除", exact: true }).click()
      await expect(chapter).toBeEnabled()
      expect(await page.evaluate(() => (window as any).stages[0].startChapter)).toBeNull()
    } finally { await page.evaluate(() => (window as any).dispose()); await page.close() }
  })
}

test("ARC-CP-01: saved start chapter shows volume/chapter names, not ids", async () => {
  const page = await open({ chapterId: "cmwxuv9xj02jy6q6vj69nalv2", volumeId: "cmwxuv9xh02jx6q6vol1", label: "snapshot" })
  try {
    const vol = page.getByRole("combobox", { name: "选择卷" })
    const ch = page.getByRole("combobox", { name: "选择章" })
    await expect(vol.locator("[data-slot=select-value]")).toHaveText("第1卷 小丑")
    await expect(ch.locator("[data-slot=select-value]")).toHaveText("第4章 占卜家")
    await expect(page.locator("body")).not.toContainText("cmwxuv9x")
  } finally { await page.evaluate(() => (window as any).dispose()); await page.close() }
})

test("ARC-CP-02: empty, volume-only and newly picked states show readable text", async () => {
  const page = await open(null)
  try {
    const vol = page.getByRole("combobox", { name: "选择卷" })
    const ch = page.getByRole("combobox", { name: "选择章" })
    await expect(vol.locator("[data-slot=select-value]")).toHaveText("选择卷…")
    await expect(ch.locator("[data-slot=select-value]")).toHaveText("先选卷")
    await vol.click(); await page.getByRole("option", { name: "第2卷 无面人" }).click()
    await expect(vol.locator("[data-slot=select-value]")).toHaveText("第2卷 无面人")
    await expect(ch.locator("[data-slot=select-value]")).toHaveText("选择章…")
    await ch.click(); await page.getByRole("option", { name: "第1章 新的旅程" }).click()
    await expect(ch.locator("[data-slot=select-value]")).toHaveText("第1章 新的旅程")
    await expect(page.locator("body")).not.toContainText("cmwxuv9x")
  } finally { await page.evaluate(() => (window as any).dispose()); await page.close() }
})
