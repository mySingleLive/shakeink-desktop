"use client"

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type DragEvent, type RefObject } from "react"
import { BookMarked, ChevronDown, Clock, FileInput, FilePlus, FileText, Folder, FolderOpen, LayoutTemplate, LoaderCircle, MessageSquare, PenLine, Sparkles, X } from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"

import { Button } from "@/components/ui/button"
import { MenuItem, MenuSurface } from "@/components/ui/menu-surface"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { useChatModels } from "@/components/chat/use-chat-models"
import { WORK_ENTRY_TITLE_MAX, type WorkFolderProbe } from "@desktop/shared/work-entry"
import { canConfirmWorkEntry, WORK_ENTRY_LABELS, workEntryCopy, workEntryHasCreateMenu, type WorkEntryMode } from "@/lib/work-entry-rules"
import { chooseWorkFolder, clearDeferredTitle, closeWorkEntry, confirmWorkEntry, deferWorkTitle, dropWorkPaths, setWorkEntryError, setWorkEntryMode, setWorkEntryName, suggestWorkTitle, useWorkEntryStore, WORK_ENTRY_UNREADABLE_DROP } from "@/lib/desktop/work-entry"
import { useChatStore } from "@/stores/chat"
import { useDesktopStore } from "@/stores/desktop"
import "./work-entry-dialog.css"

/** docs/627 暂不起名: shown in place of the name, and as the menu item's hint. */
const DEFER_HINT = "创作中由 AI 根据主题、设定和剧情起名"
const PRESET_TEXT: Record<string, string> = { 仙侠: "题材：仙侠", 历史: "题材：历史", 科幻: "题材：科幻" }
const MODES: WorkEntryMode[] = ["create", "open", "import"]
const MODE_HINTS: Record<WorkEntryMode, string> = { create: "新建一部作品", open: "打开已有的玄印作品", import: "从文件夹或作品文件导入" }
const FORMATS_TEXT = "txt、md、doc、docx、pdf、epub、html"

type ElementRef = { current: HTMLElement | null } | RefObject<HTMLElement | null>

function setMenuFocus(panel: HTMLElement, items: HTMLElement[], index: number) {
  items.forEach(item => item.removeAttribute("data-highlighted"))
  const next = items[index]
  if (!next) return
  next.setAttribute("data-highlighted", "true")
  next.focus({ preventScroll: true })
}
/** Focus the preferred item (e.g. the selected mode) or the first item of a mounted menu. */
function focusMenuEntry(menuId: string, preferred?: string) {
  const panel = document.getElementById(menuId)
  if (!panel) return
  const items = [...panel.querySelectorAll<HTMLElement>('[role="menuitem"]:not([data-disabled])')]
  const target = (preferred ? panel.querySelector<HTMLElement>(preferred) : null) ?? items[0]
  setMenuFocus(panel, items, target ? items.indexOf(target) : -1)
}
/** A click on an open menu's own trigger must not close it through MenuSurface's outside pointerdown. */
function useTriggerPointerGuard(open: boolean, trigger: ElementRef) {
  useLayoutEffect(() => {
    if (!open) return
    const down = (event: PointerEvent) => {
      const el = trigger.current
      if (el && event.target instanceof Node && el.contains(event.target)) event.stopImmediatePropagation()
    }
    document.addEventListener("pointerdown", down, true)
    return () => document.removeEventListener("pointerdown", down, true)
  }, [open, trigger])
}
/** Hover opens these menus; the pointer leaving the trigger and its (body-portalled) menu closes after 160ms. The 4px gap
 * between trigger and panel is bridged so crossing it does not close the menu (docs/626 CM-13). */
