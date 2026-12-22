import test from "node:test"
import assert from "node:assert/strict"
import { bundle, clickAt, HARNESS, scenario, useBrowser as registerBrowser, type Ctx } from "../helpers/markdown-live-fixture"

// docs/630 test cases §3.2 (WB-20–WB-32, WB-34; phase 2). Real MarkdownEditor (live) in Chromium; text arrives through
// CDP Input.insertText / key events (WB-00 probe), never view.dispatch. Browser-simulation evidence only.
const built = bundle("markdown-live-typing", HARNESS + String.raw`
import {renderMarkdown} from './src/lib/markdown';
import {DIAGRAM_TEMPLATES} from './src/components/editor/live/diagram-text';
f.renderMarkdown=renderMarkdown;f.templates=DIAGRAM_TEMPLATES;
`)
registerBrowser()

const harness = (p: Record<string, unknown>) => `window.f.harness(${JSON.stringify(p)})`
const doc = (ctx: Ctx) => ctx.ev<string>("f.view().state.sliceDoc()")
/** Visible text and decorations of line n (1-based). */
const line = (ctx: Ctx, n: number) => ctx.ev<{ text: string; cls: string; label: string | null; hint: string | null }>(`(()=>{const v=f.view(),l=v.state.doc.line(${n}),d=v.domAtPos(l.from).node,e=(d.nodeType===1?d:d.parentElement).closest('.cm-line');
 if(!e)return {text:'',cls:'(no line)',label:null,hint:null};const c=e.cloneNode(true);c.querySelectorAll('.cm-md-hint,.cm-widgetBuffer').forEach(x=>x.remove());
 return {text:c.textContent,cls:e.className,label:e.getAttribute('data-md-label'),hint:e.querySelector('.cm-md-hint')?.textContent??null}})()`)
const head = (ctx: Ctx) => ctx.ev<number>("f.view().state.selection.main.head")
const empty = async (ctx: Ctx) => { await ctx.page.locator(".cm-content").click(); await ctx.frames() }
/** ⌘Z through the real key path (phase 8: `.cm-content` is markdown scope, the key reaches CodeMirror's history).
 * Review 2: a browser-level DOM undo or a fallback to the history command is not a pass. */
async function undo(ctx: Ctx) {
  const depth = await ctx.ev<number>("f.undoDepth(f.view().state)")
  await ctx.key("z", ["Meta"])
  assert.ok(await ctx.ev<number>("f.undoDepth(f.view().state)") < depth, "⌘Z reaches CodeMirror's history")
  return "key"
}

test("WB-20: 打开含标题与表格的文档：标记不可见，doc === value，无 onChange", () => scenario(built, { mount: harness({ value: "## 标题\n\n| 甲 | 乙 |\n| --- | --- |\n| 1 | 2 |\n\n正文" }) }, async ctx => {
  const h = await line(ctx, 1)
  assert.equal(h.text, "标题"); assert.match(h.cls, /cm-md-h2/)
  // Phase 3: the table renders as the table widget (no source line, no pipes shown).
  assert.equal(await ctx.ev("document.querySelectorAll('.cm-md-table').length"), 1)
  assert.equal(await ctx.ev("document.querySelector('.cm-md-table td').textContent"), "1")
  assert.doesNotMatch(await ctx.ev<string>("document.querySelector('.cm-content').innerText"), /\|/)
  assert.equal(await doc(ctx), "## 标题\n\n| 甲 | 乙 |\n| --- | --- |\n| 1 | 2 |\n\n正文")
  assert.equal(await ctx.ev("f.changes.length"), 0)
  assert.equal(await ctx.ev("f.dispatches.filter(d=>d.doc).length"), 0)
}))

test("WB-21 / WB-22: ## 不渲染，加空格成二级标题，提示与行左 H2", () => scenario(built, { mount: harness({ value: "" }) }, async ctx => {
  await empty(ctx); await ctx.type("##")
  let l = await line(ctx, 1)
  assert.equal(l.text, "##"); assert.doesNotMatch(l.cls, /cm-md-h/); assert.equal(l.label, null)
  await ctx.key(" ")
  l = await line(ctx, 1)
  assert.match(l.cls, /cm-md-h cm-md-h2/); assert.equal(l.hint, "标题 2"); assert.equal(l.label, "H2"); assert.equal(l.text, "")
  await ctx.type("题")
  l = await line(ctx, 1); assert.equal(l.hint, null); assert.equal(l.text, "题"); assert.equal(l.label, "H2")
  await ctx.key("Enter")
  l = await line(ctx, 1); assert.equal(l.label, null, "label leaves with the cursor")
  assert.equal(await ctx.ev("f.current"), "## 题\n")
}))

test("WB-23: 光标在标题内 ## 不可见，左右键一步跨过", () => scenario(built, { mount: harness({ value: "正文\n## 标题" }) }, async ctx => {
  await clickAt(ctx.page, 7, 0, "right")
  assert.equal((await line(ctx, 2)).text, "标题")
  await ctx.key("Home"); assert.equal(await head(ctx), 6, "Home lands after the hidden marker")
  await ctx.key("ArrowLeft"); assert.equal(await head(ctx), 2, "one step over the hidden marker to the previous line")
  await ctx.key("ArrowRight"); assert.equal(await head(ctx), 6)
  assert.equal((await line(ctx, 2)).text, "标题")
}))

test("WB-24: 开头退格去掉标题/列表/引用标记；行内一次退格删去整个隐藏标记；均可撤销", () => scenario(built, { mount: harness({ value: "## 标题\n\n- 项目\n\n> 引文\n\n**粗**后" }) }, async ctx => {
  // Content starts: heading 3, list 9, quote 15; 24 is right after the hidden closing ** of 粗.
  const cases: [number, string][] = [[3, "标题\n\n- 项目\n\n> 引文\n\n**粗**后"], [9, "## 标题\n\n项目\n\n> 引文\n\n**粗**后"], [15, "## 标题\n\n- 项目\n\n引文\n\n**粗**后"], [24, "## 标题\n\n- 项目\n\n> 引文\n\n**粗后"]]
  const original = await doc(ctx)
  const via: string[] = []
  for (const [pos, expected] of cases) {
    if (pos === 24) { await clickAt(ctx.page, 25, 0, "right"); await ctx.key("ArrowLeft") }
    else await clickAt(ctx.page, pos + 1, 0, "right")
    if (pos !== 24) await ctx.key("Home")
    assert.equal(await head(ctx), pos)
    await ctx.key("Backspace")
    assert.equal(await doc(ctx), expected)
    via.push(await undo(ctx))
    assert.equal(await doc(ctx), original)
  }
  // Typing a list / quote marker and undoing restores the text.
  await clickAt(ctx.page, original.length, 0, "right"); await ctx.key("Enter"); await ctx.key("Enter"); await ctx.type("- ")
  assert.match((await line(ctx, 9)).cls, /cm-md-li/)
  via.push(await undo(ctx))
  assert.ok(!(await doc(ctx)).includes("- \n") && !(await doc(ctx)).endsWith("- "))
  console.log(`# WB-24 undo path: ${via.join(",")}`)
}))

test("WB-25: - 不渲染，- 空格成列表并提示；回车续项，空项回车结束，移开后为圆点", () => scenario(built, { mount: harness({ value: "" }) }, async ctx => {
  await empty(ctx); await ctx.type("-")
  let l = await line(ctx, 1); assert.doesNotMatch(l.cls, /cm-md-li/); assert.equal(l.text, "-")
  await ctx.key(" ")
  l = await line(ctx, 1); assert.match(l.cls, /cm-md-li/); assert.equal(l.hint, "列表")
  await ctx.type("一"); await ctx.key("Enter")
  assert.equal(await doc(ctx), "- 一\n- ")
  await ctx.key("Enter")
  const d = await doc(ctx)
  assert.ok(!/\n- $/.test(d) && d.startsWith("- 一\n"), `list ended: ${JSON.stringify(d)}`)
  assert.doesNotMatch((await line(ctx, d.split("\n").length)).cls, /cm-md-li/)
  assert.equal(await ctx.ev("document.querySelector('.cm-md-bullet')?.textContent"), "•")
  assert.equal((await line(ctx, 1)).text, "•一")
}))

