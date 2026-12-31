import {verifyMacMenuLocalization} from './macos-menu-localization.mjs'
import {readFile, readdir, lstat, realpath, mkdtemp, writeFile, rm} from 'node:fs/promises'
import {join, relative, resolve, dirname, sep} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'
import {createRequire, isBuiltin} from 'node:module'
import {fileURLToPath, pathToFileURL} from 'node:url'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {gunzipSync} from 'node:zlib'
import {runtimeEntries,verifyRuntimeDependencies} from './runtime-dependencies.mjs'
import {readDatabaseSeed} from '../desktop/shared/database-seed.ts'

const execute = promisify(execFile)
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const inside = (root, path) => path === root || path.startsWith(root + sep)
const entries = runtimeEntries

async function walk(root, directory = root, files = []) {
  for (const name of (await readdir(directory)).sort()) {
    const path = join(directory, name), stat = await lstat(path)
    if (stat.isSymbolicLink()) {
      if (!inside(await realpath(root), await realpath(path))) throw new Error(`包内符号链接指向包外：${relative(root, path)}`)
      files.push({path, link: true})
    } else if (stat.isDirectory()) await walk(root, path, files)
    else if (stat.isFile()) files.push({path, link: false})
    else throw new Error(`包内非普通文件：${relative(root, path)}`)
  }
  return files
}

async function relativeFiles(root) {
  const names = []
  const walk = async (directory, prefix) => {
    for (const name of (await readdir(directory)).sort()) {
      const path = join(directory, name), stat = await lstat(path)
      if (stat.isDirectory()) await walk(path, prefix ? `${prefix}/${name}` : name)
      else if (stat.isFile()) names.push(prefix ? `${prefix}/${name}` : name)
    }
  }
  try { await walk(root, '') } catch (error) { if (error.code !== 'ENOENT') throw error; return null }
  return names
}

