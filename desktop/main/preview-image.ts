import { createHash } from "node:crypto"
import { setImmediate } from "node:timers/promises"
import { loadSharp } from "../shared/sharp"
import { z } from "zod"
import { MAX_EXPORT_BYTES } from "../shared/file-export"
import type { PreviewImageResult } from "../shared/ipc"
import { MAX_WORK_IMAGE_PIXELS } from "../shared/local-images"
import type { FileExports } from "./file-export"

const inputSchema = z.strictObject({
  action: z.enum(["copy", "save"]),
  copyId: z.uuid().optional(),
  crop: z.strictObject({
    left: z.int().nonnegative(), top: z.int().nonnegative(),
    width: z.int().positive(), height: z.int().positive(),
  }).optional(),
  name: z.string().max(1024),
  mime: z.enum(["image/png", "image/jpeg", "image/webp", "image/gif"]),
  bytes: z.instanceof(Uint8Array).refine(bytes => bytes.byteLength > 0 && bytes.byteLength <= MAX_EXPORT_BYTES),
})

interface PreviewImageHost {
  owner: string
  files: FileExports
  assertActive(): void
  writePng(png: Blob): Promise<void>
  readPng(): Promise<Blob | undefined>
}

// Restrict the decoder to work image formats. Even a valid filename or MIME
// alone must never admit a document, vector or other file into this channel.
function signature(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "png"
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "jpeg"
  if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") return "webp"
  if (/^GIF8[79]a$/.test(bytes.toString("latin1", 0, 6))) return "gif"
  return null
}

function suggestedName(name: string, extension: string) {
  const stem = name.split(/[/\\]/).pop()!.replace(/\.(png|jpe?g|gif|webp)$/i, "")
    .replace(/[<>:"|?*\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, "_").trim()
    .replace(/^\.+/, "").slice(0, 72).replace(/[. ]+$/, "")
  return (stem && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem) ? stem : "图片") + "." + extension
}

// The OS may re-encode PNGs and discard invisible RGB. Compare the displayed
// pixels in premultiplied sRGB, keeping only their digest between operations.
async function pixelDigest(png: Buffer) {
  const sharp = await loadSharp()
  const { data, info } = await sharp(png, { failOn: "warning", limitInputPixels: MAX_WORK_IMAGE_PIXELS })
    .toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const digest = createHash("sha256").update(`${info.width}x${info.height}:`)
  // Yield between chunks so a large transparent image cannot block the UI.
  const chunk = 1024 * 1024
  for (let start = 0; start < data.length; start += chunk) {
    if (start) await setImmediate()
    const end = Math.min(start + chunk, data.length)
    for (let i = start; i < end; i += 4) {
      const alpha = data[i + 3]
      if (alpha === 255) continue
      for (let c = i; c < i + 3; c++) data[c] = Math.round(data[c] * alpha / 255)
    }
    digest.update(data.subarray(start, end))
  }
  return digest.digest("hex")
}

export class PreviewImageActions {
  private busy = false
  private checking?: Promise<void>
  private pasteSequence = 0
  private copied?: { owner: string; copyId: string; digest: string }

  async matches(copyId: unknown, host: PreviewImageHost): Promise<boolean> {
    const copy = this.copied
    if (!copy || copy.copyId !== copyId || copy.owner !== host.owner || this.busy) return false
    // The editor revokes its earlier paste when a new command arrives. Run
    // at most one decoder and let the latest command read a fresh snapshot.
    const sequence = ++this.pasteSequence
    if (this.checking) await this.checking
    const current = () => sequence === this.pasteSequence && !this.busy && copy === this.copied
    if (!current()) return false
    const check = Promise.withResolvers<void>()
    this.checking = check.promise
    try {
      host.assertActive()
      const blob = await host.readPng()
      host.assertActive()
      // A compressed original can expand past the upload byte limit when
      // cropped to full-resolution PNG. Bound both the blob and its pixels.
      if (!blob || !blob.size || blob.size > MAX_WORK_IMAGE_PIXELS * 5 || !current()) return false
      const png = Buffer.from(await blob.arrayBuffer())
      if (signature(png) !== "png") return false
      const digest = await pixelDigest(png)
      host.assertActive()
      return current() && copy.digest === digest
    } catch {
      return false
    } finally {
      this.checking = undefined
      check.resolve()
    }
  }

  async run(input: unknown, host: PreviewImageHost): Promise<PreviewImageResult> {
    if (this.busy) return "failed"
    this.busy = true
    try {
      host.assertActive()
      const parsed = inputSchema.safeParse(input)
      if (!parsed.success) return "failed"
      const { action, name, mime, crop, copyId } = parsed.data
      if (action === "save" && (crop || copyId)) return "failed"
      const bytes = Buffer.from(parsed.data.bytes)
      const format = signature(bytes)
      if (!format || mime !== "image/" + format) return "failed"
      const sharp = await loadSharp()
      const image = sharp(bytes, { failOn: "warning", limitInputPixels: MAX_WORK_IMAGE_PIXELS })
      const meta = await image.metadata()
      const pages = meta.pages ?? 1
      if (meta.format !== format || !meta.width || !meta.height || meta.width * meta.height * pages > MAX_WORK_IMAGE_PIXELS) return "failed"

      if (action === "copy") {
        // Electron accepts PNG. Preserve the displayed orientation, and copy
        // only the first frame of an animated image.
        const frame = image.autoOrient()
        if (crop) {
          const { width, height } = meta.autoOrient
          if (crop.left + crop.width > width || crop.top + crop.height > height) return "failed"
          frame.extract(crop)
        }
        const png = await frame.png().toBuffer()
        const copied = copyId ? { owner: host.owner, copyId, digest: await pixelDigest(png) } : undefined
        host.assertActive()
        await host.writePng(new Blob([Uint8Array.from(png)], { type: "image/png" }))
        this.copied = undefined
        host.assertActive()
        this.copied = copied
        return "copied"
      }

      // A header can survive a truncated payload. Force a decode of all frames
      // before asking for a destination, then write the original bytes intact.
      const frames = pages > 1 ? sharp(bytes, { animated: true, failOn: "warning", limitInputPixels: MAX_WORK_IMAGE_PIXELS }) : image
      await frames.resize(1, 1, { fit: "fill" }).raw().toBuffer()
      host.assertActive()
      const extension = format === "jpeg" ? "jpg" : format
      const result = await host.files.savePreviewImage(host.owner, {
        filename: suggestedName(name, extension), extension, bytes,
      }, host.assertActive)
      return result.status
    } catch {
      // Native errors may contain private paths. No renderer-visible diagnostics.
      return "failed"
    } finally {
      this.busy = false
    }
  }
}
