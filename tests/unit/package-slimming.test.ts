import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp, mkdir, writeFile, readFile, rm, realpath, readdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join, dirname, resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'

const project = resolve(import.meta.dirname, '../..')
const entries = ['dist/main/index.cjs', 'dist/service/index.cjs', 'dist/preload/index.cjs', 'dist/preload/maintenance.cjs', 'dist/preload/root-relocation.cjs', 'dist/main/novel-import-pdf-worker.cjs']
const sha = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
const execute = promisify(execFile)
const compiler = (name: string) => `node_modules/@prisma/client/runtime/${name}`

type External = {specifier: string, kind: 'require-call' | 'dynamic-import' | 'import-statement'}
type FixtureOptions = {
  externals?: External[]
  dependencies?: Record<string, string>
  files?: Record<string, string>
  packages?: Record<string, unknown>
  sealed?: Record<string, string>
  pdfjsFiles?: Record<string, string>
}

// The existing runtime-closure fixture snapshots the manifest when it creates
// the prune capability, so a slimming fixture must write its own inputs first
// and only then create the capability; the staging directory must be empty at
// that moment and live under <project>/release.
async function slimmingFixture(options: FixtureOptions = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'shakeink-slimming-')))
  const staging = join(root, 'release/new'), app = join(staging, 'resources/app')
  await mkdir(staging, {recursive: true})
  await mkdir(join(root, 'dist'))
  await mkdir(join(root, 'desktop/main'), {recursive: true})
  const manifest = {schemaVersion: 1, entries: entries.map(path => ({path, sha256: sha('module.exports={}\n'), externals: path === entries[0] ? (options.externals ?? []) : []})), embeddedLicenses: []}
  await writeFile(join(root, 'dist/runtime-dependencies.json'), JSON.stringify(manifest))
  const pdfMetadata = JSON.stringify({name: 'pdfjs-dist', version: '6.3.289'})
  const sealed: Record<string, string> = {'package.json': pdfMetadata, ...(options.sealed ?? {})}
  const pdfManifest = {schemaVersion: 1, pdfjsVersion: '6.3.289', canvasVersion: '1.0.10', fontGzipHash: 'a'.repeat(64), fontHash: 'b'.repeat(64), files: Object.fromEntries(Object.entries(sealed).map(([path, content]) => [path, sha(content)]))}
  await writeFile(join(root, 'desktop/main/novel-import-pdf-resource-manifest.json'), JSON.stringify(pdfManifest))
  await mkdir(join(root, 'node_modules/pdfjs-dist'), {recursive: true})
  await writeFile(join(root, 'node_modules/pdfjs-dist/package.json'), pdfMetadata)
  const {createPruneSession} = await import('../../scripts/runtime-dependencies.mjs')
  const session = await createPruneSession(root, staging)
  const put = async (path: string, value: unknown) => {
    const target = join(app, path)
    await mkdir(dirname(target), {recursive: true})
    await writeFile(target, typeof value === 'string' ? value : JSON.stringify(value))
  }
  await put('package.json', {name: 'shakeink', version: '0.2.0', main: entries[0], dependencies: options.dependencies ?? {}})
  for (const path of entries) await put(path, 'module.exports={}\n')
  await put('dist/runtime-dependencies.json', manifest)
  for (const [path, content] of Object.entries(sealed)) await put(`node_modules/pdfjs-dist/${path}`, content)
  for (const [path, content] of Object.entries(options.pdfjsFiles ?? {})) await put(`node_modules/pdfjs-dist/${path}`, content)
  for (const [path, content] of Object.entries(options.files ?? {})) await put(path, content)
  for (const [path, metadata] of Object.entries(options.packages ?? {})) await put(`node_modules/${path}/package.json`, metadata)
  return {root, staging, app, session, manifest, cleanup: () => rm(root, {recursive: true, force: true})}
}

