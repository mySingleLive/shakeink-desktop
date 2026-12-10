import { lstat, open, readdir, readFile, realpath } from "node:fs/promises"
import { homedir } from "node:os"
import { basename, extname, isAbsolute, join, relative, resolve, sep } from "node:path"

import { BRAND_NAMES } from "../shared/brand-names"
import { IMPORT_FORMATS } from "../shared/novel-import"
import { workManifestSchema } from "../shared/workspace"
import type { WorkFolderProbe } from "../shared/work-entry"

/** docs/625 §2.1: bounded walk so a large folder never stalls the dialog. */
export const WORK_FOLDER_LIMITS = Object.freeze({ depth: 4, entries: 2000, samples: 6, excerpt: 800, excerptBytes: 4096 })
const UNSUPPORTED_BOOKS = new Set(["epub", "mobi", "azw", "azw3"])
const IMPORTABLE = new Set<string>(IMPORT_FORMATS)
/** Same rule as workspaces.ts create(): Finder's .DS_Store is the only entry that does not count as content. */
const IGNORED_ROOT_ENTRIES = new Set([".DS_Store"])
const MANIFESTS = BRAND_NAMES.map(names => names.workManifest)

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
