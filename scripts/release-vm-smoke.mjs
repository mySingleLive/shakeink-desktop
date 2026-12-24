// Standalone. Run in a fresh hosted guest with the installer output and Playwright only.
import assert from 'node:assert/strict'
import {execFile, spawn} from 'node:child_process'
import {once} from 'node:events'
import {lstat, mkdtemp, realpath, rm, writeFile} from 'node:fs/promises'
import {tmpdir, release, cpus, totalmem} from 'node:os'
import {join, posix, resolve, win32} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'
import {promisify} from 'node:util'

const run = promisify(execFile)

export function launchEnvironment(root, source = process.env) {
  const allowed = /^(PATH|HOME|USER|LOGNAME|SHELL|TMPDIR|TMP|TEMP|LANG|LC_ALL|DISPLAY|XAUTHORITY|XDG_(RUNTIME_DIR|CONFIG_HOME|DATA_HOME|CACHE_HOME|SESSION_TYPE)|DBUS_SESSION_BUS_ADDRESS|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|PATHEXT|USERPROFILE|USERNAME|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES(\(X86\))?|COMMONPROGRAMFILES|HOMEDRIVE|HOMEPATH)$/i
  return {...Object.fromEntries(Object.entries(source).filter(([key]) => allowed.test(key))), SHAKEINK_TEST_ROOT:root}
}

export function checkRuntime(actual, expected) {
  for (const [key, value] of Object.entries({
    platform:expected.platform, arch:expected.arch, version:'0.2.0', packaged:true,
    visible:true, sandbox:true, sandboxDisabled:false, servers:0,
  })) assert.equal(actual[key], value, key)
  const path = expected.platform === 'win32' ? win32 : posix
  const folder = path.dirname(actual.executable)
  if (expected.platform === 'linux') {
    assert.equal(actual.image, expected.executable)
    assert.ok(actual.appDir && path.isAbsolute(actual.appDir))
    assert.equal(folder, actual.appDir)
  } else {
    assert.equal(path.relative(actual.executable, expected.executable), '')
  }
  const appPath = path.join(folder, expected.platform === 'darwin' ? '../Resources/app' : 'resources/app')
  assert.equal(path.relative(actual.appPath, appPath), '')
}

export function checkExit(code, signal) {
  assert.equal(signal, null)
  assert.equal(code, 0)
}

export function themeToSelect(theme) {
  assert.ok(['ink','paper','system'].includes(theme))
  return theme === 'ink' ? 'paper' : 'ink'
}

async function bounded(work, ms) {
  let timer
  try {
    return await Promise.race([work, new Promise((_,reject) => {
      timer = setTimeout(() => reject(Error('timeout')), ms)
    })])
  } finally {clearTimeout(timer)}
}

// All three helpers target only the process we spawned. No app debugging flags,
// desktop screenshots, global key injection or forced exit on the success path.
async function closeVisibleWindow(pid) {
  assert.ok(Number.isSafeInteger(pid) && pid > 0)
  const opts = {timeout:90000}
  if (process.platform === 'win32') {
    await run('powershell.exe', ['-NoProfile','-NonInteractive','-Command', `
      $ErrorActionPreference = 'Stop'
      $p = Get-Process -Id ${pid}
      for ($i=0; $i -lt 120; $i++) {
        $p.Refresh()
        if ($p.HasExited) {exit 1}
        if ($p.MainWindowHandle -ne 0) {
          Start-Sleep -Seconds 2
          if ($p.CloseMainWindow()) {exit 0}
        }
        Start-Sleep -Milliseconds 500
      }
      exit 1`], opts)
  } else if (process.platform === 'darwin') {
    await run('/usr/bin/swift', ['-e', `
      import AppKit
      let pid: pid_t = ${pid}
      for _ in 0..<120 {
        let windows = CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as? [[String: Any]] ?? []
        if windows.contains(where: { ($0[kCGWindowOwnerPID as String] as? Int32) == pid &&
                                    ($0[kCGWindowLayer as String] as? Int) == 0 }) {
          Thread.sleep(forTimeInterval: 2)
          exit(NSRunningApplication(processIdentifier: pid)?.terminate() == true ? 0 : 1)
        }
        Thread.sleep(forTimeInterval: 0.5)
      }
      exit(1)`], opts)
  } else {
    // Xvfb has no window manager. Send the same WM_DELETE_WINDOW client
    // event a window manager would send, allowing Electron to flush and quit.
    await run('/usr/bin/python3', ['-c', `
import subprocess, time
from Xlib import display
from Xlib.protocol.event import ClientMessage
d = display.Display()
for _ in range(120):
    ids = subprocess.run(['xdotool','search','--onlyvisible','--pid','${pid}'],capture_output=True).stdout.split()
    for xid in ids:
        w = d.create_resource_object('window', int(xid))
        g = w.get_geometry()
        if g.width < 760 or g.height < 580: continue
        time.sleep(2)
        w.send_event(ClientMessage(window=w,client_type=d.intern_atom('WM_PROTOCOLS'),
            data=(32,[d.intern_atom('WM_DELETE_WINDOW'),0,0,0,0])))
        d.sync()
        raise SystemExit(0)
    time.sleep(.5)
raise SystemExit(1)`], opts)
  }
}

