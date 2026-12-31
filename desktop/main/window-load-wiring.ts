/**
 * 窗口加载失败的 Electron 接线（docs/623）。
 * 状态机在 window-load-recovery.ts（纯模块）；这里只做事件绑定与原生对话框。
 */
import { app, dialog, type BrowserWindow } from "electron"
import { join } from "node:path"

import { isDocumentRequest, pathShapeOf } from "./protocol-guard"
import { createWindowDiagnostics } from "./window-diagnostics"
import type { LoadFailureRole, LoadRecovery } from "./window-load-recovery"

/** 诊断实例：隔离数据根下日志随隔离目录，避免测试写入真实用户日志。 */
export function createWindowDiagnosticsFor(isolatedRoot: string | null) {
  if (isolatedRoot) app.setAppLogsPath(join(isolatedRoot, "logs"))
  return createWindowDiagnostics({ directory: app.getPath("logs"), appVersion: app.getVersion() })
}

/** 测试态（隔离根）对话框预设选择；生产路径返回 undefined。 */
export function testLoadFailureChoice(): "reopen" | "quit" | undefined {
  if (!process.env.SHAKEINK_TEST_ROOT) return undefined
  const choice = process.env.SHAKEINK_TEST_LOAD_FAILURE_CHOICE
  return choice === "reopen" || choice === "quit" ? choice : undefined
}

/**
 * 测试钩子（仅隔离数据根下生效）：
 * - outer：once/always，在守卫之外抛出 → 真实网络级主框架失败（产生 did-fail-load）；
 * - inner：guarded，在处理器内部抛出 → 走守卫返回中文说明页。
 */
export function createTestFailureHooks(): { outer: (url: string) => boolean; inner: (url: string) => boolean } {
  if (!process.env.SHAKEINK_TEST_ROOT) return { outer: () => false, inner: () => false }
  const mode = process.env.SHAKEINK_TEST_WINDOW_LOAD_FAILURE
  let armed = mode === "once" || mode === "always" || mode === "guarded"
  const check = (url: string): boolean => {
    if (!mode || !armed) return false
    let document = false
    try { document = isDocumentRequest(new URL(url)) } catch { return false }
    if (!document) return false
    if (mode !== "always") armed = false
    return true
  }
  return {
    outer: url => (mode === "once" || mode === "always") && check(url),
    inner: url => mode === "guarded" && check(url),
  }
}

function shapeOfUrl(url: string): string {
  try { return pathShapeOf(new URL(url)) } catch { return "other" }
}

/** A provisional failure may be followed by its terminal event after a reload. */
export function attachWindowLoadRecovery(window: BrowserWindow, recovery: LoadRecovery, onDocumentFailure?: () => void): void {
  const contents = window.webContents
  let provisional: string | null = null
  const listener = (kind: "did-fail-provisional-load" | "did-fail-load") =>
    (_event: Electron.Event, code: number, description: string, url: string, isMainFrame: boolean, processId: number, routingId: number) => {
    if (!isMainFrame) return
    const failure = { role: recovery.role, kind, code, description, pathShape: shapeOfUrl(url) }
    if (recovery.role === "main") {
      if (code === -3 || url !== "shakeink://app/") return recovery.note(failure)
      const key = `${code}:${processId}:${routingId}`
      if (kind === "did-fail-provisional-load") provisional = key
      else if (provisional === key) {
        provisional = null
        return recovery.note(failure)
      }
      onDocumentFailure?.()
    }
    void recovery.fail(failure)
  }
  contents.on("did-fail-provisional-load", listener("did-fail-provisional-load"))
  contents.on("did-fail-load", listener("did-fail-load"))
  contents.on("render-process-gone", (_event, details) => {
    void recovery.fail({ role: recovery.role, kind: "render-process-gone", reason: details.reason, exitCode: details.exitCode })
  })
}

const MAIN_DETAIL = [
  "应用界面没有成功加载。",
  "",
  "「重新打开工作台」会中断正在进行的 AI 对话、释放当前草稿会话，并取消进行中的作品锁恢复交接。",
  "「退出」会关闭应用，原数据保持不变。",
].join("\n")

const AUX_DETAIL = "应用界面没有成功加载。请退出后重新打开应用；原数据保持不变。"

/**
 * 渲染进程不可用时改用原生提示（仓库其余提示由 React 提示宿主呈现，此处是例外）。
 * 测试态（隔离根 + SHAKEINK_TEST_LOAD_FAILURE_CHOICE）不弹原生框，直接返回预设选择。
 */
export async function askLoadFailure(role: LoadFailureRole, window: BrowserWindow | null, testChoice?: "reopen" | "quit"): Promise<"reopen" | "quit"> {
  if (testChoice) return testChoice
  const options = role === "main"
    ? { type: "warning" as const, title: "工作台窗口加载失败", message: "工作台页面未能加载", detail: MAIN_DETAIL, buttons: ["重新打开工作台", "退出"], defaultId: 0, cancelId: 1, noLink: true }
    : { type: "warning" as const, title: "窗口加载失败", message: "应用界面未能加载", detail: AUX_DETAIL, buttons: ["退出"], defaultId: 0, cancelId: 0, noLink: true }
  // 父窗口可能已销毁：回退为无父窗口调用。
  const result = window && !window.isDestroyed() ? await dialog.showMessageBox(window, options) : await dialog.showMessageBox(options)
  return role === "main" && result.response === 0 ? "reopen" : "quit"
}
