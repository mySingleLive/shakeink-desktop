import assert from "node:assert/strict"
import { test } from "node:test"

import type { WorkFolderProbe } from "../../desktop/shared/work-entry"
import { isDeferredNovelTitle, isTentativeNovelTitle } from "../../src/lib/novel-title"
import { canConfirmWorkEntry, composeChatCreationDraft } from "../../src/lib/work-entry-rules"

const probe = (kind: WorkFolderProbe["kind"]) => ({ kind, folderName: "f", displayPath: "~/f" }) as WorkFolderProbe

test("DT-01 isDeferredNovelTitle matches only the plain placeholder and its numbered form", () => {
  const cases: [string | null | undefined, boolean][] = [
    ["未命名作品", true], ["未命名作品 2", true], [" 未命名作品 12 ", true],
    ["未命名作品·12月10日", false], ["未命名作品二", false], ["未命名作品 ", true], ["雾港来信", false], ["", false], [null, false], [undefined, false],
  ]
  for (const [title, expected] of cases) assert.equal(isDeferredNovelTitle(title), expected, String(title))
  // The dated chat placeholder keeps its own rule (docs/627 R-B2).
  assert.deepEqual(cases.map(([t]) => isTentativeNovelTitle(t)), [false, false, false, true, false, false, false, false, false, false])
})

test("DT-02/03/04 a deferred title confirms an empty folder only", () => {
  const ready = { busy: false, name: "" }
  assert.equal(canConfirmWorkEntry({ ...ready, probe: probe("empty"), deferTitle: true }), true)
  assert.equal(canConfirmWorkEntry({ ...ready, probe: probe("empty") }), false)
  assert.equal(canConfirmWorkEntry({ ...ready, probe: probe("empty"), deferTitle: false }), false)
  assert.equal(canConfirmWorkEntry({ ...ready, probe: null, deferTitle: true }), false)
  assert.equal(canConfirmWorkEntry({ busy: true, name: "", probe: probe("empty"), deferTitle: true }), false)
  for (const kind of ["work", "novel", "other", "protected", "work-incomplete", "unsupported-only"] as const)
    assert.equal(canConfirmWorkEntry({ ...ready, probe: probe(kind), deferTitle: true }), false, kind)
})

test("DT-05/06 chat creation draft for a deferred title asks for help naming later", () => {
  const deferred = "我想创作一部新小说，书名暂不确定，等主题、设定和剧情成形后请帮我起名。请带我一步步完成它。"
  assert.equal(composeChatCreationDraft("未命名作品", undefined, true), deferred)
  assert.equal(composeChatCreationDraft("未命名作品", "仙侠", true), `${deferred}\n题材：仙侠`)
  assert.equal(composeChatCreationDraft("雾港来信"), "我想创作一部新小说，书名是《雾港来信》，请带我一步步完成它。")
  assert.equal(composeChatCreationDraft("雾港来信", "仙侠", false), "我想创作一部新小说，书名是《雾港来信》，请带我一步步完成它。\n题材：仙侠")
})

// ---- B. store (DT-20..28) ----
import { chooseWorkFolder, closeWorkEntry, confirmWorkEntry, deferWorkTitle, openWorkEntry, suggestWorkTitle, useWorkEntryStore } from "../../src/lib/desktop/work-entry"

type Action = { type: string; [key: string]: unknown }
async function withDesktop(handle: (action: Action) => unknown, run: (calls: Action[]) => Promise<void>, fetchImpl?: typeof fetch) {
  const calls: Action[] = []
  const g = globalThis as { window?: unknown; document?: unknown; fetch?: typeof fetch; HTMLElement?: unknown }
  const previous = { window: g.window, document: g.document, fetch: g.fetch, HTMLElement: g.HTMLElement }
  g.HTMLElement ??= class {}
  g.window = { desktop: { workEntry: async (action: Action) => { calls.push(action); return handle(action) } } }
  g.document = { activeElement: null }
  if (fetchImpl) g.fetch = fetchImpl
  try {
    useWorkEntryStore.setState({ open: false, wizardRequest: null })
    openWorkEntry("sidebar")
    await run(calls)
  } finally {
    closeWorkEntry()
    useWorkEntryStore.setState({ wizardRequest: null })
    g.window = previous.window; g.document = previous.document; g.HTMLElement = previous.HTMLElement; if (fetchImpl) g.fetch = previous.fetch
  }
}
const folder = (kind: WorkFolderProbe["kind"], extra: Partial<WorkFolderProbe> = {}) => ({ id: crypto.randomUUID(), probe: { ...probe(kind), ...extra } as WorkFolderProbe })
const titleResponse = (body: unknown, ok = true) => (async () => ({ ok, json: async () => body })) as unknown as typeof fetch

