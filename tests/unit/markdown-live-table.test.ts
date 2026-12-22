import test from "node:test"
import assert from "node:assert/strict"

// docs/630 test cases §1.2 (WU-20–WU-27): table model. Cell DOM ↔ Markdown runs in the browser (WB-82).
import {
  parseTable, serializeTable, splitRow, cellRange, normRange, rangeTable, tableHtml, pastedTable, rangeOutput, applyCells,
  cellHas, cellWrap, cellClear, cellHtml, cellMap, cellTyped, cellSlice, runEdge, runOffset, type TableModel,
} from "../../src/components/editor/live/table/model"

const SMALL = "| 势力 | 所在 | 立场 |\n| --- | :---: | ---: |\n| 天衡宗 | 北境 | **守序** |\n| 赤霄王朝 | 中州 | 中立 |"

test("WU-20: parse / serialize round trip, alignment, escaped pipes, ragged rows, rows without outer pipes", () => {
  const t = parseTable(SMALL)
  assert.deepEqual(t.header, ["势力", "所在", "立场"])
  assert.deepEqual(t.align, [null, "center", "right"])
  assert.deepEqual(t.rows[0], ["天衡宗", "北境", "**守序**"])
  assert.equal(serializeTable(t), SMALL)
  const odd = parseTable("a | b\n:--|--\n1 \\| 2 | 3\n4")
  assert.deepEqual(odd.header, ["a", "b"]); assert.deepEqual(odd.align, ["left", null])
  assert.deepEqual(odd.rows, [["1 \\| 2", "3"], ["4", ""]])
  assert.equal(serializeTable(odd), "| a | b |\n| :--- | --- |\n| 1 \\| 2 | 3 |\n| 4 |  |")
  // A pipe is escaped only by an odd number of backslashes (`\\\\|` is a backslash, then a cell edge).
  assert.deepEqual(splitRow("| a\\\\| b |"), ["a\\\\", "b"])
  assert.deepEqual(splitRow("| a\\\\\\| b |"), ["a\\\\\\| b"])
  assert.deepEqual(splitRow("| a | b \\|"), ["a", "b \\|"], "a trailing escaped pipe is cell text, not the row's edge")
  assert.deepEqual(splitRow("| a | b \\\\|"), ["a", "b \\\\"])
  // Cells beyond the header are kept when the table is written back.
  const extra = "| a |\n| --- |\n| 1 | 2 |"
  assert.deepEqual(parseTable(extra).rows, [["1", "2"]])
  assert.equal(serializeTable(parseTable(extra)), extra)
  // A raw pipe in a cell is written escaped so the row keeps its cells.
  assert.equal(serializeTable({ header: ["a|b", "c\\|d"], align: [null, null], rows: [["x\\\\|y", "多\n行"]] }), "| a\\|b | c\\|d |\n| --- | --- |\n| x\\\\\\|y | 多 行 |")
})

test("WU-21: cellRange gives the trimmed source range of a cell", () => {
  for (const [row, col, text] of [[-1, 0, "势力"], [-1, 2, "立场"], [0, 2, "**守序**"], [1, 0, "赤霄王朝"]] as const) {
    const r = cellRange(SMALL, row, col)!
    assert.equal(SMALL.slice(r[0], r[1]), text)
  }
  const esc = "| a | b |\n| - | - |\n| x \\| y | z |", r = cellRange(esc, 0, 0)!
  assert.equal(esc.slice(r[0], r[1]), "x \\| y")
  const bare = "a | b\n--|--\n1 | 2", r2 = cellRange(bare, 0, 1)!
  assert.equal(bare.slice(r2[0], r2[1]), "2")
  const slice = (src: string, row: number, col: number) => { const r = cellRange(src, row, col); return r && src.slice(r[0], r[1]) }
  const tail = "| a | b |\n| - | - |\n| x | y \\|"
  assert.equal(slice(tail, 0, 1), "y \\|", "row ending in an escaped pipe")
  const bs = "| a | b |\n| - | - |\n| x\\\\| y |"
  assert.equal(slice(bs, 0, 0), "x\\\\"); assert.equal(slice(bs, 0, 1), "y")
  const tabs = "| a | b |\n| - | - |\n|\tx\t|\ty |"
  assert.equal(slice(tabs, 0, 0), "x"); assert.equal(slice(tabs, 0, 1), "y")
  assert.equal(slice(SMALL, 0, 3), null)
})

