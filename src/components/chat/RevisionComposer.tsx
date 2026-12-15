"use client"

/**
 * docs/629「告诉 AI 怎么改」：问答面板推荐任务下方的修改意见输入框。
 * 收起态是一枚输入框样式的按钮；展开后与 AI 对话输入框同一套编辑器（contenteditable + 引用芯片）、
 * @ 候选、「＋」插入引用、粘贴/剪切/拖入芯片，以及在本节点上注册的 AI 输入框快捷键（跟随用户绑定）。
 * 提交校验与载荷由 StoryTaskNavigationPanel 负责；本组件只管编辑与按键。
 */
import { useEffect, useMemo, useRef, useState, type MutableRefObject, type RefObject } from "react"
import { ArrowUp, AtSign, PenLine, Plus } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { parseSceneIdentity } from "@/lib/scene-context"
import { splitMentionToken } from "@/lib/mention-token"
import { useChatStore } from "@/stores/chat"
import { useDesktopStore } from "@/stores/desktop"
import { useDesktopCommands } from "@/lib/desktop/use-command-target"
import { consumeDesktopComposerPaste } from "@/lib/desktop/native-text-edits"
import { ComposerHistory } from "@/lib/desktop/composer-history"
import { CHAT_OPEN_MODEL_PICKER_EVENT, dispatchChatUiEvent } from "./ui-events"
import { MentionItemVisual, MentionPopup, MENTION_GROUP_ICONS } from "./MentionPopup"
import { useMentionCandidates, type MentionItem } from "./use-mention-candidates"
import { useNovelEntityIndex } from "./use-entity-index"
import { ComposerChipHoverCard } from "./ComposerChipHoverCard"
import { hasChipDrag, readChipDrag } from "./chip-drag"
import {
  deleteDraftSelection, editorToText, filterMentionGroups, getCaretTextOffset, getDropTextOffset, getMentionAtCaret,
  insertDraftAtCaret, insertMentionChip, insertTextAtCaret, renderDraftIntoEditor, selectedEditorText, type ChipData,
} from "./composer-editor"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

/** 修改意见的输入历史：只记意见原文（主输入框历史里是【回答问题】包装文本，不能共用）。 */
const revisionHistory = new ComposerHistory()
const toChip = (item: MentionItem): ChipData => ({ insertText: item.insertText, label: item.name, groupLabel: item.groupLabel, kind: item.kind, avatarUrl: item.avatarUrl, settingType: item.settingType })
/** 收起态预览：首行，引用序列显示为 @名称。 */
const previewLine = (text: string) => text.split("\n").find(line => line.trim())?.replace(/@\[[^\]\n]*?\/([^\]\n]*)\](?:\([^)\n]*\))?/g, "@$1").trim() ?? ""
const caretToEnd = (el: HTMLElement) => {
  const range = document.createRange(); range.selectNodeContents(el); range.collapse(false)
  const selection = window.getSelection(); selection?.removeAllRanges(); selection?.addRange(range)
}

