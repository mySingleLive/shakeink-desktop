import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

/* docs/640 MSC-U01–MSC-U07: Markdown 实时预览选区底色的文本形状哨兵。
   本层没有真实级联，只证明「产品规则的选择器形状压过 CodeMirror 基础主题、取值来自产品令牌、合成对比度达标」；
   渲染结果由 tests/browser/markdown-selection-contrast.test.ts 与 scripts/verify-markdown-selection-contrast.mjs 证明。 */

const liveCss = readFileSync("src/components/editor/live/live.css", "utf8")
const globalsCss = readFileSync("src/app/globals.css", "utf8")
const desktopCss = readFileSync("src/app/desktop.css", "utf8")
const cmPackage = JSON.parse(readFileSync("node_modules/@codemirror/view/package.json", "utf8")) as { version: string }
const cmDist = readFileSync("node_modules/@codemirror/view/dist/index.js", "utf8")

type Rule = { selector: string; declarations: string }

/** 极简 CSS 规则遍历：注释剥离，@ 规则递归进块，只收集普通规则。 */
function parseRules(css: string): Rule[] {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, "")
  const rules: Rule[] = []
  const walk = (text: string) => {
    let buffer = ""
    for (let index = 0; index < text.length; index += 1) {
      const char = text[index]
      if (char === "{") {
        let depth = 1, end = index + 1
        while (end < text.length && depth > 0) { if (text[end] === "{") depth += 1; else if (text[end] === "}") depth -= 1; end += 1 }
        const body = text.slice(index + 1, end - 1), prelude = buffer.trim()
        buffer = ""
        if (prelude.startsWith("@")) walk(body)
        else rules.push({ selector: prelude, declarations: body.trim() })
        index = end - 1
      } else if (char === "}" || char === ";") buffer = ""
      else buffer += char
    }
  }
  walk(source)
  return rules
}

/** CodeMirror 把 &/&light/&dark 各展开成恰好一个生成的类名（index.js:6992-7006），所以每个 & 记 1 个类。 */
const expand = (selector: string) => selector.replace(/&(light|dark)?/g, (_match, kind: string | undefined) => `.${kind ? `cm-${kind}` : "cm-base"}`)
const specificity = (selector: string) => (expand(selector).match(/\.[A-Za-z0-9_-]+|\[[^\]]+\]|:(?!:)[A-Za-z-]+/g) ?? []).length
const maxSpecificity = (rules: Rule[]) => Math.max(...rules.flatMap(rule => rule.selector.split(",").map(part => specificity(part.trim()))))

const selectionRules = parseRules(liveCss).filter(rule => rule.selector.includes(".cm-selectionBackground"))
const focusedRules = selectionRules.filter(rule => rule.selector.includes("cm-focused"))
const unfocusedRules = selectionRules.filter(rule => !rule.selector.includes("cm-focused"))

// CodeMirror 基础主题里的选区背景规则（index.js:7082-7093）。
const cmRules = [...cmDist.matchAll(/"([^"]*cm-selectionBackground[^"]*)":\s*\{([^}]*)\}/g)].map(match => ({ selector: match[1], declarations: match[2] }))
const cmFocused = cmRules.filter(rule => rule.selector.includes("cm-focused"))
const cmUnfocused = cmRules.filter(rule => !rule.selector.includes("cm-focused"))

const hex = (value: string) => { const m = /^#([0-9a-f]{6})$/i.exec(value.trim()); assert(m, `hex colour expected: ${value}`); return [0, 2, 4].map(i => parseInt(m![1].slice(i, i + 2), 16)) }
const luminance = ([r, g, b]: number[]) => { const f = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
const contrast = (a: number[], b: number[]) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) }
const token = (block: string, name: string) => { const m = block.match(new RegExp(`--${name}:\\s*([^;]+)`)); assert(m, `--${name} not found`); return m![1].trim() }

test("MSC-U01: @codemirror/view 版本哨兵（升级即人工复核基础主题形状）", () => {
  assert.equal(cmPackage.version, "6.44.3", "CodeMirror 升级后必须复核 live.css 的选区规则形状与基础主题取值")
})

test("MSC-U02: 未聚焦选区规则压过 CodeMirror 基础主题的 light 与 dark 规则", () => {
  assert.ok(cmUnfocused.length >= 2, `未在 @codemirror/view ${cmPackage.version} 中找到 light/dark 未聚焦选区规则，哨兵失效`)
  assert.ok(unfocusedRules.length > 0, "live.css 必须有未聚焦选区规则")
  assert.ok(maxSpecificity(unfocusedRules) > maxSpecificity(cmUnfocused), `live.css ${maxSpecificity(unfocusedRules)} 必须高于 CodeMirror ${maxSpecificity(cmUnfocused)}`)
})

