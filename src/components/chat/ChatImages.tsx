"use client"

import { useState } from "react"
import { X } from "lucide-react"
import { CroppedImage } from "@/components/content/CroppedImage"
import { ImagePreview } from "@/components/content/ImagePreview"
import { chatImageKey, type ChatImage } from "@/lib/chat-images"

export function ChatImages({ images, onRemove, pending }: {
  images: ChatImage[]
  onRemove?: (image: ChatImage) => void
  pending?: boolean
}) {
  const [preview, setPreview] = useState<ChatImage | null>(null)
  return (
    <div data-testid={onRemove ? "composer-images" : "message-images"} className="mb-2 flex max-h-[140px] flex-wrap gap-1.5 overflow-y-auto">
      {images.map(image => (
        <div key={chatImageKey(image)} className="flex max-w-full items-center gap-1.5 rounded-lg border border-input bg-card p-1 text-card-foreground">
          <button type="button" className="flex min-w-0 cursor-pointer items-center gap-2 rounded text-xs hover:text-primary" title={image.title} aria-label={`预览${image.title}`} onClick={() => setPreview(image)}>
            <span className="relative size-9 shrink-0 overflow-hidden rounded-[5px] bg-muted">
              <CroppedImage src={image.src} crop={image.crop ?? null} alt={image.title} />
            </span>
            <span className="max-w-[198px] truncate">{image.title}</span>
          </button>
          {onRemove && <button type="button" disabled={pending} className="grid size-6 shrink-0 cursor-pointer place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-default disabled:opacity-50" aria-label={`移除${image.title}`} onClick={() => onRemove(image)}><X className="size-3.5" /></button>}
        </div>
      ))}
      {preview && images.includes(preview) && <ImagePreview {...preview} onClose={() => setPreview(null)} />}
    </div>
  )
}
