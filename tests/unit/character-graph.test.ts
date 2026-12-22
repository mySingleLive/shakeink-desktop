import test from "node:test"
import assert from "node:assert/strict"
import { layoutGraph, pageLabels, zoomCamera } from "../../src/components/content/character-relations/layout"

test("关系图谱按整对分页，五行以内无需翻页，重复内容仍可逐段查看", () => {
  const sets = [["同窗"], ["暗恋", "反感"], ["师父", "徒弟"], ["同窗"]].map(rows => ({ rows }))
  assert.deepEqual(pageLabels(sets.slice(0, 3)), [["同窗", "暗恋", "反感", "师父", "徒弟"]])
  assert.deepEqual(pageLabels(sets), [["同窗", "暗恋", "反感"], ["师父", "徒弟", "同窗"]])
})

for (const [width, height] of [[320, 400], [708, 583], [1600, 800]]) {
  test(`全景与分组 ${width}×${height} 保留每位人物及线上标签，相邻头像、姓名、标签互不遮挡`, () => {
    for (const count of [1, 2, 3, 4, 5, 6, 12, 24, 50, 64]) {
      const items = Array.from({ length: count }, (_, i) => ({
        name: ["远方镇守将军", "贝拉·蒙特罗斯", "守护王城和边疆的骑士团副团长", "AlexandriaNorthumberland"][i % 8] ?? "执事甲",
        rows: Array.from({ length: i % 12 === 0 ? 8 : i % 3 ? 1 : 2 }, () => ({
          label: i % 5 ? "同窗" : "不同阵营对手",
        })),
      }))
      const { points, unit, hub, r } = layoutGraph(items, width, height, count > 6, "克莱尔·维斯特")
      assert.equal(points.length, count)
      assert.ok(points.every(p => p.tag.w * 2 >= 6.1), "短标签也能同时容纳同步中、进度图标和箭头")
      assert.ok(hub.w * 2 >= 6 * 1.5, "中心姓名占用完整宽度")
      assert.ok(points[0].body.w * 2 >= 6 * 1.22, "外围姓名占用完整宽度")
      if (count >= 3) assert.ok(points[2].body.h * 2 >= 2 * r + 3, "长姓名预留换行高度")
      assert.ok(unit > 0 && unit <= 12)
      const boxes = [hub, ...points.flatMap(p => [p.body, p.tag])]
      for (const [i, box] of boxes.entries()) {
        assert.ok((Math.abs(box.x) + box.w) * unit <= width / 2 + .01)
        assert.ok((Math.abs(box.y) + box.h) * unit <= height / 2 + .01)
        for (const b of boxes.slice(0, i)) {
          assert.ok(Math.abs(b.x - box.x) >= b.w + box.w || Math.abs(b.y - box.y) >= b.h + box.h, String(count))
        }
      }
      for (const p of points) {
        assert.ok(Math.abs(p.tag.x * p.y - p.tag.y * p.x) < .001)
        const ratio = Math.hypot(p.tag.x, p.tag.y) / Math.hypot(p.x, p.y)
        assert.ok(ratio >= .499 && ratio < 1)
      }
    }
  })
}

test("滚轮缩放保持指针下的画布位置并限制比例", () => {
  const cam = { x: 24, y: -14, zoom: 1 }
  const anchor = { x: 130, y: 80 }
  const next = zoomCamera(cam, 2, anchor)
  assert.deepEqual(next, { x: -82, y: -108, zoom: 2 })
  assert.deepEqual(zoomCamera(next, 1, anchor), cam)
  assert.equal(zoomCamera(cam, 10, anchor).zoom, 3)
  assert.equal(zoomCamera(cam, 0, anchor).zoom, .4)
})
