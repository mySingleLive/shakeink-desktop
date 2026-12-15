"use client"
/**
 * docs/613 (approved v4): 阅读设置 › 正文字体 as a custom grouped list. Downloadable OFL fonts are clickable and install
 * in place (ring whose start stays at 12 o'clock and whose end advances with the percentage); success keeps the list
 * open and marks the row 已安装; failure shows a dialog with the reason and 重试. Commercial fonts are never listed.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react"
import { Check, ChevronDown, Download } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import { LOCAL_PREFIX, LEGACY_FONTS, READER_FONT_GROUPS, fontById, fontErrorMessage, fontState, readerFontFamily, visibleFontGroups, type ReaderFont } from "./reader-fonts"
import { registerDownloadedFont, useReaderFontDownloads } from "@/stores/reader-font-downloads"

const RING = 31.4 // 2πr, r = 5

/** Eases the drawn percentage toward the reported one every frame, without re-rendering the row. */
function useEasedPercent(target: number | undefined, nodes: () => Iterable<Element>) {
  const shown = useRef(0)
  useEffect(() => {
    if (target === undefined) { shown.current = 0; return }
    let frame = 0
    const tick = () => {
      const goal = Math.max(0, target)
      shown.current += (goal - shown.current) * 0.18
      if (Math.abs(goal - shown.current) < 0.2) shown.current = goal
      for (const el of nodes()) {
        if (el instanceof SVGCircleElement) el.style.strokeDashoffset = String(RING * (1 - shown.current / 100))
        else if (el instanceof HTMLElement && el.dataset.part === "pct") el.textContent = `${Math.round(shown.current)}%`
        else if (el instanceof HTMLElement && el.dataset.part === "bar") el.style.width = `${shown.current}%`
      }
      if (shown.current !== goal) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [target, nodes])
}

function Ring({ done }: { done?: boolean }) {
  return <svg className={cn("reader-font-ring", done && "done")} viewBox="0 0 14 14" aria-hidden="true">
    <circle className="track" cx="7" cy="7" r="5" fill="none" strokeWidth="2" />
    <circle className="arc" cx="7" cy="7" r="5" fill="none" strokeWidth="2" />
    <path className="tick" d="M4.3 7.2l1.8 1.8 3.6-3.9" fill="none" strokeWidth="1.8" />
  </svg>
}
const sizeLabel = (bytes: number) => `${Math.round(bytes / 1_000_000)} MB`

export function ReaderFontPicker({ value, onChange, local, listOpenRef }: {
  value: string
  onChange(value: string): void
  local: Set<string> | null
  /** lets the reader popover cancel its own Escape dismissal while the list is open */
  listOpenRef: { current: (() => void) | null }
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null), triggerRef = useRef<HTMLButtonElement>(null), rootRef = useRef<HTMLDivElement>(null)
  const downloads = useReaderFontDownloads()
  const { downloaded, progress, failed, failedIds, justInstalled } = downloads
  useEffect(() => { if (!downloads.ready) void downloads.load() }, [downloads])

  // Removed (commercial) ids and local fonts that the catalogue does not cover appear under 本机字体.
  const groups = useMemo(() => visibleFontGroups(local, downloaded), [local, downloaded])
  const catalogueFamilies = useMemo(() => new Set(READER_FONT_GROUPS.flatMap(g => g.fonts.flatMap(f => f.families))), [])
  const legacy = LEGACY_FONTS[value]
  const legacyFamily = legacy && local ? legacy.find(f => local.has(f)) : undefined
  const chosenLocal = value.startsWith(LOCAL_PREFIX) ? value.slice(LOCAL_PREFIX.length) : legacyFamily ?? null
  const others = local ? [...local].filter(f => !catalogueFamilies.has(f)).sort((a, b) => a.localeCompare(b, "zh-CN")) : []
  if (chosenLocal && !others.includes(chosenLocal)) others.unshift(chosenLocal)

  const othersKey = others.join("\n")
  const options = useMemo(() => [
    { key: "inherit", label: "跟随设置" },
    ...groups.flatMap(g => g.fonts.map(f => ({ key: f.id, label: f.label, font: f }))),
    ...others.map(f => ({ key: LOCAL_PREFIX + f, label: f })),
  ], [groups, othersKey]) // eslint-disable-line react-hooks/exhaustive-deps -- othersKey stands for `others`
  const selectedKey = legacyFamily ? LOCAL_PREFIX + legacyFamily : value
  const selected = fontById(value)
  const triggerLabel = value === "inherit" ? "跟随设置" : selected ? selected.label : chosenLocal ?? value
  const installing = Object.entries(progress).find(([, p]) => p >= 0)?.[0]

  /* Escape: close the list only (the reader popover asks this before dismissing itself) */
  useEffect(() => { listOpenRef.current = open ? () => { setOpen(false); triggerRef.current?.focus() } : null; return () => { listOpenRef.current = null } }, [open, listOpenRef])
  /* outside press closes the list */
  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => { if (!rootRef.current?.contains(e.target as Node) && !(e.target as Element).closest?.("[data-reader-font-dialog]")) setOpen(false) }
    document.addEventListener("pointerdown", down, true)
    return () => document.removeEventListener("pointerdown", down, true)
  }, [open])
  useEffect(() => { if (!open && justInstalled) downloads.clearJustInstalled() }, [open, justInstalled, downloads])
  /* a failure closes the list and shows the dialog (approved v4) */
  useEffect(() => { if (failed) setOpen(false) }, [failed])
  useLayoutEffect(() => {
    if (!open) return
    listRef.current?.querySelector<HTMLElement>('[data-key].installing, [data-key].just-installed, [aria-selected="true"]')?.scrollIntoView({ block: "nearest" })
  }, [open, installing, justInstalled])
  /* lazily register downloaded fonts so their names render in their own face */
  useEffect(() => { if (open) for (const id of downloaded) void registerDownloadedFont(id) }, [open, downloaded])

  const nodes = useCallback(() => rootRef.current?.querySelectorAll('[data-installing="true"] .arc, [data-installing="true"] [data-part]') ?? [], [])
  useEasedPercent(installing ? progress[installing] : undefined, nodes)

  const choose = async (key: string, font?: ReaderFont) => {
    if (font && fontState(font, local, downloaded) === "downloadable") {
      const before = value
      const ok = await downloads.install(font.id)
      // switch only if the author did not pick something else meanwhile
      if (ok && useLatest.current === before) onChange(font.id)
      return
    }
    onChange(key); setOpen(false); triggerRef.current?.focus()
  }
  const useLatest = useRef(value); useLatest.current = value

  const onListKey = (e: React.KeyboardEvent) => {
    const keys = options.map(o => o.key), at = Math.max(0, keys.indexOf(active ?? selectedKey))
    const move = (i: number) => { const k = keys[(i + keys.length) % keys.length]; setActive(k); listRef.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(k)}"]`)?.scrollIntoView({ block: "nearest" }) }
    if (e.key === "ArrowDown") { e.preventDefault(); move(at + 1) }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(at - 1) }
    else if (e.key === "Home") { e.preventDefault(); move(0) }
    else if (e.key === "End") { e.preventDefault(); move(keys.length - 1) }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); const o = options.find(x => x.key === (active ?? selectedKey)); if (o) void choose(o.key, "font" in o ? o.font : undefined) }
  }

  const row = (key: string, label: string, font?: ReaderFont) => {
    const state = font ? fontState(font, local, downloaded) : "installed"
    const p = font ? progress[font.id] : undefined
    const isInstalling = p !== undefined && p >= 0, queued = p === -1
    const isFailed = !!font && failedIds.includes(font.id) && !isInstalling && !queued
    const isNew = !!font && justInstalled === font.id
    const isSelected = key === selectedKey
    const right = isInstalling ? <span className="reader-font-prog" data-installing="true"><Ring done={p === 100} /><span data-part="pct">0%</span></span>
      : queued ? <span className="reader-font-tag">等待中</span>
      : isFailed ? <><span className="reader-font-tag failed">安装失败，点击重试</span><span className="reader-font-dl"><Download aria-hidden="true" /></span></>
      : isNew ? <span className="reader-font-tag ok">已安装</span>
      : state === "downloadable" ? <><span className="reader-font-tag">未安装</span><span className="reader-font-size">{sizeLabel(font!.download!.bytes)}</span><span className="reader-font-dl"><Download aria-hidden="true" /></span></>
      : state === "bundled" ? <span className="reader-font-tag">内置</span> : null
    return <div key={key} role="option" id={`${id}-${key}`} data-key={key} aria-selected={isSelected}
      data-selected={isSelected ? "true" : undefined} data-highlighted={active === key ? "true" : undefined}
      className={cn("reader-font-option ui-menu-item", active === key && "active", isInstalling && "installing", isNew && "just-installed", isFailed && "failed")}
      title={state === "downloadable" ? "点击下载并安装" : undefined}
      onMouseDown={e => e.preventDefault()} onMouseEnter={() => setActive(key)} onClick={() => void choose(key, font)}>
      <span className="reader-font-name ui-menu-text" style={{ fontFamily: state === "downloadable" || isInstalling ? undefined : readerFontFamily(key, downloaded) || undefined }}>{label}</span>
      {right}
      <span className="reader-font-check ui-menu-indicator" aria-hidden="true">{isSelected ? <Check /> : null}</span>
    </div>
  }

  return <div ref={rootRef} className="reader-font-picker">
    <button ref={triggerRef} type="button" className="reader-font-trigger" aria-haspopup="listbox" aria-expanded={open} aria-controls={`${id}-list`} aria-label="正文字体"
      style={{ fontFamily: readerFontFamily(value, downloaded) || undefined }}
      onClick={() => { setOpen(v => !v); setActive(null) }}
      onKeyDown={e => { if (!open && (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ")) { e.preventDefault(); setOpen(true); setActive(null); requestAnimationFrame(() => listRef.current?.focus()) } }}>
      <span className="reader-font-trigger-name">{triggerLabel}</span><ChevronDown aria-hidden="true" />
    </button>
    {installing && !open && <div className="reader-font-status" role="status" data-installing="true">
      <Ring done={progress[installing] === 100} /><span className="reader-font-status-text">正在安装 {fontById(installing)?.label}…</span><span data-part="pct">0%</span>
      <span className="reader-font-bar"><i data-part="bar" /></span>
      <button type="button" onClick={() => downloads.cancel(installing)}>取消</button>
    </div>}
    {open && <div ref={listRef} id={`${id}-list`} role="listbox" aria-label="正文字体" tabIndex={-1} className="reader-font-list ui-menu"
      aria-activedescendant={active ? `${id}-${active}` : undefined} onKeyDown={onListKey}>
      {row("inherit", "跟随设置")}
      {groups.map(g => <div key={g.label} role="group" aria-label={g.label}><div className="reader-font-group ui-menu-label" aria-hidden="true">{g.label}</div>{g.fonts.map(f => row(f.id, f.label, f))}</div>)}
      {others.length > 0 && <div role="group" aria-label="本机字体"><div className="reader-font-group ui-menu-label" aria-hidden="true">本机字体</div>{others.map(f => row(LOCAL_PREFIX + f, f))}</div>}
    </div>}
    <Dialog open={!!failed && !installing} onOpenChange={o => { if (!o) downloads.clearFailure() }}>
      <DialogContent data-reader-font-dialog="" className="reader-font-dialog" role="alertdialog">
        <DialogTitle>字体安装失败</DialogTitle>
        <DialogDescription>{failed ? fontById(failed.id)?.label : ""}</DialogDescription>
        <p className="reader-font-why">{failed ? fontErrorMessage(failed.code) : ""}</p>
        <DialogFooter>
          <Button variant="outline" onClick={() => downloads.clearFailure()}>关闭</Button>
          <Button onClick={() => { const f = failed && fontById(failed.id); downloads.clearFailure(); if (f) void choose(f.id, f) }}>重试</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
}
