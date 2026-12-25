import { createHash } from "node:crypto"
import { loadSharp } from "../shared/sharp"
import { MAX_WORK_IMAGE_PIXELS } from "../shared/local-images"

// Content-derived UUIDv8 gives identical imports the same immutable local URL
// without an index, an original filename, or an embedded user path.
export function chatAttachmentId(bytes: Buffer) {
  const id = createHash("sha256").update(bytes).digest()
  id[6] = (id[6] & 0x0f) | 0x80
  id[8] = (id[8] & 0x3f) | 0x80
  const hex = id.toString("hex", 0, 16)
  return [hex.slice(0,8), hex.slice(8,12), hex.slice(12,16), hex.slice(16,20), hex.slice(20)].join("-")
}

// Reject documents and vectors before invoking the image library. File
// extensions and MIME labels from clipboard providers are not authoritative.
function rasterFormat(bytes: Buffer) {
  const tag = bytes.toString("latin1", 0, 12)
  if (tag.startsWith("\x89PNG\r\n\x1a\n")) return "png"
  if (tag.startsWith("\xff\xd8\xff")) return "jpeg"
  if (tag.startsWith("RIFF") && tag.slice(8) === "WEBP") return "webp"
  if (/^GIF8[79]a/.test(tag)) return "gif"
  if (/^(II[\x2a\x2b]\x00|MM\x00[\x2a\x2b])/.test(tag)) return "tiff"
  if (tag.slice(4,8) === "ftyp" && /^(avif|avis|mif1|heic|heix)$/.test(tag.slice(8))) return "heif"
}

export async function normalizeChatAttachment(bytes: Buffer, storageLimit: number): Promise<Buffer> {
  const format = rasterFormat(bytes)
  if (!format) throw Error("图片格式不支持")
  try {
    const sharp = await loadSharp()
    const input = sharp(bytes, { limitInputPixels: MAX_WORK_IMAGE_PIXELS, failOn: "warning" })
    const meta = await input.metadata()
    if (meta.format !== format || !meta.width || !meta.height ||
        meta.width * meta.height * (meta.pages ?? 1) > MAX_WORK_IMAGE_PIXELS) throw Error()
    // The normal WorkspaceAssets write fully decodes all stored frames.
    if (format !== "tiff" && format !== "heif" && bytes.length <= storageLimit) return bytes
    // Preserve lossless output for small scans, including transparency.
    if (meta.width * meta.height <= 2_000_000) {
      const png = await input.clone().autoOrient().png().toBuffer()
      if (png.byteLength <= storageLimit) return png
    }
    // WebP stores the alpha channel losslessly. Noisy transparent screenshots
    // can exceed the storage limit even at 2560 pixels.
    const frame = input.autoOrient().resize({ width: 2048, height: 2048, fit: "inside", withoutEnlargement: true })
    return await frame.webp({ quality: 90 }).toBuffer()
  } catch {
    throw Error("图片内容有误或像素过大")
  }
}
