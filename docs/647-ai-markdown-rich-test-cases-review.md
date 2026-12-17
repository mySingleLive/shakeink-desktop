# 测试用例独立审核（v1 → v2）

> 任务编号 647。审核人：**独立子代理（verifier，只读，未修改任何文件）**；审核对象：`docs/647-ai-markdown-rich-test-cases.md` v1。
> 结论：**不通过**（需修订后复审）。主代理已按全部阻塞项修订为 v2，处置见下。
> 审核人声明：`ChatDiagram.tsx` / `chat-diagram.ts` 尚未实现，涉及未实现产品行为的部分只能按方案核对，**未验证**实现结果；未运行任何测试套件；真实 Electron 未验证。

## 1 阻塞项与处置

| # | 问题（审核人） | 证据 | 处置（v2） |
| --- | --- | --- | --- |
| M1 | 真实 `ChatPanel` 流式 / 双分支用例测错分支或测不到流式 | `ChatPanel.tsx:521` `ordered` 判定、`:585` / `:588` 两处调用、`:2004` `streaming`；`use-agent-chat.ts:162-190`（`parseChatParts`，不设 `streaming`）；`chat-stream.ts:19-22,70-73`（`text-delta` 写 `parts` → 实际走 `ordered`）；既有夹具一次性返回完整 SSE（`chat-empty-state.test.ts:67-71`、`user-message-actions.test.ts:92-94`），可控流先例在 `chapter-reader.test.ts:44`、`selection-ai.test.ts:40` | 已改：TC-C-01 改为「无 `parts` 的历史普通分支消息」（删除普通分支流式光标断言）；TC-C-02 改为可控 `ReadableStream` SSE（半截未闭合 → >400ms 断言源码 → 补齐 → finish → 出图），明确其守护 `:588`；TC-C-03 静态 `parts` 加载态；新增「图表块不走 `linkifyHtml`」「caret 只落最后一块」断言；并写明 `:585` 的 `streaming` 在当前链路不可达，以代码审查核对、验收如实说明 |
| M2 | 设计稿强制行为断言缺失（回退态 `is-src` 且无按钮、错误提示位置、按钮默认隐藏、源码排版） | `design/ai-markdown-rich/index.src.html:39,41-42,45-48,152-153,166-173`；方案 `:101-103,118-121` | 已改：TC-B-02/03/04/05/06/07/13 补 `is-src`、无按钮、无 `role="img"` / `aria-label`、错误节点「卡片后代且非画布后代、恰好 1 条」、按钮初始 `opacity: 0` → hover → `:focus-visible`、Enter / Space 切换、按钮文本回退；新增 TC-B-16 源码态排版断言 |
| M3 | 等待态、400ms 下界、清理 / 陈旧结果、`null` 观察方式缺失；`data-state` 不可观测 | 方案 `:47-52,57,60-74`；`diagram.ts:104,153-183,160,215`；WB-172 计时先例 `markdown-live-diagram.test.ts:221-239`；设计稿静态样例只有 `data-mode`（`index.src.html:371`） | 已改：TC-B-01 断言等待文案；TC-B-04 用 MutationObserver 计时断言 `>= 400` + 连续推送只渲染一次；TC-B-08 改为「页面 helper 调 `paintChatDiagram` 记录 `onState` 序列」；新增 TC-B-09 清理 / 陈旧结果；**方案 §3.2 补 `data-state` 的正式定义**（样式钩子与测试观测） |
| M4 | 夹具约定、挂载 / `ready` 写法与 ChatPanel 夹具选择需要写实 | `markdown-live-fixture.ts:65-72,120,137-138,52-59,156-158`；组件级先例 `markdown-live-diagram.test.ts:11-21,221`；ChatPanel 先例 `chat-message-tone.test.ts:30,37,45,71`、`chat-empty-state.test.ts:50,67-71,105-108`、`user-message-actions.test.ts:48,92-94` | 已改：§0 写明 bundle 内 `f.mountChatDiagram` + `mount` / `ready` 写法、计数器暴露方式、`scenario` 自动断言、每用例计数从 0 开始，并给出 TC-C 逐用例夹具表（含 `TextContextMenuHost` 夹具） |
| M5 | 提示词 / 回归期望不可判定（TC-U-07 / U-08 / U-09 / U-02 / U-06） | `src/lib/markdown.ts:23-44`；`chat-system.ts:28`；`chat-system-compact.ts:5-9`；`seed-templates.ts:3-4,441-451`；`context-budget.ts:74`（实测 compact 当前 1133 token） | 已改：TC-U-07 改为具体断言（`renderMarkdown` 仍输出 `<pre><code class="language-mermaid">` + 固定快照）；TC-U-08 列出协议子串、种子同源与变量断言并引用 CC05；TC-U-09 写明 `estimateTokens(...) <= 2200` 与 8 项必留条款子串 + 字面量 ```` ```mermaid ````；TC-U-02 指定 `hljs language-js` / `plaintext`；TC-U-06 改为连续两次 `deepEqual` + 非图表块逐字一致 |
| M6 | TC-U-12 断言模糊、指代歧义，且漏验 Q7（LEVEL_SYSTEM / FACTION） | `tools.ts:716-724,742-751,786-805,2382,2385,2403,2406`；`tool-input-repair.test.ts:30-31`；方案 `:138-142` | 已改：TC-U-12 改为逐工具 / 逐字段断言表（含 `upsertSetting.content` 保持 JSON 描述）；**方案 §3.7 补 FACTION 的 `description` / `relations` 为「不写图表」**（同为纯文本字段，Q7） |
| M7 | R11（chunk 体积）与 R12（旧模板库）完全缺失 | 方案 `:149,171-172`；`template-library.ts:45-59`；先例 `text-selection-ai.test.ts:296-305` | 已改：新增 §5 验收记录项 TC-A-01（chunk 体积数字）、TC-A-02（旧库 `customized` 不升级 / 有元数据未自定义则升级）、TC-A-03（R9 软约束表述） |
| M8 | TC-B-07 加载失败模拟与重试步骤需精确 | `diagram.ts:30-33,102,153-183,162-165,176`；先例 WB-177 `markdown-live-diagram.test.ts:324-332` | 已改：§0 写明 `() => Promise.reject(new Error("chunk load failed"))`、恢复后重绘、`diagramLoadCount() === 2`；TC-B-06 补「语法错误命中缓存立即显示」，TC-B-07 明确「失败不缓存」 |

## 2 建议项与处置

| # | 建议 | 处置 |
| --- | --- | --- |
| S1 | 主题切换 / 共存断言细化 | 已采纳：TC-B-10（重绘计数、观察器不重绘对话画布、切回命中缓存、`__diagram` 与 `__chatDiagram` 互不覆盖）、TC-B-15（同页 live + 对话） |
| S2 | 缓存命中细节 | 已采纳：TC-B-02（MutationObserver 断言从未出现源码 + render 不增加）、TC-B-06（错误缓存立即显示） |
| S3 | 安全用例具体化 | 已采纳：TC-B-12 复用既有恶意源码与断言项 |
| S4 | 多图计数 | 已采纳：TC-B-14（render 增量 = N） |
| S5 | 围栏边界 | 已采纳：TC-U-13（四反引号 / 空围栏 / 多块 / 顺序）、TC-U-14（缓存淘汰） |
| S6 | 模板断言精确子串 | 已采纳：TC-U-08 / U-09 / U-10 指定字面量 ```` ```mermaid ````、「最多 2 张」、图种与语法约束关键词 |
| S7 | 复制与选区 | 已采纳：TC-C-05（`data-text-preview`、右键菜单夹具、按钮不参与选择、「复制回复」复制原始 Markdown） |
| S8 | R9 验收表述 | 已采纳：TC-A-03 |
| S9 | TC-C-05 重叠 | 已采纳：TC-C-06（`elementFromPoint` + `z-index` > 10 + 复制按钮渲染条件） |
| S10 | Q7 / Q8 回归 | 已采纳：TC-R-04、TC-R-05 |
| S11 | 真机证据要素 | 已采纳：TC-E-01（断网启动、两种主题、三类截图、无外部请求、macOS 版本与路径） |

