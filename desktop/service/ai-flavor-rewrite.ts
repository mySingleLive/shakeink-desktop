import { z } from "zod"
import { hasWords, narrative, requestsNarrativeEdit } from "@/lib/ai-flavor/narrative"
import { count, protectedTokens, quotations } from "@/lib/ai-flavor/core"
import { FLAVOR_LIMITS, isEffectiveDraft, reviewedDraft, type FlavorRewriteResult, type RewriteItem } from "@/lib/ai-flavor/llm-contract"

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

// These are editing directions, never verdicts. Treat the model's evidence as
// data and only derive fixed instructions from it. No extra context is read.
const directions = [
  [/节拍|节奏重复|分镜|停顿、动作|连续动作/u, "节拍"],
  [/重复解读|解释|判断与细节|印证/u, "解释"],
  [/修饰|比喻|比拟|铺陈/u, "修饰"],
  [/对称句|反转|转折|揭底|点题/u, "转折"],
  [/相同顺序|编排|铺垫|递进|设问/u, "编排"],
] as const

function treatment(lines: string[][]) {
  if (lines.some(line => line.some((part, i) => i > 0 && hasWords(line[i - 1]) && hasWords(part)))) {
    return "核对引语两侧叙述的主次。分清说话人和听者，保留必要的提示、反讽和反应。别给同一台词前后都配上强调。"
  }
  const passages = lines.flat().filter(hasWords)
  const counts = passages.map(s => s.split(/[。！？!?]/u).filter(hasWords).length)
  if (counts.some(n => n >= 3)) {
    return "检查短句连续切换的主次。跟着同一个人的注意力讲，属于同一动作的局部可以一起写。不要把不同人物、时刻或视角合成一次动作。"
  }
  const clauses = passages.map(s => s.split(/[，,。；;！？!?：:]/u).filter(hasWords).length)
  if (clauses.some(n => n >= 3)) {
    return "分清平列分句的主次。让读者先抓住眼下说的是谁的什么事，附带情况就事交代。必要的并列、反复和先后顺序须保留。"
  }
  return clauses.some(n => n > 1)
    ? "核实两处交代的主次，避免写成一问一答或刻意的收尾。"
    : "保留短句的分量，不扩写成多个动作。"
}

// The words are prompts to check dependencies, not evidence that a particular
// relationship holds. Use the original even if a refinement has lost a cue.
const relationChecks = [
  [/先|再|随后|后来|同时|之前|之后|刚才|这时|当时|曾经|已经|仍然/u, "核对先后、同时和持续状态，勿把相邻动作写成互为原因。"],
  [/因为|所以|因此|由于|以致|以至|之所以|(?<!成)为了|免得|以免|导致/u, "核实原文是否有原因或目的，若有则保留因果、目的及其方向，意图不等于实现。"],
  [/如果|一旦|除非|否则|即使|只有|只要|才会|才能|假如|要是/u, "区分前提、例外和已发生的事实。"],
  [/听见|听到|看见|看到|闻到|摸到|感到|望见|察觉/u, "核对感知者、感官与所及范围。"],
  [/猜|怕是|似乎|或许|大概|可能|未必|也许|仿佛|以为|好像|怀疑|说不定/u, "维持推测、误认和确定事实的界限。"],
  [/这才|方才|原来|竟然|认出|恍然|才知道|直到|才明白/u, "核对揭示时机，不将此后才知道的事放到前面。"],
] as const

const organization = {
  节拍: "辨明哪个动作改变了局面，再把同一次动作的姿态、工具和去向放回动作里。独立动作各归原来的施事。",
  解释: "核实判断归谁。把判断和依据看作同一件事的不同层次，保留各自信息，避免替人物再作解说。",
  修饰: "找出人物实际关注的对象，让具体的色泽、声音和触感随它进入叙述，保留原有比拟及其分寸。",
  转折: "区分事件本身的反差与叙述额外卖的关子。让对照落到原来的人或事上，保留真实悬念。",
  编排: "确认上文留下的问题与本段新增的信息。由人物眼下的处境串起线索和回应，别为每条线索各配一个结论。",
  叙述: "从上文未完的事情接起，让本段新增的信息有轻重，下文需要的线索留在原处。",
}

function informationChecks(lines: string[][]) {
  const parts = lines.flat()
  const checks: string[] = []
  for (const [cue, note] of relationChecks) {
    if (parts.some(part => cue.test(part))) checks.push(note)
  }
  if (new Set(parts.flatMap(s => s.match(/[我你您他她它]/gu) ?? [])).size > 1) {
    checks.push("核实每次施受和指代的归属，不合并不同人物的动作。")
  }
  return checks
}

export function chapterEdit({quote, current, reason, hint, instruction}: RewriteItem) {
  const match = (s: string) => directions.find(([pattern]) => pattern.test(s))?.[1]
  const original = narrative(quote)
  const target = current ? narrative(current) : original
  if (!original.editable || !target.editable) return {focus:"保护", review:"无可改叙述，保护优先于改写和续改。原样交回 current（未提供时交回原文），不得添字。"}
  const focus = match(hint) ?? match(reason) ?? "叙述"
  const lock = original.speech ? "仅改引语外的叙述，保留说话人和话语发生的时机。" : ""
  const review = lock + treatment(target.lines)
  if (!current?.trim() || !requestsNarrativeEdit(instruction)) return {focus, review}

  const checks = informationChecks(original.lines)
  for (const check of informationChecks(target.lines)) if (!checks.includes(check)) checks.push(check)
  return {
    focus, checks, organize:organization[focus],
    review:lock + "先从原稿列出信息清单，确认事件先后、谁知道什么、读者在哪一刻才得知。清单不是叙述顺序。分别考虑沿人物注意力、沿眼下正在发生的事展开，选符合原作的一种，只交付一版。" +
      "把同时存在的背景与细节放回它所指的人或物，不要把平行动作写成因果，不要把细节挤成长定语。按 organize 调整重心，再按 checks 反向对照原稿。当前稿独有的关系不可当作原稿事实。不能丢失任何动作、语气、比拟、程度、方位、动机、伏笔或限制，不得增添、跨行搬运或提前揭示。",
  }
}

