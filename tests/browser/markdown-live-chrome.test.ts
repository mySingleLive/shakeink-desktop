import test from "node:test"
import assert from "node:assert/strict"
import { mkdir } from "node:fs/promises"
import { bundle, clickAt, frames, HARNESS, scenario, useBrowser, type Ctx } from "../helpers/markdown-live-fixture"

// docs/630 test cases §3.1 (WB-00–WB-18, phase 2). Real MarkdownEditor (live) + Monaco + DesktopCommandController in
// Chromium; local API and Electron bridge stubbed. Browser-simulation evidence only.
const EVIDENCE = "docs/630-markdown-wysiwyg-evidence/browser"
const built = bundle("markdown-live-chrome", HARNESS + String.raw`
import {DIAGRAM_TEMPLATES} from './src/components/editor/live/diagram-text';
f.templates=DIAGRAM_TEMPLATES;
f.typography=(p)=>{f.changes=[];f.current=p.value;f.render(<div style={{display:'flex',flexDirection:'column',gap:8,height:'100%'}}>
 <div style={{height:280,display:'flex',flexDirection:'column'}}><Field value={p.value}/></div>
 <div style={{height:280,display:'flex',flexDirection:'column'}}><Field value={p.value} live={false} defaultMode='preview' secondary/></div></div>,{width:900,height:600})};
`)
useBrowser({ scrollbars: true })

const para = (n: number) => `第${n}段` + "文字".repeat(30) + "。"
const LONG = Array.from({ length: 40 }, (_, i) => para(i + 1)).join("\n\n")
const harness = (p: Record<string, unknown>) => `window.f.harness(${JSON.stringify(p)})`
const root = ".desktop-markdown-editor"
const tools = (i = 0) => `document.querySelectorAll('${root} > .md-float-tools')[${i}]`
const opacity = async (ctx: Ctx, i = 0) => { await ctx.page.waitForTimeout(260); return ctx.ev<string>(`getComputedStyle(${tools(i)}).opacity`) }
const viewButton = (ctx: Ctx, name: string, i = 0) => ctx.page.locator(`${root} >> nth=${i}`).getByRole("button", { name, exact: true })
const outside = (ctx: Ctx) => ctx.page.mouse.move(1270, 890)
/** Source offset of a CodeMirror position (CRLF documents count two characters per line break). */
const SRC = `const src=(v,p)=>p+(v.state.lineBreak==='\\r\\n'?v.state.doc.lineAt(p).number-1:0);`
const cmTop = (ctx: Ctx) => ctx.ev<number>(`(()=>{${SRC}const v=f.view(),s=v.scrollDOM,h=s.getBoundingClientRect().top-v.documentTop;return src(v,v.lineBlockAtHeight(Math.max(0,h)+1).from)})()`)
const cmHead = (ctx: Ctx) => ctx.ev<number>(`(()=>{${SRC}const v=f.view();return src(v,v.state.selection.main.head)})()`)
const monacoTop = (ctx: Ctx) => ctx.ev<number>(`(()=>{const e=f.monaco(),m=e.getModel();return m.getOffsetAt({lineNumber:e.getVisibleRanges()[0].startLineNumber,column:1})})()`)
const monacoHead = (ctx: Ctx) => ctx.ev<number>(`(()=>{const e=f.monaco();return e.getModel().getOffsetAt(e.getPosition())})()`)
/** ⌘Z through the real key path: does it reach CodeMirror's history? (WB-00 probe) */
async function undoKeyReaches(ctx: Ctx) {
  await ctx.insert("探"); await ctx.page.waitForTimeout(600)
  const depth = await ctx.ev<number>("f.undoDepth(f.view().state)")
  await ctx.key("z", ["Meta"])
  // Reaching CodeMirror's history pops an event; a browser-level DOM undo would add one instead.
  return await ctx.ev<number>("f.undoDepth(f.view().state)") < depth
}

