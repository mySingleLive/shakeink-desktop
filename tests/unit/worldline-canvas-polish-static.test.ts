import assert from "node:assert/strict"
import { test } from "node:test"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"

/* docs/614 WCS-01: the design review options and sample data that were not approved stay out of the product, and the
 * theme file only gains the docs/614 tokens (the shared shadows are untouched). */
test("WCS-01: no rejected option or sample text in src/; globals.css keeps --shadow-1/2/3", () => {
  const grep = (pattern: string) => {
    try { return execFileSync("grep", ["-rlE", pattern, "src"], { encoding: "utf8" }).trim() } catch (e: any) { if (e.status === 1) return ""; throw e }
  }
  for (const p of ["tl-card-shadow-strong", "frame-solid", "mark-cross", "示例事件", "示例时期", "关键\\+重要"]) assert.equal(grep(p), "", `${p} in src/`)
  const css = readFileSync("src/app/globals.css", "utf8")
  assert.match(css, /--shadow-1: 0 1px 2px rgba\(96, 74, 38, 0\.14\);/)
  assert.match(css, /--shadow-2: 0 8px 24px -8px rgba\(96, 74, 38, 0\.14\);/)
  assert.match(css, /--shadow-3: 0 18px 44px -18px rgba\(96, 74, 38, 0\.22\);/)
  assert.match(css, /--shadow-1: none;\s*\n\s*--shadow-2: 0 8px 24px -8px rgba\(0, 0, 0, 0\.6\);\s*\n\s*--shadow-3: none;/)
  for (const t of ["--canvas-mark", "--tick-guide", "--tl-card-shadow", "--tl-card-shadow-hover", "--tl-stack-top-shadow"]) assert.equal(css.split(`${t}:`).length - 1, 2, `${t} in both themes`)
})
