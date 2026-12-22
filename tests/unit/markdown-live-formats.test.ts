import test from "node:test"
import assert from "node:assert/strict"

// docs/630 test cases §1.1 (WU-01–WU-10) and WU-45: live-preview syntax, format tools, line endings.
import { parseMarkdown } from "../../src/components/editor/live/markdown-syntax"
import {
  applyChanges, clearInline, formatState, setHeading, setLink, removeLink, linkHref, toggleBlock, toggleInline,
  formatSource, type FormatResult, type InlineKey,
} from "../../src/components/editor/live/formats"
import { detectEol, toLf, toSource, fromSource } from "../../src/components/editor/live/eol"

const nodes = (text: string) => {
  const out: string[] = []
  parseMarkdown(text).iterate({ enter: n => { if (n.name !== "Document" && n.name !== "Paragraph") out.push(n.name) } })
  return out
}
/** Applies a result to `text` and returns the new text plus the selected substring. */
const run = (text: string, r: FormatResult | null) => {
  assert.ok(r, "expected a change")
  const next = applyChanges(text, r!.changes)
  return { text: next, selected: next.slice(r!.selection.from, r!.selection.to) }
}
const sel = (text: string, word: string) => { const from = text.indexOf(word); assert.ok(from >= 0, word); return [from, from + word.length] as const }

test("689 中文句末双星号紧接汉字仍能配对，清除加粗保留原始换行标签", () => {
  const text = "**甲。**乙<br>**她细心。**听"
  const tree = parseMarkdown(text)
  assert.equal(nodes(text).filter(n => n === "StrongEmphasis").length, 2)
  for (const word of ["甲。", "她细心。", "乙", "听"]) {
    assert.equal(formatState(tree, text, ...sel(text, word)).bold, word.endsWith("。"), word)
  }
  assert.equal(run(text, clearInline(tree, text, 0, text.length)).text, "甲。乙<br>她细心。听")
  for (const s of ["前**“小心！”**后", "她问。**小心**她说", "她**安静**，听", "**好？**她", "**好。**𠮷", "𠮷**“好”**", "[**话。**她](https://example.invalid)"]) {
    assert.ok(nodes(s).includes("StrongEmphasis"), s)
  }
  for (const s of ["**hello.**world", "未闭合**甲。", "\\*\\*她。**听", "前**==叠==**后", "`**她。**听`"]) {
    assert.ok(!nodes(s).includes("StrongEmphasis"), s)
  }
  assert.deepEqual(nodes("***加斜***").filter(n => n.endsWith("Emphasis")), ["Emphasis", "StrongEmphasis"])
})

test("689 无属性换行与成对行内标签，独占行不吞后续段落和标题", () => {
  assert.deepEqual(nodes("甲<br><br/><BR /><Br  >乙"), Array(4).fill("HTMLBreak"))
  assert.deepEqual(nodes("<br>\n## 标题\n**细心。**她"), [
    "HTMLBreak", "ATXHeading2", "HeaderMark", "StrongEmphasis", "EmphasisMark", "EmphasisMark",
  ])
  const text = "<B>甲</b><StRoNg >乙</STRONG><i>丙</I><U>丁</u><DEL>戊</del><MARK>己</mark>"
  assert.equal(run(text, clearInline(parseMarkdown(text), text, 0, text.length)).text, "甲乙丙丁戊己")
  for (const s of ["甲<br onclick='bad()'>乙", "甲<bracket>乙", "<constructor>甲</constructor>", "<b>甲</strong>",
    "\\<br>", "`<br>`", "~~~html\n<br>**甲。**乙\n~~~", "    甲<br>**甲。**乙", "前<br\n/>后", "甲<strong id='x'>乙</strong>"]) {
    assert.ok(!nodes(s).some(n => n === "HTMLBreak" || n === "StrongEmphasis"), s)
  }
})

