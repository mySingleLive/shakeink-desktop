import test from "node:test"
import assert from "node:assert/strict"

// docs/641 (STW-U06): a layer rendered outside its owner's DOM subtree (a body-level portal) still belongs to that
// owner. Minimal element tree: only `closest` / `contains` for the attribute selector the module uses.
import { registerFloatingLayer, floatingOwner } from "../../src/lib/desktop/floating-layers"

class El {
  parent: El | null = null
  constructor(readonly attrs: Record<string, string> = {}) {}
  add(child: El) { child.parent = this; return child }
  closest(selector: string): El | null {
    const wanted = /^\[([\w-]+)\]$/.exec(selector)?.[1]
    for (let e: El | null = this; e; e = e.parent) if (wanted && wanted in e.attrs) return e
    return null
  }
  contains(other: El | null) { for (let e = other; e; e = e.parent) if (e === this) return true; return false }
}
const h = (el: El) => el as unknown as Element

test("STW-U06: 浮层归属登记（命中 / 未登记 / 容器外 / 注销 / 互不串）", () => {
  const root = {} as unknown as HTMLElement, other = {} as unknown as HTMLElement
  const a = new El({ "data-floating-owner": "" }), card = a.add(new El()), button = card.add(new El())
  const b = new El({ "data-floating-owner": "" }), bChild = b.add(new El())
  const outside = new El()
  assert.equal(floatingOwner(h(button)), null, "未登记的容器不归属任何根")
  const off = registerFloatingLayer(h(a), () => root), off2 = registerFloatingLayer(h(b), () => other)
  try {
    assert.equal(floatingOwner(h(button)), root)
    assert.equal(floatingOwner(h(card)), root, "容器内的中间层")
    assert.equal(floatingOwner(h(a)), root, "容器自身")
    assert.equal(floatingOwner(h(bChild)), other, "两个容器互不串")
    assert.equal(floatingOwner(h(outside)), null, "容器外")
    assert.equal(floatingOwner(null), null)
    assert.equal(floatingOwner(undefined), null)
  } finally { off(); off2() }
  assert.equal(floatingOwner(h(button)), null, "注销后")
})
