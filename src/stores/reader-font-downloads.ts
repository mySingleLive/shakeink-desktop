"use client"
/**
 * docs/613: downloaded reader fonts in the renderer — which ids are downloaded, the install queue and progress,
 * the last failure. Registers each downloaded file as FontFace("ShakeInk Reader <id>", url(shakeink://app/reader-fonts/<id>)).
 */
import { create } from "zustand"
import { downloadedFamily } from "@/components/content/reader-fonts"

export interface ReaderFontDownloadsState {
  ready: boolean
  downloaded: Set<string>
  /** id → percent (0–100) while installing; queued ids have -1 */
  progress: Record<string, number>
  /** the failure shown in the dialog (cleared by 关闭/重试) */
  failed: { id: string; code: string } | null
  /** ids whose last install failed; their rows say 安装失败，点击重试 until a new attempt */
  failedIds: string[]
  /** the most recently completed install (row shows 已安装 until the list closes) */
  justInstalled: string | null
  load(): Promise<void>
  install(id: string): Promise<boolean>
  cancel(id: string): void
  clearFailure(): void
  clearJustInstalled(): void
}

/** how long the completed ring with its tick stays before the row becomes a normal installed font */
export const DONE_MS = 450

const registered = new Map<string, Promise<void>>()
/** Registers (once) and waits until the face is loaded. */
export function registerDownloadedFont(id: string): Promise<void> {
  if (typeof FontFace === "undefined" || typeof document === "undefined") return Promise.resolve()
  let pending = registered.get(id)
  if (!pending) {
    const face = new FontFace(downloadedFamily(id), `url("/reader-fonts/${id}")`, { display: "swap" })
    pending = face.load().then(loaded => { document.fonts.add(loaded) }, () => { registered.delete(id) })
    registered.set(id, pending)
  }
  return pending
}

const bridge = () => (typeof window !== "undefined" ? window.desktop?.readerFonts : undefined)
let unsubscribe: (() => void) | null = null

export const useReaderFontDownloads = create<ReaderFontDownloadsState>((set, get) => ({
  ready: false,
  downloaded: new Set(),
  progress: {},
  failed: null,
  failedIds: [],
  justInstalled: null,
  async load() {
    const api = bridge()
    if (!api) { set({ ready: true }); return }
    unsubscribe ??= api.onProgress(({ id, percent }) => set(s => s.progress[id] === undefined ? {} : { progress: { ...s.progress, [id]: percent } }))
    const ids = await api.list().catch(() => [] as string[])
    set({ ready: true, downloaded: new Set(ids) })
  },
  async install(id) {
    const api = bridge()
    if (!api || get().progress[id] !== undefined) return false
    const running = Object.values(get().progress).some(v => v >= 0)
    set(s => ({ progress: { ...s.progress, [id]: running ? -1 : 0 }, failed: s.failed?.id === id ? null : s.failed, failedIds: s.failedIds.filter(x => x !== id), justInstalled: null }))
    const result = await api.install(id)
    const finish = (extra: Partial<ReaderFontDownloadsState>) => set(s => {
      const progress = { ...s.progress }; delete progress[id]
      const next = Object.keys(progress).find(k => progress[k] === -1)
      if (next && !Object.values(progress).some(v => v >= 0)) progress[next] = 0
      return { progress, ...extra }
    })
    if ("error" in result) {
      finish(result.error === "FONT_CANCELLED" ? {} : { failed: { id, code: result.error }, failedIds: [...get().failedIds.filter(x => x !== id), id] })
      return false
    }
    // full ring + tick for a moment (approved v4), while the face loads
    set(s => ({ progress: { ...s.progress, [id]: 100 } }))
    await Promise.all([registerDownloadedFont(id), new Promise(r => setTimeout(r, DONE_MS))])
    finish({ downloaded: new Set([...get().downloaded, id]), justInstalled: id })
    return true
  },
  cancel(id) { void bridge()?.cancel(id) },
  clearFailure() { set({ failed: null }) },
  clearJustInstalled() { set({ justInstalled: null }) },
}))
