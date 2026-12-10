import assert from "node:assert/strict"
import { test } from "node:test"

import {
  INTERNAL_FAILURE_SUMMARY,
  TECHNICAL_FIELD_PLACEHOLDER,
  isTechnicalMessage,
  readableMessage,
} from "../../src/lib/chat-message-text"
import { INTERNAL_FAILURE_SUMMARY as REEXPORTED_SUMMARY, summarizeOutput } from "../../src/components/chat/types"
import { toolInputFields, toolOutputFields } from "../../src/components/chat/ToolCallCard"

/** 真实 Zod v4 校验失败文案（与用户截图逐字段一致） */
const ZOD_JSON = `[
  {
    "expected": "number",
    "code": "invalid_type",
    "path": [
      "importance"
    ],
    "message": "Invalid input: expected number, received string"
  }
]`
const BUSINESS_FAILURE = "“夺舍失败，元婴被囚”的世界线不存在"
const CHINESE_HINT = "已存在同名或同序号的记录，请换个名称，或重新读取现状后重试"
const HIDDEN_INPUT_NOTE = "参数未能解析（技术细节已隐藏）"

/* ------------------------------ 判定规则 ------------------------------ */

test("U-01 Zod 多行 issue JSON 判为技术原文", () => {
  assert.equal(isTechnicalMessage(ZOD_JSON), true)
})

test("U-02 紧凑 JSON 对象判为技术原文", () => {
  assert.equal(isTechnicalMessage('{"code":"invalid_type","path":["importance"]}'), true)
})

test("U-03 JSON 数组字符串判为技术原文", () => {
  assert.equal(isTechnicalMessage("[]"), true)
})

test("U-04 可解析但结果为标量：规则 1 不命中，由规则 3 命中", () => {
  assert.equal(isTechnicalMessage("123"), true)
})

test("U-05 可解析为中文字符串字面量：非技术原文", () => {
  assert.equal(isTechnicalMessage('"世界线不存在"'), false)
})

test("U-06 调用栈文本判为技术原文", () => {
  assert.equal(isTechnicalMessage("Error: boom\n    at foo (/app/node_modules/x.js:1:1)"), true)
})

test("U-07 含中文但出现 node_modules/ 判为技术原文", () => {
  assert.equal(isTechnicalMessage("参见 node_modules/foo/index.js 的实现"), true)
})

test("U-08 带空格的 JSON 特征串判为技术原文", () => {
  assert.equal(isTechnicalMessage('字段 "code": 缺失'), true)
})

test("U-09 含中文且夹带 path/expected 特征判为技术原文", () => {
  assert.equal(isTechnicalMessage('字段 "path": ["importance"] 与 "expected": "number"'), true)
})

test("U-10 纯英文报错判为技术原文", () => {
  assert.equal(isTechnicalMessage("Invalid input: expected number, received string"), true)
})

test("U-11 中文业务失败文案保留", () => {
  assert.equal(isTechnicalMessage(BUSINESS_FAILURE), false)
})

test("U-12 中文提示文案保留", () => {
  assert.equal(isTechnicalMessage(CHINESE_HINT), false)
})

test("U-13 空串视为无内容", () => {
  assert.equal(isTechnicalMessage(""), false)
  assert.equal(isTechnicalMessage("   "), false)
})

test("U-14 非字符串入参不是技术原文", () => {
  for (const value of [undefined, null, 123, {}, []]) assert.equal(isTechnicalMessage(value), false)
})

/* ------------------------------ readableMessage ------------------------------ */

test("U-15 技术原文替换为中性文案", () => {
  assert.equal(readableMessage(ZOD_JSON), INTERNAL_FAILURE_SUMMARY)
  assert.equal(INTERNAL_FAILURE_SUMMARY, "内部步骤未完成")
})

test("U-16 中文人话原样返回", () => {
  assert.equal(readableMessage(BUSINESS_FAILURE), BUSINESS_FAILURE)
})

test("U-17 自定义 fallback 生效", () => {
  assert.equal(readableMessage(ZOD_JSON, "自定义兜底"), "自定义兜底")
})

test("U-18 非字符串返回默认 fallback", () => {
  assert.equal(readableMessage(undefined), INTERNAL_FAILURE_SUMMARY)
  assert.equal(readableMessage(null), INTERNAL_FAILURE_SUMMARY)
})

/* ------------------------------ summarizeOutput ------------------------------ */

test("U-19 失败 + 技术原文 → 中性文案", () => {
  assert.deepEqual(summarizeOutput("proposeNovelPlanning", null, { ok: false, message: ZOD_JSON }), {
    ok: false,
    summary: INTERNAL_FAILURE_SUMMARY,
  })
})