test("WU-01: inline syntax nodes", () => {
  assert.deepEqual(nodes("==高亮=="), ["Highlight", "HighlightMark", "HighlightMark"])
  assert.deepEqual(nodes("<u>下划线</u>"), ["Underline", "UnderlineMark", "UnderlineMark"])
  assert.deepEqual(nodes("$x^2$"), ["InlineMath", "InlineMathMark", "InlineMathMark"])
  assert.deepEqual(nodes("~删~"), ["Strikethrough", "StrikethroughMark", "StrikethroughMark"])
  assert.deepEqual(nodes("H~2~O"), ["Strikethrough", "StrikethroughMark", "StrikethroughMark"])
  for (const t of ["H~2~O", "x^2^", ":smile:"]) assert.ok(!nodes(t).some(n => /Subscript|Superscript|Emoji/.test(n)), t)
})

test("WU-02: not math", () => {
  for (const t of ["$ x$", "$x $", "$a\nb$", "\\$5", "$$x$$", "\\$x$"]) assert.ok(!nodes(t).includes("InlineMath"), t)
  // `\\` is an escaped backslash, so the `$` after it opens math (review 1 建议: no `char(pos-1) === \\` test).
  assert.ok(nodes("\\\\$x$").includes("InlineMath"))
})

const MARKS: Record<InlineKey, [string, string]> = {
  bold: ["**", "**"], italic: ["*", "*"], underline: ["<u>", "</u>"], strike: ["~~", "~~"], code: ["`", "`"], highlight: ["==", "=="], math: ["$", "$"],
}

test("WU-03: each inline format wraps the selection and keeps it selected", () => {
  for (const key of Object.keys(MARKS) as InlineKey[]) {
    const text = "甲乙文字丙丁", [from, to] = sel(text, "文字")
    const r = run(text, toggleInline(parseMarkdown(text), text, from, to, key))
    assert.equal(r.text, `甲乙${MARKS[key][0]}文字${MARKS[key][1]}丙丁`, key)
    assert.equal(r.selected, "文字", key)
  }
})

test("WU-04: bold over a selection that contains bold pieces merges into one span", () => {
  const text = "一段**加粗**和普通文字", [from, to] = sel(text, "一段**加粗**和普通")
  const r = run(text, toggleInline(parseMarkdown(text), text, from, to, "bold"))
  assert.equal(r.text, "**一段加粗和普通**文字")
  assert.equal(r.selected, "一段加粗和普通")
})

test("WU-05: toggling off; italic and bold do not misfire on each other", () => {
  for (const [text, word] of [["前**粗**后", "粗"], ["前**粗**后", "**粗**"]] as const) {
    const [from, to] = sel(text, word)
    assert.equal(run(text, toggleInline(parseMarkdown(text), text, from, to, "bold")).text, "前粗后", word)
  }
  const it = "前*斜*后", [a, b] = sel(it, "斜")
  assert.equal(formatState(parseMarkdown(it), it, a, b).bold, false)
  assert.equal(run(it, toggleInline(parseMarkdown(it), it, a, b, "italic")).text, "前斜后")
  const both = "前***两***后", [c, d] = sel(both, "两")
  const st = formatState(parseMarkdown(both), both, c, d)
  assert.equal(st.bold, true); assert.equal(st.italic, true)
  const noItalic = run(both, toggleInline(parseMarkdown(both), both, c, d, "italic")).text
  assert.equal(noItalic.replace(/[^*]/g, "").length, 4, "only the italic markers are removed")
  assert.equal(formatState(parseMarkdown(noItalic), noItalic, noItalic.indexOf("两"), noItalic.indexOf("两") + 1).bold, true)
})

