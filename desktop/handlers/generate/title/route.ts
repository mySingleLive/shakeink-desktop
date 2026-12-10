import { NextResponse } from "next/server"

import { auth } from "@/lib/auth"
import { suggestWorkTitle, workTitleRequestSchema } from "@/lib/services/work-title-suggestion"

const FAILURE = {
  NO_TEXT_MODEL: { status: 409, error: "先在设置中添加文本模型" },
  TITLE_UNUSABLE: { status: 422, error: "起名未完成，请重试" },
  GENERATION_FAILED: { status: 502, error: "起名未完成，请重试" },
} as const

/** docs/625 §3: AI naming for the 创建作品 dialog (desktop addition, no Web counterpart). */
export async function POST(request: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "未登录" }, { status: 401 })
  const parsed = workTitleRequestSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "参数不合法" }, { status: 400 })
  const result = await suggestWorkTitle(session.user.id, parsed.data, { abortSignal: request.signal })
  if (result.ok) return NextResponse.json({ title: result.title })
  const failure = FAILURE[result.code]
  return NextResponse.json({ error: failure.error, code: result.code }, { status: failure.status })
}