test("U-20 失败 + internal 标记保持既有中性文案", () => {
  const result = summarizeOutput("proposeNovelPlanning", null, {
    ok: false,
    code: "TOOL_INPUT_INVALID",
    internal: true,
    message: "工具参数无效，本步未执行",
  })
  assert.deepEqual(result, { ok: false, summary: INTERNAL_FAILURE_SUMMARY })
})

test("U-21 失败 + 中文业务文案原样", () => {
  assert.deepEqual(summarizeOutput("proposeNovelPlanning", null, { ok: false, message: BUSINESS_FAILURE }), {
    ok: false,
    summary: BUSINESS_FAILURE,
  })
})

test("U-22 成功 + 中文人话原样", () => {
  assert.deepEqual(summarizeOutput("upsertTheme", null, { ok: true, message: "已保存" }), { ok: true, summary: "已保存" })
})

test("U-23 成功 + 技术原文回退既有默认文案", () => {
  assert.deepEqual(summarizeOutput("upsertTheme", null, { ok: true, message: ZOD_JSON }), { ok: true, summary: "执行完成" })
})

test("U-24 读工具成功摘要不变", () => {
  assert.deepEqual(
    summarizeOutput("getOutline", null, [{ chapters: [1, 2] }, { chapters: [3] }]),
    { ok: true, summary: "2 卷 3 章" },
  )
  assert.deepEqual(
    summarizeOutput("getChapterContent", null, { title: "破境", wordCount: 3200 }),
    { ok: true, summary: "《破境》正文 · 共 3,200 字" },
  )
  assert.deepEqual(summarizeOutput("listCharacters", null, [{ id: "a" }, { id: "b" }]), { ok: true, summary: "2 人" })
})

/* ------------------------------ 展开区字段 ------------------------------ */

test("U-25 字符串入参（未解析载荷）不渲染原文", () => {
  const { fields, hidden } = toolInputFields('{"expectedVersion":3}')
  assert.deepEqual(fields, [{ label: "参数", value: HIDDEN_INPUT_NOTE }])
  assert.equal(hidden, true)
})

test("U-26 对象、数组与空入参保持既有结构", () => {
  assert.deepEqual(toolInputFields({ name: "甲" }), { fields: [{ label: "name", value: "甲" }], hidden: false })
  assert.deepEqual(toolInputFields(null), { fields: [], hidden: false })
  assert.deepEqual(toolInputFields([1, 2, 3]), { fields: [{ label: "参数", value: [1, 2, 3] }], hidden: false })
})

test("U-27 失败输出的结果字段替换为中性文案", () => {
  const { fields, hidden } = toolOutputFields({ ok: false, message: ZOD_JSON }, true)
  assert.deepEqual(fields, [{ label: "结果", value: INTERNAL_FAILURE_SUMMARY }])
  assert.equal(hidden, true)
})

test("U-28 成功输出中的技术原文字段被隐藏", () => {
  const { fields, hidden } = toolOutputFields({ ok: true, message: "已保存", result: ZOD_JSON })
  assert.deepEqual(fields, [
    { label: "结果", value: "已保存" },
    { label: "result", value: TECHNICAL_FIELD_PLACEHOLDER },
  ])
  assert.equal(hidden, true)
})

test("U-29 对象 / 数组 / 中文长文本字段不受影响", () => {
  const { fields, hidden } = toolOutputFields({
    ok: true,
    message: "已保存",
    items: [{ a: 1 }],
    content: "这是一段足够长的中文正文预览内容，用于确认内容预览不会被误判为技术原文，".repeat(3),
  })
  assert.deepEqual(fields[1]?.value, [{ a: 1 }])
  assert.equal(typeof fields[2]?.value, "string")
  assert.equal((fields[2]?.value as string).startsWith("这是一段足够长的中文正文预览内容"), true)
  assert.equal(hidden, false)
})

test("U-31 字符串数组字段不参与净化（数组仍显示条数）", () => {
  const { fields, hidden } = toolOutputFields({ ok: true, message: "已保存", tags: ["draft", "final"] })
  assert.deepEqual(fields[1], { label: "tags", value: ["draft", "final"] })
  assert.equal(hidden, false)
})

test("U-32 同名「结果」键不串扰：只有 message 字段用中性文案", () => {
  const { fields, hidden } = toolOutputFields({ ok: false, message: ZOD_JSON, 结果: "另一项" }, true)
  assert.deepEqual(fields, [
    { label: "结果", value: INTERNAL_FAILURE_SUMMARY },
    { label: "结果", value: "另一项" },
  ])
  assert.equal(hidden, true)
})

/* ------------------------------ 兼容性 ------------------------------ */

test("U-30 INTERNAL_FAILURE_SUMMARY 仍可从 types.ts 导入且文案不变", () => {
  assert.equal(REEXPORTED_SUMMARY, "内部步骤未完成")
  assert.equal(REEXPORTED_SUMMARY, INTERNAL_FAILURE_SUMMARY)
})
