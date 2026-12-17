# AI 生成 Markdown 的丰富元素渲染 · 技术实现方案（v2）

> 任务编号 647。依据：用户 2026-12-17「UI设计审核通过，继续」批准的 `design/ai-markdown-rich/index.html`（Q1–Q8 推荐项，见 `docs/implementation-boundaries.md`）与调研 `docs/647-ai-markdown-rich-research.md`。
> v2 = 按独立子代理审核（`docs/647-ai-markdown-rich-plan-review.md`）修订。**本文档不代表实现或验收已完成。**

## 1 批准配置（实现必须遵守）

| # | 批准项 | 实现含义 |
| --- | --- | --- |
| Q1 | 对话内图表默认渲染 | 顶层 ```` ```mermaid ```` 围栏在对话回复中渲染为只读卡片 |
| Q2 | 提供「查看源码」切换 | 卡片右上角按钮，hover / 聚焦显示，可来回切换 |
| Q3 | 流式期间先源码 | 源码静默 400ms 后绘制；未定稿时不绘制、不报错 |
| Q4 | 语法错误 / 加载失败 | 显示源码 + 一行提示，不弹错误卡 |
| Q5 | 图表频率约束 | 提示词规定每条回复最多 2 张，仅在纯文本表达力不足时使用 |
| Q6 | 提示词覆盖范围 | `chat.system`、`chat.system.compact`、剧作家模板、写工具字段描述 |
| Q7 | 等级体系 / 势力纯文本字段 | 本次不改 |
| Q8 | 对话内公式 / 高亮 / 下划线 | 本次不做 |

设定面板（世界观介绍、文风、金手指、伏笔等）的渲染**不改**，只补提示词。

## 2 范围

**改动**：`src/lib/markdown.ts`（块描述符）、`src/components/layout/ChatPanel.tsx`（接入）、`src/components/chat/chat-diagram.ts` + `src/components/chat/ChatDiagram.tsx`（新增）、`src/components/editor/live/diagram.ts`（三处加性导出 + `wanted()` 跳过条件扩展）、`src/app/globals.css`（对话图表样式）、`src/lib/prompts/chat-system.ts`、`src/lib/prompts/chat-system-compact.ts`、`prisma/seed-templates.ts`（剧作家模板）、`src/lib/ai/tools.ts`（写工具字段描述）。

**不改**：作品正文 / 候选稿 / 历史版本渲染；编辑器实时预览的既有行为（docs/630）；`renderMarkdown`（预览、评论气泡、导入）及其调用点；等级体系 / 势力字段；对话 HTML 的 sanitize 策略（维持现状，见 R9）。

## 3 详细设计

### 3.1 对话块描述符（`src/lib/markdown.ts`）

`renderMarkdownBlocks` 现状返回 `string[]`，全仓唯一调用点是 `ChatPanel.tsx:189`（`tests/`、`scripts/` 无直接依赖）。改为：

```ts
export type ChatBlock = { kind: "html"; html: string } | { kind: "diagram"; source: string }
export function renderMarkdownBlocks(source: string): ChatBlock[]
```

- 顶层 token 为 `code` 且 `token.lang === "mermaid"`（**精确匹配**，与编辑器 `decorations.ts:403` 一致；`Mermaid`、`mermaid extra` 都不渲染，保持两处行为相同）→ `{ kind: "diagram", source: token.text }`。
- 只认**顶层**围栏：列表 / 引用里的 mermaid 仍是普通代码块（实测 marked 18 下它们的顶层 token 是 `list` / `blockquote`）。
- 流式中未闭合的围栏由 marked 给出 `code` token（`text` 到文末），自然落到「未定稿源码」路径。
- 其余 token 走原有逐块渲染与 `blockCache`（缓存键不变）；`renderMarkdown` 签名与行为不变。

### 3.2 对话图表绘制（新增 `src/components/chat/chat-diagram.ts`）

复用 `diagram.ts` 的渲染与安全策略，不新开链路：

```ts
export type ChatDiagramState = "src" | "drawing" | "svg" | "error"
export function paintChatDiagram(
  canvas: HTMLElement, source: string,
  options: { settled: boolean; onState?: (state: ChatDiagramState, detail?: { error?: string }) => void },
): () => void   // 清理：取消定时器 + 作废在途结果
```

**DOM 职责划分**（与设计稿一致）：

- 画布内（`paintChatDiagram` 负责）：SVG（经 `diagramSvgNodes()` 清洗后插入）、源码 `<pre class="chat-diagram-src">`、等待文案 `<span class="chat-diagram-wait">正在绘制{图种}…</span>`。
- 卡片内、画布外（React 负责）：错误提示 `<div class="chat-diagram-error" role="status">`（设计稿 `index.src.html:166-173`）。
- 画布带 `data-state="src|drawing|svg|error"`：仅作样式钩子与测试观测，不改变设计稿视觉。

**状态机**：

| 情形 | 立即显示 | 之后 |
| --- | --- | --- |
| 源码为空 | 源码代码块（`src`） | 无 |
| `settled: false`（流式中） | **始终**先显示源码代码块（`src`），即使同一源码已有缓存 | 静默 `STREAM_QUIET_MS`（400ms）后 `renderDiagram`；成功 → SVG（`svg`）；失败 → 保持源码、**不显示提示**（`src`） |
| `settled: true` + 命中缓存 `{svg}` | 直接出图（`svg`），无源码闪现 | 无 |
| `settled: true` + 命中缓存 `{error}` | 源码 + 提示（`error`） | 无 |
| `settled: true` + 无缓存 | 等待文案（`drawing`，卡片保留） | `renderDiagram`；成功 → SVG；失败 → 源码 + 提示（`error`） |
| `renderDiagram` 返回 `null`（无人再需要该源码） | 结束等待、回到源码（`src`） | 不发 `error`、不悬挂 `drawing`；若本次绘制已被更新的调用取代，则整段作废（不改 DOM） |

- 失败文案直接用 `renderDiagram` 返回的 `error`（「图表源码第 N 行有语法错误」/「图表组件加载失败」）。
- 调用 `renderDiagram` **之前**先写 `canvas.__chatDiagram = { token, source, timer }`，否则 `wanted()` 判定不到画布会直接返回 `null`。
- token 递增作废旧结果；清理函数清定时器并递增 token。
- 主题切换由组件观察 `<html class>`（与 `diagram.ts` 的 `themeName` 同一判定）后重绘，不接入 `diagram.ts` 的模块级主题观察器（见 3.3）；重绘仍走上面的流式 / settled 规则。

### 3.3 `diagram.ts` 的改动（全部加性）

| 改动 | 说明 |
| --- | --- |
| `export function diagramSvgNodes(svg: string): DocumentFragment` | 导出既有 `svgNodes`，对话侧复用同一清洗 |
| `export const cachedDiagram = (source: string) => cache.get(themeName() + "\n" + source)` | 导出既有 `cached`，命中缓存时不闪源码 |
| `wanted()` 跳过条件扩展 | 额外接受 `.chat-diagram-canvas` 且 `__chatDiagram.source === source` 的画布 |

说明：`wanted()` 的扩展**只放宽「无人需要该源码就跳过渲染」的判定**，live 画布分支不变；对话画布用独立类名 `chat-diagram-canvas`，模块级主题观察器仍只查 `.cm-md-diagram-canvas`，不会重绘对话画布。`renderDiagram` 的严格模式、`dompurifyConfig`、`secure`、串行队列、缓存、block 图 `toJSON` 规避全部原样复用。

### 3.4 对话图表组件（新增 `src/components/chat/ChatDiagram.tsx`）

```tsx
<div className="chat-diagram" data-text-preview>
  <div className={cn("chat-diagram-card", sourceShown && "is-src")}>
    {toggleVisible && <button type="button" className="chat-diagram-btn">{showSource ? "查看图表" : "查看源码"}</button>}
    {showSource
      ? <pre className="chat-diagram-src">{source}</pre>
      : <div ref={canvasRef} className="chat-diagram-canvas" role={state === "svg" ? "img" : undefined} aria-label={state === "svg" ? kindName(source) : undefined} />}
    {state === "error" && errorText && <div className="chat-diagram-error" role="status">{errorText}</div>}
  </div>
  {caret && <span className="chat-caret">▍</span>}