test("WB-26: 有序列表、待办（可点击切换）、引用（续行、空行退出）", () => scenario(built, { mount: harness({ value: "" }) }, async ctx => {
  await empty(ctx); await ctx.type("1. ")
  let l = await line(ctx, 1); assert.match(l.cls, /cm-md-li/); assert.equal(l.hint, "列表")
  await ctx.type("甲")
  assert.equal(await ctx.ev("document.querySelector('.cm-md-ol')?.textContent"), "1.")
  await ctx.key("Enter"); assert.equal(await doc(ctx), "1. 甲\n2. ")
  await ctx.key("Enter"); await ctx.key("Enter")
  await ctx.type("- [ ] ")
  const taskLine = (await doc(ctx)).split("\n").length
  l = await line(ctx, taskLine); assert.equal(l.hint, "待办事项")
  await ctx.type("事"); await ctx.ev("document.activeElement.blur()")
  const box = ctx.page.locator(".cm-md-task")
  assert.equal(await box.count(), 1); assert.equal(await box.isChecked(), false)
  await box.click()
  assert.ok((await ctx.ev<string>("f.current")).includes("- [x] 事"))
  assert.equal(await box.isChecked(), true, "the box follows the source (no separate native toggle)")
  assert.equal(await ctx.page.locator(".cm-md-task").isChecked(), true)
  await clickAt(ctx.page, (await doc(ctx)).length, 0, "right"); await ctx.key("Enter"); await ctx.key("Enter"); await ctx.key("Enter")
  await ctx.type("> ")
  const q = (await doc(ctx)).split("\n").length
  l = await line(ctx, q); assert.match(l.cls, /cm-md-quote/); assert.equal(l.hint, "引用")
  await ctx.type("引"); await ctx.key("Enter")
  assert.ok((await doc(ctx)).endsWith("> 引\n> "), "Enter continues the quote")
  assert.equal((await line(ctx, q + 1)).hint, "引用")
  await ctx.key("Enter")
  assert.ok((await doc(ctx)).endsWith("> 引\n\n"), "Enter on an empty quote line leaves the quote and keeps a blank line")
  assert.doesNotMatch((await line(ctx, q + 2)).cls, /cm-md-quote/)
}))

test("WB-27: 键入 **粗** 第二个 ** 后立即加粗、标记隐藏，移开仍隐藏", () => scenario(built, { mount: harness({ value: "" }) }, async ctx => {
  await empty(ctx); await ctx.type("**粗*")
  assert.equal(await ctx.ev("document.querySelectorAll('.cm-md-strong').length"), 0)
  await ctx.type("*")
  assert.equal(await ctx.ev("document.querySelector('.cm-md-strong')?.textContent"), "粗")
  assert.equal((await line(ctx, 1)).text, "粗")
  await ctx.type("后"); await ctx.key("Home")
  assert.equal((await line(ctx, 1)).text, "粗后")
}))

test("WB-28: --- 光标在行内为文字并标注「分隔线」，离行后为分隔线", () => scenario(built, { mount: harness({ value: "正文\n\n" }) }, async ctx => {
  await clickAt(ctx.page, 4); await ctx.type("---")
  let l = await line(ctx, 3); assert.equal(l.text, "---"); assert.equal(l.label, "分隔线"); assert.match(l.cls, /cm-md-hr-src/)
  await ctx.key("ArrowUp")
  assert.equal(await ctx.ev("document.querySelectorAll('.cm-md-hr').length"), 1)
  assert.equal(await ctx.ev("document.querySelector('.cm-content').textContent.includes('---')"), false)
}))

async function measureLabel(ctx: Ctx, label: string) {
  const box = await ctx.page.locator(".cm-line[data-md-label]").evaluate(line => {
    const mark = getComputedStyle(line, "::before")
    const rect = line.getBoundingClientRect()
    // Preserve fractional pixels when the workspace splitter leaves a non-integer line width.
    const paddingRightEdge = rect.right - parseFloat(getComputedStyle(line).borderRightWidth)
    const right = paddingRightEdge - parseFloat(mark.right) - parseFloat(mark.marginRight)
    const scroller = line.closest(".cm-scroller")!
    const viewport = scroller.getBoundingClientRect().left
    return {
      text: mark.content, margin: parseFloat(mark.marginRight), border: line.clientLeft,
      visible: mark.visibility === "visible" && Number(mark.opacity) > 0 && parseFloat(mark.width) > 0,
      inset: right - parseFloat(mark.width) - viewport, gap: rect.left - right,
      overflow: scroller.scrollWidth - scroller.clientWidth,
    }
  })
  assert.equal(box.text, JSON.stringify(label))
  assert.ok(box.visible, label)
  return box
}

async function checkLabel(ctx: Ctx, label: string, margin: number) {
  const box = await measureLabel(ctx, label)
  assert.ok(box.inset >= 0, `${label} left edge is ${box.inset}px inside the scroller`)
  assert.ok(box.gap > 0, `${label} clears the line border`)
  assert.equal(box.margin, margin, label)
  return box.border
}

test("WB-29: 宽栏行左标注距正文 8 px（宣纸 H2 20 px），完整显示在留白内", () => scenario(built, { mount: harness({ value: "## 二\n### 三\n\n" }) }, async ctx => {
  await clickAt(ctx.page, 4, 0, "right")
  await checkLabel(ctx, "H2", 20)
  await clickAt(ctx.page, 10, 0, "right")
  await checkLabel(ctx, "H3", 8)
  await clickAt(ctx.page, 11); await ctx.type("---")
  await checkLabel(ctx, "分隔线", 8)
}))

for (const className of ["h-full", "md-live-grow"]) {
  test(`WB-29 / 683: ${className} 调整栏宽时 H2 标注完整可见，聚焦不移动标题`, () =>
    scenario(built, { mount: harness({ value: "## 二级标题\n正文", width: 328, className }) }, async ctx => {
      const compact = className === "md-live-grow"
      const editor = ctx.page.locator("[data-live-editor]")
      const heading = ctx.page.locator(".cm-md-h2")
      const start = await heading.evaluate(el => el.getBoundingClientRect().left)
      await clickAt(ctx.page, 4)
      assert.equal(await heading.evaluate(el => el.getBoundingClientRect().left), start)
      for (const theme of compact ? ["paper"] : ["paper", "ink"]) {
        await ctx.ev(`f.setTheme('${theme}')`)
        for (const width of [326, 519, 520, 800, 326]) {
          await editor.evaluate((el, width) => {
            const panel = document.getElementById("panel")!
            panel.style.width = panel.clientWidth + width - el.clientWidth + "px"
          }, width)
          await ctx.frames()
          assert.equal(await editor.evaluate(el => el.clientWidth), width)
          const wide = !compact && width >= 520
          const padding = compact ? "10px" : wide ? "44px" : "22px"
          assert.equal(await ctx.page.locator(".cm-content").evaluate(el => getComputedStyle(el).paddingLeft), padding)
          const border = await checkLabel(ctx, "H2", theme === "paper" && wide ? 20 : 8)
          assert.equal(border, theme === "paper" ? 3 : 0)
        }
      }
    }))
}

