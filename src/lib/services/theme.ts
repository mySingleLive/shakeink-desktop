import { z } from "zod"
import { ContentError } from "@/lib/content-errors"
import { POSITION_CHANNELS, POSITION_PENDING_FIELDS, POSITION_TAG_LENGTH, POSITION_TAG_LIMIT, normalizeChannel, normalizeLength, positionColumns, positionError, savedPositionSchema, type NovelPosition, type PositionPending } from "@/lib/creation-wizard/position"
import { WIZARD_LENGTHS } from "@/lib/creation-wizard/taxonomy"
import { lockContentOperation, requestHash } from "./content-commit"
import type { Theme } from "@/generated/prisma/client"
import { prisma } from "@/lib/db"
import { writeContentSnapshot } from "@/lib/services/version"

export const themeInputSchema = z.object({
  title: z.string().trim().min(1, "书名不能为空").max(100),
  synopsis: z.string().max(5000), referenceCases: z.string().max(5000),
  channel: z.string().max(50), genre: z.string().max(50), length: z.string().max(50).optional(),
  // 存量标签可原样保存；新增标签与数量在已有主题的基线上校验。
  tags: z.array(z.string()).max(1000),
  sellingPoints: z.string().max(2000), targetAudience: z.string().max(2000),
  /** AI 确认作者定位中的待确认字段（分析或询问作者后），只对 pending 中的字段生效 */
  confirmPending: z.array(z.enum(POSITION_PENDING_FIELDS)).max(POSITION_PENDING_FIELDS.length).optional(),
})
export type ThemeInput = z.infer<typeof themeInputSchema>
type ThemeWriteOptions = { source: "author"; userId: string; expectedVersion?: number; operationId?: string }

export async function getTheme(novelId: string) {
  return prisma.theme.findUnique({ where: { novelId } })
}

/**
 * 作品改名收口（侧栏重命名 / PATCH /api/novels/[id]）：Novel.title 与 Theme.title
 * 同事务同步，两边均带同名校守卫——同名不写、不触 updatedAt，反复提交同名不产生变更。
 * 主题不存在（如已回收）时只改 Novel.title；主题恢复/下次 upsertTheme 会再对齐。
 */
export async function renameNovelTitle(novelId: string, title: string) {
  await prisma.$transaction(async (tx) => {
    await tx.novel.updateMany({ where: { id: novelId, title: { not: title } }, data: { title } })
    await tx.theme.updateMany({ where: { novelId, title: { not: title } }, data: { title } })
  })
}

/**
 * 创建或更新主题。已存在时 version+1 并写入 ContentVersion 快照（reason="主题更新"）。
 * 主题书名即作品显示名：同步 Novel.title，保证侧栏/头图与主题面板一致。
 */
