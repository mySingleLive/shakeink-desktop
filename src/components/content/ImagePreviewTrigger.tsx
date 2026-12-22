"use client"

import { useState, type ComponentProps, type ReactNode } from "react"
import { Maximize2 } from "lucide-react"

import { cn } from "@/lib/utils"
import { ImagePreview } from "./ImagePreview"

type Props = Omit<ComponentProps<typeof ImagePreview>, "src" | "onClose"> & {
  src: string
  children?: ReactNode
  label?: string
  className?: string
}

/** 包住可点击的效果图。主图另有跳转操作时，只在旁边放独立的预览按钮。 */
export function ImagePreviewTrigger({ children, className, label, ...image }: Props) {
  const [open, setOpen] = useState(false)
  const action = label ?? `预览${image.title}`
  return (
    <>
      <button
        type="button"
        title={action}
        aria-label={action}
        aria-haspopup="dialog"
        className={cn(
          "flex cursor-pointer items-center justify-center focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          children
            ? "group/preview relative size-full overflow-hidden rounded-[inherit]"
            : "size-7 rounded-md bg-background/85 text-muted-foreground shadow-sm hover:bg-background hover:text-primary",
          className
        )}
        onClick={() => setOpen(true)}
      >
        {children}
        {children ? (
          <span className="absolute inset-0 flex items-center justify-center bg-black/25 text-white opacity-0 group-hover/preview:opacity-100 group-focus-visible/preview:opacity-100 motion-safe:transition-opacity">
            <Maximize2 className="size-4" />
          </span>
        ) : <Maximize2 className="size-3.5" />}
      </button>
      {open && <ImagePreview {...image} onClose={() => setOpen(false)} />}
    </>
  )
}
