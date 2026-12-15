"use client"
/**
 * docs/630 §4.6 (WYS-06/07/08/12, design v7/v8/v13) + docs/641: the format row of the selection card in text editors.
 * - Text variant, 14 tools: 粗体 / 斜体 / 下划线 / 删除线 / 行内代码 / 高亮 | 标题▾ / 引用 / 无序列表 / 有序列表 / 待办事项 |
 *   链接 / 行内公式 / 清除格式. Cell variant (text selected in a table cell), 9 inline tools.
 * - docs/641: every tool is always shown at its natural width — nothing folds into 更多格式 and the row is never
 *   compact — so the card keeps one width whatever the editor's width.
 * - The tools act through a FormatTarget given by the editor that published the selection: the live preview
 *   (CodeMirror transactions), Monaco (executeEdits("selection-format")) or a table cell (cell source edits). Each
 *   target republishes its selection after an edit, so the card stays with updated pressed states.
 * - The 标题 menu lives inside the card and is a layer of the live Escape stack (live-escape.ts).
 */
import { useLayoutEffect, useRef, useState } from "react"
import { cn } from "@/lib/utils"
import { MenuItem, MenuSurface } from "@/components/ui/menu-surface"

export type FormatKey = "bold" | "italic" | "underline" | "strike" | "code" | "highlight" | "heading" | "quote" | "bullet" | "ordered" | "task" | "link" | "math" | "clear"
export type FormatRunKey = Exclude<FormatKey, "heading" | "link">
export interface FormatStateView { on: Partial<Record<FormatKey, boolean>>; heading: number | null; href: string | null }
export interface FormatTarget {
  variant: "text" | "cell"
  state(): FormatStateView
  run(key: FormatRunKey): void
  heading(level: number): void
  setLink(href: string): void
  removeLink(): void
  /** Puts focus and the selection back on the text (after the address row or a menu). */
  reselect(): void
}

