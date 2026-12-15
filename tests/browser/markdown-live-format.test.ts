import test from "node:test"
import assert from "node:assert/strict"
import { bundle, clickAt, HARNESS, scenario, useBrowser, type Ctx } from "../helpers/markdown-live-fixture"
import { AI_PAGE, card, clickCard, clickMenuItem, command, doc, drag, until } from "../helpers/markdown-live-ai"

// docs/630 test cases §3.4 (WB-60–WB-73, phase 7): the two-row format + AI card of the live preview (WYS-06/07/08,
// design v7/v8). Real MarkdownEditor (live, ai) + Monaco + DesktopCommandController in Chromium; local API and the
// Electron bridge stubbed. Browser-simulation evidence only.
const built = bundle("markdown-live-format", HARNESS + AI_PAGE)
useBrowser()

const AI = { ai: { novelId: "novel-1", kind: "world" } }
const BODY = "# 标题\n\n第一段前文**粗体**与普通文字混排。\n\n第二段戊己庚辛文字。\n\n第三段末尾文字。"
const harness = (p: Record<string, unknown>) => `window.f.harness(${JSON.stringify({ width: 900, height: 600, live: AI, value: BODY, ...p })})`
const at = (text: string, needle: string) => text.indexOf(needle)
const FMT = ["粗体", "斜体", "下划线", "删除线", "行内代码", "高亮", "标题", "引用", "无序列表", "有序列表", "待办事项", "链接", "行内公式", "清除格式"]
const AI_ROW = ["输入修改要求", "润色", "扩写", "续写", "更多 AI 修改"]
const lineBottom = (ctx: Ctx, pos: number) => ctx.ev<number>(`f.lv().coordsAtPos(${pos},-1).bottom`)
const cmdZ = (ctx: Ctx) => ctx.key("z", ["Meta"])

test("WB-60: 拖选、双击、键盘停 300 ms 都在选区下方弹出两层卡片；按钮顺序；「添加评论」仅有评论目标时显示", () => scenario(built, { mount: harness({}) }, async ctx => {
  const a = at(BODY, "戊己庚辛")
  await drag(ctx, a, a + 4)
  const c = (await card(ctx))!
  const bottom = await lineBottom(ctx, a + 4)
  assert.ok(c.box.top > bottom && c.box.top - bottom <= 40, `below the selection within 40 px (${c.box.top} vs ${bottom})`)
  assert.deepEqual(c.fmt!.labels, FMT)
  assert.deepEqual(c.ai.labels, AI_ROW, "no 添加评论 without a comment target")
  assert.equal(await ctx.ev("document.querySelectorAll('.selection-ai-card .selection-ai-sep').length>0&&!document.querySelector('.selection-ai-card .selection-ai-comment')"), true)
  // Double-click a word (a click on text above the card closes it first).
  await clickAt(ctx.page, at(BODY, "第一段") + 1)
  await until(ctx, "!f.card()", "card closed by the click")
  const p = await ctx.ev<{ x: number; y: number }>(`(()=>{const r=f.lv().coordsAtPos(${at(BODY, "末尾") + 1});return {x:r.left+1,y:(r.top+r.bottom)/2}})()`)
  await ctx.page.mouse.dblclick(p.x, p.y)
  await until(ctx, "!!f.card()&&f.sel().to>f.sel().from", "card after a double-click")
  // Keyboard: Shift+→ three times, the card appears after the selection has been still for 300 ms.
  await clickAt(ctx.page, at(BODY, "第一段") + 3)
  await until(ctx, "!f.card()", "closed")
  for (let i = 0; i < 3; i++) await ctx.key("ArrowRight", ["Shift"])
  await ctx.page.waitForTimeout(120)
  assert.equal(await card(ctx), null, "not before 300 ms")
  await until(ctx, "!!f.card()", "card after 300 ms of keyboard idle", 2000)
  // The hidden ** is one atomic step for the caret (WYS-02).
  assert.equal((await ctx.ev<{ text: string }>("f.sel()")).text, "前文**")
}))

