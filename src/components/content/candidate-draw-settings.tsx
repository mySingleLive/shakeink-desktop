"use client"

/**
 * 候选稿改进浮层的操作区（docs/649）：主按钮「生成 N 张新候选」+ 悬停抽卡设置浮层。
 * 结构、交互时序与校验同对话侧抽卡卡片（CandidateDrawCard 的 DrawRedrawControl），设置记忆共用
 * useDrawRedrawSettings（按 chapterId）；容器皮肤用内容区弹出层令牌（.candidate-draw-settings）。
 * 设置浮层是嵌套在改进浮层内的 Base UI Popover：内层 Root 留在外层 React 子树内，Esc 只关最上层；
 * 悬停 120ms 开、移出 250ms 关、框内交互后钉住，点外部 / 提交后关闭。
 * 语义：点「生成新候选」= 保存设置并立即发送（由面板的 onSubmit 负责）；主按钮 = 按当前生效设置发送。
 */
import { useEffect, useRef, useState } from "react"
import { Popover } from "@base-ui/react/popover"

import { Button } from "@/components/ui/button"
import { useContentDrawerPopup } from "@/lib/desktop/content-drawer-context"
import { REDRAW_DEFAULT_COUNT, redrawWordRangeError, type DrawRedrawSettings } from "@/lib/draw-redraw"
import { useDrawRedrawSettings } from "@/components/chat/use-draw-redraw-settings"

const OPEN_DELAY = 120
const CLOSE_DELAY = 250
const COUNTS = [1, 2, 3, 4, 5]

interface CandidateImproveActionsProps {
  chapterId: string
  /** 合法记忆（已通过 redrawWordRangeError）；无则 null */
  memory: DrawRedrawSettings | null
  /** 候选当前档位（candidateWordDefaults 的结果）；留空态为 null */
  defaults: { wordMin: number; wordBudget: number } | null
  /** 主按钮文案数量（memory?.count ?? REDRAW_DEFAULT_COUNT） */
  count: number
  disabled?: boolean
  onMain: () => void
  onSubmit: (draft: DrawRedrawSettings) => void
}

type Draft = { count: number; wordMin: string; wordBudget: string }

