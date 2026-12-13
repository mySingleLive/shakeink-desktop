import { NextResponse } from "next/server"
import { toErrorResponse } from "@/lib/ai/errors"
import { prepareTextSelectionRewrite } from "@/lib/services/selection-ai"
import { textSelectionRequestSchema as schema } from "@/lib/selection-ai-request"
import { firstIssueMessage, getOwnedNovel } from "../lib"

type RouteContext = { params: Promise<{ id: string }> }

/** docs/630 §4.6: streamed rewrite of a selection in a Markdown text editor. Output is not persisted; disconnect aborts upstream. */
export async function POST(request: Request, ctx: RouteContext) {
  const { id } = await ctx.params
  const owned = await getOwnedNovel(id)
  if ("error" in owned) return owned.error
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssueMessage(parsed.error, "参数不合法") }, { status: 400 })
  const abort = new AbortController()
  let events: AsyncIterable<unknown>
  try {
    events = await prepareTextSelectionRewrite({ userId: owned.session.user.id, novelId: id }, parsed.data as Parameters<typeof prepareTextSelectionRewrite>[1], AbortSignal.any([request.signal, abort.signal]))
  } catch (error) { return toErrorResponse(error) }
  const encoder = new TextEncoder()
  let connected = true
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const event of events) {
          if (!connected) break
          const { type, ...data } = event as { type: string }
          try { controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type, data })}\n\n`)) } catch { connected = false }
        }
      } finally { if (connected) controller.close() }
    },
    cancel() { connected = false; abort.abort() },
  })
  return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache", "X-Accel-Buffering": "no" } })
}
