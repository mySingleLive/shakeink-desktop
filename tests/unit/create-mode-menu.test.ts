import assert from "node:assert/strict"
import { test } from "node:test"

import type { WorkFolderProbe } from "../../desktop/shared/work-entry"
import { composeWizardDraft } from "../../src/lib/creation-wizard/compose"
import { DEFAULT_FILTERS, type WizardFilters } from "../../src/lib/creation-wizard/filter"
import { positionForCreation, positionFromDraft } from "../../src/lib/creation-wizard/position"
import { composeChatCreationDraft, workEntryHasCreateMenu } from "../../src/lib/work-entry-rules"
import { confirmWorkEntry, takeWizardRequest, useWorkEntryStore, wizardRequestConsumer, type WorkEntryWizardRequest } from "../../src/lib/desktop/work-entry"

const none = { theme: null, world: null, character: null, plot: null }
const xianxia: WizardFilters = { ...DEFAULT_FILTERS, channel: "男频", length: "长篇", genre: "仙侠", tags: { sub: new Set(["古典仙侠"]), bg: new Set(), style: new Set(), flow: new Set() } }
const OLD_FIRST = "我想创作一部新小说，请带我一步步完成它。"

test("CM-01/02/03 wizard draft names the book on its first line and parses the same", () => {
  for (const f of [DEFAULT_FILTERS, xianxia]) {
    const plain = composeWizardDraft(f, none), named = composeWizardDraft(f, none, "雾港来信")
    assert.equal(plain.split("\n")[0], OLD_FIRST)
    assert.equal(named.split("\n")[0], "我想创作一部新小说《雾港来信》，请带我一步步完成它。")
    assert.equal(named.slice(named.indexOf("\n")), plain.slice(plain.indexOf("\n")), "everything after the first line is unchanged")
    assert.deepEqual(positionFromDraft(named), positionFromDraft(plain))
    assert.deepEqual(positionForCreation(named, true), positionForCreation(plain, true))
  }
  for (const blank of ["", "   ", undefined]) assert.equal(composeWizardDraft(xianxia, none, blank).split("\n")[0], OLD_FIRST)
  assert.equal(composeWizardDraft(xianxia, none, "  雾港来信 ").split("\n")[0], "我想创作一部新小说《雾港来信》，请带我一步步完成它。")
})

test("CM-04/05/06 chat creation draft names the book, adds the genre line, carries no position", () => {
  assert.equal(composeChatCreationDraft("雾港来信"), "我想创作一部新小说，书名是《雾港来信》，请带我一步步完成它。")
  assert.equal(composeChatCreationDraft(" 雾港来信 ", "仙侠"), "我想创作一部新小说，书名是《雾港来信》，请带我一步步完成它。\n题材：仙侠")
  for (const draft of [composeChatCreationDraft("雾港来信"), composeChatCreationDraft("雾港来信", "历史")]) assert.equal(positionForCreation(draft, false), undefined)
})

test("CM-07 the create menu exists only for a confirmable empty folder", () => {
  const p = (kind: WorkFolderProbe["kind"]): WorkFolderProbe => ({ kind, folderName: "f", displayPath: "~/f" })
  assert.equal(workEntryHasCreateMenu(p("empty"), true), true)
  assert.equal(workEntryHasCreateMenu(p("empty"), false), false)
  for (const kind of ["work", "novel", "other", "unsupported-only", "work-incomplete", "protected"] as const) assert.equal(workEntryHasCreateMenu(p(kind), true), false, kind)
  assert.equal(workEntryHasCreateMenu(null, true), false)
})

const request = (origin: "sidebar" | "chat", route: "wizard" | "chat", n = 1): WorkEntryWizardRequest => ({ nonce: n, origin, route, title: "书", target: `t-${origin}-${route}` })

test("CM-08 one routing rule decides which surface takes a request", () => {
  assert.equal(wizardRequestConsumer(request("sidebar", "wizard")), "sidebar")
  assert.equal(wizardRequestConsumer(request("sidebar", "chat")), "chat")
  assert.equal(wizardRequestConsumer(request("chat", "wizard")), "chat")
  assert.equal(wizardRequestConsumer(request("chat", "chat")), "chat")
  for (const [origin, route] of [["sidebar", "wizard"], ["sidebar", "chat"], ["chat", "wizard"], ["chat", "chat"]] as const) {
    const r = request(origin, route), owner = wizardRequestConsumer(r), other = owner === "chat" ? "sidebar" : "chat"
    useWorkEntryStore.setState({ wizardRequest: r })
    assert.equal(takeWizardRequest(other), null, `${origin}/${route} not taken by ${other}`)
    assert.deepEqual(takeWizardRequest(owner), r)
    assert.equal(takeWizardRequest(owner), null, "taken once")
  }
})

test("CM-09/15/18 confirm records the route and revokes an untaken earlier request", async () => {
  const calls: unknown[] = []
  const g = globalThis as { window?: unknown }
  const previous = g.window
  g.window = { desktop: { workEntry: async (action: { type: string }) => { calls.push(action); return action.type === "confirm" ? { kind: "empty", target: "t-new" } : null } } }
  try {
    const probe: WorkFolderProbe = { kind: "empty", folderName: "f", displayPath: "~/f" }
    const ready = (wizardRequest: WorkEntryWizardRequest | null) => useWorkEntryStore.setState({ open: true, origin: "sidebar", preset: "仙侠", name: " 雾港来信 ", phase: "idle", folder: { id: "f-1", probe }, changed: false, wizardRequest })
    ready(request("chat", "wizard"))
    await confirmWorkEntry("chat")
    assert.deepEqual(calls.filter(c => (c as { type: string }).type === "revoke"), [{ type: "revoke", target: "t-chat-wizard" }])
    assert.deepEqual(useWorkEntryStore.getState().wizardRequest, { ...useWorkEntryStore.getState().wizardRequest!, origin: "sidebar", preset: "仙侠", title: "雾港来信", target: "t-new", route: "chat" })
    calls.length = 0
    ready(null)
    await confirmWorkEntry()
    assert.equal(useWorkEntryStore.getState().wizardRequest?.route, "wizard")
    assert.equal(calls.some(c => (c as { type: string }).type === "revoke"), false)
  } finally { g.window = previous; useWorkEntryStore.setState({ open: false, wizardRequest: null, folder: null }) }
})
