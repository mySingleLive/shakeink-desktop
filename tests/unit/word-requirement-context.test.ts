import assert from "node:assert/strict"
import { test } from "node:test"
import { inferWordRequirement } from "../../src/lib/word-requirement"

const baseline = 3200
const outline = "本章4500–5500字"
const planned = { source: "outline", requirement: { kind: "range", min: 4500, max: 5500 }, compressionAuthorized: false }

test("the projected chapter range takes precedence over the repeated ceiling and section budgets", () => {
  const header = "本章字数范围：4500—5500 字（上限不可超过5500字）。"
  const projection = header + "\n\n## 离别（最多850字）\n他翻开《纸上三字》。"
  assert.deepEqual(inferWordRequirement("", header, baseline), planned)
  assert.deepEqual(inferWordRequirement("继续改进", projection, baseline), planned)
  assert.deepEqual(inferWordRequirement("改为4800字", projection, baseline), {
    source: "author", requirement: { kind: "target", target: 4800 }, compressionAuthorized: false,
  })
  assert.deepEqual(inferWordRequirement("", projection.replace("4500", "0"), baseline).requirement, {
    kind: "range", min: 1, max: 5500,
  })
})

test("a later narrative edit does not replace the last real author target", () => {
  assert.deepEqual(inferWordRequirement("先写4000字，改为5000字，再写他念错一字", outline, baseline), {
    source: "author", requirement: { kind: "target", target: 5000 }, compressionAuthorized: false,
  })
})

test("local targets do not override the chapter length or authorize chapter-wide compression", () => {
  for (const instruction of ["每章约5000字，开头百字内交代矛盾", "全章5000字中的前200字要抓人", "正文5000字，结尾压缩到100字"]) {
    assert.deepEqual(inferWordRequirement(instruction, outline, baseline), {
      source: "author", requirement: { kind: "target", target: 5000 }, compressionAuthorized: false,
    }, instruction)
  }
  assert.deepEqual(inferWordRequirement("正文4500至5500字，结尾改到300字", "", baseline), { ...planned, source: "author" })
})

test("a local target, minimum or range alone falls back to outline or baseline", () => {
  for (const instruction of ["前200字内", "后200字", "开场至少两百字", "结尾100至200字", "结尾1，000字"]) {
    assert.deepEqual(inferWordRequirement(instruction, outline, baseline), planned, instruction)
    assert.deepEqual(inferWordRequirement(instruction, "", baseline), {
      source: "baseline", requirement: { kind: "target", target: baseline }, compressionAuthorized: false,
    }, instruction)
  }
})

for (const [instruction, target, compressionAuthorized] of [
  ["全文压缩后3000字", 3000, true],
  ["本章修改后5000字", 5000, false],
  ["改写后4500字", 4500, false],
  ["正文5000字，压缩结尾到100字", 5000, false],
  ["全章5000字，前1,200字内揭示", 5000, false],
  ["全章5000字，结尾1，000字", 5000, false],
] as const) {
  test(`local scope respects result clauses and thousands separators: ${instruction}`, () => {
    assert.deepEqual(inferWordRequirement(instruction, outline, baseline), {
      source: "author", requirement: { kind: "target", target }, compressionAuthorized,
    })
  })
}

test("global instructions remain eligible after opening and ending constraints", () => {
  for (const [instruction, target] of [
    ["开头要快，全章约5000字", 5000],
    ["本章只写百字", 100],
    ["全文控制在百字内", 100],
    ["正文5000字，开头100字，改为全文4000字", 4000],
    ["开头100字全章4000字", 4000],
  ] as const) {
    assert.deepEqual(inferWordRequirement(instruction, outline, baseline), {
      source: "author", requirement: { kind: "target", target }, compressionAuthorized: false,
    }, instruction)
  }
})

test("a target immediately before an idiom is retained", () => {
  assert.deepEqual(inferWordRequirement("正文写5000字一字不差", outline, baseline), {
    source: "author", requirement: { kind: "target", target: 5000 }, compressionAuthorized: false,
  })
})

for (const sentence of ["他一字一字念完", "终于写下最后一字", "一字之差"]) {
  test(`narrative phrases do not replace the specified length: ${sentence}`, () => {
    assert.deepEqual(inferWordRequirement(sentence, outline, baseline), planned)
  })
}

test("titles and narrative phrases cannot displace an outline range", () => {
  for (const instruction of ["继续写《纸上三字》", "主角把台词改一字", "誓词只改动 1 字"]) {
    assert.deepEqual(inferWordRequirement(instruction, outline, baseline), planned, instruction)
  }
  assert.deepEqual(inferWordRequirement("继续", outline + "，咒文一字不差", baseline), planned)
  assert.deepEqual(inferWordRequirement("不要压缩到30字", outline, baseline), planned)
})

test("an edit to one character alone does not set a chapter length", () => {
  assert.deepEqual(inferWordRequirement("改动一字", "他写错一字", baseline), {
    source: "baseline", requirement: { kind: "target", target: baseline }, compressionAuthorized: false,
  })
})

test("explicit short targets, compression, ranges and minimum lengths retain their semantics", () => {
  for (const [instruction, requirement, compressionAuthorized] of [
    ["只写一字", { kind: "target", target: 1 }, false],
    ["压缩到30字", { kind: "target", target: 30 }, true],
    ["把《台词改一字》改为5000字", { kind: "target", target: 5000 }, false],
    ["改一字，改为一千至两千字", { kind: "range", min: 1000, max: 2000 }, false],
    ["不少于1000字，一字不漏", { kind: "minimum", min: 1000 }, false],
  ] as const) {
    assert.deepEqual(inferWordRequirement(instruction, outline, baseline), {
      source: "author", requirement, compressionAuthorized,
    }, instruction)
  }
})
