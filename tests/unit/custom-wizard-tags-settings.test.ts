import assert from "node:assert/strict"
import { test } from "node:test"
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { defaultState, settingsSchema, stateSchema } from "../../desktop/core/settings"
import { VersionedStore } from "../../desktop/core/versioned-store"
import { exportConfiguration, prepareConfigurationImport, resolveConfigurationImport, type ConfigurationSnapshot } from "../../desktop/core/configuration-transfer"
import { emptyCustomTags, type CustomTags } from "../../src/lib/creation-wizard/custom-tags"

const legacyState = () => {
  const state = structuredClone(defaultState)
  delete (state.settings as unknown as Record<string, unknown>).creationWizard
  return state
}
const current = (): ConfigurationSnapshot => ({ revision: 4, settings: structuredClone(defaultState.settings), models: [] })
const tags = (value: Partial<CustomTags>): CustomTags => ({ ...emptyCustomTags(), ...value })

test("CT-SET-01 旧 state.json 缺 creationWizard 仍可解析并补出空默认", () => {
  const state = legacyState()
  assert.equal(stateSchema.safeParse(state).success, true, "旧 state.json 必须继续通过，否则会被 quarantine 移走")
  const parsed = stateSchema.parse(state)
  assert.ok(Object.hasOwn(parsed.settings, "creationWizard"), "必须是自有键，不能只是可选")
  assert.deepEqual(parsed.settings.creationWizard.customTags, emptyCustomTags())
})

test("CT-SET-02 defaultState 含该分组且通过 stateSchema", () => {
  assert.deepEqual(defaultState.settings.creationWizard.customTags, emptyCustomTags())
  assert.equal(stateSchema.safeParse(structuredClone(defaultState)).success, true)
})

test("CT-SET-03 自定义标签写入后往返保留", () => {
  const state = structuredClone(defaultState)
  state.settings.creationWizard.customTags = tags({ genres: ["赛博修仙"], sub: { "赛博修仙": ["机甲修真"] }, bg: ["废土"], flow: ["第四天灾"] })
  const parsed = stateSchema.parse(JSON.parse(JSON.stringify(state)))
  assert.deepEqual(parsed.settings.creationWizard.customTags, state.settings.creationWizard.customTags)
})

test("CT-SET-04 非法自定义标签被 settingsSchema 拒绝", () => {
  const withUnknown = structuredClone(defaultState)
  ;(withUnknown.settings.creationWizard.customTags as unknown as Record<string, unknown>).unknown = []
  assert.equal(settingsSchema.safeParse(withUnknown.settings).success, false, "未知键必须被拒")
  const overlong = structuredClone(defaultState)
  overlong.settings.creationWizard.customTags = tags({ bg: ["字".repeat(31)] })
  assert.equal(settingsSchema.safeParse(overlong.settings).success, false, "超长标签必须被拒")
})

test("CT-SET-05 旧状态文件可读且不会被 quarantine 改名", async () => {
  const root = await mkdtemp(join(tmpdir(), "xuanxiang-628-"))
  const path = join(root, "state.json")
  try {
    await writeFile(path, JSON.stringify({ schemaVersion: 1, revision: 7, value: legacyState() }) + "\n", "utf8")
    const store = new VersionedStore(path, defaultState, stateSchema.parse)
    assert.equal(await store.quarantineInvalidStore(), false, "旧文件不得被判定为损坏")
    const snapshot = await store.read()
    assert.equal(snapshot.revision, 7)
    assert.deepEqual(snapshot.value.settings.creationWizard.customTags, emptyCustomTags())
    const files = await readdir(root)
    assert.deepEqual(files, ["state.json"], "不得出现 corrupt 改名文件")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("CT-SET-06 creationWizard 存在但 customTags 缺键时仍可解析", () => {
  const state = structuredClone(defaultState)
  ;(state.settings.creationWizard as unknown as Record<string, unknown>).customTags = { genres: ["赛博修仙"] }
  assert.equal(stateSchema.safeParse(state).success, true, "缺字段不得导致整份配置被 quarantine")
  assert.deepEqual(stateSchema.parse(state).settings.creationWizard.customTags, { ...emptyCustomTags(), genres: ["赛博修仙"] })
})
test("CT-CFG-01 导出成功且不含 creationWizard", () => {
  const state = current()
  state.settings.creationWizard.customTags = tags({ genres: ["赛博修仙"], sub: { "赛博修仙": ["机甲修真"] }, bg: ["废土"] })
  const text = exportConfiguration(state)
  const data = JSON.parse(text)
  assert.equal("creationWizard" in data.settings, false, "导出文件不得包含自定义标签分组")
  assert.equal(text.includes("赛博修仙"), false, "自定义标签不得进入导出文件")
})

test("CT-CFG-02 旧版本导出文件仍可导入", () => {
  const state = current()
  const legacy = JSON.parse(exportConfiguration(state))
  assert.equal("creationWizard" in legacy.settings, false)
  const plan = prepareConfigurationImport(JSON.stringify(legacy), state)
  assert.deepEqual(resolveConfigurationImport(plan, state, { selectedPaths: [] }), state.settings)
})

test("CT-CFG-03 导入不改变本机自定义标签", () => {
  const before = current()
  before.settings.creationWizard.customTags = tags({ genres: ["本机题材"] })
  const source = current()
  source.settings.creationWizard.customTags = tags({ genres: ["来源题材"] })
  source.settings.appearance.theme = "ink"
  const plan = prepareConfigurationImport(exportConfiguration(source), before)
  assert.equal(plan.changes.some(row => row.path.startsWith("/creationWizard")), false, "导入计划不得包含自定义标签路径")
  const next = resolveConfigurationImport(plan, before, { selectedPaths: plan.changes.map(row => row.path) })
  assert.equal(next.appearance.theme, "ink")
  assert.deepEqual(next.creationWizard.customTags, before.settings.creationWizard.customTags)
})

test("CT-CFG-04 excluded 声明包含自定义标签路径", () => {
  const state = current()
  const plan = prepareConfigurationImport(exportConfiguration(state), state)
  assert.ok(plan.excluded.includes("creationWizard.customTags"), "excluded 为声明性列表，须如实列出")
})