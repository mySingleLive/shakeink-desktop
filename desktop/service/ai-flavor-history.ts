import { prisma } from "@/lib/db"
import { contentHash } from "@/lib/services/content-commit"
import type { ChapterSource } from "@/lib/ai-flavor/llm-contract"

// Store only windows of the current chapter. Even for repeated sentences we
// scan each start once, and count the union of the matched intervals.
export function sharedCharacterCount(text: string, drafts: string[]) {
  const width = 20
  const chars = Array.from(text.replace(/\s/gu,""))
  const windows = chars.slice(width-1).map((_,i)=>chars.slice(i,i+width).join(""))
  const pending = new Set(windows)
  for (const draft of drafts) {
    const prior = Array.from(draft.replace(/\s/gu,""))
    for (let i=0; i+width<=prior.length && pending.size; i++) {
      pending.delete(prior.slice(i,i+width).join(""))
    }
  }
  let end = 0, matched = 0
  for (const [i,key] of windows.entries()) {
    if (pending.has(key)) continue
    matched += i + width - Math.max(end,i)
    end = i + width
  }
  return matched
}

type History = { adoptions:number; exact:boolean; drafts?: {hash:string; text:string}[] | null }

/** Local provenance only. One snapshot joins the accepted writer candidate to
 * its commit receipt. No candidate text, run transcript or identifier is returned. */
export async function chapterHistory(userId: string, novelId: string, chapterId: string, text: string, compare = false):
    Promise<ChapterSource | undefined> {
  const hash = contentHash(text)
  const [history] = await prisma.$queryRaw<History[]>`
    WITH accepted AS (
    SELECT m."operationId", c.id, c."contentHash" AS hash,
           CASE WHEN ${compare} AND encode(sha256(convert_to(ch.content, 'UTF8')), 'hex') = ${hash}
                THEN octet_length(c.content) END AS bytes
    FROM "ContentCandidate" c
    JOIN "Chapter" ch ON ch.id = c."chapterId"
    JOIN "Volume" v ON v.id = ch."volumeId" AND v."novelId" = c."novelId"
    JOIN "Novel" n ON n.id = c."novelId" AND n."userId" = c."userId" AND n.status <> 'DELETED'
    JOIN "SubAgentRun" r ON r.id = c."sourceRunId" AND r."novelId" = c."novelId"
      AND r."agentKind" = 'writer' AND r.status = 'done'
      AND ((r."targetType" IS NULL AND r."targetId" IS NULL)
        OR (r."targetType" = 'CHAPTER_CONTENT' AND r."targetId" = ch.id))
    JOIN "ContentMutation" m ON m."userId" = c."userId" AND m."novelId" = c."novelId"
      AND m."operationId" = c."acceptedOperationId"
      AND m."targetType" = 'CHAPTER_CONTENT' AND m."targetId" = ch.id
      AND m."afterVersion" BETWEEN 1 AND ch.version AND m."afterHash" = c."contentHash"
    WHERE c."userId" = ${userId} AND c."novelId" = ${novelId} AND c."chapterId" = ${chapterId}
      AND c.status = 'accepted' AND c."contentHash" ~ '^[0-9a-f]{64}$'
      AND btrim(c."sourceRunId") <> '' AND btrim(c."acceptedOperationId") <> ''
    ), stats AS (
      SELECT count(DISTINCT "operationId")::int AS adoptions,
             coalesce(bool_or(hash = ${hash}), false) AS exact,
             count(*) BETWEEN 1 AND 32 AND count(bytes) = count(*) AND sum(bytes) <= 262144 AS bounded
      FROM accepted
    )
    SELECT adoptions, exact, CASE WHEN bounded AND NOT exact THEN (
      SELECT json_agg(json_build_object('hash', a.hash, 'text', c.content))
      FROM accepted a JOIN "ContentCandidate" c ON c.id = a.id
    ) END AS drafts FROM stats
  `
  if (!history?.adoptions) return
  const { adoptions, exact, drafts } = history
  if (compare && !exact && drafts?.length === adoptions &&
      drafts.every(d=>typeof d.text === "string" && !!d.text.trim() && contentHash(d.text) === d.hash)) {
    const matchedChars = sharedCharacterCount(text,drafts.map(d=>d.text))
    if (matchedChars) return {adoptions,exact,matchedChars}
  }
  return {adoptions,exact}
}
