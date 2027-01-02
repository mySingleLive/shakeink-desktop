import { PROMPT_TEMPLATES } from "../../../prisma/seed-templates"
import { localTemplateLibrary } from "@desktop/service/template-library"
import { PROMPT_VARIABLE_PATTERN } from "@/lib/prompts/variables"
import type { DrawVariant } from "./chapter-draw"
import { chapterProjection, type NarrativeTelling, type PlanningData } from "@/lib/planning/domain"

type Projection = ReturnType<typeof chapterProjection>
type Range = { min: number; budget: number }

// 对累计份额取整再求差，所有分配数之和与总量相同。
function apportion(total: number, weights: number[]) {
  const sum = weights.reduce((a, b) => a + b, 0)
  let assigned = 0, cumulative = 0
  return weights.map(weight => {
    cumulative += weight
    const through = Math.round(total * cumulative / sum)
    const share = through - assigned
    assigned = through
    return share
  })
}

function batchOutline(data: PlanningData, projection: Projection, range: Range, caps: number[]) {
  const { chapter, cards } = projection
  const showCaps = caps.every(n => n > 0)
  const limits = new Map(cards.map((card, i) => [card.id, showCaps ? caps[i] : null]))
  // 复用原投影的视角、伏笔、跳转与披露。仅改变写作请求内的数字，不替换作者原话。
  return chapterProjection({
    ...data,
    chapters: data.chapters.map(c => c.id === chapter.id ? { ...c, wordMin: range.min, wordBudget: range.budget } : c),
    cards: data.cards.map(c => limits.has(c.id) ? { ...c, wordBudget: limits.get(c.id) ?? null } : c),
  }, chapter.id).outline
}

export function firstDrawBrief(data: PlanningData, projection: Projection, override?: Range) {
  const { chapter, cards, allocated } = projection
  const min = Math.max(1, override?.min ?? chapter.wordMin)
  const unassigned = cards.filter(c => c.wordBudget === null).length
  const ceiling = override?.budget ?? (unassigned ? chapter.wordBudget : allocated)
  // 把建议篇幅放在可用范围中间，给估算过多和过少都留出余量。
  const target = Math.round((min + ceiling) / 2)
  // 用相同的分母表示未分配的份额，避免调整档位前取整丢失微小份额。
  const remainder = chapter.wordBudget - allocated
  const weights = cards.map(card => card.wordBudget === null ? remainder : card.wordBudget * (unassigned || 1))
  const caps = apportion(ceiling, weights)
  const shares = apportion(target, caps)
  const goals = shares.every((n, i) => n > 0 && n <= caps[i]) ? shares : null
  const beats = cards.map(c => c.tellings.reduce((sum, t) => sum + t.beats.length, 0))
  const outline = override ? batchOutline(data, projection, override, caps) : projection.outline
  const allocation = goals?.map((n, i) => {
    if (!beats[i]) return `第${i + 1}卡共约${n}字`
    const perBeat = beats[i] <= n ? `，每段平均约${Math.round(n / beats[i])}字` : ""
    return `第${i + 1}卡${beats[i]}段共约${n}字${perBeat}`
  }).join("。")
  const shared = !override && unassigned ? `未指定上限的卡共用剩余${remainder}字。` : ""
  const instructions = `① 本章正文限定${min}～${ceiling}字（含标点，空白不计），少于${min}字或超过${ceiling}字都不合格。目标约${target}字。按${allocation ? "卡片" : "全章"}目标安排篇幅，低于下限不许收束，不要按上限扩写。${shared}${allocation ? allocation + "。" : ""}`
  return { outline, target, goals, beats, instructions }
}

const defaultTemplate = PROMPT_TEMPLATES.find(t => t.key === "chapter.generate")?.content

// 每批只查一次来源。即使作者保留了原文，自定义模板也不自动切换写法。
export async function usesDefaultChapterTemplate() {
  const { prompts } = await localTemplateLibrary.list()
  return prompts.some(t => t.key === "chapter.generate" && t.enabled && t.source === "builtin" && t.content === defaultTemplate)
}

// 各稿仍走既有模板渲染，核对本次实际请求，避免覆盖批次中途更改的模板。
export function matchesDefaultChapterPrompt(vars: Record<string, string>, prompt: string) {
  return defaultTemplate?.replace(PROMPT_VARIABLE_PATTERN, (_, name: string) => vars[name]) === prompt
}