test("WU-06: stacked formats are pressed and always render (HTML fallback where `**` would not flank)", () => {
  // Typed input `**==a==**`: bold and highlight are pressed, nothing else.
  const typed = "**==a==**", at = typed.indexOf("a"), ts = formatState(parseMarkdown(typed), typed, at, at + 1)
  assert.equal(ts.bold, true); assert.equal(ts.highlight, true)
  for (const k of ["italic", "underline", "strike", "code", "math", "link", "quote", "bullet", "ordered", "task"] as const) assert.equal(ts[k], false, k)
  // Inside an existing highlight, bold goes inside it and renders as Markdown.
  const inner = "前==叠==后", [i0, i1] = sel(inner, "叠")
  const nested = run(inner, toggleInline(parseMarkdown(inner), inner, i0, i1, "bold"))
  assert.equal(nested.text, "前==**叠**==后")
  const st = formatState(parseMarkdown(nested.text), nested.text, nested.text.indexOf("叠"), nested.text.indexOf("叠") + 1)
  assert.equal(st.bold, true); assert.equal(st.highlight, true)
  for (const k of ["italic", "underline", "strike", "code", "math", "link"] as const) assert.equal(st[k], false, k)
  // Around the whole `==叠==`, `**==` after CJK is not left-flanking (前**==叠==**后 is not bold): fall back to <strong>.
  const [o0, o1] = sel(inner, "==叠==")
  const outer = run(inner, toggleInline(parseMarkdown(inner), inner, o0, o1, "bold"))
  assert.equal(outer.text, "前<strong>==叠==</strong>后")
  assert.equal(outer.selected, "==叠==")
  const st2 = formatState(parseMarkdown(outer.text), outer.text, outer.text.indexOf("叠"), outer.text.indexOf("叠") + 1)
  assert.equal(st2.bold, true); assert.equal(st2.highlight, true)
  const off = toggleInline(parseMarkdown(outer.text), outer.text, outer.text.indexOf("叠"), outer.text.indexOf("叠") + 1, "bold")
  assert.equal(run(outer.text, off).text, "前==叠==后", "the tag form toggles off like the Markdown form")
  assert.equal(run("前叠后", toggleInline(parseMarkdown("前叠后"), "前叠后", 1, 2, "bold")).text, "前**叠**后", "plain CJK keeps **")
})

test("WU-07: clear removes every inline format and link inside the selection only", () => {
  const text = "外**粗** ==亮== [链](https://a.b) $x$ 尾**留**", [from, to] = sel(text, "**粗** ==亮== [链](https://a.b) $x$")
  const r = run(text, clearInline(parseMarkdown(text), text, from, to))
  assert.equal(r.text, "外粗 亮 链 x 尾**留**")
  assert.equal(clearInline(parseMarkdown("纯文字"), "纯文字", 0, 3), null)
})

test("WU-08: link add, edit and remove", () => {
  const text = "看这里吧", [from, to] = sel(text, "这里")
  const added = run(text, setLink(parseMarkdown(text), text, from, to, "https://a.b"))
  assert.equal(added.text, "看[这里](https://a.b)吧"); assert.equal(added.selected, "这里")
  const t2 = added.text, [f2, e2] = sel(t2, "这里")
  assert.equal(linkHref(parseMarkdown(t2), t2, f2, e2), "https://a.b")
  assert.equal(run(t2, setLink(parseMarkdown(t2), t2, f2, e2, "https://c.d")).text, "看[这里](https://c.d)吧")
  assert.equal(run(t2, removeLink(parseMarkdown(t2), t2, f2, e2)).text, "看这里吧")
})

