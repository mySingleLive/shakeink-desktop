import test from "node:test"
import assert from "node:assert/strict"
import { bundle, clickAt, HARNESS, scenario, useBrowser, type Ctx } from "../helpers/markdown-live-fixture"
import { active, cellPoint, clickCell, doc, dragCells, menuCommand, rangeCells, SMALL, SMALL_DOC } from "../helpers/markdown-live-table"
import { AI_PAGE, card, clickCard, drag, until } from "../helpers/markdown-live-ai"

// docs/630 test cases §3.13 (WB-250–WB-258) and the shortcut/menu subset of WB-72 (§3.4); phase 8. Keys are CDP key
// events through the real DesktopCommandController. WB-250 / WB-252 / WB-254 use the real layers: the link row, the
// heading menu and the format card (phase 7), the diagram source (BUG-630-04: it had no layer, so a stand-in layer had
// hidden that Esc never closed it), cell range, cell editing and the card's ⋯ menu. Browser-simulation evidence only.
const built = bundle("markdown-live-keys", HARNESS + AI_PAGE + String.raw`
import {liveEditorEscapeOwner} from './src/lib/desktop/live-escape';
import {registerDesktopCommandTarget} from './src/lib/desktop/command-runtime';
f.liveEditorEscapeOwner=liveEditorEscapeOwner;
/* A stand-in for ChatPanel's ai.stop registration with the same yield condition (ChatPanel.tsx; WU-67 checks the source). */
f.generating=false;f.stops=0;
registerDesktopCommandTarget({owner:{},accepts:()=>true,commands:{'ai.stop':{enabled:()=>f.generating&&!liveEditorEscapeOwner(),run:()=>{f.stops++;f.generating=false}}}});
/* WB-251: a spy on the real input commands (DesktopCommandController's installInputCommands): input.cancel counts and is
   enabled whenever that registration accepts the target (as if the field had a cancel action). WB-250 turns it off
   (f.cancelSpy=false) so Esc in the link address field reaches the live layers as in the app. */
import {CommandTargets} from './src/lib/desktop/command-targets';
f.inputCancels=0;
const register=CommandTargets.prototype.register;
CommandTargets.prototype.register=function(t){const h=t.commands&&t.commands['input.cancel'];if(h&&typeof h!=='function')t={...t,commands:{...t.commands,'input.cancel':{enabled:()=>f.cancelSpy!==false,run:()=>{f.inputCancels++}}}};return register.call(this,t)};
`)
useBrowser()
const harness = (p: Record<string, unknown>) => `window.f.harness(${JSON.stringify(p)})`
const toasts = (ctx: Ctx) => ctx.ev<string>("[...document.querySelectorAll('[data-sonner-toast]')].map(t=>t.textContent).join('|')")
const LIVE_AI = { ai: { novelId: "novel-1", kind: "world" } }
const DIAGRAM_DOC = "正文一段文字。\n\n```mermaid\nflowchart LR\n  A[开始] --> B[结束]\n```\n\n后文一段。"
const SOURCE_OPEN = "!!document.querySelector('.cm-content .cm-md-diagram.preview')"
const AFTER_BLOCK = DIAGRAM_DOC.indexOf("```\n\n后文") + 4 // the blank line after the closing fence
/** Opens the diagram source with the real 「编辑流程图」 button. */
async function openDiagramSource(ctx: Ctx) {
  await until(ctx, "!!document.querySelector('.cm-content .cm-md-diagram-canvas > svg')", "diagram drawn", 15000)
  await ctx.page.locator(".cm-content .cm-md-diagram").hover()
  await ctx.page.locator(".cm-content .cm-md-diagram-edit").click(); await ctx.frames()
  await until(ctx, SOURCE_OPEN, "diagram source open")
}
const sel = (ctx: Ctx) => ctx.ev<[number, number]>("(()=>{const s=f.view().state.selection.main;return [s.anchor,s.head]})()")

