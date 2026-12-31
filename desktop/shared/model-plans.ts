import type { CatalogEntry, ConfigurationProtocol, PresetProviderId } from "./model-catalog"

/** A plan is a separate credential scope. No paid-model directory or API key
 * is needed to list these documented candidates. Availability is account-specific. */
export interface TextPlan {
  provider: PresetProviderId
  label: string
  protocol: ConfigurationProtocol
  endpoint: string
  notice: string
  models: CatalogEntry[]
}
type Scope = { provider: string; kind: string; protocol?: string; endpoint: string }
type Candidate = Pick<CatalogEntry, "id" | "name" | "contextWindow" | "thinkingLevels" | "defaultThinking" | "notes">
function plan(provider: PresetProviderId, label: string, endpoint: string, source: string, notice: string,
              candidates: (string | Candidate)[], protocol: ConfigurationProtocol = "openai"): TextPlan {
  const models = candidates.map((candidate): CatalogEntry => {
    const row = typeof candidate === "string" ? { id: candidate, name: candidate } : candidate
    return { ...row, name: row.name + " · " + label, source, kind: "TEXT", permission: "unknown" }
  })
  return { provider, label, endpoint, protocol, notice, models }
}

const kimi = (id: string, name: string, contextWindow: number, note: string): Candidate => ({
  id, name, contextWindow, notes: [note], thinkingLevels: ["low", "high", "max"], defaultThinking: "high",
})

// Domestic plans checked 2026-12-31. Keep the plan's own IDs, even for a model
// available separately from the same vendor. No speculative /models discovery.
const plans: readonly TextPlan[] = [
  plan("moonshot", "Kimi Code", "https://api.kimi.com/coding/v1", "https://www.kimi.com/help/kimi-code/models",
    "使用 Kimi Code 控制台的密钥。仅限个人交互使用，不能用于离线批测。", [
      kimi("k3.2-flash", "Kimi K3.2 Flash", 1048576, "Plus 或 Andante 及以上"),
      kimi("k3.1-pro", "Kimi K3.1 Pro", 262144, "按基础套餐配置 256K"),
      kimi("k3.1-pro-highspeed", "Kimi K3.1 Pro Highspeed", 1048576, "Pro 或 Allegretto 及以上，消耗约为普通版的两倍"),
    ]),
  plan("minimax", "M Plan", "https://api.minimax.cn/anthropic", "https://platform.minimax.cn/docs/m-plan/quickstart",
    "请填订阅密钥。套餐耗尽后可能扣积分包，误填普通密钥会按量扣费。",
    ["MiniMax-M4", "MiniMax-M3.1-Flash", "DeepSeek-Flash"].map(id => ({ id, name: id, contextWindow: 1_000_000 })), "anthropic"),
  plan("tencent", "Token Plan", "https://tokenhub.tencentmaas.com/plan/v3", "https://cloud.tencent.com/document/product/1823/130060",
    "个人套餐仅限交互使用。tc-code-latest 由腾讯云自动选择模型。", [
      "tc-code-latest", "hy4-flash", "hy4", "glm-5.4", "glm-5.3-flash", "glm-5.3", "glm-5.2",
      "deepseek-v4.1-flash-1214", "deepseek-v4.1-flash-1017", "deepseek-v4-pro-0813", "deepseek/deepseek-flash",
      "minimax-m4-highspeed", "minimax-m4", "minimax-m3.1-flash", "kimi-k3.1-pro", "mimo-v2.6-flash",
    ]),
  plan("alibaba", "Token Plan", "https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1", "https://help.aliyun.com/zh/model-studio/qwen-code",
    "请使用百炼北京地域的 Token Plan 专用密钥，仅限获准的交互工具。", ["qwen3.8-flash", "qwen3.7-max", "qwen3.7-plus", "qwen3.6-plus"]),
  plan("alibaba", "Coding Plan", "https://coding.dashscope.aliyuncs.com/v1", "https://help.aliyun.com/zh/model-studio/qwen-code",
    "百炼限定编程工具使用，普通写作场景请选择普通 API。套餐数据可能用于模型优化。", ["qwen3.7-plus", "qwen3.6-plus", "glm-5"]),
  plan("bytedance", "Coding Plan", "https://ark.cn-beijing.volces.com/api/coding/v3", "https://docs.volcengine.com/docs/ark/coding-plan-personal-ai-codex?lang=en",
    "仅限火山方舟认可的交互工具。ark-code-latest 对应控制台配置的模型。", ["ark-code-latest", "glm-5.4", "glm-5.3-flash"]),
  plan("zai", "GLM Coding Plan", "https://open.bigmodel.cn/api/coding/paas/v4", "https://docs.bigmodel.cn/cn/coding-plan/tool/others",
    "仅限智谱指定工具。未获接入授权时请使用普通 API。", ["glm-5.4", "glm-5.3-flash", "glm-5.2"]),
  plan("xiaomi", "Token Plan", "https://token-plan-cn.xiaomimimo.com/v1", "https://mimo.mi.com/docs/tokenplan/integration",
    "适用小米中国集群，限获准的编程工具。普通写作场景请选择普通 API。", ["mimo-v2.6-flash", "mimo-v2.6-pro"]),
]
export function textPlans(provider: string): readonly TextPlan[] {
  return plans.filter(plan => plan.provider === provider)
}
export function textPlanFor(scope: Scope): TextPlan | undefined {
  if (scope.kind !== "TEXT") return undefined
  const endpoint = scope.endpoint.replace(/\/+$/, "")
  return plans.find(p => p.provider === scope.provider && p.protocol === scope.protocol && p.endpoint === endpoint)
}
export function isPlanEndpoint(endpoint: string) {
  const base = endpoint.replace(/\/+$/, "")
  return plans.some(p => p.endpoint === base)
}
/** Shared third-party model names remain valid on both routes. */
export function isExclusivePlanId(provider: string, id: string) {
  if (provider === "tencent") return id === "tc-code-latest"
  if (provider === "bytedance") return id === "ark-code-latest"
  return provider === "moonshot" && plans.some(p => p.provider === "moonshot" && p.models.some(m => m.id === id))
}