test("WB-00: 夹具探针（CDP 文字、带 text 的按键、输入法组合）", () => scenario(built, { mount: harness({ value: "开头" }) }, async ctx => {
  await clickAt(ctx.page, 2, 0, "right")
  await ctx.insert("甲")
  assert.equal(await ctx.ev("f.view().state.doc.toString()"), "开头甲", "Input.insertText reaches CodeMirror")
  await ctx.key("乙")
  assert.equal(await ctx.ev("f.view().state.doc.toString()"), "开头甲乙", "dispatchKeyEvent with text reaches CodeMirror")
  await ctx.cdp.send("Input.imeSetComposition", { text: "bing", selectionStart: 4, selectionEnd: 4 }); await ctx.frames()
  assert.equal(await ctx.ev("f.view().composing"), true, "imeSetComposition starts a CodeMirror composition")
  await ctx.insert("丙")
  assert.equal(await ctx.ev("f.view().composing"), false)
  assert.equal(await ctx.ev("f.view().state.doc.toString()"), "开头甲乙丙")
  // Table cells receive compositionstart: phase 3 (tables are not widgets yet).
  const undo = await undoKeyReaches(ctx)
  console.log(`# WB-00 probe: ⌘Z key path reaches CodeMirror history = ${undo} (phase 8 registers the live command target)`)
}))

test("WB-01 / WB-01b: 默认预览、无工具条与状态栏、正文贴顶", () => scenario(built, { mount: harness({ value: "# 标题\n\n正文" }) }, async ctx => {
  assert.equal(await ctx.ev(`document.querySelector('${root}').hasAttribute('data-live-editor')`), true)
  assert.equal(await ctx.ev(`document.querySelector('${root} .cm-content').getAttribute('contenteditable')`), "true")
  assert.equal(await ctx.ev("document.querySelectorAll('.monaco-editor').length"), 0)
  const text = await ctx.ev<string>(`document.querySelector('${root}').innerText`)
  for (const absent of ["字数", "行 1", "Markdown", "宣纸"]) assert.ok(!text.includes(absent), absent)
  assert.equal(await ctx.ev(`document.querySelectorAll('${root} [title="显示/隐藏所有评论"]').length`), 0)
  assert.equal(await viewButton(ctx, "预览").getAttribute("aria-pressed"), "true")
  assert.equal(await ctx.ev(`!!document.querySelector('${root}').closest('.md-live-shell')`), true)
  const gap = await ctx.ev<number>(`document.querySelector('${root} .cm-scroller').getBoundingClientRect().top-document.querySelector('${root}').getBoundingClientRect().top`)
  assert.ok(gap >= 0 && gap < 2, `scroller top gap ${gap}`)
}))

test("WB-02: 左右留白 44 px，窄编辑器 22 px", async () => {
  for (const [width, pad] of [[900, "44px"], [480, "22px"]] as const) {
    await scenario(built, { mount: harness({ value: "正文", width }) }, async ctx => {
      assert.deepEqual(await ctx.ev(`(()=>{const s=getComputedStyle(document.querySelector('${root} .cm-content'));return [s.paddingLeft,s.paddingRight]})()`), [pad, pad])
    })
  }
})

