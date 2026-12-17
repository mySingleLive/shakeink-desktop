# AI 生成 Markdown 的丰富元素渲染 · 测试用例（v2）

> 任务编号 647。依据：`docs/647-ai-markdown-rich-plan.md` v2（已按独立审核修订）与已批准的 `design/ai-markdown-rich/index.html`。
> v2 = 按独立子代理审核（`docs/647-ai-markdown-rich-test-cases-review.md`）修订。**本文档不代表实现或验收已完成。** 浏览器用例是浏览器模拟证据，不等于 Electron 真机；真机项单列。

## 0 约定

**单测**：`node --import tsx --test tests/unit/*.test.ts`（新增 `tests/unit/ai-markdown-rich-*.test.ts`）。

**组件级浏览器用例**（`tests/helpers/markdown-live-fixture.ts`）：

- bundle 内导入并定义挂载助手（先例 `tests/browser/markdown-live-diagram.test.ts:11-21`）：`f.mountChatDiagram = (props) => f.render(<ChatDiagram {...props} />, { width: 720, height: 480 })`；计数器按同文件 :13,18 暴露为 `f.loads` / `f.renders` / `f.mermaidImport`。
- `mount` 写 `"window.f.mountChatDiagram({...})"`（`mount` 是页面脚本字符串，不能直接写 JSX）；`ready` 写 `"!!document.querySelector('.chat-diagram')"`（默认 `ready` 等 `.cm-editor`，组件级必须自定义）。
- `scenario` 结尾自动断言 pageerror 为空、无离开页面的请求、`f.external` 为空；每用例新建 page，模块计数从 0 开始。

**真实 `ChatPanel` 用例**（逐用例选夹具，不共用默认）：

| 用例 | 夹具 |
| --- | --- |
| TC-C-01 / TC-C-03 | `tests/browser/chat-message-tone.test.ts:30,37,45,71` 风格：重置 `useChatStore`、显式会话 / turn 路由、`unexpected` 列表 |
| TC-C-02 | 同上 + **可控 `ReadableStream` SSE**（先例 `tests/browser/chapter-reader.test.ts:44`、`tests/browser/selection-ai.test.ts:40`）：分块 `start` → `text-delta` → `finish` |
| TC-C-05 / TC-C-06 | 含 `TextContextMenuHost` + `installTextPreviewSelection` 的夹具（`tests/browser/user-message-actions.test.ts:48,92-94`；`markdown-live-fixture.ts:27,60`） |

**计数与替身**：`diagramLoadCount` / `diagramRenderCount` / `mermaidImportForTests`（`src/components/editor/live/diagram.ts:23-30`）；加载失败用 `mermaidImportForTests.load = () => Promise.reject(new Error("chunk load failed"))`，恢复后重绘触发第二次加载。

**证据目录**：`docs/647-ai-markdown-rich-evidence/browser`（浏览器）、`docs/647-ai-markdown-rich-evidence/electron`（真机）。

## 1 单测

