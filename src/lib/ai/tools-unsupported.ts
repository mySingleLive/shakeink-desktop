/**
 * 「模型不支持原生工具调用」的统一判定。
 *
 * 主进程（desktop/main/model-service.ts）与 worker（src/lib/ai/tool-compatible-model.ts）共用同一实现：
 * 主进程把供应商错误体脱敏后，只能靠固定特征码让 worker 识别能力缺失；
 * 若主进程判定比 worker 窄（例如只认 `function call` 而不认裸 `tool`），
 * 「this model does not support tools」这类措辞就会漏判，文本协议降级失效（docs/621 C5）。
 *
 * 判定宽度不得低于历史 worker 正则：
 *   /tool|function[_ -]?call/i  且  /not support|unsupported|not available|not allowed|invalid parameter|不支持/i
 * 两者必须同时命中——只有「tool」没有能力缺失动词（如 ollama 的参数解析错误）不算能力缺失。
 *
 * 在历史 worker 正则之上补了中文工具词（工具 / 函数调用）：历史正则有「不支持」却没有对应中文工具词，
 * 「不支持工具调用」这类纯中文措辞会被漏判（LSM-U71 固定该行为）。
 */
const TOOL_REFERENCE = /tool|function[_ -]?call|工具|函数调用/i
const CAPABILITY_MISSING = /not support|unsupported|not available|not allowed|invalid parameter|不支持/i

export function matchesUnsupportedTools(text: string): boolean {
  if (typeof text !== "string" || !text) return false
  return TOOL_REFERENCE.test(text) && CAPABILITY_MISSING.test(text)
}

/** 主进程脱敏后写入响应体的固定特征码；worker 侧据此识别，不依赖供应商原文。 */
export const TOOLS_UNSUPPORTED_CODE = "TOOLS_UNSUPPORTED"
