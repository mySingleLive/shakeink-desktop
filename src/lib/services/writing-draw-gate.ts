/**
 * 写作子任务（正文抽卡）的服务端闸门。
 *
 * 作者在任务菜单选择「正文抽卡」后，本回合必须立刻抽卡：
 * - 抽卡前（pre-draw）：只允许读工具与 approveOutline / drawChapterCandidates，并把本步唯一动作与精确参数告诉模型；
 * - 抽卡成功后（select）：只允许读工具与 askUserQuestion，必须紧跟候选卡片请作者选稿；
 * - 章纲缺正式认可（approval）：不拦截，但明确指出先 requestStoryApproval；
 * - 叙事卡未就绪 / 已真正开抽但未产出候选 / 非写作动作：返回 null，由模型按既有流程补卡、汇报或提问。
 *
 * 「真正开抽」以写手子代理运行是否已创建为准（drawChapterCandidates 在全部前置校验通过后才创建），
 * 并按**回合**（而非 attempt）统计，避免重试/续跑后闸门重新锁死。
 */
import { WRITE_TOOL_NAMES } from "@/lib/ai/tool-names"
import type { ChatAction } from "@/lib/chat-parts"
import { prisma } from "@/lib/db"
import { assessChapterNarrative } from "./narrative-assessment"
import { assertChapterOutlineEvidence } from "./story-workflow"

/** 交互类工具不在 WRITE_TOOL_NAMES 中，必须显式列出。 */
export const WRITING_INTERACTION_TOOLS = ["askUserQuestion", "proposePlan", "requestStoryApproval", "requestContentApproval", "requestStoryRemoval", "completeStoryTask"] as const
/** 抽卡前允许的写工具。 */
export const WRITING_DRAW_ALLOWED_WRITE_TOOLS = ["approveOutline", "drawChapterCandidates"] as const

export type WritingDrawGate =
  | { phase: "pre-draw"; chapterId: string; status: string; version: number; next: { tool: "approveOutline" | "drawChapterCandidates"; args: Record<string, unknown> }; blocked: string[]; note: string }
  | { phase: "select"; chapterId: string; blocked: string[]; note: string }
  | { phase: "approval"; chapterId: string; blocked: string[]; note: string }

const INTERACTION = new Set<string>(WRITING_INTERACTION_TOOLS)
const DRAW_ALLOWED = new Set<string>(WRITING_DRAW_ALLOWED_WRITE_TOOLS)
/** 读工具：既不是写工具，也不是交互工具。 */
export const isWritingReadTool = (name: string) => !WRITE_TOOL_NAMES.has(name) && !INTERACTION.has(name)

export function writingChapterId(action: ChatAction | null | undefined) {
  if (action?.kind !== "storyTask" || action.task !== "writing") return null
  const chapterId = action.targetKey?.replace(/^chapter-(?:outline|content):/, "")
  return chapterId && chapterId !== action.targetKey ? chapterId : null
}

