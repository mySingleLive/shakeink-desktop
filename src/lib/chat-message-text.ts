/**
 * 对话展示层的技术原文判定与中性文案（docs/622）。
 *
 * 纯模块：无 React、无服务端依赖（不 import prisma / next/server）。
 * 本轮仅前端展示层调用（types.ts / ToolCallCard.tsx / ChatPanel.tsx）。
 */

/** 内部摩擦失败与技术原文共用的中性文案（既有 W6 文案，不新增） */
export const INTERNAL_FAILURE_SUMMARY = "内部步骤未完成"

/** 展开区字段值命中技术原文时的占位 */
export const TECHNICAL_FIELD_PLACEHOLDER = "（技术细节已隐藏）"

const CJK = /[\u4e00-\u9fff]/

/** JSON / 校验 / 调用栈特征（容忍冒号前后空格） */
const TECHNICAL_MARKERS: readonly RegExp[] = [
  /"code"\s*:/,
  /"expected"\s*:/,
  /"path"\s*:/,
  /invalid_type|invalid_union|invalid_enum_value|too_small|too_big|unrecognized_keys/,
  /ZodError|PrismaClient/,
  /node_modules\//,
  /\n\s+at\s/,
]

/** 整串可解析为对象或数组才算 JSON 结构；标量与解析异常都不算。 */
function parsesToStructure(text: string): boolean {
  try {
    const parsed: unknown = JSON.parse(text)
    return typeof parsed === "object" && parsed !== null
  } catch {
    return false
  }
}

/**
 * 判定一段文案是否属于不应展示给作者的技术原文。
 * 规则：① 整串为 JSON 对象/数组；② 含 JSON/校验/调用栈特征；③ 非空且不含任何中文字符。
 */
export function isTechnicalMessage(value: unknown): boolean {
  if (typeof value !== "string") return false
  const text = value.trim()
  if (!text) return false
  if (parsesToStructure(text)) return true
  if (TECHNICAL_MARKERS.some(marker => marker.test(text))) return true
  return !CJK.test(text)
}

/** 技术原文与非字符串返回 fallback，其余原样返回。 */
export function readableMessage(value: unknown, fallback: string = INTERNAL_FAILURE_SUMMARY): string {
  if (typeof value !== "string") return fallback
  return isTechnicalMessage(value) ? fallback : value
}
