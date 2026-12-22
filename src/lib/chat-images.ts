import { z } from "zod"
import { localImageRequest } from "@desktop/shared/local-images"

export const MAX_CHAT_IMAGES = 8
const fraction = z.number().min(0).max(1)
const crop = z.object({ x: fraction, y: fraction, w: fraction.positive(), h: fraction.positive() }).strict()
  .refine(r => r.x + r.w <= 1.000001 && r.y + r.h <= 1.000001)

export const chatImageSchema = z.object({
  novelId: z.string().min(1).max(200).nullable(),
  src: z.string().max(1000),
  title: z.string().min(1).max(200),
  kind: z.enum(["avatar", "portrait", "cover", "image"]).optional(),
  crop: crop.nullable().optional(),
}).strict().refine(image => {
  const request = localImageRequest(image.src)
  if (request?.kind === "chat") return image.novelId === null && image.kind === "image" && image.crop == null
  return image.novelId !== null && (request?.kind === "work" ||
    request?.kind === "scene" && request.path.split("/")[3] === image.novelId)
}, "仅可引用已保存的对话附件或当前作品的图片")
export type ChatImage = z.infer<typeof chatImageSchema>
/** Only inbox attachments may be used without a linked work. */
export function chatImagesForNovel(images: readonly ChatImage[], novelId: string | null | undefined) {
  return images.every(image => image.novelId === null || image.novelId === novelId)
}
export function chatImageKey({ src, kind, crop }: ChatImage) {
  return JSON.stringify([src, kind ?? "image", crop && [crop.x, crop.y, crop.w, crop.h]])
}
export const chatImagesSchema = z.array(chatImageSchema).max(MAX_CHAT_IMAGES)
  .refine(images => new Set(images.map(chatImageKey)).size === images.length, "请勿重复引用同一张图片")

/** User messages keep the local reference only. Binary content is resolved for this turn on demand. */
export function chatImageParts(images: ChatImage[]) {
  return images.map(image => ({ type: "image-reference", image }))
}
export function chatImagesFromParts(parts: unknown): ChatImage[] | undefined {
  if (!Array.isArray(parts)) return
  const references = parts.filter(part => part?.type === "image-reference")
  if (!references.length) return
  return chatImagesSchema.parse(references.map(part => part.image))
}
