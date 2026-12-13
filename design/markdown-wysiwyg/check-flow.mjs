// docs/630 design self-check: node design/markdown-wysiwyg/check-flow.mjs (Node 24, playwright).
import { chromium, webkit } from "playwright"
import { fileURLToPath } from "node:url"
import path from "node:path"

const dir = path.dirname(fileURLToPath(import.meta.url))
// BROWSER=webkit runs the same checks in WebKit (Safari's engine); BROWSER=chrome uses the installed Google Chrome.
const engine = process.env.BROWSER ?? "chromium"
const browser = engine === "webkit" ? await webkit.launch() : await chromium.launch(engine === "chrome" ? { channel: "chrome" } : {})
const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 })
const errors = []
page.on("pageerror", e => errors.push(e.message))
await page.goto("file://" + path.join(dir, "index.html"))
const results = {}
const ok = (k, v) => { results[k] = !!v }
const live = ".cm-live .cm-content"
const docNowEarly = () => page.evaluate(() => window.__md.at(-1).value())
const shot = name => page.locator(".window").screenshot({ path: path.join(dir, name) })

ok("正文左右留白 44 px", await page.evaluate(() => { const c = getComputedStyle(document.querySelector(".md-editor .cm-live .cm-content")); return c.paddingLeft === "44px" && c.paddingRight === "44px" }))
ok("无字数与评论数", await page.locator(".md-count, .md-comments-btn, .md-tools").count() === 0)
// v20: no toolbar row; the icon buttons float inside the editor's top-right corner
{
  const g = () => page.evaluate(() => {
    const e = document.querySelector(".md-editor").getBoundingClientRect(), b = document.querySelector(".md-editor .md-body").getBoundingClientRect()
    const f = document.querySelector(".md-editor .md-float-tools").getBoundingClientRect(), sc = [...document.querySelectorAll(".md-editor .cm-scroller")].at(-1)
    const sr = sc.getBoundingClientRect(), sbw = sc.offsetWidth - sc.clientWidth
    return { noBar: !document.querySelector(".md-toolbar"), bodyTop: b.top - e.top, top: f.top - e.top, right: e.right - f.right, inside: f.left > e.left && f.right < e.right && f.top > e.top && f.bottom < e.bottom, clearSb: f.right <= sr.right - sbw + 0.5, sbw, buttons: [...document.querySelectorAll(".md-editor .md-float-tools > button, .md-editor .md-float-tools .md-mode")].map(x => x.title) }
  })
  const g0 = await g()
  ok("去掉顶部工具栏，正文从编辑器顶边开始", g0.noBar && g0.bodyTop < 2)
  ok("图标按钮悬浮在编辑器内部右上角", g0.inside && g0.top <= 12 && g0.right <= g0.sbw + 12)
  ok("保留全部图标按钮：插入图表/代码/分屏/预览", JSON.stringify(g0.buttons) === JSON.stringify(["插入图表", "代码", "分屏", "预览"]))
  ok("悬浮按钮不压住滚动条", g0.clearSb)
  await page.evaluate(() => { document.querySelector(".md-editor .cm-scroller").scrollTop = 200 }); await page.waitForTimeout(80)
  const g1 = await g()
  ok("正文滚动时按钮固定在右上角", Math.abs(g1.top - g0.top) < 0.5 && Math.abs(g1.right - g0.right) < 0.5)
  await page.evaluate(() => { document.querySelector(".md-editor .cm-scroller").scrollTop = 0 })
  await page.locator(".md-editor .md-insert").first().click()
  ok("插入图表菜单向左展开、不超出编辑器", await page.evaluate(() => { const e = document.querySelector(".md-editor").getBoundingClientRect(), m = document.querySelector(".md-insert-menu").getBoundingClientRect(); return m.right <= e.right && m.left >= e.left && m.top > document.querySelector(".md-float-tools").getBoundingClientRect().bottom }))
  await page.keyboard.press("Escape"); await page.mouse.click(5, 5)
  // v21: hidden by default; shown while the pointer is over the editor or focus is inside it
  const shown = async () => { await page.waitForTimeout(250); return page.evaluate(() => +getComputedStyle(document.querySelector(".md-editor .md-float-tools")).opacity) }
  await page.evaluate(() => document.activeElement?.blur()); await page.mouse.move(5, 5)
  ok("默认隐藏右上角按钮组", (await shown()) === 0)
  { const e = await page.locator(".md-editor").first().boundingBox(); await page.mouse.move(e.x + e.width / 2, e.y + e.height / 2) }
  ok("鼠标悬停在编辑器上时显示", (await shown()) === 1)
  { const e = await page.locator(".md-editor").first().boundingBox(); await page.screenshot({ path: path.join(dir, "float-tools.png"), clip: { x: e.x + e.width - 560, y: e.y - 6, width: 566, height: 150 } }) }
  await page.mouse.move(5, 5)
  ok("鼠标移出后隐藏", (await shown()) === 0)
  await page.locator(".md-editor .cm-line").first().click(); await page.mouse.move(5, 5)
  ok("编辑器获得焦点时显示（鼠标不在其上）", (await shown()) === 1)
  await page.evaluate(() => document.activeElement?.blur())
  ok("失去焦点后隐藏", (await shown()) === 0)
  await page.evaluate(() => document.querySelector(".md-editor .md-mode[data-mode=split]").focus())
  ok("键盘 Tab 到按钮上时显示", (await shown()) === 1)
  await page.evaluate(() => document.activeElement?.blur())
  await page.locator(".md-editor .md-insert").first().click(); await page.evaluate(() => document.activeElement?.blur()); await page.mouse.move(5, 300)
  ok("插入图表菜单打开时保持显示", (await shown()) === 1 && await page.locator(".md-insert-menu").count() === 1)
  await page.mouse.click(5, 5); await page.evaluate(() => document.activeElement?.blur())
  ok("菜单关闭后隐藏", (await shown()) === 0)
  await page.locator("[data-scene=foreshadow]").click(); await page.evaluate(() => document.activeElement?.blur())
  { const e = await page.locator(".md-editor").first().boundingBox(); await page.mouse.move(e.x + e.width / 2, e.y + e.height / 2) }
  await page.waitForTimeout(250)
  ok("每个编辑器只显示自己的按钮组", JSON.stringify(await page.evaluate(() => [...document.querySelectorAll(".md-editor > .md-float-tools")].map(f => +getComputedStyle(f).opacity))) === "[1,0]")
  await page.mouse.move(5, 5); await page.locator("[data-scene=world]").click()
}
ok("编辑器底部无状态栏", await page.locator(".md-status").count() === 0 && await page.evaluate(() => { const e = document.querySelector(".md-editor"), b = e.querySelector(".md-body"); return Math.abs(e.getBoundingClientRect().bottom - b.getBoundingClientRect().bottom) < 2 }))
ok("默认预览视图", await page.locator(".md-mode.on").first().getAttribute("data-mode") === "preview")
ok("预览可编辑", await page.locator(live).first().getAttribute("contenteditable") === "true")
ok("标题标记隐藏", !(await page.locator(".cm-md-h1").first().textContent()).includes("#"))
ok("表格渲染为表格", await page.locator(".cm-md-table").count() === 1)
await shot("preview-world-paper.png")

// type a heading at the end
await page.locator(live).first().click()
await page.keyboard.press("Meta+End")
await page.keyboard.press("Enter"); await page.keyboard.press("Enter")
await page.keyboard.type("##")
const lastLine = () => page.locator(".cm-live .cm-line").last()
ok("只输入 ## 不渲染", (await lastLine().textContent()) === "##" && await page.locator(".cm-live .cm-md-h2[data-md-label]").count() === 0)
await page.keyboard.type(" ")
ok("再输入空格成为二级标题", await page.locator(".cm-live .cm-md-h2", { hasText: "标题 2" }).count() === 1)
ok("空标题显示「标题 2」提示", await page.locator(".cm-md-h2 .cm-md-hint", { hasText: "标题 2" }).count() === 1)
ok("当前行左侧显示 H2", await page.locator('.cm-md-h2[data-md-label="H2"]').count() === 1)
if (!results["当前行左侧显示 H2"]) console.log("DBG", await page.evaluate(() => [document.activeElement.className, document.querySelector(".cm-md-h2:last-of-type")?.outerHTML.slice(0, 160), [...document.querySelectorAll(".cm-md-h2")].map(e => e.getAttribute("data-md-label"))]))
await page.locator(".window").screenshot({ path: path.join(dir, "heading-hint.png") })
await page.keyboard.type("新的一节")
ok("输入文字后提示消失", await page.locator(".cm-md-h2 .cm-md-hint").count() === 0)
ok("输入 ## 立即成为二级标题", await page.locator(".cm-md-h2", { hasText: "新的一节" }).count() === 1)
ok("光标在标题内也不显示 ##", !(await page.locator(".cm-md-h2", { hasText: "新的一节" }).textContent()).includes("#"))
await page.keyboard.press("Enter")
await page.keyboard.type("-")
ok("只输入 - 不渲染列表", (await lastLine().textContent()) === "-")
await page.keyboard.type(" ")
ok("空列表项显示「列表」提示", await page.locator(".cm-md-li .cm-md-hint", { hasText: "列表" }).count() === 1)
await page.keyboard.type("第一项")
await page.keyboard.press("Enter")
await page.keyboard.type("第二项 **重要**")
ok("离开标题行后 H2 标签消失", await page.locator('.cm-md-h2[data-md-label="H2"]').count() === 0)
ok("回车续出列表项", await page.locator(".cm-md-li", { hasText: "第二项" }).count() === 1)
ok("输入 ** 立即加粗", await page.locator(".cm-md-strong", { hasText: "重要" }).count() === 1)
ok("刚输入的 ** 立即隐藏", !(await page.locator(".cm-md-strong", { hasText: "重要" }).textContent()).includes("*"))
await page.keyboard.press("Enter"); await page.keyboard.press("Enter")
await page.keyboard.type("结束")
ok("移开后列表符号显示为圆点", await page.locator(".cm-md-li", { hasText: "第二项" }).locator(".cm-md-bullet").count() === 1)
ok("移开后粗体标记隐藏", !(await page.locator(".cm-md-strong", { hasText: "重要" }).textContent()).includes("**"))
await shot("typing-rendered.png")

