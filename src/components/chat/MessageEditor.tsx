"use client"
import { useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import { useDesktopStore } from "@/stores/desktop"
import { registerStoryNavigationEscape, runStoryNavigationEscape, storyNavigationEscapeOwner, type StoryNavigationEscapeOwner } from "@/lib/desktop/story-navigation-escape"
import { useDesktopCommands } from "@/lib/desktop/use-command-target"
import { consumeDesktopComposerPaste } from "@/lib/desktop/native-text-edits"
import { MentionPopup } from "./MentionPopup"
import { useMentionCandidates, type MentionItem } from "./use-mention-candidates"
import {
  deleteDraftSelection, editorToText, filterMentionGroups, getCaretTextOffset, getMentionAtCaret,
  insertDraftAtCaret, insertMentionChip, insertTextAtCaret, renderDraftIntoEditor, selectedEditorText, type ChipData,
} from "./composer-editor"

const toChip = (item: MentionItem): ChipData => ({
  insertText: item.insertText, label: item.name, groupLabel: item.groupLabel,
  kind: item.kind, avatarUrl: item.avatarUrl, settingType: item.settingType,
})
const caretToEnd = (el: HTMLElement) => {
  const range = document.createRange()
  range.selectNodeContents(el)
  range.collapse(false)
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}

export interface MessageEditorProps {
  text: string
  onText: (text: string) => void
  novelId?: string | null
  canSend: boolean
  sending?: boolean
  onCancel: () => void
  onSend: (text: string) => void
}

/** 用户消息就地编辑框：contenteditable + chat-composer-editable（自绘右键菜单自动命中）。 */
export function MessageEditor({ text, onText, novelId, canSend, sending, onCancel, onSend }: MessageEditorProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<HTMLDivElement>(null)
  const lastSynced = useRef(text)
  const canSendRef = useRef(canSend)
  const sendingRef = useRef(!!sending)
  const onSendRef = useRef(onSend)
  const onCancelRef = useRef(onCancel)
  const runEscapeRef = useRef<() => void>(() => {})
  const escapeOwnerRef = useRef<StoryNavigationEscapeOwner | null>(null)
  canSendRef.current = canSend
  sendingRef.current = !!sending
  onSendRef.current = onSend
  onCancelRef.current = onCancel

  const groups = useMentionCandidates(novelId ?? null)
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null)
  const [mentionIndex, setMentionIndex] = useState(0)
  const dismissed = useRef<{ start: number; query: string } | null>(null)
  const [composing, setComposing] = useState(false)
  const filtered = useMemo(() => mention ? filterMentionGroups(groups, mention.query) : [], [mention, groups])
  const flat = useMemo(() => filtered.flatMap(g => g.items), [filtered])
  const hydrate = useMemo(() => {
    const map = new Map<string, ChipData>()
    for (const group of groups) for (const item of group.items) map.set(item.insertText, toChip(item))
    return (insertText: string) => map.get(insertText)
  }, [groups])

  const markEmpty = (el: HTMLElement, value: string) => {
    if (window.desktop) el.dataset.desktopEmpty = value === "" ? "true" : "false"
    else if (value === "" && el.innerHTML !== "") el.innerHTML = ""
  }

  // 进入编辑态：回填原文并把光标置于末尾
  useEffect(() => {
    const el = editorRef.current
    if (!el) return
    renderDraftIntoEditor(el, text, hydrate)
    lastSynced.current = text
    markEmpty(el, text)
    el.focus()
    caretToEnd(el)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = editorRef.current
    if (!el || text === lastSynced.current) return
    lastSynced.current = text
    renderDraftIntoEditor(el, text, hydrate)
    markEmpty(el, text)
  }, [text, hydrate])

  const closeMention = () => { dismissed.current = mention; setMention(null) }
  // 桌面端 Esc 由全局绑定分发：本框作为唯一 owner 接管（先关提及弹窗，再取消编辑），ai.stop 随之让出
  runEscapeRef.current = () => {
    if (sendingRef.current) return
    if (mention) { closeMention(); return }
    onCancelRef.current()
  }

  useEffect(() => {
    const owner: StoryNavigationEscapeOwner = {
      root: () => rootRef.current,
      wants: target => !!rootRef.current?.contains(target),
      run: () => runEscapeRef.current(),
    }
    escapeOwnerRef.current = owner
    const off = registerStoryNavigationEscape(owner)
    return () => { off(); if (escapeOwnerRef.current === owner) escapeOwnerRef.current = null }
  }, [])

  const updateMention = () => {
    const el = editorRef.current
    if (!el || !novelId) { setMention(null); return }
    const caret = getCaretTextOffset(el)
    const found = caret == null ? null : getMentionAtCaret(editorToText(el), caret)
    if (!found) { dismissed.current = null; setMention(null); return }
    const hidden = dismissed.current
    if (hidden && hidden.start === found.start && hidden.query === found.query) { setMention(null); return }
    if (found.query !== mention?.query) setMentionIndex(0)
    setMention(found)
  }

  const sync = () => {
    const el = editorRef.current
    if (!el) return
    const value = editorToText(el)
    markEmpty(el, value)
    lastSynced.current = value
    onText(value)
    updateMention()
  }

  const selectMention = (item: MentionItem) => {
    const el = editorRef.current
    if (!el || !mention) return
    insertMentionChip(el, toChip(item), mention.start, getCaretTextOffset(el) ?? editorToText(el).length)
    setMention(null)
    sync()
  }

  const submit = () => {
    const el = editorRef.current
    if (!el || sendingRef.current || !canSendRef.current) return
    const value = editorToText(el)
    if (!value.trim()) return
    onSendRef.current(value)
  }

  const clear = () => {
    const el = editorRef.current
    if (!el || sendingRef.current) return
    el.focus()
    const selection = window.getSelection(), range = document.createRange()
    range.selectNodeContents(el)
    selection?.removeAllRanges()
    selection?.addRange(range)
    document.execCommand("delete")
    sync()
  }

  useDesktopCommands({
    "storyNavigation.escape": { enabled: () => !mention && storyNavigationEscapeOwner()?.owner === escapeOwnerRef.current, run: () => { runStoryNavigationEscape() } },
    "ai.send": { enabled: () => !sendingRef.current && !mention, run: submit },
    "ai.newline": { enabled: () => !sendingRef.current && !mention, run: () => { const el = editorRef.current; if (!el) return; el.focus(); document.execCommand("insertLineBreak"); sync() } },
    "ai.mention": { enabled: () => !sendingRef.current && !!novelId, run: () => { const el = editorRef.current; if (!el) return; el.focus(); insertTextAtCaret(el, "@"); sync() } },
    "ai.mentionNext": { enabled: () => !!mention && flat.length > 0, run: () => setMentionIndex(i => (i + 1) % flat.length) },
    "ai.mentionPrev": { enabled: () => !!mention && flat.length > 0, run: () => setMentionIndex(i => (i - 1 + flat.length) % flat.length) },
    "ai.mentionConfirm": { enabled: () => !!mention && flat.length > 0, run: () => selectMention(flat[Math.min(mentionIndex, flat.length - 1)]) },
    "ai.mentionClose": { enabled: () => !!mention, run: closeMention },
    "ai.clear": { enabled: () => !sendingRef.current, run: clear },
  }, rootRef)

  return (
    <div ref={rootRef} className="relative">
      {mention && (
        <MentionPopup
          groups={filtered}
          activeIndex={mentionIndex}
          onActiveChange={setMentionIndex}
          onSelect={selectMention}
          onClose={() => setMention(null)}
          onDismiss={closeMention}
        />
      )}
      <div
        ref={editorRef}
        contentEditable={!sending}
        suppressContentEditableWarning
        data-message-editor
        data-text-input
        role="textbox"
        aria-multiline="true"
        aria-label="编辑消息内容"
        aria-readonly={sending ? true : undefined}
        data-placeholder="编辑消息内容…"
        className="chat-composer-editable chat-message-editor"
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={() => { setComposing(false); sync() }}
        onInput={sync}
        onKeyUp={updateMention}
        onClick={updateMention}
        onCopy={event => {
          const value = selectedEditorText(event.currentTarget)
          if (value === null) return
          event.clipboardData.setData("text/plain", value)
          event.preventDefault()
        }}
        onPaste={event => {
          const paste = (value: string) => {
            if (sendingRef.current) throw new Error("消息编辑框只读，未粘贴内容")
            if (value) insertDraftAtCaret(event.currentTarget, value, hydrate, { nativeUndo: !!window.desktop })
            sync()
          }
          if (consumeDesktopComposerPaste(event.nativeEvent, paste)) { event.preventDefault(); return }
          event.preventDefault()
          if (sendingRef.current) return
          try { paste(event.clipboardData.getData("text/plain")) } catch { toast.error("消息编辑框无法粘贴，请重试") }
        }}
        onCut={event => {
          if (!window.desktop) return
          event.preventDefault()
          if (sendingRef.current) return
          const value = selectedEditorText(event.currentTarget)
          if (value === null) return
          event.clipboardData.setData("text/plain", value)
          try { deleteDraftSelection(event.currentTarget); sync() } catch { toast.error("消息编辑框无法剪切，请重试") }
        }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
          const desktop = !!useDesktopStore.getState().bootstrap
          if (desktop) {
            // 桌面端 Enter/Shift+Enter/提及导航由 DesktopCommandController 分发；
            // 无命令认领的 Esc 到达这里：取消编辑（提及打开时先关弹窗）。
            if (event.key === "Escape" && !event.defaultPrevented) {
              event.preventDefault()
              if (sendingRef.current) return
              if (mention) { closeMention(); return }
              onCancelRef.current()
            }
            return
          }
          if (mention) {
            if (event.key === "ArrowDown" && flat.length > 0) { event.preventDefault(); setMentionIndex(i => (i + 1) % flat.length); return }
            if (event.key === "ArrowUp" && flat.length > 0) { event.preventDefault(); setMentionIndex(i => (i - 1 + flat.length) % flat.length); return }
            if ((event.key === "Enter" || event.key === "Tab") && flat.length > 0) {
              event.preventDefault()
              selectMention(flat[Math.min(mentionIndex, flat.length - 1)])
              return
            }
            if (event.key === "Escape") { event.preventDefault(); closeMention(); return }
          }
          if (event.key === "Escape") { event.preventDefault(); if (!sendingRef.current) onCancelRef.current(); return }
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault()
            if (composing) return
            submit()
          }
        }}
      />
      <div className="chat-edit-actions">
        <button
          type="button"
          data-editor-action="cancel"
          className="chat-edit-cancel"
          disabled={!!sending}
          onClick={() => { if (!sendingRef.current) onCancelRef.current() }}
        >
          取消
        </button>
        <button
          type="button"
          data-editor-action="send"
          className="chat-edit-send"
          disabled={!!sending || !canSend}
          aria-disabled={!!sending || !canSend ? "true" : undefined}
          title={sending ? "撤回处理中，请稍候" : "发送"}
          onClick={() => { if (sendingRef.current || !canSendRef.current) return; const el = editorRef.current; if (!el) return; onSendRef.current(editorToText(el)) }}
        >
          发送
        </button>
      </div>
    </div>
  )
}
