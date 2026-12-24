import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, readdir, realpath, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { test } from "node:test"
import { _electron as electron } from "playwright-core"

test("macOS Chromium starts with a new session and reopens an empty shared dictionary cache", {
  skip: process.platform !== "darwin", timeout: 150_000,
}, async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "shakeink-cache-")))
  const root = join(directory, "data")
  const session = join(root, "session")
  const cache = join(session, "Shared Dictionary", "cache")
  const errors: string[][] = []
  try {
    execFileSync(process.execPath, ["--disable-wasm-trap-handler", "--import", "tsx", "scripts/seed-electron-fixture.ts", directory], { stdio: "pipe" })
    await assert.rejects(readdir(cache), { code: "ENOENT" })
    for (const restart of [false, true]) {
      if (restart) {
        await mkdir(cache, { recursive: true, mode: 0o700 })
        assert.deepEqual(await readdir(cache), [])
      }
      const instance = await electron.launch({
        args: [resolve(".")], chromiumSandbox: true,
        env: { ...process.env, SHAKEINK_TEST_ROOT: root }, timeout: 45_000,
      })
      const stderr: string[] = []
      instance.process().stderr!.on("data", chunk => stderr.push(chunk.toString()))
      try {
        const page = await instance.firstWindow({ timeout: 45_000 })
        // Don't close the window while the draft session is still initializing on the loading screen.
        await page.getByText("桌面验收夹具", { exact: true }).first().waitFor({ timeout: 45_000 })
        assert.equal(new URL(page.url()).protocol, "shakeink:")
        assert.equal(await page.evaluate(async () => (await window.desktop!.bootstrap()).dataRoot), root)
        const state = await instance.evaluate(({ app, BrowserWindow, session }) => {
          const pid = BrowserWindow.getAllWindows()[0].webContents.getOSProcessId()
          return {
            session: app.getPath("sessionData"),
            storage: session.defaultSession.storagePath,
            disabled: app.commandLine.getSwitchValue("disable-features").split(","),
            sandboxed: app.getAppMetrics().find(entry => entry.pid === pid)?.sandboxed,
            forbidden: ["disable-http-cache", "disable-cache", "disable-logging", "no-sandbox"].filter(flag => app.commandLine.hasSwitch(flag)),
          }
        })
        assert.equal(state.session, session)
        assert.equal(state.storage, session)
        assert.equal(state.sandboxed, true)
        assert.deepEqual(state.forbidden, [])
        // Playwright's Electron loader sets its own list in process before the app runs.
        assert.ok(state.disabled.includes("Translate"))
        assert.equal(state.disabled.filter(name => name === "CompressionDictionaryTransport").length, 1)
        if (restart) assert.equal(await page.evaluate(() => localStorage.getItem("cache-test")), "preserved")
        else await page.evaluate(() => localStorage.setItem("cache-test", "preserved"))
      } finally {
        await instance.close()
      }
      // Keep diagnostic categories only, never paths or unrelated application output.
      errors.push(stderr.join("").match(/net[\\/]disk_cache|Failed to write a new fake index|Simple Cache Backend|Unable to create cache|Failed to create directory(?=: .*Shared Dictionary)/gi) ?? [])
    }
    assert.deepEqual(errors, [[], []])
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
