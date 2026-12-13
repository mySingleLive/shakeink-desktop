import test from "node:test"
import assert from "node:assert/strict"
import { mkdir } from "node:fs/promises"
import { bundle, clickAt, HARNESS, scenario, useBrowser, type Ctx } from "../helpers/markdown-live-fixture"

// docs/630 test cases §3.3 (WB-40–WB-47; phase 2). Content fidelity and GFM coverage (plan §4.13) of the real live
// preview; text arrives through CDP only. Browser-simulation evidence only.
const EVIDENCE = "docs/630-markdown-wysiwyg-evidence/browser"
const built = bundle("markdown-live-fidelity", HARNESS + String.raw`
import {MarkdownPreview} from './src/components/editor/MarkdownPreview';
f.compare=(value)=>{f.changes=[];f.current=value;f.render(<div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8,height:'100%'}}>
 <div style={{display:'flex',flexDirection:'column',minHeight:0}}><Field value={value}/></div>
 <div className='desktop-markdown-editor' style={{minHeight:0,border:'1px solid var(--border)'}}><MarkdownPreview source={value}/></div></div>,{width:1240,height:860})};
`)
useBrowser()

const GIF = "data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw=="
/** Plan §4.13: at least one sample per row. */
const SAMPLES: Record<string, string> = {
  setext: "一级标题\n===\n\n二级标题\n---\n\n正文",
  hardBreak: "第一行  \n第二行\\\n第三行",
  linkTitle: "见[链接](https://example.invalid/a \"标题\")。",
  refLinks: "[已定义][id] 与 [未定义] 和 [Id]\n\n[id]: https://example.invalid/r",
  autolinks: "<https://example.invalid/x> 与 https://example.invalid/y",
  images: `![内嵌图](${GIF}) 与 ![外链图](https://example.invalid/p.png)`,
  lists: "- 甲\n  - 甲一\n- 乙\n\n3. 三\n4. 四",
  quotes: "> 外层\n> > 内层",
  indentedCode: "正文\n\n    缩进代码\n    第二行",
  rules: "甲\n\n---\n\n乙\n\n***\n\n丙\n\n___\n\n丁",
  escapes: "\\*不是强调\\* 与 \\# 号",
  html: "<div class=\"x-injected-block\">\n块\n</div>\n\n行内 <span class=\"x-injected\">文字</span> <img src=\"https://example.invalid/i.png\">",
  entities: "&amp; &lt; &copy;",
  highlight: "==高亮== <u>下划线</u>",
  math: "公式 $x^2$ 结束",
  tilde: "~单~ 与 ~~双~~",
}
const visible = (ctx: Ctx) => ctx.ev<string>("(()=>{const c=document.querySelector('.cm-content').cloneNode(true);c.querySelectorAll('.cm-widgetBuffer').forEach(x=>x.remove());return c.textContent})()")

