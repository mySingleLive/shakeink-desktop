import test from "node:test"
import assert from "node:assert/strict"
import { composeWizardDraft } from "../../src/lib/creation-wizard/compose"
import {
  DEFAULT_FILTERS,
  WIZARD_CATEGORIES,
  isTemplateVisible,
  onChannelChange,
  onGenreChange,
  pruneInvisiblePicks,
  visibleTemplates,
  type WizardFilters,
  type WizardPicks,
} from "../../src/lib/creation-wizard/filter"
import { freshWizardFilters } from "../../src/lib/creation-wizard/presets"
import { composePositionBlock, positionForCreation, positionFromDraft, positionFromFilters } from "../../src/lib/creation-wizard/position"
import { emptyCustomTags, type CustomTags } from "../../src/lib/creation-wizard/custom-tags"
import { WIZARD_TEMPLATES } from "../../src/lib/creation-wizard/templates"

const none = { theme: null, world: null, character: null, plot: null }
const block = (...lines: string[]) => ["我想创作一部新小说，请带我一步步完成它。", "", "我的作品定位：", ...lines].join("\n")
const custom = (value: Partial<CustomTags> = {}): CustomTags => ({ ...emptyCustomTags(), ...value })
const withTags = (f: WizardFilters, tags: Partial<WizardFilters["tags"]>): WizardFilters => ({ ...f, tags: { ...f.tags, ...tags } })
const visibleIds = (f: WizardFilters) => WIZARD_CATEGORIES.flatMap(cat => visibleTemplates(cat, f).map(t => t.id))
const base: WizardFilters = {
  channel: "不限",
  length: "不限",
  genre: "全部",
  tags: { sub: new Set(), bg: new Set(), style: new Set(), flow: new Set() },
}

test("CT-FLT-01 自定义题材不参与题材过滤", () => {
  const expected = visibleIds(base)
  assert.ok(expected.length > 0)
  const f: WizardFilters = { ...base, genre: "赛博修仙", custom: custom({ genres: ["赛博修仙"] }) }
  assert.deepEqual(visibleIds(f), expected)
})

test("CT-FLT-02 各组自定义标签不参与过滤", () => {
  const expected = visibleIds(base)
  const f: WizardFilters = {
    ...base,
    custom: custom({ bg: ["废土"], style: ["赛博"], flow: ["第四天灾"] }),
    tags: { sub: new Set(), bg: new Set(["废土"]), style: new Set(["赛博"]), flow: new Set(["第四天灾"]) },
  }
  assert.deepEqual(visibleIds(f), expected)
})

test("CT-FLT-03 自定义题材 + 自定义子类不参与过滤", () => {
  const expected = visibleIds(base)
  const f: WizardFilters = {
    ...base,
    genre: "赛博修仙",
    custom: custom({ genres: ["赛博修仙"], sub: { "赛博修仙": ["机甲修真"] } }),
    tags: { sub: new Set(["机甲修真"]), bg: new Set(), style: new Set(), flow: new Set() },
  }
  assert.deepEqual(visibleIds(f), expected)
})

test("CT-FLT-04 内置条件之上叠加自定义值不改变结果", () => {
  const builtIn: WizardFilters = {
    ...base,
    channel: "男频",
    genre: "仙侠",
    tags: { sub: new Set(["古典仙侠"]), bg: new Set(["修仙界"]), style: new Set(["热血"]), flow: new Set() },
  }
  const expected = visibleIds(builtIn)
  const overlaid: WizardFilters = {
    ...builtIn,
    custom: custom({ genres: ["赛博修仙"], sub: { "仙侠": ["自定义子类"] }, bg: ["废土"], style: ["赛博"], flow: ["第四天灾"] }),
    tags: { sub: new Set(["古典仙侠", "自定义子类"]), bg: new Set(["修仙界", "废土"]), style: new Set(["热血", "赛博"]), flow: new Set(["第四天灾"]) },
  }
  assert.deepEqual(visibleIds(overlaid), expected)
})

test("CT-FLT-05 频道切换：内置按现状处理，自定义保留", () => {
  const builtIn: WizardFilters = {
    ...base,
    channel: "男频",
    genre: "玄幻",
    custom: custom({ sub: { "玄幻": ["自定义子类"] } }),
    tags: { sub: new Set(["东方玄幻", "自定义子类"]), bg: new Set(), style: new Set(["热血"]), flow: new Set() },
  }
  const next = onChannelChange(builtIn, "女频")
  assert.equal(next.genre, "全部", "不在新频道词表的内置题材复位")
  assert.equal(next.tags.sub.size, 0, "题材失效时子类整体清空（含自定义子类）")
  assert.equal(next.tags.style.size, 0, "不在新频道词表的内置风格被裁掉")

  const withCustom: WizardFilters = {
    ...base,
    channel: "男频",
    genre: "赛博修仙",
    custom: custom({ genres: ["赛博修仙"], style: ["冷幽默"] }),
    tags: { sub: new Set(), bg: new Set(), style: new Set(["热血", "冷幽默"]), flow: new Set() },
  }
  const kept = onChannelChange(withCustom, "女频")
  assert.equal(kept.genre, "赛博修仙", "自定义题材对所有频道有效")
  assert.deepEqual([...kept.tags.style], ["冷幽默"], "自定义风格不被新频道词表裁剪")
})

