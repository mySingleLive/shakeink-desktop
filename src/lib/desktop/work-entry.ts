"use client"

import { create } from "zustand"

import { WORK_ENTRY_CHANGED, WORK_ENTRY_MAX_PATHS, WORK_ENTRY_MIXED, WORK_ENTRY_NOT_FILE, type WorkEntryChoice, type WorkEntryConfirmation, type WorkFolderProbe } from "@desktop/shared/work-entry"
import type { WizardPreset } from "@/lib/creation-wizard/presets"
import { DEFERRED_NOVEL_TITLE_BASE } from "@/lib/novel-title"
import { applyProbeName, workEntryModeFromProbe, type WorkEntryMode } from "@/lib/work-entry-rules"
import { useChatStore } from "@/stores/chat"

/** docs/625: state of the 创建作品 dialog. Folders are opaque ids issued by the main process. */
export type WorkEntryOrigin = "sidebar" | "chat"
export type WorkEntryRoute = "wizard" | "chat"
export type WorkEntryPickKind = "any" | "folder" | "files"
/** docs/627: `deferredTitle` means 暂不起名; `title` is then the placeholder and the real name is picked when the work is created. */
export interface WorkEntryWizardRequest { nonce: number; origin: WorkEntryOrigin; preset?: WizardPreset; title: string; target: string; route: WorkEntryRoute; deferredTitle?: boolean }
/** docs/626 R-B1: the one rule for who takes a request. Only a sidebar wizard stays in the sidebar; the chat panel takes the rest. */
export function wizardRequestConsumer(request: Pick<WorkEntryWizardRequest, "origin" | "route">): WorkEntryOrigin {
  return request.route === "wizard" && request.origin === "sidebar" ? "sidebar" : "chat"
}
interface WorkEntryState {
  open: boolean
  origin: WorkEntryOrigin
  preset?: WizardPreset
  /** Element focused when the dialog opened; focus returns there on cancel. */
  trigger: HTMLElement | null
  /** Closed by a successful confirm: the wizard, the import or the sidebar row takes focus instead of the trigger. */
  handedOff: boolean
  name: string
  autoFilled: string | null
  /** docs/627 暂不起名: the name stays empty and read-only; the AI proposes names later in the creation flow. */
  deferTitle: boolean
  /** docs/631: picked in the title menu, or switched by what the chosen source turned out to be. */
  mode: WorkEntryMode
  folder: { id: string; probe: WorkFolderProbe } | null
  phase: "idle" | "choosing" | "confirming"
  /** The chosen folder changed after it was classified (R1-10). */
  changed: boolean
  error: string | null
  naming: { busy: boolean; given: string[]; error: string | null }
  wizardRequest: WorkEntryWizardRequest | null
  revealRequest: { novelId: string; nonce: number } | null
}
const idle = { name: "", autoFilled: null, deferTitle: false, mode: "create" as const, folder: null, phase: "idle" as const, changed: false, error: null, naming: { busy: false, given: [], error: null } }
export const useWorkEntryStore = create<WorkEntryState>(() => ({ open: false, origin: "sidebar", trigger: null, handedOff: false, ...idle, wizardRequest: null, revealRequest: null }))

let nonce = 0
let naming: { controller: AbortController; seq: number } | null = null
let namingSeq = 0

