import { waitWithAbort } from "../abortable-stream"
import { count, mergeReadings, type Scoped } from "./core"
import {
  FLAVOR_LIMITS as limits, anchorIssues, flavorRequest, itemSize, orderDrafts, readResponse, rewriteResponse,
  type ChapterSource, type FlavorRewriteResult, type FlavorIssue, type FlavorRequest, type ReadField, type ReadingSummary, type RewriteItem,
} from "./llm-contract"

export { FLAVOR_LIMITS, isEffectiveDraft } from "./llm-contract"
export type { FlavorIssue, FlavorDraft, FlavorRewriteResult, RewriteItem } from "./llm-contract"
type Selection = { novelId: string; kind: string; modelId: string; effort: string | null; authRevision?: number }
type Source = Pick<ReadField, "field" | "label" | "text">
type Chunk = { data: ReadField; offset: number }
type Batch = { task: "read"; fields: ReadField[]; chapterId?: string; compareDrafts?: true } | { task: "rewrite"; items: RewriteItem[] }

function batches<T>(source: T[], sizeOf: (item: T) => number, maximum: number, splitBefore?: (item: T) => boolean) {
  const result: T[][] = []
  let size = 0
  for (const item of source) {
    const length = sizeOf(item)
    if (!result.length || size + length > limits.batch || result.at(-1)!.length === maximum || splitBefore?.(item)) {
      result.push([])
      size = 0
    }
    result.at(-1)!.push(item)
    size += length
  }
  return result
}

// Prefer full paragraphs, then sentence boundaries. Boundary context is read-only and
// always comes from this field of the confirmed selection, never from the rest of the book.
function chunks({ field, label, text }: Source) {
  const result: Chunk[] = []
  const splitsPair = (at: number) => /[\uDC00-\uDFFF]/.test(text.charAt(at)) || (text[at - 1] === "\r" && text[at] === "\n")
  const safeEnd = (at: number) => splitsPair(at) ? at - 1 : at
  for (let offset = 0; offset < text.length;) {
    let end = offset + limits.batch
    if (end < text.length) {
      const halfway = offset + limits.batch / 2
      const tail = text.slice(halfway, end)
      const split = Math.max(tail.lastIndexOf("\n"), tail.lastIndexOf("。"), tail.lastIndexOf("！"), tail.lastIndexOf("？"))
      end = split < 0 ? safeEnd(end) : halfway + split + 1
    } else end = text.length
    const part = text.slice(offset, end)
    if (part.trim()) {
      const from = Math.max(0, offset - limits.boundary)
      result.push({ offset, data: {
        field, label, text: part,
        ...(offset > 0 && { before: text.slice(splitsPair(from) ? from + 1 : from, offset) }),
        ...(end < text.length && { after: text.slice(end, safeEnd(end + limits.boundary)) }),
      } })
    }
    offset = end
  }
  return result
}
function readBatches(fields: readonly Source[]) {
  // Even if a whitespace-only chunk was skipped, field names must be unique within a request.
  return batches(fields.flatMap(chunks), c => c.data.text.length, limits.fields, c => c.offset > 0)
}
function rewriteBatches(items: readonly RewriteItem[]) {
  // Explicit allowlist excludes history, notes and any other editor metadata.
  return batches(items.map(({ id, quote, before, after, reason, hint, current, instruction }) =>
    ({ id, quote, before, after, reason, hint, current, instruction })), itemSize, limits.items)
}
export const readFlavorRequests = (fields: readonly Source[]) => readBatches(fields).length
export const rewriteFlavorRequests = (items: readonly RewriteItem[]) => rewriteBatches(items).length

function prepare(input: Selection, data: Batch) {
  const { novelId, modelId, kind, effort, authRevision } = input
  if (!novelId.trim() || !modelId.trim()) throw new Error("请先选择作品和文本模型")
  const result = flavorRequest.safeParse({ modelId, kind, effort, authRevision, ...data })
  if (!result.success) throw new Error("文字范围或修改要求无效，请缩短内容后重试")
  return result.data
}

// The worker enforces the configured model-response idle timeout. An explicit stop
// also drops any IPC result already in flight, even when the transport resolves late.
async function post(novelId: string, body: FlavorRequest, signal: AbortSignal) {
  signal.throwIfAborted()
  const response = await waitWithAbort(fetch("/api/novels/" + encodeURIComponent(novelId) + "/ai-flavor", {
    method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" }, signal,
  }), signal)
  const result = await waitWithAbort(response.json().catch(() => null), signal)
  signal.throwIfAborted()
  if (!response.ok) throw new Error(result?.error || "模型请求失败，请稍后重试")
  if (body.authRevision !== undefined && result?.authRevision !== body.authRevision) throw new Error("模型配置已变更，请重新选择")
  return result as unknown
}

