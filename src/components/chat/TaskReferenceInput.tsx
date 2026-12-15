"use client"
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import { X } from "lucide-react"
import type { NavigationEntity } from "@/lib/story-task"
import { MenuEmpty, MenuItem, MenuSurface } from "@/components/ui/menu-surface"

/** 悬浮候选的键盘归属：MenuSurface 的全局捕获只在宿主未接管按键时生效。 */
function SurfaceKeyGuard({ active, onKeyDown }: { active: boolean; onKeyDown(event: KeyboardEvent): boolean }) {
  const latest = useRef(onKeyDown)
  latest.current = onKeyDown
  useLayoutEffect(() => {
    if (!active) return
    const listener = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return
      if (latest.current(event)) event.stopImmediatePropagation()
    }
    window.addEventListener("keydown", listener, true)
    return () => window.removeEventListener("keydown", listener, true)
  }, [active])
  return null
}

/** Searchable multi-value input. The popup floats outside the scrolling decision panel. */
export function TaskReferenceInput({ label, options, value, onChange }: { label: string; options: NavigationEntity[]; value: string[]; onChange: (keys: string[]) => void }) {
  const id = useId(), root = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState(""), [open, setOpen] = useState(false), [active, setActive] = useState(0)
  const filtered = options.filter(o => o.title.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
  const activeKey = filtered[active]?.key
  const latest = useRef({ filtered, active, open, value })
  latest.current = { filtered, active, open, value }
  const toggle = (key: string) => { onChange(value.includes(key) ? value.filter(k => k !== key) : [...value, key]); input.current?.focus() }
  const handleKey = (event: KeyboardEvent): boolean => {
    const key = event.key
    const list = latest.current.filtered
    if (!latest.current.open) return false
    if (key === "Escape") { event.preventDefault(); setOpen(false); return true }
    if (key === "ArrowDown" || key === "ArrowUp") {
      event.preventDefault()
      setActive(i => Math.max(0, Math.min(list.length - 1, i + (key === "ArrowDown" ? 1 : -1))))
      return true
    }
    if (key === "Enter") {
      event.preventDefault()
      const option = list[latest.current.active]
      if (option) toggle(option.key)
      return true
    }
    // Home / End / Space 留给输入框自身；只阻断 MenuSurface 的全局键盘捕获，不阻止默认行为。
    if (key === "Home" || key === "End" || key === " ") return true
    return false
  }
  useLayoutEffect(() => {
    if (!open) { input.current?.removeAttribute("aria-activedescendant"); return }
    const panel = document.getElementById(`${id}-list`)
    const item = panel?.querySelector<HTMLElement>(`[data-option-index="${active}"]`)
    if (item && activeKey !== undefined) {
      item.id = `${id}-option-${active}`
      input.current?.setAttribute("aria-activedescendant", item.id)
    }
  }, [open, active, activeKey, id])
  useEffect(() => {
    if (!open) return
    const panel = document.getElementById(`${id}-list`)
    const item = panel?.querySelector<HTMLElement>('[data-highlighted="true"]')
    if (!panel || !item) return
    const panelBox = panel.getBoundingClientRect(), itemBox = item.getBoundingClientRect()
    if (itemBox.top < panelBox.top) panel.scrollTop -= panelBox.top - itemBox.top
    else if (itemBox.bottom > panelBox.bottom) panel.scrollTop += itemBox.bottom - panelBox.bottom
  }, [open, active, query, id, activeKey])
  const panelContains = (node: Node | null) => {
    const panel = document.getElementById(`${id}-list`)
    return !!panel && node instanceof Node && panel.contains(node)
  }
  return <div className="space-y-2">
    <label htmlFor={id} className="text-xs font-medium">{label} <span className="text-muted-foreground">可多选</span></label>
    <div ref={root} className="flex min-h-10 cursor-text flex-wrap items-center gap-1.5 rounded-md border border-input bg-editor p-2 focus-within:border-ring" onClick={() => input.current?.focus()}>
      {value.map(key => <button key={key} type="button" aria-label={`移除${options.find(o => o.key === key)?.title ?? "失效引用"}`} className="inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-xs break-words" onClick={event => { event.stopPropagation(); toggle(key) }}>{options.find(o => o.key === key)?.title ?? "引用已失效，请移除"}<X className="size-3 shrink-0" /></button>)}
      <SurfaceKeyGuard active={open} onKeyDown={handleKey} />
      <MenuSurface open={open} onOpenChange={next => { if (!next) setOpen(false) }} anchor={root.current} side="bottom" align="start" sideOffset={4} id={`${id}-list`} aria-label={`${label}候选`} aria-multiselectable="true">
        {filtered.map((option, index) => <MenuItem key={option.key} data-option-index={index} selected={value.includes(option.key)} highlighted={index === active} closeOnSelect={false} onMouseEnter={() => setActive(index)} onSelect={() => toggle(option.key)}>{option.title}</MenuItem>)}
        {!filtered.length && <MenuEmpty>没有匹配内容</MenuEmpty>}
      </MenuSurface>
      <input ref={input} id={id} role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={`${id}-list`} value={query} placeholder="搜索或选择…" className="min-w-20 flex-1 bg-transparent text-xs outline-none" onFocus={() => setOpen(true)} onBlur={event => { if (!panelContains(event.relatedTarget)) setOpen(false) }} onChange={event => { setQuery(event.target.value); setActive(0); setOpen(true) }} onKeyDown={event => {
        if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); setOpen(false) }
        if (["ArrowDown", "ArrowUp"].includes(event.key)) { event.preventDefault(); setOpen(true); setActive(i => Math.max(0, Math.min(filtered.length - 1, i + (event.key === "ArrowDown" ? 1 : -1)))) }
        if (event.key === "Enter") { event.preventDefault(); event.stopPropagation(); if (open && filtered[active] && !event.nativeEvent.isComposing) toggle(filtered[active].key) }
      }} />
    </div>
  </div>
}
