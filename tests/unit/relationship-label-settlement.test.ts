import { relationshipSubmission } from "../../src/components/chat/relationship-receipts"
import { DesktopSaveCoordinator } from "../../src/lib/desktop/save-coordinator"
import { installDesktopDraftSources } from "../../src/lib/desktop/draft-sources"
import { restoreDesktopDraft, DesktopRecoveryStore } from "../../src/lib/desktop/draft-recovery"
import assert from "node:assert/strict"
import { test } from "node:test"
import { useChatStore } from "../../src/stores/chat"
import { useStagedChangesStore as staging } from "../../src/stores/staged-changes"
import type { CharacterRecord, RelationshipItem } from "../../src/components/content/types"
import { entriesFor, groupsFor, planEdit } from "../../src/components/content/character-relations/model"
import { acknowledge, pendingGroups } from "../../src/components/content/character-relations/sync-history"
import {
  draftCharacters,
  scopeKey,
  stagePlan,
} from "../../src/components/content/character-relations/staging"

const relation = (id: string) => ({ target: id, characterId: id, description: "**同门** 一同学艺。" })
const person = (id: string, relationships: RelationshipItem[] = []) =>
  ({ id, name: id, relationships, version: 1, novelId: "n" }) as CharacterRecord

test("677 手动关系名称回写和撤销只作用于已提交的关系", async (t) => {
  // Render individual hook snapshots against the real stores, without installing a
  // React tree. Cleanups simulate leaving the relationship tab before sending.
  const react = require("react") as typeof import("react")
  const storage = new Map<string, string>()
  const descriptors = Object.getOwnPropertyDescriptors(globalThis)
  Object.defineProperties(globalThis, {
    window: { configurable: true, value: new EventTarget() },
    localStorage: {
      configurable: true,
      value: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => storage.set(k, v),
      },
    },
  })
  const cleanups: (() => void)[] = []
  t.mock.method(react, "useMemo", (get: () => unknown) => get())
  t.mock.method(react, "useCallback", (fn: unknown) => fn)
  t.mock.method(react, "useDebugValue", () => {})
  t.mock.method(react, "useSyncExternalStore", (_: unknown, get: () => unknown) => get())
  t.mock.method(react, "useEffect", (effect: () => void | (() => void)) => {
    const cleanup = effect()
    if (cleanup) cleanups.push(cleanup)
  })
  const { useLabels } =
    require("../../src/components/content/character-relations/labels") as typeof import("../../src/components/content/character-relations/labels")
  const leave = () => {
    for (const cleanup of cleanups.splice(0)) cleanup()
  }
  const account = useChatStore.getState().accountId
  const scope = scopeKey("u", "n")
  const other = scopeKey("v", "n")
  const batch = "character:a"
  const initial = [person("a", [relation("b"), relation("c")]), person("b", [relation("a")]), person("c")]
  function open(saved = initial) {
    leave()
    const people = draftCharacters("n", saved, staging.getState().batches)
    const labels = useLabels("n", people, saved)
    const groups = groupsFor("a", people, labels.library)
    return { people, groups, labels }
  }
  function edit(remove = false) {
    storage.clear()
    staging.setState({ batches: {}, chips: [], deliveries: {} })
    useChatStore.setState({ accountId: "u" })
    const { people, groups, labels } = open()
    acknowledge(scope, "a", groups)
    const g = groups[0]
    const old = g.sets[0].out!
    const field = { name: "故友", description: old.item.description }
    const plan = planEdit(people[0], g, labels.library, remove ? {} : { out: field }, { out: old })
    stagePlan(people[0], plan, (staged) => labels.publish(plan, staged), undefined, {
      people: initial,
      library: {},
    })
    const draft = open()
    leave()
    return draft.people.map((p) => (p.id === "a" ? { ...p, version: 2 } : p))
  }
  function submit() {
    const store = staging.getState()
    store.confirm(batch)
    store.setDelivery(batch, { state: "sending", message: "" })
    store.markSent([batch], store.takeForSend("n"))
  }
  try {
    await t.test("删除双向关系的一侧后两端不再提示，未触及的关系仍可提示", () => {
      const saved = edit(true)
      assert.ok(!storage.get(scope)?.includes("一同学艺"))
      submit()
      const otherChange = { ...relation("a"), description: "另一条新记录。" }
      saved[2] = person("c", [otherChange])
      const { groups, labels } = open(saved)
      assert.deepEqual(
        pendingGroups(scope, "a", groups).map((g) => g.key),
        ["c"]
      )
      assert.deepEqual(pendingGroups(scope, "b", groupsFor("b", saved, labels.library)), [])
    })
    await t.test("纯改名的暂存不因无关版本增加而转正，仍保留草稿", () => {
      const saved = edit()
      const { labels } = open(saved)
      assert.equal(entriesFor(saved[0], labels.library)[0].name, "故友")
      assert.equal(entriesFor(saved[0], labels.savedLibrary)[0].name, "同门")
    })
    await t.test("离开页签后撤销改名，后续升版不会恢复，其他账户不受影响", () => {
      const saved = edit()
      const draft = storage.get(scope)!
      storage.set(other, draft)
      useChatStore.setState({ accountId: "v" })
      staging.getState().revert(batch)
      assert.equal(storage.get(other), draft)
      useChatStore.setState({ accountId: "u" })
      assert.equal(entriesFor(saved[0], open(saved).labels.library)[0].name, "同门")
      assert.equal(JSON.parse(storage.get(scope)!).a.pending, undefined)
    })
    await t.test("离开页签后收到匹配的保存回执，改名在升版时生效", () => {
      const saved = edit()
      submit()
      assert.equal(entriesFor(initial[0], open().labels.library)[0].name, "同门")
      const { groups, labels } = open(saved)
      assert.equal(entriesFor(saved[0], labels.savedLibrary)[0].name, "故友")
      assert.deepEqual(pendingGroups(scope, "a", groups), [])
    })
    await t.test("确认写入后立即更新恢复日志，快速重启不再恢复已经提交的修改", async () => {
      edit()
      staging.getState().confirm(batch)
      const coordinator = new DesktopSaveCoordinator({ checkpointDelayMs: null })
      const release = installDesktopDraftSources(coordinator, {
        getItem: () => null,
        setItem() {},
        removeItem() {},
      })
      const counts: number[] = []
      const stop = coordinator.configurePersistence(async (snapshot) => {
        counts.push((snapshot.sources.staged as { chips: unknown[] }).chips.length)
      })
      try {
        const turn = relationshipSubmission("u", staging.getState().takeForSend("n"))
        await coordinator.checkpointDrafts()
        turn.receipt({ ok: true, committed: [{ targetId: "a", targetKind: "CHARACTER", op: "modify" }] })
        await new Promise((resolve) => setImmediate(resolve))
        assert.deepEqual(counts, [1, 0])
      } finally {
        stop()
        release()
      }
    })
    await t.test("恢复旧日志时排除已提交的确切修改，保留新草稿、另一账户和未提交的一方", async () => {
      edit()
      const draft = staging.getState().batches[batch]
      const peer = {
        ...draft.changes[0],
        targetId: "b",
        request: { ...draft.changes[0].request, url: "/api/novels/n/characters/b" },
      }
      staging.setState({ batches: { [batch]: { ...draft, changes: [...draft.changes, peer] } } })
      staging.getState().confirm(batch)
      const { batches, chips } = staging.getState()
      const oldJournal = structuredClone({ batches, chips })
      const turn = relationshipSubmission("u", staging.getState().takeForSend("n"))
      turn.receipt({ ok: true, committed: [{ targetId: "a", targetKind: "CHARACTER", op: "modify" }] })
      async function reopen(accountId: string) {
        staging.setState({ batches: {}, chips: [], deliveries: {} })
        const result = await restoreDesktopDraft(
          {
            version: 1,
            revision: 1,
            createdAt: new Date().toISOString(),
            autosaves: [],
            sources: { staged: structuredClone(oldJournal) },
            issues: [],
          },
          {
            accountId,
            storage: null,
            restoreSession: true,
            verifyTarget: () => true,
            recovery: new DesktopRecoveryStore(),
          }
        )
        assert.equal(result.retained, 0)
        return staging.getState()
      }
      assert.equal((await reopen("v")).chips[0].count, 2)
      const recovered = await reopen("u")
      assert.equal(recovered.chips[0].count, 1)
      assert.deepEqual(
        recovered.batches[batch].changes.map((c) => c.targetId),
        ["b"]
      )
      oldJournal.batches[batch].changes[0].updatedAt++
      assert.equal((await reopen("u")).chips[0].count, 2)
    })
    await t.test("断流后回放匹配回执，纯改名仍能随已保存版本生效", () => {
      const saved = edit()
      staging.getState().confirm(batch)
      const turn = relationshipSubmission("u", staging.getState().takeForSend("n"))
      turn.finish(true)
      assert.equal(staging.getState().deliveries[batch]?.state, "retry")
      turn.receipt({ ok: true, committed: [{ targetId: "a", targetKind: "CHARACTER", op: "modify" }] })
      assert.equal(entriesFor(saved[0], open(saved).labels.savedLibrary)[0].name, "故友")
    })
    await t.test("断流后只回放一方成功回执，另一方保持可重试", () => {
      edit()
      const draft = staging.getState().batches[batch]
      const peer = { ...draft.changes[0], targetId: "b" }
      staging.setState({ batches: { [batch]: { ...draft, changes: [...draft.changes, peer] } } })
      staging.getState().confirm(batch)
      const turn = relationshipSubmission("u", staging.getState().takeForSend("n"))
      turn.finish(true)
      turn.receipt({ ok: true, committed: [{ targetId: "a", targetKind: "CHARACTER", op: "modify" }] })
      assert.deepEqual(staging.getState().batches[batch].changes, [peer])
      assert.equal(staging.getState().deliveries[batch]?.state, "retry")
    })
    await t.test("同步另一人后按新的已保存资料重算待发摘要，不吞掉对方后续修改", () => {
      edit()
      const { people, labels, groups } = open()
      const change = { out: { name: "同窗", description: "昔日同窗，重逢结盟。" } }
      const g = groups.find((g) => g.key === "c")!
      const old = { out: g.sets[0].out }
      const plan = planEdit(initial[0], g, {}, change, old)
      const draft = planEdit(people[0], g, labels.library, change, old)
      labels.publishSync(
        plan,
        draft.map((c) => ({ ...c, owner: { ...c.owner, version: 2 } }))
      )
      const current = staging.getState().batches[batch]
      const pending = current.changes[0]
      const request = { ...pending.request, body: { expectedVersion: 2, relationships: draft[0].items } }
      staging.setState({ batches: { [batch]: { ...current, changes: [{ ...pending, request }] } } })
      const merged = [{ ...initial[0], relationships: plan[0].items, version: 2 }, initial[1], initial[2]]
      const before = open(merged)
      assert.deepEqual(
        entriesFor(merged[0], before.labels.savedLibrary).map((e) => e.name),
        ["同门", "同窗"]
      )
      assert.deepEqual(
        entriesFor(merged[0], before.labels.library).map((e) => e.name),
        ["故友", "同窗"]
      )
      submit()
      merged[0].version++
      merged[2] = person("c", [relation("a")])
      const after = open(merged)
      assert.deepEqual(
        entriesFor(merged[0], after.labels.savedLibrary).map((e) => e.name),
        ["故友", "同窗"]
      )
      assert.deepEqual(
        pendingGroups(scope, "a", after.groups).map((g) => g.key),
        ["c"]
      )
    })
  } finally {
    leave()
    staging.setState({ batches: {}, chips: [], deliveries: {} })
    useChatStore.setState({ accountId: account })
    for (const key of ["window", "localStorage"]) {
      if (descriptors[key]) Object.defineProperty(globalThis, key, descriptors[key])
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})
