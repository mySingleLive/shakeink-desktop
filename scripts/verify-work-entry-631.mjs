// docs/631 real-target driver: the built app in Electron on an isolated root. Only dialog.showOpenDialog is replaced
// (it records title/properties/filters and returns the prepared path). Renderer, IPC, probe, grants and disk run for real.
// Usage: node scripts/verify-work-entry-631.mjs <label>   (Node 24; run `npm run build` first)
import { _electron as electron } from "playwright"
import { cp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"

const label = process.argv[2]; if (!label) throw Error("usage: <label>")
const TR = `${homedir()}/shakeink-test-roots`
const ROOT = `${TR}/work-entry-631`, BOOT = `${ROOT}-bootstrap`, FOLDERS = `${TR}/work-entry-631-folders/${label}`
const DIR = process.env.WE_EVIDENCE || `${process.cwd()}/docs/evidence/631/${label}`
const APP = process.env.SHAKEINK_APP || process.cwd()
const RUNTIME = `${TR}/runtime/LotmVerification.app/Contents/MacOS/Electron`
const out = { label, startedAt: new Date().toISOString(), checks: [], notExecuted: [], dialogCalls: [] }
const t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1), ...a)
const check = (id, name, cond, data = {}) => { out.checks.push({ id, name, pass: !!cond, ...data }); log(cond ? "PASS" : "FAIL", id, name, JSON.stringify(data).slice(0, 300)) }

async function prepareRoot() {
  await rm(ROOT, { recursive: true, force: true }); await rm(BOOT, { recursive: true, force: true })
  await mkdir(ROOT, { recursive: true }); await mkdir(BOOT, { recursive: true })
  for (const f of ["state.json", "model-catalogs.json", "shakeink-app.json"]) await cp(`${TR}/position-616/${f}`, `${ROOT}/${f}`)
  await writeFile(`${ROOT}/catalog.json`, JSON.stringify({ schemaVersion: 1, revision: 1, value: [] }))
  const marker = JSON.parse(await readFile(`${ROOT}/shakeink-app.json`, "utf8")), s = await stat(ROOT, { bigint: true })
  await writeFile(`${BOOT}/data-root.json`, JSON.stringify({ schemaVersion: 1, revision: 1, rootId: marker.id, migrationId: null, root: { path: ROOT, device: String(s.dev), inode: String(s.ino) } }))
}

