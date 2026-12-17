# 技术方案独立审核（v1 → v2）

> 任务编号 647。审核人：**独立子代理（verifier，只读，未修改任何文件）**；审核对象：`docs/647-ai-markdown-rich-plan.md` v1。
> 结论：**有条件通过**（verdict: fail —— 需修订后方可进入用例与 TDD）。主代理已按全部阻塞项修订为 v2，处置见下。
> 审核人声明：除用 node 实测 marked 18 词法器外，未运行全量测试、浏览器测试或真实 Electron，因此不对真实渲染与 Windows 行为作通过判断。

## 1 阻塞项与处置

| # | 问题（审核人） | 证据 | 处置（v2） |
| --- | --- | --- | --- |
| B1 | `upsertSetting` 的 `content` 是 JSON 对象而非 Markdown 文本，方案要求改错位置；`updateForeshadow` 的 `content`/`note` 没有 `.describe` | `src/lib/ai/tools.ts:786-800`（`content` 为 `z.record(z.string(), z.unknown())`，描述「设定内容 JSON，结构见工具描述」）；纯文本 Markdown 在 `{ "text": "正文" }` 内（`tools.ts:788-790`、`prisma/seed-templates.ts:660`）；`updateForeshadow` 无 describe（`tools.ts:2403,2406`）；世界字段在 `tools.ts:723,750` | 已改：§3.7 明确**不改 `content` 字段描述**，改在工具描述里按类型标注可写 Markdown 的子字段；`updateForeshadow` 补 `.describe`；`createWorld`/`updateWorld` 标注为 schema 的 `description` 字段 |
| B2 | compact 提示词未同步修改现行「不用固定小标题」句，会与新段落自相矛盾；未提 token 预算 | `src/lib/prompts/chat-system-compact.ts:26` 第 11 条；头部注释目标 ≤ 2200 token（`estimateTokens`）；完整提示另有一点六 4「不要再输出重复的 Markdown 清单」 | 已改：§3.7 写出 compact 第 11 条的具体改文 + 元素与语法约束 2~3 行 + 复核 ≤ 2200；并补「结构化元素用于表达内容本身，不用于复述清单」的边界句 |
| B3 | `AssistantMarkdown` 有两个调用点，方案未明确两处都传 `streaming` | `ChatPanel.tsx:585`（普通分支）与 `:588`（`ordered` parts 分支）；消息级 `streaming` 来自 `ChatPanel.tsx:2004` | 已改：§3.5 明确两处都传 `streaming`，并要求用例覆盖两条分支（缺传会让 ordered 分支流式期间提前绘制，违反 Q3/Q4） |
| B4 | `role="img"` 放在含按钮的卡片上会隐藏按钮；错误提示 DOM 与设计稿不一致 | 方案 §3.4 JSX；设计稿错误提示是卡片内、画布外的 `role="status"` 节点（`design/ai-markdown-rich/index.src.html:166-173`）；按钮 `:focus-visible` 规则（`index.src.html:42`） | 已改：§3.2 划分 DOM 职责（画布内 = SVG / 源码 / 等待；卡片内画布外 = `role="status"` 错误提示）；§3.4 把 `role="img"` / `aria-label` 只加在显示 SVG 的画布上；用例补键盘聚焦与错误可读性断言 |
| B5 | 状态机未覆盖 `renderDiagram` 返回 `null`、缓存 `{error}`、settled 初始态；与设计稿完成态冲突 | `diagram.ts:153-160`（无画布时返回 `null`）、`:186`（错误会写入缓存）；设计场景一完成态直接是图表卡片，只有场景二流式显示源码（`index.src.html:118-155`） | 已改：§3.2 状态机补 `null`（作废：不改 DOM、不发 error、不悬挂 drawing）、缓存 `{svg}` / `{error}` 两条、settled 无缓存用「正在绘制××…」占位避免历史消息闪现源码；并要求调用 `renderDiagram` 前先写 `__chatDiagram` |
| B6 | 第 5 节称用现有 playwright 夹具，但现有夹具不能直接挂载真实 `ChatPanel` | `tests/helpers/markdown-live-fixture.ts` 的 `HARNESS` 只挂 `MarkdownEditor`、默认 `ready` 等 `.cm-editor`；真实 `ChatPanel` 用例见 `tests/browser/chat-message-tone.test.ts:20,37,49-66`；流式只读图表用例 WB-172 挂的是 `StoryActivityPanel`（`markdown-live-diagram.test.ts:221`） | 已改：§5 明确两类夹具（组件级 `f.render(<ChatDiagram/>)` + 自定义 `ready`；真实 `ChatPanel` 参照 `chat-message-tone.test.ts` 重置 store、配置会话 / turn 路由、注入 `parts` 消息与 SSE） |
| B7 | 真机验收只写 macOS，未覆盖 Windows | `docs/implementation-boundaries.md:120` 要求 macOS / Windows 各自原生验收 | 已改：§5 明确 Windows 本机不可用、**标记为未验证**，不得以 macOS 结果替代 |