const I = (d: string) => <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: d }} />
export const FORMAT_TOOLS: Record<FormatKey, { name: string; icon: string }> = {
  bold: { name: "粗体", icon: '<path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"/>' },
  italic: { name: "斜体", icon: '<path d="M19 4h-9M14 20H5M15 4 9 20"/>' },
  underline: { name: "下划线", icon: '<path d="M6 4v6a6 6 0 0 0 12 0V4M4 20h16"/>' },
  strike: { name: "删除线", icon: '<path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6M4 12h16"/>' },
  code: { name: "行内代码", icon: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>' },
  highlight: { name: "高亮", icon: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>' },
  heading: { name: "标题", icon: '<path d="M6 4v16M18 4v16M6 12h12"/>' },
  quote: { name: "引用", icon: '<path d="M7 7h4v4c0 3-2 5-4 6M15 7h4v4c0 3-2 5-4 6"/>' },
  bullet: { name: "无序列表", icon: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>' },
  ordered: { name: "有序列表", icon: '<path d="M10 6h10M10 12h10M10 18h10M4 4h1.5v4M4 8h3M4 14.5a1 1 0 0 1 3 0c0 1.5-3 2-3 3.5h3"/>' },
  task: { name: "待办事项", icon: '<rect x="3" y="5" width="6" height="6" rx="1"/><path d="m4.5 8 1 1 2-2M12 8h9M3 16h6M12 16h9"/>' },
  link: { name: "链接", icon: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>' },
  math: { name: "行内公式", icon: '<path d="M18 7V5a1 1 0 0 0-1-1H6.5a.5.5 0 0 0-.4.8l4.5 6a2 2 0 0 1 0 2.4l-4.5 6a.5.5 0 0 0 .4.8H17a1 1 0 0 0 1-1v-2"/>' },
  clear: { name: "清除格式", icon: '<path d="M21 21H8a2 2 0 0 1-1.42-.59l-4-4a2 2 0 0 1 0-2.82l10-10a2 2 0 0 1 2.83 0l6 6a2 2 0 0 1 0 2.82L12.83 21M5.08 11.09l8.83 8.83"/>' },
}
const CARET = '<path d="m6 9 6 6 6-6"/>'
/** Row items in display order ("sep" = separator). */
export const FORMAT_ROWS: Record<"text" | "cell", (FormatKey | "sep")[]> = {
  text: ["bold", "italic", "underline", "strike", "code", "highlight", "sep", "heading", "quote", "bullet", "ordered", "task", "sep", "link", "math", "clear"],
  cell: ["bold", "italic", "underline", "strike", "code", "highlight", "sep", "link", "math", "clear"],
}
export const HEADINGS = [{ level: 0, name: "正文" }, { level: 1, name: "标题 1" }, { level: 2, name: "标题 2" }, { level: 3, name: "标题 3" }]

export function SelectionFormatRow({ target, menu, onMenu, onLink }: {
  target: FormatTarget
  menu: "heading" | null
  onMenu(menu: "heading" | null): void
  onLink(): void
}) {
  const state = target.state()
  const rowRef = useRef<HTMLDivElement>(null)
  /** 菜单打开时再次按下标题按钮：MenuSurface 会在 pointerdown 先关闭，click 不得把它重新打开。 */
  const headingWasOpen = useRef(false)
  const [menuPoint, setMenuPoint] = useState<{ x: number; y: number } | null>(null)
  const keep = (e: React.MouseEvent) => e.preventDefault()
  const apply = (key: FormatKey) => {
    onMenu(null)
    if (key === "link") { onLink(); return }
    if (key === "heading") { onMenu(menu === "heading" ? null : "heading"); return }
    target.run(key)
  }
  const pressed = (key: FormatKey) => key === "heading" ? !!state.heading : !!state.on[key]
  /* docs/642: the heading menu opens under its own tool. It used to hang off the format row's left edge (left: 4px),
     which put it far from the 标题 button; right-aligned to the button when the row is too narrow for it. */
  useLayoutEffect(() => {
    if (menu !== "heading") { setMenuPoint(null); return }
    const button = rowRef.current?.querySelector<HTMLElement>('[data-fmt="heading"]')
    if (!button) return
    const box = button.getBoundingClientRect()
    setMenuPoint({ x: box.left, y: box.bottom + 4 })
  }, [menu])
  let sep = 0
  return (
    <div ref={rowRef} className="selection-ai-fmt" role="toolbar" aria-label="文本格式">
      {FORMAT_ROWS[target.variant].map(key => key === "sep"
        ? <span key={"sep-" + sep++} className="selection-ai-sep" aria-hidden="true" />
        : <button key={key} type="button" data-fmt={key} className={cn("selection-ai-tbtn only selection-ai-fbtn", key === "heading" && "selection-ai-hbtn")} title={FORMAT_TOOLS[key].name}
          aria-label={FORMAT_TOOLS[key].name} aria-pressed={key === "clear" ? undefined : pressed(key)} aria-haspopup={key === "heading" ? "menu" : undefined}
          aria-expanded={key === "heading" ? menu === "heading" : undefined}
          onMouseDown={key === "heading" ? e => { headingWasOpen.current = menu === "heading"; keep(e) } : keep}
          onClick={() => {
            if (key === "heading" && headingWasOpen.current) { headingWasOpen.current = false; return }
            apply(key)
          }}>
          {I(FORMAT_TOOLS[key].icon)}{key === "heading" && <svg className="selection-ai-hcaret" viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: CARET }} />}
        </button>)}
      <MenuSurface open={menu === "heading"} onOpenChange={open => { if (!open) onMenu(null) }} point={menuPoint} data-testid="selection-ai-heading-menu">
        {HEADINGS.map(h => <MenuItem key={h.level} data-level={h.level} selected={state.heading === h.level}
          onSelect={() => { onMenu(null); target.heading(h.level) }}>{h.name}</MenuItem>)}
      </MenuSurface>
    </div>
  )
}

/** The address row of 链接: same width as the card, one row high (v7); Enter writes, Esc (live Escape stack) returns. */
export function SelectionLinkRow({ target, width, style, boxRef, onDone }: { target: FormatTarget; width: number; style: React.CSSProperties; boxRef: React.RefObject<HTMLDivElement | null>; onDone(): void }) {
  const [href, setHref] = useState(() => target.state().href ?? "")
  const existing = target.state().href !== null
  const keep = (e: React.MouseEvent) => e.preventDefault()
  const ok = () => { const v = href.trim(); if (!v) return; onDone(); target.setLink(v) }
  return (
    <div ref={boxRef} className="selection-ai-float selection-ai-linkbox" style={{ ...style, width }} data-selection-ai-layer="" role="group" aria-label="链接地址">
      {I(FORMAT_TOOLS.link.icon)}
      <input type="url" autoFocus value={href} onChange={e => setHref(e.target.value)} placeholder="输入或粘贴链接地址，Enter 确定" aria-label="链接地址"
        onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); ok() } }} />
      {existing && <button type="button" className="selection-ai-tbtn" onMouseDown={keep} onClick={() => { onDone(); target.removeLink() }}>移除链接</button>}
      <button type="button" className="selection-ai-tbtn selection-ai-link-ok" onMouseDown={keep} onClick={ok}>确定</button>
    </div>
  )
}
