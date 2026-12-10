import { z } from "zod"
import {
  WIZARD_BACKGROUNDS, WIZARD_CHANNELS, WIZARD_FLOWS, WIZARD_LENGTHS,
  WIZARD_LENGTH_META, WIZARD_SUBGENRES, WIZARD_TAG_GROUP_VOCABS,
  type WizardLength, type WizardTagGroup,
} from "./taxonomy"
import { genresForChannel, stylesForChannel, type WizardFilters } from "./filter"

export const POSITION_CHANNELS = ["不限", ...WIZARD_CHANNELS] as const
export const POSITION_TAG_LIMIT = 20
export const POSITION_TAG_LENGTH = 30
export const POSITION_TAG_GROUPS = ["sub", "bg", "style", "flow"] as const
export const POSITION_GROUP_LABELS: Record<WizardTagGroup, string> = { sub: "子类", bg: "背景", style: "风格", flow: "情节" }

export const POSITION_PENDING_FIELDS = ["channel", "length", "genre", "tags"] as const
export type PositionPendingField = typeof POSITION_PENDING_FIELDS[number]
export const POSITION_PENDING_RAW = 200
const pendingSchema = z.array(z.object({ field: z.enum(POSITION_PENDING_FIELDS), raw: z.string().max(POSITION_PENDING_RAW) }))
  .max(POSITION_PENDING_FIELDS.length).refine(items => new Set(items.map(p => p.field)).size === items.length, { message: "待确认字段重复" })

/** 存量作者定位也能读回；新建时另校验当前分类。pending 为向导里作者写了但无法识别、或缺失的字段，交给 AI 分析或询问。 */
export const savedPositionSchema = z.object({
  channel: z.string(), genre: z.string(), length: z.string(), tags: z.array(z.string()),
  pending: pendingSchema.optional(),
})
export type NovelPosition = z.infer<typeof savedPositionSchema>
export type PositionPending = NonNullable<NovelPosition["pending"]>
export const emptyPosition = (): NovelPosition => ({ channel: "不限", genre: "全部", length: "", tags: [] })
/** 只取 Theme 表的四列，pending 只存在 authorPosition 中。 */
export const positionColumns = (p: NovelPosition) => ({ channel: p.channel, genre: p.genre, length: p.length, tags: p.tags })

export function positionTagGroups(channel: string, genre: string) {
  return [
    { key: "sub" as const, label: "子类", tags: genre === "全部" || !genre ? [] : (WIZARD_SUBGENRES[genre] ?? []) },
    { key: "bg" as const, label: "背景", tags: WIZARD_BACKGROUNDS },
    { key: "style" as const, label: "风格", tags: stylesForChannel(channel) },
    { key: "flow" as const, label: "情节", tags: WIZARD_FLOWS },
  ]
}

export function positionFromFilters(f: WizardFilters): NovelPosition {
  return { channel: f.channel, genre: f.genre, length: f.length === "不限" ? "" : f.length,
    tags: [...new Set(POSITION_TAG_GROUPS.flatMap(g => [...f.tags[g]]))] }
}

export function tagAllowed(position: Pick<NovelPosition, "channel" | "genre">, tag: string): boolean {
  const known = Object.values(WIZARD_TAG_GROUP_VOCABS).some(tags => tags.includes(tag))
  return !known || positionTagGroups(position.channel, position.genre).some(g => g.tags.includes(tag))
}

export function positionError(p: NovelPosition, previous?: NovelPosition): string | null {
  if ((!previous || p.channel !== previous.channel) && !POSITION_CHANNELS.includes(p.channel as typeof POSITION_CHANNELS[number])) return "请选择不限、男频或女频"
  if ((!previous || p.channel !== previous.channel || p.genre !== previous.genre) && p.genre !== "全部" && !genresForChannel(p.channel).includes(p.genre)) return "题材不适用于当前频道，请重新选择"
  if ((!previous || p.length !== previous.length) && p.length !== "" && !(WIZARD_LENGTHS as readonly string[]).includes(p.length)) return "请选择微型、短篇、中篇或长篇"
  const unchangedTags = previous && JSON.stringify(p.tags) === JSON.stringify(previous.tags)
  const shrinking = previous && p.tags.length < previous.tags.length && p.tags.every(t => previous.tags.includes(t))
  if (!unchangedTags && !shrinking && p.tags.length > POSITION_TAG_LIMIT) return `最多选择 ${POSITION_TAG_LIMIT} 个标签`
  for (const tag of p.tags) {
    const old = previous?.tags.includes(tag)
    if (!old && (!tag.trim() || tag.length > POSITION_TAG_LENGTH)) return `标签须为 1 至 ${POSITION_TAG_LENGTH} 字`
    const relatedChanged = previous && ((p.genre !== previous.genre && WIZARD_TAG_GROUP_VOCABS.sub.includes(tag)) || (p.channel !== previous.channel && (WIZARD_TAG_GROUP_VOCABS.sub.includes(tag) || WIZARD_TAG_GROUP_VOCABS.style.includes(tag))))
    if ((!old || relatedChanged) && !tagAllowed(p, tag)) return `标签“${tag}”不适用于当前频道或题材`
  }
  return null
}