async function ordinaryLaunch(executable, cwd, root, report) {
  const child = spawn(executable, [], {cwd, env:launchEnvironment(root), stdio:'ignore'})
  const exit = once(child,'exit')
  try {
    const ended = await Promise.race([exit, (async () => {
      for (let i=0; i<180; i++) {
        if (child.exitCode !== null || child.signalCode !== null || !child.pid) throw Error('early exit')
        const marker = await lstat(join(root,'shakeink-app.json')).catch(() => null)
        if (marker?.isFile() && marker.size > 0) return
        await delay(500)
      }
      throw Error('no root marker')
    })()])
    if (ended) {
      report.plain = {args:[], earlyExit:{code:ended[0],signal:ended[1]}}
      throw Error('early exit')
    }
    report.plain = {args:[], isolatedMarker:true}
    report.step = 'ordinary-window'
    await closeVisibleWindow(child.pid)
    report.plain.windowObserved = true
    report.step = 'ordinary-exit'
    const [code, signal] = await bounded(exit, 45000)
    report.plain.exit = {code, signal}
    checkExit(code, signal)
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
  }
}

async function inspectLaunch(executable, cwd, root, evidence, report, savedTheme) {
  const { _electron } = await import('playwright')
  const phase = savedTheme ? 'reopen' : 'first'
  report.step = phase + '-launch'
  const app = await _electron.launch({
    executablePath:executable, args:[], cwd, env:launchEnvironment(root),
    chromiumSandbox:true, timeout:90000,
  })
  const child = app.process()
  const exit = once(child, 'exit')
  const result = {phase, pageErrors:0, crashes:0, httpRequests:0}
  report.launches.push(result)
  try {
    const context = app.context()
    context.setDefaultTimeout(60000)
    context.on('weberror', () => result.pageErrors++)
    context.on('request', request => {if (/^https?:/i.test(request.url())) result.httpRequests++})
    await context.setOffline(true)
    report.step = phase + '-window'
    const page = await app.firstWindow({timeout:90000})
    page.on('crash', () => result.crashes++)
    const dialog = page.getByRole('dialog',{name:'选择主题', exact:true})
    await dialog.waitFor()
    await page.getByRole('button',{name:/^账号菜单/,includeHidden:true}).first().waitFor({state:'attached'})
    assert.equal(page.url(), 'shakeink://app/')
    report.step = phase + '-identity'
    const identity = await app.evaluate(({app,BrowserWindow}) => {
      const main = BrowserWindow.getAllWindows().find(w => w.webContents.getURL() === 'shakeink://app/')
      return {
        platform:process.platform, arch:process.arch, version:app.getVersion(), packaged:app.isPackaged,
        executable:process.execPath, appPath:app.getAppPath(), image:process.env.APPIMAGE, appDir:process.env.APPDIR,
        sandbox:main?.webContents.getLastWebPreferences().sandbox, visible:main?.isVisible(),
        sandboxDisabled:app.commandLine.hasSwitch('no-sandbox') || process.argv.some(a => /^--no-sandbox(?:=|$)/.test(a)),
        servers:process._getActiveHandles().filter(h => h.constructor?.name === 'Server' && h.listening && h.address()?.port).length,
      }
    })
    checkRuntime(identity, {platform:process.platform, arch:process.arch, executable})
    result.identity = {version:identity.version, platform:identity.platform, arch:identity.arch,
      packaged:true, pathVerified:true, sandbox:true, sandboxDisabled:false, visible:true, listeningNodeTcpServers:0}
    report.step = phase + '-workbench'
    const state = await page.evaluate(async () => {
      const b = await window.desktop.bootstrap()
      const r = await fetch('/api/novels')
      const data = await r.json()
      return {root:b.dataRoot, theme:b.settings.appearance.theme, models:b.models.length,
        novels:r.ok && Array.isArray(data.novels) ? data.novels.length : null}
    })
    assert.equal(await realpath(state.root), root)
    assert.equal(state.models, 0)
    assert.equal(state.novels, 0)
    result.workbench = {isolatedRoot:true, protocol:'shakeink', models:0, novels:0, onboarding:'theme'}
    report.step = phase + '-theme'
    result.checkpoint='precondition'
    result.before=['ink','paper','system'].includes(state.theme)?state.theme:'unknown'
    if (savedTheme) assert.equal(state.theme, savedTheme)
    const theme = savedTheme || themeToSelect(state.theme)
    const radio = dialog.getByRole('radio',{name:theme === 'ink' ? '玄墨' : '宣纸', exact:true})
    result.checkpoint='click'
    if (!savedTheme) await radio.click()
    result.checkpoint='wait-appearance-and-persistence'
    await page.waitForFunction(async value => document.documentElement.classList.contains(value)
      && (await window.desktop.bootstrap()).settings.appearance.theme === value, theme)
    result.checkpoint='checked'
    assert.ok(await radio.isChecked())
    result.theme = {before:state.theme, selected:theme}
    result.screenshot = 'vm-' + phase + '.png'
    result.checkpoint='screenshot'
    await page.screenshot({path:join(evidence,result.screenshot)})
    report.step = phase + '-exit'
    await bounded(app.close(), 45000)
    const [code,signal] = await bounded(exit, 10000)
    result.exit = {code,signal}
    checkExit(code,signal)
    assert.equal(result.pageErrors + result.crashes + result.httpRequests, 0)
    return theme
  } catch (error) {
    const message=String(error?.message)
    result.errorKind = ['TimeoutError','AssertionError','TypeError','Error'].includes(error.name) ? error.name : 'other'
    result.reason = ['strict mode violation','Target page, context or browser has been closed','intercepts pointer events','not visible','not stable','detached','Target closed','Timeout','not a checkbox','Execution context was destroyed','Cannot read properties','not a function','has been closed','not attached','not supported','Navigation','unavailable','context was destroyed'].find(x=>message.includes(x))||'other'
    result.method = message.match(/^(page[.][a-zA-Z]+|locator[.][a-zA-Z]+|electronApplication[.][a-zA-Z]+)/)?.[1] || 'other'
    const p=app.windows()[0]
    if (p&&!p.isClosed()&&result.workbench?.isolatedRoot&&result.workbench.models===0&&result.workbench.novels===0) {
      result.observed=await bounded(p.evaluate(async()=>{
        const state=(await window.desktop.bootstrap()).settings.appearance.theme
        return {ink:document.documentElement.classList.contains('ink'),saved:state==='ink',choices:[...document.querySelectorAll('input[type=radio],[role=radio]')].slice(0,3).map(n=>n.checked===true||n.getAttribute('aria-checked')==='true')}
      }),2000).catch(()=>null)
      await p.screenshot({path:join(evidence,'exception.png'),timeout:2500}).catch(()=>{})
    }
    throw error
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
  }
}

