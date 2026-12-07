import assert from "node:assert/strict"
import { test } from "node:test"
import { estimateTokens } from "../../src/lib/ai/context-budget"
import { fitChatNovelContext, fitNovelSections } from "../../src/lib/ai/context-fit"

const context = [
  "# 《测试》创作上下文",
  "【主题】",
  "- 书名：测试",
  "- 简介：简介内容",
  "【场景】",
  "### 青云宗",
  "- 描述：宗门描述",
  "【角色·主角】",
  "### 甲（男，18）",
  "- 简介：甲的简介",
  "### 乙（女，20）",
  "- 简介：乙的简介",
  "【设定·力量体系】",
  "### 灵力体系",
  `- 内容：${"很长".repeat(200)}`,
].join("\n")

test("LSM-U96: 全量放得下时原样返回", () => {
  const result = fitChatNovelContext(context, estimateTokens(context) + 10)
  assert.equal(result.value, context)
  assert.equal(result.truncated, false)
  assert.equal(result.fits, true)
})

test("LSM-U96b: 收缩顺序与确定性（标题/主题全文保留，其余降为名称清单）", () => {
  const first = fitChatNovelContext(context, 120)
  assert.equal(first.truncated, true)
  assert.equal(first.fits, true)
  assert.match(first.value, /# 《测试》创作上下文/)
  assert.match(first.value, /【主题】/)
  assert.match(first.value, /- 书名：测试/)
  assert.match(first.value, /条目：灵力体系/)
  assert.match(first.value, /内容已省略/)
  const second = fitChatNovelContext(context, 120)
  assert.equal(second.value, first.value, "同一输入必须逐字相同")
})

test("LSM-U96c: 降级档允许丢弃名称清单", () => {
  const degraded = fitChatNovelContext(context, 120, { allowDropNames: true })
  assert.equal(degraded.truncated, true)
  assert.equal(/条目：/.test(degraded.value), false, "降级档不保留名称清单")
  assert.match(degraded.value, /已省略/)
  assert.equal(degraded.fits, true)
})

test("LSM-U96d: 极小预算下只保留标题与主题，fits 允许为 false", () => {
  const tiny = fitChatNovelContext(context, 60, { allowDropNames: true })
  assert.equal(tiny.truncated, true)
  assert.match(tiny.value, /# 《测试》创作上下文/)
  assert.match(tiny.value, /【主题】/)
})

test("LSM-U97: 仍超限时 fits=false（由调用方抛可执行错误）", () => {
  const tiny = fitChatNovelContext(context, 1)
  assert.equal(tiny.fits, false)
})

const sections = {
  theme: "主题".repeat(50),
  settings: "设定".repeat(400),
  characters: "角色".repeat(400),
  tropes: "爽点",
  style: "文风",
  foreshadows: "伏笔".repeat(200),
}

test("LSM-U105: 收缩顺序 foreshadows → characters → settings；theme/style/tropes 不截断", () => {
  const result = fitNovelSections(sections, 300)
  assert.equal(result.truncated, true)
  assert.equal(result.value.theme, sections.theme)
  assert.equal(result.value.style, sections.style)
  assert.equal(result.value.tropes, sections.tropes)
  assert.match(result.value.foreshadows, /内容已省略/)
  assert.match(result.value.characters, /内容已省略/)
  assert.match(result.value.settings, /内容已省略/)
  assert.equal(result.fits, true)
})

test("LSM-U106: 固定部分本身就超预算时 fits=false", () => {
  const result = fitNovelSections(sections, 10)
  assert.equal(result.fits, false)
})

test("LSM-U105b: 放得下时不改任何内容", () => {
  const total = Object.values(sections).reduce((sum, value) => sum + estimateTokens(value), 0)
  const result = fitNovelSections(sections, total)
  assert.equal(result.truncated, false)
  assert.deepEqual(result.value, sections)
})
