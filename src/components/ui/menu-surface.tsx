"use client"

import * as React from "react"
import { createPortal } from "react-dom"
import { cn } from "@/lib/utils"
import { CheckIcon, ChevronRightIcon, SearchIcon } from "lucide-react"
import { useContentDrawerInteraction } from "@/lib/desktop/content-drawer-context"
import { renderMenuItemChildren } from "./menu-item-content"

type Side = "top" | "bottom" | "left" | "right"
type Align = "start" | "center" | "end"

interface RegistryEntry { el: HTMLElement; close(): void }
const registry: RegistryEntry[] = []

const MenuSurfaceContext = React.createContext<{ close(): void } | null>(null)
/** 嵌套子菜单继承父面板的 data-* 标记（如文本菜单宿主的会话标记）。 */
const MenuSurfaceInheritContext = React.createContext<Record<string, unknown>>({})

function menuItems(panel: HTMLElement) {
  return [...panel.querySelectorAll<HTMLElement>('[role="menuitem"]:not([data-disabled])')]
}
function setHighlight(panel: HTMLElement, index: number) {
  const list = menuItems(panel)
  list.forEach(el => el.removeAttribute("data-highlighted"))
  if (!list.length || index < 0) { panel.removeAttribute("aria-activedescendant"); return }
  const next = list[(index + list.length) % list.length]
  next.setAttribute("data-highlighted", "true")
  panel.setAttribute("aria-activedescendant", next.id)
  const panelBox = panel.getBoundingClientRect(), itemBox = next.getBoundingClientRect()
  // 只滚动面板自身，避免触发页面滚动（页面滚动会关闭菜单）。
  if (itemBox.top < panelBox.top) panel.scrollTop -= panelBox.top - itemBox.top
  else if (itemBox.bottom > panelBox.bottom) panel.scrollTop += itemBox.bottom - panelBox.bottom
  list.filter(el => el.hasAttribute("data-sub") && el !== next).forEach(el => el.dispatchEvent(new CustomEvent("menu:close-sub")))
}
function currentIndex(panel: HTMLElement) {
  return menuItems(panel).findIndex(el => el.hasAttribute("data-highlighted"))
}

function place(panel: HTMLElement, anchor: HTMLElement | null, point: { x: number; y: number } | null, side: Side, align: Align, offset: number) {
  const pad = 8
  const rect = panel.getBoundingClientRect()
  const vw = window.innerWidth, vh = window.innerHeight
  const box = anchor?.getBoundingClientRect() ?? null
  let x = 0, y = 0
  if (point) { x = point.x; y = point.y }
  else if (box) {
    if (side === "bottom" || side === "top") {
      y = side === "bottom" ? box.bottom + offset : box.top - rect.height - offset
      x = align === "start" ? box.left : align === "end" ? box.right - rect.width : box.left + (box.width - rect.width) / 2
    } else {
      x = side === "right" ? box.right + offset : box.left - rect.width - offset
      y = align === "start" ? box.top : align === "end" ? box.bottom - rect.height : box.top + (box.height - rect.height) / 2
    }
  }
  // 视口内翻转：按 side 翻到对侧，而不是简单贴边。
  if (point) {
    if (x + rect.width > vw - pad) x = Math.max(pad, point.x - rect.width)
    if (y + rect.height > vh - pad) y = Math.max(pad, vh - pad - rect.height)
  } else if (box) {
    if (side === "bottom" && y + rect.height > vh - pad) y = box.top - rect.height - offset
    if (side === "top" && y < pad) y = box.bottom + offset
    if (side === "right" && x + rect.width > vw - pad) x = box.left - rect.width - offset
    if (side === "left" && x < pad) x = box.right + offset
    if ((side === "bottom" || side === "top") && x + rect.width > vw - pad) x = box.right - rect.width
    if ((side === "left" || side === "right") && y + rect.height > vh - pad) y = box.bottom - rect.height
  }
  if (x < pad) x = pad
  if (y < pad) y = pad
  return { left: Math.round(x), top: Math.round(y) }
}

export interface MenuSurfaceProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "children"> {
  open: boolean
  onOpenChange(open: boolean): void
  /** 触发元素（点击型菜单） */
  anchor?: HTMLElement | null
  /** 指针坐标（右键型菜单），优先于 anchor */
  point?: { x: number; y: number } | null
  side?: Side
  align?: Align
  sideOffset?: number
  submenu?: boolean
  children?: React.ReactNode
}

