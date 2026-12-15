import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyTextContextCapabilities, textContextCommandIds, textContextRequestSchema, textContextResultSchema } from '../../desktop/shared/text-context-menu'

const requestId = '10111111-1111-4111-8111-111111111111'
const base = { requestId, kind: 'input' as const, commands: emptyTextContextCapabilities(), position: { x: 1, y: 2 } }

test('TCMP01 result accepts exactly one of command or action', () => {
  assert.equal(textContextResultSchema.safeParse({ requestId, command: 'text.copy' }).success, true)
  assert.equal(textContextResultSchema.safeParse({ requestId, command: null, action: 'editor.action.formatDocument' }).success, true)
  assert.equal(textContextResultSchema.safeParse({ requestId, command: 'text.copy', action: 'editor.action.formatDocument' }).success, false, 'command and action are mutually exclusive')
  assert.equal(textContextResultSchema.safeParse({ requestId, command: null }).success, false, 'an empty result is invalid')
  assert.equal(textContextResultSchema.safeParse({ requestId, command: 'text.copy', text: 'private' }).success, false, 'unknown fields stay forbidden')
  assert.equal(textContextResultSchema.safeParse({ requestId, command: 'app.quit' }).success, false, 'unknown commands stay forbidden')
})

test('TCMP02 request carries optional editor actions and shortcut labels', () => {
  const withExtras = { ...base, editorActions: [{ id: 'editor.action.formatDocument', label: '格式化文档' }], shortcuts: { 'text.copy': 'Cmd+C' } }
  assert.equal(textContextRequestSchema.safeParse(withExtras).success, true)
  assert.equal(textContextRequestSchema.safeParse({ ...base, text: 'private' }).success, false)
  assert.equal(textContextRequestSchema.safeParse({ ...base, editorActions: [{ id: 'x'.repeat(200), label: '过长' }] }).success, false)
  assert.equal(textContextRequestSchema.safeParse({ ...base, position: { x: -1, y: 2 } }).success, false)
})

// 原 TCM01（绑定已删除的主进程原生菜单）留下的请求 schema 严格性覆盖：删除后不得丢失。
test('TCMP03 request schema stays strict about ids, kinds, booleans and coordinates', () => {
  const full = { ...base, commands: Object.fromEntries(textContextCommandIds.map(id => [id, true])) }
  assert.equal(textContextRequestSchema.safeParse(full).success, true)
  for (const value of [
    { ...full, text: 'private' },
    { ...full, requestId: 'invalid' },
    { ...full, kind: 'script' },
    { ...full, commands: { ...full.commands, 'app.quit': true } },
    { ...full, commands: { ...full.commands, 'text.copy': 'yes' } },
    ...[NaN, Infinity, -1, 100001].map(x => ({ ...full, position: { x, y: 0 } })),
  ]) assert.equal(textContextRequestSchema.safeParse(value).success, false)
})
