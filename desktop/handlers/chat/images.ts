import type { FilePart, ModelMessage } from "ai"
import { loadSharp } from "@desktop/shared/sharp"
import { getDatabaseContext, LOCAL_AUTHOR_ID } from "@desktop/service/context"
import { currentWorkAssets } from "@desktop/service/image-assets"
import { localImageRequest, MAX_WORK_IMAGE_PIXELS } from "@desktop/shared/local-images"
import { ContentError } from "@/lib/content-errors"
import { chatImagesSchema, chatImagesForNovel, type ChatImage } from "@/lib/chat-images"
import { prisma } from "@/lib/db"
import { previewCrop } from "@/lib/preview-crop"
import { readSceneImageAsset } from "@/lib/services/scene-image"

const unavailable = () => new ContentError("CHAT_IMAGE_UNAVAILABLE", "图片已失效或不属于当前对话，请移除后重新添加", 422)

async function readAttachment(userId: string, reference: ChatImage) {
  const request = localImageRequest(reference.src)
  const context = getDatabaseContext()
  if (!request) throw unavailable()
  if (request.kind === "chat") {
    // A work's assets directory is never a fallback for an inbox attachment.
    const assets = context.globalAssets ?? (context.workspaceId === "inbox" ? context.assets : undefined)
    if (userId !== LOCAL_AUTHOR_ID || !assets) throw unavailable()
    return assets.read(request.filename)
  }
  if (request.kind === "work") {
    if (request.workspaceId !== context.workspaceId) throw unavailable()
    return currentWorkAssets().read(request.filename)
  }
  const path = request.path.split("/")
  return readSceneImageAsset({ userId, novelId: path[3] }, path[5], path[7])
}

/** Read via the already authorized workspace only. Never fetch user-provided URLs. */
export async function loadChatImages(
  scope: { userId: string; novelId: string | null }, references: ChatImage[],
): Promise<FilePart[]> {
  const { userId, novelId } = scope
  const checked = chatImagesSchema.safeParse(references)
  if (!checked.success || !chatImagesForNovel(checked.data, novelId)) throw unavailable()
  if (novelId !== null && !await prisma.novel.findFirst({ where: { userId, id: novelId, status: { not: "DELETED" } }, select: { id: true } })) throw unavailable()
  const parts: FilePart[] = []
  let total = 0
  for (const reference of checked.data) {
    try {
      const asset = await readAttachment(userId, reference)
      const sharp = await loadSharp()
      const decoder = sharp(asset.bytes, { limitInputPixels: MAX_WORK_IMAGE_PIXELS, failOn: "warning" })
      const info = await decoder.metadata()
      if (!["png", "jpeg", "webp", "gif"].includes(info.format) || asset.mime !== `image/${info.format}`) throw unavailable()
      const { width, height } = info.autoOrient
      const region = previewCrop(width, height, reference.kind, reference.crop)
      const image = await decoder.autoOrient().extract(region)
        .resize({ width: 1536, height: 1536, fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#fff" }).jpeg({ quality: 88 }).toBuffer()
      total += image.byteLength
      parts.push({ type: "file", data: image, mediaType: "image/jpeg" })
    } catch { throw unavailable() }
    // The gateway has a 16 MiB JSON limit. Leave room for base64, text and tools.
    if (total > 8 * 1024 * 1024) throw new ContentError("CHAT_IMAGES_TOO_LARGE", "图片合计过大，请分批发送", 413)
  }
  return parts
}

/** Attach only at the provider boundary, after text-only prompt budgeting and compaction. */
export function attachChatImages(messages: ModelMessage[], images: FilePart[]) {
  if (!images.length) return messages
  const index = messages.findLastIndex(message => message.role === "user")
  const user = messages[index]
  if (user?.role !== "user" || typeof user.content !== "string") throw unavailable()
  const result = [...messages]
  result[index] = { role: "user", content: [{ type: "text", text: user.content }, ...images] }
  return result
}