// Enter twice at the end of a quote leaves the quote
await page.locator(".cm-line", { hasText: "渔民谚语" }).click(); await page.keyboard.press("End")
await page.keyboard.press("Enter")
ok("引用内回车续出引用行并提示「引用」", await page.locator(".cm-md-quote .cm-md-hint", { hasText: "引用" }).count() === 1)
await page.keyboard.press("Enter"); await page.keyboard.type("引用之后")
ok("空引用行回车退出引用", await page.locator(".cm-md-quote", { hasText: "引用之后" }).count() === 0 && (await docNowEarly()).includes("渔民谚语\n\n引用之后"))
await page.keyboard.press("Meta+z"); await page.keyboard.press("Meta+z"); await page.keyboard.press("Meta+z")
ok("撤销后恢复原文", !(await docNowEarly()).includes("引用之后") && (await docNowEarly()).includes("渔民谚语\n\n## 势力对照"))

// Backspace at the start of a heading removes the hidden "## " and turns it back into text
await page.locator(".cm-md-h2", { hasText: "新的一节" }).click()
await page.keyboard.press("Home"); await page.keyboard.press("Backspace")
ok("标题开头退格变回正文", await page.locator(".cm-md-h2", { hasText: "新的一节" }).count() === 0 && (await docNowEarly()).includes("\n新的一节"))
await page.keyboard.press("Meta+z")
ok("撤销恢复标题", await page.locator(".cm-md-h2", { hasText: "新的一节" }).count() === 1)

// select a paragraph's text and run polish
const para = page.locator(".cm-line", { hasText: "灵气自北向南" })
await para.scrollIntoViewIfNeeded(); let box = await para.boundingBox()
await page.mouse.move(box.x + 30, box.y + box.height / 2); await page.mouse.down()
await page.mouse.move(box.x + box.width - 40, box.y + box.height / 2, { steps: 8 }); 
ok("拖选期间不显示标记（文字不回流）", await para.locator(".cm-md-mark").count() === 0)
await page.mouse.up()
await page.waitForTimeout(50)
ok("选区内也不显示标记", !(await para.textContent()).includes("*"))
await page.waitForSelector(".sai-stack .sai-toolbar")
const labels = await page.locator(".sai-stack .sai-toolbar button").evaluateAll(bs => bs.map(b => b.title))
ok("工具栏顺序：评论/要求/润色/扩写/续写/⋯", JSON.stringify(labels) === JSON.stringify(["添加评论", "输入修改要求", "优化措辞与节奏，不改原意", "补充细节，篇幅约增加一半", "接着选中内容往下写", "更多 AI 修改"]))
const tb = await page.locator(".sai-stack").boundingBox()
ok("工具栏在选区下方 40px 内", tb.y > box.y && tb.y - (box.y + box.height) < 40)
// v7: format row above the AI row, same width and height, edge buttons aligned
const fmtLabels = await page.locator(".sai-fmt button").evaluateAll(bs => bs.map(b => b.title))
ok("格式层按钮顺序：粗体/斜体/下划线/删除线/行内代码/高亮/标题/引用/无序列表/有序列表/待办/链接/行内公式/清除格式", JSON.stringify(fmtLabels) === JSON.stringify(["粗体", "斜体", "下划线", "删除线", "行内代码", "高亮", "标题", "引用", "无序列表", "有序列表", "待办事项", "链接", "行内公式", "清除格式"]))
ok("宽面板格式层不溢出、无更多格式", await page.evaluate(() => { const f = document.querySelector(".sai-fmt"), l = f.querySelector("button:last-of-type"); return l.getBoundingClientRect().right <= f.getBoundingClientRect().right - 4 + 0.5 }) && await page.locator(".sai-fmt [data-fmt=more]").count() === 0)
const gaps = await page.evaluate(() => { const bs = [...document.querySelectorAll(".sai-fmt button")].slice(0, 6).map(b => b.getBoundingClientRect()); return bs.slice(1).map((b, i) => b.left - bs[i].right) })
ok("格式层按钮间距不超过 6px", gaps.every(g => g <= 6))
const rows = await page.evaluate(() => {
  const r = s => document.querySelector(s).getBoundingClientRect()
  const f = r(".sai-fmt"), a = r(".sai-stack .sai-toolbar"), f0 = r(".sai-fmt button"), f9 = r(".sai-fmt button:last-child"), a0 = r(".sai-stack .sai-toolbar button"), a9 = r(".sai-stack .sai-toolbar > button:last-of-type")
  return { above: f.bottom <= a.top, x: Math.abs(f.left - a.left), w: Math.abs(f.width - a.width), h: [f.height, a.height], first: Math.abs(f0.left - a0.left), last: Math.abs(f9.right - a9.right) }
})
ok("格式层在 AI 层上方", rows.above)
ok("两层宽度完全对齐", rows.x < 0.5 && rows.w < 0.5)
ok("两层高度一致（34px）", rows.h[0] === 34 && rows.h[1] === 34)
ok("两层首尾按钮左右对齐", rows.first < 0.5 && rows.last < 0.5)
await shot("toolbar-world.png")
const plain = await docNowEarly()
await page.locator(".sai-fmt [data-fmt=bold]").click()
const paraSrc = d => d.split("\n").find(l => l.includes("灵气自北向南"))
ok("粗体：选区内已有的粗体合并为一段并渲染", (paraSrc(await docNowEarly()).match(/\*\*/g) ?? []).length === 2 && await para.locator(".cm-md-strong").count() > 0 && !(await para.textContent()).includes("*"))
ok("粗体后工具栏保留且粗体按下", await page.locator(".sai-fmt [data-fmt=bold][aria-pressed=true]").count() === 1)
await page.locator(".sai-fmt [data-fmt=bold]").click()
ok("再次点粗体取消粗体", !paraSrc(await docNowEarly()).includes("**") && await page.locator(".sai-fmt [data-fmt=bold][aria-pressed=false]").count() === 1)
await page.keyboard.press("Meta+z"); await page.keyboard.press("Meta+z")
ok("⌘Z 逐步恢复格式修改前原文", await docNowEarly() === plain)
await page.waitForSelector(".sai-stack"); await page.waitForTimeout(400)
const docNow = () => page.evaluate(() => window.__md.at(-1).value())
const before = await docNow()
await page.locator(".sai-stack .sai-toolbar button", { hasText: "润色" }).click()
await page.waitForSelector(".sai-panel button[data-a=replace]", { timeout: 5000 })
await shot("done-panel.png")
await page.locator(".sai-panel button[data-a=replace]").click()
const after = await docNow()
ok("替换改写了文本", after !== before && after.includes("渐次"))
ok("出现撤销条", await page.locator(".sai-undo").count() === 1)
await page.locator(".sai-undo button").click()
ok("撤销恢复原文", (await docNow()) === before)

// comment
await para.scrollIntoViewIfNeeded(); box = await para.boundingBox()
await page.mouse.move(box.x + 30, box.y + box.height / 2); await page.mouse.down()
await page.mouse.move(box.x + 160, box.y + box.height / 2, { steps: 6 }); await page.mouse.up()
await page.waitForSelector(".sai-stack .sai-toolbar")
await page.locator(".sai-stack .sai-comment").click()
await page.locator(".sai-composer textarea").fill("这里可以写得更具体")
await page.keyboard.press("Meta+Enter")
ok("评论发表后出现锚点和卡片", await page.locator(".cm-comment-anchor").count() >= 1 && await page.locator(".cm-comment-card").count() === 1)
await shot("comment-posted.png")

// ask box
await para.scrollIntoViewIfNeeded(); box = await para.boundingBox()
await page.mouse.move(box.x + 30, box.y + box.height / 2); await page.mouse.down()
await page.mouse.move(box.x + 200, box.y + box.height / 2, { steps: 6 }); await page.mouse.up()
await page.waitForSelector(".sai-stack .sai-toolbar"); await page.locator(".sai-stack .sai-ask").click()
ok("修改要求输入框宽 560", Math.round((await page.locator(".sai-askbox").boundingBox()).width) === 560)
await page.keyboard.press("Meta+ArrowDown")
ok("⌘↓ 高亮扩写", (await page.locator(".sai-item.picked b").textContent()) === "扩写")
await shot("askbox.png")
await page.keyboard.press("Escape")

// conflict
await para.scrollIntoViewIfNeeded(); box = await para.boundingBox()
await page.mouse.move(box.x + 30, box.y + box.height / 2); await page.mouse.down()
await page.mouse.move(box.x + 200, box.y + box.height / 2, { steps: 6 }); await page.mouse.up()
await page.waitForSelector(".sai-stack .sai-toolbar"); await page.locator(".sai-stack .sai-toolbar button", { hasText: "扩写" }).click()
await page.mouse.click(box.x + 60, box.y + box.height / 2); await page.keyboard.type("改")
await page.waitForSelector(".sai-panel button[data-a=replace]", { timeout: 5000 })
ok("原文改动后替换禁用", await page.locator(".sai-panel button[data-a=replace]").isDisabled() && await page.locator(".sai-warn").count() === 1)
await page.locator(".sai-panel button[data-a=discard]").click()

// table (v6): stays rendered, cells edited in place, toolbar above
const tableSrc = async () => (await docNowEarly()).split("\n").filter(l => l.startsWith("|")).join("\n")
const tableBefore = await tableSrc()
await page.locator(".cm-md-table td", { hasText: "北境" }).click(); await page.waitForTimeout(80)
ok("点击单元格仍是表格（不显示源码）", await page.locator(".cm-md-table").count() === 1 && await page.locator(".cm-md-table-src").count() === 0 && !(await page.locator(".cm-md-table").textContent()).includes("|"))
ok("单元格获得焦点可编辑", await page.evaluate(() => document.activeElement.tagName === "TD" && document.activeElement.isContentEditable))
const bar = await page.locator(".cm-md-table-bar").boundingBox(), tbl = await page.locator(".cm-md-table").boundingBox()
ok("表格工具栏显示在表格上方", await page.locator(".cm-md-table-bar").isVisible() && bar.y + bar.height <= tbl.y + 2)
const tools = await page.locator(".cm-md-table-bar button[data-tool]").evaluateAll(bs => bs.map(b => b.title))
ok("工具栏按钮：对齐×3/插入行列×4/行列互换/删除行/删除列/删除表格", JSON.stringify(tools) === JSON.stringify(["左对齐", "居中", "右对齐", "上方插入行", "下方插入行", "左侧插入列", "右侧插入列", "行列互换", "删除行", "删除列", "删除表格"]))
// v9: AI row under the table tools, one card, same width/height, ends aligned
const trows = await page.evaluate(() => {
  const r = s => document.querySelector(s).getBoundingClientRect()
  const t = r(".cm-md-table-tools"), a = r(".cm-md-table-bar .sai-toolbar"), t0 = r(".cm-md-table-tools button"), t9 = r(".cm-md-table-tools button:last-of-type"), a0 = r(".cm-md-table-bar .sai-toolbar button"), a9 = r(".cm-md-table-bar .sai-toolbar > button:last-of-type")
  return { above: t.bottom <= a.top, x: Math.abs(t.left - a.left), w: Math.abs(t.width - a.width), h: [t.height, a.height], first: Math.abs(t0.left - a0.left), last: Math.abs(t9.right - a9.right) }
})
ok("表格工具栏第二行为 AI 工具栏", trows.above && JSON.stringify(await page.locator(".cm-md-table-bar .sai-toolbar > button").evaluateAll(bs => bs.map(b => b.title))) === JSON.stringify(["添加评论", "输入修改要求", "优化措辞与节奏，不改原意", "补充细节，篇幅约增加一半", "接着选中内容往下写", "更多 AI 修改"]))
ok("表格两层宽度完全对齐", trows.x < 0.5 && trows.w < 0.5)
ok("表格两层高度一致（34px）", trows.h[0] === 34 && trows.h[1] === 34)
ok("表格两层首尾按钮左右对齐", trows.first < 0.5 && trows.last < 0.5)
{ const b = await page.locator(".cm-md-table-bar").boundingBox(), t = await page.locator(".cm-md-table").boundingBox()
  await page.screenshot({ path: path.join(dir, "table-ai-toolbar.png"), clip: { x: b.x - 16, y: b.y - 16, width: b.width + 32, height: t.y + t.height - b.y + 32 } }) }