test("WU-09: block tools on every non-blank selected line", () => {
  const text = "一\n\n二\n三"
  const all = [0, text.length] as const
  assert.equal(run(text, setHeading(text, ...all, 2)).text, "## 一\n\n## 二\n## 三")
  assert.equal(run("## 一\n## 二", setHeading("## 一\n## 二", 0, 9, 0)).text, "一\n二")
  assert.equal(run(text, toggleBlock(text, ...all, "quote")).text, "> 一\n\n> 二\n> 三")
  assert.equal(run("> 一\n> 二", toggleBlock("> 一\n> 二", 0, 7, "quote")).text, "一\n二")
  assert.equal(run(text, toggleBlock(text, ...all, "bullet")).text, "- 一\n\n- 二\n- 三")
  assert.equal(run(text, toggleBlock(text, ...all, "ordered")).text, "1. 一\n\n2. 二\n3. 三")
  assert.equal(run(text, toggleBlock(text, ...all, "task")).text, "- [ ] 一\n\n- [ ] 二\n- [ ] 三")
  const bullets = "- 一\n- 二"
  assert.equal(run(bullets, toggleBlock(bullets, 0, bullets.length, "ordered")).text, "1. 一\n2. 二", "lists switch directly")
  assert.equal(run(bullets, toggleBlock(bullets, 0, bullets.length, "bullet")).text, "一\n二", "same list toggles off")
  const st = formatState(parseMarkdown(bullets), bullets, 0, bullets.length)
  assert.equal(st.bullet, true); assert.equal(st.ordered, false); assert.equal(st.headingLevel, 0)
  assert.equal(formatState(parseMarkdown("## a\n# b"), "## a\n# b", 0, 8).headingLevel, null, "mixed levels")
  // Heading 1 / 3 / 正文, single lines, replacing an existing level.
  assert.equal(run("一", setHeading("一", 0, 1, 1)).text, "# 一")
  assert.equal(run("# 一", setHeading("# 一", 2, 3, 3)).text, "### 一")
  assert.equal(run("### 一", setHeading("### 一", 4, 5, 0)).text, "一")
  assert.equal(formatState(parseMarkdown("### 一"), "### 一", 4, 4).headingLevel, 3)
  // Single line, cursor only.
  assert.equal(run("一", toggleBlock("一", 0, 0, "quote")).text, "> 一")
  assert.equal(run("一", toggleBlock("一", 1, 1, "task")).text, "- [ ] 一")
  // The three lists switch into each other directly; the same one toggles off; blank lines stay.
  const tasks = "- [ ] 一\n\n- [x] 二"
  assert.equal(run(tasks, toggleBlock(tasks, 0, tasks.length, "bullet")).text, "- 一\n\n- 二")
  assert.equal(run(tasks, toggleBlock(tasks, 0, tasks.length, "ordered")).text, "1. 一\n\n2. 二")
  assert.equal(run(tasks, toggleBlock(tasks, 0, tasks.length, "task")).text, "一\n\n二")
  const ordered = "1. 一\n2. 二"
  assert.equal(run(ordered, toggleBlock(ordered, 0, ordered.length, "task")).text, "- [ ] 一\n- [ ] 二")
  assert.equal(run(ordered, toggleBlock(ordered, 0, ordered.length, "ordered")).text, "一\n二")
  assert.equal(run(bullets, toggleBlock(bullets, 0, bullets.length, "task")).text, "- [ ] 一\n- [ ] 二")
})

test("WU-09: indented list items keep their indentation", () => {
  assert.equal(formatState(parseMarkdown("  - a"), "  - a", 4, 5).bullet, true)
  assert.equal(run("  - a", toggleBlock("  - a", 4, 5, "bullet")).text, "  a")
  assert.equal(run("  - a", toggleBlock("  - a", 4, 5, "ordered")).text, "  1. a")
  assert.equal(run("  - [ ] a", toggleBlock("  - [ ] a", 8, 9, "bullet")).text, "  - a")
  assert.equal(run("- a\n  - b", toggleBlock("- a\n  - b", 0, 10, "task")).text, "- [ ] a\n  - [ ] b")
})

test("WU-10: formats on a CRLF source keep CRLF line endings", () => {
  const source = "一段**加粗**\r\n第二行\r\n第三行"
  const word = "第二行", from = source.indexOf(word), to = from + word.length
  const bold = formatSource(source, from, to, (tree, text, a, b) => toggleInline(tree, text, a, b, "bold"))
  assert.ok(bold); assert.equal(bold!.text, "一段**加粗**\r\n**第二行**\r\n第三行")
  assert.equal(bold!.text.slice(bold!.selection.from, bold!.selection.to), "第二行")
  const quote = formatSource(source, 0, source.length, (_tree, text, a, b) => toggleBlock(text, a, b, "quote"))
  assert.equal(quote!.text, "> 一段**加粗**\r\n> 第二行\r\n> 第三行")
})