for (const theme of ["paper", "ink"]) for (const className of ["h-full", "md-live-auto", "md-live-grow"]) {
  test(`WB-29 / 685: ${theme} ${className} 全部行标在窄栏完整可见`, async () => {
    const headings = Array.from({ length: 6 }, (_, i) => "#".repeat(i + 1) + " 标题")
    const value = ["正文", ...headings, "~~~js", "const n = 1", "~~~", "", ""].join("\n")
    await scenario(built, { mount: harness({ value, width: 328, height: 760, className }) }, async ctx => {
      await ctx.ev(`f.setTheme('${theme}')`); await ctx.frames()
      const panel = ctx.page.locator("#panel")
      const resize = async (width: number) => {
        await panel.evaluate((el, w) => { el.style.width = w + "px" }, width)
        await ctx.frames()
      }
      const clipped: string[] = []
      const check = async (label: string, width: number) => {
        const { inset, gap, overflow } = await measureLabel(ctx, label)
        if (inset < 0) clipped.push(`${label} (${width}px): ${inset.toFixed(2)}px`)
        assert.ok(gap > 0, label)
        assert.equal(overflow, 0, label)
        if (label === "图表") {
          const starts = await ctx.page.locator(".cm-md-mermaid-fence, .cm-md-mermaid-src").evaluateAll(lines =>
            lines.map(el => el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingLeft)))
          assert.equal(starts.length, 4)
          assert.ok(starts.every(x => Math.abs(x - starts[0]) < 0.5), `图表围栏与源码对齐 ${starts}`)
        }
      }
      const left = (selector: string) => ctx.page.locator(selector).first().evaluate(el => el.getBoundingClientRect().left)
      const body = await left(".cm-md-p")
      assert.equal(await left(".cm-md-codeblock"), body)
      for (let i = 1; i <= 6; i++) {
        const heading = ctx.page.locator(".cm-md-h" + i)
        const before = await heading.boundingBox()
        await heading.click(); await ctx.frames()
        await check("H" + i, 328)
        const after = await heading.boundingBox()
        assert.equal(after!.x, before!.x, "heading stays in place on focus")
        if (theme === "paper" && i === 1) {
          const frame = (await ctx.page.locator(".cm-scroller").boundingBox())!
          assert.equal(after!.x + after!.width / 2, frame.x + frame.width / 2)
        }
      }
      await clickAt(ctx.page, value.length)
      for (const [label, text] of [
        ["分隔线", "---"], ["标题 1", "\n\n一级\n==="], ["标题 2", "\n\n二级\n---"],
        ["图表", "\n\n~~~mermaid\nflowchart LR\nA --> B\n~~~"],
      ]) {
        await ctx.insert(text); await ctx.frames()
        await check(label, 328)
        await resize(800); await check(label, 800)
        await resize(328); await check(label, 328)
      }
      assert.equal(await left(".cm-md-mermaid-fence:not([data-md-label])"), body)
      assert.equal(await left(".cm-md-p"), body)
      assert.deepEqual(clipped, [])
    })
  })
}

test("WB-30: 拖选期间文字不回流、标记不出现；松开后选区内无标记", () => scenario(built, { mount: harness({ value: "**甲**乙丙丁戊己庚辛\n\n---\n\n第二段**粗**文字\n\n## 标题" }) }, async ctx => {
  const snapshot = () => ctx.ev<{ text: string; heights: number[] }>("({text:document.querySelector('.cm-content').textContent,heights:[...document.querySelectorAll('.cm-line,.cm-md-hr')].map(e=>Math.round(e.getBoundingClientRect().height))})")
  await clickAt(ctx.page, 30, 0, "right")
  const before = await snapshot()
  const start = await ctx.ev<{ x: number; y: number }>("(()=>{const r=f.view().coordsAtPos(3);return {x:r.left+1,y:(r.top+r.bottom)/2}})()")
  const hr = await ctx.ev<{ x: number; y: number }>("(()=>{const r=document.querySelector('.cm-md-hr').getBoundingClientRect();return {x:r.left+40,y:(r.top+r.bottom)/2}})()")
  const end = await ctx.ev<{ x: number; y: number }>("(()=>{const v=f.view(),d=v.state.doc.toString(),r=v.coordsAtPos(d.indexOf('文字'));return {x:r.left+1,y:(r.top+r.bottom)/2}})()")
  await ctx.page.mouse.move(start.x, start.y); await ctx.page.mouse.down()
  await ctx.page.mouse.move(hr.x, hr.y, { steps: 6 }); await ctx.frames()
  assert.deepEqual(await snapshot(), before, "over the rule: nothing reflows")
  await ctx.page.mouse.move(end.x, end.y, { steps: 6 }); await ctx.frames()
  assert.deepEqual(await snapshot(), before, "during the drag")
  await ctx.page.mouse.up(); await ctx.frames(); await ctx.page.waitForTimeout(50)
  const after = await snapshot()
  assert.ok(!after.text.includes("**") && !after.text.includes("---"), "no markup inside the selection")
  assert.ok(await ctx.ev<number>("f.view().state.selection.main.to-f.view().state.selection.main.from") > 10)
}))

test("WB-31: 块间空行折叠为块间距", () => scenario(built, { setup: "window.f.setBody('serif',16,1.8)", mount: harness({ value: "甲\n\n乙" }) }, async ctx => {
  const h = await ctx.ev<number[]>("[1,2].map(n=>{const v=f.view(),l=v.state.doc.line(n);return v.lineBlockAt(l.from).height})")
  assert.ok(h[1] < h[0] * 0.6, `blank ${h[1]} vs text ${h[0]}`)
}))

test("WB-32: 只读或未聚焦时无提示、无标注、无光标", async () => {
  await scenario(built, { mount: harness({ value: "## \n\n- \n\n## 题\n\n- [ ] 待办", readOnly: true }) }, async ctx => {
    // Review 2 M3: clicking a task box in a read-only view changes neither the box nor the text.
    const box = ctx.page.locator(".cm-md-task")
    await box.click(); await ctx.frames()
    assert.equal(await box.isChecked(), false); assert.equal(await doc(ctx), "## \n\n- \n\n## 题\n\n- [ ] 待办"); assert.equal(await ctx.ev("f.changes.length"), 0)
    await ctx.page.locator(".cm-content").click({ position: { x: 60, y: 10 } })
    assert.equal(await ctx.ev("document.querySelectorAll('.cm-md-hint,[data-md-label]').length"), 0)
    // Phase 8: a read-only view takes focus on click (tabindex -1) so ⌘A / ⌘C and the menus act on it (plan §4.9);
    // it still shows pure typography: no hints, labels or cursor.
    assert.equal(await ctx.ev("document.querySelector('.cm-content').getAttribute('contenteditable')"), "false")
    assert.equal(await ctx.ev("[...document.querySelectorAll('.cm-cursor')].filter(c=>c.getClientRects().length&&getComputedStyle(c).visibility!=='hidden').length"), 0)
  })
  await scenario(built, { mount: harness({ value: "## \n\n- \n\n## 题" }) }, async ctx => {
    assert.equal(await ctx.ev("document.querySelectorAll('.cm-md-hint,[data-md-label]').length"), 0, "unfocused: pure typography")
    await clickAt(ctx.page, 3)
    assert.ok(await ctx.ev<number>("document.querySelectorAll('.cm-md-hint').length") > 0, "focused: hints return")
  })
})

test("WB-34: 代码块 highlight.js 着色，与旧预览 token 类一致", () => scenario(built, { mount: harness({ value: "正文\n\n```js\nconst a = 1 // 注\nfunction b() { return 'x' }\n```\n\n    缩进代码\n" }) }, async ctx => {
  const live = await ctx.ev<string[]>("[...new Set([...document.querySelectorAll('.cm-content [class*=hljs-]')].flatMap(e=>[...e.classList].filter(c=>c.startsWith('hljs-'))))].sort()")
  const old = await ctx.ev<string[]>("(()=>{const d=document.createElement('div');d.innerHTML=f.renderMarkdown('```js\\nconst a = 1 // 注\\nfunction b() { return \\'x\\' }\\n```');return [...new Set([...d.querySelectorAll('[class*=hljs-]')].filter(e=>e.textContent).flatMap(e=>[...e.classList].filter(c=>c.startsWith('hljs-'))))].sort()})()")
  assert.ok(live.length >= 3, live.join())
  assert.deepEqual(live, old)
  assert.equal(await ctx.ev("getComputedStyle(document.querySelector('.cm-content .hljs-keyword')).color"), await ctx.ev("(()=>{const s=document.createElement('span');s.className='hljs-keyword';document.body.append(s);return getComputedStyle(s).color})()"))
  assert.equal(await ctx.ev("document.querySelector('.cm-content').textContent.includes('```')"), false, "fences hidden when the cursor is elsewhere")
  assert.match((await line(ctx, 8)).cls, /cm-md-codeblock/, "indented code block")
}))