async function main() {
  assert.equal(process.env.GITHUB_ACTIONS,'true')
  assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted')
  assert.equal(process.argv.length,4)
  const executable = await realpath(process.argv[2])
  const evidence = await realpath(process.argv[3])
  assert.ok((await lstat(executable)).isFile())
  const cwd = await realpath(await mkdtemp(join(tmpdir(),'shakeink-vm-')))
  const report = {startedAt:new Date().toISOString(), passed:false, step:'ordinary-launch', launches:[],
    guest:{platform:process.platform,arch:process.arch,release:release(),cpus:cpus().length,bytes:totalmem(),
      graphics:process.platform === 'linux' ? 'Xvfb' : process.platform === 'darwin' ? 'AppKit' : 'Win32',
      run:process.env.GITHUB_RUN_ID, attempt:process.env.GITHUB_RUN_ATTEMPT, commit:process.env.GITHUB_SHA,
      sha256:process.env.EXPECTED_SHA256},
    offlineScope:'Renderer context offline after Playwright attaches. Guest networking unchanged.'}
  try {
    await ordinaryLaunch(executable, cwd, join(cwd,'ordinary'), report)
    const root = join(cwd,'interactive')
    const selected = await inspectLaunch(executable, cwd, root, evidence, report)
    await inspectLaunch(executable, cwd, root, evidence, report, selected)
    report.step = 'complete'
    report.passed = true
  } finally {
    console.log('R06',report.step,report.passed ? 'passed' : 'failed')
    report.completedAt = new Date().toISOString()
    await writeFile(join(evidence,'vm-smoke.json'), JSON.stringify(report,null,2)+'\n',{flag:'wx'})
    await rm(cwd,{recursive:true,force:true,maxRetries:3})
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  // Don't expose the app's environment, internal URLs, file paths or raw errors in public logs.
  main().catch(() => {console.error('R06 failed. Check the last stage in vm-smoke.json.'); process.exit(1)})
}
