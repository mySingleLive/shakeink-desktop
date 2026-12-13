import { lstat, open, readdir, readFile, realpath } from "node:fs/promises"
import { homedir } from "node:os"
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path"

import { BRAND_NAMES } from "../shared/brand-names"
import { IMPORT_FORMATS } from "../shared/novel-import"
import { workManifestSchema } from "../shared/workspace"
import type { WorkFolderProbe } from "../shared/work-entry"

/** docs/625 §2.1: bounded walk so a large folder never stalls the dialog. */
export const WORK_FOLDER_LIMITS = Object.freeze({ depth: 4, entries: 2000, samples: 6, excerpt: 800, excerptBytes: 4096 })
/** docs/631: EPUB is importable now; only the closed Amazon formats stay unsupported. */
const UNSUPPORTED_BOOKS = new Set(["mobi", "azw", "azw3"])
const IMPORTABLE = new Set<string>(IMPORT_FORMATS)
/** Same rule as workspaces.ts create(): Finder's .DS_Store is the only entry that does not count as content. */
const IGNORED_ROOT_ENTRIES = new Set([".DS_Store"])
const MANIFESTS = BRAND_NAMES.map(names => names.workManifest)

/**
 * docs/631: the dialog's refusals travel to the renderer as CODE:message. The class lives in the probe module so a
 * probe refusal and a controller refusal are the very same kind of error (desktop/main/index.ts re-throws both).
 */
export class WorkEntryError extends Error {
  constructor(readonly code: string, message: string) { super(message) }
}
/** The item is a link, a special file or gone; the message never names it. */
const notFile = () => new WorkEntryError("NOT_FILE", "所选项目不是普通文件或文件夹，请重新选择。")

const within = (path: string, root: string) => { const r = relative(root, path); return r === "" || (!r.startsWith(".." + sep) && r !== ".." && !isAbsolute(r)) }
const canonical = async (path: string) => { const absolute = resolve(path); try { return await realpath(absolute) } catch { return absolute } }

export function displayFolderPath(path: string, home = homedir()) {
  return home && within(path, home) ? (path === home ? "~" : "~" + sep + relative(home, path)) : path
}

async function readExcerpt(path: string): Promise<string | undefined> {
  const handle = await open(path, "r")
  try {
    const buffer = Buffer.alloc(WORK_FOLDER_LIMITS.excerptBytes)
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
    let bytes = buffer.subarray(0, bytesRead)
    // Drop a UTF-8 sequence cut at the read boundary instead of rejecting the file.
    for (let back = 0; back < 3 && bytes.length; back++) {
      try { const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, "").trim(); return text ? [...text].slice(0, WORK_FOLDER_LIMITS.excerpt).join("") : undefined }
      catch { if (bytesRead < buffer.length) return undefined; bytes = bytes.subarray(0, bytes.length - 1) }
    }
    return undefined
  } finally { await handle.close() }
}

/**
 * docs/631 §3.2: the work folder a file belongs to. The ancestors are searched for a work manifest; a folder that
 * holds one is a work folder even when it was never registered in the work list.
 */
export async function resolveWorkFolders(paths: string[]): Promise<(string | null)[]> {
  const manifests = new Map<string, boolean>()
  const folders = new Map<string, string | null>()
  const hasManifest = async (directory: string) => {
    const cached = manifests.get(directory)
    if (cached !== undefined) return cached
    let found = false
    try { const names = await readdir(directory); found = MANIFESTS.some(name => names.includes(name)) } catch { found = false }
    manifests.set(directory, found)
    return found
  }
  const find = async (start: string): Promise<string | null> => {
    const cached = folders.get(start)
    if (cached !== undefined) return cached
    let cursor = start
    for (;;) {
      if (await hasManifest(cursor)) { folders.set(start, cursor); return cursor }
      const parent = dirname(cursor)
      if (parent === cursor) break
      cursor = parent
    }
    folders.set(start, null)
    return null
  }
  const result: (string | null)[] = []
  for (const path of paths) {
    const absolute = await canonical(resolve(path))
    let start = dirname(absolute)
    try { if ((await lstat(absolute)).isDirectory()) start = absolute } catch { /* the caller reports a missing item */ }
    result.push(await find(start))
  }
  return result
}