test("WB-250: Esc 层栈（光标在正文，真实各层）：标题菜单 / 链接地址行 → 格式卡片 → 图表源码，每次关闭一层；栈空时为 CodeMirror 默认行为", () => scenario(built, { mount: harness({ value: DIAGRAM_DOC, live: LIVE_AI }) }, async ctx => {
  const start = DIAGRAM_DOC.indexOf("开始")
  await ctx.ev("f.cancelSpy=false")
  for (const top of ["menu", "link"] as const) {
    await openDiagramSource(ctx)
    await drag(ctx, start, start + 2)
    await clickCard(ctx, top === "menu" ? "标题" : "链接")
    const open = top === "menu" ? "!!document.querySelector('[data-testid=\"selection-ai-heading-menu\"]')" : "!!document.querySelector('.selection-ai-linkbox')"
    await until(ctx, open, top)
    assert.equal(await ctx.ev("f.liveEditorEscapeOwner()?.kind"), top)
    await ctx.key("Escape")
    await until(ctx, `!(${open})&&!!f.card()`, `${top} closed, card back`)
    assert.ok(await ctx.ev(SOURCE_OPEN), "the diagram source stays open")
    await ctx.key("Escape")
    await until(ctx, "!f.card()", "card closed")
    assert.ok(await ctx.ev(SOURCE_OPEN), "the diagram source stays open")
    assert.equal(await ctx.ev("f.liveEditorEscapeOwner()?.kind"), "diagram", "the real diagram layer is the top")
    await ctx.key("Escape")
    await until(ctx, `!(${SOURCE_OPEN})&&!!document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-canvas > svg')`, "diagram source closed")
    assert.deepEqual(await sel(ctx), [AFTER_BLOCK, AFTER_BLOCK], "cursor right after the block")
    assert.equal(await ctx.ev("f.view().hasFocus"), true)
    assert.equal(await ctx.ev("f.liveEditorEscapeOwner()"), null)
  }
  // Empty stack: CodeMirror's default (simplifySelection) runs, nothing else happens.
  await ctx.ev("f.view().dispatch({selection:{anchor:1,head:4}})")
  await ctx.key("Escape")
  assert.equal(await ctx.ev("f.view().state.selection.main.empty"), true, "simplifySelection collapsed the selection to a cursor")
  assert.equal(await doc(ctx), DIAGRAM_DOC); assert.equal(await toasts(ctx), "")
}))

test("WB-250b（BUG-630-04）: 图表源码层：光标在源码任一行（含围栏）都是该层；图表在文末时 Esc 把光标移到块前一行；只读视图无该层", () => scenario(built, { mount: harness({ value: "正文。\n\n```mermaid\nflowchart LR\n  A --> B\n```", live: LIVE_AI }) }, async ctx => {
  const value = "正文。\n\n```mermaid\nflowchart LR\n  A --> B\n```"
  await openDiagramSource(ctx)
  for (const pos of [value.indexOf("```"), value.indexOf("A -->"), value.length]) {
    await ctx.ev(`f.view().dispatch({selection:{anchor:${pos}}})`); await ctx.frames()
    assert.equal(await ctx.ev("f.liveEditorEscapeOwner()?.kind"), "diagram", `layer at ${pos}`)
  }
  await ctx.key("Escape")
  await until(ctx, `!(${SOURCE_OPEN})`, "diagram source closed")
  const before = value.indexOf("```") - 1 // the blank line before the block
  assert.deepEqual(await sel(ctx), [before, before], "no line after the block: the end of the line before it")
  assert.equal(await doc(ctx), value, "nothing typed")
  await ctx.ev("(f.setReadOnly(true),f.view().focus(),f.view().dispatch({selection:{anchor:" + value.indexOf("A -->") + "}}),0)"); await ctx.frames()
  assert.equal(await ctx.ev(SOURCE_OPEN), false, "read-only: the diagram stays drawn")
  assert.equal(await ctx.ev("f.liveEditorEscapeOwner()"), null, "read-only: no diagram layer")
}))

