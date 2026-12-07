/**
 * 上下文预算化收缩（docs/621 C6.6 / C7）。
 *
 * 纯函数、确定性、可测：只按固定顺序截断，不做语义改写，不丢名称。
 * 收缩后仍超预算时由调用方抛可执行错误，绝不静默丢弃。
 */
import { estimateTokens } from "./context-budget"

export interface FitResult<T> { value: T; truncated: boolean; fits: boolean }

const OMITTED = "（内容已省略，需要时用读工具读取完整内容）"

/** 按行截断到预算内，并追加省略标记。 */
function truncateLines(text: string, budgetTokens: number): { text: string; truncated: boolean } {
  if (estimateTokens(text) <= budgetTokens) return { text, truncated: false }
  const lines = text.split("\n")
  const kept: string[] = []
  let used = 0
  for (const line of lines) {
    const cost = estimateTokens(line) + 1
    if (used + cost > budgetTokens) break
    kept.push(line); used += cost
  }
  return { text: `${kept.join("\n")}\n${OMITTED}`, truncated: true }
}

/** 取出块内条目名称（### 开头的条目行）。 */
function namesOf(block: string): string[] {
  return block.split("\n").filter(line => line.startsWith("### ")).map(line => line.slice(4).trim().split("（")[0].trim()).filter(Boolean)
}

/**
 * 对话路径的小说上下文收缩。
 * - 标题与【主题】全文保留；
 * - 其余块按原顺序：整块放得下就整块保留；放不下则保留「块标题 + 条目名称清单」；
 * - 降级档（allowDropNames）下放不下的块只保留标题与条目数量；
 * - 仍超预算时 fits=false，由调用方抛 ContextBudgetError。
 */
export function fitChatNovelContext(context: string, budgetTokens: number, options: { allowDropNames?: boolean } = {}): FitResult<string> {
  if (!context.trim()) return { value: context, truncated: false, fits: true }
  if (estimateTokens(context) <= budgetTokens) return { value: context, truncated: false, fits: true }
  const lines = context.split("\n")
  const blocks: { header: string; body: string[] }[] = []
  for (const line of lines) {
    // 顶层块只认「# 标题」与「【类别】」；`### 条目`属于块内条目，不能另起块。
    if (/^(#\s|【)/.test(line) || blocks.length === 0) blocks.push({ header: line, body: [] })
    else blocks[blocks.length - 1].body.push(line)
  }
  const mandatory = (header: string, index: number) => index === 0 || header.startsWith("【主题】")
  const out: string[] = []
  let used = 0
  let truncated = false
  for (const [index, block] of blocks.entries()) {
    const full = [block.header, ...block.body].join("\n")
    const cost = estimateTokens(full)
    if (mandatory(block.header, index) || used + cost <= budgetTokens) {
      out.push(full); used += cost; continue
    }
    truncated = true
    const names = namesOf(full)
    const headerOnly = block.header
    const namesLine = options.allowDropNames
      ? `${headerOnly}\n（共 ${names.length} 项，已省略；需要时用读工具读取）`
      : `${headerOnly}\n条目：${names.join("、") || "（无）"}\n${OMITTED}`
    const reducedCost = estimateTokens(namesLine)
    if (used + reducedCost <= budgetTokens) { out.push(namesLine); used += reducedCost; continue }
    if (estimateTokens(headerOnly) + used <= budgetTokens) {
      const marked = `${headerOnly}\n（已省略）`
      if (used + estimateTokens(marked) <= budgetTokens) { out.push(marked); used += estimateTokens(marked) }
      else { out.push(headerOnly); used += estimateTokens(headerOnly) }
      continue
    }
    break
  }
  const value = out.join("\n\n")
  return { value, truncated, fits: estimateTokens(value) <= budgetTokens }
}

export interface NovelSections { theme: string; settings: string; characters: string; tropes: string; style: string; foreshadows: string }

/**
 * 章节生成的上下文收缩（docs/621 C7）。
 * 收缩顺序固定：foreshadows → characters → settings；theme / style / tropes 不截断；
 * 章纲、叙事约束与前一章结尾（previousSummary）不在本函数内，**永不截断**。
 */
export function fitNovelSections(sections: NovelSections, budgetTokens: number): FitResult<NovelSections> {
  const total = Object.values(sections).reduce((sum, value) => sum + estimateTokens(value), 0)
  if (total <= budgetTokens) return { value: sections, truncated: false, fits: true }
  const fixed = estimateTokens(sections.theme) + estimateTokens(sections.style) + estimateTokens(sections.tropes)
  const remaining = budgetTokens - fixed
  if (remaining <= 0) return { value: sections, truncated: true, fits: false }
  const share = { foreshadows: Math.floor(remaining * 0.2), characters: Math.floor(remaining * 0.45) }
  const settingsBudget = remaining - share.foreshadows - share.characters
  const next = { ...sections }
  let truncated = false
  const apply = (key: "foreshadows" | "characters" | "settings", budget: number) => {
    const result = truncateLines(sections[key], Math.max(0, budget))
    if (result.truncated) truncated = true
    next[key] = result.text
  }
  apply("foreshadows", share.foreshadows)
  apply("characters", share.characters)
  apply("settings", settingsBudget)
  const fits = Object.values(next).reduce((sum, value) => sum + estimateTokens(value), 0) <= budgetTokens
  return { value: next, truncated, fits }
}
