"use client"

import * as React from "react"
import { cn } from "@/lib/utils"
import { useContentDrawerInteraction } from "@/lib/desktop/content-drawer-context"
import { MenuItem, MenuSurface } from "./menu-surface"

export interface SuggestFieldOption {
  value: string
  label: React.ReactNode
}

export interface SuggestFieldProps {
  id?: string
  value: string
  onValueChange(value: string): void
  options: SuggestFieldOption[]
  placeholder?: string
  ariaLabel?: string
  ariaDescribedBy?: string
  className?: string
  disabled?: boolean
  onBlur?: () => void
  "data-testid"?: string
}

/** 自由文本 + 候选联想（原生 <datalist> 的自绘替代）：允许不在候选中的值。 */
export function SuggestField({
  id,
  value,
  onValueChange,
  options,
  placeholder,
  ariaLabel,
  ariaDescribedBy,
  className,
  disabled,
  onBlur,
  ...rest
}: SuggestFieldProps) {
  const drawer = useContentDrawerInteraction()
  const paused = drawer?.paused ?? false
  const inputRef = React.useRef<HTMLInputElement>(null)
  const [open, setOpen] = React.useState(false)
  const [highlight, setHighlight] = React.useState(0)
  const filtered = React.useMemo(() => {
    const query = value.trim().toLowerCase()
    if (!query) return options
    return options.filter(option => option.value.toLowerCase().includes(query))
  }, [options, value])
  const choose = (option: SuggestFieldOption) => { onValueChange(option.value); setOpen(false) }
  return (
    <>
      <input
        ref={inputRef}
        id={id}
        value={value}
        disabled={disabled || paused}
        onChange={event => { onValueChange(event.target.value); setOpen(true); setHighlight(0) }}
        onFocus={() => setOpen(true)}
        onBlur={() => { setOpen(false); onBlur?.() }}
        onKeyDown={event => {
          if (event.key === "ArrowDown") { event.preventDefault(); event.stopPropagation(); setOpen(true); setHighlight(index => Math.min(index + 1, Math.max(filtered.length - 1, 0))) }
          else if (event.key === "ArrowUp") { event.preventDefault(); event.stopPropagation(); setHighlight(index => Math.max(index - 1, 0)) }
          else if (event.key === "Enter" && open && filtered[highlight]) { event.preventDefault(); event.stopPropagation(); choose(filtered[highlight]) }
          else if (event.key === "Escape") { setOpen(false) }
        }}
        placeholder={placeholder}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        aria-expanded={open && filtered.length > 0}
        className={cn("flex h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50", className)}
        data-testid={rest["data-testid"]}
      />
      <MenuSurface open={open && !paused && filtered.length > 0} onOpenChange={setOpen} anchor={inputRef.current} side="bottom" align="start">
        {filtered.map((option, index) => (
          <MenuItem
            key={option.value}
            highlighted={index === highlight}
            onMouseEnter={() => setHighlight(index)}
            onSelect={() => choose(option)}
          >
            {option.label}
          </MenuItem>
        ))}
      </MenuSurface>
    </>
  )
}
