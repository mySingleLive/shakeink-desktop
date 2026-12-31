import { tool, type ToolSet } from "ai"
import { z } from "zod"
import { estimateToolTokens } from "./prompt-budget"

/**
 * core 优先级（docs/621 C6.3，按实测成本重排）：
 * 世界线 / 叙事线入口（getNovelPlanning、getNarrativeChapter）必须靠前，
 * 否则小窗口下会被预算裁掉，与精简提示保留的流程入口冲突。
 */
const CORE_PRIORITY = ["askUserQuestion", "listCreationTools", "loadCreationTools", "getStoryWorkflow", "getNovelPlanning", "getNarrativeChapter", "updateStoryWorkflow", "getStoryArtifact", "proposeNovelPlanning", "applyNovelPlanningProposal", "completeStoryTask", "requestStoryApproval", "reviewStoryCheckpoint", "proposePlan", "startNovelFromChat"]
/** 最小流程工具集：任何窗口都必须保住（实测 ≈1538 估算 token）。 */
const TOOL_MIN = ["askUserQuestion", "listCreationTools", "loadCreationTools", "getStoryWorkflow", "getNovelPlanning", "getNarrativeChapter", "startNovelFromChat"]

export interface CompactToolsOptions {
  /** 小窗口精简档：目录不再内嵌 loadCreationTools 描述，改为按需 listCreationTools / describeCreationTools。 */
  lazyCatalog?: boolean
  /** 与路由实际发送口径一致的过滤（如未关联作品时只发 startNovelFromChat / askUserQuestion / proposePlan）。 */
  include?: (name: string) => boolean
}

/** 小上下文模型按需启用同一批已鉴权工具，不把全部参数schema一次塞进请求。 */
export function compactCreationTools(available: ToolSet, budget: number, descriptionLength = 48, options: CompactToolsOptions = {}) {
  let selected: string[] = []
  const tools: ToolSet = { ...available }
  if (options.lazyCatalog) {
    tools.listCreationTools = tool({
      description: "列出当前模式下可用的全部创作工具名（不含参数说明）。需要了解某个工具的用途时再调用 describeCreationTools。",
      inputSchema: z.object({}),
      execute: async () => ({ ok: true, names: Object.keys(tools).sort() }),
    })
    tools.describeCreationTools = tool({
      description: "按名称读取工具用途说明（一次最多 8 个）。",
      inputSchema: z.object({ names: z.array(z.string().min(1)).min(1).max(8) }),
      execute: async ({ names }) => ({
        ok: true,
        tools: names.filter(name => Object.hasOwn(available, name)).map(name => ({ name, description: String(available[name].description ?? "").replace(/\s+/g, " ").slice(0, 200) })),
        unknown: names.filter(name => !Object.hasOwn(available, name)),
      }),
    })
  }
  const catalog = options.lazyCatalog ? "" : Object.entries(available).map(([name, spec]) => `${name}：${(typeof spec.description === "string" ? spec.description : "").replace(/\s+/g, " ").slice(0, descriptionLength)}`).join("\n")
  const include = (name: string) => (options.include ? options.include(name) : true)
  const activeSet = (names = activeTools()) => Object.fromEntries(names.map(name => [name, tools[name]]))
  const activeTools = () => [...new Set([...coreActive, ...selected])].filter(include)
  /** 按预算从末尾裁剪 core；最小流程工具集必须保住。 */
  const prepare = async () => {
    const min = TOOL_MIN.filter(name => tools[name] && include(name))
    while (coreActive.length > min.length && await estimateToolTokens(activeSet(coreActive)) > budget) coreActive = coreActive.slice(0, -1)
    return coreActive
  }
  const prime = async (names: string[]) => {
    for (const name of names) {
      if (!Object.hasOwn(tools, name) || !include(name) || activeTools().includes(name)) continue
      const next = [...activeTools(), name]
      if (await estimateToolTokens(activeSet(next)) <= budget) selected.push(name)
      if (selected.length >= 8) break
    }
  }
  tools.loadCreationTools = tool({
    description: options.lazyCatalog
      ? "按需启用创作工具：先 listCreationTools 查看可用工具名，再从这里选择接下来需要的工具名（最多8个）。成功后下一步可用，替换上一次选择（未再选中的工具立即不可调用，误调会失败）；不改变权限和审批。若参数总量过大，减少同时启用的工具。"
      : `按需启用创作工具：从目录选择接下来需要的工具名（最多8个）。成功后下一步可用，替换上一次选择（未再选中的工具立即不可调用，误调会失败）；不改变权限和审批。若参数总量过大，减少同时启用的工具。当前模式目录：\n${catalog}`,
    inputSchema: z.object({ names: z.array(z.string().min(1)).min(1).max(8) }),
    execute: async ({ names }) => {
      // 目录工具（listCreationTools / describeCreationTools）只存在于精简档的 tools 里，必须一并可启用。
      const unknown = names.filter(name => !Object.hasOwn(tools, name))
      if (unknown.length) return { ok: false, message: "这些工具不在当前模式的目录中", unknown }
      const next = [...new Set([...coreActive, ...names])]
      if (await estimateToolTokens(activeSet(next)) > budget) return { ok: false, message: "同时启用的工具参数超过本模型预算，请一次选择更少的工具", requested: names }
      selected = [...new Set(names)]
      return { ok: true, activeTools: activeTools(), message: "工具已启用，请在下一步调用；未列出的工具可随时重新选择" }
    },
  })
  const instruction = () => `\n【剧情与大纲】新剧情使用世界线记录客观事实、叙事线组织大纲细纲和多角色有限披露；先 getNovelPlanning。规划修改用 proposeNovelPlanning 保存候选，同轮 askUserQuestion 请作者确认后调 applyNovelPlanningProposal 落入作品；不得让作者去面板采用。大纲是卷章投影；写作前 getNarrativeChapter 读取字数上限，暂不披露内容不得写进正文。\n【工具按需加载】当前可调用：${activeTools().join("、")}。想执行的工具若不在当前列表，先调用 ${options.lazyCatalog ? "listCreationTools 查看目录，再调用 loadCreationTools({names:[准确工具名]})" : "loadCreationTools({names:[准确工具名]})，完整目录在它的说明中"}，成功后下一步调用该工具。读取产物不等于修改；updateSopPlan/updateStoryWorkflow 只同步计划与创作简报，不能修改叙事线、角色、世界或设定，不要用它们替代真正的内容写入工具。`
  // Resolve the core only after registering the loader, including on the first model step.
  let coreActive = CORE_PRIORITY.filter(name => tools[name] && include(name))
  return { tools, activeTools, activeSet, prime, prepare, instruction }
}