test("WB-251: Esc（单元格 / 框选态 / 卡片 ⋯ 菜单与按钮）：框选 → 单元格编辑 → 离开表格；input.cancel 未执行", () => scenario(built, { mount: harness({ value: SMALL_DOC, width: 330 }) }, async ctx => {
  await dragCells(ctx, [0, 0], [1, 1])
  await ctx.key("Escape")
  assert.deepEqual(await rangeCells(ctx), []); assert.deepEqual(await active(ctx), [0, 0], "range → editing the anchor cell")
  await ctx.key("Escape")
  assert.equal(await active(ctx), null); assert.equal(await ctx.ev("f.view().hasFocus"), true, "editing → leaves the table")
  // The ⋯ menu of the card (narrow editor) is its own layer, above cell editing.
  await clickCell(ctx, 0, 0)
  const more = await ctx.ev<{ x: number; y: number }>("(()=>{const b=document.querySelector('.cm-md-table-more').getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()")
  await ctx.page.mouse.click(more.x, more.y); await ctx.frames()
  assert.equal(await ctx.ev("document.querySelector('.cm-md-table-menu').classList.contains('open')"), true)
  await ctx.key("Escape")
  assert.equal(await ctx.ev("document.querySelector('.cm-md-table-menu').classList.contains('open')"), false)
  assert.deepEqual(await active(ctx), [0, 0], "only the menu closed")
  // Focus on a card button: Esc closes the card (focus leaves the table).
  await ctx.ev("document.querySelector('.cm-md-table-bar button[data-tool]').focus()"); await ctx.frames()
  await ctx.key("Escape")
  assert.equal(await ctx.ev("document.activeElement.closest('.cm-md-table-wrap')"), null)
  assert.equal(await doc(ctx), SMALL_DOC); assert.equal(await toasts(ctx), "")
  // The real input commands (installed with a cancel action) were never run by these Escapes.
  assert.equal(await ctx.ev("f.inputCancels"), 0, "input.cancel not executed")
  // Control: the same Escape in a real text field does run input.cancel (the spy works).
  await ctx.ev("(()=>{const i=document.createElement('input');i.id='probe-input';document.getElementById('panel').append(i);i.focus()})()")
  await ctx.key("Escape")
  assert.equal(await ctx.ev("f.inputCancels"), 1)
}))

// Stand-in evidence only (code review 8+3): `ai.stop` here is a copy of ChatPanel's yield condition, not ChatPanel's own
// registration (ChatPanel cannot reasonably be mounted in this fixture). WU-67 checks the condition in the source text.
test("WB-252（替身）: 对话生成中按 Esc：只关闭浮层、生成不停止；各层都关闭后才停止生成", () => scenario(built, { mount: harness({ value: SMALL_DOC }) }, async ctx => {
  await ctx.ev("f.generating=true")
  await dragCells(ctx, [0, 0], [1, 1])
  await ctx.key("Escape"); assert.equal(await ctx.ev("f.stops"), 0); assert.deepEqual(await active(ctx), [0, 0])
  await ctx.key("Escape"); assert.equal(await ctx.ev("f.stops"), 0); assert.equal(await active(ctx), null)
  // Back in the text with no layer: the global stop runs (after CodeMirror's own Escape, bubble phase).
  await ctx.key("Escape")
  assert.equal(await ctx.ev("f.stops"), 1)
}))

test("WB-252b（替身，BUG-630-04）: 对话生成中图表源码打开时 Esc：只关闭源码、生成不停止；再按 Esc 才停止生成", () => scenario(built, { mount: harness({ value: DIAGRAM_DOC }) }, async ctx => {
  await openDiagramSource(ctx)
  await ctx.ev("f.generating=true")
  await ctx.key("Escape")
  await until(ctx, `!(${SOURCE_OPEN})`, "diagram source closed")
  assert.equal(await ctx.ev("f.stops"), 0, "generation not stopped")
  await ctx.key("Escape")
  assert.equal(await ctx.ev("f.stops"), 1)
}))

test("WB-254: 作者把 ai.stop 改键后，在图表源码中按 Esc：记录现状", () => scenario(built, { setup: "window.f.setPlatform('darwin',{'ai.stop':['Cmd+Period']})", mount: harness({ value: DIAGRAM_DOC }) }, async ctx => {
  await openDiagramSource(ctx)
  await ctx.key("Escape"); await ctx.frames()
  const closed = await ctx.ev<boolean>(`!(${SOURCE_OPEN})`)
  // Plan §4.9 known limit: a rebound global Escape makes the capture phase block Escape, so the layer stays open.
  console.log(`# WB-254 rebound ai.stop: diagram source closed by Esc = ${closed}`)
  // Recorded behaviour change (test cases §6.3): the plan expected the capture phase to block Escape here (as in
  // Monaco). liveEditor.escape is a global Escape command that owns every live layer, so the dispatcher runs it in the
  // capture phase and the layer closes even with ai.stop rebound.
  assert.equal(closed, true)
}))