/** macOS keeps /var, /tmp and /etc as links into /private; they are the only links a source may sit behind. */
async function onlySystemAliases(path: string): Promise<boolean> {
  let cursor = dirname(path)
  for (;;) {
    let info
    try { info = await lstat(cursor) } catch { return false }
    if (info.isSymbolicLink()) {
      if (process.platform !== "darwin" || !["/var", "/tmp", "/etc"].includes(cursor)) return false
      let target: string
      try { target = await realpath(cursor) } catch { return false }
      if (target !== "/private" + cursor) return false
    }
    const parent = dirname(cursor)
    if (parent === cursor) break
    cursor = parent
  }
  return true
}

/**
 * docs/631 §4.2: the canonical path of a chosen or dropped item. The original path is lstat'ed first (a link or a
 * special file is refused), then realpath'ed; a link anywhere in the ancestor chain is refused as well.
 */
export async function canonicalEntryPath(path: string): Promise<{ path: string; directory: boolean }> {
  const absolute = resolve(path)
  let info
  try { info = await lstat(absolute) } catch { throw notFile() }
  if (info.isSymbolicLink() || (!info.isFile() && !info.isDirectory())) throw notFile()
  let canonicalPath: string
  try { canonicalPath = await realpath(absolute) } catch { throw notFile() }
  if (canonicalPath !== absolute && !(await onlySystemAliases(absolute))) throw notFile()
  return { path: canonicalPath, directory: info.isDirectory() }
}

/** The folder that holds all of the files, or their nearest common ancestor. */
const commonDirectory = (paths: string[]) => {
  const parts = paths.map(path => dirname(path).split(sep))
  let common = parts[0] ?? []
  for (const other of parts.slice(1)) {
    let index = 0
    while (index < common.length && index < other.length && common[index] === other[index]) index++
    common = common.slice(0, index)
  }
  return common.join(sep) || sep
}

/**
 * docs/631 §3.2: classify dropped files. A file source is never empty and never a work: only the controller turns
 * "every file belongs to the same work" into that work folder.
 */
export async function probeWorkFiles(paths: string[], options: { protectedRoots?: string[]; home?: string } = {}): Promise<WorkFolderProbe> {
  const entries: { path: string; directory: boolean }[] = []
  for (const path of paths) entries.push(await canonicalEntryPath(path))
  const files = entries.filter(entry => !entry.directory)
  const home = options.home ?? homedir()
  const base = { source: "files" as const }
  const folderName = files.length === 1 ? basename(files[0].path) : `已选 ${files.length} 个文件`
  const common = commonDirectory(files.map(entry => entry.path))
  const displayPath = displayFolderPath(common, home)
  const protectedRoots = await Promise.all((options.protectedRoots ?? []).map(root => canonical(resolve(root))))
  if (protectedRoots.some(root => files.some(entry => within(entry.path, root)))) return { ...base, kind: "protected", folderName, displayPath }
  // One file inside a work, or files of different works: the source cannot be imported.
  const folders = await resolveWorkFolders(files.map(entry => entry.path))
  if (folders.some(folder => folder !== null)) return { ...base, kind: "protected", inWorkFiles: true, folderName, displayPath }

  const formats = new Set<string>()
  const importable: string[] = []
  let unsupported = 0
  for (const entry of files) {
    const format = extname(entry.path).slice(1).toLowerCase()
    if (IMPORTABLE.has(format)) { formats.add(format); importable.push(entry.path) }
    // Every file that will not be imported is counted, so the dialog can name them.
    else unsupported++
  }
  if (!importable.length) return { ...base, kind: unsupported ? "unsupported-only" : "other", folderName, displayPath, unsupported }

  const first = files[0].path
  const sameFolder = files.every(entry => dirname(entry.path) === dirname(first))
  const suggestedTitle = files.length === 1 || !sameFolder ? basename(first, extname(first)) : basename(common) || common
  let excerpt: string | undefined
  const excerptSource = importable.find(path => { const format = extname(path).slice(1).toLowerCase(); return format === "txt" || format === "md" })
  if (excerptSource) { try { excerpt = await readExcerpt(excerptSource) } catch { excerpt = undefined } }
  return {
    ...base, kind: "novel", folderName, displayPath,
    novel: { count: importable.length, formats: [...formats], samples: importable.slice(0, WORK_FOLDER_LIMITS.samples).map(path => basename(path)), suggestedTitle, unsupported, truncated: false },
    unsupported, truncated: false, ...(excerpt ? { excerpt } : {}),
  }
}