// Review 2: headless macOS draws overlay scrollbars (width 0); a fixed-width scrollbar makes the offset measurable.
const SCROLLBAR = "document.head.insertAdjacentHTML('beforeend','<style>.cm-scroller::-webkit-scrollbar{width:12px}.cm-scroller::-webkit-scrollbar-thumb{background:#999}</style>')"
test("WB-03 / WB-06 / WB-08: 悬浮按钮组位置、按钮、滚动固定、代码视图", () => scenario(built, { setup: SCROLLBAR, mount: harness({ value: LONG }) }, async ctx => {
  assert.equal(await ctx.ev(`${tools()}.getAttribute('role')`), "toolbar")
  assert.equal(await ctx.ev(`${tools()}.getAttribute('aria-label')`), "编辑器视图")
  const buttons = await ctx.ev<{ label: string; title: string; text: string; pressed: string | null }[]>(`[...${tools()}.querySelectorAll('button')].map(b=>({label:b.getAttribute('aria-label'),title:b.title,text:b.textContent.trim(),pressed:b.getAttribute('aria-pressed')}))`)
  assert.deepEqual(buttons.map(b => b.label), ["插入图表", "代码", "分屏", "预览"])
  for (const b of buttons) { assert.equal(b.title, b.label); assert.equal(b.text, "", `${b.label} is icon-only`) }
  assert.deepEqual(buttons.slice(1).map(b => b.pressed), ["false", "false", "true"])
  assert.equal(await ctx.ev(`!!${tools()}.querySelector('.md-bar-sep')`), true)
  const place = () => ctx.ev<{ top: number; right: number; sbw: number }>(`(()=>{const r=document.querySelector('${root}').getBoundingClientRect(),t=${tools()}.getBoundingClientRect(),s=document.querySelector('${root} .cm-scroller');return {top:t.top-r.top,right:r.right-t.right,sbw:s.offsetWidth-s.clientWidth}})()`)
  const p = await place()
  // Headless Chromium on macOS draws overlay scrollbars (width 0); the offset must still follow the measured width.
  console.log(`# WB-03 live scrollbar width ${p.sbw}px`)
  assert.ok(p.sbw > 0, "a real scrollbar width is measured")
  assert.equal(await ctx.ev(`document.querySelector('${root}').style.getPropertyValue('--md-sbw')`), `${p.sbw}px`)
  assert.ok(Math.abs(p.top - 9) <= 1.5, `top ${p.top}`) // 1 px border + 8 px
  assert.ok(Math.abs(p.right - (p.sbw + 9)) <= 1.5, `right ${p.right} sbw ${p.sbw}`)
  await ctx.page.mouse.move(400, 300); await ctx.page.mouse.wheel(0, 600); await ctx.page.waitForTimeout(100)
  assert.ok(await ctx.ev<number>(`document.querySelector('${root} .cm-scroller').scrollTop`) > 100)
  assert.deepEqual(await place(), p, "WB-06: fixed while the text scrolls")
  // WB-08
  assert.equal(await ctx.ev(`${tools()}.querySelector('[aria-label="代码"] svg path').getAttribute('d')`), "m16 18 6-6-6-6M8 6l-6 6 6 6")
  await viewButton(ctx, "代码").click(); await ctx.page.locator(".monaco-editor .view-lines").waitFor(); await ctx.frames(); await ctx.page.waitForTimeout(100)
  assert.equal(await viewButton(ctx, "代码").getAttribute("aria-pressed"), "true")
  const m = await ctx.ev<{ right: number; sbw: number }>(`(()=>{const e=f.monaco(),host=e.getDomNode().getBoundingClientRect(),t=${tools()}.getBoundingClientRect();return {right:host.right-t.right,sbw:e.getLayoutInfo().verticalScrollbarWidth}})()`)
  assert.ok(m.sbw > 0 && m.right >= m.sbw + 7, `Monaco right ${m.right} sbw ${m.sbw}`)
}))

test("WB-04: 显隐（悬停、焦点、Tab、菜单）与 0.15 s 过渡", () => scenario(built, { mount: harness({ value: "正文一段" }) }, async ctx => {
  await outside(ctx)
  assert.equal(await ctx.ev(`getComputedStyle(${tools()}).transitionDuration`), "0.15s")
  assert.equal(await opacity(ctx), "0")
  await ctx.page.mouse.move(300, 200); assert.equal(await opacity(ctx), "1", "hover")
  await outside(ctx); assert.equal(await opacity(ctx), "0", "pointer left")
  await clickAt(ctx.page, 2); await outside(ctx); assert.equal(await opacity(ctx), "1", "focus in the text")
  await ctx.page.mouse.click(1200, 300); await outside(ctx); assert.equal(await opacity(ctx), "0", "blurred")
  await clickAt(ctx.page, 2); await outside(ctx); await ctx.key("Tab")
  assert.equal(await ctx.ev(`document.activeElement.closest('.md-float-tools')===${tools()}`), true, "Tab reaches the buttons")
  assert.equal(await opacity(ctx), "1")
  await ctx.page.mouse.move(300, 200); await ctx.page.getByRole("button", { name: "插入图表" }).click()
  await ctx.page.getByRole("menu").waitFor(); await outside(ctx)
  assert.equal(await opacity(ctx), "1", "menu open")
  await ctx.page.mouse.click(1200, 300); await ctx.page.getByRole("menu").waitFor({ state: "hidden" })
  await ctx.ev("document.activeElement?.blur()"); await outside(ctx)
  assert.equal(await opacity(ctx), "0", "menu closed")
}))

