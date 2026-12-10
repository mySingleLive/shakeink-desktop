// docs/624: open an existing work in the isolated root and screenshot its worldline panel (event table).
import { _electron as electron } from "playwright"
import { homedir } from "node:os"
import { quit } from "./common.mjs"
const [title, out] = process.argv.slice(2)
const ROOT = `${homedir()}/shakeink-test-roots/position-616`
const APP = process.env.SHAKEINK_APP || "/Users/dt_flys/Projects/shakeink-desktop"
const RUNTIME = `${homedir()}/shakeink-test-roots/runtime/LotmVerification.app/Contents/MacOS/Electron`
const app = await electron.launch({ executablePath: RUNTIME, args: [APP], cwd: APP, env: { ...process.env, SHAKEINK_TEST_ROOT: ROOT }, timeout: 90000 })
const page = await app.firstWindow({ timeout: 90000 }); page.setDefaultTimeout(30000)
try {
  await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.unmaximize(); w.setSize(1800, 1200) })
  await page.waitForTimeout(5000)
  for (const name of ["暂不配置", "跳过"]) { const b = page.getByRole("button", { name, exact: true }); if (await b.count()) await b.first().click() }
  await page.getByText(title, { exact: true }).first().click(); await page.waitForTimeout(3000)
  await page.getByText("世界线", { exact: true }).first().click(); await page.waitForTimeout(4000)
  const full = page.getByRole("button", { name: "进入全屏" }); if (await full.count()) { await full.first().click(); await page.waitForTimeout(2000) }
  await page.screenshot({ path: out })
  console.log("shot", out)
} catch (e) { console.error(e); await page.screenshot({ path: out.replace(/\.png$/, "-error.png") }) }
finally { await quit(app).catch(() => {}) }
