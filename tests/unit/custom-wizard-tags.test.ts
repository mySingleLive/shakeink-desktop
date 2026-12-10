import test from "node:test"
import assert from "node:assert/strict"
import {
  CUSTOM_TAG_LIMITS,
  addCustomTag,
  customTagError,
  customTagsFor,
  customTagsSchema,
  emptyCustomTags,
  normalizeCustomTags,
  removeCustomTag,
  type CustomTags,
} from "../../src/lib/creation-wizard/custom-tags"

const builtins = {
  genre: ["全部", "玄幻", "仙侠"],
  sub: ["古典仙侠", "东方玄幻"],
  bg: ["现代", "古代"],
  style: ["热血", "甜宠"],
  flow: ["升级流", "重生"],
} as const

const add = (custom: CustomTags, group: "genre" | "sub" | "bg" | "style" | "flow", name: string, genre?: string) =>
  addCustomTag(custom, group, name, genre)

test("CT-01 空集合与按组读取", () => {
  const empty = emptyCustomTags()
  assert.deepEqual(empty, { genres: [], sub: {}, bg: [], style: [], flow: [] })
  assert.deepEqual(customTagsFor(empty, "genre"), [])
  assert.deepEqual(customTagsFor(empty, "sub", "仙侠"), [])
  assert.deepEqual(customTagsFor(empty, "sub"), [])
  assert.deepEqual(customTagsFor(empty, "bg"), [])
})

test("CT-02 四组各添加一个并保持添加顺序", () => {
  let custom = emptyCustomTags()
  custom = add(custom, "genre", "赛博修仙")
  custom = add(custom, "bg", "废土")
  custom = add(custom, "style", "赛博")
  custom = add(custom, "flow", "第四天灾")
  assert.deepEqual(custom.genres, ["赛博修仙"])
  assert.deepEqual(custom.bg, ["废土"])
  assert.deepEqual(custom.style, ["赛博"])
  assert.deepEqual(custom.flow, ["第四天灾"])
  custom = add(custom, "bg", "蒸汽朋克")
  assert.deepEqual(custom.bg, ["废土", "蒸汽朋克"])
})

test("CT-03 子类按题材归属，同名子类互不冲突", () => {
  let custom = emptyCustomTags()
  custom = add(custom, "sub", "机甲修真", "赛博修仙")
  custom = add(custom, "sub", "数据飞升", "赛博修仙")
  custom = add(custom, "sub", "机甲修真", "星际修仙")
  assert.deepEqual(customTagsFor(custom, "sub", "赛博修仙"), ["机甲修真", "数据飞升"])
  assert.deepEqual(customTagsFor(custom, "sub", "星际修仙"), ["机甲修真"])
  assert.deepEqual(customTagsFor(custom, "sub", "仙侠"), [])
})

test("CT-14 内置题材下也能添加自定义子类", () => {
  const custom = add(emptyCustomTags(), "sub", "自定义仙侠子类", "仙侠")
  assert.deepEqual(customTagsFor(custom, "sub", "仙侠"), ["自定义仙侠子类"])
  assert.deepEqual(customTagsFor(custom, "sub", "玄幻"), [])
  assert.deepEqual(customTagsFor(custom, "sub", "赛博修仙"), [])
})

test("CT-04 空值与纯空白被拒", () => {
  const custom = emptyCustomTags()
  assert.equal(customTagError({ group: "bg", name: "", custom, builtins: builtins.bg }), "请输入标签名称")
  assert.equal(customTagError({ group: "bg", name: "   ", custom, builtins: builtins.bg }), "请输入标签名称")
  assert.deepEqual(add(custom, "bg", "   "), custom)
})

test("CT-05 长度边界：题材 50/51，标签 30/31", () => {
  const custom = emptyCustomTags()
  const fifty = "字".repeat(50)
  const fiftyOne = "字".repeat(51)
  const thirty = "字".repeat(30)
  const thirtyOne = "字".repeat(31)
  assert.equal(customTagError({ group: "genre", name: fifty, custom, builtins: builtins.genre }), null)
  assert.equal(customTagError({ group: "genre", name: fiftyOne, custom, builtins: builtins.genre }), `最多 ${CUSTOM_TAG_LIMITS.genre} 字`)
  assert.equal(customTagError({ group: "bg", name: thirty, custom, builtins: builtins.bg }), null)
  assert.equal(customTagError({ group: "flow", name: thirtyOne, custom, builtins: builtins.flow }), `最多 ${CUSTOM_TAG_LIMITS.tag} 字`)
})