const chapter = (title, body) => `<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN" "http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd"><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title></head><body><h1>${title}</h1><p>${body}</p></body></html>`
async function epubFile(path) {
  // A minimal but valid EPUB: container -> package -> two spine chapters.
  const { default: JSZip } = await import("jszip")
  const zip = new JSZip()
  zip.file("mimetype", "application/epub+zip")
  zip.file("META-INF/container.xml", '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
  zip.file("OEBPS/content.opf", '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>青崖剑录</dc:title></metadata><manifest><item id="c1" href="chapter1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="chapter2.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>')
  zip.file("OEBPS/chapter1.xhtml", chapter("第一章 山门", "沈砚十七岁，背着断剑下山。"))
  zip.file("OEBPS/chapter2.xhtml", chapter("第二章 雾港", "雾港的灯一夜未灭。"))
  await writeFile(path, await zip.generateAsync({ type: "nodebuffer" }))
}
const manifest = (title) => JSON.stringify({ schemaVersion: 1, id: "8f9c2a41-3b6e-4c1d-9a7e-2f5b8d3c1e60", phase: "ready", novelId: "novel-631", title, requestId: "req-631", requestHash: "h", createdAt: "2026-12-11T00:00:00.000Z" })

async function prepareSources() {
  await rm(FOLDERS, { recursive: true, force: true })
  const dir = async (name, files = {}) => { const d = join(FOLDERS, name); await mkdir(d, { recursive: true }); for (const [f, c] of Object.entries(files)) { await mkdir(join(d, f, ".."), { recursive: true }); await writeFile(join(d, f), c) } return d }
  const novel = await dir("青崖剑录", { "正文/第001章.txt": "第一章 山门\n沈砚十七岁，背着断剑下山。", "正文/第002章.txt": "第二章 雾港\n雾港的灯一夜未灭。", "人物设定.md": "# 沈砚\n剑修。", "书.mobi": "x" })
  const one = join(FOLDERS, "单文件.txt"); await writeFile(one, "第一章 山门\n沈砚十七岁，背着断剑下山。")
  const work = await dir("长夜灯", { "shakeink-work.json": manifest("长夜灯"), "正文.txt": "正文" })
  const epub = join(FOLDERS, "青崖剑录.epub"); await epubFile(epub)
  return { novel, one, work, manifest: join(work, "shakeink-work.json"), epub }
}

await prepareRoot(); const F = await prepareSources(); await mkdir(DIR, { recursive: true })
const app = await electron.launch({ executablePath: RUNTIME, args: [APP], cwd: APP, env: { ...process.env, SHAKEINK_TEST_ROOT: ROOT }, timeout: 90000 })
const page = await app.firstWindow({ timeout: 90000 }); page.setDefaultTimeout(30000)
const errors = []; page.on("pageerror", e => errors.push(e.message))
const shot = name => page.screenshot({ path: `${DIR}/${name}.png` }).catch(() => {})
const entry = () => page.locator(".we-dialog")
const title = () => entry().locator("[data-slot=dialog-title]").textContent()
const primary = name => entry().locator(".we-footer").getByRole("button", { name, exact: true })
const dialogLog = () => app.evaluate(() => globalThis.__weLog.slice())
const resetLog = () => app.evaluate(() => { globalThis.__weLog.length = 0 })
async function openFromSidebar() { await page.locator(".create-actions").getByRole("button", { name: "创建作品" }).click(); await entry().waitFor() }
async function closeEntry() { if (await entry().count()) { await entry().getByRole("button", { name: "取消" }).click(); await entry().waitFor({ state: "hidden" }) } }
/** A drop of real, disk-backed files: the File comes from a file input, so the preload can resolve its path. */
async function dropFiles(paths) {
  await page.evaluate(() => { const input = document.createElement("input"); input.type = "file"; input.id = "we-drop-input"; input.multiple = true; input.style.position = "fixed"; input.style.left = "-1000px"; document.body.append(input) })
  await page.setInputFiles("#we-drop-input", paths)
  await page.evaluate(() => {
    const input = document.getElementById("we-drop-input"), dt = new DataTransfer()
    for (const file of input.files) dt.items.add(file)
    document.querySelector(".we-folder").dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }))
    input.remove()
  })
}

