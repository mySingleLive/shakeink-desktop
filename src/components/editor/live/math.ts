/**
 * docs/630 WYS-04 / §4.8: inline formulas `$…$` rendered with KaTeX while the cursor is outside them.
 * - KaTeX is loaded on the first formula (`import("katex")`); its CSS and fonts are bundled (Next static export puts
 *   the fonts under out/_next/static/media/, served by static-ui.ts), so nothing is fetched from the network.
 * - `throwOnError: false`, `displayMode: false`, `strict: "ignore"` (Chinese text in a formula is not an error),
 *   `trust: false` (no \href / \includegraphics). A formula KaTeX cannot parse keeps its source in the formula style
 *   with a dotted underline; no error is shown.
 * - Until KaTeX has loaded the widget shows the TeX source in the formula style, so nothing jumps.
 * With the cursor inside, decorations.ts shows the TeX source (both `$` stay hidden and atomic, plan §4.8).
 */
import "katex/dist/katex.min.css"
import { WidgetType } from "@codemirror/view"

type Katex = typeof import("katex").default

let loads = 0
let katexPromise: Promise<Katex> | null = null
let katex: Katex | null = null
/** WB-174: how many times KaTeX has been requested (0 until the first formula renders, then 1). */
export const mathLoadCount = () => loads
function loadKatex() {
  if (!katexPromise) { loads++; katexPromise = import("katex").then(m => (katex = m.default)) }
  return katexPromise
}

const cache = new Map<string, string | null>()
/** KaTeX HTML for `tex`, or null when it does not parse. */
function renderTex(k: Katex, tex: string): string | null {
  const hit = cache.get(tex)
  if (hit !== undefined) return hit
  const html = k.renderToString(tex, { throwOnError: false, displayMode: false, strict: "ignore", trust: false, output: "htmlAndMathml" })
  const result = html.includes('class="katex-error"') ? null : html
  cache.set(tex, result)
  if (cache.size > 500) cache.delete(cache.keys().next().value!)
  return result
}

function fill(el: HTMLElement, tex: string, k: Katex) {
  const html = renderTex(k, tex)
  if (html === null) { el.classList.add("cm-md-math-error"); el.textContent = tex; el.title = "公式无法解析"; return }
  el.classList.remove("cm-md-math-error"); el.removeAttribute("title")
  el.innerHTML = html
}

/** A rendered `$…$` (replaces the whole formula, `$` included). Clicking it places the cursor (source then shows). */
export class MathWidget extends WidgetType {
  constructor(readonly tex: string) { super() }
  eq(o: MathWidget) { return o.tex === this.tex }
  toDOM() {
    const el = document.createElement("span"); el.className = "cm-md-math cm-md-math-render"; el.setAttribute("data-live-widget", "")
    el.textContent = this.tex
    if (katex) fill(el, this.tex, katex)
    else void loadKatex().then(k => { if (el.textContent === this.tex) fill(el, this.tex, k) })
    return el
  }
  updateDOM(dom: HTMLElement) {
    dom.textContent = this.tex
    if (katex) fill(dom, this.tex, katex)
    else { const tex = this.tex; void loadKatex().then(k => { if (dom.textContent === tex) fill(dom, tex, k) }) }
    return true
  }
  ignoreEvent() { return false }
}
