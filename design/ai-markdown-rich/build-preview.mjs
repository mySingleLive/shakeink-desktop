/**
 * 由 index.src.html 生成 index.html：
 * 1. 用产品自身的 src/components/editor/live/diagram.ts（真实 Mermaid 12 + 产品主题变量）在无头 Chromium 里
 *    渲染 diagrams.mjs 的每个图表源码（宣纸 / 玄墨各一次）；
 * 2. 把编译后的产品样式（globals.css + desktop.css + live.css）与渲染出的 SVG 内联进单文件 index.html。
 * 产物离线可用：无外部资源、无 HTTP 服务。运行：node design/ai-markdown-rich/build-preview.mjs
 */
import { readFile, writeFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import postcss from "postcss"
import tailwindcss from "@tailwindcss/postcss"
import { chromium } from "playwright-core"
import { DIAGRAM_SOURCES } from "./diagrams.mjs"
import { SAMPLES } from "./samples.mjs"

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, "../..")

const globalsPath = resolve(root, "src/app/globals.css")
const css =
  (await postcss([tailwindcss()]).process(await readFile(globalsPath, "utf8"), { from: globalsPath })).css +
  "\n" + (await readFile(resolve(root, "src/app/desktop.css"), "utf8")) +
  "\n" + (await readFile(resolve(root, "src/components/editor/live/live.css"), "utf8"))

const bundle = await build({
  stdin: {
    contents: 'import { renderDiagram } from "./src/components/editor/live/diagram"; window.__renderDiagram = renderDiagram;',
    resolveDir: root,
    loader: "ts",
  },
  bundle: true, write: false, platform: "browser", format: "iife", minify: true,
  tsconfig: resolve(root, "tsconfig.json"),
}).then(r => r.outputFiles[0].text)

/** 设计稿页面自己渲染样例 Markdown 用（marked 体积小，内联进 index.html；Mermaid 只在构建期用）。 */
const markedBundle = await build({
  stdin: {
    contents: 'import { marked } from "marked"; window.__markedParse = (t) => marked.parse(t, { async: false, gfm: true, breaks: false });',
    resolveDir: root,
    loader: "ts",
  },
  bundle: true, write: false, platform: "browser", format: "iife", minify: true,
}).then(r => r.outputFiles[0].text).then(code => code.replace(/<\/script/gi, "<\\/script"))

const browser = await chromium.launch()
const page = await browser.newPage()
await page.setContent(`<!doctype html><html class="paper"><head><meta charset="utf-8"><style>${css}</style></head><body></body></html>`)
await page.addScriptTag({ content: bundle })

/** 样例里的 ```mermaid key=<键> 围栏：键全局唯一，与 diagrams.mjs 一起渲染。 */
const FENCE = /```mermaid\s+key=([\w-]+)\n([\s\S]*?)```/g
const sources = { ...DIAGRAM_SOURCES }
for (const sample of SAMPLES) {
  for (const [, key, body] of sample.markdown.matchAll(FENCE)) {
    const text = body.trim()
    if (sources[key] && sources[key].trim() !== text) throw new Error(`图表键 ${key} 重复且内容不同`)
    sources[key] = text
  }
}
const svg = { paper: {}, ink: {} }
for (const theme of ["paper", "ink"]) {
  for (const [key, source] of Object.entries(sources)) {
    const result = await page.evaluate(async ({ source, theme }) => {
      document.documentElement.className = theme
      const canvas = document.createElement("div")
      canvas.className = "cm-md-diagram-canvas"
      canvas.__diagram = { source }
      document.body.append(canvas)
      try { return await window.__renderDiagram(source) } finally { canvas.remove() }
    }, { source, theme })
    if (!result || result.error || !result.svg) throw new Error(`图表 ${key}/${theme} 渲染失败：${result?.error ?? "无结果"}`)
    svg[theme][key] = result.svg
  }
}
await browser.close()

const template = await readFile(resolve(here, "index.src.html"), "utf8")
const data = JSON.stringify({ sources, svg, samples: SAMPLES }).replace(/</g, "\\u003c")
const html = template
  .replace("/*__PRODUCT_CSS__*/", () => css)
  .replace("/*__MARKED__*/", () => markedBundle)
  .replace("/*__DIAGRAMS__*/", () => `window.__DIAGRAMS = ${data};`)
await writeFile(resolve(here, "index.html"), html)

console.log(JSON.stringify({
  output: "design/ai-markdown-rich/index.html",
  bytes: Buffer.byteLength(html),
  cssBytes: Buffer.byteLength(css),
  samples: SAMPLES.length,
  diagrams: Object.fromEntries(Object.keys(sources).map(k => [k, { paper: svg.paper[k].length, ink: svg.ink[k].length }])),
}, null, 2))
