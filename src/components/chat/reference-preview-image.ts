"use client"
import { toast } from "sonner"
import { chatImageKey, chatImageSchema, MAX_CHAT_IMAGES, type ChatImage } from "@/lib/chat-images"
import { useChatStore } from "@/stores/chat"
import type { DesktopBridge } from "@desktop/shared/ipc"

type ImageTarget = () => {
  userId: string
  novelId: string | null
  editor?: HTMLElement
  beginImport?: () => () => void
  focus: () => void
} | null
let currentTarget: ImageTarget | undefined
let copied: { accountId: string; copyId: string; image: ChatImage } | undefined

export function registerPreviewImageTarget(target: ImageTarget) {
  currentTarget = target
  return () => { if (currentTarget === target) currentTarget = undefined }
}

// Keep the local reference here, never in the OS clipboard. A failed write
// must not replace the previously copied image.
export function preparePreviewCopy(image: ChatImage) {
  const { accountId } = useChatStore.getState()
  if (!accountId || !globalThis.crypto?.randomUUID) return
  const parsed = chatImageSchema.safeParse({ ...image, title: image.title.slice(0, 200) })
  if (!parsed.success) return
  const copyId = crypto.randomUUID()
  return { copyId, commit() { copied = { accountId, copyId, image: parsed.data } } }
}

// Capture the destination before the first asynchronous clipboard operation.
// An editor can stay mounted when the user switches conversations.
export function preparePreviewPaste(editor: HTMLElement) {
  const source = copied
  const target = currentTarget
  const before = useChatStore.getState()
  if (!source || source.accountId !== before.accountId || target?.()?.editor !== editor) return
  const current = () => {
    const now = useChatStore.getState()
    return copied === source && currentTarget === target && target?.()?.editor === editor &&
      before.accountId === now.accountId && before.conversationId === now.conversationId &&
      before.draftId === now.draftId && before.draftNovelId === now.draftNovelId
  }
  return async (matches: (id: string) => Promise<boolean>, assertCurrent: () => void) => {
    if (!current() || !await matches(source.copyId)) return
    assertCurrent()
    if (current()) referencePreviewImage(source.image, false)
  }
}

// Capture before either clipboard or file IO. A mounted text box may be
// reused for a different account, draft or active work on the next render.
export function captureChatImport(editor: HTMLElement) {
  const registration = currentTarget
  const target = registration?.()
  const before = useChatStore.getState()
  if (!target || target.editor !== editor || target.userId !== before.accountId) return
  const sameDraft = () => {
    const state = useChatStore.getState()
    return registration === currentTarget && registration?.()?.editor === editor &&
      before.accountId === state.accountId && before.draftId === state.draftId &&
      before.conversationId === state.conversationId && before.draftNovelId === state.draftNovelId &&
      state.recoveryStatus === "ready" && !state.creatingNovel &&
      !state.requestedConversationId && !state.newConversationRequested && before.pendingRequest === state.pendingRequest
  }
  const current = () => sameDraft() && !before.pendingRequest
  const append = (images: {src:string; title:string}[], skipped: number, full = false) => {
    if (!current()) return
    const state = useChatStore.getState()
    const next = [...state.draftImages]
    for (const {src,title} of images) {
      const result = chatImageSchema.safeParse({src, title, kind:"image", novelId:null})
      if (!result.success) { skipped++; continue }
      if (next.some(item => item.src === src)) continue
      if (next.length === MAX_CHAT_IMAGES) { full = true; break }
      next.push(result.data)
    }
    if (next.length !== state.draftImages.length) useChatStore.setState({
      draftImages: next,
      draftNovelId: state.conversationId ? state.draftNovelId : state.draftNovelId ?? target.novelId,
    })
    if (full) toast.info(`每条消息最多添加 ${MAX_CHAT_IMAGES} 张图片`)
    else if (skipped) toast.error(`已跳过 ${skipped} 个文件，请选择可读取的图片，单张不超过 32 MiB`)
  }
  return {current, sameDraft, append, begin:target.beginImport, existing:before.draftImages.map(item => item.src)}
}

export async function pasteChatClipboard(
  target: NonNullable<ReturnType<typeof captureChatImport>>, bridge: DesktopBridge, assertCurrent: () => void,
) {
  const source = copied?.accountId === useChatStore.getState().accountId ? copied : undefined
  const finish = target.begin?.()
  try {
    const result = await bridge.readChatClipboard(source?.copyId, target.existing)
    assertCurrent()
    if (!target.sameDraft()) return ""
    if (result.kind === "text") return result.text
    if (!target.current()) { toast.info("请先核对上次发送，再添加图片"); return "" }
    if (result.kind === "preview") {
      if (source && source === copied) referencePreviewImage(source.image, false)
    } else target.append(result.images,result.skipped,result.full)
    return ""
  } finally { finish?.() }
}

export function referencePreviewImage(image: ChatImage, focus = true): boolean {
  const target = currentTarget?.()
  const state = useChatStore.getState()
  const reject = (message: string) => { toast.error(message); return false }
  if (!target || !state.accountId || target.userId !== state.accountId || state.recoveryStatus !== "ready" ||
      state.requestedConversationId || state.newConversationRequested || state.creatingNovel || (state.pendingNovelTitle && image.novelId !== null) ||
      state.pendingRequest) return reject("请等待当前对话输入框就绪后再引用图片")
  const parsed = chatImageSchema.safeParse({ ...image, title: image.title.slice(0, 200) })
  if (!parsed.success) return reject("此图片暂不可引用，请使用已保存到本作品的图片")
  if (image.novelId !== null && ((state.conversationId || state.draftNovelId) && state.draftNovelId !== image.novelId ||
      target.novelId && target.novelId !== image.novelId || state.draftImages.some(item => item.novelId && item.novelId !== image.novelId)))
    return reject("请先切换到这部作品的对话")
  if (!state.draftImages.some(item => chatImageKey(item) === chatImageKey(parsed.data))) {
    if (state.draftImages.length >= MAX_CHAT_IMAGES) return reject(`每条消息最多引用 ${MAX_CHAT_IMAGES} 张图片`)
    useChatStore.setState({ draftNovelId: image.novelId ?? state.draftNovelId, draftImages: [...state.draftImages, parsed.data] })
  }
  if (focus) {
    state.requestChatFocus()
    target.focus()
  }
  return true
}
