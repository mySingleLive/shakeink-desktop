import test from 'node:test'
import assert from 'node:assert/strict'
import { cancelTextContextMenu, chooseTextContextMenu, getTextContextMenuRequest, openTextContextMenu, subscribeTextContextMenu, textContextMenuSessionActive } from '../../src/lib/desktop/text-context-menu-store'
import { emptyTextContextCapabilities, type TextContextRequest } from '../../desktop/shared/text-context-menu'

const id = (seed: string) => `${seed}1111-1111-4111-8111-111111111111`
const request = (requestId: string): TextContextRequest => ({
  requestId,
  kind: 'input',
  commands: emptyTextContextCapabilities(),
  position: { x: 10, y: 20 },
})
/** 模拟已挂载的菜单宿主；没有宿主时 store 不会建立会话。 */
function withHost() {
  return subscribeTextContextMenu(() => {})
}

test('TCMS01 open/choose resolves once and clears the session', async () => {
  const dispose = withHost()
  try {
    const pending = openTextContextMenu(request(id('1')))
    assert.equal(textContextMenuSessionActive(), true)
    assert.equal(getTextContextMenuRequest()?.requestId, id('1'))
    assert.equal(chooseTextContextMenu(id('1'), { command: 'text.copy' }), true)
    assert.deepEqual(await pending, { requestId: id('1'), command: 'text.copy', action: null })
    assert.equal(textContextMenuSessionActive(), false)
    assert.equal(chooseTextContextMenu(id('1'), { command: 'text.copy' }), false, 'a settled session cannot be chosen twice')
  } finally { dispose() }
})

test('TCMS02 stale cancel/choose cannot close or answer a replacement request', async () => {
  const dispose = withHost()
  try {
    const first = openTextContextMenu(request(id('2')))
    const second = openTextContextMenu(request(id('3')))
    assert.deepEqual(await first, { requestId: id('2'), command: null, action: null }, 'the replaced request resolves as cancelled')
    assert.equal(cancelTextContextMenu(id('2')), false, 'stale cancel must not close the new request')
    assert.equal(chooseTextContextMenu(id('2'), { command: 'text.copy' }), false, 'stale choose must not answer the new request')
    assert.equal(textContextMenuSessionActive(), true)
    assert.equal(chooseTextContextMenu(id('3'), { command: null, action: 'editor.action.formatDocument' }), true)
    assert.deepEqual(await second, { requestId: id('3'), command: null, action: 'editor.action.formatDocument' })
  } finally { dispose() }
})

test('TCMS03 cancel without id cancels the current session and notifies subscribers', async () => {
  const events: number[] = []
  const unsubscribe = subscribeTextContextMenu(() => events.push(events.length))
  try {
    const pending = openTextContextMenu(request(id('4')))
    assert.equal(cancelTextContextMenu(), true)
    assert.deepEqual(await pending, { requestId: id('4'), command: null, action: null })
    assert.equal(cancelTextContextMenu(), false, 'cancelling twice is a no-op')
    assert.equal(events.length, 2, 'open and cancel each emit once')
  } finally { unsubscribe() }
})

test('TCMS04 without a mounted host no session is created', async () => {
  assert.equal(textContextMenuSessionActive(), false)
  assert.deepEqual(await openTextContextMenu(request(id('5'))), { requestId: id('5'), command: null, action: null })
  assert.equal(textContextMenuSessionActive(), false, 'an invisible session must never swallow keyboard shortcuts')
  assert.equal(chooseTextContextMenu(id('5'), { command: 'text.copy' }), false)
})
