"use client"
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { Check, ChevronDown, ChevronUp, Copy, PenLine, Undo2 } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { stagedMessageSummary } from "@/lib/staged-save"
import { escapeHtml, linkifyHtml } from "./entity-refs"
import { StagedHistoryChips } from "./StagedChips"
import { ChatImages } from "./ChatImages"
import { MessageEditor } from "./MessageEditor"
import type { ChatMessageView } from "./types"
import type { EntityIndex } from "./use-entity-index"

/**
 * 展开/收起保持触发点视口锚点（§5.3：展开块在视口内时不跳滚）。
 * toggle 前记录元素视口位置，随后 240ms（覆盖 200ms 折叠过渡）逐帧按位移差
 * 补偿最近滚动祖先的 scrollTop，让触发元素在动画全程保持视口位置不动。
 */
export function usePreserveAnchor() {
  const anchorRef = useRef<{ el: HTMLElement; top: number } | null>(null)
  useLayoutEffect(() => {
    const anchor = anchorRef.current
    if (!anchor) return
    anchorRef.current = null
    let scroller = anchor.el.parentElement
    while (scroller && scroller.scrollHeight - scroller.clientHeight < 1) {
      scroller = scroller.parentElement
    }
    if (!scroller) return
    const started = performance.now()
    let lastDelta = 0
    const tick = (now: number) => {
      const delta = anchor.el.getBoundingClientRect().top - anchor.top
      const adjust = delta - lastDelta
      if (Math.abs(adjust) >= 0.5) {
        scroller!.scrollTop += adjust
        lastDelta = delta
      }
      if (now - started < 240) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  return (el: HTMLElement, toggle: () => void) => {
    anchorRef.current = { el, top: el.getBoundingClientRect().top }
    toggle()
  }
}

/** 复制文本：优先桌面桥 window.desktop.writeClipboardText，缺失或失败时回退浏览器剪贴板；两条路径都失败返回 false。 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  const bridge = typeof window !== "undefined" ? window.desktop : undefined
  if (bridge && typeof bridge.writeClipboardText === "function") {
    try {
      await bridge.writeClipboardText(text)
      return true
    } catch {
      // 桌面桥写入失败时继续尝试浏览器剪贴板
    }
  }
  try {
    if (typeof navigator === "undefined" || typeof navigator.clipboard?.writeText !== "function") return false
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export function userMessageDisplayContent(content: string, stagedBatches?: ChatMessageView["stagedBatches"]) {
  if (!stagedBatches?.length) return content
  const summary = stagedMessageSummary(stagedBatches)
  return content.startsWith(summary) ? content.slice(summary.length).replace(/^\n+/, "") : content
}

const pad2 = (value: number) => String(value).padStart(2, "0")
/** 当天 HH:mm；跨天「昨天 HH:mm」/「M月D日 HH:mm」；title 为完整本地时间（D7） */
export function formatUserMessageTime(ms: number | undefined) {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return null
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return null
  const now = new Date()
  const dayStart = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime()
  const hhmm = pad2(date.getHours()) + ":" + pad2(date.getMinutes())
  const today = dayStart(now)
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime()
  const day = dayStart(date)
  const text = day === today ? hhmm : day === yesterday ? "昨天 " + hhmm : (date.getMonth() + 1) + "月" + date.getDate() + "日 " + hhmm
  return { text, title: date.getFullYear() + "年" + (date.getMonth() + 1) + "月" + date.getDate() + "日 " + hhmm }
}

export interface UserMessageProps {
  mid: string
  content: string
  entityIndex: EntityIndex
  images?: ChatMessageView["images"]
  invalidImages?: boolean
  stagedBatches?: ChatMessageView["stagedBatches"]
  createdAt?: number
  novelId?: string | null
  /** 服务端已受理（带 turnId）才提供撤回/编辑 */
  accepted: boolean
  isLastUser: boolean
  /** 非空表示撤回/编辑暂不可用，内容为无障碍说明 */
  busyReason: string | null
  actionPending: boolean
  editing: boolean
  editingText: string
  onEditingText: (text: string) => void
  onStartEdit: (displayContent: string) => void
  onCancelEdit: () => void
  onSendEdit: (text: string) => void
  editCanSend: boolean
  onWithdraw: (displayContent: string) => void
}

/** 用户消息：右侧气泡 + 下方操作行（时间 · 撤回 ·（编辑）· 复制）。 */
export function UserMessage({
  mid,
  content,
  entityIndex,
  images,
  invalidImages,
  stagedBatches,
  createdAt,
  novelId,
  accepted,
  isLastUser,
  busyReason,
  actionPending,
  editing,
  editingText,
  onEditingText,
  onStartEdit,
  onCancelEdit,
  onSendEdit,
  editCanSend,
  onWithdraw,
}: UserMessageProps) {
  const displayContent = useMemo(() => userMessageDisplayContent(content, stagedBatches), [content, stagedBatches])
  const html = useMemo(
    () => linkifyHtml(escapeHtml(displayContent), entityIndex, { explicitOnly: true }),
    [displayContent, entityIndex]
  )
  const preserveAnchor = usePreserveAnchor()
  const innerRef = useRef<HTMLDivElement>(null)
  const [foldable, setFoldable] = useState(false)
  const [folded, setFolded] = useState(true)
  const [fullHeight, setFullHeight] = useState<number | null>(null)
  const [copied, setCopied] = useState(false)
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (copyTimer.current) clearTimeout(copyTimer.current) }, [])

  // 渲染高度量测：超过阈值才出现「展开」入口（ResizeObserver 回调异步，不触发渲染期 setState）
  useEffect(() => {
    const el = innerRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      setFoldable(el.scrollHeight > 170)
      setFullHeight(el.scrollHeight)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [editing, displayContent])

  const collapsed = foldable && folded
  const time = formatUserMessageTime(createdAt)
  const disabled = actionPending || !!busyReason
  const reason = actionPending ? "撤回处理中，请稍候" : busyReason
  const withdrawLabel = disabled ? (reason ?? "撤回处理中，请稍候") : "撤回这条消息"
  const editLabel = disabled ? (reason ?? "撤回处理中，请稍候") : "编辑这条消息"

  return (
    <div
      data-mid={mid}
      data-editing={editing ? "true" : undefined}
      data-actions-pinned={copied ? "true" : undefined}
      className={cn("chat-msg-enter chat-user-msg group", editing && "is-editing")}
    >
      <div className="chat-user-bubble">
        {invalidImages && <div className="mb-1 text-xs text-muted-foreground">图片引用已失效</div>}
        {images?.length ? <ChatImages images={images} /> : null}
        {editing ? (
          <MessageEditor
            text={editingText}
            onText={onEditingText}
            novelId={novelId}
            canSend={editCanSend}
            sending={actionPending}
            onCancel={onCancelEdit}
            onSend={onSendEdit}
          />
        ) : (
          <>
            {stagedBatches?.length ? <div className="mb-1.5"><StagedHistoryChips batches={stagedBatches} /></div> : null}
            {displayContent && (
              <div
                className={cn(
                  "transition-[max-height] duration-200 ease-in-out motion-reduce:transition-none",
                  foldable && "overflow-hidden"
                )}
                style={foldable ? { maxHeight: collapsed ? 160 : (fullHeight ?? "none") } : undefined}
              >
                <div
                  ref={innerRef}
                  data-text-preview
                  className="whitespace-pre-wrap"
                  dangerouslySetInnerHTML={{ __html: html }}
                />
              </div>
            )}
            {collapsed && <div className="chat-user-fade pointer-events-none absolute inset-x-0 bottom-0 h-[26px]" />}
            {foldable && (
              <button
                type="button"
                onClick={(e) => preserveAnchor(e.currentTarget, () => setFolded((v) => !v))}
                className="relative mt-1 flex items-center gap-0.5 text-[11.5px] text-muted-foreground transition-colors hover:text-foreground"
              >
                {collapsed ? (
                  <>
                    展开 <ChevronDown className="size-3" />
                  </>
                ) : (
                  <>
                    收起 <ChevronUp className="size-3" />
                  </>
                )}
              </button>
            )}
          </>
        )}
      </div>
      {!editing && (
        <div data-message-actions className="chat-user-actions">
          {time ? <time data-message-time title={time.title} className="chat-user-time">{time.text}</time> : null}
          <div className="chat-user-action-buttons">
            {accepted && (
              <button
                type="button"
                data-action="withdraw"
                className="chat-user-action"
                disabled={disabled}
                aria-disabled={disabled ? "true" : undefined}
                aria-label={withdrawLabel}
                title={withdrawLabel}
                onClick={() => { if (!disabled) onWithdraw(displayContent) }}
              >
                <Undo2 />
              </button>
            )}
            {accepted && isLastUser && (
              <button
                type="button"
                data-action="edit"
                className="chat-user-action"
                disabled={disabled}
                aria-disabled={disabled ? "true" : undefined}
                aria-label={editLabel}
                title={editLabel}
                onClick={() => { if (!disabled) onStartEdit(displayContent) }}
              >
                <PenLine />
              </button>
            )}
            <button
              type="button"
              data-action="copy"
              data-copied={copied ? "true" : "false"}
              className="chat-user-action"
              aria-label="复制消息"
              title="复制消息"
              onMouseDown={(e) => e.preventDefault()}
              onClick={async (e) => {
                e.stopPropagation()
                const ok = await copyTextToClipboard(displayContent)
                if (!ok) {
                  toast.error("复制失败，请重试")
                  return
                }
                setCopied(true)
                if (copyTimer.current) clearTimeout(copyTimer.current)
                copyTimer.current = setTimeout(() => setCopied(false), 1200)
              }}
            >
              {copied ? <Check /> : <Copy />}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