test("DT-20/26 暂不起名 clears the name; reopening the dialog starts without it", async () => {
  await withDesktop(() => null, async () => {
    useWorkEntryStore.setState({ name: "雾港来信", autoFilled: "雾港来信", naming: { busy: false, given: [], error: "起名未完成，请重试" } })
    deferWorkTitle()
    const s = useWorkEntryStore.getState()
    assert.deepEqual({ deferTitle: s.deferTitle, name: s.name, autoFilled: s.autoFilled, error: s.naming.error }, { deferTitle: true, name: "", autoFilled: null, error: null })
    closeWorkEntry(); openWorkEntry("sidebar")
    assert.equal(useWorkEntryStore.getState().deferTitle, false)
  })
})

test("DT-21/22/23 an AI name leaves 暂不起名, also when it fails; a busy call changes nothing", async () => {
  await withDesktop(() => null, async () => {
    deferWorkTitle()
    await suggestWorkTitle("quick")
    assert.deepEqual([useWorkEntryStore.getState().deferTitle, useWorkEntryStore.getState().name], [false, "长灯照雪"])
  }, titleResponse({ title: "长灯照雪" }))
  await withDesktop(() => null, async () => {
    deferWorkTitle()
    await suggestWorkTitle("brief", "古风")
    const s = useWorkEntryStore.getState()
    assert.deepEqual([s.deferTitle, s.name, s.naming.busy, s.naming.error], [false, "", false, "模型暂不可用"])
  }, titleResponse({ error: "模型暂不可用" }, false))
  await withDesktop(() => null, async () => {
    deferWorkTitle()
    useWorkEntryStore.setState(state => ({ naming: { ...state.naming, busy: true } }))
    await suggestWorkTitle("quick")
    assert.equal(useWorkEntryStore.getState().deferTitle, true)
  }, titleResponse({ title: "不该出现" }))
})

test("DT-24/25 a work or novel folder leaves 暂不起名; other folders keep it", async () => {
  const cases: [WorkFolderProbe["kind"], Partial<WorkFolderProbe>, boolean, string][] = [
    ["work", { work: { title: "长夜灯", novelId: "n1" } }, false, "长夜灯"],
    ["novel", { novel: { suggestedTitle: "旧稿", samples: [] } } as unknown as Partial<WorkFolderProbe>, false, "旧稿"],
    ["other", {}, true, ""], ["protected", {}, true, ""], ["work-incomplete", { work: { title: "半成品", novelId: null } }, true, ""], ["empty", {}, true, ""],
  ]
  for (const [kind, extra, keeps, name] of cases) {
    const choice = folder(kind, extra)
    await withDesktop(action => action.type === "choose" ? choice : null, async () => {
      deferWorkTitle()
      await chooseWorkFolder()
      assert.deepEqual([useWorkEntryStore.getState().deferTitle, useWorkEntryStore.getState().name], [keeps, name], kind)
    })
  }
})

test("DT-27/28 confirming 暂不起名 sends the placeholder and marks the request", async () => {
  for (const route of ["wizard", "chat"] as const) {
    await withDesktop(action => action.type === "confirm" ? { kind: "empty", target: "t-1" } : null, async calls => {
      useWorkEntryStore.setState({ folder: folder("empty") })
      deferWorkTitle()
      await confirmWorkEntry(route)
      assert.equal(calls.find(c => c.type === "confirm")?.title, "未命名作品")
      const request = useWorkEntryStore.getState().wizardRequest!
      assert.deepEqual([request.title, request.deferredTitle, request.route, request.target], ["未命名作品", true, route, "t-1"])
    })
  }
  await withDesktop(action => action.type === "confirm" ? { kind: "empty", target: "t-2" } : null, async () => {
    useWorkEntryStore.setState({ folder: folder("empty"), name: "雾港来信" })
    await confirmWorkEntry()
    const request = useWorkEntryStore.getState().wizardRequest!
    assert.deepEqual([request.title, "deferredTitle" in request], ["雾港来信", false])
  })
})

// ---- code review B2: the numbered title survives a restart ----
import { chatSessionEntrySchema, emptyChatSession } from "../../src/lib/chat-session"
import { creationTitle } from "../../src/lib/creation-wizard/fallback-title"

test("DT-56b the resolved flag is kept in the draft snapshot; old snapshots without it still load", () => {
  const entry = { ...emptyChatSession(), pendingNovelTitle: "未命名作品", novelCreationRequestId: "r-1", pendingNovelTitleResolved: true }
  assert.equal(chatSessionEntrySchema.parse(JSON.parse(JSON.stringify(entry))).pendingNovelTitleResolved, true)
  const { pendingNovelTitleResolved: _drop, ...old } = entry
  assert.equal(chatSessionEntrySchema.parse(old).pendingNovelTitleResolved, undefined)
})

test("DT-56c creationTitle numbers an unresolved placeholder only", () => {
  const list = [{ id: "a", title: "未命名作品" }]
  assert.equal(creationTitle("未命名作品", false, list), "未命名作品 2")
  assert.equal(creationTitle("未命名作品", true, list), "未命名作品", "a resolved title is reused after a restart")
  assert.equal(creationTitle("雾港来信", false, list), "雾港来信")
  assert.equal(creationTitle("未命名作品·12月10日", false, list), "未命名作品·12月10日")
})