const bridge = () => {
  const desktop = typeof window === "undefined" ? undefined : window.desktop
  if (!desktop?.workEntry) throw new Error("请在桌面应用中创建作品。")
  return desktop
}
/** Codes the main process attaches as "CODE:message" (desktop/main/work-entry.ts). Anything else is not a code. */
const WORK_ENTRY_CODES = new Set([WORK_ENTRY_CHANGED, "UNREADABLE", "UNUSABLE", "EXPIRED", "NOT_DIRECTORY", WORK_ENTRY_MIXED, WORK_ENTRY_NOT_FILE])
const HAN = /[一-鿿]/u
const PATH_LIKE = /[A-Za-z]:\\|\/(?:Users|home|private|var|tmp|Volumes)\//u
/** Strip Electron's remote-call prefix; never show text without Chinese or with a file path (docs/622). */
export function readableDesktopError(error: unknown, fallback = "操作未完成，请重试。"): { code: string | null; message: string } {
  const raw = (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (?:[A-Za-z]*Error: )?/u, "")
  const match = /^([A-Z_]{3,}):(.+)$/su.exec(raw)
  if (match && WORK_ENTRY_CODES.has(match[1])) return { code: match[1], message: match[2].trim() }
  return { code: null, message: HAN.test(raw) && !PATH_LIKE.test(raw) ? raw : fallback }
}
const readError = (error: unknown) => readableDesktopError(error)
const releaseFolder = (id: string | undefined) => { if (id) void bridge().workEntry({ type: "release", id }).catch(() => undefined) }
export const revokeWorkEntryTarget = (target: string) => { try { void bridge().workEntry({ type: "revoke", target }).catch(() => undefined) } catch { /* outside the desktop app */ } }
function cancelNaming() { naming?.controller.abort(); naming = null }

/** docs/631: a drop that cannot be read, and the per-drop item limit, never reach the main process. */
export const WORK_ENTRY_UNREADABLE_DROP = "无法读取拖入的项目，请改用「打开」。"
export const WORK_ENTRY_TOO_MANY = `一次最多选择 ${WORK_ENTRY_MAX_PATHS} 个文件。`

export function openWorkEntry(origin: WorkEntryOrigin, preset?: WizardPreset) {
  const state = useWorkEntryStore.getState()
  if (state.open) return
  cancelNaming()
  useWorkEntryStore.setState({ open: true, origin, preset, handedOff: false, trigger: document.activeElement instanceof HTMLElement ? document.activeElement : null, ...idle })
}

/** Cancel / × / Esc: nothing chosen here survives. */
export function closeWorkEntry() {
  const { folder, phase } = useWorkEntryStore.getState()
  cancelNaming()
  if (phase !== "confirming") releaseFolder(folder?.id)
  useWorkEntryStore.setState({ open: false, ...idle })
}

export function setWorkEntryName(name: string) {
  useWorkEntryStore.setState(state => ({ name, autoFilled: name === state.autoFilled ? state.autoFilled : null }))
}

export function setWorkEntryError(error: string | null) {
  useWorkEntryStore.setState({ error })
}

/** docs/631: the title menu. A manual switch drops the current choice and starts that mode empty. */
export function setWorkEntryMode(mode: WorkEntryMode) {
  const state = useWorkEntryStore.getState()
  if (!state.open || state.phase !== "idle") return
  cancelNaming()
  releaseFolder(state.folder?.id)
  useWorkEntryStore.setState({ mode, folder: null, name: "", autoFilled: null, deferTitle: false, changed: false, error: null, naming: { busy: false, given: state.naming.given, error: null } })
}

/** docs/627: the AI naming menu is closed while naming is busy, so there is no request in flight to stop here. */
export function deferWorkTitle() {
  const state = useWorkEntryStore.getState()
  if (!state.open || state.phase !== "idle") return
  useWorkEntryStore.setState(state => ({ deferTitle: true, name: "", autoFilled: null, naming: { ...state.naming, error: null } }))
}
export function clearDeferredTitle() {
  useWorkEntryStore.setState({ deferTitle: false })
}

type ChooseInput = { kind?: WorkEntryPickKind; paths?: string[] }
async function choose(input: ChooseInput) {
  const before = useWorkEntryStore.getState()
  if (!before.open || before.phase !== "idle") return
  useWorkEntryStore.setState({ phase: "choosing", error: null })
  try {
    const choice = await bridge().workEntry({ type: "choose", ...input })
    const state = useWorkEntryStore.getState()
    if (!state.open) { releaseFolder(choice?.id); return }
    if (!choice) { useWorkEntryStore.setState({ phase: "idle" }); return }
    releaseFolder(state.folder?.id)
    // A new source makes an AI name in flight meaningless.
    cancelNaming()
    const named = applyProbeName({ name: state.name, autoFilled: state.autoFilled }, choice.probe)
    // Opening and importing need the real title; other sources keep 暂不起名 so the author can pick another folder (docs/627).
    const deferTitle = state.deferTitle && choice.probe.kind !== "work" && choice.probe.kind !== "novel"
    // docs/631: what was recognised decides the mode; a source that cannot be used keeps the current one.
    useWorkEntryStore.setState({ phase: "idle", folder: choice, changed: false, ...named, deferTitle, mode: workEntryModeFromProbe(choice.probe, state.mode), naming: { ...state.naming, busy: false } })
  } catch (error) {
    // A rejected source (MIXED, NOT_FILE, …) leaves the current choice and mode alone.
    if (useWorkEntryStore.getState().open) useWorkEntryStore.setState({ phase: "idle", error: readError(error).message })
  }
}