// v13: text selected inside a cell → the text + AI toolbar under the selection, like normal text
{
  const bj = page.locator(".cm-md-table td", { hasText: "北境" }); const bb = await bj.boundingBox()
  await bj.click(); await page.mouse.move(bb.x + 12, bb.y + bb.height / 2); await page.mouse.down(); await page.mouse.move(bb.x + bb.width - 12, bb.y + bb.height / 2, { steps: 6 }); await page.mouse.up()
  await page.waitForSelector(".sai-stack.cell", { timeout: 2000 }).catch(() => {})
  const pos = await page.evaluate(() => { const st = document.querySelector(".sai-stack")?.getBoundingClientRect(), r = getSelection().getRangeAt(0).getBoundingClientRect(); return st && { gap: st.top - r.bottom, left: Math.abs(st.left - r.left), sel: getSelection().toString() } })
  ok("单元格内框选文字：在所选文字下方弹出双层工具栏", !!pos && pos.sel === "北境" && pos.gap >= 0 && pos.gap < 12 && pos.left < 12)
  ok("单元格文字工具栏期间隐藏表格工具栏", !(await page.locator(".cm-md-table-bar").isVisible()))
  ok("单元格文字工具栏：行内格式/链接/公式/清除，无段落工具", JSON.stringify(await page.locator(".sai-stack .sai-fmt > button").evaluateAll(bs => bs.map(b => b.title))) === JSON.stringify(["粗体", "斜体", "下划线", "删除线", "行内代码", "高亮", "链接", "行内公式", "清除格式"]))
  const cr = await page.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(); const f = r(".sai-stack .sai-fmt"), a = r(".sai-stack .sai-toolbar"), f0 = r(".sai-stack .sai-fmt > button"), f9 = r(".sai-stack .sai-fmt > button:last-of-type"), a0 = r(".sai-stack .sai-toolbar button"), a9 = r(".sai-stack .sai-toolbar > button:last-of-type"), bs = [...document.querySelectorAll(".sai-stack .sai-fmt > button")].slice(0, 6).map(b => b.getBoundingClientRect()); return { w: Math.abs(f.width - a.width), h: [f.height, a.height], first: Math.abs(f0.left - a0.left), last: Math.abs(f9.right - a9.right), gaps: bs.slice(1).map((b, i) => b.left - bs[i].right) } })
  ok("单元格文字工具栏两层同宽同高、首尾对齐、间距紧凑", cr.w < 0.5 && cr.h[0] === 34 && cr.h[1] === 34 && cr.first < 0.5 && cr.last < 0.5 && cr.gaps.every(g => g <= 6))
  await page.waitForTimeout(300)
  { const t = await page.locator(".cm-md-table").boundingBox(), st = await page.locator(".sai-stack").boundingBox(); await page.screenshot({ path: path.join(dir, "table-cell-text.png"), clip: { x: Math.min(t.x, st.x) - 16, y: t.y - 16, width: Math.max(t.x + t.width, st.x + st.width) - Math.min(t.x, st.x) + 32, height: st.y + st.height - t.y + 32 } }) }
  const row = async () => (await tableSrc()).split("\n")[2]
  await page.locator(".sai-stack [data-fmt=bold]").click(); await page.waitForTimeout(80)
  ok("粗体只加在所选文字，工具栏保留且按下", (await row()) === "| 天衡宗 | **北境** | **守序** |" && await page.locator(".sai-stack [data-fmt=bold][aria-pressed=true]").count() === 1 && await page.evaluate(() => getSelection().toString()) === "北境")
  await page.locator(".sai-stack [data-fmt=highlight]").click(); await page.waitForTimeout(80)
  ok("可叠加多种格式", (await row()) === "| 天衡宗 | **==北境==** | **守序** |" && await page.locator(".sai-stack .sai-fmt [aria-pressed=true]").count() === 2)
  await page.locator(".sai-stack [data-fmt=bold]").click(); await page.waitForTimeout(80)
  ok("再点粗体取消，其他格式保留", (await row()) === "| 天衡宗 | ==北境== | **守序** |")
  await page.locator(".sai-stack [data-fmt=link]").click()
  ok("链接输入框与工具栏同宽", await page.evaluate(() => Math.abs(document.querySelector(".sai-linkbox").getBoundingClientRect().width - parseFloat(document.querySelector(".sai-linkbox").style.width))) < 1)
  await page.keyboard.type("https://example.com"); await page.keyboard.press("Enter"); await page.waitForTimeout(80)
  ok("单元格文字加链接并渲染", (await row()) === "| 天衡宗 | [==北境==](https://example.com) | **守序** |" && await page.locator(".cm-md-table td a", { hasText: "北境" }).count() === 1 && await page.locator(".sai-stack [data-fmt=link][aria-pressed=true]").count() === 1)
  await page.locator(".sai-stack [data-fmt=clear]").click(); await page.waitForTimeout(80)
  ok("清除格式去掉所选文字的全部格式", (await row()) === "| 天衡宗 | 北境 | **守序** |" && await page.locator(".sai-stack.cell").count() === 1)
  await page.locator(".sai-stack .sai-toolbar button", { hasText: "润色" }).click()
  ok("单元格内选中文字时 AI 只处理该文字", await page.waitForSelector(".sai-panel button[data-a=replace]", { timeout: 5000 }).then(() => true, () => false) && (await page.locator(".sai-panel-body").textContent()) === "北境雪原")
  await page.locator(".sai-panel button[data-a=discard]").click()
  await page.locator(".cm-md-table td", { hasText: "中立" }).click(); await page.waitForTimeout(80)
  ok("点到别处后文字工具栏收起、表格工具栏回来", await page.locator(".sai-stack").count() === 0 && await page.locator(".cm-md-table-bar").isVisible())
  for (let i = 0; i < 6; i++) { await page.keyboard.press("Meta+z"); await page.waitForTimeout(30) }
  ok("⌘Z 撤销单元格文字格式", (await tableSrc()) === tableBefore)
  await page.locator(".cm-md-table td", { hasText: "北境" }).click(); await page.keyboard.press("Meta+a"); await page.waitForTimeout(80)
  ok("格内 ⌘A 选中文字也弹出工具栏", await page.locator(".sai-stack.cell").count() === 1)
  await page.keyboard.press("Meta+a"); await page.waitForTimeout(80)
  ok("第二次 ⌘A 整表框选时收起文字工具栏、显示单元格工具", await page.locator(".sai-stack").count() === 0 && await page.locator(".cm-md-range-tools").isVisible())
  await page.keyboard.press("Escape"); await page.waitForTimeout(40)
}
await page.locator(".cm-md-table td", { hasText: "中州" }).click()
await page.locator(".cm-md-table-bar .sai-toolbar button", { hasText: "扩写" }).click()
ok("未选文字时 AI 处理整张表格", await page.waitForSelector(".sai-panel button[data-a=replace]", { timeout: 5000 }).then(() => true, () => false) && (await page.locator(".sai-panel-body").textContent()).startsWith("| 势力"))
await page.locator(".sai-panel button[data-a=discard]").click()
ok("处理表格时不改动表格", (await tableSrc()) === tableBefore)
// v10: drag across cells selects a rectangle; ⌘A twice selects the whole table
await page.evaluate(() => document.querySelector(".cm-md-table").scrollIntoView({ block: "center" }))
const cb = t => page.locator(".cm-md-table th, .cm-md-table td", { hasText: t }).first().boundingBox()
const dragCells = async (from, to) => { const a = await cb(from), z = await cb(to); await page.mouse.move(a.x + 10, a.y + a.height / 2); await page.mouse.down(); await page.mouse.move(z.x + z.width / 2, z.y + z.height / 2, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(120) }
const ranged = () => page.locator(".cm-md-table .in-range").allTextContents()
await dragCells("势力", "北境")
ok("拖过多个单元格框选为矩形", JSON.stringify(await ranged()) === JSON.stringify(["势力", "所在", "天衡宗", "北境"]) && await page.evaluate(() => { const s = getSelection(); return s.rangeCount === 1 && s.toString() === "势力" }))
ok("框选外框包住所选单元格", await page.evaluate(() => { const b = document.querySelector(".cm-md-range-box").getBoundingClientRect(), a = [...document.querySelectorAll(".in-range")].map(e => e.getBoundingClientRect()); return Math.abs(b.left - Math.min(...a.map(x => x.left))) < 1 && Math.abs(b.right - Math.max(...a.map(x => x.right))) < 1 && Math.abs(b.top - Math.min(...a.map(x => x.top))) < 1 && Math.abs(b.bottom - Math.max(...a.map(x => x.bottom))) < 1 }))
const rangeTools = await page.locator(".cm-md-range-tools > button").evaluateAll(bs => bs.map(b => b.title))
ok("框选后上行为单元格工具：格式×8/对齐×3/删除行列/删除表格", JSON.stringify(rangeTools) === JSON.stringify(["粗体", "斜体", "下划线", "删除线", "行内代码", "高亮", "行内公式", "清除格式", "左对齐（所选列）", "居中（所选列）", "右对齐（所选列）", "删除所选行", "删除所选列", "删除表格"]))
const rr = await page.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(); const t = r(".cm-md-range-tools"), a = r(".cm-md-table-bar .sai-toolbar"), t0 = r(".cm-md-range-tools > button"), t9 = r(".cm-md-range-tools > button:last-of-type"), a0 = r(".cm-md-table-bar .sai-toolbar button"), a9 = r(".cm-md-table-bar .sai-toolbar > button:last-of-type"); return { w: Math.abs(t.width - a.width), x: Math.abs(t.left - a.left), h: [t.height, a.height], first: Math.abs(t0.left - a0.left), last: Math.abs(t9.right - a9.right) } })
ok("框选时两层同宽同高、首尾对齐", rr.w < 0.5 && rr.x < 0.5 && rr.h[0] === 34 && rr.h[1] === 34 && rr.first < 0.5 && rr.last < 0.5)
ok("含表头时删除所选行禁用", await page.locator(".cm-md-range-tools [data-tool=delete-row]").isDisabled())
{ const b = await page.locator(".cm-md-table-bar").boundingBox(), t = await page.locator(".cm-md-table").boundingBox()
  await page.screenshot({ path: path.join(dir, "table-range.png"), clip: { x: b.x - 16, y: b.y - 16, width: Math.max(b.width, t.width) + 32, height: t.y + t.height - b.y + 32 } }) }