async function prune(fixture: Awaited<ReturnType<typeof slimmingFixture>>, options?: {targetPlatform?: string, hostLibc?: string}) {
  const {prunePackagedDependencies} = await import('../../scripts/runtime-dependencies.mjs')
  return prunePackagedDependencies(fixture.root, fixture.app, fixture.session, options)
}
async function runtimeNames(app: string) {
  return (await readdir(join(app, 'node_modules/@prisma/client/runtime'))).filter(name => name.startsWith('query_compiler')).sort()
}
async function pdfjsNames(app: string) {
  const base = join(app, 'node_modules/pdfjs-dist'), names: string[] = []
  const walk = async (directory: string, prefix: string) => {
    for (const entry of (await readdir(directory, {withFileTypes: true})).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.isDirectory()) await walk(join(directory, entry.name), path)
      else names.push(path)
    }
  }
  await walk(base, '')
  return names.sort()
}
async function withRules<T>(rules: Record<string, boolean>, run: () => Promise<T>): Promise<T> {
  const {configureSlimmingRules, resetSlimmingRules} = await import('../../scripts/packaging-slimming.mjs')
  configureSlimmingRules(rules)
  try { return await run() } finally { resetSlimmingRules() }
}

const prismaPackage = {'@prisma/client': {name: '@prisma/client', version: '7.8.0'}}
const compilerFiles = {
  [compiler('query_compiler_fast_bg.postgresql.js')]: 'loader-pg',
  [compiler('query_compiler_fast_bg.postgresql.wasm-base64.js')]: 'wasm-pg',
  [compiler('query_compiler_fast_bg.postgresql.wasm-base64.mjs')]: 'wasm-pg-mjs',
  [compiler('query_compiler_fast_bg.postgresql.mjs')]: 'loader-pg-mjs',
  [compiler('query_compiler_small_bg.postgresql.wasm-base64.js')]: 'wasm-pg-small',
  [compiler('query_compiler_fast_bg.mysql.wasm-base64.js')]: 'wasm-mysql',
  [compiler('query_compiler_small_bg.sqlite.js')]: 'loader-sqlite',
  [compiler('query_compiler_small_bg.sqlite.wasm-base64.js')]: 'wasm-sqlite',
  [compiler('query_compiler_fast_bg.sqlserver.wasm-base64.mjs')]: 'wasm-sqlserver-mjs',
  [compiler('client.js')]: 'client',
}

test('SLIM-U02 A: 清单引用非 postgresql 编译器时只保留被引用的两个文件', async () => {
  const fixture = await slimmingFixture({
    externals: [
      {specifier: '@prisma/client/runtime/query_compiler_small_bg.sqlite.js', kind: 'dynamic-import'},
      {specifier: '@prisma/client/runtime/query_compiler_small_bg.sqlite.wasm-base64.js', kind: 'dynamic-import'},
    ],
    dependencies: {'@prisma/client': '7.8.0'},
    packages: prismaPackage,
    files: compilerFiles,
  })
  try {
    const result = await prune(fixture)
    assert.deepEqual(await runtimeNames(fixture.app), ['query_compiler_small_bg.sqlite.js', 'query_compiler_small_bg.sqlite.wasm-base64.js'])
    assert.deepEqual(result.prunedFiles.map(item => item.path).sort(), [
      compiler('query_compiler_fast_bg.mysql.wasm-base64.js'),
      compiler('query_compiler_fast_bg.postgresql.js'),
      compiler('query_compiler_fast_bg.postgresql.mjs'),
      compiler('query_compiler_fast_bg.postgresql.wasm-base64.js'),
      compiler('query_compiler_fast_bg.postgresql.wasm-base64.mjs'),
      compiler('query_compiler_fast_bg.sqlserver.wasm-base64.mjs'),
      compiler('query_compiler_small_bg.postgresql.wasm-base64.js'),
    ])
    for (const item of result.prunedFiles) assert.ok(item.bytes > 0, item.path)
    assert.equal(await readFile(join(fixture.app, compiler('client.js')), 'utf8'), 'client')
    assert.deepEqual(Object.keys(JSON.parse(await readFile(join(fixture.app, 'package.json'), 'utf8')).dependencies), ['@prisma/client'])
    const {verifyRuntimeDependencies} = await import('../../scripts/runtime-dependencies.mjs')
    assert.deepEqual((await verifyRuntimeDependencies(fixture.app)).removed, [])
  } finally { await fixture.cleanup() }
})