/** 手写浮层的统一表面：portal + 定位翻转 + 关闭源 + 键盘导航，样式取自 .ui-menu*。 */
export function MenuSurface({
  open,
  onOpenChange,
  anchor = null,
  point = null,
  side = "bottom",
  align = "start",
  sideOffset = 4,
  submenu = false,
  className,
  children,
  onMouseDown,
  onMouseOver,
  ...rest
}: MenuSurfaceProps) {
  const drawer = useContentDrawerInteraction()
  const paused = drawer?.paused ?? false
  const panelRef = React.useRef<HTMLDivElement>(null)
  const anchorRef = React.useRef<HTMLElement | null>(anchor)
  const onOpenChangeRef = React.useRef(onOpenChange)
  const [pos, setPos] = React.useState<{ left: number; top: number } | null>(null)
  const inherited = React.useContext(MenuSurfaceInheritContext)
  const inheritable = React.useMemo(() => Object.fromEntries(Object.entries(rest).filter(([key]) => key.startsWith('data-'))), [rest])
  React.useEffect(() => { onOpenChangeRef.current = onOpenChange })
  React.useEffect(() => { anchorRef.current = anchor }, [anchor])
  const close = React.useCallback(() => {
    onOpenChangeRef.current(false)
    const target = anchorRef.current
    if (target && !panelRef.current?.contains(document.activeElement)) target.focus({ preventScroll: true })
  }, [])

  React.useLayoutEffect(() => {
    if (!open) { setPos(null); return }
    const panel = panelRef.current
    if (!panel) return
    setPos(place(panel, anchor, point, side, align, sideOffset))
  }, [open, anchor, point, side, align, sideOffset])

  React.useEffect(() => {
    if (!open || paused) return
    const panel = panelRef.current
    if (!panel) return
    const entry: RegistryEntry = { el: panel, close }
    registry.push(entry)
    const isTop = () => registry[registry.length - 1] === entry
    const activate = (index: number) => { setHighlight(panel, index) }
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isTop()) return
      const target = event.target
      const inPanelInput = target instanceof HTMLElement && panel.contains(target) && !!target.closest('input,textarea,[contenteditable="true"]')
      // 菜单内部的输入控件：仅导航键交给菜单，其余按键放行。
      if (inPanelInput && !["Escape", "ArrowDown", "ArrowUp", "Home", "End", "Enter"].includes(event.key)) return
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); return }
      if (event.key === "ArrowDown") { event.preventDefault(); event.stopPropagation(); activate(currentIndex(panel) + 1); return }
      if (event.key === "ArrowUp") { event.preventDefault(); event.stopPropagation(); activate(currentIndex(panel) - 1); return }
      if (event.key === "Home") { event.preventDefault(); event.stopPropagation(); activate(0); return }
      if (event.key === "End") { event.preventDefault(); event.stopPropagation(); activate(menuItems(panel).length - 1); return }
      if (event.key === "ArrowRight") {
        const current = menuItems(panel)[currentIndex(panel)]
        if (current?.hasAttribute("data-sub")) { event.preventDefault(); event.stopPropagation(); current.dispatchEvent(new CustomEvent("menu:open-sub")) }
        return
      }
      if (event.key === "ArrowLeft") { if (submenu) { event.preventDefault(); event.stopPropagation(); close() } return }
      if (event.key === "Enter" || event.key === " ") {
        const current = menuItems(panel)[currentIndex(panel)]
        if (!current) return
        event.preventDefault(); event.stopPropagation()
        if (current.hasAttribute("data-sub")) { current.dispatchEvent(new CustomEvent("menu:open-sub")); return }
        current.click()
      }
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (target instanceof Node && registry.some(row => row.el.contains(target))) return
      close()
    }
    const onScroll = (event: Event) => {
      const target = event.target
      if (target instanceof Node && registry.some(row => row.el.contains(target))) return
      close()
    }
    window.addEventListener("keydown", onKeyDown, true)
    document.addEventListener("pointerdown", onPointerDown, true)
    window.addEventListener("scroll", onScroll, true)
    window.addEventListener("blur", close)
    window.addEventListener("resize", close)
    return () => {
      const at = registry.indexOf(entry)
      if (at >= 0) registry.splice(at, 1)
      window.removeEventListener("keydown", onKeyDown, true)
      document.removeEventListener("pointerdown", onPointerDown, true)
      window.removeEventListener("scroll", onScroll, true)
      window.removeEventListener("blur", close)
      window.removeEventListener("resize", close)
    }
  }, [open, paused, close, submenu])

  if (!open || typeof document === "undefined") return null
  return createPortal(
    <MenuSurfaceContext.Provider value={{ close }}>
      <MenuSurfaceInheritContext.Provider value={inheritable}>
      <div
        {...inherited}
        {...rest}
        ref={panelRef}
        data-menu-surface="true"
        data-submenu={submenu ? "true" : undefined}
        data-content-drawer-owned={drawer ? "true" : undefined}
        data-content-drawer-paused={paused || undefined}
        inert={paused}
        aria-hidden={paused || undefined}
        role="menu"
        aria-haspopup="menu"
        className={cn("ui-menu", className)}
        style={{ position: "fixed", left: pos?.left ?? -9999, top: pos?.top ?? -9999, zIndex: submenu ? "var(--z-submenu)" : "var(--z-menu)" }}
        onMouseDown={event => { event.preventDefault(); onMouseDown?.(event) }}
        onMouseOver={event => {
          const item = (event.target as HTMLElement).closest?.('[role="menuitem"]')
          const panel = panelRef.current
          if (!item || !panel?.contains(item)) return
          setHighlight(panel, menuItems(panel).indexOf(item as HTMLElement))
          onMouseOver?.(event)
        }}
      >
        {children}
      </div>
      </MenuSurfaceInheritContext.Provider>
    </MenuSurfaceContext.Provider>,
    document.body,
  )
}