export async function upsertTheme(novelId: string, input: ThemeInput, options?: ThemeWriteOptions) {
  return prisma.$transaction(async tx => {
    if (options?.operationId) await lockContentOperation(tx, options.userId, options.operationId)
    await lockContentOperation(tx, "theme", novelId)
    const novel = await tx.novel.findUnique({ where: { id: novelId } })
    if (!novel || novel.status === "DELETED" || (options && novel.userId !== options.userId)) throw new ContentError("TARGET_NOT_FOUND", "作品不存在或无权访问", 404)
    const fingerprint = requestHash({ novelId, input, options })
    if (options?.operationId) {
      const prior = await tx.contentMutation.findUnique({ where: { userId_operationId: { userId: options.userId, operationId: options.operationId } } })
      if (prior) {
        if (prior.requestHash !== fingerprint) throw new ContentError("OPERATION_CONFLICT", "此保存编号已用于不同主题请求")
        return prior.result as unknown as Theme
      }
    }
    const existing = await tx.theme.findUnique({ where: { novelId } })
    if (options?.expectedVersion !== undefined && options.expectedVersion !== (existing?.version ?? 0)) throw new ContentError("VERSION_CONFLICT", "主题已被更新，草稿已保留；请核对最新主题后重试")
    const parsed = themeInputSchema.safeParse(input)
    if (!parsed.success) throw new ContentError("INVALID_THEME", parsed.error.issues[0]?.message ?? "主题参数不合法", 400)
    const { confirmPending = [], ...fields } = parsed.data
    const data = { ...fields, length: fields.length ?? existing?.length ?? "", tags: [...new Set(fields.tags.map(tag => existing?.tags.includes(tag) ? tag : tag.trim()))] }
    if (!options && !existing) {
      data.channel ||= "不限"
      data.genre ||= "全部"
    }
    const author = savedPositionSchema.safeParse(existing?.authorPosition)
    let authorPosition: NovelPosition | undefined
    if (!options && author.success) {
      // 作者定位锁定四列；只有 AI 显式确认的待确认字段取本次提交值，且只做字段自身校验。
      const { pending = [], ...locked } = author.data
      if (confirmPending.includes("length") && fields.length === undefined) throw new ContentError("INVALID_POSITION", "确认篇幅时须同时提交 length（不限传空字符串）", 400)
      const resolved = resolvePending(locked, pending, new Set(confirmPending), data)
      Object.assign(data, positionColumns(resolved.position))
      if (resolved.changed) authorPosition = resolved.position
    } else {
      const error = positionError(data, existing ?? undefined)
      if (error) throw new ContentError("INVALID_POSITION", error, 400)
      if (options) {
        // 作者保存只确认取值变化的字段，未动过的待确认字段继续交给 AI。
        const kept = author.success ? (author.data.pending ?? []).filter(item => existing && unchangedField(item.field, data, existing)) : []
        authorPosition = { ...positionColumns(data), ...(kept.length ? { pending: kept } : {}) }
      }
    }
    const changes = { ...data, ...(authorPosition ? { authorPosition } : {}) }
    const theme = existing
      ? await tx.theme.update({ where: { novelId }, data: { ...changes, version: { increment: 1 } } })
      : await tx.theme.create({ data: { novelId, ...changes } })
    await tx.novel.updateMany({ where: { id: novelId, title: { not: data.title } }, data: { title: data.title } })
    if (existing) await writeContentSnapshot({ targetType: "Theme", targetId: theme.id, version: theme.version, snapshot: theme, reason: "主题更新" }, tx)
    if (options?.operationId) await tx.contentMutation.create({ data: {
      userId: options.userId, novelId, targetType: "Theme", targetId: theme.id, operationId: options.operationId,
      requestHash: fingerprint, beforeVersion: existing?.version ?? null, afterVersion: theme.version,
      beforeHash: requestHash(existing), afterHash: requestHash(theme), result: JSON.parse(JSON.stringify(theme)),
    } })
    return theme
  })
}

type PositionFields = Pick<NovelPosition, "channel" | "genre" | "length" | "tags">

function unchangedField(field: PositionPending[number]["field"], next: PositionFields, previous: PositionFields): boolean {
  return field === "tags" ? JSON.stringify(next.tags) === JSON.stringify(previous.tags) : next[field] === previous[field]
}

function resolvePending(locked: PositionFields, pending: PositionPending, confirm: Set<string>, input: PositionFields): { position: NovelPosition; changed: boolean } {
  const next: PositionFields = { ...locked, tags: [...locked.tags] }
  const remaining = pending.filter(item => !confirm.has(item.field))
  if (remaining.length === pending.length) return { position: { ...next, ...(pending.length ? { pending } : {}) }, changed: false }
  for (const { field } of pending) {
    if (!confirm.has(field)) continue
    if (field === "channel") {
      const channel = normalizeChannel(input.channel)
      if (!channel || !(POSITION_CHANNELS as readonly string[]).includes(channel)) throw new ContentError("INVALID_POSITION", "频道须为不限、男频或女频", 400)
      next.channel = channel
    } else if (field === "length") {
      // 允许带括注的选项原文（如「长篇（30 万字以上）」）
      const length = input.length.trim() ? normalizeLength(input.length) : ""
      if (length === null || (length && !(WIZARD_LENGTHS as readonly string[]).includes(length))) throw new ContentError("INVALID_POSITION", "篇幅须为微型、短篇、中篇、长篇，或留空表示不限", 400)
      next.length = length
    } else if (field === "genre") {
      const genre = input.genre.trim() === "不限" ? "全部" : input.genre.trim()
      if (!genre || genre.length > 50) throw new ContentError("INVALID_POSITION", "题材须为 1 至 50 字", 400)
      next.genre = genre
    } else {
      const tags = [...new Set([...locked.tags, ...input.tags.map(tag => tag.trim()).filter(Boolean)])]
      if (tags.length > POSITION_TAG_LIMIT) throw new ContentError("INVALID_POSITION", `最多 ${POSITION_TAG_LIMIT} 个标签`, 400)
      if (tags.some(tag => tag.length > POSITION_TAG_LENGTH)) throw new ContentError("INVALID_POSITION", `标签须为 1 至 ${POSITION_TAG_LENGTH} 字`, 400)
      next.tags = tags
    }
  }
  return { position: { ...next, ...(remaining.length ? { pending: remaining } : {}) }, changed: true }
}
