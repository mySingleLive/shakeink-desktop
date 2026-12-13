// docs/630 §4.11: licence inventory for renderer-only libraries. The renderer is a static export, so these
// packages are bundled into out/ and pruned from the packaged node_modules; their licences are copied here.
// The runtime dependency closure is read from package-lock.json; an unknown licence or a missing licence
// file fails the build.
import { copyFile, lstat, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { dirname, join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'

export const RENDERER_ROOTS = [
  '@codemirror/state', '@codemirror/view', '@codemirror/commands', '@codemirror/language', '@codemirror/lang-markdown',
  '@lezer/markdown', '@lezer/highlight', '@lezer/common', 'mermaid', 'katex',
]

/** Allowed licence expressions → the licence this project uses the package under (project is GPL-3.0-only). */
export const ALLOWED_LICENSES = {
  'MIT': 'MIT', 'ISC': 'ISC', 'BSD-2-Clause': 'BSD-2-Clause', 'BSD-3-Clause': 'BSD-3-Clause', 'Apache-2.0': 'Apache-2.0',
  '0BSD': '0BSD', 'Unlicense': 'Unlicense',
  '(MPL-2.0 OR Apache-2.0)': 'Apache-2.0',
  'EPL-2.0 OR GPL-3.0-or-later': 'GPL-3.0-or-later',
}
/** Packages whose package.json has no licence field; the elected licence is checked against the licence file text. */
const LICENSE_FILE_ONLY = { khroma: { license: 'MIT', mustContain: /MIT License|Permission is hereby granted, free of charge/ } }
// Same names as runtime-dependencies.mjs, plus third-party notices (mermaid's dist bundles code under its own notices).
const LICENSE_FILE = /^(licen[cs]e|notice|copying|third[-_]party[-_]notices?)([.-].*)?$/i

const sha = bytes => createHash('sha256').update(bytes).digest('hex')

/** Resolves `name` required from lock path `from` the way Node does (nearest node_modules upwards). */
function resolve(packages, from, name) {
  let base = from
  for (;;) {
    const candidate = base ? `${base}/node_modules/${name}` : `node_modules/${name}`
    if (packages[candidate]) return candidate
    if (!base) return null
    const cut = base.lastIndexOf('/node_modules/')
    base = cut < 0 ? '' : base.slice(0, cut)
  }
}

/**
 * Runtime dependency closure of `roots` → Map(lockPath → { name, version, license, path, optional }).
 * Follows dependencies, optional dependencies and peer dependencies (resolved from the requiring package, as npm
 * installs them); an optional dependency or optional peer that is not in the lock is skipped.
 */
export function rendererClosure(lock, roots = RENDERER_ROOTS) {
  const packages = lock.packages ?? {}
  const out = new Map(), queue = []
  for (const root of roots) {
    const path = resolve(packages, '', root)
    if (!path) throw Error(`渲染层依赖未安装：${root}`)
    queue.push(path)
  }
  while (queue.length) {
    const path = queue.shift()
    if (out.has(path)) continue
    const entry = packages[path]
    if (entry.dev) throw Error(`渲染层依赖被锁文件标为开发依赖：${path}`)
    const name = entry.name ?? path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length)
    out.set(path, { name, version: entry.version, license: entry.license ?? null, path, optional: !!entry.optional })
    const optional = new Set([...Object.keys(entry.optionalDependencies ?? {}),
      ...Object.entries(entry.peerDependenciesMeta ?? {}).filter(([, meta]) => meta?.optional).map(([dep]) => dep)])
    for (const dep of new Set([...Object.keys(entry.dependencies ?? {}), ...Object.keys(entry.optionalDependencies ?? {}), ...Object.keys(entry.peerDependencies ?? {})])) {
      const target = resolve(packages, path, dep)
      if (target) queue.push(target)
      else if (!optional.has(dep)) throw Error(`锁文件中找不到 ${name} 的依赖 ${dep}`)
    }
  }
  return out
}

/** Number of installed copies of a package anywhere in the lock (e.g. @codemirror/state must be 1). */
export function lockCopies(lock, name) {
  return Object.keys(lock.packages ?? {}).filter(path => path === `node_modules/${name}` || path.endsWith(`/node_modules/${name}`)).length
}

function normalizeLicense(value) {
  if (!value) return null
  if (typeof value === 'string') return value.trim()
  if (Array.isArray(value)) return value.map(v => (typeof v === 'string' ? v : v.type)).join(' OR ')
  return value.type ?? null
}

/**
 * Empties `outDir` (default runtime-licenses/renderer), copies every licence file of the closure there and writes
 * inventory.json. A name@version installed at several paths is listed once (their licence files must match); an
 * optional package that is not installed on this machine is skipped, any other missing package fails with its name.
 * Returns provenance resources ({ source, packagedPath, sha256 }) and the inventory.
 */
export async function collectRendererLicenses(project, { roots = RENDERER_ROOTS, outDir = join(project, 'runtime-licenses/renderer') } = {}) {
  const lock = JSON.parse(await readFile(join(project, 'package-lock.json'), 'utf8'))
  const closure = rendererClosure(lock, roots)
  /** @type {{ format: string, schemaVersion: number, roots: string[], packages: { name: string, version: string, declared: string | null, license: string, files: { source: string, packagedPath: string, sha256: string }[] }[] }} */
  const inventory = { format: 'shakeink-renderer-licenses', schemaVersion: 1, roots, packages: [] }
  const resources = []
  await rm(outDir, { recursive: true, force: true })
  /** id → licence files (name → sha256) of the copy already listed. */
  const listed = new Map()
  for (const entry of [...closure.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version) || a.path.localeCompare(b.path))) {
    const id = `${entry.name}@${entry.version}`
    const dir = join(project, entry.path)
    const installed = await lstat(join(dir, 'package.json')).then(() => true, () => false)
    if (!installed) {
      if (entry.optional) continue
      throw Error(`${id} 未安装（${entry.path}）`)
    }
    const names = []
    for (const name of (await readdir(dir)).filter(name => LICENSE_FILE.test(name)).sort()) if ((await lstat(join(dir, name))).isFile()) names.push(name)
    if (!names.length) throw Error(`${id} 缺少 licence file`)
    const hashes = Object.fromEntries(await Promise.all(names.map(async name => [name, sha(await readFile(join(dir, name)))])))
    if (listed.has(id)) {
      if (JSON.stringify(listed.get(id)) !== JSON.stringify(hashes)) throw Error(`${id} 的多份安装（${entry.path}）licence file 不一致`)
      continue
    }
    listed.set(id, hashes)
    let declared = normalizeLicense(entry.license)
    if (!declared) declared = normalizeLicense(JSON.parse(await readFile(join(dir, 'package.json'), 'utf8')).license ?? JSON.parse(await readFile(join(dir, 'package.json'), 'utf8')).licenses)
    let elected
    if (declared) {
      elected = ALLOWED_LICENSES[declared]
      if (!elected) throw Error(`${id} 的许可 ${declared} 不在允许列表中`)
    } else {
      const known = LICENSE_FILE_ONLY[entry.name]
      if (!known) throw Error(`${id} 未声明许可`)
      const text = (await Promise.all(names.map(name => readFile(join(dir, name), 'utf8')))).join('\n')
      if (!known.mustContain.test(text)) throw Error(`${id} 的 licence file 与预期许可 ${known.license} 不符`)
      elected = known.license
    }
    const files = []
    await mkdir(join(outDir, id), { recursive: true })
    for (const name of names) {
      const source = posix.join(entry.path, name)
      const bytes = await readFile(join(project, source))
      await copyFile(join(project, source), join(outDir, id, name))
      const file = { source, packagedPath: `runtime-licenses/renderer/${id}/${name}`, sha256: sha(bytes) }
      files.push(file); resources.push(file)
    }
    inventory.packages.push({ name: entry.name, version: entry.version, declared, license: elected, files })
  }
  const inventoryText = JSON.stringify(inventory, null, 2) + '\n'
  await mkdir(outDir, { recursive: true })
  await writeFile(join(outDir, 'inventory.json'), inventoryText)
  resources.push({ source: 'runtime-licenses/renderer/inventory.json', packagedPath: 'runtime-licenses/renderer/inventory.json', sha256: sha(Buffer.from(inventoryText)) })
  return { inventory, resources }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  // No top-level await: tests load this module synchronously.
  collectRendererLicenses(join(dirname(fileURLToPath(import.meta.url)), '..')).then(({ inventory }) => {
    const counts = {}
    for (const p of inventory.packages) counts[p.license] = (counts[p.license] ?? 0) + 1
    console.log(`${inventory.packages.length} 个渲染层包：${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join('，')}`)
  }, error => { console.error(error.message); process.exitCode = 1 })
}
