import { GFM, parser } from "@lezer/markdown"

export type Kind = "chapter" | "character" | "item" | "scene" | "world" | "setting" | "foreshadow"
export type Field = { field: string; label: string; text: string }
export type Range = { start: number; end: number }
export type Scoped = Field & { offset: number }
type Note = { field: string; quote: string; title: string; reason: string; hint: string; index?: number }
type Segment = Range & { label: 0 | 1 | 2; confidence: number | null }
export type Finding = Note & Range & { id: string; label?: Segment["label"]; confidence?: number | null }
export type Change = Finding & { text: string; retainedLines?: number }

const splitPair = (s: string, at: number) => /[\uD800-\uDBFF]/.test(s.charAt(at-1)) && /[\uDC00-\uDFFF]/.test(s.charAt(at))
function valid(s: string, start: number, end: number) {
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= 0 && start < end && end <= s.length && !splitPair(s, start) && !splitPair(s, end)
}
export function scopeFields(fields: Field[], scope: string, selection?: Range | null): Scoped[] {
  if (scope === "selection") {
    const f = fields[0]
    if (!selection || fields.length !== 1 || !valid(f.text, selection.start, selection.end)) throw new Error("选区已失效，请重新选择。")
    return [{ ...f, text: f.text.slice(selection.start, selection.end), offset: selection.start }].filter(f => f.text.trim())
  }
  return fields.filter(f => (scope === "all" || f.field === scope) && f.text.trim()).map(f => ({ ...f, offset: 0 }))
}
export function count(s: string) {
  let length = 0
  for (const char of s) if (!/\s/u.test(char)) length++
  return length
}
function byField<T extends { field: string }>(rows: T[]) {
  const groups = new Map<string, T[]>()
  for (const row of rows) {
    const group = groups.get(row.field)
    if (group) group.push(row)
    else groups.set(row.field, [row])
  }
  return groups
}
const inOrder = (a: Range, b: Range) => a.start - b.start
export const level = (n: number) => n < 20 ? "低" : n < 50 ? "中" : n < 80 ? "高" : "极高"
export function rate(scoped: Scoped[], findings: Finding[]) {
  let total = 0, marked = 0
  const groups = byField(findings)
  for (const f of scoped) {
    total += count(f.text)
    let cursor = f.offset
    for (const hit of (groups.get(f.field) ?? []).sort(inOrder)) {
      if (hit.label === 0 || hit.end <= cursor) continue
      marked += count(f.text.slice(Math.max(cursor, hit.start) - f.offset, hit.end - f.offset))
      cursor = hit.end
    }
  }
  return { total, marked, percent: total ? Math.round(marked * 1000 / total) / 10 : 0 }
}

function locate(f: Scoped, at: number, note: Omit<Note, "field">): Finding {
  const start = f.offset + at, end = start + note.quote.length
  return { ...note, field: f.field, start, end, id: `${f.field}-${start}-${end}` }
}