export async function verifyProjectResources(project, appRoot) {
  const root = await realpath(appRoot)
  const packaged = (await walk(root)).map(file => relative(root, file.path).split(sep).join('/'))
  const seedResources=['prisma/empty-database.json','prisma/empty-database.tar.gz']
  const allowed = path => entries.includes(path) || path==='dist/runtime-dependencies.json' || seedResources.includes(path) || path.startsWith('out/') || path.startsWith('prisma/migrations/') || path.startsWith('runtime-licenses/') || ['package.json', 'LICENSE', 'THIRD_PARTY_NOTICES.md'].includes(path)
  for (const path of packaged) {
    if (path.endsWith('.map') || /(^|\/)\.env(\.|$)/.test(path) || /\.(db(?:-shm|-wal)?|sqlite3?(?:-shm|-wal)?)$/.test(path) || /(^|\/)PG_VERSION$/.test(path) || /^out\/(?:.*\/)?(?:database|backups|\.(?:xuanxiang|shakeink)(?:-storage)?)\//.test(path)) throw new Error(`包中含禁止的文件：${path}`)
    if (!path.startsWith('node_modules/') && !allowed(path)) throw new Error(`包中含禁止的项目文件：${path}`)
    if (/^node_modules\/.*\/(test|tests|__tests__|example|examples)\//.test(path)) throw new Error(`包中含依赖开发资源：${path}`)
  }
  const expected = [...entries, 'dist/runtime-dependencies.json', ...seedResources, 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'out/index.html', 'out/fonts/noto-sans-sc/NotoSansSC-Regular.ttf.gz', 'out/fonts/noto-sans-sc/LICENSE', 'out/fonts/noto-sans-sc/README.md', 'out/fonts/reader/ZhuqueFangsong-Regular.woff2', 'out/fonts/reader/ZhuqueFangsong-OFL.txt', 'out/fonts/reader/SmileySans-Oblique.woff2', 'out/fonts/reader/SmileySans-OFL.txt', 'out/fonts/reader/LXGWWenKai-Regular.woff2', 'out/fonts/reader/LXGWWenKai-OFL.txt', 'out/fonts/reader/provenance.json', 'out/brand/logo-icon-paper.svg', 'runtime-licenses/provenance.json']
  for (const directory of ['out', 'prisma/migrations', 'runtime-licenses']) for (const file of await walk(join(project, directory))) {
    const path = `${directory}/${relative(join(project, directory), file.path).split(sep).join('/')}`
    // electron-builder excludes Finder metadata even below positive patterns.
    if (!path.endsWith('.map') && !path.endsWith('/.DS_Store') && !expected.includes(path)) expected.push(path)
  }
  if (!expected.some(path => path.startsWith('prisma/migrations/') && path.endsWith('/migration.sql'))) throw new Error('迁移SQL输入缺失')
  for (const path of expected) {
    const actual = await readFile(join(root, path)).catch(error => {throw new Error(`运行资源缺失：${path}`, {cause: error})})
    if (hash(actual) !== hash(await readFile(join(project, path)))) throw new Error(`运行资源与输入不一致：${path}`)
  }
  if (!packaged.some(path => /^out\/_next\/static\/media\/editor\.worker\..+\.js$/.test(path))) throw new Error('Monaco 离线 worker 缺失')
  const pdf=JSON.parse(await readFile(join(project,'desktop/main/novel-import-pdf-resource-manifest.json'),'utf8'))
  for(const [path,sha256] of Object.entries(pdf.files))if(hash(await readFile(join(root,'node_modules/pdfjs-dist',path)))!==sha256)throw new Error('PDF 离线资源缺失或版本不一致')
  const font=await readFile(join(root,'out/fonts/noto-sans-sc/NotoSansSC-Regular.ttf.gz'))
  if(hash(font)!==pdf.fontGzipHash||hash(gunzipSync(font,{maxOutputLength:12*1024*1024}))!==pdf.fontHash)throw new Error('PDF 离线字体身份不一致')
  if(JSON.parse(await readFile(join(root,'node_modules/@napi-rs/canvas/package.json'),'utf8')).version!==pdf.canvasVersion)throw new Error('PDF 原生渲染依赖版本不一致')
  // Slimming negatives (docs/703). A disabled rule is recorded instead of rejected.
  const {slimmingRules,unexpectedCompilerFiles,missingCompilerFiles,unexpectedPdfjsFiles}=await import('./packaging-slimming.mjs')
  const rules=slimmingRules(),runtimeManifest=JSON.parse(await readFile(join(root,'dist/runtime-dependencies.json'),'utf8'))
  const compilerNames=await readdir(join(root,'node_modules/@prisma/client/runtime')).catch(()=>null)
  if(rules.queryCompilers&&compilerNames){
   const unexpected=unexpectedCompilerFiles(compilerNames,runtimeManifest),missing=missingCompilerFiles(compilerNames,runtimeManifest)
   if(unexpected.length||missing.length)throw new Error(`包中查询编译器与运行清单不一致：${[...unexpected.map(name=>`多出 ${name}`),...missing.map(name=>`缺失 ${name}`)].join('、')}`)
  }
  const pdfNames=await relativeFiles(join(root,'node_modules/pdfjs-dist'))
  if(rules.pdfjsUnsealed&&pdfNames){
   const unexpected=unexpectedPdfjsFiles(pdfNames,pdf)
   if(unexpected.length)throw new Error(`包中含未封存的 PDF 资源：${unexpected.join('、')}`)
  }
  return {projectResources: expected.length, packaged}
}

function externalDependencies(source, typescript) {
  const tree = typescript.createSourceFile('bundle.cjs', source, typescript.ScriptTarget.Latest, true, typescript.ScriptKind.JS)
  const names = new Set()
  function visit(node) {
    if (typescript.isCallExpression(node) && node.arguments.length === 1 && typescript.isStringLiteral(node.arguments[0]) && (node.expression.kind === typescript.SyntaxKind.ImportKeyword || (typescript.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      const name = node.arguments[0].text
      if (!name.startsWith('.') && !name.startsWith('/') && !isBuiltin(name) && name !== 'electron') names.add(name)
    }
    typescript.forEachChild(node, visit)
  }
  visit(tree)
  return [...names].sort()
}

export async function inspectPackagedApp(project, appPath) {
  if (process.platform !== 'darwin') throw new Error('当前实际 app 静态验包仅支持 macOS；Windows 留待对应机器验证')
  const app = await realpath(appPath), appRoot = join(app, 'Contents/Resources/app')
  const {stdout} = await execute('/usr/bin/plutil', ['-convert', 'json', '-o', '-', join(app, 'Contents/Info.plist')], {timeout: 10000})
  const info = JSON.parse(stdout)
  const metadata = JSON.parse(await readFile(join(project, 'package.json'), 'utf8'))
  const packagedMetadata = JSON.parse(await readFile(join(appRoot, 'package.json'), 'utf8'))
  for (const [key, value] of Object.entries({CFBundleIdentifier: 'ink.shakeink.desktop', CFBundleName: '玄印写作', CFBundleDisplayName: '玄印写作', CFBundleShortVersionString: metadata.version, CFBundleVersion: metadata.version, CFBundleExecutable: '玄印写作'})) if (info[key] !== value) throw new Error(`实际 Info.plist 错误：${key}`)
  if (packagedMetadata.version !== metadata.version || packagedMetadata.main !== 'dist/main/index.cjs') throw new Error('实际包 metadata 与入口/版本不一致')
  const nativeMenu=await verifyMacMenuLocalization(app)
  const resources = await verifyProjectResources(project, appRoot)
  const runtimeDependencies=await verifyRuntimeDependencies(appRoot)
  if(runtimeDependencies.removed.length)throw new Error('包中含未引用的构建依赖')
  const toolRequire = createRequire(join(project, 'package.json'))
  const typescript = toolRequire('typescript')
  const externalModules = []
  for (const entry of entries) {
    const fromPackage = createRequire(join(appRoot, entry))
    for (const name of externalDependencies(await readFile(join(appRoot, entry), 'utf8'), typescript)) {
      const modulePath = await realpath(fromPackage.resolve(name))
      if (!inside(appRoot, modulePath)) throw new Error(`依赖从包外解析：${entry} -> ${name}`)
      externalModules.push({entry, name, path: relative(appRoot, modulePath)})
    }
  }
  const {compilerKeepSet} = await import('./packaging-slimming.mjs')
  const runtimeManifest = JSON.parse(await readFile(join(appRoot, 'dist/runtime-dependencies.json'), 'utf8'))
  const compilers = compilerKeepSet(runtimeManifest).filter(name => name.endsWith('.wasm-base64.js')).map(name => `@prisma/client/runtime/${name}`)
  for (const name of ['@electric-sql/pglite/dist/pglite.wasm', '@electric-sql/pglite/dist/pglite.data', ...compilers, 'sharp/LICENSE', '@electric-sql/pglite/LICENSE']) {
    if (!(await readFile(join(appRoot, 'node_modules', name))).length) throw new Error(`生产依赖资源空缺：${name}`)
  }
  const binaryPaths = [join(app, 'Contents/MacOS', info.CFBundleExecutable)]
  const files = []
  for (const file of await walk(app)) {
    const path = relative(app, file.path).split(sep).join('/')
    if (file.link) {files.push({path, symbolicLinkTarget: relative(app, await realpath(file.path))}); continue}
    const bytes = await readFile(file.path)
    files.push({path, bytes: bytes.length, sha256: hash(bytes)})
    if (/\.(node|dylib)$/.test(path) || path.endsWith('/Electron Framework')) binaryPaths.push(file.path)
  }
  const architectures = []
  for (const path of binaryPaths) {
    const {stdout} = await execute('/usr/bin/lipo', ['-archs', path], {timeout: 10000})
    if (!stdout.trim().split(/\s+/).includes(process.arch === 'x64' ? 'x86_64' : process.arch)) throw new Error(`实际运行包含错误架构：${relative(app, path)}`)
    architectures.push({path: relative(app, path), architectures: stdout.trim().split(/\s+/)})
  }
  return {format: 'shakeink-macos-static-package-check', schemaVersion: 1, scope: 'Static .app contents and dependencies only; no Electron execution/native acceptance', checkedAt: new Date().toISOString(), app, version: metadata.version, bundleId: info.CFBundleIdentifier, nativeMenu, arch: process.arch, projectResources: resources.projectResources, productionModulesIncludeNextAndPrisma: resources.packaged.includes('node_modules/next/package.json') && resources.packaged.includes('node_modules/prisma/package.json'), externalModules, architectures, files}
}

/** Electron's own locale directories must match the configured language list.
 * macOS keeps them inside the framework; Windows and Linux use a locales folder. */
export async function verifyPackagedLocales(application, platform) {
  const {unexpectedLocaleFiles} = await import('./packaging-slimming.mjs')
  const directory = platform === 'darwin' ? join(application, 'Contents/Frameworks/Electron Framework.framework/Versions/A/Resources') : join(application, 'locales')
  const names = (await readdir(directory)).filter(name => name.endsWith(platform === 'darwin' ? '.lproj' : '.pak'))
  const unexpected = unexpectedLocaleFiles(names, {platform})
  if (unexpected.length) throw new Error(`包中含多余语言包：${unexpected.join('、')}`)
  return {platform, kept: names.sort()}
}

export async function verifyPackagedDependencies(appRoot) {
  // Native mount helpers may return macOS /var aliases. Seal the chosen app
  // root first; resource-file and in-app dependency link checks remain strict.
  appRoot=await realpath(appRoot)
  await readDatabaseSeed(join(appRoot,'prisma/empty-database.json'),join(appRoot,'node_modules/@electric-sql/pglite'))
  const temporary = await mkdtemp(join(tmpdir(), 'shakeink-package-resources-'))
  const {slimmingRules} = await import('./packaging-slimming.mjs')
  const environment = {...process.env, SHAKEINK_SLIMMING_RULES: JSON.stringify(slimmingRules())}
  delete environment.NODE_PATH
  let passed = false
  try {
    const {stdout, stderr} = await execute(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'packaged-resource-probe.cjs'), await realpath(appRoot)], {cwd: temporary, env: environment, timeout: 45000, killSignal: 'SIGKILL', maxBuffer: 2 * 1024 * 1024})
    if (stderr.trim()) throw new Error(`包内资源检查异常：${stderr}`)
    const result = JSON.parse(stdout)
    if (!result.pgliteClosed) throw new Error('包内 PGlite 未正常关闭')
    passed = true
    return {...result, exitCode: 0, forcedTermination: false}
  } catch (error) {
    await writeFile(join(temporary, 'failure.json'), JSON.stringify({error: String(error), stdout: error.stdout, stderr: error.stderr, forcedTermination: !!error.killed, scope: 'Resource probe, not Electron or author data'}, null, 2) + '\n')
    throw new Error(`包内资源检查失败，保留 ${temporary}`, {cause: error})
  } finally {if (passed) await rm(temporary, {recursive: true})}
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const project = dirname(dirname(fileURLToPath(import.meta.url)))
  const app = process.argv[2] ? resolve(process.argv[2]) : join(project, `release/mac-${process.arch}/玄印写作.app`)
  const manifest = await inspectPackagedApp(project, app)
  const dependencies = await verifyPackagedDependencies(join(app, 'Contents/Resources/app'))
  const output = join(project, 'release/package-static-manifest.json')
  await writeFile(output, JSON.stringify({...manifest, dependencies}, null, 2) + '\n')
  console.log(JSON.stringify({passed: true, scope: manifest.scope, version: manifest.version, arch: manifest.arch, files: manifest.files.length, projectResources: manifest.projectResources, externalModules: manifest.externalModules.length, output}, null, 2))
}