type Op = (tree: ReturnType<typeof parseMarkdown>, text: string, from: number, to: number) => FormatResult | null
/** Every LF case of WU-03–WU-09 (text, selected range, operation). */
const LF_CASES: [string, string, number, number, Op][] = [
  ...(Object.keys(MARKS) as InlineKey[]).map(k => [`${k} wraps`, "甲乙\n文字\n丙丁", 3, 5, (t, x, a, b) => toggleInline(t, x, a, b, k)] as [string, string, number, number, Op]),
  ["bold merges", "一段**加粗**\n和普通文字", 0, 12, (t, x, a, b) => toggleInline(t, x, a, b, "bold")],
  ["bold off", "前\n**粗**后", 4, 5, (t, x, a, b) => toggleInline(t, x, a, b, "bold")],
  ["italic off", "前\n*斜*后", 3, 4, (t, x, a, b) => toggleInline(t, x, a, b, "italic")],
  ["bold fallback", "前\n前==叠==后", 3, 8, (t, x, a, b) => toggleInline(t, x, a, b, "bold")],
  ["bold across paragraphs", "一行\n\n二行", 0, 6, (t, x, a, b) => toggleInline(t, x, a, b, "bold")],
  ["bold at a cursor", "前\n后", 2, 2, (t, x, a, b) => toggleInline(t, x, a, b, "bold")],
  ["clear", "外**粗**\n==亮== [链](https://a.b) $x$ 尾**留**", 1, 33, clearInline],
  ["link add", "看\n这里吧", 2, 4, (t, x, a, b) => setLink(t, x, a, b, "https://a.b")],
  ["link edit", "看\n[这里](https://a.b)吧", 3, 5, (t, x, a, b) => setLink(t, x, a, b, "https://c.d")],
  ["link remove", "看\n[这里](https://a.b)吧", 3, 5, removeLink],
  ["heading 2", "一\n\n二\n三", 0, 6, (_t, x, a, b) => setHeading(x, a, b, 2)],
  ["heading 0", "## 一\n## 二", 0, 9, (_t, x, a, b) => setHeading(x, a, b, 0)],
  ...(["quote", "bullet", "ordered", "task"] as const).map(k => [`${k} on`, "一\n\n二\n三", 0, 6, (_t, x, a, b) => toggleBlock(x, a, b, k)] as [string, string, number, number, Op]),
  ["list switch", "- 一\n- 二", 0, 7, (_t, x, a, b) => toggleBlock(x, a, b, "ordered")],
  ["quote off", "> 一\n> 二", 0, 7, (_t, x, a, b) => toggleBlock(x, a, b, "quote")],
]

test("WU-10: every WU-03–WU-09 case replayed on a CRLF source gives the same result with CRLF kept", () => {
  const crlf = (s: string) => s.replace(/\n/g, "\r\n")
  for (const [name, text, from, to, op] of LF_CASES) {
    const lf = run(text, op(parseMarkdown(text), text, from, to))
    const source = crlf(text), r = formatSource(source, toSource(source, from), toSource(source, to), op)
    assert.ok(r, name)
    assert.equal(r!.text, crlf(lf.text), name)
    assert.equal(r!.text.slice(r!.selection.from, r!.selection.to), crlf(lf.selected), name)
    assert.equal(detectEol(r!.text), detectEol(source) === "lf" ? "lf" : "crlf", name)
  }
})

