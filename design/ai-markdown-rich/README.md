# AI 生成 Markdown 丰富元素 · UI 设计稿

**当前状态：待用户审核（v1）。** 调研文档：[docs/647-ai-markdown-rich-research.md](../../docs/647-ai-markdown-rich-research.md)。产品代码尚未改动；技术方案、测试用例、TDD 实现与真机验证均在批准之后按 AGENTS.md 顺序推进。

## 阅读顺序

1. 调研文档：现状源码核对、元素支持矩阵、缺口、约束与风险、设计方向、待确认问题。
2. 本页设计稿：[index.html](index.html)（离线单文件，直接双击打开，无 HTTP 服务、无外部资源）。

## 设计稿内容

| 区域 | 内容 |
| --- | --- |
| 场景一 · 对话回复 | AI 回复中的多层级标题 + 表格 + 四类图表卡片（流程图 / 线框图 / 思维导图 / 时间线）；图表为只读卡片，hover 出现「查看源码」 |
| 场景二 · 流式中 | 图表源码未写完时显示源码代码块，不绘制、不报错 |
| 场景三 · 异常 | 语法错误、组件加载失败：源码 + 一行提示，不弹错误卡 |
| 场景四 · 设定面板 | 世界观介绍等面板的现状（表格与图表已支持，本次不改渲染，只补提示词） |
| 场景五 · 设定样例 | 世界观内各项设定的 AI 输出样例 8 条：力量体系、社会环境、人文环境、地理环境、世界历史、概念解释 ×2、世界地图 |
| 场景六 · 文风 · 金手指 | AI 输出样例 5 条：行文风格、参考案例、金手指的触发条件 / 核心功能 / 限制 |
| 场景七 · 伏笔 | AI 输出样例 2 条：内容（谜面 / 真相 / 兑现计划）、备注（写作备忘） |
| 场景八 · 纯文本字段 | 等级体系 / 势力的文本字段现状（纯 `Textarea`，Markdown 不渲染；是否纳入本次范围见 Q7） |
| 规格对照 | 元素 × 对话回复 × 设定面板；图表卡片规格、源码切换、流式与异常策略 |
| 设计说明 | 只读卡片、查看源码、不打断阅读、安全与离线、提示词、设定面板不改渲染 |
| 待确认 | Q1–Q8（设计稿已按推荐项绘制） |

顶部审核控制条（**不属于产品**）可切换：场景、主题（宣纸 / 玄墨）、宽度（960 / 560）、**常显「查看源码」**（产品中仅 hover / 聚焦显示）、**显示 Markdown 源码**（查看 AI 实际写进各字段的原文）。

样例数据在 [samples.mjs](samples.mjs)：每条对应产品里一个真实的 Markdown 字段，标题行写明「AI 选用」的元素；图表围栏写作 ```mermaid key=<键>，页面用 marked 渲染正文、图表由构建期渲染好的 SVG 填充。示例作品「青冥界」及全部内容均为虚构示意，只用于审核，不进入产品。

## 自检

```bash
node design/ai-markdown-rich/build-preview.mjs     # 由 index.src.html + diagrams.mjs + samples.mjs 生成 index.html
node design/ai-markdown-rich/capture-preview.mjs   # 无头 Chromium 逐场景截图并写 preview-checks.json
```

构建方式：用产品自身的 `src/components/editor/live/diagram.ts`（真实 Mermaid 12 + 产品主题变量 + 产品清洗策略）在无头 Chromium 里渲染 `diagrams.mjs` 与样例中的每个图表源码（宣纸 / 玄墨各一次），与编译后的产品样式、marked 一起内联进 `index.html`。

最近一次结果：页面错误 0、外部请求 0；10 个图表键在两个主题下均渲染成功（`preview-checks.json`）；设定样例 15 条（世界观 8 / 文风·金手指 5 / 伏笔 2），其中图表 6 张、表格 9 张；「显示 Markdown 源码」开启时 15 条源码块可见。

预览图：`preview-chat-paper.png`、`preview-chat-ink.png`、`preview-chat-narrow-paper.png`、`preview-chat-source-buttons-paper.png`、`preview-stream-paper.png`、`preview-error-paper.png`、`preview-setting-paper.png`、`preview-world-paper.png`、`preview-world-source-paper.png`、`preview-writing-paper.png`、`preview-foreshadow-paper.png`、`preview-plain-paper.png`。

该自检只验证设计产物本身，不代表产品实现、Electron 真实渲染或验收。

## 后续流程（按 AGENTS.md）

审核通过后：技术方案 + 独立子代理审核 → 测试用例 + 独立子代理审核 → TDD 实现 + 子代理 code review → 全量用例 + 真实 Electron（macOS / Windows）验证 → 总结；同步更新 `docs/implementation-boundaries.md` 与 `docs/requirements-traceability.json`。