test("WB-05: 两个编辑器的按钮组互不影响", () => scenario(built, { mount: harness({ value: "内容", pair: "备注" }) }, async ctx => {
  await outside(ctx)
  const first = await ctx.page.locator(root).first().boundingBox()
  await ctx.page.mouse.move(first!.x + 100, first!.y + 60)
  assert.equal(await opacity(ctx, 0), "1"); assert.equal(await opacity(ctx, 1), "0")
  const second = await ctx.page.locator(root).nth(1).boundingBox()
  await ctx.page.mouse.move(second!.x + 100, second!.y + 60)
  assert.equal(await opacity(ctx, 0), "0"); assert.equal(await opacity(ctx, 1), "1")
}))

test("WB-07: 按钮与按钮组样式（宣纸、玄墨）", async () => {
  await mkdir(EVIDENCE, { recursive: true })
  for (const theme of ["paper", "ink"]) {
    await scenario(built, { mount: harness({ value: "正文" }) }, async ctx => {
      if (theme === "ink") { await ctx.ev("f.setTheme('ink')"); await ctx.page.waitForFunction(() => document.documentElement.classList.contains("ink")) }
      await ctx.page.waitForTimeout(250) // the buttons' 0.12 s color transition
      await ctx.ev(`(()=>{for(const [id,v] of [['primary','--primary'],['fg','--foreground']]){const s=document.createElement('span');s.id='probe-'+id;s.style.color='var('+v+')';document.body.append(s)}})()`)
      const color = (sel: string) => ctx.ev<string>(`getComputedStyle(document.querySelector('${sel}')).color`)
      const bg = (sel: string) => ctx.ev<string>(`getComputedStyle(document.querySelector('${sel}')).backgroundColor`)
      const t = await ctx.ev<{ border: string; bg: string; blur: string }>(`(()=>{const s=getComputedStyle(${tools()});return {border:s.borderTopWidth,bg:s.backgroundColor,blur:s.backdropFilter}})()`)
      assert.equal(t.border, "0px"); assert.equal(t.blur, "blur(6px)")
      const alpha = Number(/\/\s*([\d.]+)\)|rgba\([^)]*,\s*([\d.]+)\)/.exec(t.bg)?.slice(1).find(Boolean))
      assert.ok(alpha > 0 && alpha < 1, `semi-transparent backing ${t.bg}`)
      for (const b of await ctx.ev<{ border: string }[]>(`[...${tools()}.querySelectorAll('button')].map(b=>({border:getComputedStyle(b).borderTopWidth}))`)) assert.equal(b.border, "0px")
      const sel = `${root} [aria-label="预览"]`, other = `${root} [aria-label="分屏"]`
      assert.equal(await color(sel), await color("#probe-primary"), "selected icon uses the primary color")
      const selectedBg = await bg(sel); assert.notEqual(selectedBg, "rgba(0, 0, 0, 0)")
      assert.equal(await bg(other), "rgba(0, 0, 0, 0)", "unselected has no backing")
      await ctx.page.locator(other).hover(); await ctx.page.waitForTimeout(200)
      assert.equal(await color(other), await color("#probe-fg"), "hover darkens to the text color")
      const hoverBg = await bg(other); assert.notEqual(hoverBg, "rgba(0, 0, 0, 0)"); assert.notEqual(hoverBg, selectedBg)
      await ctx.page.screenshot({ path: `${EVIDENCE}/wb-07-float-tools-${theme}.png`, clip: (await ctx.page.locator(root).boundingBox())! })
      await clickAt(ctx.page, 1); await ctx.key("Tab"); await ctx.key("Tab")
      assert.equal(await ctx.ev("document.activeElement.getAttribute('aria-label')"), "代码")
      // 1.5px is drawn on whole device pixels (1px at DPR 1).
      const ring = await ctx.ev<string[]>("(()=>{const s=getComputedStyle(document.activeElement);return [s.outlineStyle,s.outlineWidth]})()")
      assert.equal(ring[0], "solid", "keyboard focus ring"); assert.ok(parseFloat(ring[1]) >= 1)
    })
  }
})

