import { z } from "zod"
import { ALIAS_MAX, ALIASES_MAX } from "@/lib/aliases"
import { MOTIVATION_ITEMS_MAX, MOTIVATION_LAYERS_MAX, MOTIVATION_TEXT_MAX } from "@/lib/motivation"
import { PERSONALITY_TAG_MAX, PERSONALITY_TAGS_MAX } from "@/lib/personality-tags"
import type { CharacterRoleType } from "@/generated/prisma/enums"
import { ARC_STAGE_NAME_MAX, ARC_STAGES_MAX, arcStageSchema, normalizeArcStages, type ArcStage } from "@/lib/arc-stage"
import { BELIEF_TEXT_MAX } from "@/lib/beliefs"
import { arcLimitError, arcStagesForForm } from "./character-arc/arc-form"
import {
  BELIEF_KEYS,
  normalizeAliases,
  normalizeBigFive,
  normalizeEntityAttributes,
  normalizeMotivations,
  normalizePersonalityTags,
  normalizeRelationships,
  type Beliefs,
  type BigFive,
  type CharacterRecord,
  type EntityAttributeItem,
  type MotivationLayer,
  type RelationshipItem,
} from "./types"

/** 面板内子 Tab：身份·外在 / 心理 / 能力 / 弧线 / 关系（切换是纯 UI 操作，不触发保存） */
export type CharacterPanelTab = "identity" | "psyche" | "ability" | "arc" | "relation"
export const CHARACTER_PANEL_TABS: CharacterPanelTab[] = ["identity", "psyche", "ability", "arc", "relation"]

export interface CharacterForm {
  name: string
  roleType: CharacterRoleType
  aliases: string[]
  age: string
  gender: string
  occupation: string
  bio: string
  personality: string
  personalityTags: string[]
  height: string
  weight: string
  build: string
  faceShape: string
  appearance: string
  clothing: string
  tastes: string
  habits: string
  catchphrase: string
  dialogueStyle: string
  sampleDialogue: string
  motivations: MotivationLayer[]
  desires: string
  fears: string
  beliefs: Beliefs
  bigFive: BigFive | null
  abilities: string
  backstory: string
  growthArc: string
  arcStages: ArcStage[]
  relationships: RelationshipItem[]
  attributes: EntityAttributeItem[]
}

export function toForm(c: CharacterRecord): CharacterForm {
  return {
    name: c.name,
    roleType: c.roleType,
    aliases: normalizeAliases(c.aliases),
    age: c.age,
    gender: c.gender,
    occupation: c.occupation,
    bio: c.bio,
    personality: c.personality,
    personalityTags: normalizePersonalityTags(c.personalityTags),
    height: c.height,
    weight: c.weight,
    build: c.build,
    faceShape: c.faceShape,
    appearance: c.appearance,
    clothing: c.clothing,
    tastes: c.tastes,
    habits: c.habits,
    catchphrase: c.catchphrase,
    dialogueStyle: c.dialogueStyle,
    sampleDialogue: c.sampleDialogue,
    motivations: normalizeMotivations(c.motivations),
    desires: c.desires,
    fears: c.fears,
    beliefs: beliefsForForm(c.beliefs),
    bigFive: normalizeBigFive(c.bigFive),
    abilities: c.abilities,
    backstory: c.backstory,
    growthArc: c.growthArc,
    arcStages: arcStagesForForm(c.arcStages),
    relationships: normalizeRelationships(c.relationships),
    attributes: normalizeEntityAttributes(c.attributes),
  }
}

/** 保存前清理核心动机：去掉空文本条与空层（schema 要求每层至少一条非空文本） */
export function cleanMotivations(layers: MotivationLayer[]): MotivationLayer[] {
  return layers
    .map((layer) => ({
      items: layer.items
        .filter((m) => m.text.trim())
        .map((m) => ({ ...m, text: m.text.trim() })),
    }))
    .filter((layer) => layer.items.length > 0)
}

