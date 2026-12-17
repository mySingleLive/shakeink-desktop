# AI 生成 Markdown 的丰富元素渲染 · 调研

> 任务编号 647。来源：用户 2026-12-17 指令（目标 / 约束 / 输出）。
> 输出顺序：调研文档 → UI 设计稿（HTML，需用户审核）→ 技术实现方案文档 → 代码实现 → 测试。**本文档与设计稿均不代表实现或验收已完成。**

## 1 目标与范围

| 项 | 内容 |
| --- | --- |
| 目标 | 在「作品创作」流程中，AI 生成的 Markdown 文本支持更丰富的元素：多层级标题、表格、流程图、线框图、思维导图、时间线等；AI 在纯文本表达力不足时自动选用合适的元素，使内容更可读、更简洁有力 |
| 范围内 | ① 对话中的 AI 回复正文；② 文风（STYLE）；③ 世界观介绍与世界观内各项设定的文本内容；④ 伏笔内容与备注；⑤ 创作流程中的 AI 实时内容预览 |
| 范围外 | 作品正文 / 候选稿 / 历史版本（`ChapterContentPanel`、`CandidatePanel`、`ChapterHistory`）、卷章大纲、角色与物品等结构化字段、评论气泡、评分与评审面板 |
| 不变 | 已批准的 docs/630 所见即所得行为、对话消息排版（`.markdown-body.chat-message`）、实体芯片与文本选择 / 右键菜单、离线约束 |

### 1.1 范围内各面的实际渲染入口（源码核对）

| 面 | 入口 | 渲染方式 |
| --- | --- | --- |
| 对话 AI 回复 | `src/components/layout/ChatPanel.tsx:189`（`AssistantMarkdown`） | `src/lib/markdown.ts` 的 `renderMarkdownBlocks`（marked GFM + highlight.js）→ `dangerouslySetInnerHTML` |
| 世界观介绍 | `src/components/content/WorldPanel.tsx:163` | `MarkdownEditor live={{ ai }}` → CodeMirror 6 实时预览 |
| 文风 / 金手指 / 纯文本类设定 | `src/components/content/SettingContentEditor.tsx:95`（`BigTextarea`） | 同上 |
| 设定「概念解释」 | `src/components/content/SettingContentEditor.tsx:191` | 同上（`defaultMode="preview"`） |
| 伏笔内容 / 备注 | `src/components/content/ForeshadowPanel.tsx:331`、`:353` | 同上 |
| AI 实时内容预览 | `src/components/content/StoryWorkflowPanel.tsx:44`、`:64`、`:72` | 同上（只读） |
| 等级体系 / 势力 的文本字段 | `src/components/content/LevelSystemEditor.tsx:512`、`:523`、`:693`、`:705`、`:744`、`:1179`；`SettingContentEditor.tsx` 的 FACTION 分支 | **纯 `Textarea`，Markdown 不渲染**（见 G7） |

## 2 现状实测

### 2.1 对话回复（marked 链路）

- `src/lib/markdown.ts:10` `marked.setOptions({ gfm: true, breaks: false })`，配合 `marked-highlight`（仅 highlight.js 认识的语言着色，其余按 plaintext）。
- `renderMarkdownBlocks`（同文件）按 GFM token 切块、逐块渲染并缓存（256 条），保留表格 / 列表 / 围栏边界；`ChatPanel` 逐块 `dangerouslySetInnerHTML`，流式时在最后一块尾部追加 `.chat-caret`。
- 排版走 `src/app/globals.css` 的 `.markdown-body.chat-message`（13.5px / 1.85，标题 h1–h4 收紧，表格 `display:block` + 横向滚动）。
- **```mermaid 围栏只会渲染成代码块**：highlight.js 没有 mermaid 语言，按 plaintext 原样显示源码。

### 2.2 设定面板（CodeMirror 实时预览链路）

- `src/components/editor/live/markdown-syntax.ts`：CommonMark + GFM（表格、任务列表、删除线、自动链接）+ 行内扩展（`==高亮==`、`<u>`、`$公式$`、单 `~` 删除线）。
- `src/components/editor/live/decorations.ts:403`：顶层 ```mermaid 块渲染为 `DiagramWidget`（光标在块内时显示源码 + 实时预览）。
- `src/components/editor/live/diagram-text.ts:6`：已支持 10 类图表——流程图 flowchart、时序图 sequence、线框图 block、思维导图 mindmap、时间线 timeline、状态图 state、类图 class、关系图 er、甘特图 gantt、饼图 pie；`DIAGRAM_TEMPLATES` 给出 5 类插入模板。
- 表格为 `TableWidget`（逐格编辑 + 表格工具卡）；公式走 KaTeX（`math.ts`）。
- 只读 / 流式视图（`StoryWorkflowPanel` 等）：源码静默 400ms（`STREAM_QUIET_MS`）后才绘制；解析失败时显示源码代码块而非错误提示。

### 2.3 元素支持矩阵

