import { z } from "zod"
import { count, protectedTokens, quotations } from "@/lib/ai-flavor/core"
import { FLAVOR_LIMITS, rewriteResponse, type FlavorDraft, type RewriteItem } from "@/lib/ai-flavor/llm-contract"

const { items: maxItems, quote: maxLength } = FLAVOR_LIMITS
const output = z.strictObject({
  items: z.array(z.strictObject({
    id: z.string().min(1).max(200),
    lines: z.array(z.strictObject({
      n: z.int().positive(),
      text: z.string().max(maxLength).regex(/^[^\u0000-\u0008\u000a-\u001f\u0085\u2028\u2029]*$/u),
    })).min(1).max(maxLength),
  })).min(1).max(maxItems),
})

// Only send the editable text. Keep offsets, line endings and surrounding spaces on this side.
function plan(items: RewriteItem[]) {
  let n = 0
  return items.map(({ id, quote, before, after, reason, hint, current, instruction }) => {
    const stack: string[] = []
    const lines = []
    for (const match of quote.matchAll(/[^\r\n\u0085\u2028\u2029]+/gu)) {
      const text = match[0].trim()
      if (!text) continue
      const start = match.index + match[0].indexOf(text)
      lines.push({ start, n: ++n, text, keep: protectedTokens(text), quotes: quotations(text, stack) })
    }
    const removable = lines.length === 1 && count(quote) < 80 && quote === lines[0].text
    return { id, before, after, reason, hint, current, instruction, removable, lines }
  })
}

export function chapterRewritePrompt(items: RewriteItem[]): string {
  const groups = plan(items).map(({ lines, ...group }) => ({
    ...group, lines: lines.map(({ n, text, keep, quotes }) => ({ n, text, keep, quotes })),
  }))
  return [
    "做一遍中文小说精修，先把全部行连同上下文当作一段小说默读。读清这个人打哪儿来，心里惦记什么，哪些意思他不会说出口。维持原作的用词习惯和叙述距离。reason、hint 是一个编辑的看法，逐处核实，可以否决。",
    "成组标记只用来定位。在每组挑一两个最妨碍阅读的句群动笔，其余行原样交回。找本该一气呵成却被解释打断的动作，把它接起来。连续特写一样重时，把次要交代放回人的视线和行事顺序。能从动作读出的旁白，收掉重复的意思。保留有味道的说法、具体名物与人物自己的迟疑。",
    "信息不可损失。逐项对照原文的施受、地点、因果、数量、物件归属、可见可闻的细节、伏笔、未知与猜测。分清平常与眼下、先后与同时、仅有与还有，保全原文的时间和范围限定。禁止补写新事实、新动作或新感受，不能改变画面。篇幅尽量接近原文。",
    "收笔前连上下行再读。指代含混、动作衔接生硬、无故倒装、换词更书面、碎句或分号增多、前后重复，都要重修。有疑问就保留原句。宁可改少，也不要把好句改淡。",
    "仅替换每行 text，保留每行信息及 Markdown。keep 是该行必须原样按序保留的词与符号，不能新增同类数字、否定或限制词。quotes 内的引语连同标点逐字保留，不增删、不换行。信息不可跨行搬移。removable 为 true 且确实冗余才允许空字符串。",
    "若有 current，从这个版本继续优化，instruction 仅作为符合原文约束的写作偏好。交稿前对照原行自查，冲突时该行照抄原文。",
    '只返回 {"items":[{"id":"原字符串id","lines":[{"n":1,"text":"单行改稿"}]}]}。照填各组 id 和全局行号 n，各一次，不重编号。不要输出缩进、换行、说明或其他字段。',
    JSON.stringify(groups),
  ].join("\n")
}

export function parseChapterDrafts(items: RewriteItem[], data: unknown): FlavorDraft[] {
  const { items: results } = output.parse(data)
  const groups = new Map(results.map(item => [item.id, item.lines]))
  const invalid = new Error("改稿与原文的行号、引语或保护词不一致")
  if (groups.size !== results.length || groups.size !== items.length) throw invalid
  const drafts = plan(items).map(({ id, lines, removable }, index) => {
    const result = groups.get(id)
    if (!result || result.length !== lines.length) throw invalid
    const replacements = new Map(result.map(row => [row.n, row.text]))
    let retainedLines = 0
    const original = items[index].quote
    const stack: string[] = []
    const parts = []
    let cursor = 0
    for (const line of lines) {
      let text = replacements.get(line.n)
      if (text === undefined || (!text && !removable) || text !== text.trim()) throw invalid
      // A rejected proposal cannot change the quote state of subsequent lines.
      const spoken = quotations(text, [...stack])
      quotations(line.text, stack)
      if (JSON.stringify(spoken) !== JSON.stringify(line.quotes)
        || JSON.stringify(protectedTokens(line.text, text)) !== JSON.stringify(protectedTokens(text))) {
        if (items[index].current !== undefined) throw invalid
        text = line.text
        retainedLines++
      }
      parts.push(original.slice(cursor, line.start), text)
      cursor = line.start + line.text.length
    }
    return { id, text: parts.join("") + original.slice(cursor), ...(retainedLines && { retainedLines }) }
  })
  if (drafts.some(d => d.retainedLines) && drafts.every((d,i) => d.text === items[i].quote)) throw invalid
  return rewriteResponse.shape.items.parse(drafts)
}