// docs/630 code review 2 (S2–S5, S8, M5).
test("review 2 S2/S3/S8: 引用内代码块每行 > 隐藏；缩进 # 与缩进分隔线不留空白；首行空 > 的引用渲染", () => scenario(built, { mount: harness({ value: "> ```\n> 代码一\n> 代码二\n> ```\n\n   # 缩进标题\n\n   ---\n\n>\n> 引文\n\n尾" }) }, async ctx => {
  for (const n of [2, 3]) assert.doesNotMatch((await line(ctx, n)).text, />/, `code line ${n} hides its >`)
  const h = await line(ctx, 6); assert.equal(h.text, "缩进标题"); assert.match(h.cls, /cm-md-h1/)
  assert.equal(await ctx.ev("document.querySelectorAll('.cm-md-hr').length"), 1)
  assert.equal(await ctx.ev("[...document.querySelectorAll('.cm-line')].filter(l=>/^[ \\t]+$/.test(l.textContent)).length"), 0, "no line left with only the indentation")
  assert.match((await line(ctx, 11)).cls, /cm-md-quote/); assert.equal((await line(ctx, 11)).text, "引文")
  assert.equal(await doc(ctx), "> ```\n> 代码一\n> 代码二\n> ```\n\n   # 缩进标题\n\n   ---\n\n>\n> 引文\n\n尾")
}))

test("review 2 S4: 段落下一行键入 - 时上一行不先变 Setext 标题", () => scenario(built, { mount: harness({ value: "段落" }) }, async ctx => {
  await clickAt(ctx.page, 2, 0, "right"); await ctx.key("Enter"); await ctx.type("-")
  assert.doesNotMatch((await line(ctx, 1)).cls, /cm-md-h/); assert.equal((await line(ctx, 2)).text, "-")
  await ctx.key(" ")
  assert.doesNotMatch((await line(ctx, 1)).cls, /cm-md-h/, "still not a heading after the space")
  await ctx.type("项")
  assert.match((await line(ctx, 2)).cls, /cm-md-li/)
  // A real underline of two or more dashes is still a Setext heading.
  await ctx.ev("f.setValue('段落\\n--')"); await ctx.frames()
  assert.match((await line(ctx, 1)).cls, /cm-md-h2/)
}))

test("review 2 S5: 标题文字开头按 Home 不跳到上一行", () => scenario(built, { mount: harness({ value: "上一行\n## 标题" }) }, async ctx => {
  await clickAt(ctx.page, 7, 0, "right"); await ctx.key("Home")
  assert.equal(await head(ctx), 7)
  await ctx.key("Home"); assert.equal(await head(ctx), 7, "Home at the text start stays")
  await ctx.key("End"); await ctx.key("Home", ["Shift"])
  assert.deepEqual(await ctx.ev("(()=>{const s=f.view().state.selection.main;return [s.from,s.to]})()"), [7, 9], "Shift+Home selects to the text start")
}))

test("review 2 M5: 列表中键入、回车、键入后 ⌘Z 按 CodeMirror 历史逐步撤销，不额外触发 onChange", () => scenario(built, { mount: harness({ value: "- 一" }) }, async ctx => {
  await clickAt(ctx.page, 3, 0, "right"); await ctx.type("甲"); await ctx.key("Enter"); await ctx.type("乙")
  assert.equal(await doc(ctx), "- 一甲\n- 乙")
  for (let i = 0; i < 2; i++) {
    // What CodeMirror's own history would give for one undo of the current state.
    const expected = await ctx.ev<string | null>("(()=>{let s=f.view().state;const ok=f.undo({state:s,dispatch:tr=>{s=tr.state}});return ok?s.sliceDoc():null})()")
    assert.ok(expected !== null, `step ${i + 1} undoable`)
    const before = await ctx.ev<number>("f.changes.length")
    await ctx.key("z", ["Meta"])
    assert.equal(await doc(ctx), expected, `⌘Z ${i + 1} follows CodeMirror's history`)
    assert.equal(await ctx.ev("f.changes.length"), before + 1, `one onChange per ⌘Z (${i + 1})`)
    assert.equal(await ctx.ev("f.current"), expected)
  }
  assert.ok(!(await doc(ctx)).includes("乙"))
}))

// BUG-630-03 (WE-07 probe): multi-line text committed in one input at the end of a document with block widgets removed
// the blank line after every diagram, table and rule (two tables merged into one), and the empty last line merged with
// the new text. Two input paths: a cancelable `insertText` (webContents.insertText, CDP Input.insertText) and an input
// method composition (`insertCompositionText`, not cancelable: CDP imeSetComposition, then insertText commits it).
const PROBE = "\n\n探针一行\n探针二行"
const fence = (s: string) => "```mermaid\n" + s + "\n```"
const TABLE = (n: number) => `| 名 | 值 |\n| --- | --- |\n| 甲${n} | 乙${n} |`
const INSERT_DOCS: [string, string | null][] = [
  ["五种图表模板", null], // built from DIAGRAM_TEMPLATES in the page
  ["两张表格", "开头\n\n" + TABLE(1) + "\n\n" + TABLE(2) + "\n"],
  ["两条分隔线", "开头\n\n---\n\n---\n"],
  ["普通段落", "开头\n\n第二段\n"],
  ["CRLF 表格", "开头\r\n\r\n" + TABLE(1).replace(/\n/g, "\r\n") + "\r\n\r\n末段\r\n"],
]
for (const [name, value] of INSERT_DOCS) test(`WB-36（BUG-630-03）: 文末一次提交多行文字（insertText）只在光标处插入，前文不变、一次撤销：${name}`, () => scenario(built, {
  mount: value === null ? "window.f.harness({value:'开头\\n\\n'+window.f.templates.map(t=>'```mermaid\\n'+t.source+'\\n```').join('\\n\\n')+'\\n'})" : harness({ value }),
}, async ctx => {
  const before = await doc(ctx), crlf = before.includes("\r\n")
  await clickAt(ctx.page, 2, 0, "right"); await ctx.key("ArrowDown", ["Meta"])
  assert.equal(await head(ctx), await ctx.ev("f.view().state.doc.length"), "caret at the document end")
  await ctx.insert(PROBE); await ctx.page.waitForTimeout(100)
  const expected = before + (crlf ? PROBE.replace(/\n/g, "\r\n") : PROBE)
  const after = await doc(ctx)
  let at = 0; while (at < before.length && before[at] === after[at]) at++
  assert.equal(after, expected, `first difference at ${at}: ${JSON.stringify(after.slice(Math.max(0, at - 12), at + 12))}`)
  assert.equal(await ctx.ev("f.current"), expected, "onChange reports the same source")
  assert.equal(await head(ctx), await ctx.ev("f.view().state.doc.length"), "caret after the inserted text")
  await undo(ctx)
  assert.equal(await doc(ctx), before, "one undo step")
}))
/** Caret to the document end with real keys. */
async function toEnd(ctx: Ctx) {
  await clickAt(ctx.page, 2, 0, "right"); await ctx.key("ArrowDown", ["Meta"])
  assert.equal(await head(ctx), await ctx.ev("f.view().state.doc.length"), "caret at the document end")
}
const firstDiff = (a: string, b: string) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return `first difference at ${i}: ${JSON.stringify(b.slice(Math.max(0, i - 12), i + 12))}` }
/* Review M1: the composition path. `steps` are the composition texts set one after another (the last one may hold line
   breaks itself); `commit` is the text the input method commits. */
