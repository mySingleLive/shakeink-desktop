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

export interface NextStepDirective { tool: string; text: string }

function directive(tool: string, detail: string): NextStepDirective {
  return {
    tool,
    text: `\n\n【下一步必须执行】现在立刻调用工具 ${tool}，不要输出任何解释文字或复述作者需求。${detail}参数按该工具的 schema 填写，内容取自作者上面的需求。`,
  }
}

/**
 * 按当前流程状态给出下一步必须调用的工具；无法判定时返回 null（不干预）。
 */
export async function nextStepDirective(scope: { userId: string; novelId: string | null; calledTools?: readonly string[] }): Promise<NextStepDirective | null> {
  const called = scope.calledTools ?? []
  if (!scope.novelId) {
    return directive("startNovelFromChat", "作者要创作新书：先保存作品再继续共创；书名未经作者确认时不要传 title。")
  }
  let view: Awaited<ReturnType<typeof getStoryWorkflow>> = null
  try { view = await getStoryWorkflow({ userId: scope.userId, novelId: scope.novelId }) } catch { return null }
  if (!view) {
    return directive("updateStoryWorkflow", "整书创作尚未启动：expectedVersion 传 0，brief 用一两句话概括作者要写的故事（主角、目标、阻力），并按需填 targetWords / targetChapters / writingMode。")
  }
  if (view.phase === "plot" || view.phase === "outline") {
    // 先读后写：本轮还没读过规划时先读，读过再提案（实测一次只给一个工具最可靠）。
    if (!called.includes("getNovelPlanning")) return directive("getNovelPlanning", "当前处于剧情/大纲环节：先读取现有世界线与叙事线。")
    return directive("proposeNovelPlanning", "已读取现状：现在提交规划提案（先世界线后叙事线）。")
  }
  if (view.phase === "writing" || view.phase === "revision") {
    return directive("generateStoryChapters", "当前处于正文环节：按作者已认可的写作方案继续生成。")
  }
  return directive("upsertTheme", "当前处于主题/设定环节：先把作者需求落成主题（书名、简介、题材、核心卖点）。")
}
