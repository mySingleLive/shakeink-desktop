import { flavorErrorResponse, runFlavor } from "@desktop/service/ai-flavor"
import { flavorRequest } from "@/lib/ai-flavor/llm-contract"
import { getOwnedNovel } from "../lib"

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params
    const owned = await getOwnedNovel(id)
    if ("error" in owned) return owned.error
    const parsed = flavorRequest.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return Response.json({ error: "请检查模型、文字范围和修改要求" }, { status: 400 })
    const result = await runFlavor(owned.session.user.id, id, parsed.data, request.signal)
    return Response.json(result, { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    return flavorErrorResponse(error, request.signal)
  }
}