const COMPOSE: [string, string[], string][] = [["拼音后提交多行文字", ["zhong"], PROBE], ["组合文字本身含换行，提交同一段", ["ni", "你\n好"], "你\n好"]]
for (const [name, value] of INSERT_DOCS) for (const [how, steps, commit] of COMPOSE) test(`WB-36b（BUG-630-03，输入法组合）: 文末${how}：前文不变、一次撤销：${name}`, () => scenario(built, {
  mount: value === null ? "window.f.harness({value:'开头\\n\\n'+window.f.templates.map(t=>'```mermaid\\n'+t.source+'\\n```').join('\\n\\n')+'\\n'})" : harness({ value }),
}, async ctx => {
  const before = await doc(ctx), crlf = before.includes("\r\n")
  await toEnd(ctx)
  const kinds: string[] = []
  await ctx.page.exposeFunction("__kind", (k: string) => { kinds.push(k) })
  await ctx.ev("(f.view().contentDOM.addEventListener('beforeinput',e=>window.__kind(e.inputType+':'+e.cancelable+':'+e.isComposing)),0)")
  for (const text of steps) { await ctx.cdp.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length }); await ctx.frames() }
  assert.equal(await ctx.ev("f.changes.length"), 0, "nothing reported during the composition")
  await ctx.insert(commit); await ctx.page.waitForTimeout(150)
  assert.ok(kinds.length > 0 && kinds.every(k => k.startsWith("insertCompositionText:false:true")), `composition input path (${kinds.join(", ")})`)
  const expected = before + (crlf ? commit.replace(/\n/g, "\r\n") : commit), after = await doc(ctx)
  assert.equal(after, expected, firstDiff(before, after))
  assert.equal(await ctx.ev("f.current"), expected, "onChange reports the same source")
  assert.equal(await head(ctx), await ctx.ev("f.view().state.doc.length"), "caret after the committed text")
  await undo(ctx)
  assert.equal(await doc(ctx), before, "one undo step")
}))
test("WB-36c（BUG-630-03，审核 S2）: 键入后紧接着一次提交多行文字：提交单独成为一步撤销", () => scenario(built, { mount: harness({ value: "开头\n\n" + TABLE(1) + "\n\n末段" }) }, async ctx => {
  const before = await doc(ctx)
  await toEnd(ctx); await ctx.type("ab")
  await ctx.insert(PROBE)
  assert.equal(await doc(ctx), before + "ab" + PROBE)
  await undo(ctx)
  assert.equal(await doc(ctx), before + "ab", "the commit is undone alone; the typing stays")
}))
test("WB-36（BUG-630-03）: 段落中、带选区时一次提交多行文字：替换选区，前后文不变", () => scenario(built, { mount: harness({ value: "开头\n\n" + TABLE(1) + "\n\n第二段文字。\n\n---\n\n末段" }) }, async ctx => {
  const before = await doc(ctx), a = before.indexOf("文字")
  await clickAt(ctx.page, a); await ctx.key("ArrowRight", ["Shift"]); await ctx.key("ArrowRight", ["Shift"])
  assert.deepEqual(await ctx.ev("(({from,to})=>({from,to}))(f.view().state.selection.main)"), { from: a, to: a + 2 })
  await ctx.insert("新一行\n新二行")
  assert.equal(await doc(ctx), before.slice(0, a) + "新一行\n新二行" + before.slice(a + 2))
}))

// Found while fixing review M1: GFM continues a table with the line typed directly under it. That line was swallowed by
// the table widget as soon as it held a character, the caret lost its place in the DOM and the next key went into the
// blank line above the table (and an input method composition there threw CodeMirror errors).
test("WB-37（审核 M1 附带）: 紧贴表格下一行逐字键入与输入法组合：字都在该行、光标不丢；离开该行后按 GFM 成为表格的一行", () => scenario(built, { mount: harness({ value: "开头\n\n" + TABLE(1) + "\n" }) }, async ctx => {
  const before = await doc(ctx)
  await toEnd(ctx)
  await ctx.type("ab")
  assert.equal(await doc(ctx), before + "ab")
  assert.equal(await head(ctx), before.length + 2)
  assert.equal((await line(ctx, 6)).text, "ab", "the line stays text while the cursor is on it")
  await ctx.cdp.send("Input.imeSetComposition", { text: "zhong", selectionStart: 5, selectionEnd: 5 }); await ctx.frames()
  await ctx.insert("中"); await ctx.page.waitForTimeout(100)
  assert.equal(await doc(ctx), before + "ab中")
  await ctx.key("c")
  assert.equal(await doc(ctx), before + "ab中c")
  await clickAt(ctx.page, 1)
  await ctx.frames()
  assert.deepEqual(await ctx.ev("[...document.querySelectorAll('.cm-md-table tr')].map(r=>r.textContent.trim())"), ["名值", "甲1乙1", "ab中c"], "a table row once the cursor leaves (GFM)")
}))

/** Composition steps through CDP, then (unless null) the commit. */
async function compose(ctx: Ctx, steps: string[], commit: string | null) {
  for (const text of steps) { await ctx.cdp.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length }); await ctx.frames() }
  if (commit !== null) await ctx.insert(commit)
  await ctx.page.waitForTimeout(120)
}
// Re-review N1: on the line under a table, a multi-line commit made Chromium drop the composition without a
// compositionend; the composition state stayed set, later keys were swallowed and onChange stopped.
for (const [name, pre] of [["长前缀", "你好x" + "长句".repeat(15)], ["短前缀", "你好x长句"]] as const) test(`WB-37b（复审 N1）: 紧贴表格的行上先有文字、再多行组合提交，之后键入照常、onChange 照常：${name}`, () => scenario(built, { mount: harness({ value: "开头\n\n" + TABLE(1) + "\n" }) }, async ctx => {
  const before = await doc(ctx)
  await toEnd(ctx)
  await ctx.insert(pre); await ctx.page.waitForTimeout(80)
  await compose(ctx, ["ni", "第一\n第二"], "第一\n第二")
  assert.equal(await doc(ctx), before + pre + "第一\n第二")
  await ctx.key("y"); await ctx.insert("z")
  assert.equal(await doc(ctx), before + pre + "第一\n第二yz", "keys after the commit go in")
  assert.equal(await ctx.ev("f.current"), before + pre + "第一\n第二yz", "onChange reports them")
  await ctx.ev("(f.view().contentDOM.blur(),0)"); await ctx.frames(); await ctx.ev("(f.view().focus(),0)"); await ctx.frames()
  await ctx.key("w")
  assert.equal(await ctx.ev("f.current"), before + pre + "第一\n第二yzw")
  await compose(ctx, ["a"], "啊")
  assert.equal(await ctx.ev("f.current"), before + pre + "第一\n第二yzw啊")
}))
// Re-review N2: typing `|` on the line under a table made it join the table at once (caret lost, keys above the table).
test("WB-37c（复审 N2）: 紧贴表格下一行逐字键入 `| 五 | 六 |`：每个字都在该行，光标不丢；离开后成为表格的一行", () => scenario(built, { mount: harness({ value: "开头\n\n" + TABLE(1) + "\n" }) }, async ctx => {
  const before = await doc(ctx), row = "| 五 | 六 |"
  await toEnd(ctx)
  for (let i = 0; i < row.length; i++) {
    await ctx.key(row[i])
    assert.equal(await doc(ctx), before + row.slice(0, i + 1), `after ${JSON.stringify(row.slice(0, i + 1))}`)
    assert.equal(await head(ctx), before.length + i + 1)
  }
  assert.equal((await line(ctx, 6)).text, row, "the line stays text while the cursor is on it")
  await clickAt(ctx.page, 1); await ctx.frames()
  assert.deepEqual(await ctx.ev("[...document.querySelectorAll('.cm-md-table tr')].map(r=>r.textContent.trim())"), ["名值", "甲1乙1", "五六"])
  // The source is exactly the row typed (⌘↓ back to a table that ends the document is WB-37e).
  assert.equal(await ctx.ev("f.view().state.sliceDoc()"), before + row)
}))
// Re-review suggestion: only transactions that touch the composition are rewritten.
test("WB-36d（复审建议）: 多行组合进行中，程序在别处派发的 input.type 事务照常生效", () => scenario(built, { mount: harness({ value: "开头\n\n第二段\n" }) }, async ctx => {
  const before = await doc(ctx)
  await toEnd(ctx)
  await compose(ctx, ["ni", "你\n好"], null)
  await ctx.ev("(f.view().dispatch({changes:{from:0,insert:'X'},userEvent:'input.type'}),0)"); await ctx.frames()
  await ctx.insert("你\n好"); await ctx.page.waitForTimeout(150)
  assert.equal(await doc(ctx), "X" + before + "你\n好")
}))
// Re-review N1 fallback: a composition the browser drops without compositionend (simulated: compositionstart and a
// multi-line composition input that never reach the DOM, then no compositionend). The next real key ends it.
test("WB-37d（复审 N1 兜底）: 组合被浏览器丢弃、没有 compositionend 时，下一次真实键入照常写入，onChange 照常", () => scenario(built, { mount: harness({ value: "开头\n\n" + TABLE(1) + "\n\n末段" }) }, async ctx => {
  const before = await doc(ctx)
  await toEnd(ctx)
  await ctx.ev("(()=>{const d=f.view().contentDOM;d.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:''}));d.dispatchEvent(new InputEvent('beforeinput',{bubbles:true,cancelable:false,inputType:'insertCompositionText',data:'甲\\n乙',isComposing:true}));return 0})()")
  await ctx.frames()
  await ctx.key("y"); await ctx.insert("z"); await ctx.page.waitForTimeout(50)
  assert.equal(await doc(ctx), before + "yz")
  assert.equal(await ctx.ev("f.current"), before + "yz", "onChange reports again")
  await ctx.insert("一\n二")
  assert.equal(await ctx.ev("f.current"), before + "yz一\n二")
}))
// Found while fixing N2: a table that ends the document, cursor at the end (⌘↓): the caret had no place in the DOM
// (the position is the table widget's end) and typed keys went into the blank line above the table.
for (const [name, value] of [["表格在文末", "开头\n\n" + TABLE(1)], ["末行无竖线的单列表格在文末", "开头\n\n| a |\n| --- |\n| x |\nb"]] as const) test(`WB-37e（复审 N2 附带）: ${name}，⌘↓ 后键入：字接在文末（表格最后一行的源码后），不落到表格上方`, () => scenario(built, { mount: harness({ value }) }, async ctx => {
  await toEnd(ctx)
  await ctx.key("c"); await ctx.key("d")
  assert.equal(await doc(ctx), value + "cd")
  assert.equal(await head(ctx), value.length + 2)
}))
test("WB-37f（复审 N2 附带，第三轮按单一规则修改）: 文末一次插入整张表格后：光标所在的最后一行为源码行，其上照常渲染；键入接在文末；光标离开后整表渲染", () => scenario(built, { mount: harness({ value: "开头\n\n" }) }, async ctx => {
  await toEnd(ctx)
  await ctx.insert("| 甲 | 乙 |\n| --- | --- |\n| 一 | 二 |")
  assert.deepEqual(await ctx.ev("[...document.querySelectorAll('.cm-md-table tr')].map(r=>r.textContent.trim())"), ["甲乙"], "the header renders; the cursor's row is source")
  await ctx.key("c"); await ctx.key("d")
  assert.equal(await doc(ctx), "开头\n\n| 甲 | 乙 |\n| --- | --- |\n| 一 | 二 |cd")
  await clickAt(ctx.page, 1)
  assert.deepEqual(await ctx.ev("[...document.querySelectorAll('.cm-md-table tr')].map(r=>r.textContent.trim())"), ["甲乙", "一二"])
}))