test("WB-40: §4.13 样本逐个挂载：doc === value、无 onChange、无事务；逐项渲染策略", () => scenario(built, { mount: "window.f.harness({value:''})" }, async ctx => {
  for (const [name, value] of Object.entries(SAMPLES)) {
    await ctx.ev(`(()=>{f.unmount();f.dispatches.length=0;f.harness({value:${JSON.stringify(value)}})})()`)
    await ctx.page.waitForFunction(() => !!document.querySelector(".cm-editor")); await ctx.frames()
    assert.equal(await ctx.ev("f.view().state.sliceDoc()"), value, name)
    assert.equal(await ctx.ev("f.changes.length"), 0, `${name}: no onChange`)
    assert.equal(await ctx.ev("f.dispatches.length"), 0, `${name}: no transaction`)
    const text = await visible(ctx)
    const count = (sel: string) => ctx.ev<number>(`document.querySelectorAll('.cm-content ${sel}').length`)
    switch (name) {
      case "setext":
        assert.ok(!text.includes("===") && !text.includes("---"), "underlines hidden")
        assert.equal(await count(".cm-md-h1"), 1); assert.equal(await count(".cm-md-h2"), 1); break
      case "hardBreak": assert.ok(!text.includes("\\"), "backslash hard break hidden"); assert.ok(text.includes("第三行")); break
      case "linkTitle": assert.equal(text, "见链接。"); assert.equal(await ctx.ev("document.querySelector('.cm-md-link')?.textContent"), "链接"); break
      case "refLinks":
        assert.ok(text.startsWith("已定义 与 [未定义] 和 Id"), text)
        assert.deepEqual(await ctx.ev("[...document.querySelectorAll('.cm-md-link')].map(e=>e.textContent)"), ["已定义", "Id"])
        assert.ok(text.includes("[id]: https://example.invalid/r"), "definition kept as source")
        assert.ok(await count(".cm-md-raw") >= 1); break
      case "autolinks":
        assert.equal(text, "https://example.invalid/x 与 https://example.invalid/y")
        assert.equal(await count(".cm-md-link"), 2); break
      case "images": {
        const imgs = await ctx.ev<string[]>("[...document.querySelectorAll('.cm-content img:not(.cm-widgetBuffer)')].map(i=>i.getAttribute('src'))")
        assert.deepEqual(imgs, [GIF], "only the data: image creates an <img>")
        assert.ok(text.includes("外链图") && text.includes("图片无法加载"), text)
        assert.equal(await ctx.ev("[...document.querySelectorAll('.cm-md-image')].every(e=>e.closest('[data-live-widget]'))"), true)
        break
      }
      case "lists":
        assert.equal(await count(".cm-md-bullet"), 3); assert.deepEqual(await ctx.ev("[...document.querySelectorAll('.cm-md-ol')].map(e=>e.textContent)"), ["3.", "4."])
        assert.ok(await ctx.ev<boolean>("(()=>{const ls=[...document.querySelectorAll('.cm-md-li')];return parseFloat(getComputedStyle(ls[1]).paddingLeft)>parseFloat(getComputedStyle(ls[0]).paddingLeft)})()"), "nested item indented"); break
      case "quotes":
        assert.ok(!text.includes(">"), "quote marks hidden")
        assert.ok(await ctx.ev<boolean>("(()=>{const q=[...document.querySelectorAll('.cm-md-quote')];return q.length===2&&parseFloat(getComputedStyle(q[1]).paddingLeft)>parseFloat(getComputedStyle(q[0]).paddingLeft)})()"), "nested level"); break
      case "indentedCode": assert.equal(await count(".cm-md-codeblock"), 2); break
      case "rules": assert.equal(await count(".cm-md-hr"), 3); assert.ok(!/---|\*\*\*|___/.test(text)); break
      case "escapes": assert.equal(text, "*不是强调* 与 # 号"); break
      case "html":
        assert.ok(text.includes("<div class=\"x-injected-block\">") && text.includes("<span class=\"x-injected\">"), "HTML kept as source")
        assert.equal(await ctx.ev("document.querySelectorAll('.x-injected,.x-injected-block,.cm-content img:not(.cm-widgetBuffer)').length"), 0, "HTML not executed")
        assert.ok(await count(".cm-md-raw") >= 2); break
      case "entities": assert.equal(text, "&amp; &lt; &copy;"); break
      case "highlight": assert.equal(text, "高亮 下划线"); assert.equal(await count(".cm-md-hl"), 1); assert.equal(await count(".cm-md-u"), 1); break
      case "math": {
        // Phase 4: KaTeX renders the formula (cursor outside); `$` never shows; the TeX survives in the MathML annotation.
        await ctx.page.waitForFunction(() => !!document.querySelector(".cm-content .cm-md-math .katex"))
        const math = await ctx.ev<{ html: string; tex: string | null }>("(()=>{const l=document.querySelector('.cm-content .cm-line').cloneNode(true);l.querySelectorAll('.cm-widgetBuffer,.katex-mathml').forEach(x=>x.remove());return {html:l.textContent,tex:document.querySelector('.cm-content annotation')?.textContent??null}})()")
        assert.deepEqual(math, { html: "公式 x2 结束", tex: "x^2" })
        assert.equal(await count(".cm-md-math"), 1)
        assert.equal(await ctx.ev("f.dispatches.length"), 0, "rendering makes no transaction")
        break
      }
      case "tilde": assert.equal(text, "单 与 双"); assert.equal(await count(".cm-md-del"), 2); break
    }
  }
}))

test("WB-41: 样本集与旧预览并排截图存档", async () => {
  await mkdir(EVIDENCE, { recursive: true })
  for (const theme of ["paper", "ink"]) {
    // The old preview (right) loads external images itself; only that is allowed to request them.
    await scenario(built, { mount: `window.f.compare(${JSON.stringify(Object.values(SAMPLES).join("\n\n"))})`, viewport: { width: 1280, height: 900 }, allowRequests: /^https:\/\/example\.invalid\/(p|i)\.png$/ }, async ctx => {
      if (theme === "ink") { await ctx.ev("f.setTheme('ink')"); await ctx.page.waitForFunction(() => document.documentElement.classList.contains("ink")) }
      await ctx.page.waitForTimeout(150)
      await ctx.page.screenshot({ path: `${EVIDENCE}/wb-41-samples-${theme}.png` })
    })
  }
})