test("CT-FLT-06 切换题材清空已选子类（含自定义子类）", () => {
  const f: WizardFilters = {
    ...base,
    genre: "赛博修仙",
    custom: custom({ genres: ["赛博修仙"], sub: { "赛博修仙": ["机甲修真"] } }),
    tags: { sub: new Set(["机甲修真"]), bg: new Set(), style: new Set(), flow: new Set() },
  }
  const next = onGenreChange(f, "仙侠")
  assert.equal(next.genre, "仙侠")
  assert.equal(next.tags.sub.size, 0)
})

test("CT-FLT-07 自定义题材下已选模板不被清空", () => {
  const picks = Object.fromEntries(
    WIZARD_CATEGORIES.map(cat => [cat, visibleTemplates(cat, DEFAULT_FILTERS).find(t => t.genres.length > 0)!.id]),
  ) as WizardPicks
  const withCustom: WizardFilters = { ...base, genre: "赛博修仙", custom: custom({ genres: ["赛博修仙"] }) }
  assert.deepEqual(pruneInvisiblePicks(picks, withCustom), picks)
  const withoutCustom: WizardFilters = { ...base, genre: "赛博修仙" }
  assert.deepEqual(pruneInvisiblePicks(picks, withoutCustom), { theme: "blank", world: "blank", character: "blank", plot: "blank" }, "未登记为自定义题材时按内置规则裁剪")
})

test("CT-FLT-08 freshWizardFilters 透传 custom", () => {
  const tags = custom({ genres: ["赛博修仙"] })
  const f = freshWizardFilters(undefined, tags)
  assert.deepEqual(f.custom, tags)
  assert.equal(f.genre, "全部")
})

test("CT-FLT-09 不传 custom 时形状与改动前一致", () => {
  const f = freshWizardFilters()
  assert.deepEqual(f, DEFAULT_FILTERS)
  assert.equal(Object.hasOwn(f, "custom"), false)
})

test("CT-POS-01 已知自定义题材不记 pending.genre（两个入口）", () => {
  const draft = block("・频道：男频", "・篇幅：长篇", "・题材：赛博修仙")
  const known = { genres: ["赛博修仙"] }
  const parsed = positionFromDraft(draft, known)
  assert.equal(parsed.genre, "赛博修仙")
  assert.equal(parsed.pending, undefined)
  const created = positionForCreation(draft, true, known)
  assert.equal(created?.genre, "赛博修仙")
  assert.equal(created?.pending, undefined)
})

test("CT-POS-02 不传 known 时内置题材不产生 pending", () => {
  const draft = block("・频道：男频", "・篇幅：长篇", "・题材：玄幻")
  const parsed = positionFromDraft(draft)
  assert.equal(parsed.genre, "玄幻")
  assert.equal(parsed.pending, undefined)
})

test("CT-POS-03 known 为每次调用新建集合，不污染模块常量", () => {
  const draft = block("・频道：男频", "・篇幅：长篇", "・题材：赛博修仙")
  assert.equal(positionFromDraft(draft, { genres: ["赛博修仙"] }).pending, undefined)
  assert.deepEqual(positionFromDraft(draft).pending?.map(p => p.field), ["genre"], "不传 known 时仍按内置词表判定")
  assert.deepEqual(positionFromDraft(draft, { genres: ["其他题材"] }).pending?.map(p => p.field), ["genre"])
  assert.equal(positionFromDraft(draft, { genres: ["赛博修仙"] }).pending, undefined, "第三次调用仍不受前两次影响")
})

test("CT-POS-04 自定义标签仍作为自由标签进入定位", () => {
  const parsed = positionFromDraft(block("・频道：男频", "・篇幅：长篇", "・题材：玄幻", "・题材子类：机甲修真", "・背景：废土"))
  assert.deepEqual(parsed.tags, ["机甲修真", "废土"])
})

test("CT-POS-05 定位段写出自定义题材与子类", () => {
  const f: WizardFilters = {
    ...base,
    genre: "赛博修仙",
    tags: { sub: new Set(["机甲修真"]), bg: new Set(), style: new Set(), flow: new Set() },
  }
  const text = composePositionBlock(f)
  assert.ok(text.includes("・题材：赛博修仙"))
  assert.ok(text.includes("・题材子类：机甲修真"))
})

test("CT-REG-01 向导草稿与定位四列不变", () => {
  const draft = composeWizardDraft(DEFAULT_FILTERS, none)
  assert.equal(draft.split("\n")[0], "我想创作一部新小说，请带我一步步完成它。")
  assert.ok(draft.includes("我的作品定位："))
  assert.deepEqual(positionFromFilters(DEFAULT_FILTERS), { channel: "不限", genre: "全部", length: "", tags: [] })
})

test("CT-REG-02 纯内置输入的联动与筛选行为不变", () => {
  const f: WizardFilters = {
    ...base,
    channel: "男频",
    genre: "玄幻",
    tags: { sub: new Set(["东方玄幻"]), bg: new Set(), style: new Set(["热血"]), flow: new Set() },
  }
  const switched = onChannelChange(f, "女频")
  assert.equal(switched.genre, "全部")
  assert.equal(switched.tags.sub.size, 0)
  assert.equal(switched.tags.style.size, 0)
  const genreSwitched = onGenreChange(f, "仙侠")
  assert.equal(genreSwitched.genre, "仙侠")
  assert.equal(genreSwitched.tags.sub.size, 0)
  const sample = WIZARD_TEMPLATES.find(t => t.genres.includes("玄幻") && t.channels.includes("男频"))!
  assert.equal(isTemplateVisible(sample, f), true)
  assert.equal(isTemplateVisible(sample, withTags({ ...f, genre: "仙侠" }, {})), false)
})