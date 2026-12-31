import assert from "node:assert/strict"
import test from "node:test"
import { EditorSelection, EditorState } from "@codemirror/state"
import type { EditorView } from "@codemirror/view"
import { liveEditorHandle, sourceTextRange } from "../../src/components/editor/use-editor-commands"

test("实时编辑器将反向选区转换至正文的 UTF-16 偏移，保留 CRLF 和混合换行", () => {
  const source = "甲\r\n乙🌊\r\n丙\n丁"
  const state = EditorState.create({ doc: source, selection: { anchor: 7, head: 2 } })
  const handle = liveEditorHandle(() => ({ state, dom: { isConnected: true } }) as EditorView)
  const range = handle.captureTextRange?.(source)
  assert.deepEqual(range, { start: 3, end: 9 })
  assert.equal(source.slice(range!.start, range!.end), "乙🌊\r\n丙")
  assert.equal(handle.captureTextRange?.(source.replace("甲", "旧")), null)
})

test("实时编辑器拒绝多选、空选区及不再挂载的编辑器", () => {
  const source = "甲乙丙丁"
  const state = EditorState.create({
    doc: source,
    extensions: [EditorState.allowMultipleSelections.of(true)],
    selection: EditorSelection.create([EditorSelection.range(0, 1), EditorSelection.range(2, 3)]),
  })
  const view = (state: EditorState, connected = true) =>
    liveEditorHandle(() => ({ state, dom: { isConnected: connected } }) as EditorView)
  assert.equal(view(state).captureTextRange?.(source), null)
  assert.equal(view(EditorState.create({ doc: source })).captureTextRange?.(source), null)
  assert.equal(view(EditorState.create({ doc: source, selection: { anchor: 0, head: 1 } }), false).captureTextRange?.(source), null)
})

test("经典编辑器仅接受原文和选中文字一致的整段范围，拒绝拆分换行与表情", () => {
  const source = "上\r\n中🌊\r\n下"
  const selected = { source, start: 3, end: 9, text: "中🌊\r\n下" }
  assert.deepEqual(sourceTextRange(source, selected), { start: 3, end: 9 })
  assert.deepEqual(sourceTextRange("上\n中🌊\n下", selected), { start: 2, end: 7 })
  assert.equal(sourceTextRange(source, { ...selected, start: 2, text: source.slice(2) }), null)
  assert.equal(sourceTextRange(source, { ...selected, start: 5, text: source.slice(5) }), null)
  assert.equal(sourceTextRange(source, { ...selected, text: "中" }), null)
  assert.equal(sourceTextRange("别\r\n中🌊\r\n下", selected), null)
})
