import test from "node:test"
import assert from "node:assert/strict"
import { composeWizardDraft } from "../../src/lib/creation-wizard/compose"
import { DEFAULT_FILTERS, type WizardFilters } from "../../src/lib/creation-wizard/filter"
import { normalizeLength, novelPositionSchema, positionForCreation, positionFromDraft } from "../../src/lib/creation-wizard/position"
import { renderPositionPendingNotice, renderTheme } from "../../src/lib/ai/context"
import { requestHash } from "../../src/lib/services/content-commit"

const none = { theme: null, world: null, character: null, plot: null }
const xianxia: WizardFilters = { ...DEFAULT_FILTERS, channel: "男频", length: "长篇", genre: "仙侠", tags: { sub: new Set(["古典仙侠"]), bg: new Set(["修仙界"]), style: new Set(["热血"]), flow: new Set(["升级流", "重生"]) } }
const block = (...lines: string[]) => ["我想创作一部新小说，请带我一步步完成它。", "", "我的作品定位：", ...lines].join("\n")
const parse = (...lines: string[]) => positionFromDraft(block(...lines))
const pendingFields = (draft: string) => (positionFromDraft(draft).pending ?? []).map(p => p.field)

test("CPF-01 unchanged wizard drafts parse exactly as before and keep the request hash", () => {
  const plain = positionFromDraft(composeWizardDraft(DEFAULT_FILTERS, none))
  assert.deepEqual(plain, { channel: "不限", genre: "全部", length: "", tags: [] })
  const full = positionFromDraft(composeWizardDraft(xianxia, none))
  assert.deepEqual(full, { channel: "男频", genre: "仙侠", length: "长篇", tags: ["古典仙侠", "修仙界", "热血", "升级流", "重生"] })
  assert.equal(Object.hasOwn(full, "pending"), false)
  assert.equal(requestHash({ title: "书", position: full }), requestHash({ title: "书", position: { channel: "男频", genre: "仙侠", length: "长篇", tags: ["古典仙侠", "修仙界", "热血", "升级流", "重生"] } }))
  assert.equal(requestHash(positionFromDraft(composeWizardDraft(xianxia, none))), requestHash(full))
  for (const length of ["微型", "短篇", "中篇", "长篇"]) {
    const p = positionFromDraft(composeWizardDraft({ ...xianxia, length }, none))
    assert.equal(p.length, length, length); assert.equal(Object.hasOwn(p, "pending"), false, length)
  }
})

test("CPF-02 inputs that used to block sending now parse without throwing", () => {
  const drafts = [
    block("・频道：全频", "・篇幅：长篇", "・题材：玄幻"),
    block("・频道：男频", "・篇幅：长篇", "・题材：赛博修仙"),
    block("・频道：男频", "・篇幅：100万字", "・题材：玄幻"),
    block("・频道：男频", "・篇幅：长篇", "・题材：玄幻", "・情节：升级流", "", "正文", "・情节：xx"),
    block("・频道：男频", "・篇幅：长篇", "・题材：玄幻", "・风格：甜宠"),
    block("・频道：男频", "・篇幅：长篇", "・题材：玄幻", "・题材子类：科技修仙"),
    block("・频道：男频", "・频道：女频", "・篇幅：", "・题材：玄幻"),
    block("・频道：男频", "随手写的一句话", "・题材：玄幻"),
    "我想写小说\n・篇幅：随便",
    block(...Array.from({ length: 30 }, (_, i) => `・情节：自定义情节${i}`)),
    block("・频道：男频", "・篇幅：长篇", "・题材：玄幻", `・情节：${"很长".repeat(40)}`),
  ]
  for (const draft of drafts) {
    const position = positionFromDraft(draft)
    assert.equal(novelPositionSchema.safeParse(position).success, true, draft)
  }
})

test("CPF-03 known out-of-group tags and free tags are kept as author tags", () => {
  assert.deepEqual(parse("・频道：男频", "・篇幅：长篇", "・题材：玄幻", "・题材子类：科技修仙", "・风格：甜宠", "・情节：我自己写的情节").tags, ["科技修仙", "甜宠", "我自己写的情节"])
})