/** 保存前清理观念：去掉空白条目（schema 全可选，空键不落库） */
export function cleanBeliefs(beliefs: Beliefs): Beliefs {
  const out: Beliefs = {}
  for (const { key } of BELIEF_KEYS) {
    const t = beliefs[key]
    if (t?.trim()) out[key] = t
  }
  return out
}

// 规整器会丢弃非法条目。先在 UI 校验原始结构，防止把坏数组当作空数组清空存稿。
const motiveText = z.string().trim().min(1).max(MOTIVATION_TEXT_MAX)
const entries = z.array(z.union([
  motiveText, z.object({ text: motiveText, importance: z.number().int().min(1).max(5).optional() }),
])).min(1).max(MOTIVATION_ITEMS_MAX)
const draftStructure = z.object({
  aliases: z.array(z.string().trim().min(1).max(ALIAS_MAX)).max(ALIASES_MAX),
  personalityTags: z.array(z.string().trim().min(1).max(PERSONALITY_TAG_MAX)).max(PERSONALITY_TAGS_MAX),
  arcStages: z.array(arcStageSchema.partial({ id: true })).max(ARC_STAGES_MAX),
  motivations: z.array(z.union([entries, z.object({ items: entries })])).max(MOTIVATION_LAYERS_MAX),
  beliefs: z.strictObject({
    worldview: z.string(), values: z.string(), outlook: z.string(), other: z.string(),
  }).partial(),
  relationships: z.array(z.object({
    target: z.string().trim().min(1), description: z.string(), characterId: z.string().nullish(),
  })),
}).partial()

/** 从 AI 输出中 tolerant parse 角色草稿 JSON，失败返回 null（兼容旧 key signatureAction → habits） */
export function parseCharacterDraft(raw: string): Partial<CharacterForm> | null {
  const fence = raw.match(/^\s*```(?:json)?\s*(\{[\s\S]*\})\s*```/im)
  for (const candidate of [fence?.[1], raw]) {
    if (!candidate) continue
    try {
      const obj = JSON.parse(candidate.trim()) as Record<string, unknown>
      if (!draftStructure.safeParse(obj).success) continue
      const str = (v: unknown) => (typeof v === "string" ? v : undefined)
      const fields: Partial<CharacterForm> = {
        name: str(obj.name),
        aliases: Array.isArray(obj.aliases) ? normalizeAliases(obj.aliases) : undefined,
        age: str(obj.age),
        gender: str(obj.gender),
        occupation: str(obj.occupation),
        bio: str(obj.bio),
        personality: str(obj.personality),
        personalityTags:
          Array.isArray(obj.personalityTags)
            ? normalizePersonalityTags(obj.personalityTags)
            : undefined,
        height: str(obj.height),
        weight: str(obj.weight),
        build: str(obj.build),
        faceShape: str(obj.faceShape),
        appearance: str(obj.appearance),
        clothing: str(obj.clothing),
        tastes: str(obj.tastes),
        habits: str(obj.habits) ?? str(obj.signatureAction),
        catchphrase: str(obj.catchphrase),
        dialogueStyle: str(obj.dialogueStyle),
        sampleDialogue: str(obj.sampleDialogue),
        motivations:
          Array.isArray(obj.motivations)
            ? normalizeMotivations(obj.motivations)
            : undefined,
        desires: str(obj.desires),
        fears: str(obj.fears),
        beliefs: obj.beliefs ? beliefsForForm(obj.beliefs) : undefined,
        // 草稿不含有效五维时按「未提供」处理，采用草稿不清空已有评估
        bigFive: obj.bigFive !== undefined ? (normalizeBigFive(obj.bigFive) ?? undefined) : undefined,
        abilities: str(obj.abilities),
        backstory: str(obj.backstory),
        relationships:
          Array.isArray(obj.relationships)
            ? normalizeRelationships(obj.relationships)
            : undefined,
        growthArc: str(obj.growthArc),
        arcStages: Array.isArray(obj.arcStages) ? arcStagesForForm(obj.arcStages) : undefined,
      }
      const values = Object.entries(fields).filter(([, value]) => value !== undefined)
      if (values.length) return Object.fromEntries(values) as Partial<CharacterForm>
    } catch {
      // 尝试下一个候选
    }
  }
  return null
}