</div>
```

- `sourceShown` = 用户切到源码 **或** 状态为 `src` / `error`（回退态不套卡片，与设计稿一致）。
- 切换按钮只在「已有图（`svg`）」或「用户已切到源码」时出现；流式 / 出错 / 绘制中的回退态不显示按钮（设计稿场景二、三）。
- `role="img"` / `aria-label` **只加在真正显示 SVG 的画布上**，不放在含按钮的卡片上（否则按钮会被辅助技术当作展示性内容）。
- 用户切到源码时画布卸载（`<pre>` 由 React 渲染）；切回时重新挂载并重绘（命中缓存即出图）。
- `useEffect` 依赖 `source` / `streaming` / `showSource` / 主题计数，返回 `paintChatDiagram` 的清理函数（只作废本次调用）。
- 卡片带 `data-text-preview`：源码、提示与 SVG 内文字可被选中 / 复制；按钮是交互控件，现有 `installTextPreviewSelection` 已排除。

### 3.5 `ChatPanel` 接入

- `AssistantMarkdown` 遍历描述符：`html` → 现有 `AssistantBlock`（实体芯片 + 光标逻辑不变）；`diagram` → `ChatDiagram`（不走 `linkifyHtml`）。
- 新增 `streaming` 属性，**两个调用点都要传**：`ChatPanel.tsx:585`（普通分支）与 `:588`（`ordered` parts 分支）都传消息级 `streaming`（来源 `ChatPanel.tsx:2004`）；`caret` 仍只作用于最后一块。
- 缺 `streaming` 会让 `ordered` 分支的图表在流式期间被当作已完成，违反 Q3 / Q4——用例必须覆盖两条分支。

### 3.6 样式（`src/app/globals.css`，对话区作用域）

类名与取值对齐设计稿：`.chat-diagram`（`margin: 10px 0`）、`.chat-diagram-card`、`.chat-diagram-canvas`、`.chat-diagram-btn`、`.chat-diagram-src`、`.chat-diagram-error`、`.chat-diagram-wait`。

- 卡片：`1px var(--border)`、`10px` 圆角、`var(--card)` 底、`18px 20px` 内边距；hover 边框 `color-mix(in oklab, var(--primary) 30%, var(--border))`。
- 画布：纵向居中、`overflow-x: auto`、`min-height: 48px`；`svg { max-width: 100%; height: auto }`。
- 回退态（`is-src`）：卡片去边框 / 底色 / 内边距；源码沿用对话内代码块外观（`.markdown-body pre`）并叠加 `white-space: pre-wrap`、`12.5px`、`line-height: 1.7`、`var(--muted-foreground)`；错误提示 `color-mix(in oklab, var(--primary) 9%, transparent)` 底 + `var(--primary)` 字 + `role="status"`。
- 按钮：绝对定位右上角（`top: 8px; right: 8px`），`height: 24px`、`12px` 字号、`cursor: pointer`，默认 `opacity: 0`，卡片 hover 或按钮 `:focus-visible` 时显示；`z-index` 高于消息级「复制回复」按钮（`ChatPanel.tsx:535-538` 的 `z-10`），避免首块为图表时互相拦截点击。

### 3.7 提示词与写工具字段描述（Q5 / Q6）

**`chat.system`**（`src/lib/prompts/chat-system.ts`，种子同源）：新增「表达元素」一节，并把现行句「不用固定小标题和执行前后重复清单」补成「不用固定小标题和执行前后重复清单；**内容本身**需要结构时按本节用标题、表格或图表」。要点：

- 结构化元素用于**表达内容本身**，不用于复述计划 / 清单（与一点六 4「不要再输出重复的 Markdown 清单」、五.6「信息只呈现一次」、`turnFormatReminder` 不冲突）。
- 何时用多级标题（内容有明显层次，回复里最多到 `###`）、表格（平铺罗列的对照 / 属性 / 阶段数据）。
- 何时用图表：流程 / 步骤 / 先后顺序 → 流程图；结构 / 构成 / 层级 / 地形 → 线框图（`block`）；概念总览与逻辑梳理 → 思维导图；事件先后 → 时间线。
- 语法约束：一律 ```` ```mermaid ```` 围栏、首行声明图种；只用 10 类（flowchart、sequenceDiagram、block、mindmap、timeline、stateDiagram、classDiagram、erDiagram、gantt、pie）；节点文字简短、不写 Markdown / HTML / 链接；禁止 `%%{init}%%`、原始 HTML、外链、图片。
- 频率：每条回复最多 2 张；能用一句话说清的不画图。
- 设定类字段（世界观介绍、各项设定、文风、金手指、伏笔内容与备注）写入时同样可用上述元素。

**`chat.system.compact`**：第 11 条改为「回复由作者可理解的意图、必要进展、结论和选择组成；不用固定小标题，不重复罗列清单；内容本身需要结构时可用标题、表格或 ```` ```mermaid ```` 图表（每条回复最多 2 张）」，并新增 2~3 行元素选择与语法约束；改完用 `estimateTokens` 复核仍 ≤ 2200（该文件头部目标）。

