// docs/646 真机验证：启动真实 Electron，读取系统窗口按钮位置与缩放，并截取窗口。
import { _electron as electron } from "playwright-core"

const app = await electron.launch({ args: ["."], cwd: process.cwd() })
const win = await app.firstWindow()
await win.waitForTimeout(4000)
const info = await app.evaluate(({ BrowserWindow }) => {
  const w = BrowserWindow.getAllWindows()[0]
  return { bounds: w.getBounds(), buttons: w.getWindowButtonPosition(), zoom: w.webContents.getZoomFactor(), platform: process.platform }
})
await win.screenshot({ path: "docs/646-sidebar-header-alignment-evidence/real-electron-646.png" })
console.log(JSON.stringify(info))
await app.close()
