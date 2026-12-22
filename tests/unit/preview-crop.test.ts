import assert from "node:assert/strict"
import test from "node:test"
import { previewCrop } from "@/lib/preview-crop"

test("680 同一张源图用于头像、立绘或通用预览时按各自画幅解析，保存裁剪优先", () => {
  assert.deepEqual(previewCrop(1200, 900, "avatar"), { left: 150, top: 0, width: 900, height: 900 })
  assert.deepEqual(previewCrop(1200, 900, "portrait"), { left: 300, top: 0, width: 600, height: 900 })
  assert.deepEqual(previewCrop(240, 960, "portrait"), { left: 0, top: 300, width: 240, height: 360 })
  assert.deepEqual(previewCrop(301, 975, "cover"), { left: 0, top: 0, width: 301, height: 975 })
  const crop = { x: .125, y: .25, w: .25, h: .5 }
  assert.deepEqual(previewCrop(1200, 900, "portrait", crop), { left: 150, top: 225, width: 300, height: 450 })
})

test("680 拒绝越界或非有限坐标，像素舍入始终在源图之内", () => {
  const full = { x: 0, y: 0, w: 1, h: 1 }
  for (const patch of [{x:-.1},{w:0},{y:NaN},{w:Infinity},{h:1.01},{x:.001}]) {
    assert.throws(() => previewCrop(11, 17, "image", { ...full, ...patch }), /裁剪区域无效/)
  }
  assert.deepEqual(previewCrop(5, 7, "image", { x: .98, y: .96, w: .02, h: .04 }),
    { left: 4, top: 6, width: 1, height: 1 })
})
