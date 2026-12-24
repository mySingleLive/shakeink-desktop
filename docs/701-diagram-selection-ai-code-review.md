# 701 代码独立评审

日期：2026-12-24。评审者：独立子代理（verifier，只读，未修改任何文件；按约束未运行全量测试）。评审对象：本条改动的源文件与测试文件。结论：**有条件通过**——逐条核对 R1–R7 与方案 §3，实现与之一致；`npx tsc --noEmit` 退出码 0、无诊断；未发现必须修正项。条件是浏览器用例实测通过，以及 S1 的产品取向。

本文件由主代理根据评审报告落盘；「处理」一列是主代理的修改，评审者未参与。

## 1. 范围

- 新增：`src/components/editor/live/diagram-range.ts`、`tests/unit/markdown-live-diagram-range.test.ts`、`tests/browser/markdown-live-diagram-ai.test.ts`。
- 修改：`src/components/editor/live/diagram.ts`、`decorations.ts`、`live.css`、`LiveSelectionAi.tsx`、`src/components/editor/MarkdownEditor.tsx`、`src/components/content/selection-ai/use-selection-ai.ts`、`useSelectionAiLayer.tsx`、`text-replacement.ts`、`src/lib/services/selection-ai.ts`、`tests/unit/markdown-live-ai.test.ts`、`tests/integration/text-selection-ai.test.ts`。

## 2. 建议与处理

| 编号 | 评审意见 | 处理 |
| --- | --- | --- |
| S1 | 替换后块展开为源码 + 预览：`write()` 把光标放在正文末尾（块内），用户点的是卡片，替换后看到的却是源码（读码推断，未运行验证） | 已处理：替换与撤销之后（实时预览里）光标移到块外（`leaveBlock`），图表保持为卡片。DSA-B04 增加「没有预览」的断言，DSA-B20 改为「回到卡片」 |
| S2 | 相邻块连带展开：`block.from - 1` 落在上一行行尾，上一行若属另一张图 / 表格 / 代码块会展开 | 已处理：新增 `caretOutside`（空行 → 不会展开别的块的一侧 → 块前）与 `caretUnfolds`（光标停在别的已渲染块里也移开）。DSA-B44、DR-U09 / DR-U10 |
| S3 | 键位防抖竞态：按键后 300ms 的文本发布在点卡片之后仍会触发，把刚选中的图表关掉 | 已处理：锚点被接收后清掉待发定时器。DSA-B45 |
| S4 | 「与原文相同」用未归一的 quote 比较：正文首尾带空行的块，模型原样返回时会被写回 | 已处理：与 `task.quote.trim()` 比较 |
| S5 | `snapshot()` 找不到块时把旧快照按新文档版本缓存，之后不再重试 | 已处理：只有从当前文档版本读到的快照才按该版本缓存，读不到时保留旧快照与旧版本号，下次读取重试 |

## 3. 评审者已核对无误的点（摘要）

- `diagramBlock` 与原 `FencedCode` 分支逐字等价；`repairable` 抽取后渲染语义不变；`diagramSyntax` 共用渲染队列与修复链，加载失败放行。
- 预检：渲染期派生 `CHECKING`、按「任务对象 + 输出」判定、`live` 标志取消、`replace()` 读同一结论；重试 / 继续会作废并重查。
- 处理中不回调 `onRelease`；`drop` 在 busy 时不关层；层返回的 `close` 是 `ai.close`，不经包装，无递归。
- `escapeLayer` 仅 table / cells 回表格卡，diagram 走文本路径并由 `reselect()` 归还焦点。
- 文本 / 表格 / 单元格、章节宿主、评论、Esc 层栈、撤销路径未变；`replaceBlocked` 在 running / queued 仍为 null；未实现 `validateReplacement` 的宿主不受预检影响。
- 服务端 `SHAPE_GUIDES.diagram` 与六条 `DIAGRAM_INSTRUCTIONS` 与方案逐字一致；`CONTINUE_GUIDES` 改 Partial 后取 `?? ""`；未知 shape 仍 400。
- 无日志 / Key、无新增外部请求，Mermaid 仍本地打包；监听与 `ResizeObserver` 在 drop / gone / reborn / 卸载均断开；`WeakMap` 按 view 注销。
- 实现阶段偏离（I-1–I-4）已在用例审核记录 §8 记录；唯一未记录的是 `gone` 里多了一道围栏正则（属加强），已在本轮补记。

## 4. 评审者未核对或无法确认的部分

1. 未运行任何测试（按约束），未改动任何文件；浏览器与 Electron 结果以主代理的全量回归为准。
2. 控件复用 / 滚出销毁、按下期间 `revealField` 冻结的实际时序，依据方案 §1.9 与用例审核记录 §8 的探针记录，未复测。
3. 分屏下 `snapshot()` 用 CodeMirror 位置配 `editableText()`（Monaco 文本），两者短暂不同步时 quote 会偏移且自洽、`selectionStillMatches` 检不出；判定为低风险，未实测。
4. `mermaid.parse` 是否留临时节点、报错文案是否命中修复链入口，依赖 DSA-B34 / B08 实测。

## 5. 处理后的验证（主代理）

- 类型检查通过。
- 单元：块几何与光标落点 10/10；替换校验与请求体 17/17；`selection-ai` 30/30。
- 集成：`text-selection-ai` 17/17。
- 浏览器：701 用例 96/96（真实 Chromium + 真实 Mermaid + 真实 CSS）。
- `npm test` 中由本条引起的 2 个失败（复用清单里 `MarkdownEditor.tsx` 的哈希）已修复并复跑通过。