test('SLIM-U02 B: 生产形态只保留 postgresql fast 的加载器与 wasm-base64', async () => {
  const fixture = await slimmingFixture({
    externals: [
      {specifier: '@prisma/client/runtime/query_compiler_fast_bg.postgresql.js', kind: 'dynamic-import'},
      {specifier: '@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.js', kind: 'dynamic-import'},
    ],
    dependencies: {'@prisma/client': '7.8.0'},
    packages: prismaPackage,
    files: compilerFiles,
  })
  try {
    const result = await prune(fixture)
    assert.deepEqual(await runtimeNames(fixture.app), ['query_compiler_fast_bg.postgresql.js', 'query_compiler_fast_bg.postgresql.wasm-base64.js'])
    assert.equal(result.prunedFiles.length, 7)
  } finally { await fixture.cleanup() }
})

test('SLIM-U02 开关: 关闭 Prisma 规则时不删除任何编译器文件', async () => {
  const fixture = await slimmingFixture({
    externals: [
      {specifier: '@prisma/client/runtime/query_compiler_fast_bg.postgresql.js', kind: 'dynamic-import'},
      {specifier: '@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.js', kind: 'dynamic-import'},
    ],
    dependencies: {'@prisma/client': '7.8.0'},
    packages: prismaPackage,
    files: compilerFiles,
  })
  try {
    await withRules({queryCompilers: false}, async () => { await prune(fixture) })
    assert.equal((await runtimeNames(fixture.app)).length, 9)
  } finally { await fixture.cleanup() }
})

test('SLIM-U03: 清单不含编译器时不删；引用不存在的编译器时在删除前拒绝；capability 不可复用', async () => {
  // The package itself stays referenced; only no query compiler is imported.
  const without = await slimmingFixture({externals: [{specifier: '@prisma/client/runtime/client.js', kind: 'require-call'}], dependencies: {'@prisma/client': '7.8.0'}, packages: prismaPackage, files: compilerFiles})
  try {
    const result = await prune(without)
    assert.equal(result.prunedFiles.filter(item => item.path.includes('query_compiler')).length, 0)
    assert.equal((await runtimeNames(without.app)).length, 9)
  } finally { await without.cleanup() }

  const missing = await slimmingFixture({
    externals: [{specifier: '@prisma/client/runtime/query_compiler_fast_bg.postgresql.js', kind: 'dynamic-import'}, {specifier: '@prisma/client/runtime/query_compiler_fast_bg.absent.wasm-base64.js', kind: 'dynamic-import'}],
    dependencies: {'@prisma/client': '7.8.0'},
    packages: prismaPackage,
    files: compilerFiles,
  })
  try {
    await assert.rejects(prune(missing))
    assert.equal((await runtimeNames(missing.app)).length, 9)
  } finally { await missing.cleanup() }

  const reused = await slimmingFixture({
    externals: [{specifier: '@prisma/client/runtime/query_compiler_fast_bg.postgresql.js', kind: 'dynamic-import'}, {specifier: '@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.js', kind: 'dynamic-import'}],
    dependencies: {'@prisma/client': '7.8.0'},
    packages: prismaPackage,
    files: compilerFiles,
  })
  try {
    await prune(reused)
    await assert.rejects(prune(reused), /capability/)
  } finally { await reused.cleanup() }
})