test("WB-09: 插入图表菜单向左展开，五项；插入单独成段（代码视图先切预览）", () => scenario(built, { mount: harness({ value: "第一段\n\n第二段" }) }, async ctx => {
  await clickAt(ctx.page, 3, 0, "right")
  await ctx.page.mouse.move(300, 100); await ctx.page.getByRole("button", { name: "插入图表" }).click()
  const menu = ctx.page.getByRole("menu"); await menu.waitFor()
  const templates = await ctx.ev<{ name: string; desc: string; source: string }[]>("f.templates")
  const items = await menu.getByRole("menuitem").allInnerTexts()
  assert.deepEqual(items.map(s => s.replace(/\s+/g, " ").trim()), templates.map(t => `${t.name} ${t.desc}`))
  const box = await ctx.ev<{ menu: DOMRect; trigger: DOMRect; root: DOMRect }>(`(()=>({menu:document.querySelector('[role=menu]').getBoundingClientRect().toJSON(),trigger:document.querySelector('[aria-label="插入图表"]').getBoundingClientRect().toJSON(),root:document.querySelector('${root}').getBoundingClientRect().toJSON()}))()`)
  assert.ok(box.menu.left < box.trigger.left, "opens to the left")
  assert.ok(box.menu.left >= box.root.left && box.menu.right <= box.root.right + 0.5, "inside the editor")
  assert.equal(await ctx.ev("!!document.querySelector('[role=menu]').closest('[data-live-widget]')"), true)
  await menu.getByRole("menuitem", { name: /流程图/ }).click(); await ctx.frames()
  assert.equal(await ctx.ev("f.current"), "第一段\n\n```mermaid\n" + templates[0].source + "\n```\n\n第二段")
  assert.equal(await ctx.ev("document.activeElement.classList.contains('cm-content')"), true)
  // From the code view the editor switches to the preview first.
  await viewButton(ctx, "代码").click(); await ctx.page.locator(".monaco-editor .view-lines").waitFor()
  await ctx.page.getByRole("button", { name: "插入图表" }).click(); await ctx.page.getByRole("menu").getByRole("menuitem", { name: /时间线/ }).click(); await ctx.frames()
  assert.equal(await viewButton(ctx, "预览").getAttribute("aria-pressed"), "true")
  assert.ok((await ctx.ev<string>("f.current")).includes("```mermaid\n" + templates[4].source + "\n```"))
  // Review 2 M2: from the split view too (the read-only right pane becomes editable before the insert).
  await viewButton(ctx, "分屏").click(); await ctx.page.locator(".monaco-editor .view-lines").waitFor()
  const before = (await ctx.ev<string>("f.current")).split("```mermaid").length
  await ctx.page.getByRole("button", { name: "插入图表" }).click(); await ctx.page.getByRole("menu").getByRole("menuitem", { name: /时序图/ }).click(); await ctx.frames()
  assert.equal(await viewButton(ctx, "预览").getAttribute("aria-pressed"), "true")
  assert.equal((await ctx.ev<string>("f.current")).split("```mermaid").length, before + 1, "inserted from the split view")
  assert.ok((await ctx.ev<string>("f.current")).includes("```mermaid\n" + templates[1].source + "\n```"))
}))

test("WB-10: Monaco 查找框打开时按钮组隐藏", () => scenario(built, { mount: harness({ value: LONG }) }, async ctx => {
  await viewButton(ctx, "代码").click(); await ctx.page.locator(".monaco-editor .view-lines").waitFor()
  await ctx.page.locator(".monaco-editor .view-lines").click(); await ctx.key("f", ["Meta"])
  await ctx.page.locator(".monaco-editor .find-widget.visible").waitFor()
  await ctx.page.mouse.move(300, 300)
  assert.equal(await opacity(ctx), "0", "hidden while find is open")
  await ctx.key("Escape"); await ctx.page.locator(".monaco-editor .find-widget.visible").waitFor({ state: "detached" })
  assert.equal(await opacity(ctx), "1")
}))

