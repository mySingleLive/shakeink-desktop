/**
 * 弱模型「下一步必须执行」指令（docs/621 后续修复）。
 *
 * 背景（实测）：qwen2.5:0.5b 在常规提示下**只复述作者需求、不调用任何工具**；
 * 但只要指令精确到「立刻调用哪个工具」，它就能正确调用真实工具并填出合理参数。
 * 因此小窗口精简档（本地弱模型）下，由应用按流程状态给出确定的下一步工具指令。
 *
 * 约束：
 * - 只在精简档启用；大窗口与云端模型行为完全不变。
 * - 只指示「下一步该调用哪个工具」，不代替模型填参数、不绕过作者认可边界。
 */
import { getStoryWorkflow } from "@/lib/services/story-workflow"
import type { ChatAction } from "@/lib/chat-parts"
import { prisma } from "@/lib/db"
import { isDeferredNovelTitle } from "@/lib/novel-title"

export interface NextStepDirective { tool: string; text: string; /** 覆盖 schema 示例里的类型占位值（如 expectedVersion 必须是 0 而不是示例的 1）。 */ exampleOverrides?: Record<string, unknown> }
export interface ToolAttempt { name: string; ok: boolean; message?: string }

function directive(tool: string, detail: string, exampleOverrides?: Record<string, unknown>): NextStepDirective {
  return {
    tool,
    ...(exampleOverrides ? { exampleOverrides } : {}),
    text: `\n\n【下一步必须执行】现在立刻调用工具 ${tool}，不要输出任何解释文字或复述作者需求。${detail}参数按该工具的 schema 填写，内容取自作者上面的需求。`,
  }
}

/**
 * 同一回合内已经调用过的工具不再重复指令：
 * 状态没变就再调一次只会重复失败（例如「创建作品需要空目录」这类环境性拒绝），
 * 此时应让模型如实向作者说明，而不是死循环。
 */
function once(called: readonly ToolAttempt[], tool: string, detail: string, exampleOverrides?: Record<string, unknown>): NextStepDirective | null {
  const attempts = called.filter(attempt => attempt.name === tool)
  if (!attempts.length) return directive(tool, detail, exampleOverrides)
  const last = attempts.at(-1)!
  // 上一次失败时允许重试，并把失败原因回喂（弱模型靠这句才知道该改什么）；最多两次，避免死循环。
  if (!last.ok && attempts.length < 2) return directive(tool, `${detail}上一次调用失败：${last.message ?? "参数无效"}。请按工具 schema 修正后重试。`, exampleOverrides)
  return null
}

/**
 * 按当前流程状态给出下一步必须调用的工具；无法判定时返回 null（不干预）。
 */
export async function nextStepDirective(scope: { userId: string; novelId: string | null; calledTools?: readonly ToolAttempt[]; action?: ChatAction | null; gateActive?: boolean }): Promise<NextStepDirective | null> {
  // 写作子任务（正文抽卡）：闸门生效时由闸门指令驱动（不走「只给一个工具 + 丢弃系统提示」的极简分支）；
  // 闸门未生效（本章叙事卡尚未就绪等）时，弱模型仍需要一个确定的下一步：先检查叙事卡。
  if (scope.action?.kind === "storyTask" && scope.action.task === "writing") {
    if (scope.gateActive) return null
    const chapterId = scope.action.targetKey?.replace(/^chapter-(?:outline|content):/, "")
    return chapterId ? once(scope.calledTools ?? [], "checkChapterNarrative", "作者选择了正文抽卡，但本章叙事卡尚未就绪：先检查本章叙事卡，按缺项补齐后再抽卡。", { chapterId }) : null
  }
  const called = scope.calledTools ?? []
  const calledNames = called.map(attempt => attempt.name)
  if (!scope.novelId) {
    // 建书要求空目录；若本回合已试过仍无作品（如目录非空被拒），不再重复指令，让模型如实告知作者。
    return once(called, "startNovelFromChat", "作者要创作新书：先保存作品再继续共创；书名未经作者确认时不要传 title。")
  }
  let view: Awaited<ReturnType<typeof getStoryWorkflow>> = null
  try { view = await getStoryWorkflow({ userId: scope.userId, novelId: scope.novelId }) } catch { return null }
  if (!view) {
    return once(called, "updateStoryWorkflow", "整书创作尚未启动：expectedVersion 必须传 0，brief 用一两句话概括作者要写的故事（主角、目标、阻力），并按需填 targetWords / targetChapters / writingMode。", { expectedVersion: 0 })
  }
  if (view.phase === "plot" || view.phase === "outline") {
    // 先读后写：本轮还没读过规划时先读，读过再提案（实测一次只给一个工具最可靠）。
    if (!calledNames.includes("getNovelPlanning")) return directive("getNovelPlanning", "当前处于剧情/大纲环节：先读取现有世界线与叙事线。")
    return once(called, "proposeNovelPlanning", "已读取现状：现在提交规划提案（先世界线后叙事线）。")
  }
  if (view.phase === "writing" || view.phase === "revision") {
    return once(called, "generateStoryChapters", "当前处于正文环节：按作者已认可的写作方案继续生成。")
  }
  // 按真实产物推进，避免在同一环节原地打转：主题 → 角色 → 世界 → 剧情。
  const [theme, characters, worlds] = await Promise.all([
    prisma.theme.findUnique({ where: { novelId: scope.novelId }, select: { id: true } }).catch(() => null),
    prisma.character.count({ where: { novelId: scope.novelId } }).catch(() => 0),
    prisma.world.count({ where: { novelId: scope.novelId } }).catch(() => 0),
  ])
  if (!theme) {
    // 主题的业务约束不在 schema 里（频道三选一、书名非空、题材需与频道匹配），必须直接告诉弱模型。
    // docs/627：书名待定时不能让弱模型自己编书名，title 原样填占位名。
    const title = (await prisma.novel.findUnique({ where: { id: scope.novelId }, select: { title: true } }).catch(() => null))?.title
    const titleRule = isDeferredNovelTitle(title) ? `title 原样填当前书名「${title!.trim()}」，作者选定书名前不要改` : "title 必须非空"
    return once(called, "upsertTheme", `当前处于主题环节：先把作者需求落成主题。硬性约束：${titleRule}；channel 只能填「男频」「女频」或「不限」；genre 填具体题材（如「玄幻」）；length 只能填「微型」「短篇」「中篇」「长篇」之一；tags 是字符串数组；sellingPoints 与 targetAudience 不能为空。`)
  }
  if (!characters) return once(called, "createCharacter", "主题已建好：现在创建核心角色（主角优先）。name 必填；roleType 填 PROTAGONIST / SUPPORTING / ANTAGONIST 之一；其余字段按作者需求填写，没有内容的文本字段填「暂无」。")
  if (!worlds) return once(called, "createWorld", "角色已建好：现在创建世界观。name 必填；description 写世界介绍。")
  // 读完就必须提案，否则会停在只读步骤原地打转。
  if (!calledNames.includes("getNovelPlanning")) return directive("getNovelPlanning", "资料已齐：先读取现有世界线与叙事线，准备进入剧情环节。")
  return once(called, "proposeNovelPlanning", "已读取现状：现在提交规划提案（先世界线后叙事线）。expectedVersion 传 0；operations 数组里先放世界线再放叙事线。")
}