test("WB-255: 查找键（默认 ⌘F 与改绑后的键）与菜单「查找」：切到代码视图并打开 Monaco 查找", async () => {
  const opened = (ctx: Ctx) => ctx.page.waitForFunction(() => !!document.querySelector(".monaco-editor .find-widget.visible"), null, { timeout: 8000 }).then(() => true, () => false)
  await scenario(built, { mount: harness({ value: "正文查找" }) }, async ctx => {
    await clickAt(ctx.page, 1); await ctx.key("f", ["Meta"])
    assert.equal(await opened(ctx), true)
    // The floating view buttons hide while Monaco's find widget is open (WB-10), so read the attribute directly.
    assert.equal(await ctx.ev("document.querySelector('.md-float-tools [aria-label=\"代码\"]').getAttribute('aria-pressed')"), "true")
  })
  await scenario(built, { setup: "window.f.setPlatform('darwin',{'md.find':['Cmd+Shift+F']})", mount: harness({ value: "正文查找" }) }, async ctx => {
    await clickAt(ctx.page, 1); await ctx.key("f", ["Meta"])
    assert.equal(await ctx.ev("document.querySelectorAll('.monaco-editor').length"), 0, "the old key no longer finds")
    await ctx.key("f", ["Meta", "Shift"])
    assert.equal(await opened(ctx), true, "the rebound key does")
  })
  await scenario(built, { mount: harness({ value: "正文查找" }) }, async ctx => {
    await clickAt(ctx.page, 1); await menuCommand(ctx, "md.replace")
    assert.equal(await opened(ctx), true, "menu 替换")
    assert.equal(await ctx.ev("!!document.querySelector('.monaco-editor .find-widget.replaceToggled, .monaco-editor .find-widget .replace-part:not([style*=\"display: none\"])')"), true)
  })
})

test("WB-256: IME：段落、标题、列表项、单元格中组合输入：组合期间不提交、提交后文本正确", () => scenario(built, { mount: harness({ value: "段落\n\n## 标题\n\n- 项\n\n" + SMALL }) }, async ctx => {
  const compose = async (text: string, commit: string) => {
    const before = await ctx.ev<number>("f.changes.length"), source = await doc(ctx)
    await ctx.cdp.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length }); await ctx.frames()
    await ctx.cdp.send("Input.imeSetComposition", { text: text + "a", selectionStart: text.length + 1, selectionEnd: text.length + 1 }); await ctx.frames()
    assert.equal(await ctx.ev("f.changes.length"), before, "no onChange during the composition")
    await ctx.insert(commit); await ctx.page.waitForTimeout(30); await ctx.frames()
    return source
  }
  await clickAt(ctx.page, 2, 0, "right"); await compose("zi", "字")
  assert.equal(await ctx.ev("f.current"), "段落字\n\n## 标题\n\n- 项\n\n" + SMALL)
  await clickAt(ctx.page, 10, 0, "right"); await compose("ti", "题")
  assert.ok((await ctx.ev<string>("f.current")).includes("## 标题题"))
  assert.match(await ctx.ev<string>("document.querySelector('.cm-md-h2').className"), /cm-md-h2/)
  await clickAt(ctx.page, (await ctx.ev<number>("f.current.indexOf('- 项')")) + 3, 0, "right"); await compose("mu", "目")
  assert.ok((await ctx.ev<string>("f.current")).includes("- 项目"))
  await clickCell(ctx, 0, 1, { end: true }); await compose("ge", "格")
  assert.ok((await ctx.ev<string>("f.current")).includes("| 二格 |"))
  assert.deepEqual(await active(ctx), [0, 1])
}))