try {
  await app.evaluate(({ BrowserWindow, dialog }) => {
    const w = BrowserWindow.getAllWindows()[0]; w.unmaximize(); w.setSize(1600, 1100)
    globalThis.__weQueue = []; globalThis.__weLog = []
    dialog.showOpenDialog = async (_w, options) => { const o = options ?? _w; const path = globalThis.__weQueue.shift(); globalThis.__weLog.push({ title: o?.title, properties: o?.properties, filters: o?.filters }); return path ? { canceled: false, filePaths: [path] } : { canceled: true, filePaths: [] } }
  })
  await page.waitForTimeout(4000)
  for (const name of ["暂不配置", "跳过"]) { const b = page.getByRole("button", { name, exact: true }); if (await b.count()) await b.first().click() }
  await page.locator(".create-actions").waitFor({ timeout: 60000 })

  // WD-80 the three modes and their copy
  await openFromSidebar()
  check("WD-80", "初始为创建作品，空态文案", await title() === "创建作品" && !!(await entry().getByText("选择或拖入文件夹", { exact: true }).count()) && !!(await entry().getByText("把文件夹拖到这里", { exact: true }).count()))
  await entry().locator(".we-title-anchor").hover(); await entry().locator('#we-title-menu [data-mode="import"]').click()
  check("WD-80", "切到导入作品，文案随之改变", await title() === "导入作品" && !!(await entry().getByText("选择或导入文件夹、作品文件", { exact: true }).count()))
  await entry().locator(".we-title-anchor").hover(); await entry().locator('#we-title-menu [data-mode="open"]').click()
  check("WD-80", "切到打开作品，隐藏 AI 起名", await title() === "打开作品" && !!(await entry().getByText("选择或拖入作品文件夹", { exact: true }).count()) && !(await entry().locator(".we-ai").count()))
  await shot("01-modes")

  // WD-81 the native dialog of the 打开 button
  await resetLog()
  await entry().locator(".we-title-anchor").hover(); await entry().locator('#we-title-menu [data-mode="create"]').click()
  await entry().getByRole("button", { name: "打开", exact: true }).click()
  await page.waitForFunction(() => !document.querySelector(".we-dialog .we-spin"))
  const calls = await dialogLog(); out.dialogCalls.push({ case: "WD-81", calls })
  check("WD-81", "原生对话框标题、属性与过滤器", calls.length === 1 && calls[0].title === "选择文件夹或作品文件" && calls[0].properties.includes("openFile") && calls[0].properties.includes("openDirectory") && calls[0].properties.includes("multiSelections") && calls[0].filters?.[0]?.name === "作品文件" && calls[0].filters[0].extensions.includes("epub"), { calls })
  await closeEntry()

  // WD-82 a dropped file: 导入作品, the real path through the preload, the import wizard reads it
  await openFromSidebar()
  await dropFiles([F.one])
  await page.waitForFunction(() => !document.querySelector(".we-dialog .we-spin") && document.querySelector(".we-detect"), null, { timeout: 30000 })
  check("WD-82", "拖入单个 txt：自动切到导入作品并识别", await title() === "导入作品" && !!(await entry().getByText("找到 1 个可导入的文件", { exact: false }).count()) && (await entry().getByLabel("作品名称").inputValue()) === "单文件", { title: await title() })
  await shot("02-file-drop")
  await entry().getByLabel("作品名称").fill("单文件·验证")
  await primary("导入作品").click(); await entry().waitFor({ state: "hidden" })
  const ni = page.locator(".ni-dialog"); await ni.waitFor({ timeout: 30000 }); await page.waitForTimeout(1500)
  const niText = await ni.innerText()
  // 确认文件这一步只列文件名、字符数与纳入数量；字符数大于 0 证明正文已被读取。
  check("WD-82", "导入向导读取到拖入的文件", /单文件\.txt/.test(niText) && /\d+ 字符/.test(niText) && /1 个文件纳入导入/.test(niText), { text: niText.slice(0, 240) })
  await shot("03-import-file")
  await page.keyboard.press("Escape").catch(() => {}); await page.waitForTimeout(500)

  // WD-86 a dropped EPUB
  await openFromSidebar()
  await dropFiles([F.epub])
  await page.waitForFunction(() => !document.querySelector(".we-dialog .we-spin") && document.querySelector(".we-detect"), null, { timeout: 30000 })
  check("WD-86", "拖入 EPUB：可导入", await title() === "导入作品" && !!(await entry().getByText("找到 1 个可导入的文件", { exact: false }).count()))
  await entry().getByLabel("作品名称").fill("青崖剑录·EPUB")
  await primary("导入作品").click(); await entry().waitFor({ state: "hidden" })
  await ni.waitFor({ timeout: 30000 }); await page.waitForTimeout(2000)
  const epubText = await ni.innerText()
  // EPUB 的正文来自两篇 spine 文档；字符数证明它被抽取而不是只被列出（章节标题不重复，见单测 WD-47）。
  const epubChars = Number(/(\d+) 字符/.exec(epubText)?.[1] ?? 0)
  check("WD-86", "导入向导读到 EPUB 正文", /青崖剑录\.epub/.test(epubText) && /1 个文件纳入导入/.test(epubText) && epubChars >= 20, { chars: epubChars, text: epubText.slice(0, 240) })
  await shot("04-import-epub")
  await page.keyboard.press("Escape").catch(() => {}); await page.waitForTimeout(500)

  // WD-83 a dropped manifest file inside a work folder: 打开作品
  await openFromSidebar()
  await dropFiles([F.manifest])
  await page.waitForFunction(() => !document.querySelector(".we-dialog .we-spin") && document.querySelector(".we-detect"), null, { timeout: 30000 })
  check("WD-83", "拖入作品清单文件：切到打开作品并显示作品文件夹", await title() === "打开作品" && !!(await entry().getByText("长夜灯", { exact: true }).count()), { title: await title() })
  await shot("05-manifest-drop")
  await closeEntry()

  check("WD-87", "控制台无页面错误", errors.length === 0, { errors })
  out.notExecuted.push("WD-84/85 目录拖入：需要真实系统拖拽，本驱动未执行，不以模拟代替")
  out.notExecuted.push("WD-88 关闭/切换时的 release：只由单测与组件测试覆盖")
} catch (error) {
  out.error = String(error?.stack ?? error)
  log("ERROR", out.error)
} finally {
  await writeFile(`${DIR}/report.json`, JSON.stringify(out, null, 2))
  await app.close().catch(() => {})
  const failed = out.checks.filter(c => !c.pass)
  console.log(JSON.stringify({ total: out.checks.length, failed: failed.map(c => c.id), notExecuted: out.notExecuted, error: out.error }, null, 2))
  process.exit(failed.length || out.error ? 1 : 0)
}