/** 建书只校验形状：频道与篇幅为封闭取值，题材与标签按作者原文保留。 */
export const novelPositionSchema = z.object({
  channel: z.enum(POSITION_CHANNELS), genre: z.string().trim().min(1).max(50),
  length: z.union([z.literal(""), z.enum(WIZARD_LENGTHS)]),
  tags: z.array(z.string().trim().min(1).max(POSITION_TAG_LENGTH)).max(POSITION_TAG_LIMIT),
  pending: pendingSchema.optional(),
}).transform(p => ({ ...p, tags: [...new Set(p.tags)] }))

/** 与向导相同的联动，保留候选之外的历史自由标签。 */
export function changePosition(p: NovelPosition, field: "channel" | "genre", value: string): NovelPosition {
  if (p[field] === value) return p
  const next = { ...p, [field]: value, tags: [...p.tags] }
  const clearSub = field === "genre" || (p.genre !== "全部" && !genresForChannel(value).includes(p.genre))
  if (field === "channel" && clearSub) next.genre = "全部"
  if (clearSub) next.tags = next.tags.filter(t => !WIZARD_TAG_GROUP_VOCABS.sub.includes(t))
  if (field === "channel") next.tags = next.tags.filter(t => !WIZARD_TAG_GROUP_VOCABS.style.includes(t) || stylesForChannel(value).includes(t))
  return next
}

/** 固定三个定位字段，允许作者直接编辑；标签按四组稳定拼接。 */
export function composePositionBlock(f: WizardFilters): string {
  const lines = ["我的作品定位：", `・频道：${f.channel}`, `・篇幅：${f.length}${f.length !== "不限" ? `（${WIZARD_LENGTH_META[f.length as WizardLength]}）` : ""}`, `・题材：${f.genre}`]
  for (const g of POSITION_TAG_GROUPS) if (f.tags[g].size) lines.push(`・${g === "sub" ? "题材子类" : POSITION_GROUP_LABELS[g]}：${[...f.tags[g]].join("、")}`)
  return lines.join("\n")
}

/** 去掉 Markdown 标题/加粗/引用、列表符号与序号，作者改格式不影响识别。 */
const plainLine = (line: string) => line.replace(/\*\*|__/g, "").replace(/^\s*(?:#{1,6}|>)\s*/, "")
  .replace(/^\s*(?:[・·•*\-+]|\d{1,2}[.、)）]|[（(]\d{1,2}[）)])\s*/, "").trim()
/** 标题行：整行只有「(我的)作品定位」，或其后紧跟冒号；同行内容作为缺失字段的作者原文。 */
const POSITION_HEADER = /^(?:我的)?作品定位\s*(?:[：:](.*))?$/
/** 向导原样写出的标题；非向导草稿只认它，避免普通对话里的「作品定位：…」被当成作者定位。 */
const WIZARD_HEADER = /^我的作品定位[：:]$/
const POSITION_FIELD = /^(频道|篇幅|题材子类|子类|题材|背景|风格|情节)\s*(?:[（(][^）)]*[）)])?\s*[：:]\s*(.*)$/
const isHeader = (line: string) => POSITION_HEADER.test(plainLine(line))
const FIELD_GROUP: Record<string, typeof POSITION_TAG_GROUPS[number]> = { 题材子类: "sub", 子类: "sub", 背景: "bg", 风格: "style", 情节: "flow" }
const clip = (raw: string) => raw.slice(0, POSITION_PENDING_RAW)
const stripNote = (raw: string) => raw.replace(/[（(][^）)]*[）)]\s*$/, "").trim()

const CHANNEL_ALIASES: Record<string, string> = {
  男频: "男频", 男生: "男频", 男性向: "男频", 男: "男频", 男频向: "男频",
  女频: "女频", 女生: "女频", 女性向: "女频", 女: "女频", 女频向: "女频",
  不限: "不限", 通用: "不限", 全部: "不限", 均可: "不限", 都可以: "不限", 皆可: "不限",
}
export function normalizeChannel(raw: string): string | null {
  return CHANNEL_ALIASES[stripNote(raw)] ?? null
}

