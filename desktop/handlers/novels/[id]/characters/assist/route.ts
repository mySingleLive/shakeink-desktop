import { NextResponse } from "next/server"
import { z } from "zod"

import { buildNovelContext } from "@/lib/ai/context"
import { toErrorResponse } from "@/lib/ai/errors"
import { withCharacterWritingGuide } from "@/lib/ai/character-writing"
import { characterDraftSchema } from "@/lib/ai/character-writing-schema"
import { generateJSON, StructuredGenerationError } from "@/lib/ai/generate"
import { getModelByIdForUser } from "@/lib/ai/provider"
import { relationshipLabelRequest } from "@/lib/ai/relationship-labels"
import { RELATIONSHIP_NAMING } from "@/lib/relationship-rules"
import { relationshipSyncRequest } from "@/lib/ai/relationship-sync"
import { labelRelationships, syncRelationships } from "@/lib/ai/relationship-sync-service"
import { renderPrompt } from "@/lib/prompts/render"
import { CharacterRoleType } from "@/generated/prisma/enums"
import { ContentError } from "@/lib/content-errors"
import { listCharacters } from "@/lib/services/character"
import { commitRelationships } from "@/lib/services/relationship-commit"

import { firstIssueMessage, getOwnedNovel } from "../../lib"
import { relationshipSchema } from "../character-schema"

type RouteContext = { params: Promise<{ id: string }> }

const assistSchema = z.object({
  roleType: z.enum(CharacterRoleType),
  instruction: z.string().trim().max(2000).default(""),
})

const characterId = z.string().trim().min(1).max(200)
const commitSchema = z.strictObject({
  kind: z.literal("relationshipCommit"),
  selfId: characterId,
  changes: z.array(z.strictObject({
    id: characterId,
    expectedVersion: z.number().int().positive(),
    relationships: z.array(relationshipSchema.strict()).max(50),
  })).min(1).max(51),
})

const DRAFT_FIELD_GUIDE =
  "\n\naliases 字段为字符串数组（别名/外号）；relationships 字段为数组：[{ \"target\": \"关系对象\", \"description\": \"关系描述\" }]；motivations 字段为有序层数组：[{ \"items\": [{ \"text\": \"动机内容\", \"importance\": 1~5 }] }]，第 1 层最表面、末层最根本，每层可并列多条；beliefs 字段为对象：{ \"worldview\": \"世界观\", \"values\": \"价值观\", \"outlook\": \"人生观\" }（均可选）；bigFive 字段为对象：{ \"openness\": 0~100, \"conscientiousness\": 0~100, \"extraversion\": 0~100, \"agreeableness\": 0~100, \"neuroticism\": 0~100 }——它是角色性格的骨架，必须先定 personality/personalityTags 再据其推定、互相印证（内向→extraversion 给低、严谨自律→conscientiousness 给高、多疑→agreeableness 偏低），要有区分度、不给五维全 50 的中庸值。"

/**
 * AI 生成角色草稿（不落库，前端预览确认后填入表单）。
 * 使用 character.assist 模板（变量：theme / roleType / existingCharacters / userHint），
 * 校验生成的角色资料后，仍按表单约定返回 JSON 字符串。
 */
export async function POST(request: Request, ctx: RouteContext) {
  const { id } = await ctx.params
  const result = await getOwnedNovel(id)
  if ("error" in result) return result.error

  const body = await request.json().catch(() => null)
  if (body?.kind === "relationshipCommit") {
    const input = commitSchema.safeParse(body)
    if (!input.success) return NextResponse.json({ error: "关系保存参数不合法" }, { status: 400 })
    try {
      const { selfId, changes } = input.data
      const characters = await commitRelationships(id, selfId, changes, request.signal)
      return NextResponse.json({ characters })
    } catch (error) {
      if (error instanceof ContentError)
        return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
      return NextResponse.json({ error: "未能保存人物关系，请重新核对。" }, { status: 500 })
    }
  }
  if (body?.kind === "relationshipSync") {
    const input = relationshipSyncRequest.safeParse(body)
    if (!input.success) return NextResponse.json({ error: "模型选择或关系同步参数不合法" }, { status: 400 })
    try {
      const data = await syncRelationships(result.session.user.id, id, input.data, request.signal)
      if (!data) return NextResponse.json({ error: "所选角色不在当前作品内或已变更" }, { status: 400 })
      return NextResponse.json(data)
    } catch {
      return NextResponse.json({ error: "未能同步人物关系，请检查所选模型和服务状态" }, { status: 503 })
    }
  }
  if (body?.kind === "relationshipLabels") {
    const input = relationshipLabelRequest.safeParse(body)
    if (!input.success) return NextResponse.json({ error: "模型选择或关系标签同步参数不合法" }, { status: 400 })
    try {
      const userId = result.session.user.id
      const { modelId, authRevision, entries } = input.data
      const resolvedModel = await getModelByIdForUser(userId, modelId, { expectedAuthRevision: authRevision })
      return NextResponse.json(await labelRelationships({ userId, novelId: id, resolvedModel, abortSignal: request.signal }, entries))
    } catch (error) {
      // Provider errors can contain the original request.
      return NextResponse.json({ error: "未能同步关系标签" }, {
        status: error instanceof StructuredGenerationError ? 422 : 503,
      })
    }
  }
  const parsed = assistSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: firstIssueMessage(parsed.error, "参数不合法") },
      { status: 400 }
    )
  }

  try {
    const context = await buildNovelContext(id)
    const existing = await listCharacters(id)

    const rendered = await renderPrompt("character.assist", {
      theme: context,
      roleType: parsed.data.roleType,
      existingCharacters:
        existing.length > 0
          ? existing.map((c) => `- ${c.name}（${c.roleType}）：${c.personality}`).join("\n")
          : "（暂无）",
      userHint: parsed.data.instruction || "（无，请自由发挥）",
    })

    const { data } = await generateJSON({
      userId: result.session.user.id,
      novelId: id,
      action: "character.assist",
      prompt: withCharacterWritingGuide(rendered) + DRAFT_FIELD_GUIDE + "\n关系描述用 **关系名** 加空格开头。" + RELATIONSHIP_NAMING,
      schema: characterDraftSchema,
    })

    return NextResponse.json({ text: JSON.stringify(data) })
  } catch (err) {
    return toErrorResponse(err)
  }
}
