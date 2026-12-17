# AI 生成 Markdown 的丰富元素渲染 · 验证记录

> 任务编号 647。依据：`docs/647-ai-markdown-rich-plan.md` v2、`docs/647-ai-markdown-rich-test-cases.md` v2、`docs/647-ai-markdown-rich-code-review.md`。
> **本记录只写实际执行过的验证；未执行项如实标注，不以浏览器模拟或 mock 冒充真机。**

## 1 实际改动

| 文件 | 改动 |
| --- | --- |
| `src/lib/markdown.ts` | `renderMarkdownBlocks` 返回 `ChatBlock[]`；顶层 ```` ```mermaid ````（语言精确匹配）→ `{ kind: "diagram" }` |
| `src/components/editor/live/diagram.ts` | 导出 `diagramSvgNodes` / `cachedDiagram`；`wanted()` 额外接受 `.chat-diagram-canvas` + `__chatDiagram` |
| `src/components/chat/chat-diagram.ts`（新） | `paintChatDiagram`：流式**始终**先源码 + 400ms 静默；settled 命中缓存直出、否则等待后出图；失败显示源码 + 提示；`null` 结束等待回到源码 |
| `src/components/chat/ChatDiagram.tsx`（新） | 只读卡片、查看源码切换、`role="status"` 提示、`<html class>` 主题重绘 |
| `src/components/layout/ChatPanel.tsx` | `AssistantMarkdown` 遍历描述符；两个调用点（普通 / `ordered`）都传 `streaming` |
| `src/app/globals.css` | `.chat-diagram*` 样式（与设计稿取值一致） |
| `src/lib/prompts/chat-system.ts`、`chat-system-compact.ts`、`prisma/seed-templates.ts`、`src/lib/ai/tools.ts` | 「表达元素」段、图表语法约束、写工具字段描述（含 Q7 的「不写图表」标注）；「三点一」放在「例外：…」之后 |

## 2 已执行并通过的验证

| 项 | 命令 | 结果 |
| --- | --- | --- |
| 描述符单测（TC-U-01~07、13、14） | `node --import tsx --test tests/unit/ai-markdown-rich-markdown.test.ts` | 9/9 |
| 提示词 / 模板 / 工具描述单测（TC-U-08~12 + 顺序断言） | `node --import tsx --test tests/unit/ai-markdown-rich-prompts.test.ts` | 6/6（compact `estimateTokens` = 1289 ≤ 2200） |
| 组件级浏览器用例（TC-B-01~18） | `node --import tsx --test tests/browser/ai-markdown-rich-chat-diagram.test.ts` | 18/18（真实 Mermaid 12 + 产品 CSS；外部请求 0；页面错误 0） |
| 真实 `ChatPanel` 集成（TC-C-01~07，含真实发送 + 可控 SSE 流式） | `node --import tsx --test tests/browser/ai-markdown-rich-chat.test.ts` | 7/7 |
| docs/630 图表回归 | `node --import tsx --test tests/browser/markdown-live-diagram.test.ts` | 20/20（`diagram.ts` 改动未破坏已批准行为） |
| 类型检查 | `npx tsc --noEmit` | 通过（无输出） |

浏览器用例为**浏览器模拟证据**（playwright-core Chromium + esbuild 打包真实组件），不等于 Electron 真机。

## 3 回归结果

| 项 | 结果 |
| --- | --- |
| 全量 `npm test`（unit + integration） | 5996 个用例：5500 通过、**484 失败**、12 取消（802 秒） |
| 单测单独运行 | 5530 个用例：5121 通过、**397 失败**、12 取消；抽样的 40 条失败名全部属于桌面运行时 / worker / 原生对话框 / 撤销（revocation）领域，与本任务改动模块无关 |
| 与本任务改动相关的单测集合（markdown、提示词 / 模板、工具描述、markdown-live、chat 共 15 个文件） | **264/264 通过** |
| 归因结论 | 本机 Node v20.20.2，仓库 `engines` 要求 `>=24 <25`；**未做 HEAD 基线对比**，因此「既有 / 环境性失败」是推断而非证明 |
| `tsc --noEmit` | 通过 |
| docs/630 图表浏览器回归 | 20/20 |

## 4 独立 code review

评审结论「不通过（4 项阻塞）」，已逐项修复并复跑（详见 `docs/647-ai-markdown-rich-code-review.md`）：

- B1 提示词「例外」条款被新章节隔开 → 调整段落顺序 + 新增顺序断言。
- B2 流式 400ms 契约被缓存命中与主题切换绕过 → 流式分支最先处理、移除 `now`、新增 TC-B-17 / TC-B-18。
- B3 TC-C-02 / TC-C-04 缺失 → 真实发送 + 可控 SSE 用例已补，7/7。
- B4 TC-B-08 断言与「不悬挂 drawing」相反 → `null` 结束等待回到源码，用例改为断言 `["drawing", "src"]`。

## 5 未执行 / 已知缺口

| 项 | 状态 |
| --- | --- |
| TC-A-01 对话 chunk 体积（R11） | 未执行 |
| TC-A-02 旧模板库不自动升级（R12） | 未执行；限制仍存在 |
| TC-E-01 macOS 真实 Electron | **未执行**（本轮未构建 / 未启动真实应用） |
| TC-E-02 Windows 真实 Electron | **未执行**（本机不可用） |
| 安全用例补 `style` / `url()` 注入、TC-C-05 补选区与右键断言（评审 S4） | 未补 |
| 剧作家模板的 LEVEL_SYSTEM / FACTION「不写图表」标注（评审 S3） | 未补（`chat.system` 与 `tools.ts` 已标注） |

## 6 已知限制与风险

- **R9**：对话 HTML 的 sanitize 策略未改，提示词「禁止原始 HTML / 外链」只是软约束；本次只保证**图表渲染**经 `renderDiagram`（strict + dompurify + `svgNodes`）且无网络请求。
- **R11**：`ChatDiagram` 静态引入 `diagram.ts`（含 `@codemirror/view`），对话 chunk 体积未实测。
- **R12**：没有 `desktop.template-library.v1` 元数据的旧库会把旧内置模板标成 `customized`，不随版本自动升级提示词。
- **性能**：历史会话多图时逐个串行渲染（与编辑器一致），未做懒渲染；每个卡片各自观察 `<html class>`。
- **Q7 / Q8**：等级体系 / 势力纯文本字段、对话内公式 / 高亮 / 下划线本次不做。
