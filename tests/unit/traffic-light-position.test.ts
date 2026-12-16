import assert from "node:assert/strict"
import { test } from "node:test"
import { applyWindowButtonPosition, trafficLightPosition } from "../../desktop/main/traffic-light-position"

// HA-16：期望值按公式独立推导，不调用被测函数自证。
const expected: Record<string, { x: number; y: number }> = {
  "0.75/11": { x: 12, y: 6 }, "0.75/14": { x: 12, y: 10 }, "0.75/24": { x: 12, y: 21 },
  "1/11": { x: 16, y: 10 }, "1/14": { x: 16, y: 15 }, "1/24": { x: 16, y: 31 },
  "1.25/11": { x: 20, y: 15 }, "1.25/14": { x: 20, y: 21 }, "1.25/24": { x: 20, y: 40 },
  "1.5/11": { x: 24, y: 19 }, "1.5/14": { x: 24, y: 26 }, "1.5/24": { x: 24, y: 50 },
  "2/11": { x: 32, y: 28 }, "2/14": { x: 32, y: 37 }, "2/24": { x: 32, y: 68 },
}

test("HA-16 traffic light position keeps the 16px rail and the control centre across zoom and UI font size", () => {
  for (const zoom of [0.75, 1, 1.25, 1.5, 2]) for (const uiFontSize of [11, 14, 24]) {
    assert.deepEqual(trafficLightPosition(zoom, uiFontSize, "darwin"), expected[`${zoom}/${uiFontSize}`], `zoom=${zoom} uiFontSize=${uiFontSize}`)
  }
})

test("HA-16 non-darwin platforms have no system window buttons", () => {
  for (const platform of ["win32", "linux"]) assert.equal(trafficLightPosition(1, 14, platform), null)
})

test("HA-17 applying the position moves a live darwin window and never touches other platforms or dead windows", () => {
  const calls: { x: number; y: number }[] = []
  const live = { isDestroyed: () => false, setWindowButtonPosition: (position: { x: number; y: number }) => calls.push(position) }
  applyWindowButtonPosition(live, { zoom: 1.5, uiFontSize: 24 }, "darwin")
  assert.deepEqual(calls, [{ x: 24, y: 50 }])
  applyWindowButtonPosition(live, { zoom: 1, uiFontSize: 14 }, "win32")
  applyWindowButtonPosition(live, { zoom: 1, uiFontSize: 14 }, "linux")
  applyWindowButtonPosition(null, { zoom: 1, uiFontSize: 14 }, "darwin")
  applyWindowButtonPosition({ isDestroyed: () => true, setWindowButtonPosition: () => assert.fail("destroyed window") }, { zoom: 1, uiFontSize: 14 }, "darwin")
  assert.deepEqual(calls, [{ x: 24, y: 50 }], "only the live darwin window is moved")
})
