import {
  ARC_STAGE_CHANGES_MAX,
  ARC_STAGE_DESCRIPTION_MAX,
  ARC_STAGES_MAX,
  normalizeArcStages,
  profileFieldDef,
  type ArcStage,
  type ArcStageChange,
} from "@/lib/arc-stage"
import { BELIEF_KEYS, BELIEF_TEXT_MAX } from "@/lib/beliefs"
import { normalizeRelationships, type Beliefs, type EntityAttributeItem, type RelationshipItem } from "../types"

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

/** 编辑时保留原始 Markdown，尤其是超长导入内容。其他类型沿用共用的结构规整逻辑。 */
function changesForForm(raw: unknown): ArcStageChange[] {
  if (!Array.isArray(raw)) return []
  const changes: ArcStageChange[] = []
  for (const item of raw) {
    if (!record(item)) continue
    const { section, field, value } = item
    if (typeof section !== "string" || typeof field !== "string") continue
    const def = profileFieldDef(section, field)
    if (!def) continue
    const change = normalizeArcStages([{ id: "change", changes: [item] }])[0].changes[0]
    if (!change) continue
    if (def.kind === "textarea" && typeof value === "string") change.value = value
    if (def.kind === "beliefs" && record(value)) {
      const beliefs: Beliefs = {}
      for (const { key } of BELIEF_KEYS) {
        if (typeof value[key] === "string") beliefs[key] = value[key]
      }
      change.value = beliefs
    }
    if (def.kind === "relationships") change.value = normalizeRelationships(value)
    changes.push(change)
    if (changes.length === ARC_STAGE_CHANGES_MAX) break
  }
  return changes
}

export function arcStagesForForm(raw: unknown): ArcStage[] {
  if (!Array.isArray(raw)) return []
  const rows = raw.filter(record).slice(0, ARC_STAGES_MAX)
  const used = new Set<string>()
  const stages = normalizeArcStages(rows.map(r => ({ ...r, changes: [] })))
  return stages.map((stage, i) => {
    // 同一 ID 会导致展开、排序、编辑、删除误操作其他阶段。按最终持久化的 ID 去重。
    const key = stage.id.trim()
    const id = key && !used.has(key) ? key : crypto.randomUUID()
    used.add(id)
    return {
      ...stage,
      id,
      description: typeof rows[i].description === "string" ? rows[i].description : "",
      changes: changesForForm(rows[i].changes),
    }
  })
}

/** 必须在保存时的 normalizeArcStages 截断前校验，空白待选行仍可跳过。 */
export function arcLimitError(stages: ArcStage[]): string | null {
  for (const [index, stage] of stages.entries()) {
    const prefix = `弧线第 ${index + 1} 阶段「${stage.name || "未命名阶段"}」`
    const excess = (label: string, value: string, max: number) =>
      `${prefix}的${label}超出 ${value.length - max} 字`
    if (stage.description.length > ARC_STAGE_DESCRIPTION_MAX) {
      return excess("阶段描述", stage.description, ARC_STAGE_DESCRIPTION_MAX)
    }
    for (const { section, field, value } of stage.changes) {
      const def = profileFieldDef(section, field)
      if (!def) continue
      if (def.kind === "textarea" && typeof value === "string" && value.length > 2000) {
        return excess(def.label, value, 2000)
      }
      if (def.kind === "beliefs") {
        for (const { key, label } of BELIEF_KEYS) {
          const text = (value as Beliefs)[key] ?? ""
          if (text.length > BELIEF_TEXT_MAX) return excess(label, text, BELIEF_TEXT_MAX)
        }
      }
      if (def.kind === "relationships") {
        const rows = value as RelationshipItem[]
        if (rows.length > 50) return `${prefix}最多可写 50 条人物关系`
        for (const { target, description } of rows) {
          if (description && !target.trim()) return `${prefix}尚未填写关系对象`
          if (target.length > 100) return excess("关系对象", target, 100)
          if (description.length > 500) return excess("关系介绍", description, 500)
        }
      }
      if (def.kind === "attributes") {
        for (const attr of value as EntityAttributeItem[]) {
          if (attr.value.length > 500) return excess("自定义属性", attr.value, 500)
        }
      }
    }
  }
  return null
}