test("CPF-04 length normalization maps categories, word counts and ranges", () => {
  const cases: [string, string | null][] = [
    ["不限", ""], ["长篇", "长篇"], ["长篇（30 万字以上）", "长篇"], ["长篇（100万字）", "长篇"], ["超长篇", "长篇"], ["中篇小说", "中篇"],
    ["100万字", "长篇"], ["一百万字", "长篇"], ["大概 50w", "长篇"], ["30万字", "长篇"], ["29万字", "中篇"], ["二十万", "中篇"], ["5万字", "短篇"],
    ["3万", "短篇"], ["8000字", "微型"], ["一万字", "微型"], ["5k字", "微型"], ["20-40万字", null], ["10-20万", "中篇"],
    ["短篇（100万字）", null], ["微型（1 万字以内）", "微型"], ["短篇（1-5 万字）", "短篇"], ["中篇（5-30 万字）", "中篇"],
    ["一百多万字", "长篇"], ["每章3000字", null], ["不超过10万字", null], ["一万二千字", "短篇"], ["非长篇", null], ["不要长篇", null],
    ["中短篇", null], ["中长篇", null], ["30 万字以上", null], ["长篇，100 万字左右", "长篇"], ["1万2千字", null], ["二十多万字", "中篇"], ["十几万字", "中篇"], ["几十万字", null], ["中篇（20万字）", "中篇"], ["随便", null], ["看情况", null], ["100", null], ["", null],
  ]
  for (const [raw, expected] of cases) assert.equal(normalizeLength(raw), expected, raw)
})

test("CPF-05 unrecognized length is stored empty and recorded with the author's words", () => {
  const p = parse("・频道：男频", "・篇幅：随便写，看情况", "・题材：玄幻")
  assert.equal(p.length, "")
  assert.deepEqual(p.pending, [{ field: "length", raw: "随便写，看情况" }])
  assert.equal(parse("・频道：男频", "・篇幅：一百万字左右", "・题材：玄幻").length, "长篇")
})

test("CPF-06 channel synonyms normalize; unknown channel stays open as 不限", () => {
  assert.equal(parse("・频道：男生", "・篇幅：长篇", "・题材：玄幻").channel, "男频")
  assert.equal(parse("・频道：女性向", "・篇幅：长篇", "・题材：玄幻").channel, "女频")
  assert.equal(parse("・频道：都可以", "・篇幅：长篇", "・题材：玄幻").pending, undefined)
  const p = parse("・频道：全频", "・篇幅：长篇", "・题材：玄幻")
  assert.equal(p.channel, "不限"); assert.deepEqual(p.pending, [{ field: "channel", raw: "全频" }])
})

test("CPF-07 genre outside the candidates is kept as typed and recorded as pending", () => {
  const p = parse("・频道：女频", "・篇幅：长篇", "・题材：赛博修仙")
  assert.equal(p.genre, "赛博修仙"); assert.deepEqual(p.pending, [{ field: "genre", raw: "赛博修仙" }])
  assert.equal(parse("・频道：女频", "・篇幅：长篇", "・题材：玄幻").genre, "玄幻", "male-channel genre under 女频 is accepted")
  assert.equal(parse("・频道：女频", "・篇幅：长篇", "・题材：玄幻").pending, undefined)
  const long = parse("・频道：男频", "・篇幅：长篇", `・题材：${"题".repeat(60)}`)
  assert.equal(long.genre, "全部"); assert.equal(long.pending?.[0].field, "genre"); assert.equal(long.pending?.[0].raw.length, 60)
})

test("CPF-08 missing fields, bulletless lines, blank lines and edited headers stay open", () => {
  assert.deepEqual(pendingFields(block("・频道：男频", "・题材：玄幻")), ["length"])
  assert.deepEqual(parse("频道：男频", "篇幅：一百多万字", "题材：玄幻"), { channel: "男频", genre: "玄幻", length: "长篇", tags: [] })
  assert.deepEqual(parse("・频道：男频", "", "・篇幅：长篇", "", "・题材：玄幻"), { channel: "男频", genre: "玄幻", length: "长篇", tags: [] })
  assert.equal(positionFromDraft("作品定位：\n・频道：女频\n・篇幅：短篇\n・题材：纯爱").channel, "女频")
  const inline = positionFromDraft("我想写小说\n\n我的作品定位：男频、长篇、玄幻")
  assert.deepEqual(inline.pending?.map(p => [p.field, p.raw]), [["channel", "男频、长篇、玄幻"], ["length", "男频、长篇、玄幻"], ["genre", "男频、长篇、玄幻"]])
  const removed = positionFromDraft("我想创作一部新小说，请带我一步步完成它。\n\n帮我写个修仙故事")
  assert.deepEqual(removed.pending?.map(p => p.field), ["channel", "length", "genre"])
})

