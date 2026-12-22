import { constants } from "node:fs"
import { lstat, open } from "node:fs/promises"
import { basename } from "node:path"
import { fileURLToPath } from "node:url"
import { MAX_CHAT_IMAGES } from "../../src/lib/chat-images"
import type { ChatClipboard } from "../shared/ipc"
import { MAX_CHAT_IMAGE_BYTES } from "../shared/local-images"

interface ClipboardHost {
  assertActive(): void
  matches(blob: Blob): Promise<boolean>
  save(bytes: Uint8Array): Promise<string>
}

interface Item {
  types: readonly string[]
  getType(type: string): Promise<Blob | { title: string; url: string }>
}
const clipboardFormats = ["image/png","image/jpeg","image/webp","image/gif","image/avif","image/tiff"]

// Only accept file locations from the native copied-files format. Never take
// a path from the renderer, pasted plain text, an HTML tag or a remote URL.
async function localFile(uri: string) {
  const url = new URL(uri)
  if (url.protocol !== "file:" || url.host || url.search || url.hash) throw Error()
  const path = fileURLToPath(url)
  if (/^[/\\]{2}/.test(path) || !/\.(png|jpg|jpeg|webp|gif|avif|tiff?)$/i.test(path)) throw Error()
  const info = await lstat(path)
  if (!info.isFile() || !info.size || info.size > MAX_CHAT_IMAGE_BYTES) throw Error()
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size !== info.size || stat.ino !== info.ino || stat.dev !== info.dev) throw Error()
    const bytes = new Uint8Array(stat.size)
    const { bytesRead } = await file.read(bytes,0,stat.size,0)
    if (bytesRead !== stat.size) throw Error()
    return { bytes, title: basename(path).slice(0,200) }
  } finally { await file.close() }
}

async function textOf(item: Item, type: string) {
  const value = await item.getType(type)
  if (!("text" in value) || value.size > 4 * 1024 * 1024) throw Error("剪贴板内容过长")
  const text = await value.text()
  if (text.length > 1024 * 1024) throw Error("剪贴板内容过长")
  return text
}

export async function readChatClipboard(items: Item[], host: ClipboardHost, existing: string[] = []): Promise<ChatClipboard> {
  host.assertActive()
  const images: { src:string; title:string }[] = []
  let skipped = 0
  const files: string[] = []
  for (const item of items) {
    if (!item.types.includes("text/uri-list")) continue
    const uris = await textOf(item, "text/uri-list")
    host.assertActive()
    files.push(...uris.split(/\r?\n/).filter(uri => /^file:/i.test(uri)).slice(0,MAX_CHAT_IMAGES+1))
  }
  // The OS often offers the first file as a bitmap too. Use one representation.
  const pictures = items.flatMap(item => {
    const type = clipboardFormats.find(type => item.types.includes(type))
    return type ? [{ item, type }] : []
  })
  if (!files.length && !pictures.length) {
    const item = items.find(item => item.types.includes("text/plain"))
    const text = item ? await textOf(item, "text/plain") : ""
    host.assertActive()
    return {kind:"text",text}
  }
  const seen = new Set(existing)
  // Several different crops may already occupy slots for the same source.
  let remaining = MAX_CHAT_IMAGES - existing.length
  let full = false
  const sources = files.length ? files : pictures
  for (const item of sources.slice(0, MAX_CHAT_IMAGES)) {
    host.assertActive()
    try {
      let bytes: Uint8Array, title: string
      if (typeof item === "string") {
        if (remaining <= 0) { full = true; break }
        const source = await localFile(item)
        bytes = source.bytes
        title = source.title
      } else {
        const blob = await item.item.getType(item.type)
        host.assertActive()
        if (!("arrayBuffer" in blob) || blob.size === 0) throw Error()
        if (item.type === "image/png" && pictures.length === 1 && await host.matches(blob)) {
          host.assertActive()
          return {kind:"preview"}
        }
        if (remaining <= 0) { full = true; break }
        if (blob.size > MAX_CHAT_IMAGE_BYTES) throw Error()
        bytes = new Uint8Array(await blob.arrayBuffer())
        title = "粘贴的图片"
      }
      host.assertActive()
      const src = await host.save(bytes)
      if (!seen.has(src)) {
        remaining--
        seen.add(src)
      }
      images.push({src,title})
    } catch { skipped++ }
    host.assertActive()
  }
  // A web page or file manager can offer a stale file reference alongside a
  // usable bitmap. Only fall back when no file representation succeeded.
  if (files.length && !images.length && !full && pictures.length) {
    return readChatClipboard(pictures.map(({item,type}) => ({
      types:[type], getType: () => item.getType(type),
    })),host,existing)
  }
  return {kind:"images",images,skipped,...(full || sources.length > MAX_CHAT_IMAGES ? {full:true} : {})}
}
