"use client"

import * as React from "react"
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger } from "./select"

export interface SelectFieldOption {
  value: string
  label: React.ReactNode
  disabled?: boolean
  group?: string
  className?: string
  style?: React.CSSProperties
  /** 可访问文本与 typeahead 文本；缺省时使用 value */
  textValue?: string
}

export interface SelectFieldProps {
  id?: string
  /** 参与表单提交与约束校验（Base UI 渲染视觉隐藏 input） */
  name?: string
  required?: boolean
  autoFocus?: boolean
  triggerRef?: React.Ref<HTMLButtonElement>
  value: string
  onValueChange(value: string): void
  onOpenChange?(open: boolean): void
  options: SelectFieldOption[]
  placeholder?: React.ReactNode
  disabled?: boolean
  size?: "sm" | "default"
  className?: string
  ariaLabel?: string
  ariaDescribedBy?: string
  /** 仅在焦点真正离开触发器与弹层时触发（打开下拉、焦点进入选项不算离开） */
  onBlur?: () => void
  align?: "start" | "center" | "end"
  "data-testid"?: string
}

/** 原生 <select> 的自绘替代：统一菜单基元 + 分组 / 禁用 / 占位 / 受控值 / 表单集成。 */
export function SelectField({
  id,
  name,
  required,
  autoFocus,
  triggerRef,
  value,
  onValueChange,
  onOpenChange,
  options,
  placeholder,
  disabled,
  size = "default",
  className,
  ariaLabel,
  ariaDescribedBy,
  onBlur,
  align = "start",
  ...rest
}: SelectFieldProps) {
  const localRef = React.useRef<HTMLButtonElement | null>(null)
  const openRef = React.useRef(false)
  const firedRef = React.useRef(false)
  const outsidePointerRef = React.useRef(false)
  const [open, setOpen] = React.useState(false)
  const setTrigger = React.useCallback((node: HTMLButtonElement | null) => {
    localRef.current = node
    if (typeof triggerRef === "function") triggerRef(node)
    else if (triggerRef && typeof triggerRef === "object") (triggerRef as React.MutableRefObject<HTMLButtonElement | null>).current = node
  }, [triggerRef])
  React.useEffect(() => { if (autoFocus) localRef.current?.focus() }, [autoFocus])
  const fireBlur = React.useCallback(() => {
    if (firedRef.current || !onBlur) return
    firedRef.current = true
    onBlur()
  }, [onBlur])
  const focusLeftSelect = React.useCallback((popupClosed = false) => {
    const active = document.activeElement
    const insideTrigger = !!localRef.current && localRef.current.contains(active)
    // 弹层已关闭时，其残留节点不再算「仍在内部」；打开期间仍按可见性判断。
    const popup = !popupClosed && active instanceof Element ? active.closest('[data-slot="select-content"]') : null
    const insidePopup = !!popup && popup.getClientRects().length > 0
    if (!insideTrigger && !insidePopup) fireBlur()
  }, [fireBlur])
  React.useEffect(() => {
    if (!open || !onBlur) return
    const recheck = () => { window.setTimeout(() => focusLeftSelect(false), 0) }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      const insideTrigger = !!localRef.current && target instanceof Node && localRef.current.contains(target)
      const popup = target instanceof Element ? target.closest('[data-slot="select-content"]') : null
      if (insideTrigger || popup) return
      // 点击触发器与弹层之外：关闭后一定视为离开，不依赖焦点落点。
      outsidePointerRef.current = true
      window.setTimeout(() => focusLeftSelect(true), 0)
    }
    document.addEventListener('focusin', recheck, true)
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => { document.removeEventListener('focusin', recheck, true); document.removeEventListener('pointerdown', onPointerDown, true) }
  }, [open, onBlur, focusLeftSelect])

  const groups = React.useMemo(() => {
    const map = new Map<string, SelectFieldOption[]>()
    for (const option of options) {
      const key = option.group ?? ""
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(option)
    }
    return [...map.entries()]
  }, [options])
  const items = React.useMemo(
    () => options.map(option => ({ value: option.value, label: option.textValue ?? (typeof option.label === "string" ? option.label : option.value), disabled: option.disabled })),
    [options],
  )
  const selected = options.find(option => option.value === value)
  const renderItem = (option: SelectFieldOption) => (
    <SelectItem key={option.value} value={option.value} disabled={option.disabled} className={option.className} style={option.style} data-value={option.value}>
      {option.label}
    </SelectItem>
  )
  return (
    <Select
      value={value}
      onValueChange={next => onValueChange(next as string)}
      onOpenChange={next => {
        const wasOpen = openRef.current
        openRef.current = next
        setOpen(next)
        onOpenChange?.(next)
        if (next) { firedRef.current = false; outsidePointerRef.current = false; return }
        // 弹层关闭后焦点若已离开触发器与弹层 → 视为真正离开（打开后 Tab / 点击外部）。
        // 延后判定，避开 Base UI 关闭时把焦点交还触发器的中间态。
        if (wasOpen && onBlur) {
          if (outsidePointerRef.current) window.setTimeout(() => fireBlur(), 0)
          window.setTimeout(() => focusLeftSelect(true), 0)
          window.setTimeout(() => focusLeftSelect(true), 60)
        }
      }}
      disabled={disabled}
      name={name}
      required={required}
      items={items}
    >
      <SelectTrigger
        id={id}
        ref={setTrigger}
        size={size}
        className={className}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        data-testid={rest["data-testid"]}
        onBlur={event => {
          if (!onBlur || openRef.current) return
          const next = event.relatedTarget
          if (next instanceof Element && next.closest('[data-slot="select-content"]')) return
          fireBlur()
        }}
      >
        <span className={selected ? "ui-menu-text" : "ui-menu-text text-muted-foreground"}>{selected ? selected.label : placeholder}</span>
      </SelectTrigger>
      <SelectContent align={align}>
        {groups.map(([group, rows]) =>
          group
            ? <SelectGroup key={group}><SelectLabel>{group}</SelectLabel>{rows.map(renderItem)}</SelectGroup>
            : rows.map(renderItem),
        )}
      </SelectContent>
    </Select>
  )
}