## 3 审核人核对无误的关键点

- `renderMarkdownBlocks` 唯一调用点 `ChatPanel.tsx:60,189`，`tests/`、`scripts/` 无其他调用；marked 18 实测：闭合 / 未闭合 ```` ```mermaid ```` 均为 `{type:"code", lang:"mermaid", text}`，列表内为 `list`、引用内为 `blockquote`，`Mermaid` / `mermaid extra` 不命中精确匹配。
- 计数器与替身导出在 `diagram.ts:23-30`，用法与 `markdown-live-diagram.test.ts:13,18` 一致；`scenario` 每用例新建 page，计数从 0 开始。
- `STREAM_QUIET_MS = 400`（`diagram.ts:215`）；加载失败在写缓存前返回（:162-165），语法错误写入缓存（:176）；错误文案「图表组件加载失败」（:102）与「图表源码第 N 行有语法错误」（`diagram-text.ts:27-32`）。
- 共享夹具支持自定义 `mount` / `ready`（`markdown-live-fixture.ts:120,136-138`），组件级先例 `markdown-live-diagram.test.ts:19-20,221`；`scenario` 结尾自动断言 pageerror / 外部请求 / `f.external`。
- 真实 `ChatPanel` 可注入含顶层 mermaid 的助手消息与带 `parts` 的 ordered 消息（`use-agent-chat.ts:162-190`、`chat-parts.ts:76-102`、`ChatPanel.tsx:521`）；流式必须用可控 SSE。
- `role="status"`、`is-src`、`aria-label`（`kindName`）、`:focus-visible`、`estimateTokens`（`context-budget.ts:74`）均可观测；`data-state` 原本未定义 → 本次已在方案中正式定义。
- 提示词 / 模板 / 工具落点与行号：`chat-system.ts:28`、`chat-system-compact.ts:10`、`seed-templates.ts:3-4,441-451,539,567,636,660`、`tools.ts:723,750,798-800,2382,2385,2403,2406`；`estimateTokens(compact)` 实测 1133 ≤ 2200。
- 设计稿与方案核心一致：只读卡片、查看源码 / 查看图表、按钮 hover / `:focus-visible`、回退态 `is-src`、错误提示 `role="status"` 在卡片内画布外、文案与 `index.src.html:34-48,118-173,260,368-375` 对齐。

## 4 修订记录

- v1 → v2：按 M1–M8 与 S1–S11 修订 §0 夹具约定、§1 单测（新增 TC-U-13 / U-14、TC-U-12 断言表）、§2 组件级（新增 TC-B-09 / B-15 / B-16，扩充 B-01–B-08 断言）、§3 ChatPanel（重写 TC-C-01–C-06 并加 ordered 分支说明）、§4 回归（新增 TC-R-04 / R-05）、§5 验收记录项（TC-A-01–A-03）；同时方案 §3.2 补 `data-state` 定义、§3.7 补 FACTION 标注。
