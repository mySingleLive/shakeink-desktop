import { readFileSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

// 把 public/brand/seal-mark-{ink,paper}.svg 的图形内联进设计稿，保证 index.html 离线单文件、无外部资源。
const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, "../..")

function sealInner(file) {
  const svg = readFileSync(resolve(repo, "public/brand", file), "utf8")
  const body = svg.replace(/^[\s\S]*?<\/desc>/, "").replace(/<\/svg>\s*$/, "").trim()
  if (!body.startsWith("<g")) throw new Error(`unexpected seal markup in ${file}`)
  return body
}

const template = readFileSync(resolve(here, "index.src.html"), "utf8")
const ink = sealInner("seal-mark-ink.svg")
const paper = sealInner("seal-mark-paper.svg")
const html = template.split("<!--@SEAL_INK-->").join(ink).split("<!--@SEAL_PAPER-->").join(paper)
if (html.includes("<!--@SEAL_")) throw new Error("seal placeholder left in output")

writeFileSync(resolve(here, "index.html"), html)
console.log(`wrote design/sidebar-header-alignment/index.html (${html.length} bytes)`)