**剧作家模板**（`prisma/seed-templates.ts`）：`agent.playwright.world` 的 `description` 字段说明（:539/:567）与 `agent.playwright.setting` 纯文本类 `text` 说明（:636/:660）补上同一套元素与语法约束。

**写工具字段描述**（`src/lib/ai/tools.ts`）：

- `createWorld` / `updateWorld` 的 schema 字段 `description`（:723 / :750）改为「世界观文字介绍（Markdown，可用多级标题、表格与 ```` ```mermaid ```` 图表）」。
- `upsertSetting`：**不改 `content` 字段描述**（它是 JSON 对象，:798-800）；在工具描述里按类型标注哪些子字段可写 Markdown：`text`（纯文本类）、`style` / `referenceCases`（STYLE）、`trigger` / `ability` / `limitation`（GOLD_FINGER）、`concepts[].explanation`（CONCEPT）、LEVEL_SYSTEM 的 `description` / `rules` 与 FACTION 的 `description` / `relations`（均为纯文本字段，本次不改渲染，见 Q7，仅提示不写图表）。
- `createForeshadow` 的 `content`（:2382）与 `note`（:2385）描述补「可用 Markdown」；`updateForeshadow` 为 `content` / `note`（:2403 / :2406）补 `.describe`（当前没有）。

**工程注意**：

- `prisma/seed-templates.ts`、`chat-system-compact.ts` 用反引号模板字符串，写入 ```` ```mermaid ```` 必须转义（`\`\`\`mermaid`），否则会截断模板字面量。
- 模板变量与数量不变（`tests/unit/plot-template-library.test.ts:23-24,83`、`tests/integration/text-selection-ai.test.ts:304-305` 有断言）。
- `CHAT_SYSTEM_VERSION` / `CHAT_SYSTEM_PREVIOUS_HASHES` 仓库内无引用，**不需要改**。
- 已安装用户：未改动的内置模板由 `LocalTemplateLibrary.initialize()` 随版本升级；**没有 `desktop.template-library.v1` 元数据的旧库会把旧内置内容标成 `customized`，不会自动升级**（既有机制限制，验收记录中如实说明）。

