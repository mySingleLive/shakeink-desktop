"use client"

import { useEffect, useRef, useState, type KeyboardEvent } from "react"
import { BookMarked, ChevronDown, Folder, FolderOpen, LayoutTemplate, LoaderCircle, MessageSquare, Sparkles, X } from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { useChatModels } from "@/components/chat/use-chat-models"
import { WORK_ENTRY_TITLE_MAX, type WorkFolderProbe } from "@desktop/shared/work-entry"
import { canConfirmWorkEntry, WORK_ENTRY_LABELS, workEntryHasCreateMenu, workEntryMode } from "@/lib/work-entry-rules"
import { chooseWorkFolder, clearDeferredTitle, closeWorkEntry, confirmWorkEntry, deferWorkTitle, setWorkEntryName, suggestWorkTitle, useWorkEntryStore } from "@/lib/desktop/work-entry"
import { useChatStore } from "@/stores/chat"
import "./work-entry-dialog.css"

/** docs/627 暂不起名: shown in place of the name, and as the menu item's hint. */
const DEFER_HINT = "创作中由 AI 根据主题、设定和剧情起名"
const PRESET_TEXT: Record<string, string> = { 仙侠: "题材：仙侠", 历史: "题材：历史", 科幻: "题材：科幻" }

type Tone = "ok" | "warn"
/** docs/625 §5 + design: the line under the folder. Empty folders show none. */
function detection(probe: WorkFolderProbe, listed: boolean): { tone: Tone; tag: string; text: string; files?: string[]; extra?: string } | null {
  switch (probe.kind) {
    case "empty": return null
    case "work": return { tone: "ok", tag: "玄印作品", text: listed ? `《${probe.work?.title}》已在作品列表中，打开后在侧栏定位到它。` : `这是玄印写作的作品《${probe.work?.title}》。` }
    case "novel": {
      const novel = probe.novel!
      return { tone: "ok", tag: "小说文件", text: `找到${novel.truncated ? "至少 " : " "}${novel.count} 个可导入的文件，将作为《{title}》导入。`, files: novel.samples, ...(novel.unsupported ? { extra: `另有 ${novel.unsupported} 个 EPUB/MOBI 暂不支持，不会导入。` } : {}) }
    }
    case "unsupported-only": return { tone: "warn", tag: "暂不支持", text: "文件夹中只有 EPUB、MOBI 文件，暂不支持导入。请先转换为 TXT 或 DOCX，或选择其他文件夹。" }
    case "work-incomplete": return { tone: "warn", tag: "未完成", text: "这个作品还没有创建完成，请回到原来的对话重试创建。" }
    case "protected": return { tone: "warn", tag: "不能使用", text: probe.inWork ? "不能使用作品内部的文件夹。" : "不能使用应用数据所在的文件夹。" }
    default: return { tone: "warn", tag: "不能使用", text: probe.limited ? "文件夹层级过深或内容过多，没有找到可导入的小说文件。" : "文件夹里有其他内容，但没有可导入的小说文件。创建新作品请选择空文件夹。" }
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
  const button = useRef<HTMLButtonElement>(null), quick = useRef<HTMLButtonElement>(null), area = useRef<HTMLTextAreaElement>(null)
  const hide = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(hide.current), [])
  useEffect(() => { if (pop) area.current?.focus() }, [pop])
  const blocked = disabled || !ready
  const openMenu = () => { if (blocked || busy || pop) return; clearTimeout(hide.current); setMenu(true) }
  const closeMenu = () => { clearTimeout(hide.current); setMenu(false) }
  const quickName = () => { closeMenu(); void suggestWorkTitle("quick", undefined, presetText) }
  const closePop = () => { setPop(false); button.current?.focus() }
  const submitBrief = () => { if (!brief.trim()) return; setPop(false); button.current?.focus(); void suggestWorkTitle("brief", brief.trim(), presetText) }
  const menuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")], index = items.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); items[(index + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus() }
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeMenu(); button.current?.focus() }
  }
  return <>
    {/* A disabled button gets no hover events, so the reason sits on the wrapper and is linked for screen readers. */}
    <span className="we-ai" title={ready ? undefined : "先在设置中添加文本模型"} onMouseEnter={openMenu} onMouseLeave={() => { hide.current = setTimeout(closeMenu, 160) }}>
      {!ready && <span id="we-ai-reason" className="sr-only">先在设置中添加文本模型</span>}
      <button ref={button} type="button" className="we-ai-button" disabled={blocked} aria-label={busy ? "正在起名" : "AI 起名"} aria-haspopup="menu" aria-expanded={menu}
        aria-describedby={ready ? undefined : "we-ai-reason"} title={ready ? undefined : "先在设置中添加文本模型"}
        onClick={() => { if (!busy) quickName() }}
        onKeyDown={event => { if (event.key === "ArrowDown") { event.preventDefault(); openMenu(); requestAnimationFrame(() => quick.current?.focus()) } }}>
        {busy ? <LoaderCircle className="we-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
      </button>
      {menu && <div className="we-menu" role="menu" aria-label="AI 起名" onKeyDown={menuKey}>
        <button ref={quick} type="button" role="menuitem" onClick={quickName}><b>快速起名</b><span>直接生成一个书名</span></button>
        <button type="button" role="menuitem" onClick={() => { closeMenu(); setPop(true) }}><b>按要求起名</b><span>写下要求后生成</span></button>
        {canDefer && <button type="button" role="menuitem" onClick={() => { closeMenu(); deferWorkTitle(); onDeferred() }}><b>暂不起名</b><span>{DEFER_HINT}</span></button>}
      </div>}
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
  const button = useRef<HTMLButtonElement>(null), first = useRef<HTMLButtonElement>(null)
  const hide = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(hide.current), [])
  const shown = menu && enabled
  const openMenu = () => { if (!enabled) return; clearTimeout(hide.current); setMenu(true) }
  const closeMenu = () => { clearTimeout(hide.current); setMenu(false) }
  const choose = (route: "wizard" | "chat") => { closeMenu(); onChoose(route) }
  const menuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")], index = items.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); items[(index + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus() }
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeMenu(); button.current?.focus() }
    // Tab leaves the menu from the button's place in the tab order; the wrapper's onBlur then closes the menu.
    // Closing here would unmount the focused item before the browser moves focus, dropping it out of the dialog.
    if (event.key === "Tab") button.current?.focus()
  }
  return <span className="we-go" onMouseEnter={openMenu} onMouseLeave={() => { hide.current = setTimeout(closeMenu, 160) }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) closeMenu() }}>
    <span id="we-go-hint" className="sr-only">按 ↓ 选择创建方式</span>
    <Button ref={button} data-create-button="" disabled={!enabled} aria-haspopup={enabled ? "menu" : undefined} aria-expanded={enabled ? shown : undefined}
      aria-controls={shown ? "we-go-menu" : undefined} aria-describedby={enabled ? "we-go-hint" : undefined}
      onClick={() => choose("wizard")}
      onKeyDown={event => { if (event.key === "ArrowDown" && enabled) { event.preventDefault(); openMenu(); requestAnimationFrame(() => first.current?.focus()) } }}>
      {confirming && <LoaderCircle className="we-spin" aria-hidden="true" />}创建作品{enabled && <ChevronDown className="we-chev" aria-hidden="true" />}
    </Button>
    {shown && <div id="we-go-menu" className="we-menu we-menu-up" role="menu" aria-label="创建方式" onKeyDown={menuKey}>
      <button ref={first} type="button" role="menuitem" tabIndex={-1} onClick={() => choose("wizard")}><span className="we-menu-row"><LayoutTemplate aria-hidden="true" /><span><b>创作向导</b><span>选择题材和模板，逐步生成提示词</span></span></span></button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => choose("chat")}><span className="we-menu-row"><MessageSquare aria-hidden="true" /><span><b>对话创建</b><span>直接在对话中和 AI 商量</span></span></span></button>
    </div>}
  </span>
}