function useHoverMenu(open: boolean, setOpen: (open: boolean) => void, trigger: ElementRef, menuId: string) {
  const hide = useRef<ReturnType<typeof setTimeout>>(undefined)
  const clear = useCallback(() => {
    if (hide.current !== undefined) { clearTimeout(hide.current); hide.current = undefined }
  }, [])
  useEffect(() => () => clear(), [clear])
  const enter = useCallback(() => { clear(); setOpen(true) }, [clear, setOpen])
  const scheduleHide = useCallback(() => {
    clear()
    hide.current = setTimeout(() => { hide.current = undefined; setOpen(false) }, 160)
  }, [clear, setOpen])
  useEffect(() => {
    if (!open) { clear(); return }
    const hit = (r: DOMRect | null | undefined, x: number, y: number) => !!r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
    const inside = (x: number, y: number) => {
      const t = trigger.current?.getBoundingClientRect(), m = document.getElementById(menuId)?.getBoundingClientRect()
      if (hit(t, x, y) || hit(m, x, y)) return true
      if (!t || !m) return false
      const left = Math.max(t.left, m.left), right = Math.min(t.right, m.right)
      const top = Math.min(t.top, m.top), bottom = Math.max(t.bottom, m.bottom)
      return right >= left && x >= left && x <= right && y >= top && y <= bottom
    }
    const move = (event: PointerEvent) => {
      if (inside(event.clientX, event.clientY)) clear()
      else if (hide.current === undefined) scheduleHide()
    }
    document.addEventListener("pointermove", move, true)
    return () => { document.removeEventListener("pointermove", move, true); clear() }
  }, [open, menuId, trigger, clear, scheduleHide])
  return { enter, scheduleHide, clear }
}
/** The dialog menus keep DOM focus on their items (↑↓ / Home / End / Enter / Space / Esc / Tab) while MenuSurface portals
 * them to the body; a layout-effect capture listener runs before MenuSurface's own keyboard listener. */
function useDialogMenuKeys({ open, menuId, trigger, onEscape, onTab, onTriggerArrow }: {
  open: boolean
  menuId: string
  trigger: ElementRef
  onEscape(): void
  onTab?(event: KeyboardEvent): void
  onTriggerArrow?(): void
}) {
  useLayoutEffect(() => {
    if (!open) return
    const key = (event: KeyboardEvent) => {
      const panel = document.getElementById(menuId)
      if (!panel) return
      const items = [...panel.querySelectorAll<HTMLElement>('[role="menuitem"]:not([data-disabled])')]
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
      const index = active ? items.indexOf(active) : -1
      const inPanel = !!active && panel.contains(active)
      const inTrigger = !!active && !!trigger.current?.contains(active)
      const stop = () => { event.preventDefault(); event.stopImmediatePropagation() }
      if (index < 0 && !inTrigger) {
        if (["ArrowDown", "ArrowUp", "Home", "End", "Enter", " "].includes(event.key)) event.stopImmediatePropagation()
        return
      }
      if (event.key === "Tab") { event.stopImmediatePropagation(); onTab?.(event); return }
      if (inTrigger && index < 0) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") { stop(); onTriggerArrow?.(); return }
        if (event.key === "Escape") { stop(); onEscape(); return }
        return
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        stop()
        if (items.length) setMenuFocus(panel, items, (index + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length)
        return
      }
      if (event.key === "Home" || event.key === "End") {
        stop()
        if (items.length) setMenuFocus(panel, items, event.key === "Home" ? 0 : items.length - 1)
        return
      }
      if (event.key === "Enter" || event.key === " ") { stop(); active?.click(); return }
      if (event.key === "Escape") { stop(); onEscape(); return }
    }
    window.addEventListener("keydown", key, true)
    return () => window.removeEventListener("keydown", key, true)
  }, [open, menuId, trigger, onEscape, onTab, onTriggerArrow])
}

