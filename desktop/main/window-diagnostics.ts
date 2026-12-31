/**
 * 窗口加载诊断（docs/623）：有界、脱敏的 JSON Lines 日志。
 *
 * - 不写入数据根（避免与根目录所有权/品牌校验冲突）；
 * - 隔离数据根（SHAKEINK_TEST_ROOT）下改写 Electron 日志目录，测试不污染真实用户日志；
 * - 只记录事件、错误码/描述与路径形状分类，不记录原始 pathname、query、请求体、用户内容或凭据。
 */
import { appendFile, mkdir, rename, stat } from "node:fs/promises"
import { join } from "node:path"

export interface DiagnosticEntry {
  event: string
  role?: string
  kind?: string
  code?: number
  description?: string
  pathShape?: string
  reason?: string
  exitCode?: number
}

const MAX_BYTES = 256 * 1024

export function createWindowDiagnostics(input: { directory: string; appVersion: string }) {
  const file = join(input.directory, "window-load.log")
  let chain: Promise<void> = Promise.resolve()
  const write = async (entry: DiagnosticEntry) => {
    await mkdir(input.directory, { recursive: true })
    try {
      const info = await stat(file)
      if (info.size > MAX_BYTES) await rename(file, `${file}.1`)
    } catch { /* 首次写入 */ }
    const line = JSON.stringify({ at: new Date().toISOString(), appVersion: input.appVersion, platform: process.platform, ...entry }) + "\n"
    await appendFile(file, line, "utf8")
  }
  return {
    file,
    /** 串行写入；写入失败不影响主流程。 */
    record(entry: DiagnosticEntry): Promise<void> {
      chain = chain.then(() => write(entry)).catch(() => {})
      return chain
    },
    /** Give queued decisions a chance to reach disk without hanging on unavailable storage. */
    async flush(): Promise<void> {
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        await Promise.race([chain, new Promise<void>(resolve => { timer = setTimeout(resolve, 1000) })])
      } finally {
        clearTimeout(timer)
      }
    },
  }
}