| ID | 用例 | 期望（可判定） |
| --- | --- | --- |
| TC-U-01 | 顶层 ```` ```mermaid ```` 围栏 | `renderMarkdownBlocks` 返回 `{ kind: "diagram", source }`；`source` 等于围栏内容，不含围栏行与尾随换行 |
| TC-U-02 | 非 mermaid 代码块 | `kind: "html"`；js 块含 `hljs language-js`，无语言块为 `plaintext` |
| TC-U-03 | 列表 / 引用内 mermaid 围栏 | `kind: "html"`（不渲染） |
| TC-U-04 | 未闭合围栏（流式中间态） | `kind: "diagram"`，`source` 到文末 |
| TC-U-05 | ```` ```Mermaid ````、```` ```mermaid extra ```` | `kind: "html"`（与编辑器精确匹配一致） |
| TC-U-06 | 混排与缓存 | 连续两次调用 `assert.deepEqual`；非图表块与改动前输出逐字一致；表格 / 列表 / 引用边界不变 |
| TC-U-07 | `renderMarkdown` 不变 | `renderMarkdown("```mermaid\nflowchart LR\nA-->B\n```")` 仍含 `<pre><code class="language-mermaid">`；代表性 Markdown 固定快照不变 |
| TC-U-08 | `chat.system` | 含「表达元素」段、字面量 ```` ```mermaid ````、「最多 2 张」与 10 类图种约束；现行句含「内容本身」例外；协议子串逐字存在（`## 三点十、正文生成（先检查叙事卡，再抽卡）`、`drawChapterCandidates`、`baseCandidateId`、`revertChapterReplacement`）；种子 `chat.system` 的 `content === CHAT_SYSTEM_CURRENT` 且 `variables === ["novelContext"]`（完整提示词预算由 `tests/unit/creation-context.test.ts` CC05 继续覆盖） |
| TC-U-09 | `chat.system.compact` | 第 11 条改写子串与元素约束子串存在；8 项必留条款子串逐条存在（回执为准 / 不得谎称已保存 / 只做本轮要求 / 破坏性操作先确认 / 作者认可边界 / FINAL 保护 / 工具按需加载 / 世界线→叙事线→卷章大纲→正文抽卡）；`estimateTokens(CHAT_SYSTEM_COMPACT_CURRENT) <= 2200`；模板字面量内含字面量 ```` ```mermaid ```` |
| TC-U-10 | 剧作家模板 | `agent.playwright.world` 的 `description` 说明（`prisma/seed-templates.ts:567`）与 `agent.playwright.setting` 的 `text` 说明（:660）含字面量 ```` ```mermaid ````、「最多 2 张」与图种 / 语法约束关键词；其余模板内容不变 |
| TC-U-11 | 模板数量与变量 | `PROMPT_TEMPLATES` 数量与各模板变量集合不变（既有断言 `tests/unit/plot-template-library.test.ts:23-24,83`、`tests/integration/text-selection-ai.test.ts:304-305`） |
| TC-U-12 | 写工具描述 | 见下表 |
| TC-U-13 | 围栏边界 | 四反引号围栏、空围栏、同一条消息多个 mermaid 块、块顺序均正确 |
| TC-U-14 | `blockCache` 淘汰 | 超过 256 条后输出不变（`src/lib/markdown.ts:32-43`） |

**TC-U-12 断言表**（读取方式：`tools.<name>.description` 与 `inputSchema` 的 zod 描述，先例 `tests/unit/tool-input-repair.test.ts:30-31`）：

