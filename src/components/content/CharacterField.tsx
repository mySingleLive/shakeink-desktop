import type { ReactNode } from "react"
import { Label } from "@/components/ui/label"

/** 字段名、校验定位与失焦保存由表单负责。 */
export function CharacterField({
  label, hideLabel, value, max, readOnly, onBlurSave, children,
}: {
  label: string
  hideLabel?: boolean
  value: string
  max?: number
  readOnly?: boolean
  onBlurSave?: () => void
  children: ReactNode
}) {
  const excess = max == null ? 0 : value.length - max
  return (
    <div role="group" aria-label={label} className="grid min-w-0 gap-2"
      data-character-markdown={label} data-readonly={readOnly || undefined}
      data-invalid={excess > 0 || undefined}
      onBlur={event => {
        if (!readOnly && !event.currentTarget.contains(event.relatedTarget)) onBlurSave?.()
      }}
    >
      {!hideLabel && <Label>{label}</Label>}
      {readOnly && !value
        ? <span className="text-sm text-muted-foreground">未填写</span>
        : <div className="h-full">{children}</div>}
      {!readOnly && excess > 0 && (
        <p className="text-xs text-destructive" role="alert">超出 {excess} 字，已保留输入</p>
      )}
    </div>
  )
}