test("WB-60b: 有评论目标时下层首个按钮为「添加评论」，点击打开评论 Composer", () => scenario(built, { mount: harness({ commentsTarget: { novelId: "novel-1", targetType: "WORLD", targetId: "w1" } }) }, async ctx => {
  const a = at(BODY, "戊己庚辛")
  await drag(ctx, a, a + 4)
  assert.deepEqual((await card(ctx))!.ai.labels, ["添加评论", ...AI_ROW])
  await clickCard(ctx, "添加评论")
  await until(ctx, "!!document.querySelector('.cm-live-comment[data-comment-key=\"composer\"] textarea')&&!f.card()", "composer opened, card closed")
  // While the composer is open (a press outside it closes it, CommentComposer), a selection made without a press —
  // the publisher's 300 ms keyboard path — shows no card: the live bridge's composer state reaches the layer.
  const b = at(BODY, "第一段")
  await ctx.ev(`(f.lv().dispatch({selection:{anchor:${b},head:${b + 3}}}),f.lv().contentDOM.dispatchEvent(new KeyboardEvent('keyup',{key:'ArrowRight',shiftKey:true,bubbles:true})),true)`)
  await ctx.page.waitForTimeout(450)
  assert.equal(await ctx.ev("!!document.querySelector('.cm-live-comment[data-comment-key=\"composer\"] textarea')"), true, "composer still open")
  assert.equal(await card(ctx), null, "no card while the composer is open")
}))

test("WB-61: 两层同宽、同高 34 px、首尾按钮对齐；上层按钮间距 ≤ 6 px；宽面板不收纳", () => scenario(built, { mount: harness({}) }, async ctx => {
  const a = at(BODY, "戊己庚辛")
  await drag(ctx, a, a + 4)
  const c = (await card(ctx))!, f = c.fmt!
  assert.ok(Math.abs(f.box.width - c.ai.box.width) <= 1, `same width ${f.box.width} / ${c.ai.box.width}`)
  assert.ok(Math.abs(f.box.height - 34) <= 0.5 && Math.abs(c.ai.box.height - 34) <= 0.5, "34 px rows")
  assert.ok(Math.abs(f.first.left - c.ai.first.left) <= 1.5, `first buttons aligned ${f.first.left} / ${c.ai.first.left}`)
  assert.ok(Math.abs(f.last.right - c.ai.last.right) <= 1.5, `last buttons aligned ${f.last.right} / ${c.ai.last.right}`)
  assert.ok(Math.max(...f.gaps) <= 6, `gaps ${f.gaps.join(",")}`)
  assert.ok(!f.labels.includes("更多格式"), "nothing folded on a wide editor")
  assert.ok(c.ai.box.width >= 400, `card width ${c.ai.box.width}`)
}))

test("WB-62: 粗体（选区内已有粗体片段）合并为一段；卡片保留、按下、选区不变；再点取消；⌘Z 逐步恢复", () => scenario(built, { mount: harness({}) }, async ctx => {
  const a = at(BODY, "前文"), b = at(BODY, "与普通") + 3
  await drag(ctx, a, b)
  await clickCard(ctx, "粗体")
  let d = await doc(ctx)
  assert.ok(d.includes("第一段**前文粗体与普通**文字"), d)
  assert.equal(d.split("**").length - 1, 2, "one bold span")
  let c = (await card(ctx))!
  assert.ok(c.fmt!.pressed.includes("bold"), "bold pressed")
  assert.equal((await ctx.ev<{ text: string }>("f.sel()")).text.replace(/\*/g, ""), "前文粗体与普通", "selection still on the text")
  assert.equal(await ctx.ev("document.activeElement?.classList.contains('cm-content')"), true, "focus stays in the text")
  await clickCard(ctx, "粗体")
  d = await doc(ctx)
  assert.ok(d.includes("第一段前文粗体与普通文字"), d)
  c = (await card(ctx))!
  assert.ok(!c.fmt!.pressed.includes("bold"))
  await cmdZ(ctx)
  assert.ok((await doc(ctx)).includes("**前文粗体与普通**"), "first undo: back to bold")
  await cmdZ(ctx)
  assert.equal(await doc(ctx), BODY, "second undo: the original")
}))