// Keep narrow cues explainable. A single correction, pause or short line isn't a cue.
const rules: [RegExp, string, string, string][] = [
  [/(?:[^。！？\n“”]{0,10}不是[^。！？\n“”]{1,22}而是[^。！？\n“”]{1,22}[。！？]){2,}/gu, "连续使用相同转折", "相邻句都用「不是…而是…」揭晓答案，节奏容易被读者预判。", "保留必要的纠正，另一处让人物直接看见或听见。"],
  [/(?:心中|心底|内心|心头)(?:顿时|不禁|突然|瞬间)?(?:涌起|升起|泛起|充满了?)(?:了?一(?:股|种|丝))?(?:难以(?:言喻|形容|名状)|莫名|无以言表)的[^。！？；，\n]{1,10}[。！？；，]?/gu, "情绪解释偏笼统", "抽象的情绪词和程度修饰叠在一起，可能重复了附近动作的信息。", "核对前后动作，保留一个能让读者感受到情绪的细节。"],
  [/(?:这(?:一)?(?:刻|瞬间)|直到(?:这时|此刻))，?[^。！？\n]{0,10}(?:终于|才|彻底)(?:明白|懂得|理解|领悟)了?(?:什么(?:叫做?|叫作|是)|真正的)[^。！？\n]{1,25}[。！？]?/gu, "旁白提前点题", "直接说明人物领悟的道理，可能把情节已经表达的意思又说了一遍。", "试着收在人物的选择或动作上，给读者留出判断空间。"],
  [/(?:殊不知|没有人(?:能够)?想到|谁也不(?:曾知道|会想到))，?[^。！？\n]{0,34}(?:命运的齿轮|一场[^。！？\n]{0,10}风暴|仅仅只是?开始|改变[^。！？\n]{0,8}命运)[^。！？\n]{0,16}[。！？]?/gu, "预告替代了悬念", "旁白先行概括了未来的转折，缺少引发悬念的具体线索。", "让读者先看见异常，暂缓揭晓后果。"],
  [/(?:拥有着?|具有|具备|散发着)(?:极其|非常|一种)?(?:强大而神秘|无与伦比|令人难以置信|独一无二|深不可测)(?:的)?(?:力量|能力|魅力|气息|实力|威力)/gu, "特征缺少区分度", "用程度词概括特点，很难区分不同的人物或事物。", "用已有的表现或限制说明它的特点，避免加入新设定。"],
  [/(?:众所周知|毋庸置疑|不可否认的是|值得一提的是|不得不说的是)[，,]/gu, "惯用引导语", "这句引导语先替读者作了判断，可能拖慢叙述。", "如果没有特定的叙述口吻，可以直接写事实。"],
  [/([^。！？\n“”，]{3,8}，)[^。！？\n“”]{1,30}[。！？]\1[^。！？\n“”]{1,30}[。！？]\1[^。！？\n“”]{1,30}[。！？]/gu, "三句起笔雷同", "连续三句以相同短语开头，读起来可能像逐项列举。", "确认是否有意排比，可以合并重复的起笔。"],
]

// A mask costs one byte per UTF-16 unit and is released after each field. It
// preserves model priority and rule order without rescanning all previous hits.
function scanField(f: Scoped, hits: Finding[]) {
  const marked = new Uint8Array(f.text.length)
  for (const hit of hits) {
    const start = hit.start - f.offset, end = hit.end - f.offset
    if (marked.subarray(start, end).includes(1)) throw new Error("精读引文相互重叠，请重试。")
    marked.fill(1, start, end)
  }
  for (const [pattern, title, reason, hint] of rules) {
    for (const m of f.text.matchAll(pattern)) {
      const start = m.index!, end = start + m[0].length
      if (marked.subarray(start, end).includes(1)) continue
      marked.fill(1, start, end)
      hits.push(locate(f, start, { quote: m[0], title, reason, hint }))
    }
  }
  return hits.sort(inOrder)
}
export function localFindings(scoped: Scoped[]): Finding[] {
  return scoped.flatMap(f => scanField(f, []))
}

export function mergeReadings(scoped: Scoped[], notes: (Note & {start?: number})[]): Finding[] {
  const sources = new Map(scoped.map(f => [f.field, f]))
  const unique = new Map<string, Finding>()
  for (const note of notes) {
    const f = sources.get(note.field)
    if (!f || !note.quote.trim()) throw new Error("精读结果未能对应到原文，请重试。")
    const at = note.start ?? f.text.indexOf(note.quote)
    if (!valid(f.text,at,at+note.quote.length) || !f.text.startsWith(note.quote,at) ||
        (note.start == null && f.text.indexOf(note.quote,at+1) >= 0)) throw new Error("精读引文不存在或位置不唯一，请缩小范围后重试。")
    const h = locate(f,at,note)
    if (!unique.has(h.id)) unique.set(h.id, h)
  }
  const groups = byField([...unique.values()])
  return scoped.flatMap(f => scanField(f, groups.get(f.field) ?? []))
}

