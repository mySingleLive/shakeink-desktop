# 左上角左边界对齐与图标规格统一 · UI 设计稿

**当前状态：待用户审核（v1）。** 调研文档：[docs/646-sidebar-header-alignment-research.md](../../docs/646-sidebar-header-alignment-research.md)。产品代码尚未改动；技术方案、测试用例、TDD 实现与真机验证均在批准之后按 AGENTS.md 顺序推进。

## 阅读顺序

1. 调研文档：现状像素实测、源码核对、已批准 v8 条款、约束与风险、设计方向、待确认问题。
2. 本页设计稿：[index.html](index.html)（离线单文件，直接双击打开，无 HTTP 服务、无外部资源）。

## 设计稿内容

| 区域 | 内容 |
| --- | --- |
| 四张对照卡 | **现状**（按源码 CSS 还原）+ **方案 A 分段选中框（推荐）** / **方案 B 底线指示** / **方案 C 胶囊轨道** |
| 基准线 | 蓝色虚线标出各行左边界；A/B/C 四类内容全部落在 16px |
| 规格对照表 | 左基准线、系统窗口按钮、窗控按钮、品牌行、新对话、Tabs 组、头部总高、树区左缘 |
| 设计说明 | 取值依据、契约约束（caption 对齐测试）、Windows 行为、缩放风险、偏离 v8 条款的提示 |
| 入口名称 | 现状卡保留「新对话」（真实现状）；方案 A/B/C 为「新建对话」（用户 2026-12-16 指示，覆盖 v8 条款） |
| 待确认 | Q1–Q5（设计稿已按推荐项绘制） |

顶部审核控制条（**不属于产品**）可切换：主题（宣纸 / 玄墨）、平台（macOS / Windows）、侧栏宽（200 / 260 / 320）、选中项、**logo 尺寸（24 / 28 / 32，默认 28；Logo 盒以中心轴 x=24 居中，左缘不参与左对齐）**、**Tabs 内缩（16 / 12 / 10，默认 10；左缘不参与左对齐）**、**Tabs 间距（12 / 16 / 20，默认 16）**、树区左缘（保持 12px / 同步基准线）、基准线显示、悬停预览。粉色虚线为中心轴线（x=24），蓝色虚线为各行左边界。

## 自检

```bash
node design/sidebar-header-alignment/build-preview.mjs     # 由 index.src.html + public/brand/seal-mark-*.svg 生成 index.html
node design/sidebar-header-alignment/capture-preview.mjs   # 无头 Chromium 采集预览图并写 preview-checks.json
```

最近一次结果：页面错误 0、外部请求 0；方案 A/B/C 的「系统窗口按钮可见左缘 / Logo 墨迹左缘 / 新对话图标左缘 / Tabs 组左缘」实测均为 16px；窗控按钮盒左缘 88（与现状同位置）；头部高度 现状 212px → A/B 180px、C 186px；200px 侧栏下 A 的单个 Tab 宽 31.8px（12px 双字 24px + 内边距 4px，不横滚、不裁字）。

预览图：`preview-ink.png`（玄墨 200px）、`preview-paper.png`（宣纸 200px）、`preview-ink-260.png`（260px）、`preview-win32.png`（Windows）、`preview-ink-260-sync-hover.png`（260px + 树区同步 + 悬停预览 + 选中「设定」）。

该自检只验证设计产物本身，不代表产品实现、Electron 真实渲染或验收。

## 后续流程（按 AGENTS.md）

审核通过后：技术方案 + 独立子代理审核 → 测试用例 + 独立子代理审核 → TDD 实现 + 子代理 code review → 全量用例 + 真实 Electron（macOS / Windows）验证 → 总结；同步更新 `docs/implementation-boundaries.md`（登记本次对左侧导航 v8 头部条款的覆盖）与 `docs/requirements-traceability.json`。
