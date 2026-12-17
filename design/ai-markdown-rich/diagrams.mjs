/**
 * 设计稿用图表源码（虚构示例内容，仅用于审核，不进入产品）。
 * 语法必须落在产品支持的 10 类图种内（src/components/editor/live/diagram-text.ts）。
 */
export const DIAGRAM_SOURCES = {
  flow: `flowchart LR
  A[报名] --> B{骨龄合格？}
  B -->|是| C[测灵根]
  B -->|否| D[落选]
  C --> E{灵根达标？}
  E -->|是| F[入门试炼]
  E -->|否| D
  F --> G[拜师]`,
  block: `block
  columns 3
  top["宗主 · 长老会"]:3
  mid["内门弟子"] mid2["真传弟子"] mid3["执事堂"]
  bottom["外门弟子 · 杂役"]:3`,
  mindmap: `mindmap
  root((青冥界))
    力量
      灵根
      境界
    势力
      三大宗门
      幽冥教
    地理
      断云山脉
      北荒`,
  timeline: `timeline
  title 青冥界纪元
  太古 : 灵脉初开
  上古 : 宗门林立
  中古 : 幽冥之乱
  今世 : 主角出身`,
}