test("CT-06 与内置重名被拒", () => {
  const custom = emptyCustomTags()
  assert.equal(customTagError({ group: "bg", name: "现代", custom, builtins: builtins.bg }), "已存在同名标签")
  assert.equal(customTagError({ group: "genre", name: "仙侠", custom, builtins: builtins.genre }), "已存在同名标签")
  assert.equal(customTagError({ group: "sub", name: "古典仙侠", custom, builtins: builtins.sub, genre: "仙侠" }), "已存在同名标签")
})

test("CT-07 与已有自定义重名被拒", () => {
  const custom = add(emptyCustomTags(), "bg", "废土")
  assert.equal(customTagError({ group: "bg", name: "废土", custom, builtins: builtins.bg }), "已存在同名标签")
  const withSub = add(custom, "sub", "机甲修真", "赛博修仙")
  assert.equal(customTagError({ group: "sub", name: "机甲修真", custom: withSub, builtins: [], genre: "赛博修仙" }), "已存在同名标签")
  assert.equal(customTagError({ group: "sub", name: "机甲修真", custom: withSub, builtins: [], genre: "其他题材" }), null)
})

test("CT-08 题材保留名被拒", () => {
  const custom = emptyCustomTags()
  assert.equal(customTagError({ group: "genre", name: "全部", custom, builtins: [] }), "「全部」「不限」为保留选项")
  assert.equal(customTagError({ group: "genre", name: "不限", custom, builtins: [] }), "「全部」「不限」为保留选项")
})

test("CT-09 每类上限 100", () => {
  let custom = emptyCustomTags()
  for (let i = 0; i < CUSTOM_TAG_LIMITS.perGroup; i++) custom = add(custom, "bg", `自定义背景${i}`)
  assert.equal(custom.bg.length, CUSTOM_TAG_LIMITS.perGroup)
  assert.equal(customTagError({ group: "bg", name: "第 101 个", custom, builtins: builtins.bg }), `每类最多添加 ${CUSTOM_TAG_LIMITS.perGroup} 个`)
  assert.deepEqual(add(custom, "bg", "第 101 个"), custom)
})

test("CT-10 删除题材连带删除其子类，其他题材不受影响", () => {
  let custom = emptyCustomTags()
  custom = add(custom, "genre", "赛博修仙")
  custom = add(custom, "sub", "机甲修真", "赛博修仙")
  custom = add(custom, "sub", "自定义仙侠子类", "仙侠")
  const next = removeCustomTag(custom, "genre", "赛博修仙")
  assert.deepEqual(next.genres, [])
  assert.deepEqual(customTagsFor(next, "sub", "赛博修仙"), [])
  assert.equal(Object.hasOwn(next.sub, "赛博修仙"), false)
  assert.deepEqual(customTagsFor(next, "sub", "仙侠"), ["自定义仙侠子类"])
})

test("CT-11 删除不存在的标签返回等价集合", () => {
  const custom = add(emptyCustomTags(), "bg", "废土")
  const next = removeCustomTag(custom, "bg", "不存在")
  assert.deepEqual(next, custom)
  assert.notEqual(next, custom)
  assert.deepEqual(removeCustomTag(custom, "sub", "不存在", "仙侠"), custom)
})

test("CT-12 normalizeCustomTags 清洗非法输入且不抛错", () => {
  const normalized = normalizeCustomTags({
    genres: ["赛博修仙", "赛博修仙", "", "   ", "字".repeat(60), 42],
    sub: { "赛博修仙": ["机甲修真", "机甲修真"], "": ["孤儿"], ["字".repeat(60)]: ["超长键"], "仙侠": "不是数组" },
    bg: ["废土"],
    style: "不是数组",
    flow: ["第四天灾"],
    unknown: ["未知键"],
  })
  assert.deepEqual(normalized.genres, ["赛博修仙"])
  assert.deepEqual(normalized.sub, { "赛博修仙": ["机甲修真"] })
  assert.deepEqual(normalized.bg, ["废土"])
  assert.deepEqual(normalized.style, [])
  assert.deepEqual(normalized.flow, ["第四天灾"])
  assert.deepEqual(normalizeCustomTags(null), emptyCustomTags())
  assert.deepEqual(normalizeCustomTags("字符串"), emptyCustomTags())
  assert.deepEqual(normalizeCustomTags(undefined), emptyCustomTags())
})