export function zhuqueFindings(f: Scoped, segments: Segment[]): Finding[] {
  const error = new Error("朱雀分段未完整对应原文，无法计算 AI 率。请重试。")
  const hits: Finding[] = []
  let cursor = 0
  for (const {start,end,label,confidence} of segments) {
    if (!valid(f.text,start,end) || start < cursor || f.text.slice(cursor,start).trim() || ![0,1,2].includes(label)) throw error
    cursor = end
    const raw = f.text.slice(start,end), quote = raw.trim()
    if (!quote) continue
    const title = ["人工特征","AI 特征","疑似 AI"][label]
    const hit = locate(f,start+raw.indexOf(quote),{ quote, title, reason:`腾讯朱雀将这一段归为「${title}」。分类依据为文字特征，不能据此判断作者身份。`,
      hint:label === 0 ? "没有计入 AI 率。" : "结合前后文判断是否需要调整，保留原意和事实。" })
    hits.push({ ...hit,label,confidence })
  }
  if (f.text.slice(cursor).trim()) throw error
  return hits
}

export function rewriteItems(scoped: Scoped[], hits: Finding[], refine?: {current:string;instruction:string}) {
  const sources = new Map(scoped.map(f => [f.field, f]))
  return hits.map(h => {
    const f = sources.get(h.field)
    if (!f || h.label === 0 || !valid(f.text,h.start-f.offset,h.end-f.offset) ||
        f.text.slice(h.start-f.offset,h.end-f.offset) !== h.quote) throw new Error("标记已过期，请重新检测。")
    const start = h.start-f.offset, end = h.end-f.offset
    const left = Math.max(0,start-300), right = Math.min(f.text.length,end+300)
    return { id:h.id,quote:h.quote,reason:h.reason,hint:h.hint,
      before:f.text.slice(left+Number(splitPair(f.text,left)),start),
      after:f.text.slice(end,right-Number(splitPair(f.text,right))), ...refine }
  })
}

