import type { CropRect } from "@/components/content/types"

/** Resolve the saved framing in source pixels, independent of the user's temporary viewport. */
export function previewCrop(
  width: number, height: number, kind: "avatar" | "portrait" | "cover" | "image" | undefined, crop?: CropRect | null,
) {
  const aspect = kind === "avatar" ? 1 : kind === "portrait" ? 2 / 3 : width / height
  if (!crop) {
    const w = Math.max(1, Math.min(width, Math.round(height * aspect)))
    const h = Math.max(1, Math.min(height, Math.round(width / aspect)))
    return { left: Math.floor((width - w) / 2), top: Math.floor((height - h) / 2), width: w, height: h }
  }
  const { x, y, w, h } = crop
  if (![x,y,w,h].every(Number.isFinite) || x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > 1.000001 || y + h > 1.000001) {
    throw new Error("图片裁剪区域无效")
  }
  const left = Math.min(width - 1, Math.round(x * width))
  const top = Math.min(height - 1, Math.round(y * height))
  return {
    left, top,
    width: Math.max(1, Math.min(width - left, Math.round(w * width))),
    height: Math.max(1, Math.min(height - top, Math.round(h * height))),
  }
}
