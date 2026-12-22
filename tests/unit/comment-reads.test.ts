import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { readCommentThreads } from '../../src/components/comments/comment-reads'

const targetId = (i: number) => `设定 #${i}/a?b&c=+`
const targetType = (i: number) => i % 2 ? 'CHAPTER_CONTENT' : 'SETTING'
const read = (i: number, signal = new AbortController().signal) =>
  readCommentThreads('work', targetType(i), targetId(i), signal)
const data = (i: number) => ({
  threads: [{ id: String(i), status: 'OPEN', quote: '原文', content: '意见', replies: [{ id: 'reply', content: '回复' }] }],
})
const response = (json: () => Promise<unknown>, status = 200) =>
  ({ ok: status >= 200 && status < 300, status, json }) as Response

test('672 comments share six FIFO slots across list and chapter reads, including the whole JSON body', async t => {
  const count = 301
  const urls: string[] = []
  const gates = Array.from({ length: count }, () => Promise.withResolvers<void>())
  let active = 0, peak = 0
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const index = urls.push(url) - 1
    peak = Math.max(peak, ++active)
    return response(async () => {
      await gates[index].promise
      active--
      return data(index)
    })
  })
  const reads = gates.map((_, i) => read(i))
  await setImmediate()
  assert.equal(urls.length, 6)
  for (let i = 0; i < count; i++) {
    assert.equal(urls[i], `/api/novels/work/comments?targetType=${targetType(i)}&targetId=${encodeURIComponent(targetId(i))}`)
    gates[i].resolve()
    assert.deepEqual(await reads[i], data(i))
    await setImmediate()
    assert.equal(urls.length, Math.min(count, i + 7))
  }
  assert.equal(active, 0)
  assert.equal(peak, 6)
})

test('672 cancelled queued reads never start and active requests receive the original signal', async t => {
  const controllers = Array.from({ length: 10 }, () => new AbortController())
  const started: number[] = []
  const gate = Promise.withResolvers<void>()
  t.mock.method(globalThis, 'fetch', async (_url: string, { signal }: RequestInit) => {
    const i = controllers.findIndex(c => c.signal === signal)
    started.push(i)
    return response(async () => {
      if (i === 0) await new Promise((_, reject) =>
        signal!.addEventListener('abort', () => reject(signal!.reason), { once: true }))
      else await gate.promise
      return data(i)
    })
  })
  controllers[9].abort()
  await assert.rejects(read(9, controllers[9].signal), { name: 'AbortError' })
  const reads = controllers.slice(0, 9).map((c, i) => read(i, c.signal))
  await setImmediate()
  assert.deepEqual(started, [0, 1, 2, 3, 4, 5])
  controllers[6].abort()
  await assert.rejects(reads[6], { name: 'AbortError' })
  assert.equal(started.length, 6)
  controllers[0].abort()
  await assert.rejects(reads[0], { name: 'AbortError' })
  await setImmediate()
  assert.deepEqual(started, [0, 1, 2, 3, 4, 5, 7])
  gate.resolve()
  const results = await Promise.allSettled(reads)
  assert.deepEqual(started, [0, 1, 2, 3, 4, 5, 7, 8])
  assert.deepEqual(results[8], { status: 'fulfilled', value: data(8) })
})

test('672 slow HTTP error bodies hold slots, errors keep status and message, and failures free capacity', async t => {
  const gate = Promise.withResolvers<void>()
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    const i = calls++
    if (i < 6) return response(async () => {
      await gate.promise
      if (i === 1) return { error: '服务提示' }
      if (i === 2) throw new SyntaxError()
      return { message: '详细提示', error: '备用提示' }
    }, 422)
    if (i === 6) throw new TypeError('network')
    if (i === 7) return response(async () => { throw new SyntaxError('json') })
    return response(async () => data(i))
  })
  const reads = Array.from({ length: 16 }, (_, i) => read(i))
  const all = Promise.allSettled(reads)
  await setImmediate()
  assert.equal(calls, 6)
  gate.resolve()
  const results = await all
  for (const [i, message] of ['详细提示', '服务提示', '加载评论失败'].entries()) {
    await assert.rejects(reads[i], { status: 422, message })
  }
  await assert.rejects(reads[6], TypeError)
  await assert.rejects(reads[7], SyntaxError)
  for (let i = 8; i < reads.length; i++) {
    assert.deepEqual(results[i], { status: 'fulfilled', value: data(i) })
  }
})
