import assert from "node:assert/strict"
import { test } from "node:test"
import { flushDesktopSettings, saveDesktopCreationTags, useDesktopStore } from "../../src/stores/desktop"
import { applyCreationTags, hydrateCreationTags, useCreationTagsStore } from "../../src/stores/creation-tags"
import { defaultState } from "../../desktop/core/settings"
import { emptyCustomTags, type CustomTags } from "../../src/lib/creation-wizard/custom-tags"
import type { Bootstrap, SettingsAction, StateSnapshot } from "../../desktop/shared/ipc"

const tags = (value: Partial<CustomTags> = {}): CustomTags => ({ ...emptyCustomTags(), ...value })
const addGenre = (name: string) => (current: CustomTags): CustomTags => ({ ...current, genres: [...current.genres, name] })

function rig(save: (action: SettingsAction) => Promise<StateSnapshot>, options: { bootstrap?: boolean } = {}) {
  const before = Object.getOwnPropertyDescriptor(globalThis, "window")
  const previous = useDesktopStore.getState()
  const bootstrap: Bootstrap = {
    revision: 0,
    settings: structuredClone(defaultState.settings),
    models: [],
    platform: "darwin",
    version: "0.1.0",
    dataRoot: "/isolated",
    draftSessionId: crypto.randomUUID(),
    systemDark: false,
  }
  Object.defineProperty(globalThis, "window", { configurable: true, value: { desktop: { settings: save, bootstrap: async () => bootstrap } } })
  useDesktopStore.setState({ bootstrap: options.bootstrap === false ? null : bootstrap, saving: 0, error: null })
  useCreationTagsStore.setState({ custom: emptyCustomTags(), persisted: emptyCustomTags(), pending: 0 })
  return {
    bootstrap,
    done() {
      if (before) Object.defineProperty(globalThis, "window", before)
      else Reflect.deleteProperty(globalThis, "window")
      useDesktopStore.setState(previous)
      useCreationTagsStore.setState({ custom: emptyCustomTags(), persisted: emptyCustomTags(), pending: 0 })
    },
  }
}

const snapshotWith = (bootstrap: Bootstrap, value: CustomTags): StateSnapshot => ({
  revision: bootstrap.revision + 1,
  settings: { ...bootstrap.settings, creationWizard: { customTags: value } },
  models: [],
})

test("CT-STORE-01 乐观更新立即生效", async () => {
  const gate = Promise.withResolvers<StateSnapshot>()
  const r = rig(async () => await gate.promise)
  try {
    const pending = applyCreationTags(addGenre("赛博修仙"))
    assert.deepEqual(useCreationTagsStore.getState().custom.genres, ["赛博修仙"])
    assert.deepEqual(useCreationTagsStore.getState().persisted, emptyCustomTags())
    assert.equal(useCreationTagsStore.getState().pending, 1)
    gate.resolve(snapshotWith(r.bootstrap, tags({ genres: ["赛博修仙"] })))
    await pending
  } finally {
    gate.resolve(snapshotWith(r.bootstrap, emptyCustomTags()))
    await Promise.allSettled([gate.promise])
    r.done()
  }
})

test("CT-STORE-02 写入成功后 custom 与 persisted 都按快照归一", async () => {
  const r = rig(async action => snapshotWith(r.bootstrap, (action as { customTags: CustomTags }).customTags))
  try {
    await applyCreationTags(current => ({ ...current, genres: [...current.genres, "赛博修仙"], bg: [...current.bg, "废土"] }))
    const expected = tags({ genres: ["赛博修仙"], bg: ["废土"] })
    assert.deepEqual(useCreationTagsStore.getState().persisted, expected)
    assert.deepEqual(useCreationTagsStore.getState().custom, expected, "成功分支必须回写 custom")
    assert.equal(useCreationTagsStore.getState().pending, 0)
  } finally {
    r.done()
  }
})