type Tone = "ok" | "warn"
/** docs/625 §5 + docs/631: the line under the source. Empty folders show none. */
function detection(probe: WorkFolderProbe, listed: boolean): { tone: Tone; tag: string; text: string; files?: string[]; extra?: string } | null {
  const files = probe.source === "files"
  // A dropped selection of files that cannot be imported names the first one; a folder keeps the 625 wording.
  const unusableFiles = { tone: "warn" as const, tag: "不能使用", text: probe.folderName.startsWith("已选 ") ? `所选文件不支持导入。支持 ${FORMATS_TEXT}。` : `不支持此文件格式：${probe.folderName}。支持 ${FORMATS_TEXT}。` }
  switch (probe.kind) {
    case "empty": return null
    case "work": return { tone: "ok", tag: "玄印作品", text: listed ? `《${probe.work?.title}》已在作品列表中，打开后在侧栏定位到它。` : `这是玄印写作的作品《${probe.work?.title}》。` }
    case "novel": {
      const novel = probe.novel!
      return { tone: "ok", tag: "小说文件", text: `找到${novel.truncated ? "至少 " : " "}${novel.count} 个可导入的文件，将作为《{title}》导入。`, files: novel.samples,
        ...(novel.unsupported ? { extra: files ? `另有 ${novel.unsupported} 个不支持的文件，不会导入。` : `另有 ${novel.unsupported} 个 MOBI/AZW 暂不支持，不会导入。` } : {}) }
    }
    case "unsupported-only": return files ? unusableFiles : { tone: "warn", tag: "暂不支持", text: "文件夹中只有 MOBI、AZW 文件，暂不支持导入。请先转换为 TXT 或 DOCX，或选择其他文件夹。" }
    case "work-incomplete": return { tone: "warn", tag: "未完成", text: "这个作品还没有创建完成，请回到原来的对话重试创建。" }
    case "protected": return probe.inWorkFiles
      ? { tone: "warn", tag: "不能使用", text: "所选文件位于作品内部，不能导入。请一次只选择一个作品的文件。" }
      : { tone: "warn", tag: "不能使用", text: probe.inWork ? "不能使用作品内部的文件夹。" : "不能使用应用数据所在的文件夹。" }
    default: return files ? unusableFiles : { tone: "warn", tag: "不能使用", text: probe.limited ? "文件夹层级过深或内容过多，没有找到可导入的小说文件。" : "文件夹里有其他内容，但没有可导入的小说文件。创建新作品请选择空文件夹。" }
  }
}

