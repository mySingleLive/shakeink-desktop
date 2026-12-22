"use client"

import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react"
import { Copy, Download, Ellipsis, MessageSquareQuote, Minus, Mouse, Plus, RotateCcw, Scan, Sparkles, X, ZoomIn, ZoomOut } from "lucide-react"

import { localImageRequest } from "@desktop/shared/local-images"
import { preparePreviewCopy, referencePreviewImage } from "@/components/chat/reference-preview-image"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { previewCrop } from "@/lib/preview-crop"
import { useDesktopStore } from "@/stores/desktop"
import { AvatarPlaceholder, PortraitPlaceholder } from "./CharacterImagePlaceholder"
import { CroppedImage } from "./CroppedImage"
import type { CropRect } from "./types"
import { useImageViewport } from "./use-image-viewport"
import "./image-preview.css"

type PreviewProps = {
  novelId: string | null
  src?: string | null
  title: string
  name?: string
  kind?: "avatar" | "portrait" | "cover" | "image"
  crop?: CropRect | null
  onClose: () => void
  onEdit?: () => void
}

async function originalFile(src: string) {
  if (!localImageRequest(src) && !/^(blob:|data:image\/(?:png|jpeg|webp|gif);base64,)/.test(src)) {
    throw new Error("仅可保存本地图片")
  }
  const response = await fetch(src, { redirect: "error" })
  if (!response.ok) throw new Error("读取图片失败")
  return response.blob()
}

export function ImagePreview(props: PreviewProps) {
  return <PreviewDialog key={JSON.stringify([props.novelId, props.src, props.kind, props.crop])} {...props} />
}