// Headless Chromium does not start a native drag from mouse events; the drag is the DOM event sequence CodeMirror
// handles (dragstart on the selection, drop at the target point), i.e. CodeMirror's own drag-and-drop code.
test("WB-257: 拖放文字（段落内移动）：CodeMirror 原生拖放处理，源码正确，可撤销", () => scenario(built, { mount: harness({ value: "甲乙丙丁戊己" }) }, async ctx => {
  await clickAt(ctx.page, 1); await ctx.ev("f.view().dispatch({selection:{anchor:0,head:2}})"); await ctx.frames()
  const to = await ctx.ev<{ x: number; y: number }>("(()=>{const r=f.view().coordsAtPos(6,-1);return {x:r.right-1,y:(r.top+r.bottom)/2}})()")
  await ctx.ev(`(()=>{const v=f.view(),dt=new DataTransfer(),s=v.coordsAtPos(1);const line=v.contentDOM.querySelector('.cm-line');
    line.dispatchEvent(new DragEvent('dragstart',{dataTransfer:dt,clientX:s.left,clientY:s.top+2,bubbles:true,cancelable:true}));
    line.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,clientX:${to.x},clientY:${to.y},bubbles:true,cancelable:true}))})()`)
  await ctx.page.waitForTimeout(60); await ctx.frames()
  assert.equal(await doc(ctx), "丙丁戊己甲乙")
  await ctx.key("z", ["Meta"]); await ctx.frames()
  assert.equal(await doc(ctx), "甲乙丙丁戊己")
}))

/* ---------- WB-72: format commands in the live preview (keyboard and menu) ---------- */

const KEYED = { "md.link": "Cmd+Alt+K", "md.quote": "Cmd+Alt+Q", "md.unorderedList": "Cmd+Alt+U", "md.taskList": "Cmd+Alt+T", "md.heading2": "Cmd+Alt+Y" }
test("WB-72: 实时预览中 ⌘B、⌘I、md.link、md.quote、md.unorderedList、md.taskList、md.heading2（快捷键与菜单各一次）", () => scenario(built, { setup: `window.f.setPlatform('darwin',${JSON.stringify(Object.fromEntries(Object.entries(KEYED).map(([k, v]) => [k, [v]])))})`, mount: harness({ value: "前文字后" }) }, async ctx => {
  const select = (a: number, b: number) => ctx.ev(`(f.view().focus(),f.view().dispatch({selection:{anchor:${a},head:${b}}}))`)
  const key = (binding: string) => { const parts = binding.split("+"), k = parts.pop()!; return ctx.key(k.length === 1 ? k.toLowerCase() : k, parts.map(p => ({ Cmd: "Meta", Alt: "Alt", Shift: "Shift" } as Record<string, string>)[p])) }
  const cases: [string, string | null, string][] = [
    ["md.bold", "Cmd+B", "前**文字**后"], ["md.italic", "Cmd+I", "前*文字*后"], ["md.link", KEYED["md.link"], "前[文字](https://)后"],
    ["md.quote", KEYED["md.quote"], "> 前文字后"], ["md.unorderedList", KEYED["md.unorderedList"], "- 前文字后"],
    ["md.taskList", KEYED["md.taskList"], "- [ ] 前文字后"], ["md.heading2", KEYED["md.heading2"], "## 前文字后"],
  ]
  for (const [id, binding, expected] of cases) for (const path of ["key", "menu"] as const) {
    await ctx.ev("f.setValue('前文字后')"); await ctx.frames(); await clickAt(ctx.page, 2); await select(1, 3)
    if (path === "key") await key(binding!); else await menuCommand(ctx, id)
    assert.equal(await doc(ctx), expected, `${id} ${path}`)
  }
  // Toggle: the same command again removes the format; the card buttons share formats.ts (WU-03–WU-09).
  await ctx.ev("f.setValue('前文字后')"); await ctx.frames(); await clickAt(ctx.page, 2); await select(1, 3)
  await ctx.key("b", ["Meta"]); await ctx.key("b", ["Meta"])
  assert.equal(await doc(ctx), "前文字后")
  // Monaco-only commands are unavailable in the live preview.
  await menuCommand(ctx, "md.moveUp"); await ctx.page.waitForTimeout(60)
  assert.match(await toasts(ctx), /此命令在当前视图不可用/)
  assert.equal(await doc(ctx), "前文字后")
}))

test("WB-147: 格内 ⌘B 不生效（input 作用域，格式只能用卡片）", () => scenario(built, { mount: harness({ value: SMALL_DOC }) }, async ctx => {
  await clickCell(ctx, 0, 1); await ctx.key("a", ["Meta"])
  await ctx.key("b", ["Meta"]); await ctx.key("i", ["Meta"]); await ctx.frames()
  assert.equal(await doc(ctx), SMALL_DOC)
  assert.equal(await ctx.ev("document.querySelector('.cm-md-table').rows[1].cells[1].innerHTML"), "二")
  const p = await cellPoint(ctx, 0, 1); assert.ok(p)
}))

