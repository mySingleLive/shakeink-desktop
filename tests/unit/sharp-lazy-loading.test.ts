import test from 'node:test'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {existsSync, readFileSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {build} from 'esbuild'
import ts from 'typescript'

const project = resolve(import.meta.dirname, '../..')
const execute = promisify(execFile)
const sites = [
  'desktop/main/image-generation.ts',
  'desktop/main/preview-image.ts',
  'desktop/main/avatar-assets.ts',
  'desktop/service/workspace-assets.ts',
  'desktop/handlers/chat/images.ts',
  'desktop/service/chat-attachments.ts',
  'desktop/service/database/application-restore.ts',
  'src/lib/services/scene-image.ts',
]
const guards: Record<string, string[]> = {
  'desktop/main/image-generation.ts': ['!bytes.length || bytes.length > 10 * 1024 * 1024'],
  'desktop/main/preview-image.ts': ['signature(bytes)', 'async function pixelDigest'],
  'desktop/main/avatar-assets.ts': ['supportedSignature(source)'],
  'desktop/service/workspace-assets.ts': ['!input.length||input.length>MAX_BYTES'],
  'desktop/handlers/chat/images.ts': ['readAttachment(userId, reference)'],
  'desktop/service/chat-attachments.ts': ['rasterFormat(bytes)'],
  'desktop/service/database/application-restore.ts': ['readBoundedBytes(directory,avatar.path', 'readBoundedBytes(original.directory,avatar.path'],
  'src/lib/services/scene-image.ts': ['buffer.length > 10 * 1024 * 1024'],
}
const probe = join(project, 'tests/fixtures/sharp-load-failure-probe.ts')
const childEnvironment = {...process.env, NODE_OPTIONS: ''}

test('SLIM-U06: 加载器默认解析真实 sharp，并发返回同一 Promise，失败不缓存', async () => {
  const {loadSharp} = await import('../../desktop/shared/sharp')
  const sharp = await loadSharp()
  const png = await sharp({create: {width: 2, height: 3, channels: 4, background: '#ffffff'}}).png().toBuffer()
  const metadata = await sharp(png).metadata()
  assert.equal(metadata.format, 'png'); assert.equal(metadata.width, 2); assert.equal(metadata.height, 3)
  assert.equal(sharp.versions.sharp, JSON.parse(readFileSync(join(project, 'node_modules/sharp/package.json'), 'utf8')).version)
  assert.strictEqual(loadSharp(), loadSharp())
  // A cold module must hand the same promise to concurrent callers (own
  // process), and a failed load must not stay cached (another own process).
  const identity = "const m = await import('./desktop/shared/sharp.ts'); const first = m.loadSharp(), second = m.loadSharp(); console.log(JSON.stringify({same: first === second}))"
  const failure = "const m = await import('./desktop/shared/sharp.ts'); let n = 0; try { await m.loadSharp(async () => { n++; throw new Error('LOAD_FAILED') }) } catch (error) { if (String(error.message) !== 'LOAD_FAILED') throw error } const ok = await m.loadSharp(async () => { n++; return {ok: true} }); console.log(JSON.stringify({n, ok}))"
  const cold = await execute(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', identity], {cwd: project, timeout: 60000, env: childEnvironment})
  assert.deepEqual(JSON.parse(cold.stdout.trim().split('\n').at(-1)!), {same: true})
  const retry = await execute(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', failure], {cwd: project, timeout: 60000, env: childEnvironment})
  assert.deepEqual(JSON.parse(retry.stdout.trim().split('\n').at(-1)!), {n: 2, ok: {ok: true}})
})

test('SLIM-U07: 两入口产物不再静态 require sharp，源码只保留类型导入', {timeout: 240000}, async () => {
  const {bundleNextServer} = await import('../../scripts/runtime-dependencies.mjs')
  const common = {bundle: true, platform: 'node', target: 'node24', format: 'cjs', sourcemap: true, metafile: true, packages: 'external', define: {'import.meta.url': '__desktopImportMetaUrl'}, banner: {js: 'var __desktopImportMetaUrl = require("node:url").pathToFileURL(__filename).href;'}, write: false, logLevel: 'silent'} as const
  const results = [
    await build({...common, entryPoints: ['desktop/main/index.ts']}),
    await build({...common, plugins: [bundleNextServer(project)], entryPoints: ['desktop/service/index.ts']}),
  ]
  for (const result of results) {
    const text = result.outputFiles.filter(file => !file.path.endsWith('.map')).map(file => file.text).join('\n')
    assert.equal(text.includes('require("sharp")'), false)
    assert.equal(text.includes('import("sharp")'), true)
    const kinds = Object.values(result.metafile!.outputs).flatMap(output => output.imports).filter(item => item.external && item.path === 'sharp').map(item => item.kind)
    assert.ok(kinds.length > 0)
    assert.deepEqual([...new Set(kinds)], ['dynamic-import'])
  }
  const built = ['dist/main/index.cjs', 'dist/service/index.cjs', 'dist/runtime-dependencies.json'].map(file => join(project, file))
  if (built.every(existsSync)) {
    for (const file of built.slice(0, 2)) {
      const text = readFileSync(file, 'utf8')
      assert.equal(text.includes('require("sharp")'), false, file)
      assert.equal(text.includes('import("sharp")'), true, file)
    }
    const manifest = JSON.parse(readFileSync(built[2], 'utf8'))
    for (const entry of manifest.entries) for (const external of entry.externals) if (external.specifier === 'sharp') assert.equal(external.kind, 'dynamic-import')
  }
  for (const file of sites) {
    const source = ts.createSourceFile(file, readFileSync(join(project, file), 'utf8'), ts.ScriptTarget.Latest, true)
    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.moduleSpecifier.text !== 'sharp') continue
      assert.equal(statement.importClause?.isTypeOnly === true, true, `${file} 只能类型导入 sharp`)
    }
  }
  for (const file of ['desktop/main/image-generation.ts', 'desktop/main/avatar-assets.ts']) {
    const text = readFileSync(join(project, file), 'utf8')
    assert.match(text, /import type \{[^}]*\} from ["']sharp["']/)
    assert.equal(/sharp\.(Metadata|OutputInfo)/.test(text), false, file)
  }
})

function enclosingBlock(node: ts.Node): ts.Block | undefined {
  let current: ts.Node | undefined = node.parent
  while (current && !ts.isBlock(current)) current = current.parent
  return current as ts.Block | undefined
}
function enclosingFunction(node: ts.Node): ts.Node | undefined {
  let current: ts.Node | undefined = node.parent
  while (current && !(ts.isFunctionDeclaration(current) || ts.isFunctionExpression(current) || ts.isArrowFunction(current) || ts.isMethodDeclaration(current))) current = current.parent
  return current
}
function statementIn(block: ts.Block, node: ts.Node): ts.Statement {
  let current: ts.Node = node
  while (current.parent && current.parent !== block) current = current.parent
  return current as ts.Statement
}
function hasCall(node: ts.Node, name: string): boolean {
  let found = false
  const visit = (child: ts.Node) => {
    if (ts.isCallExpression(child) && ts.isIdentifier(child.expression) && child.expression.text === name) found = true
    ts.forEachChild(child, visit)
  }
  visit(node)
  return found
}
function hasBoundary(node: ts.Node): boolean {
  let found = false
  const visit = (child: ts.Node) => {
    if (ts.isFunctionDeclaration(child) || ts.isFunctionExpression(child) || ts.isArrowFunction(child) || ts.isClassDeclaration(child) || ts.isClassExpression(child) || ts.isTryStatement(child)) found = true
    ts.forEachChild(child, visit)
  }
  visit(node)
  return found
}

test('SLIM-U09: 每个 sharp( 调用之前、同一语句块内存在 loadSharp()，其间没有函数、类或内层 try，前置守卫仍在前面', () => {
  for (const file of sites) {
    const text = readFileSync(join(project, file), 'utf8')
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
    const sharpCalls: ts.CallExpression[] = []
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'sharp') sharpCalls.push(node)
      ts.forEachChild(node, visit)
    }
    visit(source)
    assert.ok(sharpCalls.length > 0, file)
    for (const call of sharpCalls) {
      const block = enclosingBlock(call)
      assert.ok(block, `${file}: sharp( 调用没有所在语句块`)
      const statement = statementIn(block, call)
      const before = block.statements.filter(item => item.pos < statement.pos)
      const loaderIndex = before.findIndex(item => hasCall(item, 'loadSharp'))
      assert.ok(loaderIndex >= 0, `${file}: 同一语句块内、sharp( 之前没有 loadSharp()`)
      for (const between of before.slice(loaderIndex + 1)) assert.equal(hasBoundary(between), false, `${file}: loadSharp() 与 sharp( 之间出现函数、类或内层 try`)
      assert.equal(hasBoundary(before[loaderIndex]), false, `${file}: loadSharp() 位于函数、类或 try 内部`)
      assert.equal(hasBoundary(statement), false, `${file}: sharp( 位于嵌套函数或内层 try 内`)
      const loader = before[loaderIndex]
      const fn = enclosingFunction(call)
      assert.ok(fn, `${file}: sharp( 调用没有所在函数`)
      const head = text.slice(fn.getStart(source), loader.getStart(source))
      assert.ok(guards[file].some(guard => head.includes(guard)), `${file}: 前置守卫不在 loadSharp() 之前`)
    }
  }
})

