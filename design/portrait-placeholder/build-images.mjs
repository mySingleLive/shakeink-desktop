// Package just the two sample crops for offline clipboard and file export.
// A file:// page cannot read the pixels of a neighbouring file in a canvas.
import { writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import sharp from "sharp"

const sheet = sharp(fileURLToPath(new URL("../character-panel/cast.png", import.meta.url)))
const demo = {}
for (const [kind, crop] of Object.entries({
  avatar: {width:480, height:480, left:79, top:38},
  portrait: {width:682, height:1023, left:43, top:0},
})) {
  const bytes = await sheet.clone().extract(crop).png({quality:96}).toBuffer()
  demo[kind] = "data:image/png;base64," + bytes.toString("base64")
}
await writeFile(new URL("demo-images.js", import.meta.url),
  "// Generated from the existing character design by build-images.mjs\nconst demoImages = " + JSON.stringify(demo) + "\n")
