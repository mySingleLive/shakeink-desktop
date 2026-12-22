"use client"

import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type RefObject } from "react"
import { toast } from "sonner"

import { MAX_CHAT_IMAGE_BYTES } from "@desktop/shared/local-images"
import { MAX_CHAT_IMAGES } from "@/lib/chat-images"
import { useChatStore } from "@/stores/chat"
import { hasChipDrag } from "./chip-drag"
import { captureChatImport } from "./reference-preview-image"

export const chatImageAccept = "image/png,image/jpeg,image/webp,image/gif,image/avif,image/tiff"
const accepts = (file: File) => file.type.startsWith("image/") || /\.(png|jpe?g|webp|gif|avif|tiff?)$/i.test(file.name)

function incoming(transfer: DataTransfer) {
  // Clipboard and drag items are only readable during the event itself.
  if (transfer.files.length) return Array.from(transfer.files)
  return Array.from(transfer.items).flatMap(item => {
    const file = item.kind === "file" && item.getAsFile()
    return file ? [file] : []
  })
}

export function useChatImageImport(editor: RefObject<HTMLDivElement | null>) {
  const [dragging,setDragging] = useState(false)
  const [importing,setImporting] = useState(false)
  const pending = useRef(0)
  const picker = useRef<HTMLInputElement>(null)
  const begin = useCallback(() => {
    pending.current++
    setImporting(true)
    return () => {
      if (--pending.current === 0) setImporting(false)
    }
  },[])
  const add = async (files: File[], pasteEditor?: HTMLElement) => {
    const target = editor.current && captureChatImport(editor.current)
    const bridge = window.desktop
    if (!target?.current() || !bridge?.importChatImage) return toast.info("请等待当前对话输入框就绪后再添加图片")
    if (pending.current) return toast.info("请等待图片添加完成")
    const draft = useChatStore.getState().draftImages
    if (draft.length >= MAX_CHAT_IMAGES) return toast.info(`每条消息最多添加 ${MAX_CHAT_IMAGES} 张图片`)
    let blurred = false
    const cancel = () => { blurred = true }
    const current = () => !blurred && (!pasteEditor || document.activeElement === pasteEditor) && target.current()
    pasteEditor?.addEventListener("blur",cancel)
    if (pasteEditor) window.addEventListener("blur",cancel)
    const finish = begin()
    try {
      const seen = new Set(draft.map(image => image.src))
      const images: {src:string; title:string}[] = []
      let skipped = 0
      // Read one file at a time. Never load a large dropped directory into memory.
      let full = false
      for (const file of files) {
        if (!current()) return
        if (draft.length + images.length >= MAX_CHAT_IMAGES) { full = true; break }
        if (!accepts(file) || !file.size || file.size > MAX_CHAT_IMAGE_BYTES) { skipped++; continue }
        try {
          const bytes = new Uint8Array(await file.arrayBuffer())
          if (!current()) return
          const src = await bridge.importChatImage(bytes)
          if (seen.has(src)) continue
          seen.add(src)
          images.push({ src, title:file.name.split(/[/\\]/).pop()?.trim().slice(0,200) || "粘贴的图片" })
        } catch { skipped++ }
      }
      if (current()) target.append(images, skipped, full)
    } finally {
      pasteEditor?.removeEventListener("blur",cancel)
      if (pasteEditor) window.removeEventListener("blur",cancel)
      finish()
    }
  }
  const onPasteCapture = (event: ClipboardEvent<HTMLDivElement>) => {
    const files = incoming(event.clipboardData)
    if (!files.some(accepts)) return
    event.preventDefault()
    event.stopPropagation()
    void add(files,event.currentTarget)
  }
  const isFileDrag = (event: DragEvent<HTMLDivElement>) =>
    event.currentTarget.contains(event.target as Node) && !hasChipDrag(event.dataTransfer) &&
    event.dataTransfer.types.includes("Files")
  const over = (event: DragEvent<HTMLDivElement>) => {
    if (!isFileDrag(event)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = "copy"
    setDragging(true)
  }
  useEffect(() => {
    if (!dragging) return
    const reset = () => setDragging(false)
    window.addEventListener("dragend",reset)
    window.addEventListener("drop",reset)
    window.addEventListener("blur",reset)
    return () => {
      window.removeEventListener("dragend",reset)
      window.removeEventListener("drop",reset)
      window.removeEventListener("blur",reset)
    }
  },[dragging])
  return {
    picker, add, begin, pending, importing, dragging, onPasteCapture,
    panel: {
      onDragEnter:over, onDragOver:over,
      onDragLeave(event: DragEvent<HTMLDivElement>) {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDragging(false)
      },
      onDropCapture(event: DragEvent<HTMLDivElement>) {
        setDragging(false)
        if (!isFileDrag(event)) return
        event.preventDefault()
        event.stopPropagation()
        void add(incoming(event.dataTransfer))
      },
    },
  }
}
