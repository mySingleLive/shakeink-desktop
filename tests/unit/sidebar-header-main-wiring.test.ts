import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

// HA-17：主进程接线守卫。真实行为（缩放/字号 → 按钮位置）由
// tests/unit/traffic-light-position.test.ts 覆盖；这里防止漏掉调用点或构造项。
const lines = readFileSync("desktop/main/index.ts", "utf8").split("\n")

test("HA-17 every zoom application also repositions the system window buttons", () => {
  const sites = lines.map((line, index) => ({ line, index })).filter(({ line }) => line.includes(".setZoomFactor("))
  assert.ok(sites.length >= 4, `expected at least 4 zoom sites, found ${sites.length}`)
  for (const { line, index } of sites) {
    const around = [line, lines[index + 1] ?? ""].join("\n")
    assert.match(around, /applyWindowButtonPosition\(/, `zoom site without button reposition: ${line.trim().slice(0, 90)}`)
  }
})

test("HA-17 the main window passes a darwin-only traffic light position at creation", () => {
  const creation = lines.find(line => line.includes("new BrowserWindow(") && line.includes("trafficLightPosition"))
  assert.ok(creation, "createWindow must pass trafficLightPosition")
  assert.match(creation!, /process\.platform === "darwin" \? \{ trafficLightPosition: trafficLightPosition\(/)
})
