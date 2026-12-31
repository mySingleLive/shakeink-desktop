import assert from "node:assert/strict"
import test from "node:test"
import { detectZhuque } from "../../src/lib/ai-flavor/zhuque"
import type { ZhuqueAction, ZhuqueReply } from "../../desktop/shared/zhuque"

test("朱雀渲染层仅显式调用发送，同步取消、已取消和迟到结果均不可用", async t => {
  const seen: ZhuqueAction[] = [], stopped: string[] = []
  const deferred = Promise.withResolvers<ZhuqueReply>()
  const window = Object.assign(new EventTarget(), {
    desktop: {
      zhuque: async (input: ZhuqueAction) => { seen.push(input); return deferred.promise },
      cancelZhuque: async (id: string) => { stopped.push(id) }
    }
  })
  Object.defineProperty(globalThis, "window", { configurable: true, value: window })
  t.after(() => { Reflect.deleteProperty(globalThis, "window") })
  const revision = crypto.randomUUID()
  await assert.rejects(detectZhuque("甲", revision, AbortSignal.abort()), { name: "AbortError" })
  assert.equal(seen.length, 0)
  const controller = new AbortController()
  const pending = detectZhuque("甲", revision, controller.signal)
  controller.abort()
  assert.ok(seen[0].type === "detect")
  assert.deepEqual(stopped, [seen[0].id])
  const segments = [{ start: 0, end: 1, label: 0 as const, confidence: null }]
  deferred.resolve({ ok: true, status: { state: "available", gateway: "", revision }, segments })
  await assert.rejects(pending, { name: "AbortError" })
  assert.deepEqual(await detectZhuque("甲", revision, new AbortController().signal), segments)
  await assert.rejects(detectZhuque("甲", crypto.randomUUID(), new AbortController().signal))
  window.desktop.zhuque = async () => { throw new Error("sensitive") }
  await assert.rejects(detectZhuque("甲", revision, new AbortController().signal), /朱雀/)
})