test("WB-63: 下划线/高亮/删除线/斜体叠加：标记写入且隐藏、多个按下；清除格式恢复原文", () => scenario(built, { mount: harness({}) }, async ctx => {
  const a = at(BODY, "戊己庚辛")
  await drag(ctx, a, a + 4)
  for (const name of ["下划线", "高亮", "删除线", "斜体"]) await clickCard(ctx, name)
  const d = await doc(ctx)
  for (const m of ["<u>", "==", "~~"]) assert.ok(d.includes(m), `${m} in ${d}`)
  const pressed = (await card(ctx))!.fmt!.pressed
  for (const k of ["underline", "highlight", "strike", "italic"]) assert.ok(pressed.includes(k), `${k} pressed (${pressed})`)
  const line = await ctx.ev<string>(`(()=>{const v=f.lv();return v.domAtPos(v.state.doc.lineAt(${a}).from).node.parentElement.closest('.cm-line').textContent})()`)
  assert.equal(line, "第二段戊己庚辛文字。", "markup hidden")
  await clickCard(ctx, "清除格式")
  assert.equal(await doc(ctx), BODY)
  assert.deepEqual((await card(ctx))!.fmt!.pressed, [])
  // Bold then strike, strike then bold next to CJK text (code review phase 7 must-fix 3): both stay pressed and rendered.
  for (const [x, y] of [["粗体", "删除线"], ["删除线", "粗体"]]) {
    await clickCard(ctx, x); await clickCard(ctx, y)
    const p2 = (await card(ctx))!.fmt!.pressed
    assert.ok(p2.includes("bold") && p2.includes("strike"), `${x} + ${y}: ${p2} (${await doc(ctx)})`)
    const rendered = await ctx.ev<{ bold: boolean; strike: boolean }>(`(()=>{const el=[...f.lv().contentDOM.querySelectorAll('.cm-line')].find(l=>l.textContent.includes('戊己庚辛'));const t=[...el.querySelectorAll('*')].filter(e=>e.textContent.includes('戊己庚辛'));return {bold:t.some(e=>parseInt(getComputedStyle(e).fontWeight)>=600),strike:t.some(e=>getComputedStyle(e).textDecorationLine.includes('line-through'))}})()`)
    assert.deepEqual(rendered, { bold: true, strike: true }, `${x} + ${y} rendered`)
    await clickCard(ctx, "清除格式")
    assert.equal(await doc(ctx), BODY)
  }
}))

test("WB-64: 链接：同宽地址行；Enter 写入并按下；已有链接显示原地址与「移除链接」；Esc 回到卡片", () => scenario(built, { mount: harness({}) }, async ctx => {
  const a = at(BODY, "末尾")
  await drag(ctx, a, a + 2)
  const width = (await card(ctx))!.box.width
  await clickCard(ctx, "链接")
  const row = await ctx.ev<{ width: number; height: number; focused: boolean }>("(()=>{const r=document.querySelector('.selection-ai-linkbox').getBoundingClientRect();return {width:r.width,height:r.height,focused:document.activeElement?.getAttribute('aria-label')==='链接地址'}})()")
  assert.ok(Math.abs(row.width - width) <= 1, `same width ${row.width} / ${width}`)
  assert.ok(Math.abs(row.height - 34) <= 1.5, `row height ${row.height}`)
  assert.equal(row.focused, true)
  assert.equal(await card(ctx), null, "the address row replaces the card")
  await ctx.insert("https://example.com")
  await ctx.key("Enter")
  await until(ctx, "!!f.card()", "card back")
  assert.ok((await doc(ctx)).includes("第三段[末尾](https://example.com)文字。"))
  assert.ok((await card(ctx))!.fmt!.pressed.includes("link"))
  await clickCard(ctx, "链接")
  assert.equal(await ctx.ev("document.querySelector('.selection-ai-linkbox input').value"), "https://example.com")
  assert.equal(await ctx.ev("[...document.querySelectorAll('.selection-ai-linkbox button')].some(b=>b.textContent.trim()==='移除链接')"), true)
  await ctx.key("Escape")
  await until(ctx, "!document.querySelector('.selection-ai-linkbox')&&!!f.card()", "Esc: back to the card")
  await clickCard(ctx, "链接")
  await clickCard(ctx, "移除链接")
  await until(ctx, "!!f.card()", "card back")
  assert.equal(await doc(ctx), BODY)
}))

