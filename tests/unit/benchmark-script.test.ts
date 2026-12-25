import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

const golden = JSON.parse(readFileSync(new URL("../fixtures/benchmark-report-keys.json", import.meta.url), "utf8")) as { top: string[]; medians: string[]; run: string[] }
const benchmarkModuleUrl = new URL("../../scripts/benchmark-release.mjs", import.meta.url).href

test("BENCH-01: importing benchmark-release.mjs is side-effect free and exposes functions", () => {
  const isolated = mkdtempSync(join(tmpdir(), "shakeink-benchmark-import-"))
  try {
    const result = spawnSync(process.execPath, ["--input-type=module", "--eval", `const m=await import(${JSON.stringify(benchmarkModuleUrl)});console.log(JSON.stringify(Object.keys(m)))`], { cwd: isolated, encoding: "utf8", timeout: 10000 })
    assert.equal(result.error, undefined)
    assert.equal(result.signal, null)
    assert.equal(result.status, 0, result.stderr)
    const lines = String(result.stdout).trim().split("\n").filter(Boolean)
    const names = JSON.parse(lines[lines.length - 1]) as string[]
    for (const name of ["createReport", "measurePackagedRun", "summarizeReport"]) assert.ok(names.includes(name), `missing export ${name}`)
    assert.deepEqual(readdirSync(isolated), [])
  } finally {
    rmSync(isolated, { recursive: true, force: true })
  }
})

test("BENCH-02: createReport keys include the released benchmark golden top-level keys", async () => {
  const { createReport } = await import("../../scripts/benchmark-release.mjs")
  const report = createReport("/nonexistent")
  const keys = new Set(Object.keys(report))
  for (const key of golden.top) assert.ok(keys.has(key), `missing top-level key ${key}`)
})

test("BENCH-03: summarizeReport returns numeric medians including the golden median keys", async () => {
  const { summarizeReport } = await import("../../scripts/benchmark-release.mjs")
  const runA = { readyMs: 1000, workingSetKiB: 500000, scriptBytes: 4000000, longTaskMs: 120 }
  const runB = { readyMs: 1200, workingSetKiB: 520000, scriptBytes: 4100000, longTaskMs: 160 }
  const summary = summarizeReport([runA, runB])
  assert.ok(Object.keys(summary).includes("medians"), "summarizeReport must return a medians key")
  for (const key of golden.medians) {
    assert.ok(Object.prototype.hasOwnProperty.call(summary.medians, key), `missing median key ${key}`)
    const value = summary.medians[key]
    assert.equal(typeof value, "number")
    assert.ok(Number.isFinite(value))
  }
})