test("CT-13 customTagsSchema 边界与拒绝项", () => {
  const valid = { genres: ["赛博修仙"], sub: { "赛博修仙": ["机甲修真"] }, bg: ["废土"], style: [], flow: [] }
  assert.equal(customTagsSchema.safeParse(valid).success, true)
  assert.equal(customTagsSchema.safeParse(emptyCustomTags()).success, true)
  assert.equal(customTagsSchema.safeParse({ ...valid, unknown: [] }).success, false, "未知键必须被拒")
  assert.equal(customTagsSchema.safeParse({ ...valid, bg: ["字".repeat(31)] }).success, false, "超长标签必须被拒")
  assert.equal(customTagsSchema.safeParse({ ...valid, genres: ["字".repeat(51)] }).success, false, "超长题材必须被拒")
  const manyKeys: Record<string, string[]> = {}
  for (let i = 0; i <= CUSTOM_TAG_LIMITS.perGroup; i++) manyKeys[`题材${i}`] = ["子类"]
  assert.equal(customTagsSchema.safeParse({ ...valid, sub: manyKeys }).success, false, "sub 键超过上限必须被拒")
  assert.equal(customTagsSchema.safeParse({ ...valid, sub: { ["字".repeat(51)]: ["子类"] } }).success, false, "超长 sub 键必须被拒")
  assert.equal(customTagsSchema.safeParse({ ...valid, sub: { "": ["子类"] } }).success, false, "空 sub 键必须被拒")
})

test("CT-16 名称含定位段分隔符或换行被拒", () => {
  const custom = emptyCustomTags()
  for (const name of ["热血、暗黑", "热血,暗黑", "热血，暗暗", "热血/暗黑", "热血／暗黑", "热血\n暗黑"]) {
    assert.equal(customTagError({ group: "style", name, custom, builtins: builtins.style }), "标签名称不能包含 、 ， / 或换行", name)
  }
  assert.equal(customTagError({ group: "genre", name: "赛博、修仙", custom, builtins: builtins.genre }), "标签名称不能包含 、 ， / 或换行")
  assert.deepEqual(add(custom, "style", "热血、暗黑"), custom)
})

test("CT-17 原型链键名被拒", () => {
  const custom = emptyCustomTags()
  for (const name of ["__proto__", "constructor", "prototype"]) {
    assert.equal(customTagError({ group: "genre", name, custom, builtins: [] }), "该名称不可用", name)
  }
  assert.deepEqual(add(custom, "genre", "__proto__"), custom)
  assert.deepEqual(add(custom, "sub", "子类", "__proto__"), custom, "子类归属题材也不得是原型键")
  assert.deepEqual(normalizeCustomTags({ sub: { __proto__: ["子类"], 仙侠: ["正常"] } }).sub, { 仙侠: ["正常"] })
})

test("CT-18 addCustomTag 接受内置词表并拒绝与内置重名", () => {
  const custom = emptyCustomTags()
  assert.deepEqual(addCustomTag(custom, "genre", "现代言情", undefined, ["全部", "玄幻", "现代言情"]).genres, [])
  assert.deepEqual(addCustomTag(custom, "style", "甜宠", undefined, ["热血", "甜宠"]).style, [])
  assert.deepEqual(addCustomTag(custom, "genre", "赛博修仙", undefined, ["全部", "玄幻"]).genres, ["赛博修仙"])
})

test("CT-19 customTagsSchema 各字段带默认值", () => {
  assert.equal(customTagsSchema.safeParse({}).success, true)
  assert.deepEqual(customTagsSchema.parse({}), emptyCustomTags())
  assert.deepEqual(customTagsSchema.parse({ genres: ["赛博修仙"] }), { ...emptyCustomTags(), genres: ["赛博修仙"] })
})
test("CT-15 增删返回新对象且不修改入参", () => {
  const before = add(emptyCustomTags(), "bg", "废土")
  const snapshot = structuredClone(before)
  const added = add(before, "style", "赛博")
  assert.deepEqual(before, snapshot)
  assert.notEqual(added, before)
  const removed = removeCustomTag(added, "bg", "废土")
  assert.deepEqual(added, { genres: [], sub: {}, bg: ["废土"], style: ["赛博"], flow: [] })
  assert.notEqual(removed, added)
})