function AiNaming({ disabled, presetText, canDefer, onDeferred }: { disabled: boolean; presetText?: string; canDefer: boolean; onDeferred: () => void }) {
  const busy = useWorkEntryStore(state => state.naming.busy)
  const { data } = useChatModels()
  // R2-6: the default model must be in the enabled list the service resolves from.
  const ready = !!data?.defaultModelId && data.models.some(model => model.id === data.defaultModelId)
  const [menu, setMenu] = useState(false)
  const [pop, setPop] = useState(false)
  const [brief, setBrief] = useState("")
  const button = useRef<HTMLButtonElement>(null), wrap = useRef<HTMLSpanElement>(null), area = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (pop) area.current?.focus() }, [pop])
  const blocked = disabled || !ready
  const hover = useHoverMenu(menu, setMenu, wrap, "we-ai-menu")
  const openMenu = () => { if (blocked || busy || pop) return; hover.enter() }
  const closeMenu = () => { hover.clear(); setMenu(false) }
  const focusFirst = () => focusMenuEntry("we-ai-menu")
  const quickName = () => { closeMenu(); void suggestWorkTitle("quick", undefined, presetText) }
  const closePop = () => { setPop(false); button.current?.focus() }
  const submitBrief = () => { if (!brief.trim()) return; setPop(false); button.current?.focus(); void suggestWorkTitle("brief", brief.trim(), presetText) }
  useTriggerPointerGuard(menu, wrap)
  useDialogMenuKeys({
    open: menu, menuId: "we-ai-menu", trigger: wrap,
    onEscape: () => { closeMenu(); button.current?.focus() },
    onTab: () => { closeMenu(); button.current?.focus() },
    onTriggerArrow: () => focusFirst(),
  })
  return <>
    {/* A disabled button gets no hover events, so the reason sits on the wrapper and is linked for screen readers. */}
    <span ref={wrap} className="we-ai" title={ready ? undefined : "先在设置中添加文本模型"} onMouseEnter={openMenu}>
      {!ready && <span id="we-ai-reason" className="sr-only">先在设置中添加文本模型</span>}
      <button ref={button} type="button" className="we-ai-button" disabled={blocked} aria-label={busy ? "正在起名" : "AI 起名"} aria-haspopup="menu" aria-expanded={menu}
        aria-controls={menu ? "we-ai-menu" : undefined}
        aria-describedby={ready ? undefined : "we-ai-reason"} title={ready ? undefined : "先在设置中添加文本模型"}
        onClick={() => { if (!busy) quickName() }}
        onKeyDown={event => { if (event.key === "ArrowDown") { event.preventDefault(); openMenu(); requestAnimationFrame(() => focusFirst()) } }}>
        {busy ? <LoaderCircle className="we-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
      </button>
      <MenuSurface id="we-ai-menu" open={menu} onOpenChange={next => { if (!next) closeMenu() }} anchor={wrap.current} side="bottom" align="end" sideOffset={4} aria-label="AI 起名">
        <MenuItem icon={<Sparkles />} two onSelect={quickName}>
          <span className="font-medium">快速起名</span><span className="ui-menu-desc">直接生成一个书名</span>
        </MenuItem>
        <MenuItem icon={<PenLine />} two onSelect={() => { closeMenu(); setPop(true) }}>
          <span className="font-medium">按要求起名</span><span className="ui-menu-desc">写下要求后生成</span>
        </MenuItem>
        {canDefer && <MenuItem icon={<Clock />} two onSelect={() => { closeMenu(); deferWorkTitle(); onDeferred() }}>
          <span className="font-medium">暂不起名</span><span className="ui-menu-desc">{DEFER_HINT}</span>
        </MenuItem>}
      </MenuSurface>
    </span>
    {pop && <div className="we-pop" role="dialog" aria-label="按要求起名">
      <strong>按要求起名</strong>
      <textarea ref={area} rows={4} maxLength={2000} value={brief} aria-label="起名要求" placeholder="例如：东方玄幻，主角是被逐出宗门的剑修；四个字，带点古意。"
        onChange={event => setBrief(event.target.value)}
        onKeyDown={event => {
          if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closePop() }
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) { event.preventDefault(); submitBrief() }
        }} />
      <div className="we-pop-foot"><span>⌘↩ 起名 · Esc 关闭</span><Button variant="ghost" size="sm" onClick={closePop}>取消</Button><Button size="sm" disabled={!brief.trim()} onClick={submitBrief}>起名</Button></div>
    </div>}
  </>
}

/**
 * docs/626: the 创建作品 button for an empty folder. A click (and ↩ in the name field) is 创作向导; hovering or ↓ opens
 * 创作向导 / 对话创建. The wrapper stays mounted while the button is disabled so focus is not lost (R-S1).
 */
