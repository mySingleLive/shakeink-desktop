/**
 * 创作向导自定义标签（题材 / 题材子类 / 背景 / 风格 / 情节）的纯函数与共享 schema。
 * 渲染层与主进程共用同一套规则：settings 校验、界面校验、增删与清洗都走这里。
 * docs/628：自定义标签持久化在用户本地配置的 settings.creationWizard.customTags。
 */
import { z } from "zod"

export const CUSTOM_TAG_LIMITS = { genre: 50, tag: 30, perGroup: 100 } as const
export const CUSTOM_TAG_GROUPS = ["genre", "sub", "bg", "style", "flow"] as const
export type CustomTagGroup = (typeof CUSTOM_TAG_GROUPS)[number]

/** 定位段按这些分隔符拆分标签；名称里带它们会被回读时静默拆成多个标签，必须拒绝。 */
const TAG_SEPARATORS = /[、,，/／\r\n]/
/** 作为对象键会命中原型链的名称，一律拒绝。 */
const FORBIDDEN_NAMES = new Set(["__proto__", "constructor", "prototype"])

export interface CustomTags {
  genres: string[]
  /** 题材 → 该题材下的自定义子类 */
  sub: Record<string, string[]>
  bg: string[]
  style: string[]
  flow: string[]
}

const nameSchema = (max: number) => z.string().trim().min(1).max(max)
const listSchema = (max: number) => z.array(nameSchema(max)).max(CUSTOM_TAG_LIMITS.perGroup)

/** 持久化与 IPC 的形状校验：未知键、超长、超过每类上限都会被拒；各字段带默认值，缺键不炸整份配置。 */
export const customTagsSchema = z.object({
  genres: listSchema(CUSTOM_TAG_LIMITS.genre).default([]),
  sub: z.record(z.string().trim().min(1).max(CUSTOM_TAG_LIMITS.genre), listSchema(CUSTOM_TAG_LIMITS.tag))
    .refine(value => Object.keys(value).length <= CUSTOM_TAG_LIMITS.perGroup, { message: "自定义子类的归属题材过多" })
    .default({}),
  bg: listSchema(CUSTOM_TAG_LIMITS.tag).default([]),
  style: listSchema(CUSTOM_TAG_LIMITS.tag).default([]),
  flow: listSchema(CUSTOM_TAG_LIMITS.tag).default([]),
}).strict()

export const emptyCustomTags = (): CustomTags => ({ genres: [], sub: {}, bg: [], style: [], flow: [] })

const ownSub = (custom: CustomTags, genre: string) => (Object.hasOwn(custom.sub, genre) ? custom.sub[genre] : [])

const clone = (custom: CustomTags): CustomTags => ({
  genres: [...custom.genres],
  sub: Object.fromEntries(Object.entries(custom.sub).map(([genre, tags]) => [genre, [...tags]])),
  bg: [...custom.bg],
  style: [...custom.style],
  flow: [...custom.flow],
})

const cleanList = (input: unknown, max: number): string[] => {
  if (!Array.isArray(input)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of input) {
    if (typeof item !== "string") continue
    const name = item.trim()
    if (!name || name.length > max || seen.has(name) || TAG_SEPARATORS.test(name) || FORBIDDEN_NAMES.has(name)) continue
    seen.add(name)
    result.push(name)
    if (result.length >= CUSTOM_TAG_LIMITS.perGroup) break
  }
  return result
}