test("WU-10 / WU-45: inserted line breaks follow the document (CRLF only when the source is pure CRLF)", () => {
  const insertBreak: Op = (_t, _x, a) => ({ changes: [{ from: a, to: a, insert: "甲\n乙" }], selection: { from: a, to: a + 3 } })
  assert.equal(formatSource("a\r\nb", 0, 0, insertBreak)!.text, "甲\r\n乙a\r\nb")
  assert.equal(formatSource("a\nb", 0, 0, insertBreak)!.text, "甲\n乙a\nb")
  const mixed = formatSource("a\r\nb\nc", 0, 0, insertBreak)!
  assert.equal(mixed.text, "甲\n乙a\r\nb\nc", "mixed: insert \\n, keep existing endings")
  assert.equal(mixed.text.slice(mixed.selection.from, mixed.selection.to), "甲\n乙")
  const bold = formatSource("一\r\n二\n三", 5, 6, (t, x, a, b) => toggleInline(t, x, a, b, "bold"))!
  assert.equal(bold.text, "一\r\n二\n**三**")
})

test("WU-45: line-ending detection and offset conversion", () => {
  assert.equal(detectEol("a\nb"), "lf"); assert.equal(detectEol("a\r\nb\r\n"), "crlf"); assert.equal(detectEol("a\r\nb\nc"), "mixed"); assert.equal(detectEol("ab"), "lf")
  const crlf = "ab\r\ncd\r\nef"
  assert.equal(toLf(crlf), "ab\ncd\nef")
  for (let lf = 0; lf <= toLf(crlf).length; lf++) {
    const src = toSource(crlf, lf)
    assert.equal(fromSource(crlf, src), lf)
    assert.equal(crlf.slice(0, src).replace(/\r\n/g, "\n"), toLf(crlf).slice(0, lf))
  }
  assert.equal(toSource("abc", 2), 2); assert.equal(fromSource("abc", 2), 2)
  const mixed = "ab\r\ncd\nef\r\n\ng"
  assert.equal(toLf(mixed), "ab\ncd\nef\n\ng")
  for (let lf = 0; lf <= toLf(mixed).length; lf++) {
    const src = toSource(mixed, lf)
    assert.equal(fromSource(mixed, src), lf, `mixed ${lf}`)
    assert.equal(mixed.slice(0, src).replace(/\r\n/g, "\n"), toLf(mixed).slice(0, lf), `mixed ${lf}`)
  }
  assert.equal(fromSource(mixed, 3), 2, "between \\r and \\n maps before the line break")
})

/* ---------- review 1 (docs/630-markdown-wysiwyg-code-review.md 第 1 期) failing inputs ---------- */

/** Text with every inline mark removed by the parser's own view: the plain characters the author typed. */
const plain = (text: string) => {
  const marks: [number, number][] = []
  parseMarkdown(text).iterate({ enter: n => { if (/Mark$/.test(n.name) && !/^(QuoteMark|ListMark|HeaderMark)$/.test(n.name)) marks.push([n.from, n.to]) } })
  let out = "", at = 0
  for (const [a, b] of marks.sort((x, y) => x[0] - y[0])) { if (a >= at) { out += text.slice(at, a); at = b } }
  return out + text.slice(at)
}
const bold = (text: string, from: number, to: number) => toggleInline(parseMarkdown(text), text, from, to, "bold")

test("review 1 必须 1: an empty selection writes the empty pair and puts the cursor between it", () => {
  const r = bold("前后", 1, 1)!
  assert.equal(applyChanges("前后", r.changes), "前****后")
  assert.deepEqual(r.selection, { from: 3, to: 3 })
  const u = toggleInline(parseMarkdown("前后"), "前后", 1, 1, "underline")!
  assert.equal(applyChanges("前后", u.changes), "前<u></u>后"); assert.deepEqual(u.selection, { from: 4, to: 4 })
  const c = toggleInline(parseMarkdown("前后"), "前后", 2, 2, "code")!
  assert.equal(applyChanges("前后", c.changes), "前后``"); assert.deepEqual(c.selection, { from: 3, to: 3 })
  // A cursor inside an existing span of the format turns it off.
  assert.equal(run("前**粗**后", bold("前**粗**后", 4, 4)).text, "前粗后")
})