export interface RevisionTarget { key: string; title: string }
export interface RevisionComposerProps {
  novelId: string | null
  targets: RevisionTarget[]
  picked: string[]
  onPick: (keys: string[]) => void
  text: string
  onText: (text: string) => void
  open: boolean
  onOpenChange: (open: boolean) => void
  busy: boolean
  error?: string
  /** 提交请求；返回 true 表示已通过校验并发出（计入输入历史）。 */
  onSubmit: (text: string) => boolean
  /** 入口提示（跟随 ai.send / ai.newline 绑定），如「Enter 提交，Shift+Enter 换行」。 */
  hint: string
  /** 面板的 Esc 归属据此让出给 @ 候选。 */
  mentionOpenRef: MutableRefObject<boolean>
  entryRef: RefObject<HTMLButtonElement | null>
}
export function RevisionComposer({ novelId, targets, picked, onPick, text, onText, open, onOpenChange, busy, error, onSubmit, hint, mentionOpenRef, entryRef }: RevisionComposerProps) {
  const rootRef = useRef<HTMLDivElement>(null), editorRef = useRef<HTMLDivElement>(null)
  const conversationId = useChatStore(s => s.conversationId), draftId = useChatStore(s => s.draftId)
  const historyKey = `revise:${conversationId ?? draftId}`
  const groups = useMentionCandidates(novelId)
  const entityIndex = useNovelEntityIndex(novelId)
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null)
  const [mentionIndex, setMentionIndex] = useState(0)
  const dismissed = useRef<{ start: number; query: string } | null>(null)
  const [composing, setComposing] = useState(false)
  const lastSynced = useRef(text)
  const filtered = useMemo(() => mention ? filterMentionGroups(groups, mention.query) : [], [mention, groups])
  const flat = useMemo(() => filtered.flatMap(g => g.items), [filtered])
  mentionOpenRef.current = !!mention
  const hydrate = useMemo(() => {
    const map = new Map<string, ChipData>()
    for (const g of groups) for (const item of g.items) map.set(item.insertText, toChip(item))
    return (insertText: string) => map.get(insertText)
  }, [groups])
  const errorId = "revision-composer-error"
  const markEmpty = (el: HTMLElement, value: string) => {
    if (window.desktop) el.dataset.desktopEmpty = value === "" ? "true" : "false"
    else if (value === "" && el.innerHTML !== "") el.innerHTML = ""
  }

  // 展开时把草稿渲染进编辑器；只有作者主动展开才夺取焦点（恢复的草稿自动展开时不抢走别处的焦点）。
  const focusOnOpen = useRef(false)
  const requestOpen = () => { focusOnOpen.current = true; onOpenChange(true) }
  useEffect(() => {
    const el = editorRef.current
    if (!open || !el) return
    renderDraftIntoEditor(el, text, hydrate); lastSynced.current = text; markEmpty(el, text)
    if (focusOnOpen.current) { focusOnOpen.current = false; el.focus(); caretToEnd(el) }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  // 提交中保持可编辑（切换 contentEditable 会让焦点掉到 body），只拦下输入；失败后焦点仍在编辑区。
  const busyRef = useRef(busy); busyRef.current = busy
  useEffect(() => {
    const el = editorRef.current
    if (!open || !el) return
    const block = (event: Event) => { if (busyRef.current) event.preventDefault() }
    el.addEventListener("beforeinput", block)
    return () => el.removeEventListener("beforeinput", block)
  }, [open])
  useEffect(() => {
    const el = editorRef.current
    if (!el || text === lastSynced.current) return
    lastSynced.current = text
    renderDraftIntoEditor(el, text, hydrate); markEmpty(el, text)
  }, [text, hydrate])

  const updateMention = () => {
    const el = editorRef.current
    if (!el || !novelId) { setMention(null); return }
    const caret = getCaretTextOffset(el)
    const found = caret == null ? null : getMentionAtCaret(editorToText(el), caret)
    if (!found) { dismissed.current = null; setMention(null); return }
    // Esc 忽略过的同一片段：过滤词没变就保持关闭，继续输入后自动复活（同主输入框）
    if (dismissed.current && dismissed.current.start === found.start && dismissed.current.query === found.query) { setMention(null); return }
    if (found.query !== mention?.query) setMentionIndex(0)
    setMention(found)
  }
  const sync = () => {
    const el = editorRef.current
    if (!el) return
    const value = editorToText(el)
    markEmpty(el, value); lastSynced.current = value; onText(value); updateMention()
  }
  const closeMention = () => { dismissed.current = mention; setMention(null) }
  const selectMention = (item: MentionItem) => {
    const el = editorRef.current
    if (!el || !mention) return
    insertMentionChip(el, toChip(item), mention.start, getCaretTextOffset(el) ?? editorToText(el).length)
    setMention(null); sync()
  }
  const insertAtCaret = (item: MentionItem) => {
    const el = editorRef.current
    if (!el) return
    el.focus()
    const caret = getCaretTextOffset(el) ?? editorToText(el).length
    insertMentionChip(el, toChip(item), caret, caret); sync()
  }
  const submit = () => {
    const el = editorRef.current
    if (!el || composing || mention) return
    const value = editorToText(el)
    if (onSubmit(value)) revisionHistory.remember(historyKey, value)
  }
  const historyInput = (direction: -1 | 1) => {
    const el = editorRef.current
    if (!el) return
    const value = revisionHistory.move(historyKey, direction, editorToText(el))
    if (value === editorToText(el)) return
    renderDraftIntoEditor(el, value, hydrate); markEmpty(el, value); lastSynced.current = value; onText(value)
    el.focus(); caretToEnd(el)
  }
  const clear = () => {
    const el = editorRef.current
    if (!el) return
    el.focus()
    const selection = window.getSelection(), range = document.createRange()
    range.selectNodeContents(el); selection?.removeAllRanges(); selection?.addRange(range)
    document.execCommand("delete"); sync()
  }
  const collapse = (refocus: boolean) => {
    setMention(null); onOpenChange(false)
    if (refocus) requestAnimationFrame(() => entryRef.current?.focus())
  }

  useDesktopCommands({
    "ai.send": { enabled: () => open && !composing && !mention, run: submit },
    "ai.newline": { enabled: () => open && !mention, run: () => { editorRef.current?.focus(); document.execCommand("insertLineBreak"); sync() } },
    "ai.models": () => dispatchChatUiEvent(CHAT_OPEN_MODEL_PICKER_EVENT),
    "ai.mention": { enabled: () => open && !!novelId, run: () => { const el = editorRef.current; if (!el) return; el.focus(); insertTextAtCaret(el, "@"); sync() } },
    "ai.mentionNext": { enabled: () => !!mention && flat.length > 0, run: () => setMentionIndex(i => (i + 1) % flat.length) },
    "ai.mentionPrev": { enabled: () => !!mention && flat.length > 0, run: () => setMentionIndex(i => (i - 1 + flat.length) % flat.length) },
    "ai.mentionConfirm": { enabled: () => !!mention && flat.length > 0, run: () => selectMention(flat[Math.min(mentionIndex, flat.length - 1)]) },
    "ai.mentionClose": { enabled: () => !!mention, run: closeMention },
    "ai.clear": { enabled: () => open, run: clear },
    "ai.historyPrev": { enabled: () => open, run: () => historyInput(-1) },
    "ai.historyNext": { enabled: () => open, run: () => historyInput(1) },
  }, rootRef)

  // 展开后点击输入框以外的地方：没有填写任何内容时收起；菜单等浮层（portal）里的点击不算外部。
  // 用 click 而不是 pointerdown：从侧栏把实体卡片拖进来时，按下发生在框外，不能在拖动开始时就收起（docs/629 RE-06）。
  useEffect(() => {
    if (!open) return
    const down = (event: MouseEvent) => {
      const target = event.target as Element | null
      if (!target || rootRef.current?.contains(target) || target.closest?.('[role="menu"],[data-slot$="-content"]')) return
      const el = editorRef.current
      if (el && editorToText(el).trim()) return
      setMention(null); onOpenChange(false)
    }
    document.addEventListener("click", down, true)
    return () => document.removeEventListener("click", down, true)
  }, [open, onOpenChange])
  const icon = <span data-revision-icon className="flex size-5 shrink-0 items-center justify-center rounded-full border text-[11px] text-muted-foreground"><PenLine className="size-3" aria-hidden="true" /></span>
  const placeholder = `告诉 AI 怎么改…（@ 引用角色 / 设定；${hint}）`
  if (!open) {
    const preview = previewLine(text)
    return <button ref={entryRef} type="button" data-revision-entry aria-expanded={false} aria-controls="revision-composer" disabled={busy}
      className="mt-1 flex w-full items-center gap-2 rounded-composer border border-(--chat-line-strong) bg-chat-surface px-3 py-2.5 text-left text-[13px] text-muted-foreground transition-colors cursor-text hover:border-ring disabled:cursor-default disabled:opacity-50"
      onClick={requestOpen} onKeyDown={event => { if (event.key === " ") event.preventDefault() }} onKeyUp={event => { if (event.key === " ") requestOpen() }}>
      {icon}<span className={cn("min-w-0 flex-1 truncate", preview && "text-foreground")}>{preview || placeholder}</span>
    </button>
  }
  const many = targets.length > 1
  return <div ref={rootRef} id="revision-composer" data-revision-composer data-open="true" className="relative mt-1 rounded-composer border border-ring bg-chat-surface"
    onKeyDown={event => {
      // Web（无桌面 bootstrap）：Esc 先关候选，再收起；桌面端 Esc 由 storyNavigation.escape / ai.mentionClose 分发，到不了这里。
      if (event.key !== "Escape" || busy || useDesktopStore.getState().bootstrap || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || event.defaultPrevented) return
      event.preventDefault()
      if (mention) closeMention()
      else collapse(true)
    }}>
    {mention && <MentionPopup groups={filtered} activeIndex={mentionIndex} onActiveChange={setMentionIndex} onSelect={selectMention} onClose={() => setMention(null)} onDismiss={closeMention} />}
    <ComposerChipHoverCard containerRef={editorRef} novelId={novelId} index={entityIndex} />
    <div className="flex flex-wrap items-center gap-1.5 px-3 pt-2 text-xs">
      {many ? <><b className="mr-1 font-medium">修改范围</b>{targets.map(target => {
        const on = picked.includes(target.key), last = on && picked.length === 1
        return <button key={target.key} type="button" data-revision-target aria-pressed={on} aria-disabled={last || busy} title={last ? "至少保留一个" : undefined}
          className={cn("rounded-full border px-2.5 py-px text-xs", on ? "border-primary text-primary" : "border-(--chat-line-strong) text-muted-foreground hover:text-foreground")}
          onClick={() => { if (last || busy) return; onPick(on ? picked.filter(key => key !== target.key) : targets.map(t => t.key).filter(key => key === target.key || picked.includes(key))) }}>{on ? "✓ " : ""}{target.title}</button>
      })}</> : <><b className="mr-1 font-medium">修改</b><span className="text-muted-foreground">{targets[0]?.title}</span></>}
    </div>
    <div ref={editorRef} contentEditable suppressContentEditableWarning data-text-input role="textbox" aria-multiline="true" aria-label="修改意见" aria-readonly={busy}
      aria-describedby={error ? errorId : undefined} data-placeholder={placeholder}
      className="chat-composer-editable cursor-text max-h-[240px] min-h-[64px] w-full overflow-y-auto bg-transparent px-3.5 pt-2 pb-1 text-[13.5px] leading-[1.6] wrap-break-word whitespace-pre-wrap text-foreground outline-none"
      onCompositionStart={() => setComposing(true)} onCompositionEnd={() => { setComposing(false); sync() }}
      onInput={sync} onKeyUp={updateMention} onClick={updateMention}
      onCopy={event => { const value = selectedEditorText(event.currentTarget); if (value === null) return; event.clipboardData.setData("text/plain", value); event.preventDefault() }}
      onPaste={event => {
        const paste = (value: string) => { if (busy) throw new Error("修改意见输入框只读，未粘贴内容"); if (value) insertDraftAtCaret(event.currentTarget, value, hydrate, { nativeUndo: !!window.desktop }); sync() }
        if (consumeDesktopComposerPaste(event.nativeEvent, paste)) { event.preventDefault(); return }
        event.preventDefault()
        if (busy) return
        try { paste(event.clipboardData.getData("text/plain")) } catch { toast.error("修改意见输入框无法粘贴，请重试") }
      }}
      onCut={event => {
        if (!window.desktop) return
        event.preventDefault()
        if (busy) return
        const value = selectedEditorText(event.currentTarget)
        if (value === null) return
        event.clipboardData.setData("text/plain", value)
        try { deleteDraftSelection(event.currentTarget); sync() } catch { toast.error("修改意见输入框无法剪切，请重试") }
      }}
      onDragOver={event => { if (busy || !hasChipDrag(event.dataTransfer)) return; event.preventDefault(); event.dataTransfer.dropEffect = "copy" }}
      onDrop={event => {
        if (busy) return
        const chip = readChipDrag(event.dataTransfer)
        if (!chip) return
        event.preventDefault(); event.stopPropagation()
        const identity = parseSceneIdentity(splitMentionToken(chip.insertText).payload)
        if (chip.kind === "scene" && (!identity || identity.novelId !== novelId)) { toast.error("该场景属于另一部作品或引用已失效"); return }
        const el = event.currentTarget
        el.focus()
        const offset = getDropTextOffset(el, event.clientX, event.clientY) ?? editorToText(el).length
        insertMentionChip(el, chip, offset, offset); sync()
      }}
      onBlur={() => setMention(null)}
      onKeyDown={event => {
        // 桌面端快捷键由 DesktopCommandController 按已提交绑定分发（含候选上下文）；这里只是 Web 回退。
        if (useDesktopStore.getState().bootstrap || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
        if (mention && flat.length) {
          if (event.key === "ArrowDown") { event.preventDefault(); setMentionIndex(i => (i + 1) % flat.length); return }
          if (event.key === "ArrowUp") { event.preventDefault(); setMentionIndex(i => (i - 1 + flat.length) % flat.length); return }
          if (event.key === "Enter" || event.key === "Tab") { event.preventDefault(); selectMention(flat[Math.min(mentionIndex, flat.length - 1)]); return }
        }
        if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); submit() }
      }} />
    {error && <p id={errorId} data-revision-error role="alert" className="px-3.5 pb-1 text-[11.5px] text-primary">{error}</p>}
    <div className="flex items-center gap-1.5 px-2 pt-1 pb-2">
      <DropdownMenu>
        <DropdownMenuTrigger disabled={!novelId || busy} render={<button type="button" title="插入角色·场景·大纲" aria-label="插入角色·场景·大纲" className="flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-hover-wash hover:text-foreground disabled:opacity-40" />}>
          <Plus className="size-3.5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" sideOffset={8} className="w-52">
          {groups.length === 0 ? <DropdownMenuItem disabled>暂无可引用资源</DropdownMenuItem> : groups.map(g => {
            const GroupIcon = MENTION_GROUP_ICONS[g.key] ?? AtSign
            return <DropdownMenuSub key={g.key}>
              <DropdownMenuSubTrigger><GroupIcon className="ui-menu-icon" /><span className="ui-menu-text">{g.label}</span><span className="ui-menu-shortcut">{g.items.length}</span></DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-64"><DropdownMenuGroup><DropdownMenuLabel>{g.label}</DropdownMenuLabel>
                {g.items.map(item => <DropdownMenuItem key={item.key} onClick={() => insertAtCaret(item)}><MentionItemVisual item={item} className="ui-menu-icon" /><span className="ui-menu-text">{item.name}</span></DropdownMenuItem>)}
              </DropdownMenuGroup></DropdownMenuSubContent>
            </DropdownMenuSub>
          })}
        </DropdownMenuContent>
      </DropdownMenu>
      <span className="flex-1" />
      <button type="button" aria-disabled={busy || !text.trim()} onClick={submit}
        className={cn("flex h-7 items-center gap-1 rounded-full bg-primary px-3 text-xs text-primary-foreground", (busy || !text.trim()) && "opacity-45")}>按意见修改<ArrowUp className="size-3" /></button>
    </div>
  </div>
}