const pdfjsKeep = {specifier: 'pdfjs-dist/package.json', kind: 'require-call' as const}
const sealedFiles = {'legacy/build/pdf.mjs': 'pdf-main', 'legacy/build/pdf.worker.mjs': 'pdf-worker', 'cmaps/x.bcmap': 'cmap', 'standard_fonts/x.pfb': 'font', 'wasm/x.wasm': 'wasm'}
const unsealedFiles = {'build/pdf.mjs': 'modern', 'web/pdf_viewer.mjs': 'viewer', 'legacy/build/pdf.min.mjs': 'min', 'image_decoders/pdf.image_decoders.mjs': 'decoders', 'iccs/x.icc': 'icc', 'webpack.mjs': 'webpack', 'LICENSE': 'license', 'README.md': 'readme', 'CODE_OF_CONDUCT.md': 'conduct'}

test('SLIM-U04: 只保留封存清单与许可文本；封存文件被篡改时在删除前拒绝；只有 package.json 的夹具不受影响', async () => {
  const fixture = await slimmingFixture({externals: [pdfjsKeep], dependencies: {'pdfjs-dist': '6.3.289'}, sealed: sealedFiles, pdfjsFiles: unsealedFiles})
  try {
    const result = await prune(fixture)
    assert.deepEqual(await pdfjsNames(fixture.app), ['CODE_OF_CONDUCT.md', 'LICENSE', 'README.md', 'cmaps/x.bcmap', 'legacy/build/pdf.mjs', 'legacy/build/pdf.worker.mjs', 'package.json', 'standard_fonts/x.pfb', 'wasm/x.wasm'])
    assert.equal(result.prunedFiles.filter(item => item.path.startsWith('node_modules/pdfjs-dist/')).length, 6)
    // Directories that only held removed files are gone as well.
    assert.deepEqual((await readdir(join(fixture.app, 'node_modules/pdfjs-dist'))).sort(), ['CODE_OF_CONDUCT.md', 'LICENSE', 'README.md', 'cmaps', 'legacy', 'package.json', 'standard_fonts', 'wasm'])
    assert.ok(result.prunedDirectories > 0)
  } finally { await fixture.cleanup() }

  const tampered = await slimmingFixture({externals: [pdfjsKeep], dependencies: {'pdfjs-dist': '6.3.289'}, sealed: sealedFiles, pdfjsFiles: {...unsealedFiles, 'legacy/build/pdf.mjs': 'tampered'}})
  try {
    await assert.rejects(prune(tampered))
    assert.equal((await pdfjsNames(tampered.app)).length, 15)
  } finally { await tampered.cleanup() }

  const minimal = await slimmingFixture({externals: [pdfjsKeep], dependencies: {'pdfjs-dist': '6.3.289'}})
  try {
    const result = await prune(minimal)
    assert.deepEqual(await pdfjsNames(minimal.app), ['package.json'])
    assert.equal(result.prunedFiles.length, 0)
  } finally { await minimal.cleanup() }
})

const libcFixture = (optionalDependencies: Record<string, string>) => slimmingFixture({
  externals: [{specifier: 'root', kind: 'require-call'}, {specifier: 'pdfjs-dist/package.json', kind: 'require-call'}],
  dependencies: {root: '1.0.0', 'pdfjs-dist': '6.3.289'},
  packages: {
    root: {name: 'root', version: '1.0.0', main: 'index.cjs', optionalDependencies},
    musl: {name: 'musl', version: '1.0.0', os: ['linux'], cpu: ['x64'], libc: ['musl']},
    gnu: {name: 'gnu', version: '1.0.0', os: ['linux'], cpu: ['x64'], libc: ['glibc']},
    plain: {name: 'plain', version: '1.0.0', os: ['linux'], cpu: ['x64']},
  },
  files: {'node_modules/root/index.cjs': 'module.exports = 1', 'node_modules/musl/lib.so': 'musl', 'node_modules/gnu/lib.so': 'gnu', 'node_modules/plain/lib.so': 'plain'},
})