/** The 打开 button: any (macOS), or one folder / several files (Windows and Linux). */
export function chooseWorkFolder(kind: WorkEntryPickKind = "any") {
  return choose({ kind })
}

/** docs/631: a drop. Unreadable items and more than the limit never reach the main process. */
export function dropWorkPaths(paths: string[]) {
  const state = useWorkEntryStore.getState()
  if (!state.open || state.phase !== "idle") return
  if (!paths.length || paths.some(path => !path)) { useWorkEntryStore.setState({ error: WORK_ENTRY_UNREADABLE_DROP }); return }
  if (paths.length > WORK_ENTRY_MAX_PATHS) { useWorkEntryStore.setState({ error: WORK_ENTRY_TOO_MANY }); return }
  return choose({ paths })
}

/** Returns what the dialog led to, for callers that need to continue (tests). */
export async function confirmWorkEntry(route: WorkEntryRoute = "wizard"): Promise<WorkEntryConfirmation | null> {
  const state = useWorkEntryStore.getState()
  const deferredTitle = state.deferTitle && state.folder?.probe.kind === "empty"
  // The main process only validates the title; the numbered placeholder is chosen when the work is created (docs/627 R-B6).
  const title = deferredTitle ? DEFERRED_NOVEL_TITLE_BASE : state.name.trim()
  if (!state.open || state.phase !== "idle" || !state.folder || !title) return null
  const { origin, preset, folder } = state
  useWorkEntryStore.setState({ phase: "confirming", error: null })
  let result: WorkEntryConfirmation
  try {
    result = await bridge().workEntry({ type: "confirm", id: folder.id, title })
  } catch (error) {
    const { code, message } = readError(error)
    if (useWorkEntryStore.getState().open) useWorkEntryStore.setState(code === WORK_ENTRY_CHANGED ? { phase: "idle", changed: true } : { phase: "idle", error: message })
    else releaseFolder(folder.id)
    return null
  }
  // Closed while confirming (Esc): a late result must not open a wizard or an import.
  if (!useWorkEntryStore.getState().open) {
    if (result.kind === "empty") revokeWorkEntryTarget(result.target)
    else if (result.kind === "novel") void bridge().workEntry({ type: "drop", id: result.source }).catch(() => undefined)
    // The work is already opened by the main process; still show where it is.
    else useWorkEntryStore.setState({ revealRequest: { novelId: result.novelId, nonce: ++nonce } })
    return null
  }
  cancelNaming()
  useWorkEntryStore.setState({ open: false, handedOff: true, ...idle })
  if (result.kind === "empty") {
    // An earlier request nobody took would otherwise leave its folder reserved.
    const stale = useWorkEntryStore.getState().wizardRequest
    if (stale) revokeWorkEntryTarget(stale.target)
    useWorkEntryStore.setState({ wizardRequest: { nonce: ++nonce, origin, preset, title, target: result.target, route, ...(deferredTitle ? { deferredTitle } : {}) } })
  }
  else if (result.kind === "work") useWorkEntryStore.setState({ revealRequest: { novelId: result.novelId, nonce: ++nonce } })
  else {
    const { requestNovelImportFromEntry } = await import("./novel-import")
    void requestNovelImportFromEntry(result.source, title)
  }
  return result
}