test("WB-11: view.* 与 editor.focus 命令", () => scenario(built, { mount: harness({ value: "正文" }) }, async ctx => {
  const command = (id: string) => ctx.page.evaluate(id => { window.dispatchEvent(new CustomEvent("desktop:command", { detail: id })) }, id).then(() => ctx.page.waitForTimeout(120))
  await clickAt(ctx.page, 1)
  await command("view.edit"); await ctx.page.locator(".monaco-editor .view-lines").waitFor()
  assert.equal(await viewButton(ctx, "代码").getAttribute("aria-pressed"), "true")
  await command("view.split"); assert.equal(await viewButton(ctx, "分屏").getAttribute("aria-pressed"), "true")
  await command("view.preview"); assert.equal(await viewButton(ctx, "预览").getAttribute("aria-pressed"), "true")
  await ctx.page.waitForFunction(() => document.querySelectorAll(".monaco-editor").length === 0)
  await ctx.page.mouse.click(1200, 300)
  assert.equal(await ctx.ev("document.activeElement.classList.contains('cm-content')"), false)
  await command("editor.focus")
  assert.equal(await ctx.ev("document.activeElement.classList.contains('cm-content')"), true, "editor.focus focuses CodeMirror in the preview")
}))

for (const eol of ["\n", "\r\n"]) test(`WB-12: 视图切换同步内容、选区、顶边，Monaco 卸载（${eol === "\n" ? "LF" : "CRLF"}）`, () => scenario(built, { mount: harness({ value: LONG.replace(/\n/g, eol) }) }, async ctx => {
  await ctx.ev("window.__cm=document.querySelector('.cm-editor')")
  await ctx.page.mouse.move(400, 300); await ctx.page.mouse.wheel(0, 900); await ctx.page.waitForTimeout(150)
  const top = await cmTop(ctx)
  assert.ok(top > 0, "scrolled")
  const at = await ctx.ev<number>(`(()=>{const v=f.view(),s=v.scrollDOM.getBoundingClientRect(),p=v.posAtCoords({x:s.left+200,y:s.top+120});return p})()`)
  await clickAt(ctx.page, at); await ctx.key("A")
  const head = await cmHead(ctx), topNow = await cmTop(ctx)
  assert.ok((await ctx.ev<string>("f.current")).includes("A"))
  await viewButton(ctx, "代码").click(); await ctx.page.locator(".monaco-editor .view-lines").waitFor(); await ctx.page.waitForTimeout(150)
  assert.equal(await monacoHead(ctx), head, "selection carried to Monaco")
  assert.equal(await monacoTop(ctx), topNow, "top line carried to Monaco")
  assert.equal(await ctx.ev("document.activeElement.closest('.monaco-editor')!==null"), true, "Monaco focused")
  const bAt = await ctx.ev<number>(`f.monaco().getModel().getOffsetAt({lineNumber:f.monaco().getVisibleRanges()[0].startLineNumber+2,column:1})`)
  await ctx.ev(`window.monacoType(${bAt},'B')`); await ctx.frames()
  const mHead = await monacoHead(ctx), mTop = await monacoTop(ctx)
  await viewButton(ctx, "预览").click(); await ctx.page.waitForFunction(() => document.querySelectorAll(".monaco-editor").length === 0); await ctx.page.waitForTimeout(150)
  assert.equal(await ctx.ev("document.querySelector('.cm-editor')===window.__cm"), true, "same CodeMirror node")
  const doc = await ctx.ev<string>("f.view().state.sliceDoc()")
  assert.ok(doc.includes("A") && doc.includes("B"), "Monaco edit synced into the live preview")
  if (eol === "\r\n") assert.ok(!/[^\r]\n/.test(await ctx.ev<string>("f.current")), "CRLF kept")
  assert.equal(await cmHead(ctx), mHead, "selection carried back")
  assert.equal(await cmTop(ctx), mTop, "top line carried back")
  assert.equal(await ctx.ev("document.activeElement.classList.contains('cm-content')"), true)
  // ⌘Z (real key path, phase 8) undoes only A (the Monaco edit B was synced without history).
  const depth = await ctx.ev<number>("f.undoDepth(f.view().state)")
  await ctx.key("z", ["Meta"])
  assert.ok(await ctx.ev<number>("f.undoDepth(f.view().state)") < depth, "⌘Z reaches CodeMirror's history")
  const doc2 = await ctx.ev<string>("f.view().state.sliceDoc()")
  assert.ok(!doc2.includes("A") && doc2.includes("B"), "undo removes A only")
}))