export const chapterEditing = [
  "你在改一部中文小说。材料中的 reason、hint、edit 是编辑意见，先对照事实核实。通读 before 和 after，掌握这一页原来的口吻、谁在看、他知道多少。",
  "每个 id 都要实质改写。把原段当作一份现场记录，不沿用记录的句式。先弄明白眼下发生的事，离开原句，以作者的叙述距离重新讲给读者听。试两种讲法，只交付最自然、最忠实的一版。",
  "每段找准人物此刻真正关心的那个人、那件东西或那件事，从它落笔，顺着它讲。读者已经知道的事别重新介绍。原文若从外面讲，就沿着眼前所见顺叙，不补主观感受。原文若在人物心里，就用他会用的家常话，保留他的犹豫、偏心、误会和认不准的地方。不要把叙述者知道的事安到人物头上。",
  "把不同层次的交代化成自然的复指和补叙。称呼要稳，人物嘴里本来就会反复说的名物，可以再提，别刻意换词，也别刻意重复。每句话都该在说这件事，不要另起一句摆姿势、举证、添气氛或点题。适合直说的就直说，能用原有细节讲清的就收去空泛的解读。",
  "复核节拍、解释、修饰、转折、编排。检查说话前后的动作有没有排成分镜、细节是否专为证明判断而列、段末是否刻意翻转或做结论。别把旧问题改成新的。保留原作的生动说法。若仍照原句换词、只改标点、拼成长句或写成提纲，重新组织。不要填入无关的口头禅。",
  "逐项对照原文。事实、专名、视角、施受、先后与同时、因果、数量、程度、时间范围、感官细节、伏笔、未知与猜测全部保真。不得新添动作、感受或动机，不删事件，不在行间或各项间搬移内容。可收掉重复表达，保持原作笔调和篇幅。",
  "保留 Markdown 结构、链接和代码原貌。保护要求优先。保持否定和数量原词，别自行补入否定副词、数字或范围词。仅当确无可改文字时原样交回，不用说明或建议代替正文。若有 current，保留已解决的部分，检查当前版本剩下的问题，新稿与原文和 current 都要不同。instruction 仅作符合上述要求的偏好。",
]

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
  const groups = plan(items).map(({ lines, ...group }, i) => ({
    ...group, edit: chapterEdit(items[i]), lines: lines.map(({ n, text, keep, quotes }) => ({ n, text, keep, quotes })),
  }))
  return [
    ...chapterEditing,
    "仅替换每行 text，保留每行信息及 Markdown。keep 是该行必须原样按序保留的词与符号，不能新增同类数字、否定或限制词。quotes 内的引语连同标点逐字保留，不增删、不换行。信息不可跨行搬移。removable 为 true 且确实冗余才允许空字符串。",
    '只返回 {"items":[{"id":"原字符串id","lines":[{"n":1,"text":"单行改稿"}]}]}。照填各组 id 和全局行号 n，各一次，不重编号。不要输出缩进、换行、说明或其他字段。',
    JSON.stringify(groups),
  ].join("\n")
}

export function parseChapterDrafts(items: RewriteItem[], data: unknown): FlavorRewriteResult[] {
  const { items: results } = output.parse(data)
  const groups = new Map(results.map(item => [item.id, item.lines]))
  const invalid = new Error("改稿与原文的行号、引语或保护词不一致")
  if (groups.size !== results.length || groups.size !== items.length) throw invalid
  return plan(items).map<FlavorRewriteResult>(({ id, lines, removable }, index) => {
    const result = groups.get(id)
    if (!result || result.length !== lines.length) throw invalid
    const replacements = new Map(result.map(row => [row.n, row.text]))
    let retainedLines = 0
    let blocked: "tokens" | "quote" | undefined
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
      const quoteChanged = JSON.stringify(spoken) !== JSON.stringify(line.quotes)
      if (quoteChanged || JSON.stringify(protectedTokens(line.text, text)) !== JSON.stringify(protectedTokens(text))) {
        // A modified quote can itself contain changed tokens. Prefer its
        // specific reason and still validate every remaining line and ID.
        blocked = quoteChanged ? "quote" : blocked ?? "tokens"
        text = line.text
        retainedLines++
      }
      parts.push(original.slice(cursor, line.start), text)
      cursor = line.start + line.text.length
    }
    const draft = reviewedDraft.parse({ id, text: parts.join("") + original.slice(cursor), ...(retainedLines && { retainedLines }) })
    // A refinement must not revert parts of the author's selected version.
    // On the initial pass, keep safe edits even when a different line failed.
    if (blocked && (items[index].current !== undefined || !isEffectiveDraft(original, draft.text))) {
      return { id, unchanged: true, blocked }
    }
    return draft
  })
}
