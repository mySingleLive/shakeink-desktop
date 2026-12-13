import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { transformSync } from 'esbuild'

// The real last startup branch of desktop/main/index.ts is extracted and run against
// controlled dependencies so the failure path can be observed without Electron.
const source = ts.createSourceFile('main.ts', readFileSync('desktop/main/index.ts', 'utf8'), ts.ScriptTarget.Latest, true)
const branch = source.statements.at(-1)!
assert.ok(branch && ts.isIfStatement(branch) && branch.getText(source).includes('app.requestSingleInstanceLock()'))
const code = transformSync(branch.getText(source), { loader: 'ts' }).code

function run(overrides: Record<string, unknown> = {}) {
  const trace: string[] = [], errors: string[] = []
  const bindings: Record<string, unknown> = {
    app: { requestSingleInstanceLock: () => true, hasSingleInstanceLock: () => true, whenReady: () => Promise.resolve(), getPath: (key: string) => `/path/${key}`, setPath() {}, quit() { trace.push('quit') }, exit(value: number) { trace.push(`exit:${value}`) } },
    assertNoLegacyBackupRecovery: (_path: string, guard: () => void) => { guard() },
    classifyStartupRecovery: () => ({ kind: 'none' }),
    executeStartupRepair: async () => {},
    selectBrandStartupPaths: () => ({ bootstrap: '/bootstrap', defaultRoot: '/root', encryptionFamily: 'current' }),
    rootRelocationPreflight: () => ({ mode: 'none', pointer: null }),
    launchRootRelocation: async () => {},
    rootMaintenanceRequired: () => false,
    launchRootMaintenance: async () => {},
    inboxLeaseRecoveryRequired: () => false,
    recoverInboxLeaseAutomatically: async () => true,
    launchInboxLeaseRecovery: async () => {},
    recoverWorkLeasesAutomatically: async () => ({ recovered: [], skipped: [] }),
    samePath: (a: string, b: string) => a === b,
    offerConfigReset: async () => { trace.push('reset-offer') },
    launch: async () => { trace.push('ordinary') },
    bootstrapPath: '/bootstrap',
    startupPaths: { bootstrap: '/bootstrap', defaultRoot: '/root', encryptionFamily: 'current' },
    startupSelectionError: null,
    isolatedRoot: null,
    join: (...parts: string[]) => parts.join('/'),
    resolve: (path: string) => path,
    homedir: () => '/home',
    dialog: { showErrorBox: (_title: string, message: string) => { errors.push(message); trace.push('error-box') } },
    BrowserWindow: { getAllWindows: () => [] },
    worker: undefined, service: undefined, window: undefined, repository: undefined, modelService: undefined,
    failedRootCode: null, failedRootPath: null, ordinaryWorkerExited: false, ordinaryWorkerReady: false,
    ...overrides,
  }
  new Function('bindings', `with(bindings){${code}}`)(bindings)
  return { trace, errors, bindings }
}
const tick = async () => { for (let count = 0; count < 30; count++) await new Promise(resolve => setImmediate(resolve)) }

test('WLP-47: a ready worker is closed before it is terminated on the general failure path', async () => {
  const r = run({
    launch: async () => { throw Error('controlled ordinary failure') },
    ordinaryWorkerReady: true,
    service: { call: async (method: string) => { r.trace.push(`service:${method}`); return true } },
    worker: { terminate: async () => { r.trace.push('terminate') } },
  })
  await tick()
  assert.deepEqual(r.trace.filter(entry => entry.startsWith('service:') || entry === 'terminate' || entry.startsWith('exit:')), ['service:close', 'terminate', 'exit:1'])
})

test('WLP-48/49: a worker that never became ready is terminated without a close attempt, and an exited worker is left alone', async () => {
  const notReady = run({
    launch: async () => { throw Error('controlled ordinary failure') },
    ordinaryWorkerReady: false,
    service: { call: async () => { notReady.trace.push('service:close'); return true } },
    worker: { terminate: async () => { notReady.trace.push('terminate') } },
  })
  await tick()
  assert.deepEqual(notReady.trace.filter(entry => entry.startsWith('service:') || entry === 'terminate'), ['terminate'])
  const exited = run({
    launch: async () => { throw Error('controlled ordinary failure') },
    ordinaryWorkerExited: true,
    service: { call: async () => { exited.trace.push('service:close'); return true } },
    worker: { terminate: async () => { exited.trace.push('terminate') } },
  })
  await tick()
  assert.deepEqual(exited.trace.filter(entry => entry.startsWith('service:') || entry === 'terminate'), [])
})

test('WLP-50: the startup-barrier branch still terminates without a close attempt', async () => {
  const r = run({
    launch: async () => { r.bindings.failedRootCode = 'ROOT_STARTUP_FAILED'; throw Error('ROOT_STARTUP_FAILED') },
    ordinaryWorkerReady: true,
    service: { call: async () => { r.trace.push('service:close'); return true } },
    worker: { terminate: async () => { r.trace.push('terminate'); r.bindings.ordinaryWorkerExited = true } },
  })
  await tick()
  assert.deepEqual(r.trace.filter(entry => entry.startsWith('service:') || entry === 'terminate'), ['terminate'])
  assert.deepEqual(r.trace.slice(-1), ['reset-offer'])
})