| 元素 | 对话 AI 回复（marked） | 设定面板（live） |
| --- | --- | --- |
| 多层级标题 H1–H6 | ✅（h1–h4 有样式，h5/h6 走浏览器默认） | ✅ |
| 表格 | ✅ | ✅（逐格编辑） |
| 列表 / 任务列表 / 引用 / 分割线 / 强调 / 删除线 / 行内代码 / 代码块高亮 | ✅ | ✅ |
| 流程图 / 时序图 / 线框图 / 思维导图 / 时间线 / 状态 / 类 / 关系 / 甘特 / 饼 | ❌（显示为代码块） | ✅ |
| 行内公式 `$x$`（KaTeX） | ❌（显示原文） | ✅ |
| 高亮 `==x==` | ❌（显示原文） | ✅ |
| 下划线 `<u>`、其它原始 HTML | ✅（marked 透传，**无 sanitize**） | 受限（仅识别标签） |
| 图片 | 原始 HTML 透传（无离线限制） | 仅本地地址，其余显示「图片无法加载」 |

### 2.4 可复用的图表渲染实现（`src/components/editor/live/diagram.ts`）

- Mermaid 本地打包、首次绘制才 `import("mermaid")`（离线，无网络）。
- `securityLevel: "strict"` + `dompurifyConfig`（禁 `style/script/img/iframe/link/form` 等加载类标签与 `src/href/style` 等属性）+ `secure` 列表（`%%{init}%%` 指令不得放宽）+ `svgNodes()` 二次清洗（去脚本 / 外链 / `url()` / `@import`）。
- 主题：`theme: "base"` + 取自产品令牌的 `themeVariables` / `themeCSS`（宣纸 / 玄墨），主题切换重绘全部图表。
- 渲染串行队列 + 按「主题 + 源码」缓存（200 条）；`kindName()` 给出中文图种名；`diagramErrorText()` 给出「图表源码第 N 行有语法错误」。
- 已知坑与规避：block（线框图）在 React 渲染的 `<html>` 上会因 d3 调试序列化抛循环引用错误（BUG-630-02，`withSerializableRoot`）；块控件高度用 padding 而非 margin（BUG-630-01）。

### 2.5 AI 写入路径与提示词现状

- 写工具：`createWorld` / `updateWorld`（`description`）、`upsertSetting`（`content`）、`createForeshadow` / `updateForeshadow`（`content` / `note`）——`src/lib/ai/tools.ts:718`、`:742`、`:786`、`:2389`、`:2401`。
- 剧作家子代理模板（`prisma/seed-templates.ts`）：`agent.playwright.world`（:539）只说「世界观介绍（markdown，800字以内，可用小标题分节）」；`agent.playwright.setting`（:636）纯文本类只说 `{ "text": "正文（markdown）" }`。**没有任何关于表格 / 图表的指引，也没有语法约束。**
- 对话系统提示现行条款**抑制**结构化输出：`chat.system`「回复由作者可理解的意图、必要进展、结论和选择组成；不用固定小标题和执行前后重复清单。」；`chat.system.compact`「不用固定小标题，不重复罗列清单。」；`turnFormatReminder`（`src/lib/ai/chat.ts`）「不要用 Markdown 重复卡片中的清单。」
- 模板分发：`src/lib/prompts/render.ts` 从 DB `promptTemplate` 读取（60 秒缓存）；`desktop/service/template-library.ts` 的 `initialize()` 在「内置模板未被作者改动」时用新种子覆盖并给旧版本打快照，作者改过的模板标记 `customized` 保留。→ **改 `prisma/seed-templates.ts` 即可随版本分发到已安装用户。**

### 2.6 安全现状

- 对话 HTML **不做 sanitize**（`src/lib/markdown.ts` 注释：渲染内容为用户自己的创作 / AI 回复，不做额外 sanitize）。
- 图表侧已有严格策略（见 2.4），可直接复用；对话引入图表时必须走同一套，不新开一条宽松链路。

## 3 问题诊断（缺口）