### 3.8 安全、离线与性能

- 安全：对话 HTML 的 sanitize 策略维持现状；图表只经 `renderDiagram`（strict + dompurify + `svgNodes`）；源码与提示用 `textContent`；不新增任何未清洗 `innerHTML`。
- 离线：Mermaid 仍在首次绘制时本地懒加载，无网络请求；对话侧不新增依赖。
- 性能：沿用串行队列 + 「主题 + 源码」缓存；流式 400ms 静默；已完成消息用等待文案占位（不闪源码）。历史会话多图时逐个串行渲染——本次**不引入 IntersectionObserver 懒渲染**（与编辑器保持一致），实测明显变慢再作为后续项。

## 4 兼容性与风险

| # | 风险 | 处理 |
| --- | --- | --- |
| R1 | `renderMarkdownBlocks` 签名变更 | 唯一调用点 `ChatPanel`；实现时 grep 复核 |
| R2 | 改动已批准的 `diagram.ts` | 只加导出 + 放宽 `wanted()` 跳过条件；必须跑 `tests/browser/markdown-live-diagram.test.ts` 等 docs/630 用例；补「同一源码同时出现在编辑器与对话」的共存用例 |
| R3 | 对话画布与 live 画布混淆 | 对话用独立类名 `chat-diagram-canvas` + `__chatDiagram`；主题观察器不会重绘它 |
| R4 | 流式高频重绘 | 400ms 静默 + token 作废 + 缓存；失败不闪提示；`null` 作废 |
| R5 | 主题切换 | 组件按 `useTheme()` 重绘；缓存按主题分键 |
| R6 | 提示词变长 / compact 预算 | 新增约 300 字；compact 用精简版并复核 ≤ 2200 token |
| R7 | 未闭合 / 嵌套 / 语言写法 | 未闭合按未定稿源码；嵌套保持代码块；语言精确匹配 `mermaid`（与编辑器一致） |
| R8 | 复制与选区 | 卡片带 `data-text-preview`；按钮为交互控件 |
| R9 | 提示词「禁止 HTML / 外链」只是软约束 | 已知风险：AI 若输出外链图片 / 链接仍会进对话 HTML（sanitize 策略未改）。验收时区分「图表渲染无网络请求」与「整条消息无外链」两件事，如实记录 |
| R10 | 卡片按钮与消息「复制回复」按钮重叠 | 卡片按钮 `z-index` 高于 `z-10`；浏览器用例验证首块为图表时两个按钮都可见且可点 |
| R11 | 对话 chunk 体积 | `ChatDiagram` 静态引入 `diagram.ts`（含 `@codemirror/view` 的 `WidgetType`）；Mermaid 仍是动态 import。实测首屏 chunk 体积，超标再抽共享核心（后续项） |
| R12 | 旧模板库不自动升级 | 见 3.7；验收记录如实说明，不冒充已覆盖 |