/**
 * Classify a folder chosen in the 创建作品 dialog (docs/625 §2.1). Lists entries and reads the work manifest;
 * it never reads novel bodies except a short excerpt of one txt/md file for AI naming.
 */
export async function probeWorkFolder(path: string, options: { protectedRoots?: string[]; workRoots?: string[]; home?: string } = {}): Promise<WorkFolderProbe> {
  const root = await canonical(path)
  const base: Pick<WorkFolderProbe, "folderName" | "displayPath"> = { folderName: basename(root) || root, displayPath: displayFolderPath(root, options.home) }
  const protectedRoots = await Promise.all((options.protectedRoots ?? []).map(canonical))
  if (protectedRoots.some(p => within(root, p) || within(p, root))) return { ...base, kind: "protected" }
  // Inside a listed work (its assets, say): a new work there would later block deleting that work (R2-5).
  const workRoots = await Promise.all((options.workRoots ?? []).map(canonical))
  if (workRoots.some(p => p !== root && within(root, p))) return { ...base, kind: "protected", inWork: true }

  const top = (await readdir(root)).filter(name => !IGNORED_ROOT_ENTRIES.has(name))
  if (!top.length) return { ...base, kind: "empty" }

  const manifestName = MANIFESTS.find(name => top.includes(name))
  if (manifestName) {
    try {
      const manifest = workManifestSchema.parse(JSON.parse(await readFile(join(root, manifestName), "utf8")))
      if (manifest.phase === "ready" && manifest.novelId) return { ...base, kind: "work", work: { title: manifest.title, novelId: manifest.novelId } }
      return { ...base, kind: "work-incomplete", work: { title: manifest.title, novelId: manifest.novelId } }
    } catch { return { ...base, kind: "other" } }
  }

  const files: string[] = [], formats = new Set<string>()
  let unsupported = 0, visited = 0, truncated = false, deeper = false, excerptSource: string | undefined
  let level: string[] = [root]
  walk: for (let depth = 0; depth <= WORK_FOLDER_LIMITS.depth && level.length; depth++) {
    const next: string[] = []
    for (const directory of level) {
      let names: string[]
      try { names = (await readdir(directory)).sort((a, b) => a.localeCompare(b, "zh-Hans-CN", { numeric: true })) } catch { continue }
      // A nested work folder belongs to that work, not to this import (docs/625 R1-1).
      if (directory !== root && names.some(name => MANIFESTS.includes(name))) continue
      for (const name of names) {
        if (name.startsWith(".")) continue
        if (++visited > WORK_FOLDER_LIMITS.entries) { truncated = true; break walk }
        const entry = join(directory, name)
        let info
        try { info = await lstat(entry) } catch { continue }
        if (info.isSymbolicLink()) continue
        if (info.isDirectory()) { if (depth < WORK_FOLDER_LIMITS.depth) next.push(entry); else deeper = true; continue }
        if (!info.isFile()) continue
        const format = extname(name).slice(1).toLowerCase()
        if (IMPORTABLE.has(format)) {
          files.push(relative(root, entry)); formats.add(format)
          if (!excerptSource && (format === "txt" || format === "md")) excerptSource = entry
        } else if (UNSUPPORTED_BOOKS.has(format)) unsupported++
      }
    }
    level = next
  }

  if (files.length) {
    const suggestedTitle = files.length === 1 ? basename(files[0], extname(files[0])) : base.folderName
    let excerpt: string | undefined
    if (excerptSource) { try { excerpt = await readExcerpt(excerptSource) } catch { excerpt = undefined } }
    return { ...base, kind: "novel", novel: { count: files.length, formats: [...formats], samples: files.slice(0, WORK_FOLDER_LIMITS.samples), suggestedTitle, unsupported, truncated }, unsupported, truncated, ...(excerpt ? { excerpt } : {}) }
  }
  if (unsupported) return { ...base, kind: "unsupported-only", unsupported, truncated }
  return { ...base, kind: "other", truncated, ...(truncated || deeper ? { limited: true } : {}) }
}
