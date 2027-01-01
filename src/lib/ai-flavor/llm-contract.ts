import { z } from "zod"

/** UTF-16 units, shared by the estimate, submitted batches, and worker validation. */
export const FLAVOR_LIMITS = {
  batch: 8000, fields: 32, boundary: 160, items: 12, quote: 12000,
  context: 2000, instruction: 2000, explanation: 1000, issues: 256,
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
// Reject malformed output before comparison can strip controls and turn a
// bad reply into "unchanged". Keep the same TAB/LF/CR exceptions as prepareChanges.
const resultSchema = z.strictObject({
  id: required(200),
  text: draft.refine(value => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/u.test(value)),
})
export const readOutput = z.strictObject({ issues: z.array(issueSchema).max(FLAVOR_LIMITS.issues) })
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
// Only the service may report protected lines or an unsuccessful rewrite.
// Keep rewriteOutput strict so the model cannot make either claim.
export const reviewedDraft = resultSchema.extend({ retainedLines: z.int().positive().max(FLAVOR_LIMITS.quote).optional() })
const rewriteResult = z.union([reviewedDraft, z.strictObject({
  id: required(200), unchanged: z.literal(true), blocked: z.enum(["tokens","quote"]).optional(),
})])
export const rewriteResponse = rewriteOutput.extend({
  authRevision: revision, items: z.array(rewriteResult).min(1).max(FLAVOR_LIMITS.items),
})
export type FlavorIssue = z.infer<typeof issueSchema>
export type FlavorDraft = z.infer<typeof reviewedDraft>
export type FlavorRewriteResult = z.infer<typeof rewriteResult>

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

// Normalize only for comparison. Preserve the draft for all protection checks.
function wording(value: string, keepQuotes = false) {
  return value.normalize("NFKC")
    .replace(/[\s\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/gu, "")
    // Keep punctuation used in numbers (e.g. -1.5%, 2~3) and operations.
    // Currency and mathematical symbols remain significant by default.
    .replace(/((?<=\d)[%‰‱]|[-~](?=\d)|(?<=\d)[.,:](?=\d)|(?<=[a-zA-Z\d])[-*/^](?=[a-zA-Z\d]))|([“”‘’「」『』"])|[\p{P}\p{So}\p{Sk}~]/gu,
      keepQuotes ? "$1$2" : "$1")
}

// Accept up to two short editorial clauses in either order. A match only
// disqualifies the reply if nothing but those clauses and a copied draft remain.
function skipEditorialNotes(value: string) {
  for (let i = 0; i < 2 && value; i++) {
    const note = value.replace(/^(?:此处|[本该此这][段句])?(?:建议|请|可直接|可以)?/u, "")
    const clause = /^(?:保留|保持)(?:原文|原句|原样|原稿|原有表述|当前版本)(?:即可|不变)?/u.exec(note)
      ?? /^(?:原文|原句|原稿|原样|当前版本)(?:可以|可|建议)?(?:保留|不变|不动)(?:即可)?/u.exec(note)
      ?? /^(?:原文|原句)?(?:无需|无须|不必|不需要|未作|未做|不作|不做)(?:修改|改动|改写|调整|优化)/u.exec(note)
    if (!clause) break
    value = note.slice(clause[0].length)
  }
  return value
}

const lineBreak = /\r\n|[\r\n\u0085\u2028\u2029]/u

// A copied line with an editorial note before or after it is still a note.
// Preserve quotation marks here so dialogue is distinct from an instruction.
function isEditorialReply(text: string, sources: string[]) {
  const value = wording(text)
  if (!value) return false
  if (!skipEditorialNotes(value)) return true
  const quoted = wording(text, true)
  const body = skipEditorialNotes(quoted)
  return sources.some(source => {
    const copy = wording(source, true)
    return !!copy && quoted !== copy && body.startsWith(copy) && !skipEditorialNotes(body.slice(copy.length))
  })
}

export function isEffectiveDraft(quote: string, text: string, current?: string): boolean {
  // An explicit deletion is distinct from a blank or punctuation-only reply.
  if (text === "") return quote !== "" && current !== ""
  const next = wording(text)
  const sources = [quote, current ?? ""]
  if (!next || sources.some(source => next === wording(source)) || isEditorialReply(text,sources)) return false
  if (!lineBreak.test(text)) return true
  // A long draft can contain a model's instruction in just one replacement
  // line. Do not mistake the author's own, unchanged dialogue for that reply.
  const [original, selected] = sources.map(source => source.split(lineBreak))
  return text.split(lineBreak).every((line, i) => {
    const source = original[i] ?? ""
    return wording(line) === wording(source) || !isEditorialReply(line,[source,selected[i] ?? ""])
  })
}

/** Check the full set of IDs before publishing any result. The renderer also
 * checks plain drafts from earlier services against the exact requested text. */
export function orderDrafts(items: RewriteItem[], drafts: FlavorRewriteResult[]): FlavorRewriteResult[] {
  const byId = new Map(drafts.map(item => [item.id, item]))
  if (byId.size !== drafts.length || drafts.length !== items.length || items.some(i => !byId.has(i.id))) {
    throw new Error("改稿与勾选的原句未能逐一对应，请重试")
  }
  return items.map<FlavorRewriteResult>(({ id, quote, current }) => {
    const draft = byId.get(id)!
    if ("unchanged" in draft || isEffectiveDraft(quote, draft.text, current)) return draft
    return { id, unchanged: true }
  })
}