function CreateButton({ enabled, confirming, onChoose }: { enabled: boolean; confirming: boolean; onChoose: (route: "wizard" | "chat") => void }) {
  const [menu, setMenu] = useState(false)
  const button = useRef<HTMLButtonElement>(null), wrap = useRef<HTMLSpanElement>(null)
  const shown = menu && enabled
  useEffect(() => { if (!enabled) setMenu(false) }, [enabled])
  const hover = useHoverMenu(shown, setMenu, wrap, "we-go-menu")
  const openMenu = () => { if (!enabled) return; hover.enter() }
  const closeMenu = () => { hover.clear(); setMenu(false) }
  const choose = (route: "wizard" | "chat") => { closeMenu(); onChoose(route) }
  const focusFirst = () => focusMenuEntry("we-go-menu")
  useTriggerPointerGuard(shown, wrap)
  useDialogMenuKeys({
    open: shown, menuId: "we-go-menu", trigger: wrap,
    onEscape: () => { closeMenu(); button.current?.focus() },
    // Tab leaves the menu from the button's place in the tab order; the wrapper's onBlur then closes the menu too.
    onTab: () => { closeMenu(); button.current?.focus() },
    onTriggerArrow: () => focusFirst(),
  })
  return <span ref={wrap} className="we-go" onMouseEnter={openMenu}
    onBlur={event => {
      const next = event.relatedTarget as Node | null
      const panel = document.getElementById("we-go-menu")
      if (next && (event.currentTarget.contains(next) || panel?.contains(next))) return
      closeMenu()
    }}>
    <span id="we-go-hint" className="sr-only">按 ↓ 选择创建方式</span>
    <Button ref={button} data-create-button="" disabled={!enabled} aria-haspopup={enabled ? "menu" : undefined} aria-expanded={enabled ? shown : undefined}
      aria-controls={shown ? "we-go-menu" : undefined} aria-describedby={enabled ? "we-go-hint" : undefined}
      onClick={() => choose("wizard")}
      onKeyDown={event => { if (event.key === "ArrowDown" && enabled) { event.preventDefault(); openMenu(); requestAnimationFrame(() => focusFirst()) } }}>
      {confirming && <LoaderCircle className="we-spin" aria-hidden="true" />}创建作品{enabled && <ChevronDown className="we-chev" aria-hidden="true" />}
    </Button>
    <MenuSurface id="we-go-menu" open={shown} onOpenChange={next => { if (!next) closeMenu() }} anchor={button.current} side="top" align="end" sideOffset={4} aria-label="创建方式">
      <MenuItem icon={<LayoutTemplate />} two onSelect={() => choose("wizard")}>
        <span className="font-medium">创作向导</span><span className="ui-menu-desc">选择题材和模板，逐步生成提示词</span>
      </MenuItem>
      <MenuItem icon={<MessageSquare />} two onSelect={() => choose("chat")}>
        <span className="font-medium">对话创建</span><span className="ui-menu-desc">直接在对话中和 AI 商量</span>
      </MenuItem>
    </MenuSurface>
  </span>
}

/** docs/631: the dialog title is the mode switcher; hovering or clicking it lists the three modes. */
function TitleMenu({ mode, disabled, onChange }: { mode: WorkEntryMode; disabled: boolean; onChange: (mode: WorkEntryMode) => void }) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null), anchor = useRef<HTMLDivElement>(null)
  // The menu is portalled after opening, so a keyboard open focuses the current item once it is mounted.
  const focusOnOpen = useRef(false)
  const hover = useHoverMenu(open, setOpen, anchor, "we-title-menu")
  const show = () => { if (disabled) return; hover.enter() }
  const close = (focus?: boolean) => { hover.clear(); setOpen(false); if (focus) button.current?.focus() }
  const choose = (next: WorkEntryMode) => { close(true); if (next !== mode) onChange(next) }
  const selected = '[role="menuitem"][aria-checked="true"]'
  useLayoutEffect(() => {
    if (!open || !focusOnOpen.current) return
    focusOnOpen.current = false
    focusMenuEntry("we-title-menu", selected)
  }, [open])
  useTriggerPointerGuard(open, anchor)
  useDialogMenuKeys({
    open, menuId: "we-title-menu", trigger: anchor,
    onEscape: () => close(true),
    onTab: event => { event.preventDefault(); close(true) },
    onTriggerArrow: () => focusMenuEntry("we-title-menu", selected),
  })
  return <div ref={anchor} className="we-title-anchor" onMouseEnter={show}>
    <DialogTitle className="we-title">
      <button ref={button} type="button" className="we-title-button" disabled={disabled} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? "we-title-menu" : undefined}
        onClick={show}
        onKeyDown={event => {
          // Esc closes the list whether the focus is still on the title or already inside the list.
          if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); close(true); return }
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
          event.preventDefault(); focusOnOpen.current = true; show()
        }}>
        <span>{WORK_ENTRY_LABELS[mode]}</span>
        <ChevronDown className="we-title-chev" aria-hidden="true" />
      </button>
    </DialogTitle>
    <MenuSurface id="we-title-menu" open={open} onOpenChange={next => { if (!next) close() }} anchor={button.current} side="bottom" align="start" sideOffset={6} aria-label="弹出框模式">
      {MODES.map(item => <MenuItem key={item} data-mode={item} selected={mode === item} two
        icon={item === "create" ? <FilePlus /> : item === "open" ? <FolderOpen /> : <FileInput />}
        onSelect={() => choose(item)}>
        <span className="font-medium">{WORK_ENTRY_LABELS[item]}</span><span className="ui-menu-desc">{MODE_HINTS[item]}</span>
      </MenuItem>)}
    </MenuSurface>
  </div>
}