/* ---- Third review M1/M2: the table's last line. One rule: while the editor has focus and the cursor is in a table's
   body rows (after the delimiter row) or at its end, the rows from the cursor's line to the table's end are text
   lines, split at line starts; the caret always has a place in the DOM. ---- */
const TB = "| 名 | 值 |\n| --- | --- |\n| 甲1 | 乙1 |"
/** The CodeMirror head, and the source position of the DOM caret (they must agree, or keys go elsewhere). */
const carets = (ctx: Ctx) => ctx.ev<{ head: number; dom: number | null }>(`(()=>{const v=f.view(),s=getSelection(),n=s.focusNode;let dom=null;try{dom=n&&v.contentDOM.contains(n)?v.posAtDOM(n,s.focusOffset):null}catch{}return {head:v.state.selection.main.head,dom}})()`)
async function caretInDom(ctx: Ctx, what: string) { const c = await carets(ctx); assert.equal(c.dom, c.head, `${what}: the DOM caret is at the cursor (${JSON.stringify(c)})`) }
/** Every drawn line starts at a source line start; no half line and no lone `|` line (M2). */
async function wholeLines(ctx: Ctx, what: string) {
  const bad = await ctx.ev<string[]>(`(()=>{const v=f.view(),d=v.state.doc,out=[];for(const el of v.contentDOM.querySelectorAll(':scope > .cm-line')){const p=v.posAtDOM(el,0);if(d.lineAt(p).from!==p)out.push('mid-line '+p+' '+JSON.stringify(el.textContent))}
    for(const w of v.contentDOM.querySelectorAll(':scope > .cm-md-table-wrap')){const p=v.posAtDOM(w,0);if(d.lineAt(p).from!==p)out.push('table at '+p)}return out})()`)
  assert.deepEqual(bad, [], what)
}
/** An input method composition as Chromium delivers it: a 229 key before each step, then the commit. */
async function imeCommit(ctx: Ctx, commit: string, steps = ["n", "ni"]) {
  for (const t of steps) { await ctx.cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Process", code: "KeyN", windowsVirtualKeyCode: 229 }); await ctx.cdp.send("Input.imeSetComposition", { text: t, selectionStart: t.length, selectionEnd: t.length }); await ctx.frames() }
  await ctx.insert(commit); await ctx.page.waitForTimeout(80)
}
const tableRows = (ctx: Ctx) => ctx.ev<string[]>("[...document.querySelectorAll('.cm-md-table tr')].map(r=>r.textContent.trim())")
const tableKept = (src: string) => src.includes("| 名 | 值 |\n| --- | --- |")

test("WB-38（第三轮 M1）: 文末插入整张表格后输入法组合：字接在文末，拼音不落到表格上方，无页面错误", () => scenario(built, { mount: harness({ value: "开头\n\n" }) }, async ctx => {
  await toEnd(ctx)
  await ctx.insert(TB)
  await caretInDom(ctx, "after inserting the table")
  await imeCommit(ctx, "你")
  assert.equal(await doc(ctx), "开头\n\n" + TB + "你")
  assert.equal(await ctx.ev("f.current"), "开头\n\n" + TB + "你")
  await ctx.key("x"); assert.equal(await doc(ctx), "开头\n\n" + TB + "你x")
  await clickAt(ctx.page, 1)
  // GFM: the text after the row's last `|` is a third cell of a two-column table, which is dropped (as marked does).
  assert.deepEqual(await tableRows(ctx), ["名值", "甲1乙1"], "a full table once the cursor leaves")
}))
test("WB-38b（第三轮 M1）: 只有表头的表格在文末，⌘↓ 后输入法组合与键入：字接在文末", () => scenario(built, { mount: harness({ value: "开头\n\n| 名 | 值 |\n| --- | --- |" }) }, async ctx => {
  const value = "开头\n\n| 名 | 值 |\n| --- | --- |"
  await toEnd(ctx); await caretInDom(ctx, "⌘↓")
  await imeCommit(ctx, "你"); await ctx.key("x")
  assert.equal(await doc(ctx), value + "你x")
}))
for (const end of [true, false]) {
  const V = "开头\n\n" + TB + "\n" + (end ? "" : "\n后文"), tag = end ? "文末" : "文中", at = ("开头\n\n" + TB + "\n").length
  const place = async (ctx: Ctx) => { await clickAt(ctx.page, 1); await ctx.ev(`(f.view().dispatch({selection:{anchor:${at}}}),0)`); await ctx.frames() }
  test(`WB-38c（第三轮 M1/M2）: 表格下一行键入 ab、⌘←、退格并入最后一行后，键入、输入法组合、再退格（${tag}）`, () => scenario(built, { mount: harness({ value: V }) }, async ctx => {
    await place(ctx); await ctx.type("ab"); await ctx.key("ArrowLeft", ["Meta"])
    await ctx.key("Backspace")
    const joined = V.slice(0, at - 1) + "ab" + V.slice(at)
    assert.equal(await doc(ctx), joined, "joined into the last row")
    await caretInDom(ctx, "after the join"); await wholeLines(ctx, "after the join")
    await ctx.key("x")
    assert.equal(await doc(ctx), V.slice(0, at - 1) + "xab" + V.slice(at))
    await imeCommit(ctx, "你")
    const typed = V.slice(0, at - 1) + "x你ab" + V.slice(at)
    assert.equal(await doc(ctx), typed); assert.equal(await ctx.ev("f.current"), typed)
    await wholeLines(ctx, "after the composition")
    // No table deletion: each Backspace removes one character before the cursor (the last row is text).
    let expect = typed
    for (let i = 0; i < 6; i++) {
      await ctx.key("Backspace")
      const h = V.slice(0, at - 1).length + 2 - i - 1
      expect = expect.slice(0, h) + expect.slice(h + 1)
      assert.equal(await doc(ctx), expect, `Backspace ${i + 1}`)
      assert.ok(tableKept(await doc(ctx)), "the table is still there")
      await caretInDom(ctx, `Backspace ${i + 1}`); await wholeLines(ctx, `Backspace ${i + 1}`)
    }
  }))
  test(`WB-38d（第三轮 M1）: ab 回车 cd 后 ← 回到 ab 行末再键入与输入法组合（${tag}）`, () => scenario(built, { mount: harness({ value: V }) }, async ctx => {
    await place(ctx); await ctx.type("ab"); await ctx.key("Enter"); await ctx.type("cd")
    for (let i = 0; i < 3; i++) await ctx.key("ArrowLeft")
    await caretInDom(ctx, "at the end of ab"); await wholeLines(ctx, "at the end of ab")
    await ctx.key("x"); await imeCommit(ctx, "你")
    assert.equal(await doc(ctx), V.slice(0, at) + "abx你\ncd" + V.slice(at))
  }))
  test(`WB-38e（第三轮 M1）: 表格下一行键入 ab、回车、cd，⌘Z 后输入法组合（${tag}）`, () => scenario(built, { mount: harness({ value: V }) }, async ctx => {
    await place(ctx); await ctx.type("ab"); await ctx.key("Enter"); await ctx.type("cd")
    await undo(ctx)
    const back = await doc(ctx)
    await caretInDom(ctx, "after undo")
    const h = await head(ctx)
    await imeCommit(ctx, "你")
    assert.equal(await doc(ctx), back.slice(0, h) + "你" + back.slice(h))
  }))
  test(`WB-38f（第三轮 M1）: 表格下一行行首连按退格：每次删一个字，表格不会被整块删除（${tag}）`, () => scenario(built, { mount: harness({ value: V }) }, async ctx => {
    await place(ctx); await ctx.type("ab")
    let expect = await doc(ctx)
    for (let i = 0; i < 8; i++) {
      const h = await head(ctx)
      await ctx.key("Backspace")
      expect = expect.slice(0, h - 1) + expect.slice(h)
      assert.equal(await doc(ctx), expect, `Backspace ${i + 1}`)
      assert.ok(tableKept(await doc(ctx)), `table kept after Backspace ${i + 1}`)
      await caretInDom(ctx, `Backspace ${i + 1}`); await wholeLines(ctx, `Backspace ${i + 1}`)
    }
  }))
}
test("WB-38g（第三轮 M1；第四轮把表格起点算作控件内）: 从表格下方按 ↑ 逐行进入表格再到表格上方：光标始终有 DOM 位置，不落进控件", () => scenario(built, { mount: harness({ value: "开头\n\n" + TB + "\n| 丙1 | 丁1 |\n\n后文" }) }, async ctx => {
  await toEnd(ctx)
  for (let i = 0; i < 6; i++) {
    await ctx.key("ArrowUp")
    const h = await head(ctx)
    const inWidget = await ctx.ev<boolean>(`(()=>{const v=f.view(),h=${h};for(const w of v.contentDOM.querySelectorAll(':scope > .cm-md-table-wrap')){const a=v.posAtDOM(w,0),b=a+v.state.doc.sliceString(a).split('\\n\\n')[0].length;if(h>=a&&h<b){const n=v.state.doc.lineAt(h);const el=[...v.contentDOM.querySelectorAll(':scope > .cm-line')].some(l=>v.posAtDOM(l,0)===n.from);if(!el)return true}}return false})()`)
    assert.equal(inWidget, false, `ArrowUp ${i + 1}: cursor ${h} is not hidden in the widget`)
    await caretInDom(ctx, `ArrowUp ${i + 1}`)
  }
}))

/* ---- Fourth review N1/N2/S-a ---- */
const TB3 = "| 名 | 值 |\n| --- | --- |\n| 甲1 | 乙1 |\n| 甲2 | 乙2 |\n| 甲3 | 乙3 |"
const cellBox = (ctx: Ctx, text: string) => ctx.ev<{ x: number; y: number } | null>(`(()=>{const c=[...document.querySelectorAll('.cm-md-table th, .cm-md-table td')].find(e=>e.textContent.trim()===${JSON.stringify(text)});if(!c)return null;c.scrollIntoView({block:'nearest'});const r=c.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`)
const focusedCell = (ctx: Ctx) => ctx.ev<string | null>("(()=>{const e=document.activeElement;return e&&/^T[HD]$/.test(e.tagName)?e.textContent.trim():null})()")
const cardShown = (ctx: Ctx) => ctx.ev<boolean>("(()=>{const b=document.querySelector('.cm-md-table-wrap:focus-within .cm-md-table-bar');return !!b&&getComputedStyle(b).display!=='none'})()")
// N1: while the table is split (the cursor in its body rows or at its end), the first click on a cell was lost: the
// rule switched off when focus left the text, the widget was rebuilt and the focused cell was gone.
for (const [where, setup] of [["光标在表格末端（⌘↓）", "end"], ["光标在第二行正文", "row2"]] as const) for (const cell of ["名", "甲1"]) test(`WB-38h（第四轮 N1）: 切分状态下第一次点击单元格「${cell}」：焦点在该格、卡片出现、键入写回该格（${where}）`, () => scenario(built, { mount: harness({ value: "开头\n\n" + TB3 }) }, async ctx => {
  const value = "开头\n\n" + TB3
  if (setup === "end") await toEnd(ctx)
  else { await clickAt(ctx.page, 1); await ctx.ev(`(f.view().dispatch({selection:{anchor:${value.indexOf("| 甲2")}}}),0)`); await ctx.frames() }
  assert.ok((await tableRows(ctx)).length < 4, "the table is split")
  const p = await cellBox(ctx, cell); assert.ok(p, `cell ${cell}`)
  await ctx.page.mouse.click(p!.x, p!.y); await ctx.page.waitForTimeout(80); await ctx.frames()
  assert.equal(await focusedCell(ctx), cell, "focus in the clicked cell")
  assert.deepEqual(await tableRows(ctx), ["名值", "甲1乙1", "甲2乙2", "甲3乙3"], "the whole table renders while a cell has focus")
  assert.equal(await cardShown(ctx), true, "the table card shows")
  await ctx.key("x")
  // The caret is where the cell was clicked (its middle), as for a click on a whole table.
  const typed = await doc(ctx)
  assert.equal(typed.replace("x", ""), value, "only the typed character changed")
  assert.ok(typed.split("\n").some(l => l.includes("x") && l.replace("x", "").includes(`| ${cell} |`)), `typing goes into the cell (${JSON.stringify(typed)})`)
  assert.ok((await focusedCell(ctx))?.includes("x"), "focus still in the cell")
}))
test("WB-38i（第四轮 N1）: 切分状态下在单元格之间拖选：得到 2×2 框选，焦点在锚点格", () => scenario(built, { mount: harness({ value: "开头\n\n" + TB3 }) }, async ctx => {
  await toEnd(ctx)
  const a = await cellBox(ctx, "甲1"), b = await cellBox(ctx, "乙2")
  await ctx.page.mouse.move(a!.x, a!.y); await ctx.page.mouse.down()
  await ctx.page.waitForTimeout(60)
  const b2 = await cellBox(ctx, "乙2")
  await ctx.page.mouse.move((a!.x + b2!.x) / 2, (a!.y + b2!.y) / 2, { steps: 4 }); await ctx.page.mouse.move(b2!.x, b2!.y, { steps: 4 }); await ctx.page.mouse.up(); await ctx.frames()
  void b
  assert.deepEqual(await ctx.ev("[...document.querySelectorAll('.cm-md-table .in-range')].map(e=>e.textContent.trim()).sort()"), ["乙1", "乙2", "甲1", "甲2"])
  assert.equal(await focusedCell(ctx), "甲1")
}))
// N2: the caret at a table's first position (t.from) had no place in the DOM.
const AT_START = TB + "\n\n段落"
for (const [how, reach] of [["⌘↑", "top"], ["表格下一行按 ↑", "up"], ["点击表格左上边缘", "click"]] as const) test(`WB-38j（第四轮 N2）: 文首表格，${how} 后键入与输入法组合：字在光标处，DOM 光标一致，无页面错误`, () => scenario(built, { mount: harness({ value: AT_START }) }, async ctx => {
  if (reach === "top") { await toEnd(ctx); await ctx.key("ArrowUp", ["Meta"]) }
  else if (reach === "up") { await clickAt(ctx.page, AT_START.indexOf("段落")); await ctx.key("ArrowUp"); await ctx.key("ArrowUp") }
  else { await clickAt(ctx.page, AT_START.indexOf("段落")); const r = await ctx.ev<{ x: number; y: number }>("(()=>{const w=document.querySelector('.cm-md-table-wrap').getBoundingClientRect();return {x:w.left+2,y:w.top+2}})()"); await ctx.page.mouse.click(r.x, r.y); await ctx.frames() }
  await caretInDom(ctx, how); await wholeLines(ctx, how)
  const h = await head(ctx), before = await doc(ctx)
  assert.notEqual(h, 0, "never at the table's first position")
  await ctx.key("x")
  assert.equal(await doc(ctx), before.slice(0, h) + "x" + before.slice(h))
  await imeCommit(ctx, "你")
  assert.equal(await doc(ctx), before.slice(0, h) + "x你" + before.slice(h))
  assert.equal(await ctx.ev("f.current"), before.slice(0, h) + "x你" + before.slice(h))
}))
test("WB-38k（第四轮 N2）: 文中表格上方空行按 → 后键入与输入法组合：字在光标处", () => scenario(built, { mount: harness({ value: "开头\n\n" + TB + "\n\n后文" }) }, async ctx => {
  const v = "开头\n\n" + TB + "\n\n后文"
  await clickAt(ctx.page, 3); await ctx.key("ArrowRight")
  await caretInDom(ctx, "→ from the blank line")
  const h = await head(ctx)
  assert.notEqual(h, v.indexOf("| 名"), "not at the table's first position")
  await ctx.key("x"); await imeCommit(ctx, "你")
  assert.equal(await doc(ctx), v.slice(0, h) + "x你" + v.slice(h))
}))
for (const [name, value] of [["只有表格", TB3], ["文首表格", AT_START]] as const) test(`WB-38l（第四轮 N2）: ${name}，⌘A 后键入替换整篇；⌘A 后输入法组合也替换整篇`, () => scenario(built, { mount: harness({ value }) }, async ctx => {
  await clickAt(ctx.page, value.length - 1)
  await ctx.key("a", ["Meta"]); await ctx.key("x")
  assert.equal(await doc(ctx), "x")
  await undo(ctx); assert.equal(await doc(ctx), value)
  await ctx.key("a", ["Meta"]); await imeCommit(ctx, "你")
  assert.equal(await doc(ctx), "你")
}))
test("WB-38m（第四轮 N2）: 只有表格的文档，⌘↑ 后键入与输入法组合：字不丢", () => scenario(built, { mount: harness({ value: TB3 }) }, async ctx => {
  await clickAt(ctx.page, TB3.length - 1); await ctx.key("ArrowUp", ["Meta"])
  await caretInDom(ctx, "⌘↑")
  const h = await head(ctx)
  await ctx.key("x"); await imeCommit(ctx, "你")
  assert.equal(await doc(ctx), TB3.slice(0, h) + "x你" + TB3.slice(h))
}))
// S-a: a composition that never ended froze the decorations; moving the cursor (a key that is not the input method's)
// must lift the freeze.
test("WB-38n（第四轮 S-a）: 没有 compositionend 的组合后按 ⌘↓ 到文末表格末端再键入：字在文末", () => scenario(built, { mount: harness({ value: "开头\n\n" + TB3 }) }, async ctx => {
  const value = "开头\n\n" + TB3
  await clickAt(ctx.page, 1)
  await ctx.ev("(f.view().contentDOM.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:''})),0)"); await ctx.frames()
  await ctx.key("ArrowDown", ["Meta"])
  await caretInDom(ctx, "⌘↓ after the dropped composition")
  await ctx.key("x")
  assert.equal(await doc(ctx), value + "x")
}))

// Fifth review S-b: Tab from the text into a split table dropped focus to BODY and later keys were lost.
test("WB-38o（第五轮 S-b）: 切分状态下从正文按 Tab 进入表格：焦点在表头首格，键入写入该格；与不切分时相同", async () => {
  const value = "开头\n\n" + TB3, out: { focus: string | null; doc: string }[] = []
  for (const split of [false, true]) await scenario(built, { mount: harness({ value }) }, async ctx => {
    if (split) { await ctx.ev(`(f.view().focus(),f.view().dispatch({selection:{anchor:${value.indexOf("| 甲3")}}}),0)`); await ctx.frames(); assert.ok((await tableRows(ctx)).length < 4, "split") }
    else await clickAt(ctx.page, 1)
    await ctx.key("Tab"); await ctx.page.waitForTimeout(60); await ctx.frames()
    const focus = await focusedCell(ctx)
    await ctx.key("y")
    out.push({ focus, doc: await doc(ctx) })
  })
  assert.equal(out[1].focus, out[0].focus, "same cell focused")
  assert.equal(out[1].doc, out[0].doc, "same typing result")
  assert.ok(out[1].focus, "focus in a cell")
})
// Fifth review S-c: after ⌘A in a document with a table, the first typed character was its own undo step.
test("WB-38p（第五轮 S-c）: 含表格的文档 ⌘A 后键入 abc：一次 ⌘Z 恢复原文（与无表格的文档相同）", async () => {
  for (const value of ["开头\n\n" + TB3, "开头\n\n第二段"]) await scenario(built, { mount: harness({ value }) }, async ctx => {
    await clickAt(ctx.page, 1); await ctx.key("a", ["Meta"])
    await ctx.type("abc")
    assert.equal(await doc(ctx), "abc")
    await undo(ctx)
    assert.equal(await doc(ctx), value, `one undo step (${value.includes("|") ? "with a table" : "no table"})`)
  })
})
test("WB-38q（第五轮）: 切分状态下中键按下单元格、程序 focus() 单元格：焦点留在该格，整表渲染，键入写入该格", async () => {
  const value = "开头\n\n" + TB3
  for (const how of ["middle", "focus"] as const) await scenario(built, { mount: harness({ value }) }, async ctx => {
    await toEnd(ctx); assert.ok((await tableRows(ctx)).length < 4, "split")
    if (how === "middle") { const p = await cellBox(ctx, "乙1"); await ctx.page.mouse.click(p!.x, p!.y, { button: "middle" }) }
    else await ctx.ev("([...document.querySelectorAll('.cm-md-table td')].find(e=>e.textContent.trim()==='乙1').focus(),0)")
    await ctx.page.waitForTimeout(60); await ctx.frames()
    assert.equal(await focusedCell(ctx), "乙1", `${how}: focus in the cell`)
    assert.deepEqual(await tableRows(ctx), ["名值", "甲1乙1", "甲2乙2", "甲3乙3"])
    await ctx.key("y")
    const d = await doc(ctx)
    assert.equal(d.replace("y", ""), value, `${how}: only the typed character changed`)
    assert.ok(d.split("\n")[4].split("|")[2].includes("y"), `${how}: typed into the 乙1 cell (${JSON.stringify(d)})`)
  })
})
test("WB-38r（第五轮）: 最后一行源码中输入法组合进行中（未提交）点击上方单元格：组合按浏览器规则提交，焦点在该格，无页面错误", () => scenario(built, { mount: harness({ value: "开头\n\n" + TB3 }) }, async ctx => {
  await toEnd(ctx)
  for (const t of ["n", "ni"]) { await ctx.cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Process", code: "KeyN", windowsVirtualKeyCode: 229 }); await ctx.cdp.send("Input.imeSetComposition", { text: t, selectionStart: t.length, selectionEnd: t.length }); await ctx.frames() }
  const p = await cellBox(ctx, "甲1")
  await ctx.page.mouse.click(p!.x, p!.y); await ctx.page.waitForTimeout(120); await ctx.frames()
  assert.equal(await focusedCell(ctx), "甲1", "focus in the clicked cell")
  assert.ok((await doc(ctx)).startsWith("开头\n\n" + TB3), "the table source is intact")
  await ctx.key("x")
  assert.ok((await doc(ctx)).split("\n")[4].includes("x"), "typing goes into 甲1's row")
}))