test("CPF-08b markdown headers, numbered lists and field notes are recognized", () => {
  assert.deepEqual(positionFromDraft("## 作品定位\n1. 频道：女频\n2. 篇幅（字数）：短篇\n3. 题材：纯爱"), { channel: "女频", genre: "纯爱", length: "短篇", tags: [] })
  assert.deepEqual(positionFromDraft("**我的作品定位：**\n- **频道**：男频\n- 篇幅：长篇\n- 题材：玄幻"), { channel: "男频", genre: "玄幻", length: "长篇", tags: [] })
})

test("CPF-09 fields outside the position block are template text; duplicates keep the first value", () => {
  const p = parse("・频道：男频", "・篇幅：长篇", "・题材：玄幻", "・情节：升级流", "", "模板正文", "・情节：xx", "・篇幅：短篇")
  assert.equal(p.length, "长篇"); assert.deepEqual(p.tags, ["升级流"])
  const d = parse("・频道：男频", "・频道：女频", "・篇幅：长篇", "・题材：玄幻", "・情节：升级流", "・情节：重生")
  assert.equal(d.channel, "男频"); assert.deepEqual(d.tags, ["升级流", "重生"])
})

test("CPF-09b aliases, separators and channel notes", () => {
  const p = parse("・频道：男频（男性向）", "・篇幅：长篇", "・题材：玄幻", "・子类：东方玄幻", "・情节：升级流/重生", "・背景：异世界")
  assert.equal(p.channel, "男频"); assert.deepEqual(p.tags, ["东方玄幻", "异世界", "升级流", "重生"], "group order sub→bg→style→flow")
  assert.ok((parse(`・频道：${"全".repeat(300)}`, "・篇幅：长篇", "・题材：玄幻").pending?.[0].raw.length ?? 0) === 200)
})

test("CPF-10 tags beyond limits are recorded as pending instead of rejected", () => {
  const many = parse("・频道：男频", "・篇幅：长篇", "・题材：玄幻", `・情节：${Array.from({ length: 25 }, (_, i) => `情节${i}`).join("、")}`)
  assert.equal(many.tags.length, 20); assert.equal(many.pending?.[0].field, "tags")
  const long = parse("・频道：男频", "・篇幅：长篇", "・题材：玄幻", `・情节：升级流、${"长".repeat(31)}`)
  assert.deepEqual(long.tags, ["升级流"]); assert.equal(long.pending?.[0].field, "tags")
  assert.ok((long.pending?.[0].raw.length ?? 0) <= 200)
})

test("CPF-11 pending order is fixed and parsing is deterministic", () => {
  const draft = block("・频道：全频", "・篇幅：随便", "・题材：赛博修仙")
  assert.deepEqual(pendingFields(draft), ["channel", "length", "genre"])
  assert.equal(requestHash(positionFromDraft(draft)), requestHash(positionFromDraft(draft)))
})

test("CPF-12 non-wizard drafts only carry a position when a header exists (same header rule)", () => {
  assert.equal(positionForCreation("帮我写本书", false), undefined)
  assert.equal(positionForCreation("我的作品定位：\n・频道：男频\n・篇幅：长篇\n・题材：玄幻", false)?.channel, "男频")
  assert.equal(positionForCreation("作品定位：\n・频道：男频\n・篇幅：长篇\n・题材：玄幻", false), undefined, "non-wizard chats only honour the wizard header")
  assert.equal(positionForCreation("帮我写本书", true)?.pending?.length, 3)
  assert.equal(positionForCreation("作品定位很重要，帮我想想\n・频道：男频", false), undefined, "ordinary sentence is not a header")
})