/**
 * 保存前清理阶段卡片链：normalizeArcStages 规整（剔非法项/截断/出场排他），
 * 空名兜底为「未命名阶段」（路由 schema 要求阶段名非空；
 * 表单里暂存的「未选属性」变化行（field 为空）在规整时被丢弃，不落库）
 */
export function cleanArcStages(stages: ArcStage[]): ArcStage[] {
  return normalizeArcStages(stages).map((s) => ({
    ...s,
    name: s.name.slice(0, ARC_STAGE_NAME_MAX) || "未命名阶段",
    // schema 要求章节快照 label 非空；乱数据给空 label 时丢掉引用（避免整单 400）
    startChapter: s.startChapter && s.startChapter.label ? s.startChapter : null,
  }))
}

/** 输入期间不能用 normalizeBeliefs 截断已有 Markdown。保留行尾空格等语法。 */
function beliefsForForm(raw: unknown): Beliefs {
  const out: Beliefs = {}
  if (raw && typeof raw === "object") {
    for (const { key } of BELIEF_KEYS) {
      const text = (raw as Record<string, unknown>)[key]
      if (typeof text === "string") out[key] = text
    }
  }
  return out
}

export const profileText = {
  bio: { label: "角色简介", max: 300, tab: "identity" },
  personality: { label: "人物描述", max: 2000, tab: "identity" },
  appearance: { label: "外貌身形", max: 2000, tab: "identity" },
  clothing: { label: "穿衣风格", max: 2000, tab: "identity" },
  tastes: { label: "品味偏好", max: 2000, tab: "identity" },
  habits: { label: "行为习惯", max: 500, tab: "identity" },
  catchphrase: { label: "口头禅", max: 500, tab: "identity" },
  dialogueStyle: { label: "对话风格", max: 1000, tab: "identity" },
  sampleDialogue: { label: "示例对话", max: 1000, tab: "identity" },
  desires: { label: "核心欲望", max: 2000, tab: "psyche" },
  fears: { label: "核心恐惧", max: 2000, tab: "psyche" },
  abilities: { label: "能力总述", max: 2000, tab: "ability" },
} as const
export type TextField = keyof typeof profileText

export const shortFields = {
  name: "姓名", age: "年龄", gender: "性别", occupation: "职业 / 身份",
  height: "身高", weight: "体重", build: "身材", faceShape: "脸型",
} as const

export function profileError(form: CharacterForm, baseline?: CharacterRecord): { tab: CharacterPanelTab; message: string; label?: string } | null {
  if (!form.name.trim()) return { tab: "identity", message: "请填写姓名", label: "姓名" }
  for (const key of Object.keys(shortFields) as (keyof typeof shortFields)[]) {
    const extra = form[key].length - (key === "occupation" ? 100 : 50)
    const label = shortFields[key]
    if (extra > 0) return { tab: "identity", message: `${label}超出 ${extra} 字`, label }
  }
  for (const key of ["backstory", "growthArc"] as const) {
    if (form[key].length > 5000 && form[key] !== baseline?.[key]) {
      return { tab: "arc", message: (key === "backstory" ? "出场前经历" : "成长弧线") + "超出 5000 字" }
    }
  }
  for (const field of Object.keys(profileText) as TextField[]) {
    const { label, max, tab } = profileText[field]
    const extra = form[field].length - max
    if (extra > 0) return { tab, message: `${label}超出 ${extra} 字`, label }
  }
  for (const { key, label } of BELIEF_KEYS) {
    const extra = (form.beliefs[key]?.length ?? 0) - BELIEF_TEXT_MAX
    if (extra > 0) return { tab: "psyche", message: `${label}超出 ${extra} 字`, label }
  }
  if (form.attributes.some(a => a.value.length > 500)) return { tab: "ability", message: "自定义属性值超出 500 字" }
  const arc = arcLimitError(form.arcStages)
  if (arc) return { tab: "arc", message: arc }
  return null
}
