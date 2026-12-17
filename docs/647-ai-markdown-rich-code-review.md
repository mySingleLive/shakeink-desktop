# 实现代码独立评审（code review）

> 任务编号 647。评审人：**独立子代理（verifier，只读，未修改任何文件）**；评审对象：本任务全部实现改动。
> 评审结论：**不通过（4 项阻塞）** → 主代理已逐项修复，处置见下。
> 评审人已执行的检查：`tests/unit/ai-markdown-rich-*.test.ts` 14/14、`tests/browser/ai-markdown-rich-*.test.ts` 21/21（浏览器模拟）、`tests/unit/plot-template-library.test.ts` + `creation-context.test.ts` 94/94、`tsc --noEmit` 通过；未跑全量回归（主代理另行执行），未做 Electron 真机验证。

## 1 阻塞项与处置

| # | 问题（评审人） | 证据 | 处置 |
| --- | --- | --- | --- |
| B1 | `chat.system` 的「例外：①…」条款被新「三点一」章节隔开，协议归属回归 | `src/lib/prompts/chat-system.ts:28`；与 HEAD 逐字比较确认只插在「回复由作者…」与「例外：①」之间；TC-U-08 只做子串断言 | **已修复**：把「三点一」整段移到「例外：…」之后（`## 三点五` 之前）；新增 TC-U-08b 顺序断言（`indexOf("例外：①") < indexOf("## 三点一")`）；提示词单测 6/6 通过 |
| B2 | 流式「先源码、静默 400ms」被两条路径绕过：① 缓存命中在流式判断之前直接出图；② 组件无条件传 `now`，流式期间切主题会立刻绘制 | `src/components/chat/chat-diagram.ts:59-61,69-70`、`ChatDiagram.tsx:53-57`；方案状态机 `docs/647-ai-markdown-rich-plan.md:66` | **已修复**：流式分支最先处理（始终先源码 + 400ms 定时器，缓存命中也要等），缓存只在 settled 用；移除 `now` 选项；新增 TC-B-17（流式 + 同源码已缓存）与 TC-B-18（流式 + 切主题）；组件级 18/18 通过 |
| B3 | 批准用例 TC-C-02（可控 SSE 流式 ordered 分支）与 TC-C-04（光标）缺失 | `tests/browser/ai-markdown-rich-chat.test.ts` 只有 01/03/05/06/07；方案 `:113` 要求覆盖两条分支 | **已修复**：worker 在真实 `ChatPanel` 夹具上补了真实发送 + 可控 `ReadableStream` SSE 的 TC-C-02 与 TC-C-04（未改产品代码）；主代理用最终实现复跑 7/7 通过 |
| B4 | TC-B-08 断言与「不悬挂 drawing」相反，属无效测试 | 用例 `:146-154` 断言 `f.states === ["drawing"]`，而 `chat-diagram.ts` 对 `null` 直接 return，等待文案与 `data-state="drawing"` 永久残留 | **已修复**：`null` 且本次调用仍有效时结束等待、回到源码（`src`）并清除等待文案；用例改为断言 `["drawing", "src"]`、`data-state="src"`、无等待文案、无 error、无 SVG |

## 2 建议项与处置

| # | 建议 | 处置 |
| --- | --- | --- |
| S1 | `cleanup` 无条件清 `state.timer`，可能清掉新一次绘制的定时器 | **已修复**：cleanup 只在 `state.token === token` 时递增 token 并清定时器 |
| S2 | 方案写 `useTheme()`，实现用 `<html class>` 观察器 | **已对齐**：方案 §3.2 / §3.4 改为描述 `<html class>` 观察器（与 `diagram.ts` 的 `themeName` 同一判定）；多图时每卡一个观察器的开销记为已知限制 |
| S3 | Q7 约束在 `chat.system` 与剧作家模板里不够明确 | **部分修复**：`chat.system` 的设定字段句改为「可渲染 Markdown 的设定字段…；等级体系与势力的文本字段不渲染 Markdown，不要写图表」；剧作家模板的 LEVEL_SYSTEM / FACTION 说明**未补**（记为已知缺口） |
| S4 | 安全与选区用例弱于用例文档（缺 `style` / `url()` 注入；TC-C-05 未验证选区与右键菜单） | **未补**（记为已知缺口）：现有 TC-B-12 覆盖 `img onerror` / `script` / `click` / `%%{init}%%`；`style` / `url()` 注入与选区 / 右键断言待补 |
| S5 | `.chat-diagram-btn:hover` 额外改边框色，与设计稿只改文字色不符 | **已修复**：去掉 hover 的 `border-color` 变更 |

## 3 评审人核对无误的关键点

- 描述符：顶层 `code` 且 `lang === "mermaid"` 精确匹配；列表 / 引用、大小写变体、带额外 info 的围栏仍是 html；`blockCache` 与 `renderMarkdown` 不变；唯一调用点仍是 `ChatPanel`。
- `diagram.ts` 确为加性：`wanted()` 只新增 `.chat-diagram-canvas` + `__chatDiagram.source` 分支；`cachedDiagram` / `diagramSvgNodes` 只是既有函数别名；模块级主题观察器仍只查 `.cm-md-diagram-canvas`。
- `ChatPanel`：两个调用点（`:592`、`:595`）都传 `streaming`；图表块不走 `linkifyHtml`；html 块实体芯片与光标逻辑不变。
- 卡片结构与设计一致：只读无编辑按钮；按钮只在有图或已切源码时出现；回退态去卡片 chrome 且无按钮；错误提示 `role="status"` 在卡片内画布外；`role="img"` / `aria-label` 只在显示 SVG 的画布上；`data-text-preview` 存在且按钮被文本选择排除；按钮 `z-index: 30` 高于复制回复 `z-10`（TC-C-06 验证）。
- 样式取值与设计一致（卡片 `18px 20px` / `10px` / `1px var(--border)` / `var(--card)`；回退态去边框底色内边距；源码 `pre-wrap` / `12.5px` / `1.7` / `--muted-foreground`；错误底色 `primary 9%`）；TC-B-16 计算样式通过。
- 安全与离线：新增文件无 `innerHTML` / `dangerouslySetInnerHTML` / `fetch`；SVG 只经 `renderDiagram`（strict + dompurify）→ `diagramSvgNodes`；源码与等待文案用 `textContent`；Mermaid 仍首次绘制才本地懒加载；未改 `package.json`；浏览器场景外部请求 0。
- 提示词与工具描述其余部分正确：compact 第 11 条与「一点五、表达元素」符合方案、8 项保留条款存在、`estimateTokens <= 2200`、反引号转义运行时正确；剧作家模板只改两处说明、模板数量 / 变量未变；`upsertSetting.content` 仍是「设定内容 JSON，结构见工具描述」；三点十协议与 `improve-draw.ts` / `card-select-actions.ts` / `draw-redraw.ts` 依赖的子串均存在。

## 4 修复后的复跑

| 项 | 结果 |
| --- | --- |
| `tests/unit/ai-markdown-rich-markdown.test.ts` + `ai-markdown-rich-prompts.test.ts` | 15/15 通过（含新增 TC-U-08b 顺序断言） |
| `tests/browser/ai-markdown-rich-chat-diagram.test.ts` | 18/18 通过（含新增 TC-B-17 / TC-B-18 与修正后的 TC-B-08） |
| `tests/browser/ai-markdown-rich-chat.test.ts` | 7/7 通过（含新增 TC-C-02 真实 SSE 流式、TC-C-04 光标） |

## 5 未验证项

- 全量回归由主代理另行执行；真实 Electron（macOS / Windows）未验证。
