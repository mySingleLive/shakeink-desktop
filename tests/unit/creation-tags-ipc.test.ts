import { mainFunction } from "../helpers/main-function"
import assert from "node:assert/strict"
import { test } from "node:test"
import { readFileSync } from "node:fs"
import ts from "typescript"
import { transformSync } from "esbuild"
import { z } from "zod"
import { defaultState, settingsSchema, type Settings } from "../../desktop/core/settings"
import { RevisionConflict } from "../../desktop/core/versioned-store"
import type { StateSnapshot } from "../../desktop/shared/ipc"
import { emptyCustomTags } from "../../src/lib/creation-wizard/custom-tags"

// 执行主进程真实处理体（抽取 trusted + registerIpc），Electron IPC 与仓库为受控依赖。
const mainSource = readFileSync(new URL("../../desktop/main/index.ts", import.meta.url), "utf8")
const syntax = ts.createSourceFile("main.ts", mainSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
function declaration(name: string) {
  const node = syntax.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name)
  assert.ok(node, `main function ${name}`)
  return node.getText(syntax)
}
const handlersSource = transformSync(`${declaration("trusted")}\n${declaration("registerIpc")}`, { loader: "ts", format: "cjs" }).code

function fixture() {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => Promise<unknown>>()
  const frame = { url: "shakeink://app/" }, contents = { id: 41, mainFrame: frame, setZoomFactor() {} }
  const event = { sender: contents, senderFrame: frame }
  const published: unknown[] = []
  const updates: Settings[] = []
  const state: StateSnapshot = { revision: 3, settings: structuredClone(defaultState.settings), models: [] }
  const repository = {
    async read() { return structuredClone(state) },
    async updateSettings(revision: number, settings: Settings) {
      if (revision !== state.revision) throw new RevisionConflict()
      const validated = settingsSchema.parse(settings)
      updates.push(structuredClone(validated))
      state.revision++
      state.settings = structuredClone(validated)
      return structuredClone(state)
    },
  }
  const avatarAssets = { begin() {}, assertActive() {}, assertSelectionActive() {}, async persistDraft() { return null }, cancel() {}, cancelSelection() {}, close() {} }
  mainFunction("ipcMain", "avatarAssets", "repository", "dialog", "window", "send", "importModelsChanged", "z", "settingsSchema", "RevisionConflict", `${handlersSource};registerIpc();`)(
    { handle: (name: string, handler: (event: unknown, ...args: unknown[]) => Promise<unknown>) => handlers.set(name, handler), on() {} },
    avatarAssets,
    repository,
    { async showOpenDialog() { return { canceled: true, filePaths: [] } } },
    { webContents: contents },
    (value: unknown) => published.push(value),
    () => {},
    z,
    settingsSchema,
    RevisionConflict,
  )
  const invoke = (name: string, ...args: unknown[]) => {
    const handler = handlers.get(name)
    assert.ok(handler, `Registered IPC ${name}`)
    return handler(event, ...args)
  }
  return { state, updates, published, invoke }
}

test("CT-IPC-02 主进程只合并 creationWizard，不整份覆盖设置", async () => {
  const f = fixture()
  f.state.settings.appearance.theme = "ink"
  const customTags = { ...emptyCustomTags(), genres: ["赛博修仙"], bg: ["废土"] }
  await f.invoke("desktop:settings", { type: "save-creation-tags", revision: f.state.revision, customTags })
  assert.equal(f.updates.length, 1)
  assert.equal(f.updates[0].appearance.theme, "ink", "其余设置以主进程读到的为准")
  assert.deepEqual(f.updates[0].creationWizard.customTags, customTags)
})

test("CT-IPC-03 非法自定义标签被拒且不写盘", async () => {
  const f = fixture()
  const revision = f.state.revision
  await assert.rejects(f.invoke("desktop:settings", { type: "save-creation-tags", revision, customTags: { ...emptyCustomTags(), bg: ["字".repeat(31)] } }))
  await assert.rejects(f.invoke("desktop:settings", { type: "save-creation-tags", revision, customTags: { ...emptyCustomTags(), unknown: [] } }))
  assert.equal(f.updates.length, 0)
  assert.equal(f.state.revision, revision)
})

test("CT-IPC-04 revision 不符时抛冲突且不写盘", async () => {
  const f = fixture()
  const revision = f.state.revision
  await assert.rejects(f.invoke("desktop:settings", { type: "save-creation-tags", revision: revision + 5, customTags: emptyCustomTags() }), RevisionConflict)
  assert.equal(f.updates.length, 0)
  assert.equal(f.state.revision, revision)
})