const markdown = parser.configure(GFM)
const protectedSyntax = new Set([
  "Link", "Image", "LinkReference", "Autolink", "URL", "InlineCode", "CodeBlock", "FencedCode",
  "HTMLTag", "HTMLBlock", "Comment", "Escape", "HorizontalRule", "TableDelimiter", "TaskMarker",
])
function markup(s: string) {
  const tokens: string[] = []
  // Most prose has no Markdown delimiters. Skip parsing in that common case.
  if (!/[\[\]<>\\|*_~#\x60]|(?:^|\n)(?: {4}|\t| {0,3}(?:[=+-]|\d+[.)]))|https?:\/\//u.test(s)) return tokens
  markdown.parse(s).iterate({
    enter({ name, from, to }) {
      if (!name.endsWith("Mark") && !protectedSyntax.has(name)) return
      const start = name === "Link" && s[from - 1] === "@" ? from - 1 : from
      tokens.push(name, s.slice(start, to))
      return false
    },
  })
  return tokens
}
function sameMarkup(original: string, text: string) {
  return JSON.stringify(markup(original)) === JSON.stringify(markup(text))
}

// Conservative lexical checks complement, but cannot replace, the author's review.
// Stock introductions can be deleted. Removing “不是 X，而是 Y” is allowed only
// when the positive clause Y is retained explicitly in the revision.
function allowCorrections(s: string, revision?: string) {
  let value = s
  if (revision !== undefined && !revision.includes("不是")) {
    value = value.replace(/不是[^。！？\n]{1,30}?而是([^。，！？；\n]{1,40})(?=[。，！？；\n]|$)/gu,
      (phrase, clause: string) => clause.trim() && revision.includes(clause.trim()) ? phrase.slice(1) : phrase)
  }
  return value
}
export function protectedTokens(s: string, revision?: string) {
  const value = allowCorrections(s, revision).replace(/(?:不可否认的是|不得不说的是)[，,]/gu, "")
  return value.match(/[\r\n]|[\x60*_~\[\]|]+|[+-]?\d+(?:\.\d+)?%?|(?<![零〇一二三四五六七八九十百千万亿两])[零〇一二三四五六七八九十百千万亿两]+(?=[人天年月日时分秒岁次遍名里斤步条座艘点枚层章页把只匹辆元颗米寸尺]|刻钟)|只有|只要|除非|否则|必须|不得|禁止|不能|不可|从未|从不|不许|不准|未曾|才(?:能|可)|之前|之后|没有|没|未|并非|绝非|切勿|勿|无(?!与伦比|以言表)|不(?!禁)/gu) ?? []
}
export type RewriteConflict = "tokens" | "quote" | "markup"
type Reply = { id:string; text:string; retainedLines?:number }

// Only these failures are recoverable per passage. Protocol and source errors
// must invalidate the entire operation, including any earlier successful batch.
class ProtectionError extends Error {
  constructor(readonly reason: RewriteConflict, message:string) { super(message) }
}

export function prepareChanges(hits: Finding[], replies: Reply[], blocked?: Map<string,RewriteConflict>): Change[] {
  const texts = new Map(replies.map(r => [r.id, r]))
  if (texts.size !== hits.length || replies.length !== hits.length || new Set(hits.map(h => h.id)).size !== hits.length) {
    throw new Error("改稿条目不完整，请重试。")
  }
  const changes: Change[] = []
  for (const h of hits) {
    const reply = texts.get(h.id)
    const text = reply?.text
    if (typeof text !== "string" || (text !== "" && !text.trim()) || h.label === 0 ||
        /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(text)) throw new Error("改稿无法对应到原文，请重试。")
    const formatChanged = !sameMarkup(h.quote, text) ||
      h.quote.replace(/[^\r\n\u0085\u2028\u2029]/gu,"") !== text.replace(/[^\r\n\u0085\u2028\u2029]/gu,"")
    if (formatChanged || JSON.stringify(protectedTokens(h.quote, text)) !== JSON.stringify(protectedTokens(text))) {
      const reason = formatChanged ? "markup" : "tokens"
      if (!blocked) throw new ProtectionError(reason,"改稿改变了数字、限制条件或排版，已拦截。请缩小范围或调整要求后重试。")
      blocked.set(h.id,reason)
      continue
    }
    const change: Change = { ...h, text }
    if (reply?.retainedLines) change.retainedLines = reply.retainedLines
    else delete change.retainedLines
    changes.push(change)
  }
  return changes
}

const closing = new Map([["“", "”"], ["‘", "’"], ["「", "」"], ["『", "』"], ['"', '"']])
// Carry an open speech across newlines. A selection may also begin or end inside a quote.
export function quotations(line: string, stack: string[]) {
  const quotes: string[] = []
  let start = 0
  for (const match of line.matchAll(/[“”‘’「」『』"]/gu)) {
    const mark = match[0]
    if (stack.at(-1) === mark) {
      stack.pop()
      if (!stack.length) {
        quotes.push(line.slice(start, match.index + 1))
        start = match.index + 1
      }
    } else if (closing.has(mark)) {
      if (!stack.length) start = match.index
      stack.push(closing.get(mark)!)
    } else if (!stack.length) {
      quotes.push(line.slice(start, match.index + 1))
      start = match.index + 1
    }
  }
  if (stack.length) quotes.push(line.slice(start))
  return quotes
}

function anchoredFields<T extends Finding>(fields:Field[], rows:T[]) {
  const sources = new Map(fields.map(f=>[f.field,f]))
  return Array.from(byField(rows), ([field,group])=>{
    const source = sources.get(field)
    if (!source) throw new Error("原文字段已变化，请重新检测。")
    const original = source.text
    let cursor = 0
    for (const c of group.sort(inOrder)) {
      if (c.start < cursor || !valid(original, c.start, c.end) || original.slice(c.start, c.end) !== c.quote) {
        throw new Error("原文已变化或标记重叠，请重新检测。")
      }
      cursor = c.end
    }
    return {source,group}
  })
}

export function changedText(fields: Field[], changes: Change[], kind?: Kind) {
  const result = new Map<string, string>()
  for (const {source:{field,text:original},group} of anchoredFields(fields,changes)) {
    const parts: string[] = []
    const baseline: string[] = []
    const stack: string[] = []
    let cursor = 0
    for (const c of group) {
      const gap = original.slice(cursor,c.start)
      if (kind === "chapter") {
        // Preserve who said what. Identical dialogue moved between proposals
        // could pass a whole-chapter comparison. Carry open quotes across gaps.
        quotations(gap,stack)
        const spoken = quotations(c.text,[...stack])
        if (JSON.stringify(quotations(c.quote,stack)) !== JSON.stringify(spoken)) {
          throw new ProtectionError("quote","改稿改变了正文引语，请保留原话。")
        }
        baseline.push(gap, allowCorrections(c.quote, c.text))
      }
      parts.push(gap,c.text)
      cursor = c.end
    }
    parts.push(original.slice(cursor))
    const text = parts.join("")
    // A quote can start partway through a link or code block. Check the assembled field as well.
    if (!sameMarkup(original, text)) throw new ProtectionError("markup","改稿改变了原文中的链接、代码或排版，请调整改稿。")
    // A selection or a long paragraph may split dialogue or a number and its unit.
    if (kind === "chapter") {
      if (JSON.stringify(quotations(original, [])) !== JSON.stringify(quotations(text, []))) {
        throw new ProtectionError("quote","改稿改变了正文引语，请保留原话。")
      }
      baseline.push(original.slice(cursor))
      if (JSON.stringify(protectedTokens(baseline.join(""))) !== JSON.stringify(protectedTokens(text))) {
        throw new ProtectionError("tokens","改稿改变了正文中的数字或限制条件，请核对标记边界。")
      }
    }
    result.set(field, text)
  }
  return Object.fromEntries(result)
}

/** Check a complete field once on the common path. On protection conflicts,
 * isolate only the affected proposals locally, never by requesting more drafts. */
export function reviewChanges(fields:Field[], hits:Finding[], replies:Reply[], kind:Kind,
  previous:Change[] = [], unchecked:ReadonlySet<string> = new Set()) {
  const blocked = new Map<string,RewriteConflict>()
  const candidates = new Map(prepareChanges(hits,replies,blocked).map(c=>[c.id,c]))
  const safe: Change[] = []
  const existing = new Map(previous.map(c=>[c.id,c]))
  const anchors = new Map<string,Finding>(existing)
  for (const hit of hits) {
    const old = existing.get(hit.id)
    if (old && (hit.field!==old.field || hit.start!==old.start || hit.end!==old.end || hit.quote!==old.quote)) {
      throw new Error("原文已变化，请重新检测。")
    }
    anchors.set(hit.id,hit)
  }
  // Check even the blocked ranges before splitting, so an overlap or a stale
  // source cannot be hidden by discarding the conflicting replacement.
  for (const {source,group} of anchoredFields(fields,[...anchors.values()])) {
    let accepted = new Map<string,Change>()
    const proposals:Change[] = []
    for (const {id} of group) {
      const old = existing.get(id), next = candidates.get(id)
      if (old) accepted.set(id,old)
      if (next) {
        // An unchecked retry can be previewed but must not influence the
        // combination that will actually be written back.
        if (unchecked.has(id)) check([next],true)
        else proposals.push(next)
      }
    }
    function check(items:Change[], previewOnly = false) {
      const trial = new Map(previewOnly ? [] : accepted)
      for (const c of items) trial.set(c.id,c)
      try {
        changedText([source],[...trial.values()],kind)
        if (!previewOnly) accepted = trial
        safe.push(...items)
      } catch (error) {
        if (!(error instanceof ProtectionError)) throw error
        if (items.length===1) {
          blocked.set(items[0].id,error.reason)
          return
        }
        // Recheck the right half with accepted left-hand changes. Individually
        // valid neighbours can form a new protected phrase when joined.
        const middle = Math.floor(items.length/2)
        check(items.slice(0,middle))
        check(items.slice(middle))
      }
    }
    if (proposals.length) check(proposals)
  }
  return {safe,blocked}
}
