/**
 * docs/647 测试用例 §1（TC-U-01~07、TC-U-13、TC-U-14）：对话块描述符。
 * renderMarkdownBlocks 把顶层 \`\`\`mermaid 围栏变成 { kind: "diagram" }，其余仍是 { kind: "html" }。
 */
import test from "node:test"
import assert from "node:assert/strict"
import { renderMarkdown, renderMarkdownBlocks, type ChatBlock } from "../../src/lib/markdown"

const htmlOf = (block: ChatBlock | undefined, what: string) => {
  assert.ok(block, what)
  assert.equal(block.kind, "html", `${what}: kind`)
  return (block as { kind: "html"; html: string }).html
}
const diagramOf = (block: ChatBlock | undefined, what: string) => {
  assert.ok(block, what)
  assert.equal(block.kind, "diagram", `${what}: kind`)
  return (block as { kind: "diagram"; source: string }).source
}

test("TC-U-01: 顶层 mermaid 围栏 → diagram 描述符，source 不含围栏行与尾随换行", () => {
  const blocks = renderMarkdownBlocks("前文\n\n\`\`\`mermaid\nflowchart LR\n  A --> B\n\`\`\`\n\n后文")
  assert.equal(blocks.length, 3)
  assert.equal(htmlOf(blocks[0], "前文"), "<p>前文</p>\n")
  assert.deepEqual(blocks[1], { kind: "diagram", source: "flowchart LR\n  A --> B" })
  assert.equal(htmlOf(blocks[2], "后文"), "<p>后文</p>\n")
})

test("TC-U-02: 非 mermaid 代码块仍是 html（js 高亮；无语言块不带 class，行为未变）", () => {
  const blocks = renderMarkdownBlocks("\`\`\`js\nconst a = 1\n\`\`\`\n\n\`\`\`\nplain\n\`\`\`")
  assert.equal(blocks.length, 2)
  assert.match(htmlOf(blocks[0], "js"), /<pre><code class="[^"]*hljs language-js/)
  assert.match(htmlOf(blocks[1], "无语言"), /<pre><code>plain\n<\/code><\/pre>/)
})

test("TC-U-03: 列表 / 引用里的 mermaid 围栏不渲染", () => {
  const blocks = renderMarkdownBlocks("- 列表项\n\n  \`\`\`mermaid\n  flowchart LR\n    A --> B\n  \`\`\`\n\n> 引用\n>\n> \`\`\`mermaid\n> flowchart LR\n>   A --> B\n> \`\`\`")
  assert.ok(blocks.every(b => b.kind === "html"), JSON.stringify(blocks))
})

test("TC-U-04: 未闭合围栏（流式中间态）→ diagram，source 到文末", () => {
  const blocks = renderMarkdownBlocks("说明\n\n\`\`\`mermaid\nflowchart LR\n  A[报名] --> B")
  assert.equal(blocks.length, 2)
  assert.equal(diagramOf(blocks[1], "未闭合"), "flowchart LR\n  A[报名] --> B")
})

test("TC-U-05: 语言写法 Mermaid / mermaid extra 不渲染（与编辑器精确匹配一致）", () => {
  for (const info of ["Mermaid", "mermaid extra"]) {
    const blocks = renderMarkdownBlocks("\`\`\`" + info + "\nflowchart LR\n  A --> B\n\`\`\`")
    assert.equal(blocks.length, 1, info)
    assert.equal(blocks[0].kind, "html", info)
  }
})

test("TC-U-06: 混排顺序与缓存稳定（连续两次调用一致，非图表块与旧输出一致）", () => {
  const source = "# 标题\n\n| 列 | 值 |\n| --- | --- |\n| 甲 | 1 |\n\n- 列表\n\n\`\`\`mermaid\ntimeline\n  第一阶段 : 事件\n\`\`\`\n\n> 引用"
  const first = renderMarkdownBlocks(source), second = renderMarkdownBlocks(source)
  assert.deepEqual(second, first)
  assert.equal(first.length, 5)
  assert.match(htmlOf(first[0], "标题"), /^<h1>标题<\/h1>/)
  assert.match(htmlOf(first[1], "表格"), /<table>/)
  assert.match(htmlOf(first[2], "列表"), /<ul>/)
  assert.deepEqual(first[3], { kind: "diagram", source: "timeline\n  第一阶段 : 事件" })
  assert.match(htmlOf(first[4], "引用"), /<blockquote>/)
})

test("TC-U-07: renderMarkdown 不变（预览 / 评论 / 导入仍把 mermaid 渲染成代码块）", () => {
  const html = renderMarkdown("\`\`\`mermaid\nflowchart LR\nA-->B\n\`\`\`")
  assert.match(html, /<pre><code class="[^"]*language-mermaid/)
})

test("TC-U-13: 围栏边界（四反引号 / 空围栏 / 多个 mermaid 块 / 顺序）", () => {
  const four = renderMarkdownBlocks("\`\`\`\`mermaid\nflowchart LR\n  A --> B\n\`\`\`\`")
  assert.deepEqual(four, [{ kind: "diagram", source: "flowchart LR\n  A --> B" }])
  const empty = renderMarkdownBlocks("\`\`\`mermaid\n\`\`\`")
  assert.deepEqual(empty, [{ kind: "diagram", source: "" }])
  const many = renderMarkdownBlocks("甲\n\n\`\`\`mermaid\nflowchart LR\n  A --> B\n\`\`\`\n\n乙\n\n\`\`\`mermaid\ntimeline\n  阶段 : 事件\n\`\`\`")
  assert.deepEqual(many.map(b => b.kind), ["html", "diagram", "html", "diagram"])
  assert.equal(diagramOf(many[1], "第一张"), "flowchart LR\n  A --> B")
  assert.equal(diagramOf(many[3], "第二张"), "timeline\n  阶段 : 事件")
})

test("TC-U-14: blockCache 淘汰后输出不变", () => {
  const expected = renderMarkdownBlocks("段落 0")
  for (let i = 1; i <= 300; i++) renderMarkdownBlocks(`段落 ${i}`)
  assert.deepEqual(renderMarkdownBlocks("段落 0"), expected)
})
