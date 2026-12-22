import assert from "node:assert/strict"
import { test } from "node:test"
import { configureChromiumCache } from "../../desktop/main/chromium-cache"

const feature = "CompressionDictionaryTransport"

function commandLine(disabled = "") {
  const writes: string[] = []
  return {
    writes,
    getSwitchValue(name: string) {
      assert.equal(name, "disable-features")
      return disabled
    },
    appendSwitch(name: string, value = "") {
      assert.equal(name, "disable-features")
      writes.push(disabled = value)
    },
  }
}

test("macOS only disables the shared dictionary transport and preserves other feature entries", () => {
  for (const existing of ["", "First,Other<Trial,Another", "CompressionDictionaryTransportBackend"]) {
    const flags = commandLine(existing)
    configureChromiumCache(flags, "darwin")
    configureChromiumCache(flags, "darwin")
    assert.deepEqual(flags.writes, [existing ? existing + "," + feature : feature])
  }
})

test("existing shared dictionary exclusions are left intact, including field trials", () => {
  for (const suffix of ["", "<Trial"]) {
    const flags = commandLine("First, " + feature + suffix + ",Last")
    configureChromiumCache(flags, "darwin")
    assert.deepEqual(flags.writes, [])
  }
})

test("other platforms keep Chromium defaults", () => {
  for (const platform of ["win32", "linux"] as const) {
    const flags = commandLine("First,Last")
    configureChromiumCache(flags, platform)
    assert.deepEqual(flags.writes, [])
  }
})