export function WorkEntryDialog({ suspended = false }: { suspended?: boolean }) {
  const state = useWorkEntryStore()
  const queryClient = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const undefer = useRef<HTMLButtonElement>(null)
  // The chosen menu item unmounts with the menu; × takes focus once it is rendered (docs/627).
  const focusUndefer = useRef(false)
  const { open, name, folder, phase, changed, error, naming, preset, trigger, handedOff } = state
  const probe = folder?.probe ?? null
  const mode = workEntryMode(changed ? null : probe)
  const label = WORK_ENTRY_LABELS[mode]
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
  return <Dialog open={open && !suspended} onOpenChange={(value, details) => {
    // Esc while asking to replace only leaves the question (R-S2), like the wizard's detail layer.
    if (!value && stillReplacing && details?.reason === "escape-key") { details.cancel(); leaveReplacing(); return }
    if (!value) closeWorkEntry()
  }}>
    <DialogContent className="we-dialog chatpane" showCloseButton={false} initialFocus={input} finalFocus={() => handedOff ? false : trigger?.isConnected ? trigger : true}>
      <header className="we-header"><DialogTitle>{label}</DialogTitle><DialogDescription className="sr-only">填写作品名称并选择此电脑上的文件夹。</DialogDescription>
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
          {probe?.kind !== "work" && <AiNaming disabled={phase !== "idle"} presetText={presetText} canDefer={!probe || probe.kind === "empty"}
            onDeferred={() => { if (deferTitle) undefer.current?.focus(); else focusUndefer.current = true }} />}
        </div>
        {(naming.error || help) && <p className={naming.error ? "we-help we-help-muted" : "we-help"}>{naming.error ?? help}</p>}
      </div>
      {!folder ? <div className="we-folder we-folder-empty">
        <strong>选择此电脑上的文件夹</strong>
        <Button variant="secondary" size="sm" disabled={phase !== "idle"} onClick={() => void chooseWorkFolder()}>{phase === "choosing" ? <LoaderCircle className="we-spin" aria-hidden="true" /> : <FolderOpen aria-hidden="true" />}打开</Button>
      </div> : <div className="we-folder">
        <div className="we-picked">
          <span className="we-picked-icon" aria-hidden="true"><Folder /></span>
          <span className="we-picked-text"><b>{probe!.folderName}</b><code title={probe!.displayPath}>{probe!.displayPath}</code></span>
          <Button variant="outline" size="sm" disabled={phase !== "idle"} onClick={() => void chooseWorkFolder()}>更换</Button>
        </div>
        {phase === "choosing" ? <div className="we-detect"><LoaderCircle className="we-spin" aria-hidden="true" /><span role="status">正在识别文件夹内容…</span></div>
          : changed ? <div className="we-detect"><span className="we-tag we-tag-warn">已变化</span><span>所选文件夹的内容已变化，请重新选择。</span></div>
          : line && <div className="we-detect" role="status"><span className={`we-tag we-tag-${line.tone}`}>{line.tag}</span><div className="we-detect-text">
            <div>{line.text.replace("{title}", () => name.trim() || probe!.novel?.suggestedTitle || "")}</div>
            {line.files && <div className="we-files">{line.files.map(file => <span key={file}>{file}</span>)}</div>}
            {line.extra && <div className="we-extra">⚠ {line.extra}</div>}
          </div></div>}
      </div>}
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
