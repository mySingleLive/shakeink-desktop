/**
 * 由工具 JSON Schema 生成一个最小可用的参数示例（docs/621 后续修复）。
 *
 * 实测：弱模型能调用工具，但常把数组填成字符串、枚举填错；
 * 与其只给 schema 描述，不如直接给一个「结构示例」，让它照着替换内容。
 * 只按类型/枚举取值，不编造业务内容；嵌套过深时截断。
 */
import { asSchema, type ToolSet } from "ai"

/** 作者确认类字段不能出现在示例里：示例值可能被照抄，等于替作者确认了定位。 */
const EXCLUDED_PROPERTIES = new Set(["confirmPending"])

function exampleOf(schema: Record<string, unknown> | undefined, depth: number, key = ""): unknown {
  if (!schema || depth > 4) return "…"
  if (Array.isArray(schema.enum) && schema.enum.length) return schema.enum[0]
  if ("const" in schema) return schema.const
  for (const key of ["anyOf", "oneOf"]) {
    const branches = schema[key]
    if (Array.isArray(branches) && branches.length) {
      const branch = branches.find(item => item && typeof item === "object" && (item as Record<string, unknown>).type !== "null") ?? branches[0]
      return exampleOf(branch as Record<string, unknown>, depth + 1)
    }
  }
  const type = Array.isArray(schema.type) ? schema.type.find(value => value !== "null") : schema.type
  if (type === "object") {
    const properties = (schema.properties && typeof schema.properties === "object" ? schema.properties : {}) as Record<string, Record<string, unknown>>
    const required = new Set(Array.isArray(schema.required) ? schema.required as string[] : [])
    const keys = Object.keys(properties).filter(key => (required.has(key) || depth === 0) && !EXCLUDED_PROPERTIES.has(key))
    return Object.fromEntries(keys.map(name => [name, exampleOf(properties[name], depth + 1, name)]))
  }
  if (type === "array") return [exampleOf(schema.items as Record<string, unknown> | undefined, depth + 1, key)]
  if (type === "number" || type === "integer") return 1
  if (type === "boolean") return true
  if (type === "null") return null
  // 字符串字段给「像内容」的示例值：用字段说明（截断），没有说明就用字段名。
  // 用「…」占位会被弱模型当成「可以不填」而整字段省略（实测 upsertTheme 缺 referenceCases/channel）。
  const description = typeof schema.description === "string" ? schema.description.trim() : ""
  return (description || key || "内容").slice(0, 20)
}

/** 生成工具参数示例；取不到 schema 时返回 null。 */
export async function toolArgumentExample(tools: ToolSet, name: string): Promise<unknown | null> {
  const spec = tools[name]
  if (!spec?.inputSchema) return null
  try {
    const schema = await asSchema(spec.inputSchema as never).jsonSchema as Record<string, unknown>
    return exampleOf(schema, 0)
  } catch { return null }
}

/**
 * 只取必填字段名（实测：完整 JSON 示例会让 0.5b 照抄并自行截断输出，
 * 短提示下它反而能给出完整原生工具调用）。
 */
export async function toolRequiredFields(tools: ToolSet, name: string): Promise<string[]> {
  const spec = tools[name]
  if (!spec?.inputSchema) return []
  try {
    const schema = await asSchema(spec.inputSchema as never).jsonSchema as Record<string, unknown>
    const required = Array.isArray(schema.required) ? schema.required.filter((key): key is string => typeof key === "string") : []
    return required.filter(key => !EXCLUDED_PROPERTIES.has(key))
  } catch { return [] }
}

const TYPE_LABEL: Record<string, string> = { string: "文本", number: "数字", integer: "整数", boolean: "布尔", array: "数组", object: "对象" }

/** 必填字段的「名称(类型/可选值)」清单：比 JSON 示例短，又能让弱模型知道数字别填文字、枚举只能填哪几个。 */
export async function toolRequiredFieldHints(tools: ToolSet, name: string): Promise<string[]> {
  const spec = tools[name]
  if (!spec?.inputSchema) return []
  try {
    const schema = await asSchema(spec.inputSchema as never).jsonSchema as Record<string, unknown>
    const required = Array.isArray(schema.required) ? schema.required.filter((key): key is string => typeof key === "string") : []
    const properties = (schema.properties && typeof schema.properties === "object" ? schema.properties : {}) as Record<string, Record<string, unknown>>
    return required.filter(key => !EXCLUDED_PROPERTIES.has(key)).map(key => {
      const property = properties[key] ?? {}
      if (Array.isArray(property.enum) && property.enum.length) return `${key}(只能填：${property.enum.map(value => String(value)).join("/")})`
      const type = Array.isArray(property.type) ? property.type.find(value => value !== "null") : property.type
      return `${key}(${TYPE_LABEL[String(type)] ?? "文本"})`
    })
  } catch { return [] }
}