/** The wizard took the request: the token now travels with the conversation (or is revoked if abandoned). */
export function takeWizardRequest(consumer: WorkEntryOrigin): WorkEntryWizardRequest | null {
  const request = useWorkEntryStore.getState().wizardRequest
  if (!request || wizardRequestConsumer(request) !== consumer) return null
  useWorkEntryStore.setState({ wizardRequest: null })
  return request
}
export function clearRevealRequest(nonceValue: number) {
  if (useWorkEntryStore.getState().revealRequest?.nonce === nonceValue) useWorkEntryStore.setState({ revealRequest: null })
}

export interface TitleContext { folderName?: string; files?: string[]; excerpt?: string; preset?: string }
export function namingContext(probe: WorkFolderProbe | null, presetText?: string): TitleContext | undefined {
  const context: TitleContext = {}
  if (probe?.kind === "novel") {
    context.folderName = probe.folderName
    context.files = probe.novel?.samples.slice(0, 12).map(path => path.slice(0, 200))
    if (probe.excerpt) context.excerpt = probe.excerpt.slice(0, 800)
  }
  if (presetText) context.preset = presetText.slice(0, 200)
  return Object.keys(context).length ? context : undefined
}

/** docs/625 §3 / R1-8: one AI name. A newer call, a new folder or closing the dialog drops older results. */
export async function suggestWorkTitle(mode: "quick" | "brief", brief?: string, presetText?: string) {
  const state = useWorkEntryStore.getState()
  if (!state.open || state.naming.busy) return
  cancelNaming()
  // Choosing an AI name leaves 暂不起名, whatever the result (docs/627 R-B5).
  if (state.deferTitle) useWorkEntryStore.setState({ deferTitle: false })
  const controller = new AbortController(), seq = ++namingSeq
  naming = { controller, seq }
  useWorkEntryStore.setState({ naming: { ...state.naming, busy: true, error: null } })
  const context = namingContext(state.folder?.probe ?? null, presetText)
  const current = () => naming?.seq === seq && useWorkEntryStore.getState().open
  try {
    const res = await fetch("/api/generate/title", { method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
      body: JSON.stringify({ mode, ...(mode === "brief" ? { brief } : {}), ...(context ? { context } : {}), exclude: state.naming.given.slice(-20) }) })
    const data = await res.json().catch(() => null) as { title?: string; error?: string } | null
    if (!current()) return
    if (!res.ok || !data?.title) throw new Error(data?.error && /[一-鿿]/u.test(data.error) ? data.error : "起名未完成，请重试")
    const latest = useWorkEntryStore.getState()
    useWorkEntryStore.setState({ name: data.title, autoFilled: null, naming: { busy: false, error: null, given: [...latest.naming.given, data.title].slice(-20) } })
  } catch (error) {
    if (!current()) return
    const latest = useWorkEntryStore.getState()
    useWorkEntryStore.setState({ naming: { busy: false, error: error instanceof Error && error.name !== "AbortError" && /[一-鿿]/u.test(error.message) ? error.message : "起名未完成，请重试", given: latest.naming.given } })
  } finally {
    if (naming?.seq === seq) naming = null
  }
}

/**
 * R1-4: one place revokes a creation folder token that can no longer be used. A token is live while the chat's
 * pendingNovelTarget matches the current creation request; when it is replaced, cleared or its request id changes,
 * the old token is revoked. A token consumed by a successful creation is already gone; revoking it is a no-op.
 */
let tracked: string | null = null
export function observeWorkEntryTargets() {
  const live = () => { const s = useChatStore.getState(); return s.pendingNovelTarget && s.pendingNovelTarget.requestId === s.novelCreationRequestId ? s.pendingNovelTarget.token : null }
  tracked = live()
  return useChatStore.subscribe(() => {
    const next = live(), previous = tracked
    if (!previous || previous === next) { tracked = next; return }
    // Update before writing: the write below re-enters this listener synchronously.
    tracked = next
    revokeWorkEntryTarget(previous)
    // A revoked token must not come back when a draft restores its old request id (R1-2).
    if (useChatStore.getState().pendingNovelTarget?.token === previous) useChatStore.setState({ pendingNovelTarget: null })
  })
}