## 2 建议项与处置

| # | 建议（审核人） | 处置 |
| --- | --- | --- |
| S1 | `wanted()` 并非纯加性：应改述为「只扩展跳过条件」并补共存用例 | 已采纳：§3.3 改述；用例 TC-B-14 覆盖同源码在编辑器与对话共存 |
| S2 | 语言匹配与编辑器不完全一致（首词匹配会让 `mermaid extra` / `Mermaid` 在两处行为不同） | 已采纳：§3.1 改为精确匹配 `lang === "mermaid"`，与 `decorations.ts:403` 一致；用例 TC-U-05 |
| S3 | `turnFormatReminder` 与新段落可能竞争；需说明结构表达与「重复清单」的边界 | 已采纳：§3.7 增边界句；用例 TC-U-08 断言协议条款未被破坏 |
| S4 | 模板字面量转义；旧库（无 `desktop.template-library.v1` 元数据）会标 `customized` 不自动升级；`CHAT_SYSTEM_VERSION` 无引用 | 已采纳：§3.7 工程注意三条 + R12；验收如实记录旧库限制 |
| S5 | 历史多图可能大量源码闪烁与排队延迟 | 部分采纳：settled 态改用等待占位（不闪源码）；**不引入 IntersectionObserver**（与编辑器一致），列为后续项；用例 TC-B-13 覆盖多图 |
| S6 | 设计稿类名与取值（`.chat-diagram` margin、`.chat-diagram-src` / `.chat-diagram-error`、按钮规格）；卡片按钮可能与消息「复制回复」按钮重叠 | 已采纳：§3.6 全部对齐设计稿类名与取值；R10 + 用例 TC-C-05 验证重叠 |
| S7 | 对话 HTML 无 sanitize，提示词禁令只是软约束 | 已采纳：R9 列为已知风险，验收区分「图表无网络请求」与「整条消息无外链」 |
| S8 | `ChatDiagram` 静态引入 `diagram.ts` 会把 `@codemirror/view` 带入对话 chunk | 已采纳：R11 要求实测 chunk 体积，超标再抽共享核心（后续项） |

## 3 审核人核对无误的关键点

- `renderMarkdownBlocks` 确为 `string[]`，全仓只有 `ChatPanel.tsx:60` 导入、`:189` 调用，`tests/` 与 `scripts/` 无直接依赖；`renderMarkdown` 独立（`src/lib/markdown.ts:23`）。
- marked `^18.0.7`：顶层 ```` ```mermaid ```` → `{ type: "code", lang: "mermaid", text }`；未闭合围栏同样是 `code` token（`text` 到文末）；列表 / 引用内围栏的顶层 token 是 `list` / `blockquote`。
- `diagram.ts`：`wanted`（:104）只查 `.cm-md-diagram-canvas`；`renderDiagram`（:153-183）串行队列、缓存 200、`LOAD_FAILED`（:102）、无画布返回 `null`（:160）；`cached`（:186）；`svgNodes`（:192）；`STREAM_QUIET_MS = 400`（:215）；`observeTheme`（:257-267）只重绘 `.cm-md-diagram-canvas`。
- `ChatPanel`：`AssistantMarkdown`（:179-200）、`AssistantBlock`（:192-199）负责 `linkifyHtml` / `caret` / `data-text-preview`；两个调用点 :585 / :588；消息级 `streaming` 在 :2004。
- 设计稿行为：场景一只读卡片无编辑按钮（`index.src.html:118-139`）；流式与异常场景无按钮（:146-173）；错误提示 `role="status"`；按钮显隐（:41-43）；源码切换脚本（:368-374）。
- 提示词现状：`chat-system.ts:28` 含原句；`chat-system-compact.ts:26` 第 11 条；`turnFormatReminder` 在 `src/lib/ai/chat.ts:114-119`；协议引用在 `improve-draw.ts:4,156`、`card-select-actions.ts:4,127`、`draw-redraw.ts:4`。
- 模板与工具现状：`SeedPromptTemplate` 无 `description` 属性（`prisma/seed-templates.ts:6-11`）；世界观 JSON 字段在 :539/:567、设定纯文本在 :636/:660；模板数量 / 变量断言在 `tests/unit/plot-template-library.test.ts:23-24,83` 与 `tests/integration/text-selection-ai.test.ts:304-305`。
- `installTextPreviewSelection` 把 `button` 列为交互控件并从 `data-text-preview` 文本选择处理中排除（`src/lib/desktop/text-selection.ts:8-12`）。

## 4 修订记录

- v1 → v2：按 B1–B7 与 S1–S8 修订 §3.1 / §3.2 / §3.3 / §3.4 / §3.5 / §3.6 / §3.7 / §4 / §5 / §6 / §7；新增 R9–R12；未改动批准配置（Q1–Q8）与范围。