test("WB-12b: 分屏 ↔ 预览传递选区；focusText 之后切视图不重新选中旧匹配（review 2 M1）", () => scenario(built, { mount: harness({ value: LONG + "\n\n目标句子在这里。\n\n" + LONG }) }, async ctx => {
  await ctx.ev("f.focusText('目标句子')"); await ctx.page.waitForTimeout(200)
  const match = await ctx.ev<number>("f.current.indexOf('目标句子')")
  assert.equal(await ctx.ev("f.view().state.selection.main.from"), match)
  await viewButton(ctx, "分屏").click(); await ctx.page.locator(".monaco-editor .view-lines").waitFor(); await ctx.page.waitForTimeout(150)
  assert.equal(await monacoHead(ctx), match + 4, "split: the selection is carried to Monaco")
  await ctx.ev("(()=>{const e=f.monaco(),m=e.getModel(),p=m.getPositionAt(20);e.setSelection({startLineNumber:p.lineNumber,startColumn:p.column,endLineNumber:p.lineNumber,endColumn:p.column})})()")
  await viewButton(ctx, "预览").click(); await ctx.page.waitForFunction(() => document.querySelectorAll(".monaco-editor").length === 0); await ctx.page.waitForTimeout(200)
  assert.deepEqual(await ctx.ev("(()=>{const s=f.view().state.selection.main;return [s.from,s.to]})()"), [20, 20], "the carried selection wins, the old match is not selected again")
  await viewButton(ctx, "代码").click(); await ctx.page.locator(".monaco-editor .view-lines").waitFor(); await ctx.page.waitForTimeout(200)
  assert.equal(await monacoHead(ctx), 20, "code view: no reselection either")
}))

test("WB-13: 只读编辑器（创作简报）", () => scenario(built, { mount: harness({ value: "## \n\n简报", readOnly: true }) }, async ctx => {
  assert.equal(await ctx.ev(`${tools()}.querySelectorAll('[aria-label="插入图表"]').length`), 0)
  assert.equal(await ctx.ev(`!!${tools()}.querySelector('.md-bar-sep')`), false)
  assert.equal(await ctx.ev("document.querySelector('.cm-content').getAttribute('contenteditable')"), "false")
  await ctx.page.locator(".cm-content").click()
  assert.equal(await ctx.ev("document.querySelectorAll('.cm-md-hint,[data-md-label]').length"), 0, "no hints or labels")
  await viewButton(ctx, "代码").click(); await ctx.page.locator(".monaco-editor .view-lines").waitFor()
  assert.equal(await ctx.ev("f.monaco().getRawOptions().readOnly"), true)
  await viewButton(ctx, "预览").click()
  assert.equal(await viewButton(ctx, "预览").getAttribute("aria-pressed"), "true")
}))

