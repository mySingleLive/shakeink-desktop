import { z } from "zod"
import { count } from "@/lib/ai-flavor/core"
import { anchorIssues, readOutput, type FlavorRequest, type ReadField } from "@/lib/ai-flavor/llm-contract"
import { ContentError } from "@/lib/content-errors"

type Read = Extract<FlavorRequest, { task: "read" }>

export function needsChapterGroups(input: Read) {
  return input.kind === "chapter" && input.fields.every(f => count(f.text) >= 180)
}

// Count code points for sizing, keep UTF-16 offsets for the editor. Prefer intact
// paragraphs, then sentence breaks. Never hand whitespace between groups to the editor.
export function chapterGroups(text: string) {
  const chars = Array.from(text.matchAll(/\S/gu))
  const groups: {start: number; text: string}[] = []
  for (let i = 0; i < chars.length;) {
    const remaining = chars.length - i
    let end = chars.length
    if (remaining > 320) {
      const target = Math.min(240, Math.round(remaining / 2))
      let best = Infinity
      for (let j = 128; j <= Math.min(320, remaining - 128); j++) {
        const last = chars[i + j - 1], next = chars[i + j]
        const newline = /[\r\n]/.test(text.slice(last.index + last[0].length, next.index))
        const priority = newline ? 0 : /[。！？…!?]/u.test(last[0]) ? 1 : /[，、；：,;]/u.test(last[0]) ? 2 : 3
        const score = priority * 320 + (/[”’」』]/u.test(next[0]) ? 320 : 0) + Math.abs(j - target)
        if (score < best) { best = score; end = i + j }
      }
    }
    const start = chars[i].index, last = chars[end - 1]
    groups.push({ start, text: text.slice(start, last.index + last[0].length) })
    i = end
  }
  return groups
}

function evidenceKey(quote: string) {
  return quote.replace(/[^\p{L}\p{N}]/gu, "")
}

function usableKey(quote: string) {
  const key = evidenceKey(quote)
  return quote.length <= 64 && count(key) >= 2 && !/^\p{N}+$/u.test(key) ? key : ""
}

function distinctEvidence(first: string, second: string) {
  const a = usableKey(first), b = usableKey(second)
  return !!a && !!b && a !== b
}

function numbered(fields: ReadField[]) {
  let groupNumber = 0
  return fields.map(({field, text, ...rest}) => ({
    field, ...rest, groups: chapterGroups(text).map(g => {
      const id = ++groupNumber
      const parts = Array.from(g.text.matchAll(/[^。！？；，、：\r\n]*[。！？；，、：\r\n]+[”’」』]*|[^。！？；，、：\r\n]+$/gu))
      const keys = parts.map(part => usableKey(part[0].trim()))
      // Fall back locally. A long sentence must not force the whole chapter to
      // use verbatim quotes. Keep unselectable text in place as context.
      // At most 64 selectable clauses: reserve the last two digits for the
      // local ordinal, so an adjacent group always has a different prefix.
      const useRefs = parts.length <= 64 && parts.every(p => p[0].trim().length <= 64)
        && new Set(keys.filter(Boolean)).size >= 2
      const anchors = new Map<number, {start:number; quote:string}>()
      const clauses = useRefs ? parts.map((part, i) => {
        const raw = part[0]
        if (!keys[i]) return [null, raw] as const
        const start = g.start + part.index + (raw.length - raw.trimStart().length)
        const ref = id * 100 + anchors.size + 1
        anchors.set(ref, {start, quote:raw.trim()})
        return [ref, raw] as const
      }) : undefined
      return {...g, id, clauses, anchors}
    }),
  }))
}

export function chapterReadPrompt(fields: ReadField[]) {
  const result = numbered(fields)
  const all = result.flatMap(f => f.groups)
  const input = result.map(({groups, ...field}) => ({
    ...field, groups: groups.map(({id, text, clauses, anchors}) =>
      clauses ? {id, refRange:[id*100+1, id*100+anchors.size], clauses} : {id, text}),
  }))
  return [
    "执行中文生成文本检测，判断写作模式，不评文学优劣，不猜作者。逐个字段辨别叙事是从人物所处的生活自然长出，还是遵循预设写作要求逐项兑现。文笔好、细节具体、有方言和潜台词的文本同样可能有明显的生成特征。年代、题材、熟悉程度、单个词或某一种标点不能作为依据。",
    "先从全篇看叙述者为何偏偏注意这些东西。找反复出现的编排套路：镜头依次点物、材质和声光总配一个比喻；每个动作都配微反应或解释；对白间固定穿插动作；同构的停顿转折，物件回扣或末句刻意留白。看细节之间是人物独有的联想和因果，还是为营造氛围均匀铺开的可替换装饰。细节具体、克制白描也可能是后一种。",
    "重点看跨段配合：场景开头按步骤摆设道具，顺次给人物安排招牌动作，恰好出现的旁观者、金句或物件将主题收拢；内心转折总有恰到好处的外景对应。可疑模式往往分散在铺垫、推进与结尾，不要只找最突兀的一句。检查每组在这套安排中怎样运作，组内有两处支撑就分别标出对应组。",
    "必须反向核对。先辨明是否有持续而独特的叙述声音。抒情者因同一个执念不断联想、夸饰、反复咏叹，句法和情绪有个人偏执，即使密集比喻或借景抒情也应保留。反讽、跑题、自我修正、口吻的自然变形、不可替换的生活关系也构成反证。证据不足不标记。不设比例。仅孤立套话就限标这一句。",
    `只返回 {"reviews":[...]}。共 ${all.length} 组，按数字 id 从 1 到 ${all.length} 每组恰好返回一次，不能遗漏保留组。保留或证据不足只写 {"id":1}。`,
    '有问题时写 id、title（具体模式）、reason（依据）、hint（如何调整和保留）及一种定位字段。理由和改法各限一句，不输出改稿、概率或多余字段。不要引用 before、after。',
    ...(all.some(g => g.clauses) ? [
      '有 clauses 的组按 [分句编号,原文] 给出，编号为 null 的文字仅作上下文。整组有共同模式时，refs 数组按原文出现顺序填本组两个内容不同的分句编号，尽量分取前后半。孤立分句改用单个数字 ref。编号直接从原文旁抄录，每次换组都要核对本组 refRange 最小值和最大值，不要照抄范围两端，不得跨组。',
      '不确定编号时直接从本组原文复制两处不同的连续短引，按先后写成 "evidence":["前一处原词","后一处原词"]；孤立问题只摘一条本组唯一原文，最多80字。ref、refs、evidence 只选一种。不要猜编号或自行补字。',
    ] : []),
    ...(all.some(g => !g.clauses) ? [
      '只有 text 的组用 "evidence":["前一处原词","后一处原词"]。按出现顺序摘两处不同的短引，各约4至12字，至少隔开8个字或分句。孤立问题只给一条唯一且可单独修改的引文，最长80字。引文必须是本组连续原文，逐字复制，不用省略符。',
    ] : []),
    JSON.stringify(input),
  ].join("\n")
}