test("CPF-13 server schema keeps channel and length closed and validates pending shape", () => {
  const ok = { channel: "不限", genre: "赛博修仙", length: "", tags: ["自定义"], pending: [{ field: "genre", raw: "赛博修仙" }] }
  assert.equal(novelPositionSchema.safeParse(ok).success, true)
  assert.equal(novelPositionSchema.safeParse({ ...ok, channel: "男频", genre: "纯爱" }).success, true, "no cross-channel genre check")
  for (const bad of [{ ...ok, channel: "全频" }, { ...ok, length: "100万字" }, { ...ok, genre: "" }, { ...ok, genre: "题".repeat(51) },
    { ...ok, tags: Array.from({ length: 21 }, (_, i) => `t${i}`) }, { ...ok, tags: ["长".repeat(31)] },
    { ...ok, pending: [{ field: "theme", raw: "" }] }, { ...ok, pending: [{ field: "genre", raw: "x" }, { field: "genre", raw: "y" }] },
    { ...ok, pending: [{ field: "genre", raw: "x".repeat(201) }] }]) assert.equal(novelPositionSchema.safeParse(bad).success, false, JSON.stringify(bad).slice(0, 80))
})

const theme = (authorPosition: unknown, over: Record<string, unknown> = {}) => ({ id: "t", novelId: "n", title: "书", synopsis: "", referenceCases: "", channel: "不限", genre: "赛博修仙", length: "", tags: [], sellingPoints: "", targetAudience: "", version: 1, createdAt: new Date(), updatedAt: new Date(), authorPosition, ...over }) as never

test("CPF-14 renderTheme shows pending facts without tool instructions", () => {
  const text = renderTheme(theme({ channel: "不限", genre: "赛博修仙", length: "", tags: [], pending: [{ field: "length", raw: "随便" }, { field: "genre", raw: "赛博修仙" }] }))
  assert.match(text, /篇幅：待确认（作者原文「随便」）/); assert.match(text, /题材：赛博修仙（待确认）/)
  assert.match(text, /除待确认项外/); assert.doesNotMatch(text, /askUserQuestion|confirmPending/)
  const locked = renderTheme(theme({ channel: "男频", genre: "玄幻", length: "长篇", tags: [] }, { channel: "男频", genre: "玄幻", length: "长篇" }))
  assert.match(locked, /篇幅：长篇/); assert.doesNotMatch(locked, /待确认/)
})

test("CPF-15 chat notice tells the model to analyze first and ask with fixed length options", () => {
  assert.equal(renderPositionPendingNotice(null), ""); assert.equal(renderPositionPendingNotice({ channel: "男频", genre: "玄幻", length: "长篇", tags: [] }), "")
  const text = renderPositionPendingNotice({ channel: "不限", genre: "全部", length: "", tags: [], pending: [{ field: "channel", raw: "全频" }, { field: "length", raw: "随便" }, { field: "genre", raw: "" }] })
  for (const piece of ["作者定位待确认", "频道（作者原文「全频」）", "篇幅（作者原文「随便」）", "题材（作者未填写）", "confirmPending", "askUserQuestion", "无法确认篇幅",
    "微型（1 万字以内）", "短篇（1-5 万字）", "中篇（5-30 万字）", "长篇（30 万字以上）", "不限"]) assert.ok(text.includes(piece), piece)
})

test("CPF-16 upsertTheme tool schema carries confirmPending; message limit constant is shared", async () => {
  const { upsertThemeToolInput } = await import("../../src/lib/ai/tools")
  const parsed = upsertThemeToolInput.parse({ title: "书", synopsis: "", referenceCases: "", channel: "男频", genre: "玄幻", length: "中篇", tags: [], sellingPoints: "", targetAudience: "", confirmPending: ["length"] })
  assert.deepEqual(parsed.confirmPending, ["length"])
  const { CHAT_MESSAGE_MAX, chatRequestSchema } = await import("../../src/lib/chat-protocol")
  assert.equal(CHAT_MESSAGE_MAX, 4000)
  assert.equal(chatRequestSchema.safeParse({ clientRequestId: "request-1", message: "字".repeat(4000) }).success, true)
  assert.equal(chatRequestSchema.safeParse({ clientRequestId: "request-1", message: "字".repeat(4001) }).success, false)
})