const CN_DIGITS: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }
/** 万以下的中文数字；「几」按 digit 代入（取区间两端时分别代 2 和 9）。 */
function chineseSection(text: string, few: number): number | null {
  if (!text) return 0
  let total = 0, digit = 0, pendingDigit = false
  for (const ch of text) {
    if (ch === "几") { digit = few; pendingDigit = true; continue }
    if (ch in CN_DIGITS) { digit = CN_DIGITS[ch]; pendingDigit = true; continue }
    const unit = ch === "十" ? 10 : ch === "百" ? 100 : ch === "千" ? 1000 : 0
    if (!unit) return null
    total += (pendingDigit ? digit : 1) * unit; digit = 0; pendingDigit = false
  }
  return total + (pendingDigit ? digit : 0)
}
function chineseRange(text: string): [number, number] | null {
  const parts = text.split("万"); if (parts.length > 2) return null
  const at = (few: number) => {
    const high = parts.length === 2 ? chineseSection(parts[0], few) : 0, low = chineseSection(parts.at(-1)!, few)
    if (high === null || low === null) return null
    return parts.length === 2 ? (parts[0] ? high : 1) * 1e4 + low : low
  }
  const lo = at(2), hi = at(9)
  return lo === null || hi === null || hi === 0 ? null : [lo, hi]
}
const LENGTH_RANGES: Record<WizardLength, [number, number]> = { 微型: [0, 1e4], 短篇: [1e4, 5e4], 中篇: [5e4, 30e4], 长篇: [30e4, Infinity] }
const lengthOf = (n: number): WizardLength => n <= 1e4 ? "微型" : n <= 5e4 ? "短篇" : n < 30e4 ? "中篇" : "长篇"
const COUNT_ONE = /^(\d+(?:\.\d+)?|[零〇一二两三四五六七八九十百千万几]+)(多|余|来)?(万|w|W|千|k|K)?(多|余)?(字)?$/

/** 单个字数（含「多/余」+20%）；unit 缺省时由区间另一端补。返回 [下限, 上限] 与是否带单位。 */
function countOf(token: string, fallbackUnit?: number): { range: [number, number]; unit: boolean } | null {
  const m = token.match(COUNT_ONE); if (!m) return null
  const [, num, plusA, unitRaw, plusB, zi] = m
  const base = /^\d/.test(num) ? [Number(num), Number(num)] as [number, number] : chineseRange(num)
  if (!base) return null
  const unit = unitRaw ? (/[万wW]/.test(unitRaw) ? 1e4 : 1e3) : fallbackUnit ?? 1
  const plus = plusA || plusB ? 1.2 : 1
  return { range: [base[0] * unit, base[1] * unit * plus], unit: !!unitRaw || !!zi || num.includes("万") || fallbackUnit !== undefined }
}
function wordCount(token: string): [number, number] | null {
  const parts = token.split(/[-~～至到]/)
  if (parts.length === 1) { const one = countOf(token); return one?.unit ? one.range : null }
  if (parts.length !== 2) return null
  const second = countOf(parts[1]); if (!second) return null
  const secondUnit = parts[1].match(COUNT_ONE)?.[3]
  const first = countOf(parts[0], secondUnit ? (/[万wW]/.test(secondUnit) ? 1e4 : 1e3) : undefined)
  if (!first || !(first.unit || second.unit)) return null
  return [first.range[0], second.range[1]]
}

const LENGTH_FILLERS = /大概|大约|预计|估计|总共|全书|总字数|字数|约|左右|上下|差不多|小说|作品|篇幅/g
/**
 * 篇幅归一：四类之一、""（不限）或 null（无法确认，交给 AI）。
 * 只接受整段由篇幅类别词和/或一个字数（区间）组成的写法；含其他文字（每章、不超过、非、以上……）一律交给 AI。
 * 类别与括注字数同时出现时，字数须落在该类别区间内（含端点），向导原样写出的括注总是一致。
 */
export function normalizeLength(raw: string): WizardLength | "" | null {
  let text = raw.replace(/\s+/g, "")
  if (!text) return null
  for (const meta of Object.values(WIZARD_LENGTH_META)) text = text.replace(`（${meta.replace(/\s+/g, "")}）`, " ").replace(`(${meta.replace(/\s+/g, "")})`, " ")
  text = text.replace(/[（）()【】[\]]/g, " ").replace(LENGTH_FILLERS, " ").replace(/[，,。、；;：:！!？?]/g, " ")
    .replace(/(超长篇|微型|短篇|中篇|长篇)/g, " $1 ")
  const tokens = text.split(" ").filter(Boolean)
  if (tokens.length === 1 && tokens[0] === "不限") return ""
  const categories = new Set<WizardLength>(), ranges: [number, number][] = []
  for (const token of tokens) {
    if (/^(超长篇|长篇)$/.test(token)) categories.add("长篇")
    else if (/^(微型|短篇|中篇)$/.test(token)) categories.add(token as WizardLength)
    else { const range = wordCount(token); if (!range) return null; ranges.push(range) }
  }
  if (categories.size > 1 || ranges.length > 1 || (!categories.size && !ranges.length)) return null
  const category = [...categories][0], range = ranges[0]
  if (category) {
    if (!range) return category
    const [lo, hi] = LENGTH_RANGES[category]
    return range[0] >= lo && range[1] <= hi ? category : null
  }
  const a = lengthOf(range[0]), b = lengthOf(range[1])
  return a === b ? a : null
}

