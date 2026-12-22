import type { ToolSet } from "ai"

const analyze = "analyzeStagedImpact"
const commit = "commitStagedChanges"
type Step = typeof analyze | typeof commit
type Impact = { ok?: boolean; risk?: string; totalChapters?: number }

// activeTools only controls what the provider sees. Restrict execution as
// well, including tools invented by the model or requested in parallel.
// The bound tools obtain the frozen batch from the authenticated turn.
export function relationshipTurn(
  bound: ToolSet,
  prior: { toolName: string; output: unknown }[],
  approved: boolean
) {
  type Receipt = {
    ok?: boolean
    committed?: { targetLabel?: string }[]
    conflicts?: unknown[]
    errors?: unknown[]
    cascade?: unknown[]
  }
  const priorCommit = prior.find(
    (c) => c.toolName === commit && (c.output as Receipt | null)?.committed?.length
  )
  let receipt = priorCommit?.output as Receipt | undefined
  // A partial receipt must never be replayed as a whole. The panel retains
  // just the uncommitted changes for another submission.
  const committed = !!priorCommit
  function summary() {
    const saved = receipt?.ok === true ? receipt.committed?.length ?? 0 : 0
    const issues = [
      receipt?.conflicts?.length && `${receipt.conflicts.length} 项版本冲突`,
      receipt?.errors?.length && `${receipt.errors.length} 项提交失败`,
    ].filter(Boolean)
    const cascade = receipt?.cascade?.length ?? 0
    let text = saved ? `已保存 ${saved} 位人物的关系修改。` : issues.length ? "" : "未确认保存，修改已保留。"
    if (issues.length) text += `${issues.join("，")}，未保存的修改已保留。`
    if (saved && cascade) text += `另有 ${cascade} 项级联建议，尚未执行。`
    return text
  }
  let step: Step | null = committed ? null : analyze
  let approval = false
  let affected = 0
  const tools: ToolSet = {}
  for (const name of [analyze, commit] as const) {
    const definition = bound[name]
    if (!definition?.execute) continue
    const execute = definition.execute
    tools[name] = {
      ...definition,
      execute: async (_input: unknown, options: Parameters<typeof execute>[1]) => {
        if (name !== step) return { ok: false, code: "RELATIONSHIP_STEP", message: "当前步骤不允许该操作。" }
        step = null
        const output = await execute({}, options)
        if (name === commit) receipt = output as Receipt
        if (name === analyze) {
          const check = output as Impact | null
          if (check?.ok === true) {
            if (check.risk === "high" && !approved) {
              approval = true
              affected = check.totalChapters ?? 0
            } else if (check.risk === "low" || check.risk === "medium" || check.risk === "high") step = commit
          }
        }
        return output
      },
    }
  }
  return { tools, summary, next: () => step, needsApproval: () => approval, affected: () => affected }
}