export async function readFlavor(input: Selection & { fields: readonly Source[] }, signal: AbortSignal): Promise<FlavorIssue[]> {
  return (await readFlavorReport(input, signal)).issues
}

// After mergeReadings validates and deduplicates notes, count provenance at the
// final document offsets. Repeated wording can be local in one place and model
// supplied in another, including between fields or across selection boundaries.
export function mergeFlavorReport(scoped: Scoped[], notes: FlavorIssue[]) {
  const findings = mergeReadings(scoped, notes)
  const sources = new Map(scoped.map(f => [f.field, { ...f, spans:new Map<number,string>() }]))
  for (const note of notes) {
    const source = sources.get(note.field)!
    const at = note.start ?? source.text.indexOf(note.quote)
    source.spans.set(source.offset + at, note.quote)
  }
  const localIds = new Set<string>()
  for (const hit of findings) {
    if (sources.get(hit.field)?.spans.get(hit.start) !== hit.quote) localIds.add(hit.id)
  }
  return { findings, localIds }
}

export async function readFlavorReport(input: Selection & { fields: readonly Source[]; chapterId?: string }, signal: AbortSignal):
    Promise<{ issues: FlavorIssue[]; reading?: ReadingSummary; chapterSource?: ChapterSource }> {
  signal.throwIfAborted()
  const { fields, novelId, chapterId } = input
  if (!fields.length || new Set(fields.map(f => f.field)).size !== fields.length || fields.some(f => !f.text.trim())
      || (chapterId !== undefined && fields.length !== 1)) {
    throw new Error("请检查检测范围内的字段与文字")
  }
  // Validate every request before the first paid call. Publish only the complete report.
  const batches = readBatches(fields)
  const complete = chapterId !== undefined && batches.length === 1 && batches[0][0].data.text === fields[0].text
  const plan = batches.map((batch, index) => ({
    body: prepare(input, { task: "read", fields: batch.map(c => c.data),
      ...(index === 0 && { chapterId }), ...(complete && { compareDrafts: true }) }),
    offsets: new Map(batch.map(c => [c.data.field, c.offset])),
  }))
  let revision = input.authRevision
  const issues: FlavorIssue[] = []
  const reading = { groups: 0, uncertain: 0 }
  let chapterSource: ChapterSource | undefined
  for (const { body, offsets } of plan) {
    if (body.task !== "read") throw new Error("检测范围无效")
    const result = readResponse.safeParse(await post(novelId, { ...body, authRevision: revision }, signal))
    if (!result.success) throw new Error("精读结果不完整，请重试")
    revision = result.data.authRevision
    if (result.data.reading) {
      reading.groups += result.data.reading.groups
      reading.uncertain += result.data.reading.uncertain
    }
    if (body.chapterId && result.data.chapterSource) {
      // The first batch may match a draft even though the whole chapter differs.
      const { adoptions, exact, matchedChars } = result.data.chapterSource
      chapterSource = { adoptions, exact: complete && exact }
      if (body.compareDrafts && !exact && matchedChars !== undefined && matchedChars <= count(fields[0].text)) {
        chapterSource.matchedChars = matchedChars
      }
    }
    for (const issue of anchorIssues(body.fields, result.data.issues)) {
      issues.push({ ...issue, start: offsets.get(issue.field)! + issue.start })
    }
  }
  return { issues, ...(reading.groups && { reading }), ...(chapterSource && { chapterSource }) }
}

export async function rewriteFlavor(input: Selection & { items: readonly RewriteItem[] }, signal: AbortSignal): Promise<FlavorRewriteResult[]> {
  signal.throwIfAborted()
  const { items, novelId } = input
  if (!items.length || new Set(items.map(i => i.id)).size !== items.length) throw new Error("请检查勾选的原句")
  if (items.length > 1 && items.some(i => i.current !== undefined)) throw new Error("每次只能优化一处改稿")
  const plan = rewriteBatches(items).map(batch => prepare(input, { task: "rewrite", items: batch }))
  let revision = input.authRevision
  const drafts: FlavorRewriteResult[] = []
  for (const body of plan) {
    if (body.task !== "rewrite") throw new Error("改稿范围无效")
    const result = rewriteResponse.safeParse(await post(novelId, { ...body, authRevision: revision }, signal))
    if (!result.success) throw new Error("改稿结果不完整，请重试")
    revision = result.data.authRevision
    drafts.push(...orderDrafts(body.items, result.data.items))
  }
  return drafts
}