test("WB-42: Setext 光标在下划线行时可见并标注「标题 2」，离开后隐藏", () => scenario(built, { mount: "window.f.harness({value:'标题'})" }, async ctx => {
  await clickAt(ctx.page, 2, 0, "right"); await ctx.key("Enter"); await ctx.type("---")
  const at = await ctx.ev<{ text: string; label: string | null }>("(()=>{const v=f.view(),l=v.state.doc.line(2),d=v.domAtPos(l.from).node,e=(d.nodeType===1?d:d.parentElement).closest('.cm-line');return {text:e.textContent,label:e.getAttribute('data-md-label')}})()")
  assert.deepEqual(at, { text: "---", label: "标题 2" })
  assert.equal(await ctx.ev("document.querySelectorAll('.cm-md-h2').length"), 1)
  await ctx.key("ArrowUp")
  assert.equal(await visible(ctx), "标题", "underline hidden once the cursor leaves")
}))

test("WB-43: CRLF 文档打开不触发 onChange，键入后仍全部为 \\r\\n", () => scenario(built, { mount: "window.f.harness({value:'甲\\r\\n乙\\r\\n\\r\\n- 项'})" }, async ctx => {
  assert.equal(await ctx.ev("f.changes.length"), 0)
  await clickAt(ctx.page, 3, 0, "right"); await ctx.type("丙")
  assert.equal(await ctx.ev("f.current"), "甲\r\n乙丙\r\n\r\n- 项")
  await clickAt(ctx.page, 9, 0, "right"); await ctx.key("Enter"); await ctx.type("二")
  assert.equal(await ctx.ev("f.current"), "甲\r\n乙丙\r\n\r\n- 项\r\n- 二", "Enter (list continuation) writes CRLF")
  // Review 2 M4: native paste and drop (browser path) insert real line breaks in a CRLF document.
  await clickAt(ctx.page, 1, 0, "right")
  await ctx.ev("(()=>{const d=new DataTransfer();d.setData('text/plain','贴一\\n贴二');f.view().contentDOM.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))})()"); await ctx.frames()
  assert.equal(await ctx.ev("f.current"), "甲贴一\r\n贴二\r\n乙丙\r\n\r\n- 项\r\n- 二")
  const at = await ctx.ev<{ x: number; y: number }>("(()=>{const v=f.view(),r=v.coordsAtPos(v.state.doc.length);return {x:r.right,y:(r.top+r.bottom)/2}})()")
  await ctx.ev(`(()=>{const d=new DataTransfer();d.setData('text/plain','落一\\n落二');f.view().contentDOM.dispatchEvent(new DragEvent('drop',{dataTransfer:d,clientX:${at.x},clientY:${at.y},bubbles:true,cancelable:true}))})()`); await ctx.frames()
  assert.equal(await ctx.ev("f.current"), "甲贴一\r\n贴二\r\n乙丙\r\n\r\n- 项\r\n- 二落一\r\n落二")
  assert.equal(await ctx.ev("f.view().state.doc.lines"), 7, "pasted and dropped breaks are real lines")
  // Code review 8+3 S3: the dropped text stays selected (the transaction's own selection, mapped over the re-split).
  assert.equal(await ctx.ev("(()=>{const s=f.view().state.selection.main;return f.view().state.sliceDoc(s.from,s.to)})()"), "落一\r\n落二")
  // An external value with a lone \r is a sync, not an author edit: no onChange (externalSync kept).
  const changes = await ctx.ev<number>("f.changes.length")
  await ctx.ev("f.setValue('外\\r\\n部\\r值')"); await ctx.frames()
  assert.equal(await ctx.ev("f.changes.length"), changes, "the sync does not call onChange")
  assert.equal(await ctx.ev("f.view().state.doc.lines"), 3)
}))