const GENRE_ANY = new Set(["不限", "全部"])
const KNOWN_GENRES = new Set(genresForChannel("不限"))

/**
 * 向导草稿的定位段，按作者原文宽松解析，永不因内容抛错。
 * 可识别的值直接采用；作者写了但无法识别、或缺失的频道/篇幅/题材记入 pending，交给 AI 分析或询问作者。
 * 段外的字段行属于模板正文，不参与定位。
 */
/** known.genres：本地自定义题材，命中时按已知题材处理，不记待确认。每次调用新建集合，不改模块级常量。 */
export function positionFromDraft(draft: string, known?: { genres?: readonly string[] }): NovelPosition {
  const lines = draft.replaceAll("\r\n", "\n").split("\n")
  const start = lines.findIndex(isHeader)
  const pending = new Map<PositionPendingField, string>()
  const p = emptyPosition()
  if (start < 0) {
    for (const field of ["channel", "length", "genre"] as const) pending.set(field, "")
    return withPending(p, pending)
  }
  const inline = (plainLine(lines[start]).match(POSITION_HEADER)?.[1] ?? "").trim()
  const fields = new Map<string, string>()
  const tagRaw: Record<typeof POSITION_TAG_GROUPS[number], string[]> = { sub: [], bg: [], style: [], flow: [] }
  for (let i = start + 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue
    const match = plainLine(lines[i]).match(POSITION_FIELD)
    if (!match) break
    const [, name, value] = match, v = value.trim()
    if (FIELD_GROUP[name]) { if (v) tagRaw[FIELD_GROUP[name]].push(v); continue }
    if (v && !fields.has(name)) fields.set(name, v)
  }
  const channelRaw = fields.get("频道")
  const channel = channelRaw === undefined ? null : normalizeChannel(channelRaw)
  if (channel) p.channel = channel; else pending.set("channel", clip(channelRaw ?? inline))
  const lengthRaw = fields.get("篇幅")
  const length = lengthRaw === undefined ? null : normalizeLength(lengthRaw)
  if (length !== null) p.length = length; else pending.set("length", clip(lengthRaw ?? inline))
  const knownGenres = known?.genres?.length ? new Set([...KNOWN_GENRES, ...known.genres]) : KNOWN_GENRES
  const genreRaw = fields.get("题材")
  if (genreRaw === undefined) pending.set("genre", clip(inline))
  else if (GENRE_ANY.has(stripNote(genreRaw))) p.genre = "全部"
  else if (knownGenres.has(stripNote(genreRaw))) p.genre = stripNote(genreRaw)
  else { if (genreRaw.length <= 50) p.genre = genreRaw; pending.set("genre", clip(genreRaw)) }
  const dropped: string[] = []
  for (const group of POSITION_TAG_GROUPS) for (const raw of tagRaw[group]) for (const tag of raw.split(/[、,，/／]/).map(t => t.trim()).filter(Boolean)) {
    if (p.tags.includes(tag)) continue
    if (tag.length > POSITION_TAG_LENGTH || p.tags.length >= POSITION_TAG_LIMIT) dropped.push(tag)
    else p.tags.push(tag)
  }
  if (dropped.length) pending.set("tags", clip(dropped.join("、")))
  return withPending(p, pending)
}

function withPending(p: NovelPosition, pending: Map<PositionPendingField, string>): NovelPosition {
  const items = POSITION_PENDING_FIELDS.filter(f => pending.has(f)).map(field => ({ field, raw: pending.get(field)! }))
  return items.length ? { ...p, pending: items } : p
}

/** 普通延迟建书不额外锁定默认值；向导删除定位段则三项交给 AI 分析。 */
export function positionForCreation(draft: string, fromWizard: boolean, known?: { genres?: readonly string[] }): NovelPosition | undefined {
  return fromWizard || draft.split(/\r?\n/).some(line => WIZARD_HEADER.test(line.trim())) ? positionFromDraft(draft, known) : undefined
}
