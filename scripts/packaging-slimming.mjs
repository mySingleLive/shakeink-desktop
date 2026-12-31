// Slimming rules for the packaged application. Every rule can be switched off
// on its own; the prune step and the package verifiers read the same state, so
// a disabled rule is recorded instead of rejected.
export const ELECTRON_LANGUAGES = ['zh_CN', 'zh-CN', 'en', 'en-US']
export const PDFJS_TEXT_FILES = ['LICENSE', 'README.md', 'CODE_OF_CONDUCT.md']
const COMPILER_PACKAGE = '@prisma/client/runtime/'
const COMPILER_PREFIX = 'query_compiler'

const RULE_KEYS = ['queryCompilers', 'pdfjsUnsealed', 'foreignLibc']

/** Optional process-wide override. The packagers mirror their own state into
 * child processes (the resource probe) with the same variable. */
function environmentRules() {
  const raw = process.env.SHAKEINK_SLIMMING_RULES
  if (!raw) return {}
  let parsed
  try { parsed = JSON.parse(raw) } catch { return {} }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
  const rules = {}
  for (const key of RULE_KEYS) if (typeof parsed[key] === 'boolean') rules[key] = parsed[key]
  return rules
}

const state = {queryCompilers: true, pdfjsUnsealed: true, foreignLibc: true, ...environmentRules()}

export function slimmingRules() {
  return {...state}
}

/** Only known rules may be changed, and only to booleans. */
export function configureSlimmingRules(next) {
  for (const key of Object.keys(next ?? {})) {
    if (!Object.hasOwn(state, key)) throw new Error(`Unknown slimming rule: ${key}`)
    if (typeof next[key] !== 'boolean') throw new Error(`Slimming rule must be boolean: ${key}`)
  }
  for (const key of Object.keys(state)) if (Object.hasOwn(next ?? {}, key)) state[key] = next[key]
}

export function resetSlimmingRules() {
  for (const key of Object.keys(state)) state[key] = true
}

/** The build host's C library. Only a glibc Linux host may drop musl variants. */
export function detectHostLibc() {
  if (process.platform !== 'linux') return 'not-applicable'
  const version = process.report?.getReport?.()?.header?.glibcVersionRuntime
  return typeof version === 'string' && version.length > 0 ? 'glibc' : 'unknown'
}

export function libcDecision({targetPlatform, hostLibc}) {
  if (!state.foreignLibc) return {applied: false, reason: 'rule-disabled'}
  if (targetPlatform !== 'linux') return {applied: false, reason: 'target-not-linux'}
  if (hostLibc !== 'glibc') return {applied: false, reason: 'host-libc-not-glibc'}
  return {applied: true, reason: 'applied'}
}

/** @param {any} name @returns {boolean} */
export function muslPackageName(name) {
  if (typeof name !== 'string' || !name) return false
  const base = name.slice(name.lastIndexOf('/') + 1)
  return /linuxmusl-/.test(base) || /linux-.+-musl$/.test(base)
}

/** Optional packages whose declared libc or musl package name excludes glibc are unusable
 * on a glibc Linux target and must not be kept. */
export function keepsOptionalPackage(metadata, {targetPlatform, hostLibc}) {
  if (!libcDecision({targetPlatform, hostLibc}).applied) return true
  const libc = metadata?.libc
  if (Array.isArray(libc) && libc.length > 0) return libc.includes('glibc')
  return !muslPackageName(metadata?.name)
}

/** Mirrors electron-builder's own locale matching (exact name, or a wanted
 * language that starts with the directory language plus - or _). */
export function unexpectedLocaleFiles(names, {platform}) {
  const wanted = ELECTRON_LANGUAGES.map(language => language.toLowerCase())
  const extension = platform === 'darwin' ? '.lproj' : '.pak'
  return names.filter(name => {
    if (!name.endsWith(extension)) return false
    const language = name.slice(0, -extension.length).toLowerCase()
    return !wanted.some(wantedLanguage => wantedLanguage === language || wantedLanguage.startsWith(`${language}-`) || wantedLanguage.startsWith(`${language}_`))
  })
}

/** Query compiler files the runtime entries actually import. */
export function compilerKeepSet(manifest) {
  const keep = new Set()
  for (const entry of manifest?.entries ?? []) for (const external of entry.externals ?? []) {
    const specifier = typeof external === 'string' ? external : external?.specifier
    if (typeof specifier !== 'string' || !specifier.startsWith(COMPILER_PACKAGE)) continue
    const name = specifier.slice(COMPILER_PACKAGE.length)
    if (name.startsWith(COMPILER_PREFIX) && !name.includes('/')) keep.add(name)
  }
  return [...keep].sort()
}

export function unexpectedCompilerFiles(names, manifest) {
  const keep = new Set(compilerKeepSet(manifest))
  // Without a referenced compiler there is nothing to compare against, and the
  // prune step keeps every file in that case as well.
  if (!keep.size) return []
  return names.filter(name => name.startsWith(COMPILER_PREFIX) && !keep.has(name))
}

export function missingCompilerFiles(names, manifest) {
  const present = new Set(names)
  return compilerKeepSet(manifest).filter(name => !present.has(name))
}

export function unexpectedPdfjsFiles(names, manifest) {
  const keep = new Set([...Object.keys(manifest?.files ?? {}), ...PDFJS_TEXT_FILES])
  return names.filter(name => !keep.has(name))
}