function tellingText(t: NarrativeTelling, address: string) {
  const path = t.beats.map((beat, i) => `〔${i + 1}·${beat.type}〕${beat.summary}`).join(" ")
  const refs = t.refs.map((r, i) => {
    const character = r.character === undefined ? t.character : r.character
    return [
      `【引用${i + 1}】来源：${r.source}，视角角色：${character ?? "未指定"}，${r.reliability ?? t.reliability}`,
      `披露：${r.reveal}`,
      `暂不披露（禁止写进本段正文）：${r.withheld || "无"}`,
    ].join("\n")
  })
  return [
    `【讲述${address}】来源：${t.source}，视角角色：${t.character ?? "未指定"}`,
    t.intent, `经过：${path}`, ...refs,
  ].filter(Boolean).join("\n")
}

export function continuousBrief(data: PlanningData, projection: Projection, range?: Range) {
  const { cards, chapter } = projection
  if (!cards.length || cards.some(c => !c.tellings.length || c.tellings.some(t => !t.beats.length))) return null
  const numbers = new Map(cards.map((card, i) => [card.id, i + 1]))
  // 仅重排写作副本。原拍和引用已依序写进讲述，避免投影重复列出并要求每拍单独成段。
  const copy = {
    ...data,
    cards: data.cards.map(card => {
      const number = numbers.get(card.id)
      if (!number) return card
      return {
        ...card,
        tellings: card.tellings.map((t, j) => ({
          ...t, intent: tellingText(t, `${number}.${j + 1}`), beats: [], refs: [],
        })),
      }
    }),
  }
  return firstDrawBrief(copy, chapterProjection(copy, chapter.id), range)
}

const focus = new Map([
  ["immersive", "让人从做事的便利或难处觉出身在何处。"],
  ["plot", "前面做过的事改变了眼下的打算。只把真有变化的地方铺开。"],
  ["character", "留心人物的立场和不愿明说的心思。"],
])

export function spanAngle(hint?: string, builtin?: DrawVariant) {
  if (!builtin || !hint) return hint
  const label = `写作角度「${builtin.label}」：`
  const source = label + builtin.hint
  const angle = focus.get(builtin.key)
  return angle && hint.startsWith(source) ? label + angle + hint.slice(source.length) : hint
}

type WritingVariables = Record<"theme" | "style" | "settings" | "characters" | "foreshadows" |
  "previousSummary" | "chapterOutline" | "feedback" | "wordCount", string>

export function composeNarration(v: WritingVariables, budget: string, angle?: string, guidance?: string) {
  return [
    "你在给自己的小说改稿。经过和可说的事实都已经写好了，保留这些事情，改成有腔调的成篇文字。千万别把叙述里的常态再改编成一出短戏。",
    "作者具体要求、原文口吻和人称优先。参考案例仅借鉴指定维度，不借用案例的开头、人物、物件、内容或结构。",
    "【类型与主题】", v.theme, "【文风】", v.style, "【设定】", v.settings, "【角色】", v.characters,
    "按人物关系、性格、弧线与称谓写，能力的范围、次数、代价、失效状态都按原作。",
    "【伏笔】", v.foreshadows, "原定埋入、提及、回收照办，非本章任务不处理。不擅加来历、姓名、经历或后果。",
    "【接上文】", v.previousSummary,
    "【本章大纲】", v.chapterOutline,
    "【上一轮评审反馈】", v.feedback, "【本稿写作角度】", angle,
    "只写给定的事。按卡、讲述、拍的顺序逐一写全，段落服从文意。暂不披露的事不能写。按原转场和视角走，承接前文，止于原定终点。角度只影响详略，不能调换事件或提前揭示。",
    `本章目标字数约 ${v.wordCount} 字。${budget}`,
    "按全章范围核算。偏长压缩经过，偏短补人物本有的实际处境。多视角共用对应卡上限，全部事件和结尾必须保留。",
    "【行文】同一次观察可以贯穿好几个动作。保留先后、否定和条件，推测仍为推测。作者指定的复查、变故和答复务必照写。换视角、时间或信息来源须分清，提议、答应和实际办完各有其人，不能提前当成已知。讲述和引用的编号、来源与视角标记仅供核对，不写入正文。",
    "每次讲述一段话，中间几个动作连着写，不强按拍换段。顺着一段经过把人当时的打算讲下去，不用跟着每个动作写一遍眼耳口鼻。已有的感觉从头至尾是同一件事，用一句话交代它如何延续，人忙着的事继续写。只在需要新的依据时交代这个依据怎样来的。",
    "不用比喻，别写弦外之音的解释，人不见得这么聪明。",
    "作者优先，视角和人物原来的习惯不能变。没有根据的名字、背景和结论不添。",
    "遵照原书人称和文风，作者明示优先。只交本章正文。",
    "作者原有的节拍都要写。一个意思可以从前一句延伸到后面好几句，别把生活写成你来我往的镜头。原文明确的关系直接叙及，别替它添加例证。",
    guidance,
    "只输出本章正文，不附标题或解释。",
  ].filter(Boolean).join("\n")
}