test("WU-22: copied cells become a standalone table (first row is the header, column alignment kept)", () => {
  const t = parseTable(SMALL), shape = (ar: number, ac: number, fr: number, fc: number) => serializeTable(rangeTable(t, normRange({ ar, ac, fr, fc })))
  assert.equal(shape(-1, 0, 0, 1), "| 势力 | 所在 |\n| --- | :---: |\n| 天衡宗 | 北境 |")
  assert.equal(shape(0, 1, 1, 2), "| 北境 | **守序** |\n| :---: | ---: |\n| 中州 | 中立 |")
  assert.equal(shape(0, 0, 0, 2), "| 天衡宗 | 北境 | **守序** |\n| --- | :---: | ---: |")
  assert.equal(shape(-1, 2, 1, 2), "| 立场 |\n| ---: |\n| **守序** |\n| 中立 |")
  assert.equal(shape(1, 1, 1, 1), "| 中州 |\n| :---: |")
  assert.equal(shape(1, 2, -1, 0), SMALL, "any drag direction; the whole table is identical")
})

test("WU-23: HTML table escapes text and keeps only safe link protocols", () => {
  const t: TableModel = { header: ["<b>", "a&b"], align: ["center", null], rows: [["[x](https://a.b)", "[y](javascript:alert(1))"], ["[z](shakeink://n/1)", "**粗**"]] }
  const html = tableHtml(t)
  assert.match(html, /^<table><thead><tr><th style="text-align:center">&lt;b&gt;<\/th><th>a&amp;b<\/th><\/tr><\/thead><tbody>/)
  assert.match(html, /<a href="https:\/\/a\.b">x<\/a>/)
  assert.match(html, /<a href="shakeink:\/\/n\/1">z<\/a>/)
  assert.doesNotMatch(html, /javascript:alert|href="javascript/)
  assert.match(html, /<td>y<\/td>/, "an unsafe link is written as plain text")
  assert.match(html, /<strong>粗<\/strong>/)
  assert.doesNotMatch(cellHtml("[y](javascript:alert(1))"), /<a /, "cell DOM uses the same filter")
})

test("WU-24: pasted text is a table only with a header row and a delimiter row", () => {
  assert.ok(pastedTable("| a | b |\n| --- | :-: |\n| 1 | 2 |"))
  assert.ok(pastedTable("\n\n| a |\n| --- |\n\n"))
  assert.equal(pastedTable("| a | b |\n| 1 | 2 |"), null)
  assert.equal(pastedTable("前言\n| a |\n| --- |"), null)
  assert.equal(pastedTable("| a |\n| --- |\n不是表格行"), null)
  assert.equal(pastedTable("纯文字"), null)
  assert.equal(pastedTable("| a | b |\n| --- |\n| 1 | 2 |"), null, "header and delimiter row must have the same number of cells")
  assert.equal(pastedTable("| a |\n| --- | --- |"), null)
})

test("WU-25: AI output for a cell range must keep its rows and columns", () => {
  const range = normRange({ ar: 0, ac: 1, fr: 1, fc: 2 })
  assert.deepEqual(rangeOutput("| 北境雪原 | 守序 |\n| 中州腹地 | 中立 |", range), [["北境雪原", "守序"], ["中州腹地", "中立"]])
  assert.deepEqual(rangeOutput("| 北境雪原 | 守序 |\n| --- | --- |\n| 中州腹地 | 中立 |", range), [["北境雪原", "守序"], ["中州腹地", "中立"]], "a delimiter row is ignored")
  assert.equal(rangeOutput("| 北境雪原 | 守序 |", range), null)
  assert.equal(rangeOutput("| 北境雪原 |\n| 中州腹地 |", range), null)
  // A data row of dashes is not a delimiter row.
  assert.deepEqual(rangeOutput("| - | - |\n| 中州 | 中立 |", range), [["-", "-"], ["中州", "中立"]])
  assert.deepEqual(rangeOutput("| -- | 守序 |\n| :---: | ---: |\n| 中州 | 中立 |", range), [["--", "守序"], ["中州", "中立"]])
  const t = parseTable(SMALL)
  applyCells(t, range, [["北境雪原", "守序"], ["中州腹地", "中立"]])
  assert.equal(serializeTable(t).split("\n")[2], "| 天衡宗 | 北境雪原 | 守序 |")
  // A mismatched output leaves the table source unchanged (the caller only applies non-null cells).
  for (const bad of ["| 北境雪原 | 守序 |", "| 北境雪原 |\n| 中州腹地 |", "| a | b | c |\n| d | e | f |", ""]) {
    const before = parseTable(SMALL), cells = rangeOutput(bad, range)
    assert.equal(cells, null, bad)
    if (cells) applyCells(before, range, cells)
    assert.equal(serializeTable(before), SMALL, bad)
  }
})

test("WU-26: whole-cell formats", () => {
  assert.equal(cellHas("**x**", "bold"), true); assert.equal(cellHas("**x**", "italic"), false)
  assert.equal(cellHas("*x*", "italic"), true); assert.equal(cellHas("***x***", "italic"), true); assert.equal(cellHas("***x***", "bold"), true)
  assert.equal(cellWrap("x", "bold", true), "**x**"); assert.equal(cellWrap("**x**", "bold", true), "**x**", "no double wrap")
  assert.equal(cellWrap("**x**", "bold", false), "x"); assert.equal(cellWrap("", "bold", true), "", "empty cells stay empty")
  assert.equal(cellWrap("x", "underline", true), "<u>x</u>"); assert.equal(cellWrap("x", "math", true), "$x$")
  assert.equal(cellClear("**[a](u)** ==b== <u>c</u> `d` $e$ ~~f~~ *g*"), "a b c d e f g")
  // Several spans of the same format are not one whole-cell format.
  for (const [md, key] of [["*甲*和*乙*", "italic"], ["**甲**和**乙**", "bold"], ["`a` 和 `b`", "code"], ["==a==和==b==", "highlight"], ["$a$ 和 $b$", "math"]] as const) {
    assert.equal(cellHas(md, key), false, md)
    assert.equal(cellWrap(md, key, false), md, `${md} off is a no-op`)
  }
  assert.equal(cellWrap("*甲*和*乙*", "italic", true), "*甲和乙*", "on merges the spans")
  assert.equal(cellWrap("**甲**和**乙**", "bold", true), "**甲和乙**")
  assert.equal(cellWrap("***x***", "bold", false), "*x*"); assert.equal(cellWrap("***x***", "italic", false), "**x**")
  assert.equal(cellHas("<strong>粗</strong>", "bold"), true); assert.equal(cellWrap("<strong>粗</strong>", "bold", false), "粗")
  // Spaces: `* x *` is not italic; wrapping keeps the markers next to the text.
  assert.equal(cellHas("* x *", "italic"), false)
  assert.equal(cellHas("**x** ", "bold"), true)
  assert.equal(cellWrap(" x ", "bold", true), " **x** ")
  assert.equal(cellWrap("a b", "strike", true), "~~a b~~")
  assert.equal(cellWrap("a`b", "code", true), "``a`b``")
  // Clearing keeps escaped and literal characters as the reader sees them.
  assert.equal(cellClear("\\*注\\*"), "\\*注\\*")
  assert.equal(cellClear("$5 和 $6"), "$5 和 $6")
  assert.equal(cellClear("_斜_ __粗__ ~删~"), "斜 粗 删")
  assert.equal(cellClear("`a*b*c`"), "a\\*b\\*c")
  assert.equal(cellClear("`a\\|b`"), "a\\|b", "an escaped pipe stays escaped")
  assert.equal(cellClear("纯文字"), "纯文字")
})

test("WU-27: cell Markdown → HTML for display", () => {
  assert.equal(cellHtml("**粗** *斜* ~~删~~ `码` <u>下</u> ==亮== $x$ a\\|b"),
    '<strong>粗</strong> <em>斜</em> <del>删</del> <code>码</code> <u>下</u> <mark>亮</mark> <span class="math">x</span> a|b')
  assert.equal(cellHtml("<script>x</script>"), "&lt;script&gt;x&lt;/script&gt;")
  assert.equal(cellHtml("<strong>粗</strong>"), "<strong>粗</strong>", "the HTML fallback tags of the format tools render")
  assert.equal(cellHtml("[链](https://a.b)"), '<a href="https://a.b">链</a>')
  assert.equal(cellHtml("[**粗**链](https://a.b)"), '<a href="https://a.b"><strong>粗</strong>链</a>')
  // Later rules never rewrite a link address.
  assert.equal(cellHtml("[x](https://a.b/$c$)"), '<a href="https://a.b/$c$">x</a>')
  assert.equal(cellHtml("[x](https://a.b/?a==b==c)"), '<a href="https://a.b/?a==b==c">x</a>')
  assert.equal(cellHtml("[x](https://a.b/**c**)"), '<a href="https://a.b/**c**">x</a>')
  assert.equal(cellHtml('[x](https://a.b/"q")'), '<a href="https://a.b/&quot;q&quot;">x</a>')
  // Escapes show their character; code stays literal; `$5 和 $6` is not math.
  assert.equal(cellHtml("\\*注\\* \\$5"), "*注* $5")
  assert.equal(cellHtml("`**x**` `a\\|b`"), "<code>**x**</code> <code>a|b</code>")
  assert.equal(cellHtml("$5 和 $6"), "$5 和 $6")
  assert.equal(cellHtml("_斜_ __粗__ ~删~"), "<em>斜</em> <strong>粗</strong> <del>删</del>")
  // Markdown direction of the round trip: `|` is written `\\|`, a line break becomes a space (DOM → Markdown is WB-82).
  const t = parseTable(serializeTable({ header: ["甲|乙"], align: [null], rows: [["一\n二"]] }))
  assert.deepEqual(t.header, ["甲\\|乙"]); assert.deepEqual(t.rows, [["一 二"]])
  assert.equal(cellHtml(t.header[0]), "甲|乙")
})

test("689: only parsed bare breaks split table text; editing the second line preserves spelling and marks", () => {
  const md = "甲<BR />乙<br/>丙<br>丁", map = cellMap(md)
  assert.equal(cellHtml(md), "甲<br>乙<br>丙<br>丁")
  assert.deepEqual(map.runs.map(r => r.text), ["甲", "乙", "丙", "丁"])
  assert.equal(runOffset(map, 1, 0, "start"), md.indexOf("乙"))
  assert.equal(runOffset(map, 0, 1, "end"), 1)
  assert.equal(cellSlice(map, 0, runOffset(map, 1, 1, "end")), "甲<BR />乙")
  assert.equal(cellTyped(map, ["甲","乙加","丙","丁"]), "甲<BR />乙加<br/>丙<br>丁")
  assert.equal(cellTyped(map, ["甲","乙","丙","丁"], [], [1]), "甲<BR />乙丙<br>丁")
  assert.equal(cellTyped(cellMap("**<br>**"), [], [], [0]), "")
  assert.equal(cellTyped(cellMap("前"), ["前<br>"]), "前\\<br>")
  assert.equal(cellHtml("**甲。**乙<br>**她细心。**听"), "<strong>甲。</strong>乙<br><strong>她细心。</strong>听")
  assert.equal(cellHtml("<STRONG>甲<br><br />乙</STRONG>"), "<strong>甲<br><br>乙</strong>")
  assert.equal(cellHtml("<b>甲</b><i>乙</i><s>丙</s>"), "<strong>甲</strong><em>乙</em><del>丙</del>")
  assert.equal(cellClear("**甲**<BR />**乙**"), "甲<BR />乙")
  assert.match(tableHtml(parseTable("| 甲 |\n| --- |\n| 前<br>后 |")), /<td>前<br>后<\/td>/)
})

test("689: cell breaks reject attributes, code and escaped or unknown tags", () => {
  for (const md of ["<br onclick=bad>", "<br x>", "<brx>", "</br>", "<constructor>甲</constructor>", "<img src=x>"]) {
    assert.equal(cellHtml(md), md.replaceAll("<", "&lt;").replaceAll(">", "&gt;"))
    assert.equal(cellMap(md).runs.map(r => r.text).join(""), md)
  }
  assert.equal(cellHtml("\\<br>"), "&lt;br&gt;")
  assert.equal(cellHtml("`<br>`"), "<code>&lt;br&gt;</code>")
})

/** Rendered text of cell HTML (tags removed, the entities cellHtml writes decoded). */
const shown = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&")
/** Cells whose source the old DOM → Markdown rewrite changed (code review 8+3 M1, probe4). */
const M1_CELLS = ["\\*注\\*", "``a`b``", "`` `a` ``", "[x](<a b>)", "[x](./a.md)", "[x](mailto:a@b.c)", "&lt;u&gt;x&lt;/u&gt;", "<b>粗</b>", "<https://a.b>",
  "a_b_c", "**粗**和*斜*", "a \\\\ b", "1\\. 不是列表", "\\# 非标题", "$x$", "a\\|b", "`a\\|b`", "[**粗**链](https://a.b)", "~~删~~", "==高=="]

test("WU-27b (code review 8+3 M1): cell map — rendered text runs ↔ cell source; typing changes only the typed range", () => {
  for (const md of M1_CELLS) {
    const m = cellMap(md)
    // One run per DOM text node: the runs are exactly the cell's rendered text.
    assert.equal(m.runs.map(r => r.text).join(""), shown(cellHtml(md)), md)
    for (const r of m.runs) assert.equal(r.starts.length, r.text.length, md)
    // Typing at the end of the last run (and at the start of the first) adds only the typed character.
    const end = m.runs.map(r => r.text); end[end.length - 1] += "甲"
    const atEnd = cellTyped(m, end)
    assert.equal(atEnd.replace("甲", ""), md, `end of ${md} → ${atEnd}`); assert.ok(atEnd.includes("甲"))
    const start = m.runs.map(r => r.text); start[0] = "乙" + start[0]
    const atStart = cellTyped(m, start)
    assert.equal(atStart.replace("乙", ""), md, `start of ${md} → ${atStart}`)
    // Nothing changed: the source is returned as is.
    assert.equal(cellTyped(m, m.runs.map(r => r.text)), md)
  }
  // Typed Markdown characters stay literal text (probe P3), but are left unescaped when they cannot change the rendering.
  assert.equal(shown(cellHtml(cellTyped(cellMap("2"), ["2*3*4"]))), "2*3*4")
  assert.equal(cellHtml(cellTyped(cellMap("2"), ["2*3*4"])), "2*3*4", "not italic")
  assert.equal(cellTyped(cellMap("a_b"), ["a_b_c"]), "a_b_c")
  assert.equal(cellTyped(cellMap("x"), ["x|y"]), "x\\|y", "a typed pipe is escaped (cell edge)")
  // Deletions: inside an escape, a whole formatted span (marks go with it), nested spans.
  assert.equal(cellTyped(cellMap("\\*注\\*"), ["*注"]), "\\*注")
  assert.equal(cellTyped(cellMap("**粗**体"), ["", "体"]), "体")
  assert.equal(cellTyped(cellMap("***粗***"), [""]), "")
  assert.equal(cellTyped(cellMap("[链](https://a.b)后"), ["", "后"]), "后")
  // A backtick typed into code re-fences the code span.
  assert.equal(cellHtml(cellTyped(cellMap("`a`"), ["a`b"])), "<code>a`b</code>")
  // Text nodes the browser adds (no run): placed by the widget with runEdge, inside or outside the neighbouring span.
  assert.equal(cellTyped(cellMap(""), [], [{ at: 0, text: "新", kind: "text" }]), "新")
  const bold = cellMap("**粗**")
  assert.equal(runEdge(bold, 0, "after", false), 3); assert.equal(runEdge(bold, 0, "after", true), 5); assert.equal(runEdge(bold, 0, "before", true), 0)
  assert.equal(cellHtml(cellTyped(bold, ["粗"], [{ at: runEdge(bold, 0, "after", true), text: "*", kind: "text" }])), "<strong>粗</strong>*")
  // Non-breaking spaces the browser types are written as spaces.
  assert.equal(cellTyped(cellMap("a"), ["a b"]), "a b")
})

test("WU-27c (code review 8+3 M1 / S6): copying part of a cell gives its source, with the formats around the fragment", () => {
  const slice = (md: string, run: number, a: number, b: number, run2 = run) => { const m = cellMap(md); return cellSlice(m, runOffset(m, run, a, "start"), runOffset(m, run2, b, "end")) }
  assert.equal(slice("\\*注\\*", 0, 0, 3), "\\*注\\*")
  assert.equal(slice("**粗体**", 0, 0, 1), "**粗**", "probe P8")
  assert.equal(slice("**粗**体", 0, 0, 1, 1), "**粗**体")
  assert.equal(slice("前**粗**", 0, 0, 1, 1), "前**粗**")
  assert.equal(slice("[链接](https://a.b)", 0, 0, 1), "[链](https://a.b)")
  assert.equal(slice("`a\\|b`", 0, 0, 3), "`a\\|b`")
  assert.equal(slice("&lt;u&gt;", 0, 0, 3), "&lt;u&gt;")
})