test("CT-STORE-03 写入失败回滚且不写全局 error", async () => {
  const r = rig(async () => { throw new Error("自定义标签写入失败") })
  try {
    await assert.rejects(applyCreationTags(addGenre("赛博修仙")), /自定义标签写入失败/)
    assert.deepEqual(useCreationTagsStore.getState().custom, emptyCustomTags())
    assert.equal(useCreationTagsStore.getState().pending, 0)
    assert.equal(useDesktopStore.getState().error, null)
  } finally {
    r.done()
  }
})

test("CT-STORE-04 bootstrap 同步，在途时不覆盖", async () => {
  const gate = Promise.withResolvers<StateSnapshot>()
  const r = rig(async () => await gate.promise)
  try {
    hydrateCreationTags(tags({ genres: ["来自设置"] }))
    assert.deepEqual(useCreationTagsStore.getState().custom.genres, ["来自设置"])
    const pending = applyCreationTags(addGenre("在途题材"))
    hydrateCreationTags(tags({ genres: ["来自设置"] }))
    assert.deepEqual(useCreationTagsStore.getState().custom.genres, ["来自设置", "在途题材"], "在途乐观值不得被快照覆盖")
    gate.resolve(snapshotWith(r.bootstrap, tags({ genres: ["来自设置", "在途题材"] })))
    await pending
  } finally {
    gate.resolve(snapshotWith(r.bootstrap, emptyCustomTags()))
    await Promise.allSettled([gate.promise])
    r.done()
  }
})

test("CT-STORE-05 无 bootstrap 时不写盘，仅会话内有效", async () => {
  let called = 0
  const r = rig(async () => { called++; throw new Error("不应调用") }, { bootstrap: false })
  try {
    await applyCreationTags(addGenre("会话内题材"))
    assert.equal(called, 0, "无 bootstrap 时不得调用写入通道")
    assert.deepEqual(useCreationTagsStore.getState().custom.genres, ["会话内题材"])
    assert.equal(useCreationTagsStore.getState().pending, 0)
  } finally {
    r.done()
  }
})

test("CT-STORE-06 在途添加对读取方可见", async () => {
  const gate = Promise.withResolvers<StateSnapshot>()
  const r = rig(async () => await gate.promise)
  try {
    const pending = applyCreationTags(addGenre("在途题材"))
    assert.ok(useCreationTagsStore.getState().custom.genres.includes("在途题材"), "发送解析必须能看到在途添加")
    gate.resolve(snapshotWith(r.bootstrap, tags({ genres: ["在途题材"] })))
    await pending
  } finally {
    gate.resolve(snapshotWith(r.bootstrap, emptyCustomTags()))
    await Promise.allSettled([gate.promise])
    r.done()
  }
})

test("CT-STORE-07 并发写入串行化：先失败后成功时磁盘与界面都不含失败项", async () => {
  const written: CustomTags[] = []
  let first = true
  const r = rig(async action => {
    const value = (action as { customTags: CustomTags }).customTags
    if (first) { first = false; throw new Error("第一次写入失败") }
    written.push(value)
    return snapshotWith(r.bootstrap, value)
  })
  try {
    const a = applyCreationTags(addGenre("失败项"))
    const b = applyCreationTags(addGenre("成功项"))
    await assert.rejects(a, /第一次写入失败/)
    await b
    assert.deepEqual(written, [tags({ genres: ["成功项"] })], "第二次写入不得带上失败项")
    assert.deepEqual(useCreationTagsStore.getState().custom, tags({ genres: ["成功项"] }))
    assert.deepEqual(useCreationTagsStore.getState().persisted, tags({ genres: ["成功项"] }))
  } finally {
    r.done()
  }
})

test("CT-IPC-01 专用通道失败不写全局 error，关窗屏障仍可用", async () => {
  const r = rig(async () => { throw new Error("自定义标签写入失败") })
  try {
    await assert.rejects(saveDesktopCreationTags(tags({ genres: ["赛博修仙"] })), /自定义标签写入失败/)
    assert.equal(useDesktopStore.getState().error, null, "不得污染全局设置错误")
    await flushDesktopSettings()
  } finally {
    r.done()
  }
})