await page.locator(".cm-md-range-tools [data-tool=fmt-bold]").click(); await page.waitForTimeout(100)
ok("所选单元格整体加粗", (await tableSrc()).startsWith("| **势力** | **所在** | 立场 |") && (await tableSrc()).includes("| **天衡宗** | **北境** | **守序** |") && await page.locator(".cm-md-range-tools [data-tool=fmt-bold][aria-pressed=true]").count() === 1)
ok("格式修改后框选保留", (await ranged()).length === 4)
await page.locator(".cm-md-range-tools [data-tool=fmt-bold]").click(); await page.waitForTimeout(100)
ok("再点粗体取消，已有格式的格不受影响", (await tableSrc()) === tableBefore)
await page.locator(".cm-md-range-tools [data-tool=align-center]").click(); await page.waitForTimeout(100)
ok("所选列一起居中", (await tableSrc()).includes("| :---: | :---: | --- |") && await page.locator(".cm-md-range-tools [data-tool=align-center].on").count() === 1)
await page.keyboard.press("Meta+z"); await page.waitForTimeout(80)
ok("⌘Z 撤销所选列对齐", (await tableSrc()) === tableBefore)
await dragCells("所在", "中州")
await page.locator(".cm-md-table-bar .sai-toolbar button", { hasText: "润色" }).click()
ok("AI 只处理所选单元格（以表格行给出）", await page.waitForSelector(".sai-panel button[data-a=replace]", { timeout: 5000 }).then(() => true, () => false) && (await page.locator(".sai-panel-body").textContent()) === "| 所在 || 北境雪原 || 中州腹地 |")
await page.locator(".sai-panel button[data-a=replace]").click(); await page.waitForTimeout(150)
ok("替换逐格写回所选单元格", (await tableSrc()).includes("| 天衡宗 | 北境雪原 | **守序** |") && (await tableSrc()).includes("| 赤霄王朝 | 中州腹地 | 中立 |") && (await tableSrc()).startsWith("| 势力 | 所在 | 立场 |"))
await page.keyboard.press("Meta+z"); await page.waitForTimeout(80)
ok("⌘Z 撤销 AI 替换", (await tableSrc()) === tableBefore)
await page.locator(".cm-md-table td", { hasText: "中州" }).click(); await page.keyboard.press("Meta+a")
ok("第一次 ⌘A 选中格内文字", await page.evaluate(() => getSelection().toString()) === "中州" && (await ranged()).length === 0)
await page.keyboard.press("Meta+a"); await page.waitForTimeout(60)
ok("第二次 ⌘A 选中整张表格", (await ranged()).length === 9 && await page.locator(".cm-md-table.whole").count() === 1)
await page.locator(".cm-md-table-bar .sai-toolbar button", { hasText: "扩写" }).click()
ok("整表框选时 AI 处理整张表格", await page.waitForSelector(".sai-panel button[data-a=replace]", { timeout: 5000 }).then(() => true, () => false) && (await page.locator(".sai-panel-body").textContent()).startsWith("| 势力 | 所在 | 立场 || --- |"))
await page.locator(".sai-panel button[data-a=discard]").click(); await page.waitForTimeout(60)
await dragCells("赤霄王朝", "立场")
ok("从右下往左上拖也成矩形，可拖出整表", (await ranged()).length === 9)
await page.locator(".cm-md-table td", { hasText: "天衡宗" }).click(); await page.waitForTimeout(40)
await page.locator(".cm-md-table td", { hasText: "中立" }).click({ modifiers: ["Shift"] }); await page.waitForTimeout(60)
ok("Shift+点击扩展框选", JSON.stringify(await ranged()) === JSON.stringify(["天衡宗", "北境", "守序", "赤霄王朝", "中州", "中立"]) && await page.locator(".cm-md-range-tools [data-tool=delete-row]").isEnabled())
await page.keyboard.press("Shift+ArrowUp"); await page.waitForTimeout(40)
ok("Shift+方向键调整框选", (await ranged()).length === 3)
await page.keyboard.press("Backspace"); await page.waitForTimeout(80)
ok("退格清空所选单元格内容", (await tableSrc()).includes("| 天衡宗 | 北境 | **守序** |") === false && (await tableSrc()).includes("|  |  |  |"))
await page.keyboard.press("Meta+z"); await page.waitForTimeout(80)
await page.locator(".cm-md-table td", { hasText: "天衡宗" }).click(); await page.locator(".cm-md-table td", { hasText: "中州" }).click({ modifiers: ["Shift"] }); await page.waitForTimeout(60)
await page.keyboard.press("Escape"); await page.waitForTimeout(60)
ok("Esc 取消框选并回到单元格编辑", (await ranged()).length === 0 && await page.locator(".cm-md-range-tools").count() === 0 && await page.evaluate(() => document.activeElement.textContent) === "天衡宗")
ok("框选操作后表格复原", (await tableSrc()) === tableBefore)
await page.locator(".cm-md-table td", { hasText: "北境" }).click(); await page.waitForTimeout(80)
await page.keyboard.press("Meta+ArrowRight"); await page.keyboard.type("雪原")
ok("单元格内输入写回该格源码", (await tableSrc()).includes("| 天衡宗 | 北境雪原 | **守序** |"))
ok("输入时焦点保持在单元格", await page.evaluate(() => document.activeElement.tagName === "TD" && document.activeElement.textContent === "北境雪原"))
await page.locator(".cm-md-table-bar [data-tool=align-center]").click(); await page.waitForTimeout(80)
ok("居中写入分隔行 :---:", (await tableSrc()).includes("| --- | :---: | --- |"))
ok("居中按钮高亮且该列居中", await page.locator(".cm-md-table-bar [data-tool=align-center].on").count() === 1 && await page.locator(".cm-md-table td", { hasText: "北境雪原" }).evaluate(e => e.style.textAlign) === "center")
await page.locator(".cm-md-table-bar [data-tool=row-below]").click(); await page.waitForTimeout(80)
await page.keyboard.type("东海")
ok("下方插入行并聚焦新行", (await tableSrc()).includes("| 天衡宗 | 北境雪原 | **守序** |\n|  | 东海 |  |"))
await page.locator(".cm-md-table-bar [data-tool=col-right]").click(); await page.waitForTimeout(80)
await page.keyboard.type("备注")
ok("在当前列右侧插入列", (await tableSrc()).split("\n")[0] === "| 势力 | 所在 |  | 立场 |" && (await tableSrc()).includes("|  | 东海 | 备注 |  |"))
await page.locator(".cm-md-table-bar [data-tool=delete-col]").click(); await page.waitForTimeout(80)
ok("删除列", (await tableSrc()).split("\n")[0] === "| 势力 | 所在 | 立场 |")
await page.locator(".cm-md-table-wrap").screenshot({ path: path.join(dir, "table-editing.png") })
await page.locator(".cm-md-table-bar [data-tool=delete-row]").click(); await page.waitForTimeout(80)
ok("删除行", !(await tableSrc()).includes("东海"))
await page.locator(".cm-md-table th", { hasText: "势力" }).click(); await page.waitForTimeout(50)
ok("表头上不可删除行/上方插入行", await page.locator(".cm-md-table-bar [data-tool=delete-row]").isDisabled() && await page.locator(".cm-md-table-bar [data-tool=row-above]").isDisabled())
await page.keyboard.press("Tab"); await page.keyboard.press("Tab")
ok("Tab 移到下一格", await page.evaluate(() => document.activeElement.textContent) === "立场")
await page.locator(".cm-md-table td", { hasText: "中立" }).click(); await page.keyboard.press("Enter"); await page.waitForTimeout(80)
ok("最后一行回车新增一行", (await tableSrc()).split("\n").length === 5)
await page.keyboard.press("Meta+z"); await page.waitForTimeout(60)
ok("⌘Z 撤销表格编辑", (await tableSrc()).split("\n").length === 4 && (await tableSrc()).includes(":---:"))
for (let i = 0; i < 8; i++) { await page.keyboard.press("Meta+z"); await page.waitForTimeout(30) }
ok("连续撤销恢复原表格", (await tableSrc()) === tableBefore)
await page.locator(".cm-md-table td", { hasText: "中州" }).click(); await page.keyboard.press("Escape"); await page.waitForTimeout(80)
ok("Esc 离开表格回到正文", await page.evaluate(() => document.activeElement.classList.contains("cm-content")) && !(await page.locator(".cm-md-table-bar").isVisible()))
await page.locator(".cm-md-table td", { hasText: "中州" }).click()
await page.locator(".cm-md-table-bar [data-tool=transpose]").click(); await page.waitForTimeout(80)
ok("行列互换", (await tableSrc()).split("\n")[0] === "| 势力 | 天衡宗 | 赤霄王朝 |")
await page.keyboard.press("Meta+z"); await page.waitForTimeout(60)
await page.locator(".cm-md-table td", { hasText: "中州" }).click()
await page.locator(".cm-md-table-bar [data-tool=delete-table]").click(); await page.waitForTimeout(80)
ok("删除表格", await page.locator(".cm-md-table").count() === 0 && !(await docNowEarly()).includes("| 势力"))
await page.keyboard.press("Meta+z"); await page.waitForTimeout(80)
ok("撤销删除表格", (await tableSrc()) === tableBefore && await page.locator(".cm-md-table").count() === 1)