const id = z.int().positive()
const required = (max: number) => z.string().trim().min(1).max(max)
const finding = { id, title: required(120), reason: required(1000), hint: required(1000) }
const response = z.strictObject({
  reviews: z.array(z.union([
    z.strictObject({id}),
    z.strictObject({...finding, ref: id}),
    z.strictObject({...finding, refs: z.tuple([id, id])}),
    z.strictObject({...finding, evidence: z.array(required(8000)).min(1).max(2)}),
  ])).max(256),
})

function invalidAnchor(groupId: number) {
  return new ContentError("FLAVOR_OUTPUT_INVALID", `精读第 ${groupId} 组的证据无法准确定位，请重试或缩小检测范围。`, 502)
}

// A copied excerpt must not reintroduce a fragment that was deliberately left
// unnumbered. Offsets are absolute UTF-16 positions, including for repeated text.
function usableExcerpt(anchors: ReadonlyMap<number, {start:number; quote:string}>, offset: number, excerpt: string) {
  if (!excerpt.isWellFormed() || !/\p{L}/u.test(excerpt)) return false
  if (!anchors.size) return true
  for (const {start, quote} of anchors.values()) {
    const from = Math.max(0, start - offset)
    const end = Math.min(excerpt.length, start + quote.length - offset)
    if (end > from && /\p{L}/u.test(excerpt.slice(from, end))) return true
  }
  return false
}

export function parseChapterRead(fields: ReadField[], data: unknown) {
  const {reviews} = response.parse(data)
  const rows = new Map(reviews.map(r => [r.id, r]))
  const groups = numbered(fields).flatMap(f => f.groups.map(g => ({...g, field: f.field})))
  if (groups.length !== reviews.length || rows.size !== reviews.length || groups.some(g => !rows.has(g.id))) {
    throw new ContentError("FLAVOR_OUTPUT_INVALID", "精读结果缺少分组或组号重复、越界，请重试或缩小检测范围。", 502)
  }
  const issues = []
  for (const {field, text, start, id, anchors} of groups) {
    const review = rows.get(id)!
    if ("ref" in review) {
      const anchor = anchors.get(review.ref)
      if (!anchor) throw invalidAnchor(id)
      const {title, hint, reason} = review
      issues.push({field, title, hint, reason, ...anchor})
      continue
    }
    if ("refs" in review) {
      const {title, hint, reason, refs: [a, b]} = review
      const first = anchors.get(a), second = anchors.get(b)
      if (!first || !second || a >= b || !distinctEvidence(first.quote, second.quote)) throw invalidAnchor(id)
      const evidence = `文中同时出现「${first.quote}」和「${second.quote}」。`
      issues.push({field, title, hint, reason: evidence.length + reason.length <= 1000 ? evidence + reason : reason, start, quote: text})
      continue
    }
    if (!("evidence" in review)) continue
    const {title, reason, hint, evidence: [first, second]} = review
    const at = text.indexOf(first)
    if (at < 0 || !usableExcerpt(anchors, start + at, first)) throw invalidAnchor(id)
    if (!second) {
      if (count(first) > 80 || first === text || text.indexOf(first, at + 1) >= 0) throw invalidAnchor(id)
      issues.push({field, title, hint, reason, start: start + at, quote: first})
    } else {
      const after = at + first.length
      const next = text.lastIndexOf(second)
      const gap = text.slice(after, next)
      const boundary = /[。！？；，、：\r\n]/u.test(first.at(-1)! + gap + second[0])
      if (!distinctEvidence(first, second) || next < after
          || !usableExcerpt(anchors, start + next, second) || (count(gap) < 8 && !boundary)) {
        throw invalidAnchor(id)
      }
      const evidence = `文中同时出现「${first}」和「${second}」。`
      const detail = evidence.length + reason.length <= 1000 ? evidence + reason : reason
      issues.push({field, title, hint, reason: detail, start, quote: text})
    }
  }
  return anchorIssues(fields, readOutput.parse({issues}).issues)
}