test("WB-65: 行内公式写入 $ 并渲染；清除格式同时移除链接与公式", () => scenario(built, { mount: harness({ value: "公式 x^2 与链接文字后文。" }) }, async ctx => {
  const text = "公式 x^2 与链接文字后文。"
  await drag(ctx, at(text, "x^2"), at(text, "x^2") + 3)
  await clickCard(ctx, "行内公式")
  assert.equal(await doc(ctx), "公式 $x^2$ 与链接文字后文。")
  assert.ok((await card(ctx))!.fmt!.pressed.includes("math"))
  await clickAt(ctx.page, (await doc(ctx)).length)
  await until(ctx, "!!document.querySelector('.cm-content .katex')", "formula rendered")
  const t2 = await doc(ctx)
  await drag(ctx, at(t2, "链接"), at(t2, "链接") + 4)
  await clickCard(ctx, "链接"); await ctx.insert("https://a.example"); await ctx.key("Enter")
  await until(ctx, "!!f.card()", "card")
  const t3 = await doc(ctx)
  assert.equal(t3, "公式 $x^2$ 与[链接文字](https://a.example)后文。")
  await drag(ctx, 0, t3.length)
  await clickCard(ctx, "清除格式")
  assert.equal(await doc(ctx), "公式 x^2 与链接文字后文。")
}))

test("WB-66: 标题菜单「正文 / 标题 1 / 标题 2 / 标题 3」，当前项高亮；设为标题 2 并渲染、按下；设回正文", () => scenario(built, { mount: harness({}) }, async ctx => {
  const a = at(BODY, "第二段")
  await drag(ctx, a, a + 6)
  await clickCard(ctx, "标题")
  const items = await ctx.ev<{ text: string; selected: boolean }[]>("[...document.querySelectorAll('[data-testid=\"selection-ai-heading-menu\"] [role=\"menuitem\"]')].map(b=>({text:b.querySelector('.ui-menu-text').textContent.trim(),selected:b.getAttribute('data-selected')==='true'&&b.getAttribute('aria-checked')==='true'}))")
  assert.deepEqual(items.map(i => i.text), ["正文", "标题 1", "标题 2", "标题 3"])
  assert.deepEqual(items.filter(i => i.selected).map(i => i.text), ["正文"])
  const menu = await ctx.ev<{ role: string | null; menu: boolean }>("(()=>{const m=document.querySelector('[data-testid=\"selection-ai-heading-menu\"]');return {role:m?.getAttribute('role')??null,menu:m?.getAttribute('data-menu-surface')==='true'}})()")
  assert.deepEqual(menu, { role: "menu", menu: true })
  await clickMenuItem(ctx, "标题 2")
  assert.ok((await doc(ctx)).includes("\n## 第二段戊己庚辛文字。"))
  assert.equal(await ctx.ev("!!document.querySelector('.cm-content .cm-md-h2')||[...document.querySelectorAll('.cm-content .cm-line')].some(l=>l.textContent==='第二段戊己庚辛文字。'&&parseFloat(getComputedStyle(l).fontSize)>18)"), true, "rendered as a heading")
  assert.ok((await card(ctx))!.fmt!.pressed.includes("heading"))
  await clickCard(ctx, "标题")
  assert.deepEqual((await ctx.ev<string[]>("[...document.querySelectorAll('[data-testid=\"selection-ai-heading-menu\"] [role=\"menuitem\"][data-selected=\"true\"] .ui-menu-text')].map(b=>b.textContent.trim())")), ["标题 2"])
  await clickMenuItem(ctx, "正文")
  assert.equal(await doc(ctx), BODY)
}))