1. **G1 对话回复不渲染图表**：AI 若输出 ```mermaid，作者只会看到一段源码代码块；这是本次最主要的功能缺口。
2. **G2 对话与设定面板的图表一致性未定义**：对话需要与设定面板同一套主题变量、同一套清洗与错误文案，否则同一张图在两处长得不一样。
3. **G3 提示词没有授权与引导**：现行条款明确「不用固定小标题」「不要用 Markdown 重复清单」，AI 不会主动使用表格 / 图表；也没有语法约束（可能写出不支持的图种、原始 HTML、`%%{init}%%` 指令、超长节点文字）。
4. **G4 缺少「何时该用哪种元素」的判定规则**：没有规则就会出现过度使用（每条回复都画图）或完全不用。
5. **G5 对话内的异常与流式呈现未定义**：流式期间、语法错误、组件加载失败三种状态在对话里怎么显示，目前没有答案。
6. **G6 设定面板侧**：渲染已支持，本次主要改提示词；但「AI 写入的图表」在只读流式预览与保存后编辑两态的一致性需要在方案阶段核对。
7. **G7 等级体系 / 势力的文本字段是纯 `Textarea`**：AI 写入的 Markdown（等级描述、体系规则、势力简介与关系）不会渲染，属于「世界观中各项设定的文本内容」的一部分，是否纳入本次范围需确认。

## 4 约束与风险

| # | 约束 / 风险 | 影响 |
| --- | --- | --- |
| C1 | 离线：不得引入 CDN / 网络请求；mermaid（`^12.4.1`）已在依赖中并本地打包 | 对话复用同一懒加载，不新增依赖 |
| C2 | 安全：对话 HTML 无 sanitize，AI 输出直接进 DOM | 图表必须走 `diagram.ts` 的 strict + `svgNodes`；不得为对话新开宽松渲染；提示词需禁止原始 HTML / 外链 |
| C3 | 性能：一条会话可能有多条回复、多张图 | 沿用串行队列 + 缓存 + 懒加载；流式期间先不绘制 |
| C4 | 一致性：不得改动已批准的 docs/630 行为；对话图表卡片应与 `.cm-md-diagram-card` 同规格 | 新增样式只用既有令牌 |
| C5 | 提示词协议：`chat.system` 与 `improve-draw` / `card-select-actions` / `draw-redraw` 等文案互为协议 | 新增条款不得破坏既有协议；需区分「复述清单」与「用结构化元素表达内容」 |
| C6 | 模板分发：DB 模板 + 本地模板库 | 改种子即可随版本分发；作者自定义过的模板不会被覆盖（保留 `customized`） |
| C7 | 范围外不得改动：正文 / 候选稿 / 历史版本渲染 | 方案需显式排除 |
| C8 | 文本选择与右键菜单：对话块带 `data-text-preview`，复制与选区行为已批准 | 图表卡片内的文字是否可选、是否参与复制需定义 |
| C9 | 双主题与缩放：宣纸 / 玄墨；图表随主题重绘 | 沿用 `diagram.ts` 的主题观察与重绘 |
| C10 | 图种上限：AI 只应使用产品支持的 10 类 | 不支持的语法必须降级为源码显示，不得报错或中断阅读 |

## 5 设计方向（详见 `design/ai-markdown-rich/index.html`）

1. **D1 对话内图表 = 只读卡片**：复用 `diagram.ts` 渲染与 `.cm-md-diagram-card` 视觉规格（1px 边框、10px 圆角、`--card` 底、18/20 内边距），不提供编辑入口（编辑发生在设定面板）。
2. **D2 提供「查看源码」切换**：卡片右上角 hover / 聚焦显示，便于作者核对与复制 AI 写出的 Mermaid 源码。
3. **D3 流式**：源码未定稿时显示源码代码块，静默 400ms 后绘制（与 live 只读视图一致）。
4. **D4 异常**：语法错误显示源码 + 一行提示「图表源码第 N 行有语法错误」；组件加载失败显示「图表组件加载失败」+ 源码；都不打断阅读。
5. **D5 提示词新增「表达元素选择」段**：何时用多级标题 / 表格 / 图表；图表只用 ```mermaid 围栏 + 10 类图种；禁止原始 HTML、外链、`%%{init}%%`；节点文字简短；每条回复图表数量上限。
6. **D6 设定面板不改渲染**：AI 写入的 Markdown 与作者手写同等渲染；等级体系 / 势力等纯 `Textarea` 字段是否改为 Markdown 渲染交作者决定（Q7）。

## 6 待确认问题（设计稿按推荐项绘制）

| # | 问题 | 推荐 |
| --- | --- | --- |
| Q1 | 对话内图表默认渲染还是默认源码？ | 默认渲染（与设定面板一致） |
| Q2 | 是否提供「查看源码」切换？ | 提供（hover / 聚焦显示） |
| Q3 | 流式期间图表如何呈现？ | 先源码、静默 400ms 后绘制 |
| Q4 | 语法错误如何呈现？ | 源码 + 一行提示，不弹错误卡 |
| Q5 | AI 使用图表的频率约束？ | 每条回复最多 2 张，仅在纯文本表达力不足时使用 |
| Q6 | 提示词改动覆盖范围？ | `chat.system` + `chat.system.compact` + 剧作家模板 + 写工具字段描述，全部覆盖 |
| Q7 | 等级体系 / 势力的纯文本字段是否改为 Markdown 渲染？ | 本次不改（保持 `Textarea`），列为后续项 |
| Q8 | 对话内是否同时支持公式 / 高亮 / 下划线？ | 本次不做（仅标题、表格、图表） |

## 7 后续流程

UI 设计稿经用户审核批准 → 技术方案 + 独立子代理审核 → 测试用例 + 独立子代理审核 → TDD 实现 + 子代理 code review → 全量用例 + 真实 Electron（macOS / Windows）验证 → 总结；同步更新 `docs/implementation-boundaries.md` 与 `docs/requirements-traceability.json`。
