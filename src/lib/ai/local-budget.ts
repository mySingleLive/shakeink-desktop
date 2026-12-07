/**
 * 本地（自定义文本）模型的预算换算与截断检测（docs/621 C3 / C4）。
 *
 * 非本地模型行为完全不变：它们继续用 effectiveBudget(W) 与既有校准比较。
 */
import { effectiveBudget } from "./context-budget"

/**
 * 估算→真实的安全系数 S，恒定 ≥ 1.4。
 *
 * 校准系数 calibrationFactor = 实际/估算（中文场景典型 ≈ 0.76）。
 * 若写成 max(1, calibration × 1.15)，常态会退化成 1.0——恰好在最需要余量时取消余量（v2 的逻辑倒置）。
 * 因此校准只在「实际 > 估算」时收紧，绝不因 calibration < 1 而放宽。
 */
export const MIN_PROMPT_SAFETY_FACTOR = 1.4
export function promptSafetyFactor(calibration = 1): number {
  if (!Number.isFinite(calibration) || calibration <= 0) return MIN_PROMPT_SAFETY_FACTOR
  return Math.max(MIN_PROMPT_SAFETY_FACTOR, calibration * 1.15)
}

/**
 * 本地模型可用输入预算（估算口径）。
 * 保证：只要「真实/估算 ≤ S」，就有 真实 ≤ effectiveBudget(W) < W = num_ctx，不会落入 ollama 半窗悬崖。
 */
export function safeInputBudget(contextWindow: number, calibration = 1): number {
  return Math.floor(effectiveBudget(contextWindow) / promptSafetyFactor(calibration))
}

export interface TruncationInput {
  estimate: number
  calibration?: number
  actual: number
  /** 下发给服务端的窗口（native 路径的 num_ctx）。 */
  window?: number
  /** 是否本地（自定义文本）模型；云端供应商不参与判定，避免 input_tokens 口径差异误报。 */
  local: boolean
  /** 是否走 ollama 原生路径（我们下发 num_ctx，半窗悬崖特征可用）。 */
  native?: boolean
}

/**
 * 判定服务端是否静默截断了提示。
 *
 * 判据 1：实际远小于按校准的预期（阈值 0.5；0.8 会在内容混合突变时误报）。
 * 判据 2：ollama 半窗悬崖签名——prompt > num_ctx 时静默只保留 num_ctx/2（实测 4096→2050、8192→4098、16384→8194、32768→16386）。
 *        仅对 native 启用；要求 expected 明显偏离半窗，避免正常大提示落在带内时误报。
 */
export function detectPromptTruncation(input: TruncationInput): boolean {
  if (!input.local) return false
  if (!Number.isFinite(input.actual) || input.actual <= 0) return false
  if (!Number.isFinite(input.estimate) || input.estimate < 1024) return false
  const expected = input.estimate * (input.calibration ?? 1)
  if (input.actual < expected * 0.5) return true
  const window = input.window ?? 0
  if (input.native && window > 0) {
    const half = window / 2
    if (input.actual >= half * 0.9 && input.actual <= half * 1.1 && Math.abs(expected - half) > window * 0.15) return true
  }
  return false
}