test("MSC-U03: 聚焦选区规则保持绘制层形状并压过 CodeMirror 基础主题的 light 与 dark 规则", () => {
  assert.ok(cmFocused.length >= 2, `未在 @codemirror/view ${cmPackage.version} 中找到 light/dark 聚焦选区规则，哨兵失效`)
  const structural = focusedRules.flatMap(rule => rule.selector.split(",").map(part => part.trim()))
    .filter(selector => selector.includes("> .cm-scroller > .cm-selectionLayer .cm-selectionBackground"))
  assert.ok(structural.length > 0, "聚焦规则必须包含绘制层结构 .cm-scroller > .cm-selectionLayer . .cm-selectionBackground")
  for (const selector of structural) assert.ok(specificity(selector) >= 6, `聚焦规则类数不足 6：${selector}`)
  assert.ok(maxSpecificity(focusedRules) > maxSpecificity(cmFocused), `live.css ${maxSpecificity(focusedRules)} 必须高于 CodeMirror ${maxSpecificity(cmFocused)}`)
})

test("MSC-U04: CodeMirror 基础主题的选区规则不带 !important（否则特异度哨兵失效）", () => {
  assert.ok(cmRules.length >= 4, `未在 @codemirror/view ${cmPackage.version} 中找到选区背景规则`)
  for (const rule of cmRules) assert.equal(/!important/.test(rule.declarations), false, `基础主题选区规则带 !important：${rule.selector}`)
})

test("MSC-U05: 选区底色取产品令牌，不是硬编码浅色（回归守卫）", () => {
  for (const rule of selectionRules) {
    assert.match(rule.declarations, /background:\s*color-mix\(in oklab, var\(--primary\) \d+%, transparent\)/, `选区规则必须用 --primary 淡洗：${rule.selector}`)
  }
  // 注释里会引用 CodeMirror 的取值做说明，所以只检查声明本身。
  const declarations = parseRules(liveCss).map(rule => rule.declarations).join("\n")
  assert.equal(/#[dD]7[dD]4[fF]0|#[dD]9[dD]9[dD]9/.test(declarations), false, "live.css 的声明里不得出现 CodeMirror 基础主题的选区色")
})

test("MSC-U06: 不覆盖 .cm-line ::selection，表格 ranging 规则仍在（回归守卫）", () => {
  for (const rule of parseRules(liveCss)) {
    if (!rule.selector.includes("::selection")) continue
    assert.equal(rule.selector.includes(".cm-line"), false, `不得覆盖 CodeMirror hideNativeSelection：${rule.selector}`)
  }
  const ranging = parseRules(liveCss).find(rule => rule.selector.includes(".cm-md-table.ranging") && rule.selector.includes("::selection"))
  assert.ok(ranging, "表格 ranging 选区规则必须保留")
  assert.match(ranging!.declarations, /transparent\s*!important/)
})

test("MSC-U07: 两主题下合成选区底色对正文前景色的对比度 ≥ 4.5:1", () => {
  const paper = globalsCss.match(/:root,\s*\n\.paper \{([\s\S]*?)\n\}/)![1]
  const ink = globalsCss.match(/\n\.ink \{([\s\S]*?)\n\}/)![1]
  const paperContainer = desktopCss.match(/\.paper \.workspace-content \{[^}]*--workspace-content-bg:\s*([^;]+)/)![1]
  const percentages = [...new Set(selectionRules.flatMap(rule => [...rule.declarations.matchAll(/var\(--primary\) (\d+)%/g)].map(match => Number(match[1]))))]
  assert.deepEqual(percentages.sort((a, b) => a - b), [18, 24], "未聚焦 18%、聚焦 24%")
  for (const [name, block, container] of [["paper", paper, paperContainer], ["ink", ink, token(ink, "editor-bg")]] as const) {
    const primary = hex(token(block, "primary")), foreground = hex(token(block, "foreground")), background = hex(container)
    for (const percentage of percentages) {
      const composited = primary.map((channel, index) => channel * percentage / 100 + background[index] * (1 - percentage / 100))
      const ratio = contrast(composited, foreground)
      assert.ok(ratio >= 4.5, `${name} ${percentage}% 合成选区对正文色对比度 ${ratio.toFixed(2)} < 4.5`)
    }
  }
})