export interface MenuItemProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "onSelect"> {
  icon?: React.ReactNode
  selected?: boolean
  two?: boolean
  destructive?: boolean
  disabled?: boolean
  highlighted?: boolean
  shortcut?: React.ReactNode
  /** 子菜单内容（MenuSurface 子节点） */
  sub?: React.ReactNode
  onSelect?: () => void
  closeOnSelect?: boolean
}

export function MenuItem({
  icon,
  selected,
  two,
  destructive,
  disabled,
  highlighted,
  shortcut,
  sub,
  onSelect,
  closeOnSelect = true,
  className,
  children,
  onClick,
  onMouseDown,
  onMouseEnter,
  onMouseLeave,
  ...rest
}: MenuItemProps) {
  const surface = React.useContext(MenuSurfaceContext)
  const ref = React.useRef<HTMLDivElement>(null)
  const id = React.useId()
  const [hover, setHover] = React.useState(false)
  const [panelHover, setPanelHover] = React.useState(false)
  const [keyboard, setKeyboard] = React.useState(false)
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const openSub = React.useCallback(() => { if (timer.current) { clearTimeout(timer.current); timer.current = null } setHover(true) }, [])
  const closeSub = React.useCallback(() => { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => setHover(false), 140) }, [])
  React.useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  React.useEffect(() => {
    const el = ref.current
    if (!el || !sub) return
    const open = () => setKeyboard(true)
    const close = () => setKeyboard(false)
    el.addEventListener("menu:open-sub", open)
    el.addEventListener("menu:close-sub", close)
    return () => { el.removeEventListener("menu:open-sub", open); el.removeEventListener("menu:close-sub", close) }
  }, [sub])
  const subOpen = !!sub && (hover || panelHover || keyboard)
  return (
    <div
      {...rest}
      ref={ref}
      id={id}
      role="menuitem"
      tabIndex={-1}
      aria-disabled={disabled || undefined}
      aria-checked={selected ? true : undefined}
      aria-haspopup={sub ? "menu" : undefined}
      aria-expanded={sub ? subOpen : undefined}
      data-disabled={disabled ? "" : undefined}
      data-selected={selected ? "true" : undefined}
      data-two={two ? "true" : undefined}
      data-variant={destructive ? "destructive" : undefined}
      data-sub={sub ? "" : undefined}
      data-highlighted={highlighted ? "true" : undefined}
      className={cn("ui-menu-item", className)}
      onMouseDown={event => { event.preventDefault(); onMouseDown?.(event) }}
      onMouseEnter={event => { if (sub) openSub(); onMouseEnter?.(event) }}
      onMouseLeave={event => { if (sub) closeSub(); onMouseLeave?.(event) }}
      onClick={event => {
        if (disabled) return
        onClick?.(event)
        if (sub) return
        onSelect?.()
        if (closeOnSelect) surface?.close()
      }}
    >
      {icon ? <span className="ui-menu-icon">{icon}</span> : null}
      {renderMenuItemChildren(children)}
      {shortcut ? <span className="ui-menu-shortcut">{shortcut}</span> : null}
      {selected ? <span className="ui-menu-indicator" aria-hidden="true"><CheckIcon /></span> : null}
      {sub ? <ChevronRightIcon className="ui-menu-sub-arrow" /> : null}
      {sub ? (
        <MenuSurface
          open={subOpen}
          onOpenChange={open => { if (!open) { setHover(false); setPanelHover(false); setKeyboard(false) } }}
          anchor={ref.current}
          side="right"
          align="start"
          sideOffset={4}
          submenu
          onMouseEnter={() => { setPanelHover(true); openSub() }}
          onMouseLeave={() => { setPanelHover(false); closeSub() }}
        >
          {sub}
        </MenuSurface>
      ) : null}
    </div>
  )
}

export function MenuSeparator({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div role="separator" className={cn("ui-menu-separator", className)} {...props} />
}

export function MenuLabel({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("ui-menu-label", className)} {...props} />
}

export function MenuRow({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("ui-menu-row", className)} {...props} />
}

export function MenuEmpty({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("ui-menu-empty", className)} {...props} />
}

export function MenuSearch({
  className,
  value,
  onChange,
  placeholder,
  ...rest
}: { value?: string; onChange?(value: string): void; placeholder?: string } & Omit<React.HTMLAttributes<HTMLDivElement>, "onChange">) {
  return (
    <div className={cn("ui-menu-search", className)} {...rest}>
      <SearchIcon />
      <input value={value} onChange={event => onChange?.(event.target.value)} placeholder={placeholder} aria-label={placeholder ?? "搜索"} />
    </div>
  )
}