test('SLIM-U05: 只有 linux+glibc 目标才移除 musl 变体；宿主未知或非 Linux 时全部保留并记录原因', async () => {
  const glibc = await libcFixture({musl: '1', gnu: '1', plain: '1'})
  try {
    const result = await prune(glibc, {targetPlatform: 'linux', hostLibc: 'glibc'})
    assert.deepEqual(result.removedPackages.map(item => item.path), ['node_modules/musl'])
    assert.ok(result.removedPackages[0].bytes > 0)
    assert.equal(result.libc.targetPlatform, 'linux')
    assert.equal(result.libc.hostLibc, 'glibc')
    await assert.rejects(readdir(join(glibc.app, 'node_modules/musl')))
    assert.deepEqual((await readdir(join(glibc.app, 'node_modules'))).sort(), ['gnu', 'pdfjs-dist', 'plain', 'root'])
  } finally { await glibc.cleanup() }

  for (const options of [{targetPlatform: 'linux', hostLibc: 'unknown'}, {targetPlatform: 'darwin'}]) {
    const kept = await libcFixture({musl: '1', gnu: '1', plain: '1'})
    try {
      const result = await prune(kept, options)
      assert.deepEqual(result.removedPackages, [])
      assert.equal(result.libc.hostLibc, options.hostLibc ?? result.libc.hostLibc)
      assert.ok(result.libc.reason.length > 0)
      assert.deepEqual((await readdir(join(kept.app, 'node_modules'))).sort(), ['gnu', 'musl', 'pdfjs-dist', 'plain', 'root'])
    } finally { await kept.cleanup() }
  }
})

test('SLIM-U05: 父包只剩 musl 变体时整步失败且不删除任何文件', async () => {
  const only = await libcFixture({musl: '1'})
  try {
    await assert.rejects(prune(only, {targetPlatform: 'linux', hostLibc: 'glibc'}))
    assert.deepEqual((await readdir(join(only.app, 'node_modules'))).sort(), ['gnu', 'musl', 'pdfjs-dist', 'plain', 'root'])
  } finally { await only.cleanup() }
})

test('SLIM-U05: 嵌套安装的 musl 变体同样被跳过并删除', async () => {
  const fixture = await slimmingFixture({
    externals: [{specifier: 'root', kind: 'require-call'}, {specifier: 'pdfjs-dist/package.json', kind: 'require-call'}],
    dependencies: {root: '1.0.0', 'pdfjs-dist': '6.3.289'},
    packages: {root: {name: 'root', version: '1.0.0', main: 'index.cjs', optionalDependencies: {musl: '1', gnu: '1'}}},
    files: {
      'node_modules/root/index.cjs': 'module.exports = 1',
      'node_modules/root/node_modules/musl/package.json': JSON.stringify({name: 'musl', version: '1.0.0', os: ['linux'], cpu: ['x64'], libc: ['musl']}),
      'node_modules/root/node_modules/musl/lib.so': 'musl',
      'node_modules/root/node_modules/gnu/package.json': JSON.stringify({name: 'gnu', version: '1.0.0', os: ['linux'], cpu: ['x64'], libc: ['glibc']}),
      'node_modules/root/node_modules/gnu/lib.so': 'gnu',
    },
  })
  try {
    const result = await prune(fixture, {targetPlatform: 'linux', hostLibc: 'glibc'})
    assert.deepEqual(result.skipped, ['node_modules/root/node_modules/musl'])
    assert.deepEqual(result.removedPackages.map(item => item.path), ['node_modules/root/node_modules/musl'])
    await assert.rejects(readdir(join(fixture.app, 'node_modules/root/node_modules/musl')))
    assert.deepEqual((await readdir(join(fixture.app, 'node_modules/root/node_modules'))).sort(), ['gnu'])
  } finally { await fixture.cleanup() }
})