type ProbeResult = {ok: boolean, value?: unknown, error?: {name: string, code: unknown, message: string, status: unknown, constructor: string | null}, phaseCalls: number, calls: number}
async function runProbe(entry: string, mode: 'A' | 'B' | 'C'): Promise<ProbeResult> {
  const {stdout} = await execute(process.execPath, ['--experimental-test-module-mocks', '--import', 'tsx', probe, entry, mode], {cwd: project, timeout: 120000, maxBuffer: 4 * 1024 * 1024, env: childEnvironment})
  const line = stdout.split('\n').find(item => item.startsWith('PROBE '))
  assert.ok(line, `${entry}/${mode}: 探针没有输出结果`)
  return JSON.parse(line.slice(6)) as ProbeResult
}
type Expectation = {
  failure: (result: ProbeResult) => boolean
  success: (value: any) => boolean
  label: string
}
const expectations: Record<string, Expectation> = {
  generateMainImage: {label: 'IMAGE_RESPONSE_INVALID', failure: r => !r.ok && String(r.error?.message).includes('IMAGE_RESPONSE_INVALID'), success: v => v.kind === 'generated' && v.equalsPng === true && v.mimeType === 'image/png'},
  previewRun: {label: '"failed"', failure: r => r.ok && r.value === 'failed', success: v => v === 'copied'},
  previewMatches: {label: 'false', failure: r => r.ok && r.value === false, success: v => v === true},
  avatarStage: {label: 'AvatarAssetError INVALID_IMAGE', failure: r => !r.ok && r.error?.code === 'INVALID_IMAGE' && r.error?.constructor === 'AvatarAssetError', success: v => typeof v.draftId === 'string' && v.hasPreview === true && v.width > 0 && v.height > 0},
  workspaceSave: {label: '图片类型或内容无效', failure: r => !r.ok && r.error?.message === '图片类型或内容无效，请选择可解码的PNG、JPEG、WebP、GIF', success: v => v.mime === 'image/png' && typeof v.filename === 'string'},
  workspaceImport: {label: '图片内容有误或像素过大', failure: r => !r.ok && r.error?.message === '图片内容有误或像素过大', success: v => v.mime === 'image/png' && typeof v.filename === 'string'},
  chatImages: {label: 'unavailable()', failure: r => !r.ok && typeof r.error?.message === 'string' && r.error.message.length > 0, success: v => v.parts === 1 && v.mediaTypes[0] === 'image/jpeg'},
  normalizeAttachment: {label: '图片内容有误或像素过大', failure: r => !r.ok && r.error?.message === '图片内容有误或像素过大', success: v => v.kind === 'buffer' && v.equalsPng === true},
  decodeSceneImage: {label: 'ContentError INVALID_IMAGE 400', failure: r => !r.ok && r.error?.code === 'INVALID_IMAGE' && r.error?.status === 400 && r.error?.constructor === 'ContentError', success: v => v.extension === 'png' && v.mime === 'image/png'},
}
for (const [entry, expectation] of Object.entries(expectations)) {
  test(`SLIM-U09b ${entry}: 加载失败与解码失败映射一致（${expectation.label}），真实 sharp 成功`, {timeout: 240000}, async () => {
    const load = await runProbe(entry, 'A'), decode = await runProbe(entry, 'B'), real = await runProbe(entry, 'C')
    for (const [mode, result] of [['A', load], ['B', decode], ['C', real]] as const) assert.ok(result.phaseCalls >= 1, `${entry}/${mode}: loadSharp 未被调用`)
    assert.ok(expectation.failure(load), `${entry}/A: ${JSON.stringify(load)}`)
    assert.ok(expectation.failure(decode), `${entry}/B: ${JSON.stringify(decode)}`)
    const strip = (result: ProbeResult) => JSON.stringify({ok: result.ok, value: result.value, error: result.error})
    assert.equal(strip(load), strip(decode), `${entry}: 加载失败与解码失败的结果不同`)
    assert.ok(real.ok && expectation.success(real.value), `${entry}/C: ${JSON.stringify(real)}`)
  })
}