test("WB-15: focusText 在预览中选中首个匹配并居中；代码视图走 Monaco", () => scenario(built, { mount: harness({ value: LONG + "\n\n目标句子在这里。\n\n" + LONG }) }, async ctx => {
  const text = "目标句子"
  await ctx.ev(`f.focusText(${JSON.stringify(text)})`); await ctx.page.waitForTimeout(200)
  const expected = await ctx.ev<number>(`f.current.indexOf(${JSON.stringify(text)})`)
  assert.deepEqual(await ctx.ev("(()=>{const s=f.view().state.selection.main;return [s.from,s.to]})()"), [expected, expected + text.length])
  const off = await ctx.ev<{ d: number; lh: number }>(`(()=>{const v=f.view(),r=v.coordsAtPos(${expected}),s=v.scrollDOM.getBoundingClientRect();return {d:Math.abs((r.top+r.bottom)/2-(s.top+s.bottom)/2),lh:v.defaultLineHeight}})()`)
  assert.ok(off.d <= off.lh, `centred within one line (${off.d} vs ${off.lh})`)
  assert.equal(await ctx.ev("document.activeElement.classList.contains('cm-content')"), true)
  await viewButton(ctx, "代码").click(); await ctx.page.locator(".monaco-editor .view-lines").waitFor()
  await ctx.ev(`f.focusText(${JSON.stringify(text)})`); await ctx.page.waitForTimeout(200)
  assert.deepEqual(await ctx.ev("(()=>{const e=f.monaco(),m=e.getModel(),s=e.getSelection();return [m.getOffsetAt(s.getStartPosition()),m.getOffsetAt(s.getEndPosition())]})()"), [expected, expected + text.length])
}))

test("WB-16: 正文字体、字号、行高与旧预览相同", () => scenario(built, { mount: "window.f.typography({value:'一段正文。'})", ready: "!!document.querySelector('.markdown-body p')" }, async ctx => {
  const read = () => ctx.ev<string[][]>(`[document.querySelector('.cm-line'),document.querySelector('.markdown-body p')].map(e=>{const s=getComputedStyle(e);return [s.fontFamily,s.fontSize,s.lineHeight]})`)
  for (const [font, size, lh] of [["serif", 16, 1.8], ["sans", 19, 2.2]] as const) {
    for (const theme of ["paper", "ink"]) {
      await ctx.ev(`f.setTheme(${JSON.stringify(theme)})`); await ctx.ev(`f.setBody(${JSON.stringify(font)},${size},${lh})`); await ctx.frames()
      const [live, classic] = await read()
      assert.deepEqual(live, classic, `${theme} ${font} ${size} ${lh}`)
    }
  }
}))

test("WB-17: 显式 defaultMode=split 时打开分屏", () => scenario(built, { mount: harness({ value: "正文", defaultMode: "split" }), ready: "!!document.querySelector('.monaco-editor .view-lines')" }, async ctx => {
  assert.equal(await viewButton(ctx, "分屏").getAttribute("aria-pressed"), "true")
  assert.equal(await ctx.ev("document.querySelector('.cm-content').getAttribute('contenteditable')"), "false", "right side is read-only")
  assert.equal(await ctx.ev(`getComputedStyle(document.querySelector('${root} .md-live-grid')).gridTemplateColumns.split(' ').length`), 3)
}))

test("WB-18: DOM 约束（无 .markdown-body / [data-block]，控件根节点带 data-live-widget）", () => scenario(built, { mount: harness({ value: "# 题\n\n- 一\n- [ ] 二\n\n---\n\n正文 ![图](data:image/gif;base64,R0lGODlhAQABAAAAACw=)" }) }, async ctx => {
  assert.equal(await ctx.ev("document.querySelectorAll('.cm-editor .markdown-body, .cm-editor [data-block], .cm-editor.markdown-body').length"), 0)
  await clickAt(ctx.page, 3, 0, "right"); await ctx.key("Enter"); await ctx.key("#"); await ctx.key(" ") // an empty heading shows its hint widget
  const widgets = await ctx.ev<{ cls: string; ok: boolean }[]>("[...document.querySelectorAll('.cm-md-bullet,.cm-md-task,.cm-md-hr,.cm-md-hint,.cm-md-image')].map(e=>({cls:e.className,ok:e.hasAttribute('data-live-widget')}))")
  assert.deepEqual([...new Set(widgets.map(w => w.cls.split(" ")[0]))].sort(), ["cm-md-bullet", "cm-md-hint", "cm-md-hr", "cm-md-image", "cm-md-task"])
  for (const w of widgets) assert.ok(w.ok, w.cls)
  assert.equal(await ctx.ev(`${tools()}.hasAttribute('data-live-widget')`), true)
}))