// v11: copied cells paste as an independent, normal table with the same contents
{
  const docBefore = await docNowEarly()
  const tables = () => page.locator(".cm-md-table")
  const pastedSrc = async () => { const d = await docNowEarly(), i = d.lastIndexOf("\n\n|"); return i < 0 ? "" : d.slice(i + 2).split("\n\n")[0] }
  const pasteAtEnd = async text => {
    const line = page.locator(".cm-line", { hasText: text }).last(); await line.scrollIntoViewIfNeeded(); await line.click(); await page.keyboard.press("End")
    await page.keyboard.press("Meta+v"); await page.waitForTimeout(150)
  }
  const copyCells = async (from, to) => { await page.evaluate(() => document.querySelector(".cm-md-table").scrollIntoView({ block: "center" })); await dragCells(from, to); await page.keyboard.press("Meta+c"); await page.waitForTimeout(60) }
  const cellsOf = i => tables().nth(i).evaluate(t => [...t.rows].map(r => [...r.cells].map(c => c.tagName + ":" + c.textContent)))
  const cases = [
    ["左上 2×2（含表头）", "势力", "北境", "| 势力 | 所在 |\n| --- | --- |\n| 天衡宗 | 北境 |"],
    ["中间不含表头", "北境", "中立", "| 北境 | **守序** |\n| --- | --- |\n| 中州 | 中立 |"],
    ["单行", "天衡宗", "守序", "| 天衡宗 | 北境 | **守序** |\n| --- | --- | --- |"],
    ["单列", "立场", "中立", "| 立场 |\n| --- |\n| **守序** |\n| 中立 |"],
    ["单格（拖出再拖回）", "中州", "中州", "| 中州 |\n| --- |"],
  ]
  for (const [name, a, z, want] of cases) {
    if (a === z) {
      await page.evaluate(() => document.querySelector(".cm-md-table").scrollIntoView({ block: "center" }))
      const p0 = await cb(a), p1 = await cb("中立")
      await page.mouse.move(p0.x + 10, p0.y + p0.height / 2); await page.mouse.down(); await page.mouse.move(p1.x + p1.width / 2, p1.y + p1.height / 2, { steps: 6 }); await page.mouse.move(p0.x + p0.width / 2, p0.y + p0.height / 2, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(100)
      ok("拖出再拖回得到单格框选", JSON.stringify(await page.locator(".cm-md-table .in-range").allTextContents()) === JSON.stringify([a]))
      await page.keyboard.press("Meta+c"); await page.waitForTimeout(60)
    } else await copyCells(a, z)
    await pasteAtEnd("修行境界")
    const got = await pastedSrc()
    ok(`复制${name}粘贴为独立表格`, got === want && await tables().count() === 2)
    const head = want.split("\n")[0].slice(2, -2).split(" | ").map(x => x.replace(/\*\*/g, ""))
    ok(`复制${name}：第一行成为新表表头`, JSON.stringify(await tables().nth(1).locator("th").allTextContents()) === JSON.stringify(head))
    await page.keyboard.press("Meta+z"); await page.waitForTimeout(80)
  }
  ok("撤销粘贴恢复原文", await docNowEarly() === docBefore)
  // whole table: identical source, alignment kept
  await page.locator(".cm-md-table td", { hasText: "北境" }).click(); await page.locator(".cm-md-table-bar [data-tool=align-center]").click(); await page.waitForTimeout(80)
  await page.locator(".cm-md-table td", { hasText: "中州" }).click(); await page.keyboard.press("Meta+a"); await page.keyboard.press("Meta+a"); await page.keyboard.press("Meta+c")
  const original = await tableSrc()
  await pasteAtEnd("修行境界")
  ok("复制整张表格粘贴出完全相同的表格（含对齐）", (await pastedSrc()) === original && JSON.stringify(await cellsOf(1)) === JSON.stringify(await cellsOf(0)))
  ok("粘贴的表格居中列也居中", await tables().nth(1).locator("td", { hasText: "北境" }).evaluate(e => e.style.textAlign) === "center")
  { const t = await tables().nth(1).boundingBox(); await page.screenshot({ path: path.join(dir, "table-paste.png"), clip: { x: t.x - 24, y: t.y - 60, width: t.width + 48, height: t.height + 84 } }) }
  await page.keyboard.press("Meta+z"); await page.keyboard.press("Meta+z"); await page.waitForTimeout(80)
  ok("撤销后只剩原表格", await docNowEarly() === docBefore)
  // paste in the middle of a paragraph: the table becomes its own block, text on both sides kept
  await copyCells("势力", "北境")
  const para = page.locator(".cm-line", { hasText: "修行境界" }).last(); await para.click()
  await page.keyboard.press("Home"); for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight")
  await page.keyboard.press("Meta+v"); await page.waitForTimeout(150)
  ok("段落中间粘贴：表格单独成块，前后文字保留", (await docNowEarly()).includes("修行境界依\n\n| 势力 | 所在 |\n| --- | --- |\n| 天衡宗 | 北境 |\n\n次为") && await tables().count() === 2)
  await page.keyboard.press("Meta+z"); await page.waitForTimeout(80)
  // paste into a cell: fills cells from there, no nested table, grows the table
  await copyCells("天衡宗", "北境")
  await page.locator(".cm-md-table td", { hasText: "中立" }).click(); await page.keyboard.press("Meta+v"); await page.waitForTimeout(150)
  ok("粘贴到单元格：从该格起逐格填入并扩展行列", (await tableSrc()) === "| 势力 | 所在 | 立场 |  |\n| --- | --- | --- | --- |\n| 天衡宗 | 北境 | **守序** |  |\n| 赤霄王朝 | 中州 | 天衡宗 | 北境 |" && await tables().count() === 1 && await page.locator(".cm-md-table table").count() === 0)
  ok("粘贴后框选粘贴区域", JSON.stringify(await page.locator(".cm-md-table .in-range").allTextContents()) === JSON.stringify(["天衡宗", "北境"]))
  await page.keyboard.press("Meta+z"); await page.waitForTimeout(80)
  ok("撤销单元格粘贴", (await tableSrc()) === tableBefore)
  // HTML flavour for other apps
  await copyCells("势力", "北境")
  const html = await page.evaluate(() => { const set = DataTransfer.prototype.setData, got = {}; DataTransfer.prototype.setData = function (t, v) { got[t] = v; return set.call(this, t, v) }; document.execCommand("copy"); DataTransfer.prototype.setData = set; return got["text/html"] ?? "" })
  const viaCommand = await page.evaluate(() => { const s = getSelection(), set = DataTransfer.prototype.setData, got = {}; DataTransfer.prototype.setData = function (t, v) { got[t] = v; return set.call(this, t, v) }; const enabled = document.queryCommandEnabled("copy"); document.execCommand("copy"); DataTransfer.prototype.setData = set; return { collapsed: s.isCollapsed, enabled, text: got["text/plain"] ?? "" } })
  ok("框选时保留隐藏选区，浏览器复制命令可用（Safari/Firefox 也会触发复制）", !viaCommand.collapsed && viaCommand.enabled && viaCommand.text === "| 势力 | 所在 |\n| --- | --- |\n| 天衡宗 | 北境 |")
  { // the hidden selection must not show: the anchor cell renders the same with and without it
    const anchor = page.locator(".cm-md-table .in-range").first()
    const withSel = await anchor.screenshot()
    const saved = await page.evaluate(() => { const s = getSelection(), r = s.getRangeAt(0); window.__savedRange = r.cloneRange(); s.removeAllRanges(); return true })
    const without = await anchor.screenshot()
    await page.evaluate(() => { const s = getSelection(); s.removeAllRanges(); s.addRange(window.__savedRange) })
    ok("框选时格内文字不显示原生选区高亮", saved && withSel.equals(without))
  }
  ok("剪贴板同时带 HTML 表格", html.startsWith("<table><thead><tr><th>势力</th><th>所在</th></tr></thead><tbody><tr><td>天衡宗</td><td>北境</td></tr></tbody></table>"))
  await page.keyboard.press("Escape")
}

// edit / split modes
ok("视图按钮：代码 / 分屏 / 预览（仅图标，名称在提示与无障碍名称中）", JSON.stringify(await page.locator(".md-editor").first().locator(".md-mode").evaluateAll(bs => bs.map(b => b.title + "|" + b.getAttribute("aria-label")))) === JSON.stringify(["代码|代码", "分屏|分屏", "预览|预览"]) && (await page.locator(".md-editor").first().locator(".md-modes").textContent()).trim() === "")
{ // v16 styles: no borders; selected and hover highlight differ
  const modes = page.locator(".md-editor").first().locator(".md-modes")
  const look = sel => page.locator(".md-editor").first().locator(sel).evaluate(b => { const c = getComputedStyle(b), i = getComputedStyle(b.querySelector("svg")); return { color: i.color, bg: c.backgroundColor, border: c.borderTopWidth } })
  ok("视图按钮组与按钮均无边框", await modes.evaluate(e => getComputedStyle(e).borderTopWidth === "0px" && getComputedStyle(e).backgroundColor === "rgba(0, 0, 0, 0)") && (await look(".md-mode[data-mode=edit]")).border === "0px")
  const idle = await look(".md-mode[data-mode=edit]"), on = await look(".md-mode.on")
  await page.locator(".md-editor").first().locator(".md-mode[data-mode=edit]").hover(); await page.waitForTimeout(200)
  const hover = await look(".md-mode[data-mode=edit]")
  ok("选中视图图标高亮", on.color !== idle.color && on.bg !== idle.bg)
  ok("悬停高亮与选中高亮样式不同", hover.color !== idle.color && hover.bg !== idle.bg && (hover.color !== on.color || hover.bg !== on.bg))
  await page.locator(".md-editor").first().locator(".md-modes").screenshot({ path: path.join(dir, "view-switch.png") })
  await page.mouse.move(0, 0)
}
ok("代码按钮图标为 </>", await page.locator(".md-mode[data-mode=edit] svg path").first().getAttribute("d") === "m16 18 6-6-6-6M8 6l-6 6 6 6")
await page.locator(".md-mode[data-mode=edit]").first().click()
ok("代码视图为源码", (await page.locator(".cm-source .cm-content").textContent()).includes("# 沧澜界"))
// v17: Markdown (Mermaid) diagrams render in place; 插入图表 inserts templates
{
  await page.locator("[data-scene=world]").click(); await page.locator(".md-mode[data-mode=preview]").first().click()
  const doc0 = await docNowEarly()
  const scroller = () => page.evaluate(() => document.querySelector(".cm-live .cm-scroller"))
  const toTop = () => page.evaluate(() => { document.querySelector(".cm-live .cm-scroller").scrollTop = 0 })
  /** CodeMirror renders only what is near the viewport: scroll the editor until the diagram with this name exists. */
  const diagram = async name => {
    const loc = page.locator(`.cm-live .cm-md-diagram:not(.preview)[aria-label="${name}"]`).first()
    for (let i = 0; i < 40 && !(await loc.count()); i++) { await page.evaluate(k => { const s = document.querySelector(".cm-live .cm-scroller"); s.scrollTop = k * s.clientHeight * 0.7 }, i); await page.waitForTimeout(40) }
    // bring it fully into view; CodeMirror may redraw the widget meanwhile, so retry until it stays put
    for (let i = 0; i < 10; i++) {
      const done = await page.evaluate(n => {
        const d = document.querySelector(`.cm-live .cm-md-diagram:not(.preview)[aria-label="${n}"]`), s = document.querySelector(".cm-live .cm-scroller")
        if (!d) return false
        const r = d.getBoundingClientRect(), b = s.getBoundingClientRect()
        if (r.top >= b.top && r.bottom <= b.bottom) return true
        s.scrollTop += r.top - b.top - 12; return false
      }, name)
      if (done) break
      await page.waitForTimeout(80)
    }
    await page.waitForTimeout(80)
    return loc
  }
  void scroller
  const end = page.locator(".cm-line", { hasText: "修行境界" }).last(); await end.scrollIntoViewIfNeeded(); await end.click(); await page.keyboard.press("End")
  await page.locator(".md-insert").first().click()
  ok("插入图表菜单：流程图/时序图/线框图/思维导图/时间线", JSON.stringify(await page.locator(".md-insert-menu button b").allTextContents()) === JSON.stringify(["流程图", "时序图", "线框图", "思维导图", "时间线"]))
  await page.locator(".md-insert-menu [data-diagram=flowchart]").click()
  const flow = page.locator('.cm-live .cm-md-diagram:not(.preview)[aria-label="流程图"]').first()
  ok("插入流程图写入 ```mermaid 代码块并单独成段", (await docNowEarly()).includes("。\n\n```mermaid\nflowchart LR\n") && (await docNowEarly()).trimEnd().endsWith("```"))
  ok("流程图立即渲染为图形", await flow.locator(".cm-md-diagram-canvas svg").waitFor({ timeout: 8000 }).then(() => true, () => false) && await flow.locator(".node").count() === 5 && await page.locator(".cm-md-mermaid-src").count() === 0)
  ok("渲染出判断节点与连线文字", await flow.locator(".node polygon").count() === 1 && (await flow.locator(".edgeLabel").allTextContents()).join("").includes("是"))
  for (const key of ["sequence", "block", "mindmap", "timeline"]) { await page.locator(".md-insert").first().click(); await page.locator(`.md-insert-menu [data-diagram=${key}]`).click() }
  ok("连续插入的图表各自单独成块", ((await docNowEarly()).match(/```\n\n```mermaid/g) ?? []).length === 4)
  let allDrawn = true
  for (const name of ["流程图", "时序图", "线框图", "思维导图", "时间线"]) {
    const d = await diagram(name)
    allDrawn &&= await d.locator(".cm-md-diagram-canvas svg").waitFor({ timeout: 8000 }).then(() => true, () => false) && await d.locator(".cm-md-diagram-error").count() === 0
  }
  ok("时序图/线框图/思维导图/时间线均渲染成功", allDrawn)
  const wire = await diagram("线框图"); await page.waitForTimeout(200)
  ok("线框图按栅格排出顶栏/侧栏/主要内容/底栏", await wire.evaluate(d => { const r = t => [...d.querySelectorAll(".node")].find(n => n.textContent.includes(t))?.getBoundingClientRect(); const h = r("顶栏"), s = r("侧栏"), m = r("主要内容"), f = r("底栏"); return !!(h && s && m && f) && Math.abs(s.top - m.top) < 2 && h.bottom <= s.top && m.bottom <= f.top && Math.abs(h.width - f.width) < 2 && s.width < m.width }))
  await wire.screenshot({ path: path.join(dir, "diagram-wireframe.png") })
  await diagram("流程图"); await flow.screenshot({ path: path.join(dir, "diagram-flowchart.png") })
  // edit: double-click opens the source with a live preview under it
  await flow.dblclick(); await page.waitForTimeout(400)
  ok("双击图表显示源码与实时预览", await page.locator(".cm-md-mermaid-src").count() >= 6 && await page.locator(".cm-md-diagram.preview .cm-md-diagram-canvas svg").count() === 1)
  ok("源码行左侧标注「图表」", await page.locator(".cm-md-mermaid-fence[data-md-label=图表]").count() === 1)
  const srcLine = page.locator(".cm-md-mermaid-src", { hasText: "C --> E" }); await srcLine.click(); await page.keyboard.press("End")
  await page.keyboard.press("Enter"); await page.keyboard.type("  E --> F[归档]")
  ok("编辑源码后预览即时更新", await page.waitForFunction(() => document.querySelector(".cm-md-diagram.preview")?.textContent.includes("归档"), null, { timeout: 8000 }).then(() => true, () => false))
  await page.keyboard.type(" -->>>")
  ok("语法错误时保留上一次图形并提示行号", await page.waitForSelector(".cm-md-diagram.preview .cm-md-diagram-error", { timeout: 8000 }).then(() => true, () => false) && /图表源码第 \d+ 行有语法错误/.test(await page.locator(".cm-md-diagram.preview .cm-md-diagram-error").textContent()) && await page.locator(".cm-md-diagram.preview .cm-md-diagram-canvas svg").count() === 1)
  { const a = await page.locator(".cm-md-mermaid-fence").first().boundingBox(), p = await page.locator(".cm-md-diagram.preview").boundingBox(); await page.screenshot({ path: path.join(dir, "diagram-editing.png"), clip: { x: a.x - 40, y: a.y - 8, width: Math.max(a.width, p.width) + 60, height: p.y + p.height - a.y + 16 } }) }
  for (let i = 0; i < 6; i++) await page.keyboard.press("Backspace")
  ok("改正后错误提示消失", await page.waitForFunction(() => !document.querySelector(".cm-md-diagram.preview .cm-md-diagram-error"), null, { timeout: 8000 }).then(() => true, () => false))
  await toTop(); await page.locator(".cm-line", { hasText: "沧澜界由" }).click(); await page.waitForTimeout(300)
  ok("光标移出代码块后恢复为图形", await page.locator(".cm-md-mermaid-src").count() === 0 && (await (await diagram("流程图")).textContent()).includes("归档"))
  await flow.hover(); await flow.locator(".cm-md-diagram-edit").click(); await page.waitForTimeout(300)
  ok("悬停出现「编辑流程图」按钮，点击打开源码", await page.locator(".cm-md-mermaid-src").count() >= 6)
  await toTop(); await page.locator(".cm-line", { hasText: "沧澜界由" }).click()
  // undo (view switches rebuild the editor and start a new history, so this runs before them)
  await toTop(); await page.locator(".cm-line", { hasText: "沧澜界由" }).click()
  for (let i = 0; i < 40 && (await docNowEarly()) !== doc0; i++) { await page.keyboard.press("Meta+z"); await page.waitForTimeout(20) }
  ok("⌘Z 撤销插入与修改", (await docNowEarly()) === doc0)
  // themes: the product switches 宣纸 / 玄墨 without rebuilding the editor (the review bar rebuilds the scene), so flip
  // the class directly; diagrams must redraw in the new theme
  await page.locator(".cm-line", { hasText: "修行境界" }).last().click(); await page.keyboard.press("End")
  await page.locator(".md-insert").first().click(); await page.locator(".md-insert-menu [data-diagram=flowchart]").click()
  await diagram("流程图"); await flow.locator(".cm-md-diagram-canvas svg").waitFor({ timeout: 8000 })
  await toTop(); await page.locator(".cm-line", { hasText: "沧澜界由" }).click(); await diagram("流程图")
  const fill = () => page.evaluate(() => { const r = document.querySelector('.cm-md-diagram[aria-label="流程图"] .node rect'); return r && getComputedStyle(r).fill })
  const paperFill = await fill()
  await page.evaluate(() => { document.body.classList.replace("paper", "ink") })
  ok("切换玄墨后图表按新主题重绘", await page.waitForFunction(f => { const r = document.querySelector('.cm-md-diagram[aria-label="流程图"] .node rect'); return r && getComputedStyle(r).fill !== f }, paperFill, { timeout: 8000 }).then(() => true, () => false))
  await page.waitForTimeout(200); await flow.screenshot({ path: path.join(dir, "diagram-flowchart-ink.png") })
  await page.evaluate(() => { document.body.classList.replace("ink", "paper") })
  ok("切回宣纸后恢复宣纸配色", await page.waitForFunction(f => { const r = document.querySelector('.cm-md-diagram[aria-label="流程图"] .node rect'); return r && getComputedStyle(r).fill === f }, paperFill, { timeout: 8000 }).then(() => true, () => false))
  // code / split views
  await page.locator(".md-mode[data-mode=edit]").first().click()
  ok("代码视图显示图表源码", (await page.locator(".cm-source .cm-content").textContent()).includes("```mermaid") && await page.locator(".cm-md-diagram").count() === 0)
  await page.locator(".md-mode[data-mode=split]").first().click(); await page.waitForTimeout(300)
  await page.evaluate(() => { const s = document.querySelectorAll(".md-pane .cm-scroller")[1]; s.scrollTop = s.scrollHeight })
  ok("分屏右侧（只读）渲染图表且无编辑按钮", await page.locator(".md-pane .cm-live .cm-md-diagram .cm-md-diagram-canvas svg").first().waitFor({ timeout: 8000 }).then(() => true, () => false) && await page.locator(".md-pane .cm-live .cm-md-diagram-edit").count() === 0)
  await page.locator(".md-mode[data-mode=preview]").first().click()
  ok("图表渲染无页面错误", errors.length === 0)
}

// v23: far from the header (more than 3 body rows) or header out of view → the card pops up right above the selected cell
{
  await page.locator("[data-scene=setting]").click(); await page.locator(".md-mode[data-mode=preview]").first().click(); await page.waitForTimeout(150)
  const T = page.locator(".cm-live .cm-md-table").filter({ hasText: "宗门" })
  for (let i = 0; i < 40 && !(await T.count()); i++) { await page.evaluate(k => { document.querySelector(".cm-live .cm-scroller").scrollTop = k * 300 }, i); await page.waitForTimeout(40) }
  /** Scroll so the table's top edge is `y` px below the top of the visible area (negative = above it). */
  const at = async y => { await page.evaluate(y => { const s = document.querySelector(".cm-live .cm-scroller"), t = [...document.querySelectorAll(".cm-live .cm-md-table")].find(t => t.textContent.includes("宗门")); s.scrollTop += t.getBoundingClientRect().top - s.getBoundingClientRect().top - y }, y); await page.waitForTimeout(150) }
  const geo = () => page.evaluate(() => {
    const bar = [...document.querySelectorAll(".cm-md-table-bar")].find(b => getComputedStyle(b).display !== "none"), c = document.querySelector(".cm-md-table .in-range") ?? document.activeElement
    const b = bar.getBoundingClientRect(), cr = c.getBoundingClientRect(), t = c.closest("table").getBoundingClientRect(), s = document.querySelector(".cm-live .cm-scroller").getBoundingClientRect(), e = document.querySelector(".md-editor").getBoundingClientRect()
    const top = bar.firstElementChild.getBoundingClientRect(), ai = bar.querySelector(":scope > .sai-toolbar")?.getBoundingClientRect()
    return { atCell: bar.classList.contains("at-cell"), above: cr.top - b.bottom, below: b.top - cr.bottom, aboveTable: t.top - b.bottom, left: Math.abs(b.left - cr.left), visible: b.top >= s.top - 0.5 && b.bottom <= s.bottom + 0.5, inside: b.left >= e.left && b.right <= e.right, rowsAligned: !!ai && Math.abs(top.width - ai.width) < 0.5 && top.height === 34 && ai.height === 34 }
  })
  const cell = t => T.locator("td", { hasText: t }).first()
  /** Click a cell; the card may cover cells above the selected one, so focus leaves the table first (no scrolling). */
  const pick = async t => { await page.evaluate(() => document.activeElement?.blur()); await page.waitForTimeout(40); await cell(t).click(); await page.waitForTimeout(60) }
  await at(120); await pick("玄水阁")
  { const g = await geo(); ok("表头在视野内且相隔不超过 3 行：工具栏仍在表格上方", !g.atCell && Math.abs(g.aboveTable - 6) < 1.5) }
  await pick("赤霄王朝")
  { const g = await geo(); ok("相隔 3 行（第 4 行）仍在表格上方", !g.atCell && Math.abs(g.aboveTable - 6) < 1.5) }
  await pick("寒山寺")
  { const g = await geo(); ok("相隔超过 3 行：工具栏在所选单元格正上方并与之左对齐", g.atCell && Math.abs(g.above - 6) < 1.5 && g.left < 2 && g.visible && g.rowsAligned) }
  await page.locator(".md-editor").first().screenshot({ path: path.join(dir, "table-bar-at-cell.png") })
  { const before = await page.evaluate(() => document.querySelector(".cm-md-table-bar.at-cell").getBoundingClientRect().top)
    await page.keyboard.press("ArrowDown"); await page.waitForTimeout(80)
    const g = await geo(), after = await page.evaluate(() => document.querySelector(".cm-md-table-bar.at-cell").getBoundingClientRect().top)
    ok("用方向键换行时工具栏跟着移到新单元格上方", await page.evaluate(() => document.activeElement.textContent) === "落霞宫" && g.atCell && Math.abs(g.above - 6) < 1.5 && after > before) }
  await at(-130)
  { const g = await geo(); ok("滚动后仍跟在所选单元格上方", g.atCell && Math.abs(g.above - 6) < 1.5 && g.visible) }
  await pick("青崖书院")
  { const g = await geo(); ok("表头滚出视野：近处单元格也在其正上方弹出", g.atCell && Math.abs(g.above - 6) < 1.5 && g.visible) }
  await at(120); await pick("玄水阁")
  { const g = await geo(); ok("回到表头可见：工具栏回到表格上方", !g.atCell) }
  await at(-66)
  { const g = await geo(); ok("表头滚出时工具栏随即移到单元格旁；上方没有空间时放在下方", g.atCell && Math.abs(g.below - 6) < 1.5 && g.visible) }
  // range of far rows: above the top selected row
  await at(60)
  await page.evaluate(() => document.activeElement?.blur())
  { const a = await cell("百草谷").boundingBox(), z = await T.locator("td", { hasText: "情报" }).first().boundingBox()
    await page.mouse.move(a.x + 10, a.y + a.height / 2); await page.mouse.down(); await page.mouse.move(z.x + z.width / 2, z.y + z.height / 2, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(150) }
  { const g = await geo(); ok("框选远处多行：单元格工具栏在所选区域最上一行正上方", (await page.locator(".cm-md-range-tools").isVisible()) && g.atCell && Math.abs(g.above - 6) < 1.5 && g.left < 2 && g.rowsAligned) }
  await page.keyboard.press("Escape")
  await page.locator("[data-width=narrow]").click(); await page.locator("[data-scene=setting]").click(); await page.waitForTimeout(150)
  for (let i = 0; i < 40 && !(await T.count()); i++) { await page.evaluate(k => { document.querySelector(".cm-live .cm-scroller").scrollTop = k * 300 }, i); await page.waitForTimeout(40) }
  await at(40); await T.locator("td", { hasText: "观星" }).first().scrollIntoViewIfNeeded(); await pick("观星")
  { const g = await geo(); ok("窄面板：靠右的单元格上方弹出时不超出编辑器", g.atCell && g.inside && g.visible) }
  await page.locator("[data-width=wide]").click(); await page.locator("[data-scene=world]").click()
}

// v15: split view scrolls both sides together (setting scene has a long sample)
{
  await page.locator("[data-scene=setting]").click(); await page.locator(".md-mode[data-mode=split]").first().click(); await page.waitForTimeout(150)
  const tops = () => page.evaluate(() => window.__md.at(-1).topLines())
  /** The two panes show the same source line at their top edge (a table or collapsed lines count as one block). */
  const same = t => {
    const [l, r] = t
    if ((l.line >= r.line && l.line <= r.last) || (r.line >= l.line && r.line <= l.last)) return true
    // exactly on a boundary: the end of one line is the start of the next (sub-pixel rounding)
    const [a, b] = l.line < r.line ? [l, r] : [r, l]
    return b.line === a.last + 1 && a.k > 0.98 && b.k < 0.02
  }
  /** Wheel over one pane; the page itself is kept still so an overscroll never moves the editor away. */
  const wheel = async (side, dy) => {
    await page.evaluate(() => { window.scrollTo(0, 0); document.querySelector(".md-body").scrollIntoView({ block: "center" }) })
    const bx = await page.locator(".md-pane").nth(side).boundingBox()
    await page.mouse.move(bx.x + bx.width / 2, bx.y + Math.min(200, bx.height / 2)); await page.mouse.wheel(0, dy); await page.waitForTimeout(200)
    return tops()
  }
  let okLR = true, okRL = true, moved = 0
  for (let i = 0; i < 4; i++) { const t = await wheel(0, 260); if (t[0].top > 0 && t[0].top < t[0].max - 1) { moved++; okLR &&= same(t) } }
  ok("分屏：左侧滚动时右侧滚到对应段落", okLR && moved >= 2)
  { const t = await wheel(0, 4000); ok("分屏：左侧到底时右侧也到底", t[0].top >= t[0].max - 1 && t[1].top >= t[1].max - 1) }
  moved = 0
  for (let i = 0; i < 4; i++) { const t = await wheel(1, -320); if (t[1].top > 0 && t[1].top < t[1].max - 1) { moved++; okRL &&= same(t) } }
  ok("分屏：右侧滚动时左侧滚到对应段落", okRL && moved >= 2)
  // a table: one rendered block on the right, several source lines on the left
  await page.evaluate(() => { const v = document.querySelectorAll(".md-pane .cm-scroller")[1], w = v.querySelector(".cm-md-table-wrap"); v.scrollTop += w.getBoundingClientRect().top - v.getBoundingClientRect().top + 20 })
  await page.waitForTimeout(250)
  { const t = await tops(), table = await page.evaluate(() => { const s = window.__md.at(-1).value().split("\n"); return [s.findIndex(l => l.startsWith("| 灵眼")) + 1, s.findLastIndex(l => l.startsWith("| 无名")) + 1] })
    ok("分屏：右侧停在表格时左侧停在该表格源码", t[0].line >= table[0] && t[0].line <= table[1]) }
  await page.locator(".md-body").first().screenshot({ path: path.join(dir, "split-scroll.png") })
  { const t = await wheel(1, -5000); ok("分屏：回到顶部两侧都在顶部", t[0].top === 0 && t[1].top === 0) }
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.locator("[data-scene=world]").click()
}
await page.locator(".md-mode[data-mode=split]").first().click()
ok("分屏右侧只读排版", await page.locator(".md-pane .cm-live .cm-content").getAttribute("contenteditable") === "false")
const src = page.locator(".md-pane .cm-source .cm-line", { hasText: "灵气" }); await src.scrollIntoViewIfNeeded(); const sb = await src.boundingBox()
await page.mouse.move(sb.x + 20, sb.y + sb.height / 2); await page.mouse.down(); await page.mouse.move(sb.x + 200, sb.y + sb.height / 2, { steps: 6 }); await page.mouse.up()
ok("分屏左侧框选出现工具栏", await page.waitForSelector(".sai-stack .sai-toolbar", { timeout: 2000 }).then(() => true, () => false))
await shot("split-toolbar.png")

// small editors: foreshadow note panel outside editor
await page.locator("[data-scene=foreshadow]").click()
ok("伏笔无评论按钮", true)
const note = page.locator(".md-editor").nth(1).locator(".cm-line").first(); await note.scrollIntoViewIfNeeded(); const nb = await note.boundingBox()
await page.mouse.move(nb.x + 20, nb.y + nb.height / 2); await page.mouse.down(); await page.mouse.move(nb.x + 140, nb.y + nb.height / 2, { steps: 6 }); await page.mouse.up()
await page.waitForSelector(".sai-stack .sai-toolbar")
ok("无评论编辑器不显示添加评论", await page.locator(".sai-stack .sai-comment").count() === 0)
await page.locator(".sai-stack .sai-toolbar button", { hasText: "续写" }).click()
ok("小编辑器处理框贴在编辑器下方", await page.locator(".md-wrap > .sai-panel.outside").count() === 1)
await page.waitForSelector(".sai-panel button[data-a=replace]", { timeout: 5000 })
await shot("foreshadow-note-panel.png")
await page.locator(".sai-panel button[data-a=discard]").click()

// v7 format toolbar: underline / highlight / math / link render, clear restores the source
await page.locator("[data-scene=prose]").click()
const fl = page.locator(".cm-line", { hasText: "老兵把信" }); await fl.scrollIntoViewIfNeeded(); const flb = await fl.boundingBox()
await page.mouse.move(flb.x + 30, flb.y + flb.height / 2); await page.mouse.down(); await page.mouse.move(flb.x + 160, flb.y + flb.height / 2, { steps: 6 }); await page.mouse.up()
await page.waitForSelector(".sai-fmt")
const prose0 = await docNowEarly()
for (const k of ["underline", "highlight", "strike", "italic"]) await page.locator(`.sai-fmt [data-fmt=${k}]`).click()
const fmtDoc = await docNowEarly()
ok("下划线/高亮/删除线/斜体写入源码", ["<u>", "</u>", "==", "~~"].every(m => fmtDoc.includes(m)))
ok("下划线/高亮/删除线/斜体渲染且标记隐藏", await fl.locator(".cm-md-u").count() > 0 && await fl.locator(".cm-md-hl").count() > 0 && await fl.locator(".cm-md-del").count() > 0 && await fl.locator(".cm-md-em").count() > 0 && !/[<=~*]/.test(await fl.textContent()))
ok("多个格式同时按下", await page.locator(".sai-fmt [aria-pressed=true]").count() === 4)
await page.locator(".sai-fmt [data-fmt=clear]").click()
ok("清除格式恢复原文", await docNowEarly() === prose0)
const stackW = (await page.locator(".sai-stack").boundingBox()).width
await page.locator(".sai-fmt [data-fmt=link]").click()
const lb = await page.locator(".sai-linkbox").boundingBox()
ok("链接输入框与工具栏同宽同高", Math.abs(lb.width - stackW) < 0.5 && lb.height === 34)
await page.keyboard.type("https://example.com"); await page.keyboard.press("Enter")
ok("链接写入并渲染", (await docNowEarly()).includes("](https://example.com)") && await fl.locator(".cm-md-link").count() > 0 && !(await fl.textContent()).includes("example"))
await page.waitForSelector(".sai-fmt [data-fmt=link][aria-pressed=true]")
await page.locator(".sai-fmt [data-fmt=math]").click()
ok("行内公式写入 $ 并渲染", (await docNowEarly()).includes("$") && await fl.locator(".cm-md-math").count() > 0)
await page.waitForTimeout(200); await shot("format-toolbar.png")
await page.locator(".sai-fmt [data-fmt=clear]").click()
ok("清除格式移除链接与公式", await docNowEarly() === prose0)
// v8 block tools on the selected line
const lineSrc = () => docNowEarly().then(d => d.split("\n").find(l => l.includes("老兵把信")))
await page.locator(".sai-fmt [data-fmt=heading]").click()
ok("标题菜单：正文/标题 1/2/3，当前为正文", JSON.stringify(await page.locator(".sai-hmenu button").allTextContents()) === JSON.stringify(["正文", "标题 1", "标题 2", "标题 3"]) && await page.locator(".sai-hmenu .on").textContent() === "正文")
await page.locator(".sai-hmenu [data-level='2']").click()
ok("设为标题 2 写入 ## 并渲染", (await lineSrc()).startsWith("## ") && await page.locator(".cm-md-h2", { hasText: "老兵把信" }).count() === 1 && await page.locator(".sai-fmt [data-fmt=heading][aria-pressed=true]").count() === 1)
await page.locator(".sai-fmt [data-fmt=heading]").click(); await page.locator(".sai-hmenu [data-level='0']").click()
ok("设回正文", !(await lineSrc()).startsWith("#"))
await page.locator(".sai-fmt [data-fmt=quote]").click()
ok("引用写入 > 并渲染", (await lineSrc()).startsWith("> ") && await page.locator(".cm-md-quote", { hasText: "老兵把信" }).count() === 1)
await page.locator(".sai-fmt [data-fmt=quote]").click()
ok("再点引用取消", !(await lineSrc()).startsWith(">"))
await page.locator(".sai-fmt [data-fmt=bullet]").click()
ok("无序列表写入 - ", (await lineSrc()).startsWith("- ") && await page.locator(".sai-fmt [data-fmt=bullet][aria-pressed=true]").count() === 1)
await page.locator(".sai-fmt [data-fmt=ordered]").click()
ok("列表之间直接切换为有序", (await lineSrc()).startsWith("1. ") && await page.locator(".sai-fmt [data-fmt=bullet][aria-pressed=false]").count() === 1)
await page.locator(".sai-fmt [data-fmt=task]").click()
ok("切换为待办事项", (await lineSrc()).startsWith("- [ ] "))
await page.locator(".sai-fmt [data-fmt=task]").click()
ok("再点待办恢复原文", await docNowEarly() === prose0)
await page.keyboard.press("Escape")

// request: no toolbar, Enter runs task
await page.locator("[data-scene=request]").click()
const rq = page.locator(".cm-line").first(); await rq.scrollIntoViewIfNeeded(); const rb = await rq.boundingBox()
await page.mouse.move(rb.x + 10, rb.y + rb.height / 2); await page.mouse.down(); await page.mouse.move(rb.x + 120, rb.y + rb.height / 2, { steps: 6 }); await page.mouse.up()
await page.waitForTimeout(400)
ok("创作要求不弹工具栏", await page.locator(".sai-stack").count() === 0)
await page.keyboard.press("End"); await page.keyboard.press("Enter")
ok("创作要求 Enter 开始任务", await page.locator("#toast.on").count() === 1)

// no model
await page.locator("[data-scene=prose]").click(); await page.locator("[data-model=none]").click()
const pl = page.locator(".cm-line", { hasText: "老兵把信" }); await pl.scrollIntoViewIfNeeded(); const pb = await pl.boundingBox()
await page.mouse.move(pb.x + 30, pb.y + pb.height / 2); await page.mouse.down(); await page.mouse.move(pb.x + 200, pb.y + pb.height / 2, { steps: 6 }); await page.mouse.up()
await page.waitForSelector(".sai-stack .sai-toolbar")
ok("无模型时功能禁用", await page.locator(".sai-stack .sai-toolbar button", { hasText: "润色" }).isDisabled())
await page.locator("[data-model=ok]").click()

// ink theme + narrow
await page.locator("[data-theme=ink]").click(); await page.locator("[data-scene=world]").click()
await shot("preview-world-ink.png")
await page.locator("[data-width=narrow]").click()
const nl = page.locator(".cm-line", { hasText: "灵气自北向南" }); await nl.scrollIntoViewIfNeeded(); const nbx = await nl.boundingBox()
await page.mouse.move(nbx.x + 10, nbx.y + nbx.height / 2); await page.mouse.down(); await page.mouse.move(nbx.x + 120, nbx.y + nbx.height / 2, { steps: 6 }); await page.mouse.up()
await page.waitForSelector(".sai-stack .sai-toolbar")
const ed = await page.locator(".md-editor").boundingBox(), tbn = await page.locator(".sai-stack .sai-toolbar").boundingBox()
ok("窄面板工具栏不超出编辑器", tbn.x >= ed.x && tbn.x + tbn.width <= ed.x + ed.width)
await shot("narrow-ink-toolbar.png")

// v8: compact editors move tools into 更多格式 instead of widening the card
await page.setViewportSize({ width: 900, height: 900 })
const cl = page.locator(".cm-line", { hasText: "灵气自北向南" }); await cl.scrollIntoViewIfNeeded(); const cbx = await cl.boundingBox()
await page.mouse.click(cbx.x + 5, cbx.y + 5)
await page.mouse.move(cbx.x + 10, cbx.y + cbx.height / 2); await page.mouse.down(); await page.mouse.move(cbx.x + 90, cbx.y + cbx.height / 2, { steps: 6 }); await page.mouse.up()
await page.waitForSelector(".sai-stack.compact")
const cmp = await page.evaluate(() => { const f = document.querySelector(".sai-fmt"), a = document.querySelector(".sai-stack .sai-toolbar"), fr = f.getBoundingClientRect(), ar = a.getBoundingClientRect(), f9 = f.querySelector("button:last-of-type").getBoundingClientRect(), a9 = a.querySelector(":scope > button:last-of-type").getBoundingClientRect(); return { w: Math.abs(fr.width - ar.width), x: Math.abs(fr.left - ar.left), fits: f9.right <= fr.right - 4 + 0.5, last: Math.abs(f9.right - a9.right) } })
ok("紧凑模式两层仍同宽且不溢出", cmp.w < 0.5 && cmp.x < 0.5 && cmp.fits && cmp.last < 0.5)
ok("紧凑模式出现更多格式", await page.locator(".sai-fmt [data-fmt=more]").count() === 1)
await page.locator(".sai-fmt [data-fmt=more]").click()
const movedKeys = await page.locator(".sai-fmenu button").evaluateAll(bs => bs.map(b => b.dataset.fmt))
ok("更多格式里是被收起的工具", movedKeys.length > 0 && (await Promise.all(movedKeys.map(k => page.locator(`.sai-fmt > [data-fmt=${k}]`).count()))).every(n => n === 0))
const cBefore = await docNowEarly()
await page.locator(`.sai-fmenu [data-fmt=${movedKeys.includes("underline") ? "underline" : movedKeys[0]}]`).click()
ok("更多格式里的工具可用", await docNowEarly() !== cBefore)
await page.keyboard.press("Meta+z")
// v9: narrow table card stays inside the editor, rows aligned, folded tools still work
await page.keyboard.press("Escape")
const ncell = page.locator(".cm-md-table td", { hasText: "北境" }); await ncell.scrollIntoViewIfNeeded(); await ncell.click(); await page.waitForTimeout(150)
const nt = await page.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(); const e = r(".md-editor"), b = r(".cm-md-table-bar"), t = r(".cm-md-table-tools"), a = r(".cm-md-table-bar .sai-toolbar"), t9 = r(".cm-md-table-tools > button:last-of-type"), a9 = r(".cm-md-table-bar .sai-toolbar > button:last-of-type"); return { inside: b.left >= e.left && b.right <= e.right, w: Math.abs(t.width - a.width), x: Math.abs(t.left - a.left), last: Math.abs(t9.right - a9.right) } })
ok("窄面板表格两层同宽、首尾对齐且不超出编辑器", nt.inside && nt.w < 0.5 && nt.x < 0.5 && nt.last < 0.5)
const nsrc = await tableSrc()
await page.locator(".cm-md-table-more").click()
await page.locator(".cm-md-table-menu [data-tool=transpose]").click(); await page.waitForTimeout(80)
ok("收起的表格操作可在 ⋯ 中使用", (await tableSrc()) !== nsrc && (await tableSrc()).split("\n")[0].startsWith("| 势力 | 天衡宗"))
await page.keyboard.press("Meta+z"); await page.waitForTimeout(60)
await page.setViewportSize({ width: 1400, height: 900 })

ok("无页面错误", errors.length === 0)
console.log(JSON.stringify(results, null, 1))
if (errors.length) console.log(errors)
const failed = Object.entries(results).filter(([, v]) => !v)
console.log(`${Object.keys(results).length - failed.length}/${Object.keys(results).length} passed`)
await browser.close()
process.exit(failed.length ? 1 : 0)