test('SLIM-U05: 环境变量可覆盖规则初始状态（供子进程探针与历史包验证使用）', async () => {
  const script = "const m = await import('./scripts/packaging-slimming.mjs'); console.log(JSON.stringify(m.slimmingRules()))"
  const {stdout} = await execute(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], {cwd: project, timeout: 60000, env: {...process.env, NODE_OPTIONS: '', SHAKEINK_SLIMMING_RULES: '{"queryCompilers":false,"unknown":1}'}})
  assert.deepEqual(JSON.parse(stdout.trim().split('\n').at(-1)!), {queryCompilers: false, pdfjsUnsealed: true, foreignLibc: true})
})

test('SLIM-U05: 纯函数与宿主判定', async () => {
  const {keepsOptionalPackage, detectHostLibc} = await import('../../scripts/packaging-slimming.mjs')
  const musl = {os: ['linux'], cpu: ['x64'], libc: ['musl']}, gnu = {os: ['linux'], cpu: ['x64'], libc: ['glibc']}
  assert.equal(keepsOptionalPackage(musl, {targetPlatform: 'linux', hostLibc: 'glibc'}), false)
  for (const options of [{targetPlatform: 'linux', hostLibc: 'unknown'}, {targetPlatform: 'linux', hostLibc: 'musl'}, {targetPlatform: 'linux', hostLibc: 'not-applicable'}, {targetPlatform: 'darwin', hostLibc: 'glibc'}, {targetPlatform: 'win32', hostLibc: 'not-applicable'}]) assert.equal(keepsOptionalPackage(musl, options), true, JSON.stringify(options))
  for (const metadata of [gnu, {os: ['linux']}, {libc: []}, {libc: 'musl'}, {}]) assert.equal(keepsOptionalPackage(metadata, {targetPlatform: 'linux', hostLibc: 'glibc'}), true)
  assert.notEqual(detectHostLibc(), 'glibc', '本机为 macOS，宿主 libc 不可判定为 glibc')
})

test('SLIM-S: 平台无关纯函数（语言包、编译器、pdfjs）', async () => {
  const {unexpectedLocaleFiles, compilerKeepSet, unexpectedCompilerFiles, missingCompilerFiles, unexpectedPdfjsFiles} = await import('../../scripts/packaging-slimming.mjs')
  assert.deepEqual(unexpectedLocaleFiles(['en.lproj', 'zh_CN.lproj', 'zh.lproj', 'zh_TW.lproj', 'ja.lproj', 'en_GB.lproj', 'af_FEMININE.lproj'], {platform: 'darwin'}), ['zh_TW.lproj', 'ja.lproj', 'en_GB.lproj', 'af_FEMININE.lproj'])
  assert.deepEqual(unexpectedLocaleFiles(['zh-CN.pak', 'en-US.pak', 'ja.pak', 'en-GB.pak', 'zh-TW.pak'], {platform: 'win32'}), ['ja.pak', 'en-GB.pak', 'zh-TW.pak'])
  assert.deepEqual(unexpectedLocaleFiles(['zh-CN.pak', 'en-US.pak'], {platform: 'linux'}), [])
  const manifest = {entries: [{externals: [{specifier: '@prisma/client/runtime/query_compiler_fast_bg.postgresql.js', kind: 'dynamic-import'}, {specifier: '@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.js', kind: 'dynamic-import'}, {specifier: 'sharp', kind: 'require-call'}]}]}
  assert.deepEqual(compilerKeepSet(manifest).sort(), ['query_compiler_fast_bg.postgresql.js', 'query_compiler_fast_bg.postgresql.wasm-base64.js'])
  assert.deepEqual(unexpectedCompilerFiles(['query_compiler_fast_bg.postgresql.js', 'query_compiler_fast_bg.mysql.wasm-base64.js', 'client.js', 'query_compiler_small_bg.postgresql.mjs'], manifest), ['query_compiler_fast_bg.mysql.wasm-base64.js', 'query_compiler_small_bg.postgresql.mjs'])
  assert.deepEqual(missingCompilerFiles(['query_compiler_fast_bg.postgresql.js', 'client.js'], manifest), ['query_compiler_fast_bg.postgresql.wasm-base64.js'])
  // No referenced compiler: nothing to compare against, exactly like the prune step.
  assert.deepEqual(unexpectedCompilerFiles(['query_compiler_fast_bg.postgresql.js'], {entries: [{externals: []}]}), [])
  const pdf = {files: {'package.json': 'a', 'legacy/build/pdf.mjs': 'b', 'cmaps/x.bcmap': 'c'}}
  assert.deepEqual(unexpectedPdfjsFiles(['package.json', 'legacy/build/pdf.mjs', 'cmaps/x.bcmap', 'LICENSE', 'README.md', 'CODE_OF_CONDUCT.md', 'build/pdf.mjs', 'web/pdf_viewer.mjs', 'legacy/build/pdf.min.mjs'], pdf), ['build/pdf.mjs', 'web/pdf_viewer.mjs', 'legacy/build/pdf.min.mjs'])
})

