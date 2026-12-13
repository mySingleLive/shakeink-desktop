import assert from "node:assert/strict"
import { test } from "node:test"

import type { WorkFolderProbe } from "../../desktop/shared/work-entry"
import { applyProbeName, canConfirmWorkEntry, workEntryCopy, workEntryModeFromProbe, WORK_ENTRY_LABELS } from "../../src/lib/work-entry-rules"

const base = { folderName: "f", displayPath: "~/f" }
const empty: WorkFolderProbe = { ...base, kind: "empty" }
const work: WorkFolderProbe = { ...base, kind: "work", work: { title: "长夜灯", novelId: "n1" } }
const novel = (suggestedTitle: string): WorkFolderProbe => ({ ...base, kind: "novel", novel: { count: 2, formats: ["txt"], samples: ["a.txt"], suggestedTitle, unsupported: 0, truncated: false } })

test("WE-56/57 work fills the title only when the name is empty", () => {
  assert.deepEqual(applyProbeName({ name: "", autoFilled: null }, work), { name: "长夜灯", autoFilled: "长夜灯" })
  assert.deepEqual(applyProbeName({ name: "  ", autoFilled: null }, work), { name: "长夜灯", autoFilled: "长夜灯" })
  assert.deepEqual(applyProbeName({ name: "我的书", autoFilled: null }, work), { name: "我的书", autoFilled: null })
  // A value auto-filled from a novel folder is not empty: the work rule follows the requirement wording.
  assert.deepEqual(applyProbeName({ name: "青崖剑录", autoFilled: "青崖剑录" }, work), { name: "青崖剑录", autoFilled: "青崖剑录" })
})

test("WE-58/59/60 novel fills when empty or still auto-filled, never over a manual or AI name", () => {
  assert.deepEqual(applyProbeName({ name: "", autoFilled: null }, novel("青崖剑录")), { name: "青崖剑录", autoFilled: "青崖剑录" })
  assert.deepEqual(applyProbeName({ name: "青崖剑录", autoFilled: "青崖剑录" }, novel("电子书")), { name: "电子书", autoFilled: "电子书" })
  assert.deepEqual(applyProbeName({ name: "我的书", autoFilled: null }, novel("青崖剑录")), { name: "我的书", autoFilled: null })
  assert.deepEqual(applyProbeName({ name: "长夜灯", autoFilled: "长夜灯" }, novel("青崖剑录")), { name: "青崖剑录", autoFilled: "青崖剑录" })
})

test("other kinds leave the name alone", () => {
  for (const probe of [empty, { ...base, kind: "other" } as WorkFolderProbe]) assert.deepEqual(applyProbeName({ name: "x", autoFilled: "x" }, probe), { name: "x", autoFilled: "x" })
})

test("WD-01 the recognised source decides the mode; an unusable one keeps the current mode", () => {
  for (const current of ["create", "open", "import"] as const) {
    assert.equal(workEntryModeFromProbe(null, current), current)
    assert.equal(workEntryModeFromProbe(empty, current), "create")
    assert.equal(workEntryModeFromProbe(work, current), "open")
    assert.equal(workEntryModeFromProbe(novel("a"), current), "import")
    for (const kind of ["work-incomplete", "unsupported-only", "other", "protected"] as const) assert.equal(workEntryModeFromProbe({ ...base, kind }, current), current)
  }
  assert.deepEqual(WORK_ENTRY_LABELS, { create: "创建作品", open: "打开作品", import: "导入作品" })
})

test("WD-02 the empty drop zone copy of each mode", () => {
  assert.deepEqual(workEntryCopy("create"), { main: "选择或拖入文件夹", sub: "把文件夹拖到这里" })
  assert.deepEqual(workEntryCopy("open"), { main: "选择或拖入作品文件夹", sub: "把作品所在的文件夹拖到这里" })
  assert.deepEqual(workEntryCopy("import"), { main: "选择或导入文件夹、作品文件", sub: "把文件夹或作品文件拖到这里 · 支持 txt、md、doc、docx、pdf、epub、html" })
})

test("WE-62 confirm availability", () => {
  const ready = { busy: false }
  assert.equal(canConfirmWorkEntry({ ...ready, name: "a", probe: null }), false)
  assert.equal(canConfirmWorkEntry({ busy: true, name: "a", probe: empty }), false)
  assert.equal(canConfirmWorkEntry({ ...ready, name: " ", probe: empty }), false)
  assert.equal(canConfirmWorkEntry({ ...ready, name: "a", probe: empty }), true)
  assert.equal(canConfirmWorkEntry({ ...ready, name: "", probe: work }), false)
  assert.equal(canConfirmWorkEntry({ ...ready, name: "长夜灯", probe: work }), true)
  assert.equal(canConfirmWorkEntry({ ...ready, name: "", probe: novel("a") }), false)
  assert.equal(canConfirmWorkEntry({ ...ready, name: "a", probe: novel("a") }), true)
  assert.equal(canConfirmWorkEntry({ ...ready, name: "x".repeat(101), probe: empty }), false)
  for (const kind of ["work-incomplete", "unsupported-only", "other", "protected"] as const) assert.equal(canConfirmWorkEntry({ ...ready, name: "a", probe: { ...base, kind } }), false)
})