test("WB-44: 混用行尾：打开不触发 onChange，第一次编辑后统一为 \\n", () => scenario(built, { mount: "window.f.harness({value:'甲\\r\\n乙\\n丙'})" }, async ctx => {
  assert.equal(await ctx.ev("f.changes.length"), 0)
  assert.equal(await ctx.ev("f.dispatches.filter(d=>d.doc).length"), 0)
  await clickAt(ctx.page, 5, 0, "right"); await ctx.type("丁")
  assert.equal(await ctx.ev("f.current"), "甲\n乙\n丙丁")
}))

test("WB-45: 外部值同步：光标随映射、不入撤销栈；输入法组合期间推迟", () => scenario(built, { mount: "window.f.harness({value:'前文。光标在此后文。'})" }, async ctx => {
  await clickAt(ctx.page, 7, 0, "right")
  await ctx.type("新"); await ctx.page.waitForTimeout(600) // its own history event
  const depth = await ctx.ev<number>("f.undoDepth(f.view().state)"), changes = await ctx.ev<number>("f.changes.length")
  assert.equal(await ctx.ev("f.view().state.selection.main.head"), 8)
  await ctx.ev("f.setValue('插入一段。'+f.current)"); await ctx.frames()
  assert.equal(await ctx.ev("f.view().state.sliceDoc()"), "插入一段。前文。光标在此新后文。")
  assert.equal(await ctx.ev("f.view().state.selection.main.head"), 13, "cursor mapped to the same text")
  assert.equal(await ctx.ev("f.undoDepth(f.view().state)"), depth, "sync not in the undo history")
  assert.equal(await ctx.ev("f.changes.length"), changes, "sync does not call onChange")
  // During IME composition an external value waits for compositionend.
  await ctx.cdp.send("Input.imeSetComposition", { text: "zi", selectionStart: 2, selectionEnd: 2 }); await ctx.frames()
  assert.equal(await ctx.ev("f.view().composing"), true)
  const during = await ctx.ev<string>("f.view().state.doc.toString()")
  await ctx.ev("f.setValue('外部改写。'+f.current)"); await ctx.frames()
  assert.equal(await ctx.ev("f.view().composing"), true, "composition not interrupted")
  assert.equal(await ctx.ev("f.view().state.doc.toString()"), during, "external value deferred")
  await ctx.insert("字"); await ctx.page.waitForTimeout(50)
  assert.equal(await ctx.ev("f.view().composing"), false)
  const final = await ctx.ev<string>("f.view().state.sliceDoc()")
  assert.equal(final, await ctx.ev("f.current"), "editor and parent agree after compositionend")
  assert.ok(final.includes("新字后文"), final)
  // Review 2 S6: the external value that arrived during the composition is applied after it, merged with the composed text.
  assert.ok(final.startsWith("外部改写。"), final)
}))

test("WB-46: 父组件传回刚发出的值不产生事务", () => scenario(built, { mount: "window.f.harness({value:'正文'})" }, async ctx => {
  await clickAt(ctx.page, 2, 0, "right"); await ctx.type("一"); await ctx.frames()
  const n = await ctx.ev<number>("f.dispatches.length")
  await ctx.ev("f.setValue(f.current)"); await ctx.ev("f.setValue(String(f.current))"); await ctx.frames()
  assert.equal(await ctx.ev("f.dispatches.length"), n)
}))

test("WB-47: 5 万字文档末尾连续键入 50 字，每次 dispatch < 16 ms", () => scenario(built, { mount: `window.f.harness({value:${JSON.stringify(Array.from({ length: 500 }, (_, i) => (i % 25 === 0 ? `## 第${i}节\n\n` : "") + "这是一段用于测试性能的文字，" + "其中有**粗体**与*斜体*以及`代码`。".repeat(5)).join("\n\n"))}})` }, async ctx => {
  assert.ok(await ctx.ev<number>("f.view().state.doc.length") >= 50000)
  await ctx.ev("f.view().focus()")
  await ctx.key("End", ["Meta"], { keyCode: 35 })
  await ctx.ev("f.dispatches.length=0")
  for (const ch of "性能测试文字".repeat(9).slice(0, 50)) await ctx.key(ch)
  const ms = await ctx.ev<number[]>("f.dispatches.filter(d=>d.doc).map(d=>d.ms)")
  assert.equal(ms.length, 50)
  const sorted = [...ms].sort((a, b) => a - b)
  console.log(`# WB-47 dispatch ms: median ${sorted[25].toFixed(2)} max ${sorted[49].toFixed(2)}`)
  assert.ok(sorted[49] < 16, `max ${sorted[49]}`)
}))