test("review 1 必须 4: inline formats over several blocks wrap each block's selected part", () => {
  const two = "一行\n\n二行", r = run(two, bold(two, 0, two.length))
  assert.equal(r.text, "**一行**\n\n**二行**")
  assert.equal(nodes(r.text).filter(n => n === "StrongEmphasis").length, 2)
  assert.equal(formatState(parseMarkdown(r.text), r.text, 0, r.text.length).bold, true, "every block bold → pressed")
  assert.equal(run(r.text, bold(r.text, 0, r.text.length)).text, two, "and toggles off")
  const half = "**一**\n\n二", h = run(half, bold(half, 0, half.length))
  assert.equal(h.text, "**一**\n\n**二**", "blocks already bold are left alone")
  assert.equal(formatState(parseMarkdown(half), half, 0, half.length).bold, false)
  assert.equal(run("# 标题\n正文", bold("# 标题\n正文", 0, 7)).text, "# **标题**\n**正文**")
  assert.equal(run("- a\n- b", bold("- a\n- b", 0, 7)).text, "- **a**\n- **b**")
  assert.equal(run("> 甲\n\n> 乙", bold("> 甲\n\n> 乙", 0, 8)).text, "> **甲**\n\n> **乙**")
  // A selection starting on a quote marker never moves the marker into the span.
  const q = "> 引用\n> 二"
  assert.equal(run(q, bold(q, 5, q.length)).text, "> 引用\n> **二**")
  const cells = "| a | b |\n| - | - |\n| c | d |"
  assert.equal(run(cells, bold(cells, 0, cells.length)).text, "| **a** | **b** |\n| - | - |\n| **c** | **d** |")
  // Nothing inline-formattable (code block, blank text) → null; math cannot span a line break → null.
  const fenced = "```\ncode\n```"
  assert.equal(bold(fenced, 4, 8), null)
  assert.equal(bold("a\n\n\nb", 2, 3), null)
  assert.equal(toggleInline(parseMarkdown("甲\n乙"), "甲\n乙", 0, 3, "math"), null)
})

test("review 1 建议: partial overlap with another format wraps outside that format's span", () => {
  const text = "前*斜体*后", r = run(text, bold(text, 0, 3))
  assert.equal(plain(r.text), "前斜体后", "no stray markers")
  const st = formatState(parseMarkdown(r.text), r.text, r.text.indexOf("斜"), r.text.indexOf("体") + 1)
  assert.equal(st.bold, true); assert.equal(st.italic, true)
  assert.equal(formatState(parseMarkdown(r.text), r.text, r.text.indexOf("前"), r.text.indexOf("前") + 1).bold, true)
  // Ending inside a link's text, starting inside a code span.
  const link = "看[这里](https://a.b)吧", l = run(link, bold(link, 0, 3))
  assert.equal(linkHref(parseMarkdown(l.text), l.text, l.text.indexOf("这"), l.text.indexOf("里") + 1), "https://a.b")
  assert.equal(formatState(parseMarkdown(l.text), l.text, l.text.indexOf("看"), l.text.indexOf("看") + 1).bold, true)
  const code = "甲`abc`乙", c = run(code, bold(code, 3, code.length))
  assert.equal(plain(c.text), "甲abc乙")
  assert.equal(formatState(parseMarkdown(c.text), c.text, c.text.indexOf("abc"), c.text.indexOf("abc") + 3).code, true)
})

test("review 1 建议: surrounding whitespace stays outside the markers", () => {
  assert.equal(run("word ", bold("word ", 0, 5)).text, "**word** ")
  assert.equal(run("word ", bold("word ", 0, 5)).selected, "word")
  assert.equal(run("文字 ", toggleInline(parseMarkdown("文字 "), "文字 ", 0, 3, "math")).text, "$文字$ ")
  assert.equal(run(" 前后\n", toggleInline(parseMarkdown(" 前后\n"), " 前后\n", 0, 4, "highlight")).text, " ==前后==\n")
})

