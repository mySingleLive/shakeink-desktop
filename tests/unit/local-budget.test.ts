import assert from "node:assert/strict"
import { test } from "node:test"
import { promptSafetyFactor, safeInputBudget, detectPromptTruncation, MIN_PROMPT_SAFETY_FACTOR } from "../../src/lib/ai/local-budget"

test("LSM-U56: 安全系数恒定 ≥ 1.4，校准只在实际 > 估算时收紧", () => {
  assert.equal(MIN_PROMPT_SAFETY_FACTOR, 1.4)
  assert.equal(promptSafetyFactor(), 1.4)
  assert.equal(promptSafetyFactor(1), 1.4)
  assert.equal(promptSafetyFactor(0.76), 1.4, "常态 calibration≈0.76 不得把余量取消")
  assert.equal(promptSafetyFactor(0.5), 1.4)
  assert.equal(promptSafetyFactor(2), 2.3)
  assert.equal(promptSafetyFactor(0), 1.4)
  assert.equal(promptSafetyFactor(Number.NaN), 1.4)
})

test("LSM-U57: safeInputBudget 逐档钉住 W", () => {
  assert.equal(safeInputBudget(32768, 0.76), 17554)
  assert.equal(safeInputBudget(16384, 0.76), 8777)
  assert.equal(safeInputBudget(16000, 0.76), 8571)
  assert.equal(safeInputBudget(8192, 0.76), 4388)
})

test("LSM-U60/U60b: 非本地模型恒不判定；本地但非 native 只走判据 1", () => {
  assert.equal(detectPromptTruncation({ estimate: 50000, calibration: 1, actual: 100, window: 100000, local: false }), false)
  // custom TEXT 探测失败：本地但非 native，判据 2 不参与
  assert.equal(detectPromptTruncation({ estimate: 20000, calibration: 1, actual: 9000, window: 16384, local: true, native: false }), true)
  assert.equal(detectPromptTruncation({ estimate: 20000, calibration: 1, actual: 9000, window: 16384, local: true, native: false }), true)
})

test("LSM-U61: 估算过小或无实际用量不判定", () => {
  assert.equal(detectPromptTruncation({ estimate: 512, calibration: 1, actual: 10, window: 8192, local: true, native: true }), false)
  assert.equal(detectPromptTruncation({ estimate: 5000, calibration: 1, actual: 0, window: 8192, local: true, native: true }), false)
})

test("LSM-U62/U63: 判据 1 阈值 0.5（native=false 时不叠加判据 2）", () => {
  const base = { calibration: 1, window: 32768, local: true, native: false }
  assert.equal(detectPromptTruncation({ ...base, estimate: 10000, actual: 4999 }), true, "低于一半判定截断")
  assert.equal(detectPromptTruncation({ ...base, estimate: 10000, actual: 5000 }), false, "恰好一半不判定")
  assert.equal(detectPromptTruncation({ ...base, estimate: 10000, actual: 5100 }), false, "高于一半不判定")
})

test("LSM-U64: E6 半窗悬崖（W=8192, actual=4098, expected=10200）", () => {
  assert.equal(detectPromptTruncation({ estimate: 10200, calibration: 1, actual: 4098, window: 8192, local: true, native: true }), true)
})

test("LSM-U65: 正常大提示不误报（W=32768, actual=17162, expected=20000）", () => {
  // 17162 落在 [14746, 18022] 带内，但 |20000−16384| = 3616 ≤ 4915，第三条件拦住
  assert.equal(detectPromptTruncation({ estimate: 20000, calibration: 1, actual: 17162, window: 32768, local: true, native: true }), false)
})

test("LSM-U66: 估算严重偏低但被裁到半窗（W=32768, actual=16386, expected=8000）", () => {
  assert.equal(detectPromptTruncation({ estimate: 8000, calibration: 1, actual: 16386, window: 32768, local: true, native: true }), true)
})

test("LSM-U67: 判据 2 在 native=false 时不参与", () => {
  // 同样数值在 native=true 时判为截断（半窗签名），native=false 时只按判据 1（16386 > 8000×0.5）不判
  assert.equal(detectPromptTruncation({ estimate: 8000, calibration: 1, actual: 16386, window: 32768, local: true, native: false }), false)
})