export function WorkEntryDialog({ suspended = false }: { suspended?: boolean }) {
  const state = useWorkEntryStore()
  const queryClient = useQueryClient()
  const platform = useDesktopStore(state => state.bootstrap?.platform)
  const input = useRef<HTMLInputElement>(null)
  const undefer = useRef<HTMLButtonElement>(null)
  // The chosen menu item unmounts with the menu; × takes focus once it is rendered (docs/627).
  const focusUndefer = useRef(false)
  const { open, name, folder, phase, changed, error, naming, preset, trigger, handedOff, mode } = state
  const probe = folder?.probe ?? null
  const label = WORK_ENTRY_LABELS[mode]
  const copy = workEntryCopy(mode)
  // Windows and Linux cannot combine file and folder selection in one native dialog.
  const twoButtons = platform === "win32" || platform === "linux"
  const listed = probe?.kind === "work" && !!queryClient.getQueryData<{ novels?: { id: string }[] }>(["novels"])?.novels?.some(novel => novel.id === probe.work?.novelId)
  const busy = phase !== "idle" || naming.busy
  const deferTitle = state.deferTitle
  const canConfirm = !changed && canConfirmWorkEntry({ busy, name, probe, deferTitle })
  const line = probe && !changed ? detection(probe, listed) : null
  // Select the AI result so the author can type over it.
  const lastName = useRef(name)
  useEffect(() => { if (lastName.current !== name && !naming.busy && naming.given.at(-1) === name) input.current?.select(); lastName.current = name }, [name, naming.busy, naming.given])
  const presetText = preset ? PRESET_TEXT[preset] : undefined
  // docs/626 §2.3: 对话创建 replaces the composer draft, so it asks first, like the wizard does.
  const [replacing, setReplacing] = useState(false)
  const force = useRef<HTMLButtonElement>(null)
  const createButton = useRef<HTMLSpanElement>(null)
  const stillReplacing = replacing && open && canConfirm
  useEffect(() => { setReplacing(false) }, [name, folder, deferTitle])
  useEffect(() => { if (deferTitle && focusUndefer.current) { focusUndefer.current = false; undefer.current?.focus() } }, [deferTitle]) // eslint-disable-line react-hooks/set-state-in-effect -- any edit leaves the confirmation
  useEffect(() => { if (stillReplacing) force.current?.focus() }, [stillReplacing])
  // Leaving the question unmounts the focused footer button; focus goes back to 创建作品 once it is mounted again.
  const refocus = useRef(false)
  useEffect(() => { if (!stillReplacing && refocus.current) { refocus.current = false; createButton.current?.querySelector<HTMLButtonElement>("[data-create-button]")?.focus() } }, [stillReplacing])
  const leaveReplacing = () => { refocus.current = true; setReplacing(false) }
  const choose = (route: "wizard" | "chat") => {
    if (route === "chat" && useChatStore.getState().draft.trim()) { setReplacing(true); return }
    void confirmWorkEntry(route)
  }
  const createMode = mode === "create" && !changed && probe?.kind === "empty"
  const help = !deferTitle && !name.trim() && probe && !changed && ["empty", "work", "novel"].includes(probe.kind) ? "填写作品名称后即可继续。" : null

  // docs/631: the drop zone. Only file drags count; recognising and confirming ignore new drops.
  const [over, setOver] = useState(false)
  const depth = useRef(0)
  const isFiles = (transfer: DataTransfer | null) => !!transfer && [...transfer.types].includes("Files")
  const onDragEnter = (event: DragEvent<HTMLDivElement>) => { if (phase !== "idle" || !isFiles(event.dataTransfer)) return; event.preventDefault(); depth.current++; setOver(true) }
  const onDragOver = (event: DragEvent<HTMLDivElement>) => { if (phase !== "idle" || !isFiles(event.dataTransfer)) return; event.preventDefault(); event.dataTransfer.dropEffect = "copy"; setOver(true) }
  const onDragLeave = () => { if (!depth.current) return; depth.current = Math.max(0, depth.current - 1); if (!depth.current) setOver(false) }
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    if (phase !== "idle") return
    event.preventDefault(); depth.current = 0; setOver(false)
    if (!isFiles(event.dataTransfer)) return
    const files = [...event.dataTransfer.files]
    if (!files.length) return
    // Only paths cross the bridge; an item that is not backed by disk never reaches the main process.
    const paths = files.map(file => window.desktop?.pathForFile?.(file) ?? "")
    if (paths.some(path => !path)) { setWorkEntryError(WORK_ENTRY_UNREADABLE_DROP); return }
    void dropWorkPaths(paths)
  }
  useEffect(() => { if (phase !== "idle") { depth.current = 0; setOver(false) } }, [phase])
  useEffect(() => { if (!open) { depth.current = 0; setOver(false) } }, [open])
  const pickKind = twoButtons ? (probe?.source === "files" ? "files" : "folder") : "any"

  return <Dialog open={open && !suspended} onOpenChange={(value, details) => {
    // Esc while asking to replace only leaves the question (R-S2), like the wizard's detail layer.
    if (!value && stillReplacing && details?.reason === "escape-key") { details.cancel(); leaveReplacing(); return }
    if (!value) closeWorkEntry()
  }}>
    <DialogContent className="we-dialog chatpane" showCloseButton={false} initialFocus={input} finalFocus={() => handedOff ? false : trigger?.isConnected ? trigger : true}>
      <header className="we-header"><TitleMenu mode={mode} disabled={phase !== "idle"} onChange={setWorkEntryMode} />
        <DialogDescription className="sr-only">填写作品名称，并选择或拖入文件夹、作品文件。</DialogDescription>
        <Button variant="ghost" size="icon-sm" aria-label="关闭" onClick={closeWorkEntry}><X /></Button></header>
      <div className="we-name-wrap">
        <div className="we-name" data-deferred={deferTitle ? "" : undefined}>
          <span className="we-name-icon" aria-hidden="true"><BookMarked /></span>
          <span className="we-name-field">
          <input ref={input} aria-label={deferTitle ? "作品名称：暂不起名" : "作品名称"} placeholder={deferTitle ? undefined : "作品名称"} maxLength={WORK_ENTRY_TITLE_MAX} autoComplete="off"
            value={deferTitle ? "" : name} readOnly={naming.busy || deferTitle} aria-describedby={deferTitle ? "we-deferred-hint" : undefined}
            onChange={event => { if (!deferTitle) setWorkEntryName(event.target.value) }}
            onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing && canConfirm && !stillReplacing) { event.preventDefault(); void confirmWorkEntry() } }} />
          {deferTitle && <span className="we-deferred" aria-hidden="true"><b>暂不起名</b><span>{DEFER_HINT}</span></span>}
          </span>
          {deferTitle && <span id="we-deferred-hint" className="sr-only">{DEFER_HINT}</span>}
          {deferTitle && <button ref={undefer} type="button" className="we-undefer" aria-label="取消暂不起名" disabled={phase !== "idle"}
            onClick={() => { clearDeferredTitle(); input.current?.focus() }}><X aria-hidden="true" /></button>}
          {mode !== "open" && <AiNaming disabled={phase !== "idle"} presetText={presetText} canDefer={mode === "create" && (!probe || probe.kind === "empty")}
            onDeferred={() => { if (deferTitle) undefer.current?.focus(); else focusUndefer.current = true }} />}
        </div>
        {(naming.error || help) && <p className={naming.error ? "we-help we-help-muted" : "we-help"}>{naming.error ?? help}</p>}
      </div>
      <div className={`we-folder${folder ? "" : " we-folder-empty"}${over ? " we-folder-over" : ""}`} data-over={over ? "" : undefined}
        onDragEnter={onDragEnter} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
        {!folder ? (phase === "choosing"
          ? <div className="we-detect"><LoaderCircle className="we-spin" aria-hidden="true" /><span role="status">正在识别所选内容…</span></div>
          : <>
            <strong>{over ? "松开即可使用" : copy.main}</strong>
            <span className="we-folder-sub">{copy.sub}</span>
            <div className="we-folder-buttons">
              {twoButtons
                ? <>
                  <Button variant="secondary" size="sm" disabled={phase !== "idle"} onClick={() => void chooseWorkFolder("folder")}><FolderOpen aria-hidden="true" />选择文件夹</Button>
                  <Button variant="secondary" size="sm" disabled={phase !== "idle"} onClick={() => void chooseWorkFolder("files")}><FileText aria-hidden="true" />选择文件</Button>
                </>
                : <Button variant="secondary" size="sm" disabled={phase !== "idle"} onClick={() => void chooseWorkFolder("any")}><FolderOpen aria-hidden="true" />打开</Button>}
            </div>
          </>)
          : <>
            {over && <span className="we-folder-hint">松开即可更换</span>}
            <div className="we-picked">
              <span className="we-picked-icon" aria-hidden="true">{probe!.source === "files" ? <FileText /> : <Folder />}</span>
              <span className="we-picked-text"><b>{probe!.folderName}</b><code title={probe!.displayPath}>{probe!.displayPath}</code></span>
              <Button variant="outline" size="sm" disabled={phase !== "idle"} onClick={() => void chooseWorkFolder(pickKind)}>更换</Button>
            </div>
            {phase === "choosing" ? <div className="we-detect"><LoaderCircle className="we-spin" aria-hidden="true" /><span role="status">{probe!.source === "files" ? "正在识别所选文件…" : "正在识别文件夹内容…"}</span></div>
              : changed ? <div className="we-detect"><span className="we-tag we-tag-warn">已变化</span><span>所选文件夹的内容已变化，请重新选择。</span></div>
              : line && <div className="we-detect" role="status"><span className={`we-tag we-tag-${line.tone}`}>{line.tag}</span><div className="we-detect-text">
                <div>{line.text.replace("{title}", () => name.trim() || probe!.novel?.suggestedTitle || "")}</div>
                {line.files && <div className="we-files">{line.files.map(file => <span key={file}>{file}</span>)}</div>}
                {line.extra && <div className="we-extra">⚠ {line.extra}</div>}
              </div></div>}
          </>}
      </div>
      {error && <p className="we-error" role="alert">{error}</p>}
      {stillReplacing ? <footer className="we-footer we-confirm">
        <span>将替换输入框已有内容，确认？</span>
        <Button variant="outline" onClick={leaveReplacing}>返回</Button>
        <Button ref={force} onClick={() => { setReplacing(false); void confirmWorkEntry("chat") }}>仍要替换</Button>
      </footer> : <footer className="we-footer">
        <Button variant="secondary" onClick={closeWorkEntry}>取消</Button>
        {createMode ? <span ref={createButton} className="we-go-host"><CreateButton enabled={workEntryHasCreateMenu(probe, canConfirm)} confirming={phase === "confirming"} onChoose={choose} /></span>
          : <Button disabled={!canConfirm} onClick={() => void confirmWorkEntry()}>{phase === "confirming" && <LoaderCircle className="we-spin" aria-hidden="true" />}{label}</Button>}
      </footer>}
    </DialogContent>
  </Dialog>
}
