import { z } from "zod"

/** UTF-16 units, shared by the estimate, submitted batches, and worker validation. */
export const FLAVOR_LIMITS = {
  batch: 8000, fields: 32, boundary: 160, items: 12, quote: 12000,
  context: 2000, instruction: 2000, explanation: 1000,
} as const
const required = (max: number) => z.string().max(max).refine(value => !!value.trim())
const revision = z.int().nonnegative()
const common = {
  kind: z.enum(["chapter", "character", "item", "scene", "world", "setting", "foreshadow"]),
  modelId: required(200), effort: required(40).nullable(), authRevision: revision.optional(),
}
const fieldSchema = z.strictObject({
  field: required(200), label: required(200), text: required(FLAVOR_LIMITS.batch),
  before: z.string().max(FLAVOR_LIMITS.boundary).optional(), after: z.string().max(FLAVOR_LIMITS.boundary).optional(),
})
const description = required(FLAVOR_LIMITS.explanation)
const context = z.string().max(FLAVOR_LIMITS.context)
const draft = z.string().max(FLAVOR_LIMITS.quote).refine(value => value === "" || !!value.trim())
const itemSchema = z.strictObject({
  id: required(200), quote: required(FLAVOR_LIMITS.quote), before: context, after: context,
  reason: description, hint: description, current: draft.optional(),
  instruction: z.string().max(FLAVOR_LIMITS.instruction).optional(),
})
export type ReadField = z.infer<typeof fieldSchema>
export type RewriteItem = z.infer<typeof itemSchema>
export function itemSize(item: RewriteItem) {
  return item.quote.length + item.before.length + item.after.length + item.reason.length + item.hint.length
    + (item.current?.length ?? 0) + (item.instruction?.length ?? 0)
}
export const flavorRequest = z.discriminatedUnion("task", [
  z.strictObject({ ...common, task: z.literal("read"), fields: z.array(fieldSchema).min(1).max(FLAVOR_LIMITS.fields),
    chapterId: required(200).optional(), compareDrafts: z.literal(true).optional() }),
  z.strictObject({ ...common, task: z.literal("rewrite"), items: z.array(itemSchema).min(1).max(FLAVOR_LIMITS.items) }),
]).refine(request => {
  if (request.task === "read") {
    const { fields } = request
    return new Set(fields.map(f => f.field)).size === fields.length
      && (request.chapterId === undefined || (request.kind === "chapter" && fields.length === 1 && fields[0].field === "content"))
      && (!request.compareDrafts || (request.chapterId !== undefined && fields[0]?.before === undefined && fields[0]?.after === undefined))
      && fields.reduce((sum, f) => sum + f.text.length, 0) <= FLAVOR_LIMITS.batch
      && (request.kind !== "foreshadow" || fields.every(f => f.field === "content"))
  }
  const { items } = request
  return new Set(items.map(i => i.id)).size === items.length
    && items.every(item => item.current !== undefined ? items.length === 1 : item.instruction === undefined)
    && (items.length === 1 || items.reduce((sum, i) => sum + itemSize(i), 0) <= FLAVOR_LIMITS.batch)
})
export type FlavorRequest = z.infer<typeof flavorRequest>

const issueSchema = z.strictObject({
  field: required(200), quote: required(FLAVOR_LIMITS.batch), title: required(120), reason: description, hint: description,
  start: z.int().nonnegative().optional(), index: z.number().min(0).max(100).optional(),
})
const resultSchema = z.strictObject({ id: required(200), text: draft })
export const readOutput = z.strictObject({ issues: z.array(issueSchema).max(256) })
export const rewriteOutput = z.strictObject({ items: z.array(resultSchema).min(1).max(FLAVOR_LIMITS.items) })
// Counts are supplied by the service after checking every group in a batch.
// Short passages and materials can still return a report without group metadata.
const readingSummary = z.strictObject({
  groups: z.int().min(1).max(256),
  uncertain: z.int().nonnegative(),
}).refine(({ groups, uncertain }) => uncertain <= groups)
export type ReadingSummary = z.infer<typeof readingSummary>
// The local project may supply adoption history. Never accept it from model output.
const chapterSource = z.strictObject({ adoptions: z.int().positive(), exact: z.boolean(), matchedChars: z.int().min(20).optional() })
export type ChapterSource = z.infer<typeof chapterSource>
export const readResponse = readOutput.extend({
  authRevision: revision, reading: readingSummary.optional(), chapterSource: chapterSource.optional(),
})
// Only the service may report protected lines. Never accept this field from the model.
const reviewedDraft = resultSchema.extend({ retainedLines: z.int().positive().max(FLAVOR_LIMITS.quote).optional() })
export const rewriteResponse = rewriteOutput.extend({
  authRevision: revision, items: z.array(reviewedDraft).min(1).max(FLAVOR_LIMITS.items),
})
export type FlavorIssue = z.infer<typeof issueSchema>
export type FlavorDraft = z.infer<typeof reviewedDraft>

/** A rejected quote must never turn a partial assessment into a clean report. */
export function anchorIssues(fields: ReadField[], issues: FlavorIssue[]) {
  const sources = new Map(fields.map(f => [f.field, f.text]))
  return issues.map(issue => {
    const text = sources.get(issue.field)
    const start = issue.start ?? text?.indexOf(issue.quote)
    if (!text || start === undefined || start < 0 || !text.startsWith(issue.quote, start)
        || (issue.start === undefined && text.indexOf(issue.quote, start + 1) !== -1)) {
      throw new Error("部分原句未能准确定位，请缩小检测范围后重试")
    }
    return { ...issue, start }
  })
}

export function orderDrafts(items: RewriteItem[], drafts: FlavorDraft[]) {
  const byId = new Map(drafts.map(item => [item.id, item]))
  if (byId.size !== drafts.length || drafts.length !== items.length || items.some(i => !byId.has(i.id))) {
    throw new Error("改稿与勾选的原句未能逐一对应，请重试")
  }
  return items.map(item => byId.get(item.id)!)
}