export async function writingDrawGate(input: {
  userId: string; novelId: string | null; action: ChatAction | null | undefined
  turnId: string; attemptId: string; toolNames: readonly string[]
}): Promise<WritingDrawGate | null> {
  const chapterId = writingChapterId(input.action)
  if (!chapterId || !input.novelId) return null
  const [chapter, attempts] = await Promise.all([
    prisma.chapter.findFirst({ where: { id: chapterId, volume: { novelId: input.novelId, novel: { userId: input.userId } } }, select: { id: true, status: true, version: true } }),
    prisma.chatAttempt.findMany({ where: { turnId: input.turnId }, select: { id: true } }),
  ])
  if (!chapter) return null
  const attemptIds = attempts.map(attempt => attempt.id)
  const [writerRuns, draws, asked] = await Promise.all([
    attemptIds.length ? prisma.subAgentRun.count({ where: { novelId: input.novelId, attemptId: { in: attemptIds }, agentKind: "writer" } }) : Promise.resolve(0),
    prisma.chatToolExecution.findMany({ where: { turnId: input.turnId, toolName: "drawChapterCandidates" }, select: { status: true, output: true } }),
    prisma.chatToolExecution.count({ where: { turnId: input.turnId, toolName: "askUserQuestion", status: "succeeded" } }),
  ])
  const drewCandidates = draws.some(row => {
    const output = row.output as { ok?: boolean; draw?: { chapterId?: string; candidates?: unknown[] } } | null
    return row.status === "succeeded" && !!output && output.ok !== false && !!output.draw?.candidates?.length && (!output.draw.chapterId || output.draw.chapterId === chapterId)
  })
  // 抽卡成功：进入选稿阶段（同一回合内已问过选稿、或本批候选已无待选项时完全放行）
  if (drewCandidates) {
    if (asked > 0) return null
    const drawId = draws.map(row => (row.output as { draw?: { drawId?: string } } | null)?.draw?.drawId).filter((value): value is string => !!value).at(-1)
    if (drawId && await prisma.contentCandidate.count({ where: { userId: input.userId, novelId: input.novelId, chapterId, drawId, status: { in: ["ready", "needs_review"] } } }) === 0) return null
    return {
      phase: "select",
      chapterId,
      blocked: input.toolNames.filter(name => !(isWritingReadTool(name) || name === "askUserQuestion")),
      note: "【抽卡已完成，请作者选稿】本章候选稿已抽出：现在立刻调用 askUserQuestion（只问一个问题，选项为采用某候选 / 以某候选为底稿改进等决定类选项），紧跟候选卡片请作者选稿；不要先调用 completeStoryTask 收尾，也不要重复抽卡或改用直写工具。",
    }
  }
  // 已真正开抽但未产出候选：放行，让模型如实汇报或提问
  if (writerRuns > 0) return null
  // 尚未开抽：先确认本章确实可抽卡
  const assessment = await assessChapterNarrative({ userId: input.userId, novelId: input.novelId, chapterId })
  if (assessment.status !== "ready") return null
  try { await assertChapterOutlineEvidence({ userId: input.userId, novelId: input.novelId, chapterId }) }
  catch (error) {
    if ((error as { code?: string }).code !== "STORY_OUTLINE_APPROVAL_REQUIRED") return null
    return {
      phase: "approval",
      chapterId,
      blocked: [],
      note: `【抽卡前还差一次作者认可】本章大纲尚缺作者正式认可：先调用 requestStoryApproval(key=chapter-outline:${chapterId})（这是抽卡前唯一一次作者介入）；作者接受后立即 approveOutline(targetType=CHAPTER_OUTLINE, targetId=${chapterId})，再用它返回的 version 调用 drawChapterCandidates(chapterId=${chapterId}, expectedVersion=最新 version)。`,
    }
  }
  const next = chapter.status === "OUTLINE"
    ? { tool: "approveOutline" as const, args: { targetType: "CHAPTER_OUTLINE", targetId: chapterId } }
    : { tool: "drawChapterCandidates" as const, args: { chapterId, expectedVersion: chapter.version } }
  return {
    phase: "pre-draw",
    chapterId,
    status: chapter.status,
    version: chapter.version,
    next,
    blocked: input.toolNames.filter(name => !(isWritingReadTool(name) || DRAW_ALLOWED.has(name))),
    note: `【本轮唯一动作：立刻抽卡】作者已在任务菜单选择「正文抽卡」，菜单选择即视为已确认本次成本与本章大纲认可。现在立刻调用 ${next.tool}，参数必须精确为 ${JSON.stringify(next.args)}（不要填文字或占位值）。${next.tool === "approveOutline" ? "approveOutline 会把章状态改为已评审并推进版本；它成功后下一步立刻用返回的 version 调用 drawChapterCandidates。" : ""}抽卡前不要调用 askUserQuestion / completeStoryTask / requestStoryApproval，也不要改用 generateChapterContent / writeChapterContent / improveChapterContent / generateStoryChapters。`,
  }
}