test('SLIM-U11: PDF 封存清单不得修改', async () => {
  assert.equal(sha(await readFile(join(project, 'desktop/main/novel-import-pdf-resource-manifest.json'))), '0ce6cbdc0f9aaf5e4d42e2baf52c426ec24623c78780876a04f8cbdb811c9e04')
})

test('SLIM-U13: 验包与探针不再写死 postgresql 编译器文件名', async () => {
  for (const file of ['scripts/inspect-packaged-app.mjs', 'scripts/packaged-resource-probe.cjs']) {
    assert.equal((await readFile(join(project, file), 'utf8')).includes('query_compiler_fast_bg.postgresql.wasm-base64.js'), false, file)
  }
})


test('SLIM-U05b-A muslPackageName identifies real musl package naming only', async () => {
  const {muslPackageName} = await import('../../scripts/packaging-slimming.mjs')
  for (const name of ['@img/sharp-libvips-linuxmusl-x64', '@img/sharp-linuxmusl-x64', '@napi-rs/canvas-linux-x64-musl', '@next/swc-linux-x64-musl', '@img/sharp-libvips-linuxmusl-arm64', 'sharp-linuxmusl-x64']) assert.equal(muslPackageName(name), true, name)
  for (const value of ['@img/sharp-linux-x64', '@img/sharp-libvips-linux-x64', '@napi-rs/canvas-linux-x64-gnu', '@img/sharp-darwin-arm64', 'sharp', undefined, null, '', 123]) assert.equal(muslPackageName(value), false, String(value))
})

test('SLIM-U05b-B keepsOptionalPackage handles real lock metadata without libc field', async () => {
  const {keepsOptionalPackage} = await import('../../scripts/packaging-slimming.mjs')
  const lock = JSON.parse(await readFile(join(project, 'package-lock.json'), 'utf8')).packages
  const makeMeta = (pkgPath: string, extra: Record<string, unknown> = {}) => {
    const entry = lock[`node_modules/${pkgPath}`]
    assert.ok(entry, `lock entry missing for ${pkgPath}`)
    const meta = {name: pkgPath, ...entry, optional: true, ...extra}
    if (!('libc' in extra)) assert.equal('libc' in meta, false, `${pkgPath} lock metadata unexpectedly has libc`)
    return meta
  }
  const glibcCtx = {targetPlatform: 'linux', hostLibc: 'glibc'}
  for (const name of ['@img/sharp-libvips-linuxmusl-x64', '@img/sharp-linuxmusl-x64', '@napi-rs/canvas-linux-x64-musl']) {
    const m = makeMeta(name)
    assert.equal(keepsOptionalPackage(m, glibcCtx), false, name)
    for (const ctx of [{targetPlatform: 'linux', hostLibc: 'musl'}, {targetPlatform: 'linux', hostLibc: 'unknown'}, {targetPlatform: 'darwin', hostLibc: 'glibc'}, {targetPlatform: 'win32', hostLibc: 'glibc'}]) assert.equal(keepsOptionalPackage(m, ctx), true, JSON.stringify(ctx))
  }
  for (const name of ['@img/sharp-linux-x64', '@img/sharp-libvips-linux-x64', '@napi-rs/canvas-linux-x64-gnu']) {
    for (const ctx of [glibcCtx, {targetPlatform: 'linux', hostLibc: 'musl'}, {targetPlatform: 'linux', hostLibc: 'unknown'}, {targetPlatform: 'darwin', hostLibc: 'glibc'}, {targetPlatform: 'win32', hostLibc: 'glibc'}]) {
      assert.equal(keepsOptionalPackage(makeMeta(name), ctx), true, `${name} ${JSON.stringify(ctx)}`)
    }
  }
  assert.equal(keepsOptionalPackage({name: '@img/sharp-linuxmusl-x64', libc: ['glibc']}, glibcCtx), true)
  assert.equal(keepsOptionalPackage({name: 'x-custom', libc: ['musl']}, glibcCtx), false)
  assert.equal(keepsOptionalPackage({name: '@img/sharp-linuxmusl-x64', libc: []}, glibcCtx), false)
  for (const meta of [{}, {os: ['linux']}, {libc: []}, {libc: 'musl'}]) assert.equal(keepsOptionalPackage(meta, glibcCtx), true)
})

