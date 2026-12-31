import type { SettingType } from "@/generated/prisma/enums"
import { profileText, type CharacterForm, type TextField } from "./character-profile-form"
import type {
  ConceptContent, FactionContent, GoldFingerContent, LevelNode, LevelSystemContent,
  SettingContent, StyleContent, TextContent,
} from "./setting-content"

type AddText = <T extends object>(
  target: T, key: keyof T & string, label: string, max?: number, field?: string, row?: string,
) => void

/** 只向检测器暴露显式列出的纯文本。field 是标识，不用模型返回的字符串遍历或赋值。 */
function material<T>(form: T, visit: (value: T, add: AddText) => void) {
  const fields: Array<{ field: string; label: string; text: string }> = []
  const rows: string[] = []
  visit(form, (target, key, label, _max, field = key, row) => {
    if (row !== undefined) rows.push(field, row)
    const text = target[key]
    if (typeof text === "string" && text.trim()) fields.push({ field, label, text })
  })

  function apply(next: Record<string, string>, expected: Record<string, string>) {
    const pending = new Set(Object.keys(next))
    if (!pending.size || pending.size !== Object.keys(expected).length) throw Error("请重新选择改稿")
    // 一次性校验后才交给原表单。数组行、未选字段和编辑器无法识别的历史数据都要保留。
    const draft = structuredClone(form)
    visit(draft, (target, key, label, max, field = key) => {
      if (!pending.delete(field)) return
      const text = target[key]
      if (!Object.hasOwn(expected, field) || typeof text !== "string" || !text.trim() || text !== expected[field]) {
        throw Error(`${label}已变化，请重新检测`)
      }
      const value = next[field]
      if (typeof value !== "string" || !value.trim()) throw Error(`${label}不能为空`)
      if (max && value.length > max) throw Error(`${label}不能超过 ${max} 字`)
      Reflect.set(target, key, value)
    })
    if (pending.size) throw Error("资料字段已变化，请重新检测")
    return draft
  }
  return { fields, apply, structure: rows.length ? JSON.stringify(rows) : "" }
}

export function characterMaterial(form: Partial<Pick<CharacterForm, TextField>>) {
  return material(form, (value, add) => {
    for (const key of Object.keys(profileText) as TextField[]) {
      add(value, key, profileText[key].label, profileText[key].max)
    }
  })
}

interface ItemText {
  description: string
  appearance: string
  acquisition: string
  effects: Array<{ name: string; description: string }>
}

export function itemMaterial<T extends ItemText>(form: T) {
  return material(form, (value, add) => {
    add(value, "description", "介绍", 5000)
    add(value, "appearance", "外形", 2000)
    add(value, "acquisition", "获取方式", 2000)
    value.effects.forEach((row, i) => add(row, "description", `功效说明 ${i + 1}`, 500, `effects.${i}.description`, row.name))
  })
}

export const sceneProse = [
  ["description", "介绍", 5000], ["backstory", "背景故事", 20000], ["entryMethod", "进入方式", 5000],
  ["exteriorDescription", "外部描写", 20000], ["interiorDescription", "内部描写", 20000],
] as const

export function sceneMaterial(form: Record<(typeof sceneProse)[number][0], string>) {
  return material(form, (value, add) => {
    for (const [key, label, max] of sceneProse) add(value, key, label, max)
  })
}

export function worldMaterial(form: { description: string }) {
  return material(form, (value, add) => add(value, "description", "世界观介绍", 200000))
}

export function foreshadowMaterial(form: { content: string }) {
  return material(form, (value, add) => add(value, "content", "伏笔内容", 20000))
}

/** 按编辑器当前类型选取，不能按属性存在与否判断。旧稿可能保留其他类型的隐藏字段。 */
export function settingMaterial(type: SettingType, form: SettingContent) {
  return material(form, (value, add) => {
    switch (type) {
      case "CONCEPT":
        (value as ConceptContent).concepts.forEach((row, i) =>
          add(row, "explanation", `概念解释 ${i + 1}`, undefined, `concepts.${i}.explanation`, row.term))
        break
      case "FACTION":
        (value as FactionContent).factions.forEach((row, i) =>
          add(row, "description", `势力介绍 ${i + 1}`, undefined, `factions.${i}.description`, row.id ?? row.name))
        break
      case "GOLD_FINGER":
        add(value as GoldFingerContent, "ability", "核心功能")
        break
      case "STYLE":
        add(value as StyleContent, "style", "行文风格")
        add(value as StyleContent, "referenceCases", "参考案例")
        break
      case "LEVEL_SYSTEM":
        levelFields(value as LevelSystemContent, add)
        break
      default:
        add(value as TextContent, "text", "设定内容")
    }
  })
}

function levelFields(system: LevelSystemContent, add: AddText) {
  add(system, "description", "体系介绍")
  let index = 0
  function visit(levels: LevelNode[]) {
    for (const level of levels) {
      const i = index++
      add(level, "description", `等级介绍 ${i + 1}`, undefined, `level.${i}.description`, `${level.children.length}:${level.name}`)
      level.abilities.forEach((row, j) =>
        add(row, "description", `等级 ${i + 1} · 能力表现 ${j + 1}`, undefined, `level.${i}.abilities.${j}.description`, row.name))
      visit(level.children)
    }
  }
  if (system.form === "SINGLE") visit(system.levels)
  else system.pathways.forEach((row, i) => {
    add(row, "description", `途径介绍 ${i + 1}`, undefined, `pathways.${i}.description`, row.name)
    visit(row.levels)
  })
}