| 工具 / 字段 | 断言 |
| --- | --- |
| `createWorld.description`（`tools.ts:723`） | 含「Markdown」与字面量 ```` ```mermaid ```` |
| `updateWorld.description`（:750） | 同上 |
| `upsertSetting` 工具描述 | 按类型标注可写 Markdown 的子字段：`text`、`style` / `referenceCases`、`trigger` / `ability` / `limitation`、`concepts[].explanation`；LEVEL_SYSTEM 的 `description` / `rules` 与 FACTION 的 `description` / `relations` 标注「不写图表」 |
| `upsertSetting.content` 字段描述（:798-800） | **保持**「设定内容 JSON，结构见工具描述」 |
| `createForeshadow.content` / `note`（:2382 / :2385） | 含「Markdown」；`note` 保留「不进 AI 上下文」 |
| `updateForeshadow.content` / `note`（:2403 / :2406） | 新增 `.describe`，内容同上 |

## 2 组件级浏览器用例（`ChatDiagram`）

| ID | 用例 | 期望 |
| --- | --- | --- |
| TC-B-01 | 已完成消息出图 | 先出现 `.chat-diagram-canvas .chat-diagram-wait`，文本为 `正在绘制流程图…`（`kindName`），无错误；随后画布内出现 SVG；无「编辑××」按钮、双击不进入源码；画布 `role="img"` + `aria-label="流程图"`；`diagramRenderCount()` 增量 1 |
| TC-B-02 | 查看源码来回切换 | 初始按钮 `opacity === "0"`；hover 卡片后 > 0；点击后卡片 `is-src`、`<pre>` 文本等于源码、按钮文本「查看图表」；再点回 SVG，期间从未出现 `.chat-diagram-src`（MutationObserver 断言），`diagramRenderCount()` 不增加 |
| TC-B-03 | 键盘可达 | Tab 聚焦后按钮可见（`:focus-visible`）；Enter 与 Space 都能切换；切回后按钮文本回到「查看源码」 |
| TC-B-04 | 流式（`streaming`） | 卡片 `is-src`、无 `.chat-diagram-btn`、画布无 `role="img"` / `aria-label`；源码态先出现；用 MutationObserver 计时断言 `tSvg - t0 >= 400`；快速连续推送多段源码（间隔 < 400ms）只渲染一次（`diagramRenderCount()` 增量 1） |
| TC-B-05 | 流式 + 语法错误 | 保持源码态、无 `role="status"`、无错误卡 |
| TC-B-06 | 已完成 + 语法错误 | 卡片 `is-src`；`.chat-diagram-error[role="status"]` 是卡片后代且**不是**画布后代，卡片内恰好 1 条；文案匹配 `/图表源码第 \d+ 行有语法错误/`；重挂载命中错误缓存立即显示源码 + 提示 |
| TC-B-07 | 组件加载失败 | `mermaidImportForTests.load = () => Promise.reject(...)` → 源码 + 「图表组件加载失败」；恢复原 `load` 后重绘 → `diagramLoadCount() === 2` 且最终出 SVG（失败不缓存） |
| TC-B-08 | `renderDiagram` 返回 `null` | 页面 helper 直接调用 `paintChatDiagram` 并记录 `onState` 序列；构造「画布卸载 / 换源使 `wanted()` 为假」→ 断言无 `error`、无悬挂 `drawing`、DOM 未被改写 |
| TC-B-09 | 清理与陈旧结果 | 快速切换源码 / 卸载后：定时器已清、旧结果不覆盖新源码（最终 DOM 为最后一次源码的结果） |
| TC-B-10 | 主题切换 | paper → ink 后每张图重绘（`diagramRenderCount()` 增量正确、无重复）；模块级主题观察器不重绘 `.chat-diagram-canvas`；切回 paper 命中缓存不新增 render；live 画布 `__diagram` 与对话画布 `__chatDiagram` 互不覆盖 |
| TC-B-11 | 离线与懒加载 | 外部请求 0；首张图之前 `diagramLoadCount() === 0`，之后为 1 |
| TC-B-12 | 安全 | 复用既有恶意源码（`<img onerror>`、`click ... call alert()`、外链、`%%{init}%%`、`style` / `url()` 注入，先例 `tests/browser/markdown-live-diagram.test.ts:281-315`）：画布 SVG 内无 `script` / `img` / `iframe` / 外链 `href` / `on*` 属性；`window.__pwned` 未定义；无网络请求；源码 `<pre>` 的 `textContent` 等于原文且无子元素 |
| TC-B-13 | 空源码 | 源码态、无绘制、无错误 |
| TC-B-14 | 多图 | 同一条消息 N 张图全部出图、无错误、`diagramRenderCount()` 增量 = N |
| TC-B-15 | 与编辑器共存 | 同页同源码 live 画布 + 对话画布：两处都出图，token / 缓存 / `null` 不串 |
| TC-B-16 | 源码态排版 | `.chat-diagram-src` 计算样式：`white-space: pre-wrap`、`font-size: 12.5px`、`line-height: 1.7`、`color` 等于 `--muted-foreground` 计算值 |

## 3 真实 `ChatPanel` 用例

| ID | 用例 | 期望 |
| --- | --- | --- |
| TC-C-01 | 历史普通分支消息（无 `parts`） | 顶层 mermaid 渲染为卡片；其余 html 块仍有实体芯片；图表块**不走 `linkifyHtml`**（源码中的 `@[角色/名]` 不被替换为芯片） |
| TC-C-02 | 可控 SSE 流式（`ordered` 分支） | `start` → 推送半截未闭合 mermaid → 等待 > 400ms：源码态、无 SVG、无错误 → 补齐闭合围栏 → `finish` → 400ms 后出 SVG。这是 `ChatPanel.tsx:588` 是否传 `streaming` 的护栏 |
| TC-C-03 | 加载态 `ordered` 消息（静态 `parts`） | 直接出图（`settled`） |
| TC-C-04 | 光标 | `caret` 只作用于最后一块；图表块后的光标不破坏卡片 |
| TC-C-05 | 复制与选区 | `.chat-diagram[data-text-preview]` 存在；源码 / 提示文字可选中；按钮不参与文本选择；右键菜单可用（`TextContextMenuHost` 夹具）；「复制回复」复制的是原始 Markdown（含围栏行） |
| TC-C-06 | 按钮重叠 | 消息「复制回复」仅在 `content && !streaming` 时渲染；`elementFromPoint` 验证两个按钮各自可点；卡片按钮计算 `z-index` > 10 |

> 说明：真实 SSE 的 `text-delta` 会写入 `parts`（`src/lib/chat-stream.ts:70-73`），因此流式实际走 `ordered` 分支；普通分支 `ChatPanel.tsx:585` 的 `streaming` 传参在当前链路不可达，**以代码审查核对并在验收记录中如实说明**，不用 TC-C-01 / TC-C-02 冒充已覆盖。

## 4 回归

| ID | 用例 | 期望 |
| --- | --- | --- |
| TC-R-01 | docs/630 live 图表用例（`tests/browser/markdown-live-diagram.test.ts` 等） | 全绿（`diagram.ts` 改动未破坏既有行为） |
| TC-R-02 | chat 相关既有用例 | 全绿 |
| TC-R-03 | 全量单测 / 集成 | 全绿 |
| TC-R-04 | 设定面板回归（Q7） | 世界观 / 设定 / 伏笔面板不出现 `.chat-diagram` 卡片；等级体系 / 势力纯文本字段渲染不变 |
| TC-R-05 | Q8 边界 | 对话内公式 / 高亮 / 下划线不新增渲染（仍按现状显示原文 / 透传） |

## 5 验收记录项

| ID | 项 | 期望 |
| --- | --- | --- |
| TC-A-01 | 对话 chunk 体积（R11） | 构建后记录 chat chunk 改前 / 改后体积数字写入验收记录；超标才立项抽共享核心 |
| TC-A-02 | 模板库升级（R12） | 无 `desktop.template-library.v1` 元数据的旧库初始化后 `chat.system` 仍为旧内容且 `source === "customized"`（不自动升级）；有元数据且未自定义的旧内置模板升级为新内容；验收记录如实写明该限制，不得声称所有已安装用户已更新 |
| TC-A-03 | 软约束（R9） | 验收记录区分「图表渲染全程无网络请求」与「整条消息无外链」（后者不成立，按现状 sanitize 策略处理） |

## 6 真机（Electron）

| ID | 用例 | 期望 |
| --- | --- | --- |
| TC-E-01 | macOS 真实 Electron | 断网启动；真实对话回复出图、查看源码来回切换、主题切换；流程图 / 语法错误 / 加载失败各一张截图；无外部请求；记录 macOS 版本与截图路径 |
| TC-E-02 | Windows 真实 Electron | **本机不可用，标记为未验证**（不得以 macOS 结果替代） |

## 7 不在本次范围

- Q7 等级体系 / 势力纯文本字段改为 Markdown 渲染；Q8 对话内公式 / 高亮 / 下划线；历史多图懒渲染；对话 chunk 抽共享图表核心。