test('SLIM-U05b-C prune removes real-shape musl variants and keeps glibc variants without deleting files prematurely', async () => {
  const fixture = await slimmingFixture({
    externals: [{specifier: 'root', kind: 'require-call'}, {specifier: 'pdfjs-dist/package.json', kind: 'require-call'}],
    dependencies: {root: '1.0.0', 'pdfjs-dist': '6.3.289'},
    packages: {
      root: {name: 'root', version: '1.0.0', main: 'index.cjs', optionalDependencies: {'@img/sharp-libvips-linuxmusl-x64': '1.0.0', '@img/sharp-libvips-linux-x64': '1.0.0'}},
      '@img/sharp-libvips-linuxmusl-x64': {name: '@img/sharp-libvips-linuxmusl-x64', version: '1.0.0', os: ['linux'], cpu: ['x64']},
      '@img/sharp-libvips-linux-x64': {name: '@img/sharp-libvips-linux-x64', version: '1.0.0', os: ['linux'], cpu: ['x64']},
    },
    files: {
      'node_modules/root/index.cjs': 'module.exports=1\n',
      'node_modules/@img/sharp-libvips-linuxmusl-x64/lib.so': 'musl-variant-bytes',
      'node_modules/@img/sharp-libvips-linux-x64/lib.so': 'glibc-variant-bytes',
    },
  })
  try {
    const result = await prune(fixture, {targetPlatform: 'linux', hostLibc: 'glibc'})
    assert.equal(result.libc.applied, true)
    assert.equal(result.libc.reason, 'applied')
    assert.deepEqual(result.skipped, ['node_modules/@img/sharp-libvips-linuxmusl-x64'])
    assert.equal(result.removedPackages.length, 1)
    assert.equal(result.removedPackages[0].path, 'node_modules/@img/sharp-libvips-linuxmusl-x64')
    assert.ok(result.removedPackages[0].bytes > 0)
    await assert.rejects(readdir(join(fixture.app, 'node_modules/@img/sharp-libvips-linuxmusl-x64')))
    assert.equal(await readFile(join(fixture.app, 'node_modules/@img/sharp-libvips-linux-x64/lib.so'), 'utf8'), 'glibc-variant-bytes')
    const {verifyRuntimeDependencies} = await import('../../scripts/runtime-dependencies.mjs')
    const after = await verifyRuntimeDependencies(fixture.app, {targetPlatform: 'linux', hostLibc: 'glibc'})
    assert.deepEqual(after.removed, [])
    assert.deepEqual(after.skipped, [])
  } finally { await fixture.cleanup() }
})
