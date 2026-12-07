import assert from "node:assert/strict"
import { test } from "node:test"
import { matchesUnsupportedTools, TOOLS_UNSUPPORTED_CODE } from "../../src/lib/ai/tools-unsupported"

test("LSM-U70: 裸 tool 措辞（无 call）也必须判为能力缺失", () => {
  assert.equal(matchesUnsupportedTools("this model does not support tools"), true)
})
test("LSM-U71: 常见能力缺失措辞", () => {
  for (const text of ["tools are not supported", "function calling unsupported", "tool use is not available", "不支持工具调用", "tools: invalid parameter"]) {
    assert.equal(matchesUnsupportedTools(text), true, text)
  }
})
test("LSM-U72: ollama 参数解析错误（E8）不得误判为能力缺失", () => {
  assert.equal(matchesUnsupportedTools("Value looks like object, but can not find closing } symbol"), false)
})
test("LSM-U73: 只有能力缺失动词但没有工具词，不得误判", () => {
  for (const text of ["invalid parameter: temperature", "model not found", "unsupported media type", ""]) {
    assert.equal(matchesUnsupportedTools(text), false, text)
  }
})
test("LSM-U74: 主进程固定特征码本身可被识别", () => {
  assert.equal(matchesUnsupportedTools(`{"error":{"message":"模型不支持原生工具调用","code":"${TOOLS_UNSUPPORTED_CODE}"}}`), true)
  assert.equal(TOOLS_UNSUPPORTED_CODE, "TOOLS_UNSUPPORTED")
})