// The heading tool's chevron used to share the class name of the processing panel's blinking stream cursor
// (.selection-ai-caret: primary background + selection-ai-blink), so the arrow blinked forever.
test("WB-66b: 标题工具的向下箭头是静态图标：无闪烁动画、无主色底", () => scenario(built, { mount: harness({}) }, async ctx => {
  const a = at(BODY, "戊己庚辛")
  await drag(ctx, a, a + 4)
  const caret = await ctx.ev<{ cls: string; animation: string; background: string; w: string; h: string; paths: number } | null>("(()=>{const c=document.querySelector('.selection-ai-card .selection-ai-hcaret');if(!c)return null;const s=getComputedStyle(c);return {cls:c.getAttribute('class'),animation:s.animationName,background:s.backgroundColor,w:s.width,h:s.height,paths:c.querySelectorAll('path').length}})()")
  assert.ok(caret, "标题工具的箭头存在")
  assert.equal(caret!.animation, "none", "不闪烁")
  assert.equal(caret!.background, "rgba(0, 0, 0, 0)", "无底色")
  assert.equal(caret!.paths, 1, "一条静态下箭头路径")
  assert.equal(await ctx.ev("!!document.querySelector('.selection-ai-card .selection-ai-caret')"), false, "卡片里没有流式光标类")
}))

// The heading menu used to hang off the format row's left edge (left: 4px), far from the 标题 tool it belongs to.
test("WB-66c: 标题菜单对齐「标题」工具：左缘对齐、位于工具下方、不超出格式行右缘", () => scenario(built, { mount: harness({}) }, async ctx => {
  const a = at(BODY, "戊己庚辛")
  await drag(ctx, a, a + 4)
  await clickCard(ctx, "标题")
  const g = await ctx.ev<{ btn: number; btnRight: number; btnBottom: number; menu: number; menuRight: number; menuTop: number; rowRight: number }>("(()=>{const b=document.querySelector('.selection-ai-card [data-fmt=\"heading\"]').getBoundingClientRect(),m=document.querySelector('[data-testid=\"selection-ai-heading-menu\"]').getBoundingClientRect(),r=document.querySelector('.selection-ai-card .selection-ai-fmt').getBoundingClientRect();return {btn:b.left,btnRight:b.right,btnBottom:b.bottom,menu:m.left,menuRight:m.right,menuTop:m.top,rowRight:r.right}})()")
  assert.ok(Math.abs(g.btn - g.menu) <= 1 || Math.abs(g.btnRight - g.menuRight) <= 1, "菜单与工具对齐（左缘或右缘）(" + g.btn + " / " + g.menu + ")")
  assert.ok(g.menuTop >= g.btnBottom, "菜单在工具下方")
  assert.ok(g.menuRight <= g.rowRight + 0.5, "菜单不超出格式行右缘 (" + g.menuRight + " / " + g.rowRight + ")")
}))

test("WB-67: 引用、无序、有序、待办：每个非空行生效；再点取消；三种列表直接互切", () => scenario(built, { mount: harness({ value: "甲行文字\n乙行文字\n\n丙段" }) }, async ctx => {
  await drag(ctx, 0, 9)
  await clickCard(ctx, "引用")
  assert.equal(await doc(ctx), "> 甲行文字\n> 乙行文字\n\n丙段")
  await clickCard(ctx, "引用")
  assert.equal(await doc(ctx), "甲行文字\n乙行文字\n\n丙段")
  await clickCard(ctx, "无序列表")
  assert.equal(await doc(ctx), "- 甲行文字\n- 乙行文字\n\n丙段")
  await clickCard(ctx, "有序列表")
  assert.equal(await doc(ctx), "1. 甲行文字\n2. 乙行文字\n\n丙段", "bullet → ordered")
  await clickCard(ctx, "待办事项")
  assert.equal(await doc(ctx), "- [ ] 甲行文字\n- [ ] 乙行文字\n\n丙段", "ordered → task")
  assert.ok((await card(ctx))!.fmt!.pressed.includes("task"))
  await clickCard(ctx, "待办事项")
  assert.equal(await doc(ctx), "甲行文字\n乙行文字\n\n丙段")
}))

// WB-68 (compact editors fold tools into 更多格式) is superseded by docs/641: the card keeps one width and shows every
// tool. Its replacement is tests/browser/selection-toolbar-width.test.ts (STW-B01–B04, B10–B14).