## 5 测试策略（用例文档另出）

**两类夹具**：

1. **组件级**（扩展 `tests/helpers/markdown-live-fixture.ts` 的用法）：`f.render(<ChatDiagram source streaming />)` + 自定义 `ready`，配合 `diagramLoadCount` / `diagramRenderCount` / `mermaidImportForTests`（`tests/browser/markdown-live-diagram.test.ts:13-18`）覆盖状态机、流式切换、加载失败、语法错误、主题切换、卸载与切换源码。
2. **真实 `ChatPanel`**（参照 `tests/browser/chat-message-tone.test.ts:20,37,49-66`）：重置 `useChatStore`、配置会话 / turn 路由，注入含顶层 mermaid 的助手消息（含 `parts` 的 ordered 消息）与 SSE 流，覆盖两条 `AssistantMarkdown` 分支、实体芯片与光标不回归。

**用例面**：描述符单测；对话出图；查看源码来回切换；流式源码 → 出图；语法错误与加载失败呈现（`role="status"`、无错误卡）；`null` 作废；主题切换重绘；无外部请求；Mermaid 懒加载计数；与编辑器同源码共存；多图历史会话；提示词与模板断言（数量 / 变量 / 新段落 / compact 预算）；回归 docs/630 全部 live 用例与 chat 相关用例。

**真机**：真实 Electron（macOS）验证对话回复出图、切换源码、离线启动；**Windows 本机不可用，标记为未验证**，不得以 macOS 结果替代。

## 6 实施步骤（TDD）

1. `renderMarkdownBlocks` 描述符：先写失败用例，再改实现。
2. `diagram.ts` 三处加性改动 + `chat-diagram.ts`：先写浏览器用例，再实现。
3. `ChatDiagram.tsx` + 样式 + `ChatPanel` 两处接入：先写浏览器用例，再实现。
4. 提示词与工具字段描述：先写单测，再改模板（含转义与 compact 预算复核）。
5. 子代理 code review → 全量用例 → 真实 Electron（macOS）验证 → 总结（Windows 标记未验证）。

## 7 后续项（不在本次）

- Q7：等级体系 / 势力纯文本字段改为 Markdown 渲染。
- Q8：对话内公式 / 高亮 / 下划线。
- 历史多图懒渲染（IntersectionObserver）；对话 chunk 抽共享图表核心。