test("WB-255b（代码审核 8+3 建议 1/2）：单元格内 ⌘F 不切视图；只读视图 ⌘F 与菜单「查找」结果一致", async () => {
  const opened = (ctx: Ctx) => ctx.page.waitForFunction(() => !!document.querySelector(".monaco-editor .find-widget.visible"), null, { timeout: 8000 }).then(() => true, () => false)
  await scenario(built, { mount: harness({ value: SMALL_DOC }) }, async ctx => {
    await clickCell(ctx, 0, 1); await ctx.key("f", ["Meta"]); await ctx.page.waitForTimeout(100); await ctx.frames()
    assert.equal(await ctx.ev("document.querySelectorAll('.monaco-editor').length"), 0, "a cell (input scope) does not run md.find")
    assert.deepEqual(await active(ctx), [0, 1])
  })
  for (const path of ["key", "menu"] as const) {
    await scenario(built, { mount: harness({ value: "简报查找", readOnly: true }) }, async ctx => {
      await ctx.page.locator(".cm-content").click()
      if (path === "key") await ctx.key("f", ["Meta"]); else await menuCommand(ctx, "md.find")
      assert.equal(await opened(ctx), true, `read-only ${path}: Monaco find opens`)
    })
  }
})

const AI = { ai: { novelId: "novel-1", kind: "world" } }
const TEXT = "第一段甲乙丙丁文字。\n\n第二段戊己庚辛文字。"

test("WB-253: 框选 AI 请求框打开时 Esc 由 selectionAi.escape 处理（回到卡片），liveEditor.escape 不同时可用", () => scenario(built, { mount: harness({ value: TEXT, live: AI }) }, async ctx => {
  const a = TEXT.indexOf("戊己庚辛")
  await drag(ctx, a, a + 4)
  await clickCard(ctx, "输入修改要求")
  await until(ctx, "!!document.querySelector('.selection-ai-request')&&!!document.activeElement?.closest('.selection-ai-request')", "request box focused")
  assert.equal(await ctx.ev("f.liveEditorEscapeOwner()"), null, "liveEditor.escape has no layer to close (selection AI is on top)")
  await ctx.key("Escape")
  await until(ctx, "!document.querySelector('.selection-ai-request')&&!!f.card()", "back to the card")
  assert.equal(await ctx.ev("f.liveEditorEscapeOwner()"), null)
  await ctx.key("Escape")
  await until(ctx, "!f.card()", "card closed")
  assert.equal(await toasts(ctx), "")
}))

test("WB-258: 卡片打开时 Esc 关闭（escapeLayer live 分支）：选区收拢到原选区末尾，焦点留在正文", () => scenario(built, { mount: harness({ value: TEXT, live: AI }) }, async ctx => {
  const a = TEXT.indexOf("戊己庚辛")
  await drag(ctx, a, a + 4)
  await ctx.key("Escape")
  await until(ctx, "!f.card()", "card closed")
  assert.deepEqual(await ctx.ev("(()=>{const s=f.view().state.selection.main;return [s.anchor,s.head]})()"), [a + 4, a + 4])
  assert.equal(await ctx.ev("f.view().hasFocus"), true)
  assert.equal(await ctx.ev("getSelection().rangeCount>0"), true, "the DOM selection is not removed")
}))

test("WB-256b: 单元格内 IME 组合期间不弹格内文字卡片（第 7 期补回 WB-256 删去的断言）", () => scenario(built, { mount: harness({ value: SMALL_DOC, live: AI }) }, async ctx => {
  await clickCell(ctx, 0, 1, { end: true })
  await ctx.cdp.send("Input.imeSetComposition", { text: "ge", selectionStart: 0, selectionEnd: 2 }); await ctx.frames()
  await ctx.page.waitForTimeout(400)
  assert.equal(await card(ctx), null, "no cell text card while composing")
  assert.equal(await ctx.ev("document.querySelectorAll('.cm-md-table-wrap.text-tools').length"), 0)
  await ctx.insert("格"); await ctx.page.waitForTimeout(30)
  assert.ok((await ctx.ev<string>("f.current")).includes("| 二格 |"))
}))