test("WB-69: 代码视图（Monaco）框选：同样两层卡片，按钮结果与预览中相同", () => scenario(built, { mount: harness({ defaultMode: "edit" }), ready: "!!window.f.monaco()&&!!document.querySelector('.monaco-editor .view-lines')" }, async ctx => {
  const a = at(BODY, "戊己庚辛")
  await ctx.ev(`(()=>{const e=f.monaco(),m=e.getModel(),p=m.getPositionAt(${a}),q=m.getPositionAt(${a + 4});e.focus();e.setSelection({startLineNumber:p.lineNumber,startColumn:p.column,endLineNumber:q.lineNumber,endColumn:q.column});return true})()`)
  await until(ctx, "!!f.card()", "card on a Monaco selection")
  const c = (await card(ctx))!
  assert.deepEqual(c.fmt!.labels, FMT)
  await clickCard(ctx, "高亮")
  assert.equal(await ctx.ev("f.monaco().getModel().getValue()"), BODY.replace("戊己庚辛", "==戊己庚辛=="))
  await until(ctx, "f.card()?.fmt?.pressed.includes('highlight')", "pressed after the edit")
  await clickCard(ctx, "高亮")
  assert.equal(await ctx.ev("f.monaco().getModel().getValue()"), BODY)
  await clickCard(ctx, "无序列表")
  assert.equal(await ctx.ev("f.monaco().getModel().getValue()"), BODY.replace("\n第二段", "\n- 第二段"))
  // ⌘B in the code view is Monaco's own md.bold action (markdown-actions.ts, unchanged): on the content of an existing
  // bold span it wraps again, where the card's toggle (formats.ts) would remove the bold.
  const b = at(BODY, "粗体")
  await ctx.ev(`(()=>{const e=f.monaco(),m=e.getModel(),p=m.getPositionAt(${b}),q=m.getPositionAt(${b + 2});e.focus();e.setSelection({startLineNumber:p.lineNumber,startColumn:p.column,endLineNumber:q.lineNumber,endColumn:q.column});return true})()`)
  await ctx.key("b", ["Meta"])
  assert.ok((await ctx.ev<string>("f.monaco().getModel().getValue()")).includes("前文****粗体****与"), "Monaco's md.bold wrapped again")
}))

test("WB-70: 分屏右侧（只读）框选只有 AI 层", () => scenario(built, { mount: harness({ defaultMode: "split" }), ready: "!!window.f.monaco()&&!!document.querySelector('.cm-editor')" }, async ctx => {
  const a = at(BODY, "戊己庚辛")
  await drag(ctx, a, a + 4)
  const c = (await card(ctx))!
  assert.equal(c.fmt, null, "no format row")
  assert.deepEqual(c.ai.labels, AI_ROW)
}))

test("WB-70b: 带评论目标时分屏右侧（只读）框选：「添加评论」不可点（只读视图不能新建评论）", () => scenario(built, { mount: harness({ defaultMode: "split", commentsTarget: { novelId: "novel-1", targetType: "WORLD", targetId: "w1" } }), ready: "!!window.f.monaco()&&!!document.querySelector('.cm-editor')" }, async ctx => {
  const a = at(BODY, "戊己庚辛")
  await drag(ctx, a, a + 4)
  const c = (await card(ctx))!
  assert.equal(c.fmt, null)
  const btn = await ctx.ev<{ present: boolean; disabled: boolean }>("(()=>{const b=document.querySelector('.selection-ai-toolbar .selection-ai-comment');return {present:!!b,disabled:!!b?.disabled}})()")
  assert.ok(!btn.present || btn.disabled, `添加评论 is not clickable (${JSON.stringify(btn)})`)
}))

test("WB-71: 只读编辑器、无 live.ai（创作要求）框选不弹卡片", async () => {
  for (const p of [{ readOnly: true }, { live: {} }]) {
    await scenario(built, { mount: harness(p) }, async ctx => {
      const a = at(BODY, "戊己庚辛")
      await drag(ctx, a, a + 4, { card: false })
      await ctx.page.waitForTimeout(450)
      assert.equal(await card(ctx), null, JSON.stringify(p))
      assert.equal(await ctx.ev("f.requests.filter(r=>r.path.endsWith('/selection-ai')).length"), 0)
    })
  }
})