/** 读取旧数据用：去重、去空、丢弃非法项，永不抛错。 */
export function normalizeCustomTags(value: unknown): CustomTags {
  const normalized = emptyCustomTags()
  if (!value || typeof value !== "object" || Array.isArray(value)) return normalized
  const raw = value as Record<string, unknown>
  normalized.genres = cleanList(raw.genres, CUSTOM_TAG_LIMITS.genre)
  normalized.bg = cleanList(raw.bg, CUSTOM_TAG_LIMITS.tag)
  normalized.style = cleanList(raw.style, CUSTOM_TAG_LIMITS.tag)
  normalized.flow = cleanList(raw.flow, CUSTOM_TAG_LIMITS.tag)
  const sub = raw.sub
  if (sub && typeof sub === "object" && !Array.isArray(sub)) {
    for (const [genre, tags] of Object.entries(sub as Record<string, unknown>)) {
      const key = genre.trim()
      if (!key || key.length > CUSTOM_TAG_LIMITS.genre || FORBIDDEN_NAMES.has(key)) continue
      if (Object.keys(normalized.sub).length >= CUSTOM_TAG_LIMITS.perGroup) break
      const list = cleanList(tags, CUSTOM_TAG_LIMITS.tag)
      if (list.length) normalized.sub[key] = list
    }
  }
  return normalized
}

/** 某组当前可见的自定义标签；子类按题材归属。 */
export function customTagsFor(custom: CustomTags, group: CustomTagGroup, genre?: string): string[] {
  if (group === "genre") return custom.genres
  if (group === "sub") return genre ? ownSub(custom, genre) : []
  return custom[group]
}

/** 添加前的校验；返回中文错误或 null。builtins 为该组内置词表（跨频道用全集）。 */
export function customTagError(input: {
  group: CustomTagGroup
  name: string
  custom: CustomTags
  builtins: readonly string[]
  genre?: string
}): string | null {
  const name = input.name.trim()
  if (!name) return "请输入标签名称"
  if (TAG_SEPARATORS.test(name)) return "标签名称不能包含 、 ， / 或换行"
  const max = input.group === "genre" ? CUSTOM_TAG_LIMITS.genre : CUSTOM_TAG_LIMITS.tag
  if (name.length > max) return `最多 ${max} 字`
  if (FORBIDDEN_NAMES.has(name)) return "该名称不可用"
  if (input.group === "genre" && (name === "全部" || name === "不限")) return "「全部」「不限」为保留选项"
  if (input.builtins.includes(name)) return "已存在同名标签"
  const existing = customTagsFor(input.custom, input.group, input.genre)
  if (existing.includes(name)) return "已存在同名标签"
  if (existing.length >= CUSTOM_TAG_LIMITS.perGroup) return `每类最多添加 ${CUSTOM_TAG_LIMITS.perGroup} 个`
  return null
}

/** 返回新对象；名称非法、已存在或与内置重名时返回等价的克隆（调用方应先走 customTagError）。 */
export function addCustomTag(custom: CustomTags, group: CustomTagGroup, name: string, genre?: string, builtins: readonly string[] = []): CustomTags {
  const next = clone(custom)
  const trimmed = name.trim()
  if (customTagError({ group, name: trimmed, custom, builtins, genre })) return next
  if (group === "genre") next.genres.push(trimmed)
  else if (group === "sub") {
    if (!genre || FORBIDDEN_NAMES.has(genre)) return next
    const current = ownSub(next, genre)
    next.sub = { ...next.sub, [genre]: [...current, trimmed] }
  } else next[group].push(trimmed)
  return next
}

/** 返回新对象；删除题材时连带删除它的自定义子类。 */
export function removeCustomTag(custom: CustomTags, group: CustomTagGroup, name: string, genre?: string): CustomTags {
  const next = clone(custom)
  const trimmed = name.trim()
  if (group === "genre") {
    next.genres = next.genres.filter(tag => tag !== trimmed)
    if (Object.hasOwn(next.sub, trimmed)) {
      const { [trimmed]: _removed, ...rest } = next.sub
      next.sub = rest
    }
  } else if (group === "sub") {
    if (!genre || !Object.hasOwn(next.sub, genre)) return next
    const rest = next.sub[genre].filter(tag => tag !== trimmed)
    const { [genre]: _removed, ...others } = next.sub
    next.sub = rest.length ? { ...others, [genre]: rest } : others
  } else next[group] = next[group].filter(tag => tag !== trimmed)
  return next
}