export function CandidateImproveActions({ chapterId, memory, defaults, count, disabled, onMain, onSubmit }: CandidateImproveActionsProps) {
  const [open, setOpen] = useState(false)
  const [pinned, setPinned] = useState(false)
  const [draft, setDraft] = useState<Draft | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const openTimer = useRef<number | null>(null)
  const closeTimer = useRef<number | null>(null)
  const popup = useContentDrawerPopup<Popover.Root.ChangeEventDetails>({ open, onOpenChange: setOpen })

  useEffect(() => () => {
    if (openTimer.current) clearTimeout(openTimer.current)
    if (closeTimer.current) clearTimeout(closeTimer.current)
  }, [])

  useEffect(() => { if (!popup.open) setPinned(false) }, [popup.open])

  const prefill = (): Draft => (memory
    ? { count: memory.count, wordMin: String(memory.wordMin), wordBudget: String(memory.wordBudget) }
    : defaults
      ? { count: REDRAW_DEFAULT_COUNT, wordMin: String(defaults.wordMin), wordBudget: String(defaults.wordBudget) }
      : { count: REDRAW_DEFAULT_COUNT, wordMin: "", wordBudget: "" })

  const keepOpen = () => {
    if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null }
  }
  const openSoon = () => {
    keepOpen()
    if (popup.open) return
    openTimer.current = window.setTimeout(() => { setDraft(prefill()); setOpen(true) }, OPEN_DELAY)
  }
  const closeSoon = () => {
    if (openTimer.current) { clearTimeout(openTimer.current); openTimer.current = null }
    if (pinned) return
    closeTimer.current = window.setTimeout(() => setOpen(false), CLOSE_DELAY)
  }

  const wordError = draft ? redrawWordRangeError(Number(draft.wordMin), Number(draft.wordBudget)) : null

  const submit = () => {
    if (!draft || wordError) return
    onSubmit({ count: draft.count, wordMin: Number(draft.wordMin), wordBudget: Number(draft.wordBudget) })
    setOpen(false)
    setPinned(false)
  }

  /** 重置：清掉会话内记忆，回到候选档位预填；预填无效时回到留空 + 校验提示 + 主按钮禁用。 */
  const reset = () => {
    useDrawRedrawSettings.getState().resetSettings(chapterId)
    setDraft(defaults
      ? { count: REDRAW_DEFAULT_COUNT, wordMin: String(defaults.wordMin), wordBudget: String(defaults.wordBudget) }
      : { count: REDRAW_DEFAULT_COUNT, wordMin: "", wordBudget: "" })
  }

  return (
    <Popover.Root open={popup.open} onOpenChange={popup.onOpenChange}>
      <Button
        ref={triggerRef}
        size="default"
        data-testid="candidate-improve-submit"
        aria-haspopup="dialog"
        aria-expanded={popup.open}
        disabled={disabled}
        onClick={onMain}
        onMouseEnter={openSoon}
        onMouseLeave={closeSoon}
      >
        生成 {count} 张新候选
      </Button>
      <Popover.Portal>
        <Popover.Positioner
          anchor={triggerRef}
          side="bottom"
          align="end"
          sideOffset={6}
          className="isolate z-50 outline-none"
          data-content-drawer-owned={popup.owned ? "true" : undefined}
          data-content-drawer-paused={popup.paused || undefined}
          inert={popup.paused}
          aria-hidden={popup.paused || undefined}
        >
          <Popover.Popup
            aria-label="抽卡设置"
            data-testid="candidate-draw-settings"
            /* 悬停打开不抢焦点：避免打断改进输入框里正在输入的内容 */
            initialFocus={false}
            finalFocus={popup.paused ? false : undefined}
            className="candidate-draw-settings"
            onMouseEnter={keepOpen}
            onMouseLeave={closeSoon}
            /* 钉住只认显式交互：Base UI 打开浮层时会自动聚焦 Popup 自身，不能因此钉住（否则移出后不关闭） */
            onPointerDown={() => setPinned(true)}
            onKeyDown={() => setPinned(true)}
          >
            <p className="title">抽卡设置</p>
            <div className="row">
              <span className="key">抽卡数量</span>
              <div className="counts">
                {COUNTS.map(value => (
                  <button
                    key={value}
                    type="button"
                    data-testid={`candidate-draw-count-${value}`}
                    aria-pressed={draft?.count === value}
                    onClick={() => setDraft(current => (current ? { ...current, count: value } : current))}
                  >
                    {value}
                  </button>
                ))}
              </div>
            </div>
            <div className="row">
              <span className="key">字数范围</span>
              <input
                data-testid="candidate-draw-word-min"
                className="num first"
                inputMode="numeric"
                value={draft?.wordMin ?? ""}
                onChange={event => setDraft(current => (current ? { ...current, wordMin: event.target.value } : current))}
              />
              <span className="sep">～</span>
              <input
                data-testid="candidate-draw-word-max"
                className="num"
                inputMode="numeric"
                value={draft?.wordBudget ?? ""}
                onChange={event => setDraft(current => (current ? { ...current, wordBudget: event.target.value } : current))}
              />
              <span className="sep">字</span>
            </div>
            {wordError && <p data-testid="candidate-draw-word-error" className="error">{wordError}</p>}
            <p className="hint">仅作用本批候选，不改卷章大纲；默认取本章当前规划档</p>
            <div className="actions">
              <button type="button" data-testid="candidate-draw-reset" className="reset" onClick={reset}>重置</button>
              <Button size="sm" className="h-7 text-xs" data-testid="candidate-draw-submit" disabled={!draft || !!wordError} onClick={submit}>
                生成新候选
              </Button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