const KEYED = { "md.link": "Cmd+Alt+K", "md.quote": "Cmd+Alt+Q", "md.unorderedList": "Cmd+Alt+U", "md.taskList": "Cmd+Alt+T", "md.heading2": "Cmd+Alt+Y" }
test("WB-72: 实时预览中 ⌘B、⌘I、md.link、md.quote、md.unorderedList、md.taskList、md.heading2（快捷键与菜单各一次）与卡片按钮结果一致；md.moveUp 不可用", () => scenario(built, {
  setup: `window.f.setPlatform('darwin',${JSON.stringify(Object.fromEntries(Object.entries(KEYED).map(([k, v]) => [k, [v]])))})`, mount: harness({}),
}, async ctx => {
  const a = at(BODY, "戊己庚辛")
  const key = (binding: string) => { const parts = binding.split("+"), k = parts.pop()!; return ctx.key(k.length === 1 ? k.toLowerCase() : k, parts.map(p => ({ Cmd: "Meta", Alt: "Alt", Shift: "Shift" } as Record<string, string>)[p])) }
  const reset = async () => { await ctx.ev(`f.setValue(${JSON.stringify(BODY)})`); await ctx.frames() }
  const viaCard = async (name: string, item?: string, link?: string) => {
    await reset(); await drag(ctx, a, a + 4); await clickCard(ctx, name)
    if (item) await clickMenuItem(ctx, item)
    if (link) { await ctx.insert(link); await ctx.key("Enter") }
    return doc(ctx)
  }
  const viaCommand = async (id: string, binding: string | null, path: "key" | "menu") => {
    await reset(); await drag(ctx, a, a + 4)
    if (path === "key") await key(binding!); else await command(ctx, id)
    return doc(ctx)
  }
  const cases: [string, string, string, string?, string?][] = [
    ["md.bold", "Cmd+B", "粗体"], ["md.italic", "Cmd+I", "斜体"], ["md.link", KEYED["md.link"], "链接", undefined, "https://"],
    ["md.quote", KEYED["md.quote"], "引用"], ["md.unorderedList", KEYED["md.unorderedList"], "无序列表"],
    ["md.taskList", KEYED["md.taskList"], "待办事项"], ["md.heading2", KEYED["md.heading2"], "标题", "标题 2"],
  ]
  for (const [id, binding, name, item, link] of cases) {
    const card = await viaCard(name, item, link)
    assert.notEqual(card, BODY, `${name} changed the text`)
    for (const path of ["key", "menu"] as const) assert.equal(await viaCommand(id, binding, path), card, `${id} ${path} = card ${name}`)
  }
  // Monaco-only commands are unavailable in the live preview.
  await reset(); await drag(ctx, a, a + 4)
  await command(ctx, "md.moveUp"); await ctx.page.waitForTimeout(60)
  assert.match(await ctx.ev<string>("[...document.querySelectorAll('[data-sonner-toast]')].map(t=>t.textContent).join('|')"), /此命令在当前视图不可用/)
  assert.equal(await doc(ctx), BODY)
}))

test("WB-73: IME 组合输入期间卡片不弹出：键盘选区待发布时开始组合（组合文字处于选中状态），停 300 ms 后仍无卡片", () => scenario(built, { mount: harness({}) }, async ctx => {
  await clickAt(ctx.page, at(BODY, "末尾"))
  // A keyboard selection schedules the card for 300 ms later; the composition starts before that, on the selection.
  for (let i = 0; i < 2; i++) await ctx.key("ArrowRight", ["Shift"])
  assert.equal((await ctx.ev<{ text: string }>("f.sel()")).text, "末尾")
  await ctx.cdp.send("Input.imeSetComposition", { text: "zhong", selectionStart: 0, selectionEnd: 5 })
  await ctx.frames()
  assert.equal(await ctx.ev("f.lv().composing"), true, "composing")
  assert.ok((await ctx.ev<{ to: number; from: number }>("f.sel()")).to > (await ctx.ev<{ from: number }>("f.sel()")).from, "the composed text is selected")
  await ctx.page.waitForTimeout(450)
  assert.equal(await card(ctx), null, "no card while composing")
  await ctx.cdp.send("Input.insertText", { text: "中" }); await ctx.frames()
  await ctx.page.waitForTimeout(400)
  assert.equal(await card(ctx), null, "none after the commit either (collapsed caret)")
  assert.ok((await doc(ctx)).includes("第三段中文字。"), await doc(ctx))
}))