function PreviewDialog({ novelId, src, title, name, kind = "image", crop = null, onClose, onEdit }: PreviewProps) {
  const [origin] = useState(() => document.activeElement instanceof HTMLElement ? document.activeElement : null)
  const toChat = useRef(false)
  // The dialog is keyed by the immutable asset. Share its original bytes across
  // copy and save without ever encoding the temporary on-screen viewport.
  const original = useRef<Blob | null>(null)
  const [failed, setFailed] = useState(false)
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState("")
  const [menu, setMenu] = useState<"button" | DOMRect | null>(null)
  const anchor = useMemo(() => menu && menu !== "button" ? { getBoundingClientRect: () => menu } : undefined, [menu])
  const mod = useDesktopStore(state => state.bootstrap?.platform === "darwin" ? "⌘" : "Ctrl+")
  const { frame, ...view } = useImageViewport(!!image)
  const label = kind === "avatar" ? "头像" : kind === "portrait" ? "立绘" : kind === "cover" ? "封面" : "图片"
  const hasSource = src && !failed
  const ratio = image ? (image.naturalWidth * (crop?.w ?? 1)) / (image.naturalHeight * (crop?.h ?? 1)) : 1

  useEffect(() => {
    if (!feedback) return
    const timer = window.setTimeout(() => setFeedback(""), 2400)
    return () => window.clearTimeout(timer)
  }, [feedback])

  async function transfer(action: "copy" | "save") {
    if (!image || !src || busy) return
    setBusy(true)
    setFeedback("")
    setMenu(null)
    try {
      const copy = action === "copy" ? preparePreviewCopy({ novelId, src, title, kind, crop }) : undefined
      const region = action === "copy" && (crop || kind === "avatar" || kind === "portrait")
        ? previewCrop(image.naturalWidth, image.naturalHeight, kind, crop) : undefined
      const blob = original.current ??= await originalFile(src)
      const bytes = new Uint8Array(await blob.arrayBuffer())
      if (!image.isConnected) return
      const result = await window.desktop?.previewImageAction({
        action, bytes, mime: blob.type, name: title, ...(region ? { crop: region } : {}),
        ...(copy ? { copyId: copy.copyId } : {}),
      })
      if (result === "cancelled") return
      if (result !== "copied" && result !== "saved") throw new Error()
      if (result === "copied") copy?.commit()
      setFeedback(action === "copy" ? "图片已复制" : "图片已保存")
    } catch {
      setFeedback(action === "copy" ? "图片复制失败，请重试" : "图片保存失败，请重试")
    } finally {
      setBusy(false)
    }
  }
  function keys(event: KeyboardEvent<HTMLDivElement>) {
    if (!image || event.defaultPrevented || event.nativeEvent.isComposing || event.altKey) return
    if (event.shiftKey && event.key === "F10") {
      view.stop()
      setMenu("button")
    } else if (event.ctrlKey || event.metaKey) {
      const key = event.key.toLowerCase()
      if (event.shiftKey || (key !== "c" && key !== "s")) return
      if (!event.repeat) void transfer(key === "c" ? "copy" : "save")
    } else if (menu || !view.key(event)) return
    event.preventDefault()
    event.stopPropagation()
  }
  const zoomActions = [
    { label: "放大", icon: ZoomIn, key: "+", run: view.zoomIn, disabled: !view.canIncrease },
    { label: "缩小", icon: ZoomOut, key: "−", run: view.zoomOut, disabled: !view.canDecrease },
    { label: "图片居中", icon: Scan, run: view.center, disabled: !view.offset },
    { label: "复位", icon: RotateCcw, key: "0", run: view.reset, disabled: !view.offset && view.scale === 1 },
  ]
  return <Dialog open onOpenChange={open => { if (!open) { if (menu) setMenu(null); else onClose() } }}>
    <DialogContent className="image-viewer" data-preview-keys={!!image || undefined} finalFocus={() => toChat.current ? false : origin}
      data-kind={kind} style={{ "--source-ratio": ratio } as CSSProperties}
      onKeyDownCapture={event => {
        if (menu && event.key === "Escape") {
          event.preventDefault()
          event.stopPropagation()
          setMenu(null)
        }
      }}
      showCloseButton={false} onKeyDown={keys} onContextMenu={e => e.preventDefault()}>
      <header>
        <DialogTitle className="truncate">{title}</DialogTitle>
        {!hasSource && <span className="viewer-hint">{failed && kind !== "avatar" && kind !== "portrait" ? "加载失败" : "暂无" + label}</span>}
        <span className="grow" />
        {image && <>
          <span className="viewer-tip"><Mouse /><span>滚轮缩放 · </span>中键平移</span>
          <DropdownMenu open={!!menu} onOpenChange={open => setMenu(open ? "button" : null)}>
            <DropdownMenuTrigger aria-label="图片菜单" title="图片菜单 (Shift + F10)"><Ellipsis /></DropdownMenuTrigger>
            <DropdownMenuContent data-preview-keys="" aria-label="图片操作" anchor={anchor} align={anchor ? "start" : "end"}
              className="image-viewer-menu" onContextMenu={e => e.preventDefault()}>
              <DropdownMenuItem two onClick={() => {
                if (src && referencePreviewImage({ novelId, src, title, kind, crop })) {
                  toChat.current = true
                  onClose()
                }
              }}>
                <MessageSquareQuote className="ui-menu-icon text-primary" />引导到对话
                <span className="ui-menu-desc">将图片加入对话草稿</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={busy} onClick={() => void transfer("copy")}>
                <Copy className="ui-menu-icon" />复制图片<kbd className="ui-menu-shortcut">{mod}C</kbd>
              </DropdownMenuItem>
              <DropdownMenuItem disabled={busy} onClick={() => void transfer("save")}>
                <Download className="ui-menu-icon" />另存为…<kbd className="ui-menu-shortcut">{mod}S</kbd>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {zoomActions.map(({ label, icon: Icon, key, run, disabled }) =>
                <DropdownMenuItem key={label} disabled={disabled} onClick={run}>
                  <Icon className="ui-menu-icon" />{label}{key && <kbd className="ui-menu-shortcut">{key}</kbd>}
                </DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
        </>}
        <button type="button" aria-label="关闭预览" title="关闭预览 (Esc)" onClick={onClose}><X /></button>
      </header>
      <div className="viewer-stage" onContextMenu={event => {
        event.preventDefault()
        event.stopPropagation()
        if (image) {
          view.stop()
          setMenu(new DOMRect(event.clientX, event.clientY, 0, 0))
        }
      }}>
        <div ref={frame} className="character-image-preview" data-kind={kind} {...view.bindings}>
          {src && !failed ? <span className="viewer-layer" style={{ transform: view.transform }}
            onLoadCapture={e => { if (e.target instanceof HTMLImageElement) setImage(e.target) }}
            onError={() => { setFailed(true); setImage(null) }}>
            <CroppedImage src={src} crop={crop} alt={title} />
          </span> : <span className="character-placeholder">
            {kind === "avatar" ? <AvatarPlaceholder name={name ?? title.split(" · ").at(-1) ?? ""} />
              : kind === "portrait" ? <PortraitPlaceholder /> : "图片无法显示"}
          </span>}
        </div>
      </div>
      {feedback && <div role="status" className="viewer-feedback">{feedback}</div>}
      <footer>
        {image && <div className="viewer-tools">
          <div role="group" aria-label="图片缩放">
            <button type="button" aria-label="缩小" title="缩小 (−)" disabled={!view.canDecrease} onClick={view.zoomOut}><Minus /></button>
            <button type="button" aria-label="恢复到 100% 并居中" title="复位 (0)" onClick={view.reset}>
              <output aria-live="polite">{Math.round(view.scale * 100)}%</output>
            </button>
            <button type="button" aria-label="放大" title="放大 (+)" disabled={!view.canIncrease} onClick={view.zoomIn}><Plus /></button>
          </div>
          <button type="button" aria-label="图片居中" title="图片居中，保留当前缩放比例" onClick={view.center}><Scan /></button>
        </div>}
        <Button variant="outline" onClick={onClose}>关闭</Button>
        {onEdit && <Button onClick={() => { onClose(); onEdit() }}><Sparkles />{hasSource ? "编辑或生成" : "生成"}{label}</Button>}
      </footer>
      {/* Keep the dismissing pointer sequence off the image, even if the menu closes on pointerdown. */}
      {menu && <div className="absolute inset-0" aria-hidden onPointerDown={() => setMenu(null)} />}
    </DialogContent>
  </Dialog>
}
