import { NextResponse } from "next/server"
import { z } from "zod"

import { auth } from "@/lib/auth"
import { ContentError } from "@/lib/content-errors"
import { getChatTurn } from "@/lib/services/chat-turn"
import { withdrawChatMessages } from "@/lib/services/chat-withdraw"

type RouteContext = { params: Promise<{ id: string }> }

const withdrawSchema = z.object({
  messageId: z.string().min(1),
  mode: z.enum(["withdraw", "edit"]).optional(),
}).strict()

/** 撤回用户消息及其后的对话（编辑发送传 mode: "edit"） */
export async function POST(request: Request, ctx: RouteContext) {
  const { id } = await ctx.params
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const body = await request.json().catch(() => null)
  const parsed = withdrawSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "参数不合法" }, { status: 400 })
  }

  try {
    const result = await withdrawChatMessages(session.user.id, id, parsed.data.messageId, parsed.data.mode ?? "withdraw")
    let turnState = null
    if (result.latestRemainingTurnId) {
      try {
        turnState = await getChatTurn(session.user.id, result.latestRemainingTurnId)
      } catch {
        turnState = null
      }
    }
    return NextResponse.json({ removed: result.removed, turnState })
  } catch (error) {
    if (error instanceof ContentError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
    }
    throw error
  }
}