test("review 1 建议: inline code around text with backticks uses a longer fence", () => {
  const code = (t: string) => run(t, toggleInline(parseMarkdown(t), t, 0, t.length, "code")).text
  assert.equal(code("a`b"), "``a`b``")
  assert.equal(code("`x"), "`` `x ``")
  assert.equal(code("a``b"), "```a``b```")
  for (const t of ["a`b", "`x", "a``b"]) {
    const out = code(t), tree = parseMarkdown(out)
    assert.equal(tree.topNode.firstChild?.firstChild?.name, "InlineCode", out)
    assert.equal(tree.topNode.firstChild?.firstChild?.to, out.length, out)
  }
})

test("review 1 建议: clearing code / math escapes characters that would become formats", () => {
  const clear = (t: string) => run(t, clearInline(parseMarkdown(t), t, 0, t.length)).text
  const out = clear("`**x**`")
  assert.equal(out, "\\*\\*x\\*\\*"); assert.deepEqual(nodes(out).filter(n => !/^Escape$/.test(n)), [])
  for (const t of ["`==a==`", "`<u>a</u>`", "`[a](https://b)`", "`~~a~~`", "$a_b_c$", "`a\\*b`"]) {
    const o = clear(t)
    assert.deepEqual(nodes(o).filter(n => n !== "Escape"), [], `${t} → ${o}`)
  }
  assert.equal(clear("`a\\*b`"), "a\\\\\\*b", "a literal backslash in code stays literal (\\\\ then \\*)")
  // Content that would start a block at the line start is escaped too.
  for (const t of ["`# x`", "**# x**", "`- a`", "`1. a`", "`> a`"]) {
    const o = clear(t)
    assert.deepEqual(nodes(o).filter(n => n !== "Escape"), [], `${t} → ${o}`)
  }
  // Elsewhere the text is untouched.
  assert.equal(clear("**粗** 和 ==亮=="), "粗 和 亮")
  assert.equal(clear('**"引号"**'), '"引号"', "characters that cannot start a block are not escaped")
})

test("review 1 建议: link addresses with spaces or brackets stay one destination", () => {
  for (const href of ["https://a.b/c d", "https://a.b/x(1", "https://a.b/(x)", "https://a.b/<x> y"]) {
    const t = "看这里吧", r = run(t, setLink(parseMarkdown(t), t, 1, 3, href))
    const f = r.text.indexOf("这"), got = linkHref(parseMarkdown(r.text), r.text, f, f + 2)
    assert.ok(got, `${href} → ${r.text}`)
    assert.equal(decodeURI(got!), href, `${href} → ${r.text}`)
    const edited = run(r.text, setLink(parseMarkdown(r.text), r.text, f, f + 2, "https://c.d/e f")).text
    assert.equal(linkHref(parseMarkdown(edited), edited, f, f + 2), "https://c.d/e f", edited)
  }
  assert.equal(run("看这里吧", setLink(parseMarkdown("看这里吧"), "看这里吧", 1, 3, "https://a.b")).text, "看[这里](https://a.b)吧", "plain addresses unchanged")
})

test("WU-06b (phase 7): stacking a format on the content of another one next to CJK text keeps both", () => {
  for (const [text, from, to, key, want] of [
    ["甲**乙丙**丁", 3, 5, "highlight", "甲==**乙丙**==丁"],
    ["前文**粗体**后", 4, 6, "italic", "前文***粗体***后"],
    ["前文**粗体**后", 4, 6, "underline", "前文<u>**粗体**</u>后"],
  ] as const) {
    const r = toggleInline(parseMarkdown(text), text, from, to, key)!, next = applyChanges(text, r.changes)
    assert.equal(next, want)
    const s = formatState(parseMarkdown(next), next, r.selection.from, r.selection.to)
    assert.equal(s.bold && s[key], true, `${want}: both pressed`)
  }
})
