/**
 * 窗口主框架加载失败的恢复（docs/623）。
 *
 * 事实依据（v1 审核实测）：失败时 did-finish-load 同样触发，自动重载会进入无限循环；
 * 且重载会经 did-start-navigation → releaseOwner() 取消作品锁交接、重建草稿会话、中断 AI 响应。
 * 因此这里**不自动重载**：记录失败 + 弹一次原生对话框，由用户决定。
 *
 * 状态机为纯模块（不 import electron），Electron 接线见 attachWindowLoadRecovery。
 */

export type LoadFailureRole = "main" | "relocation" | "maintenance"
export type LoadFailureKind = "did-fail-load" | "did-fail-provisional-load" | "load-url-rejected" | "render-process-gone"

export interface LoadFailure {
  role: LoadFailureRole
  kind: LoadFailureKind
  code?: number
  description?: string
  pathShape?: string
  reason?: string
  exitCode?: number
}

export interface LoadRecoveryInput {
  role: LoadFailureRole
  /** 渲染进程不可用时改用原生提示；返回用户选择。 */
  ask: () => Promise<"reopen" | "quit">
  reopen: () => void
  quit: () => void
  /** 诊断事件：load-failure / dialog-asked / reopen / quit / dialog-failed。 */
  record: (event: string, failure: LoadFailure) => void
  /** 关闭、迁移或作品锁交接进行中：只记录，不提示。 */
  shouldSkip?: () => boolean
  /** A selection applies only to the document that requested it. */
  currentDocument?: () => unknown
}

export function createLoadRecovery(input: LoadRecoveryInput) {
  // 每个窗口最多提示一次：避免失败事件连发与自身重载造成的对话框风暴（docs/623）
  let armed = true
  let asking = false
  /** 记录失败绝不能影响恢复流程（诊断目录不可用时也要继续提示用户）。 */
  const record = (event: string, failure: LoadFailure) => {
    try { input.record(event, failure) } catch { /* 诊断不可用不阻断恢复 */ }
  }
  return {
    role: input.role,
    /** 窗口创建时已武装；保留接口以便未来按窗口生命周期重新武装。 */
    arm() { armed = true },
    /** 只记录、不提示：用于已提示过后的重复或过期失败事件。 */
    note(failure: LoadFailure): void { record("load-failure", failure) },
    async fail(failure: LoadFailure): Promise<void> {
      record("load-failure", failure)
      // 渲染进程崩溃不产生 Chromium 错误页，且既有 releaseOwner 已处理：只记录。
      if (failure.kind === "render-process-gone") return
      if (!armed || asking) return
      if (input.shouldSkip?.()) return
      armed = false
      asking = true
      try {
        const document = input.currentDocument?.()
        record("dialog-asked", failure)
        const choice = await input.ask()
        if (input.shouldSkip?.() || input.currentDocument?.() !== document) return
        record(choice === "reopen" ? "reopen" : "quit", failure)
        if (choice === "reopen") input.reopen()
        else input.quit()
      } catch {
        record("dialog-failed", failure)
      } finally {
        asking = false
      }
    },
  }
}

export type LoadRecovery = ReturnType<typeof createLoadRecovery>
