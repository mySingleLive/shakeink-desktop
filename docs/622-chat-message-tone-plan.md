# 622 AI 对话消息降噪与失败色调 · 技术方案（v2）

> 依据：`docs/622-chat-message-tone-research.md`（调研）、`design/chat-message-tone/index.html`（UI 设计稿）。
> **UI 审核：2026-12-08 用户「UI 审核通过，继续」**，批准 D1–D6 全部推荐项。
> 范围：仅展示层。不改模型侧收到的工具结果、不改回合终态判定、不改服务层工具返回。
>
> **v2 修订（独立审核 `docs/622-chat-message-tone-plan-review.md` 的 4 项必须修正）**
> - M1：补入遗漏的 ⚠ 渲染入口 `src/components/content/CandidatePanel.tsx:198-200`。
> - M2：回合失败卡正文改为「分类文案优先 + 净化兜底」，避免标题与正文语义错配。
> - M3：展开区对**所有**字符串字段值做技术原文判定；成功摘要行命中技术原文时回退既有文案「执行完成」。
> - M4：验证命令改为可执行且不写盘的组合，并说明浏览器夹具为新建。
> - 建议项：`JSON.parse` 加 try/catch；模块定位改为「纯模块、本轮仅前端调用」；验收后登记台账。

## 1. 已批准的设计决策

| # | 决策 | 批准口径 |
| --- | --- | --- |
| D1 | 失败色调 | 消息类红字统一 `muted-foreground`；失败由 ✕ 形状表达 |
| D2 | 技术原文替代文案 | 复用既有「内部步骤未完成」，不新增文案 |
| D3 | 原始数据出口 | 保留「复制原始数据 / 复制错误详情」，界面不渲染原文 |
| D4 | 改造范围 | A 类全部消息类红字（10 处） |
| D5 | 回合失败卡标题 | 「生成失败」→「生成未完成」，卡片改用中性样式 |
| D6 | ⚠ 类消息色调 | 带 ⚠ 的提示用警告黄 `text-warning`；不带 ⚠ 的失败类消息仍为淡灰 |

## 2. 改动清单

### 2.1 新增纯模块 `src/lib/chat-message-text.ts`

纯模块：无 React、无服务端依赖（不 import prisma / next/server）。**本轮仅前端展示层调用，无服务端调用点。**

```ts
export const INTERNAL_FAILURE_SUMMARY = "内部步骤未完成"
export const TECHNICAL_FIELD_PLACEHOLDER = "（技术细节已隐藏）"
export function isTechnicalMessage(value: unknown): boolean
export function readableMessage(value: unknown, fallback?: string): string
```

判定顺序（命中任一即判为技术原文）：

1. 整串去空白后 `JSON.parse` **在 try/catch 内**解析成功，且结果为对象或数组（解析抛错则继续后续规则）。
2. 含 JSON / 校验 / 调用栈特征：`"code":`、`"expected":`、`"path":`（容忍冒号前后空格）、`invalid_type`、`invalid_union`、`invalid_enum_value`、`too_small`、`too_big`、`unrecognized_keys`、`ZodError`、`PrismaClient`、`node_modules/`、换行后缩进的 `at ` 栈帧。
3. **非空字符串**且不含任何中文字符（`[\u4e00-\u9fff]`）——沿用 `chat-stream.ts:105`、`use-agent-chat.ts:663` 既有的「含中文才透传」口径。空串视为无内容，判为非技术原文（用例 U-13 固定该语义）。

`readableMessage(value, fallback = INTERNAL_FAILURE_SUMMARY)`：非字符串或判定为技术原文时返回 `fallback`，否则原样返回。

### 2.2 `src/components/chat/types.ts`

- `INTERNAL_FAILURE_SUMMARY` 迁入新模块并在此**再导出**，既有导入方不受影响（当前仅本文件使用）。
- `summarizeOutput`（`types.ts:575`）：
  - `ok === false` 且 `isInternalToolCall` → 保持现状（中性文案）。
  - `ok === false` 且文案为技术原文 → `{ ok: false, summary: INTERNAL_FAILURE_SUMMARY }`。
  - `ok === false` 且文案为人话 → 原样返回（仅颜色变化）。
  - `ok === true` 且文案为技术原文 → `{ ok: true, summary: "执行完成" }`（复用本函数既有的默认文案，不新增文案）。
  - `ok === true` 且文案为中文人话 → 原样返回（不误伤结构化摘要）。
  - `planning-tools` 成功返回无 `message` 字段的既有行为不在本次范围。

### 2.3 `src/components/chat/ToolCallCard.tsx`

- 失败摘要（`:130`）：`line-clamp-2 text-destructive` → `line-clamp-2 text-muted-foreground`（与 `internal` 分支合并为同一呈现；净化后的短文案不会折行，`line-clamp-2` 保留不影响视觉）。
- 失败态 ✕（`:143`）：始终 `text-muted-foreground`，去掉 `internal` 条件分支。
- 展开区（`:67` `outputFields`、`:88` `toolInputFields`、`FieldValue`）：
  - `input` 为字符串（SDK 入参解析失败的原始载荷）→ 「参数」字段显示「参数未能解析（技术细节已隐藏）」，不再截断 2000 字渲染原文。
  - 调用失败且 `output.message` 为技术原文 → 「结果」字段显示 `INTERNAL_FAILURE_SUMMARY`。
  - **所有字段的字符串值**（不论调用成功失败）命中技术原文判定 → 该字段值显示 `TECHNICAL_FIELD_PLACEHOLDER`（muted 灰）；对象仍显示键名清单、数组仍显示条数、成功调用的中文内容预览不受影响。
  - 为便于单元测试，`outputFields` 导出为 `toolOutputFields`（行为不变，仅加 `export`）。
  - 出现任一净化字段时，在展开区追加一行说明「技术细节已隐藏，可点右上角复制原始数据查看。」；右上角「复制原始数据」按钮与复制内容（原始 `input`/`output`）不变。

### 2.4 `src/components/layout/ChatPanel.tsx`

- 回合失败卡（`:795-806`）：`border-destructive/25 bg-destructive/6` → `border-border bg-muted/40`；标题 `text-destructive` → `text-muted-foreground`（AlertCircle 同色）；正文 `text-foreground/80` → `text-muted-foreground`。
- **正文取值（M2）**：`readableMessage(errorClassified?.message ?? message.error)`。`classifyWireError`（`error-classification.ts:303`）已保证「无中文原文 → 替换为该分类的中文兜底文案」，因此正文与标题同源、不会语义错配，也不会出现技术原文；`readableMessage` 作为兜底安全网。
- 用户停止类中性卡（`:775-793`）正文同样改为 `readableMessage(message.error)`（正常中文文案不受影响）。
- 标题回退文案（`:799`）：「生成失败」→「生成未完成」。`ERROR_CARD_TITLES`（墨滴余额不足 / 网络异常 / 生成超时 / 执行异常 等）与「已停止 / 生成中断」不变。
- 「复制错误详情」仍复制原始 `message.error`（D3）。

### 2.5 颜色改动

| 文件:行 | 改动 |
| --- | --- |
| `SubAgentRow.tsx:194` | `text-destructive` → `text-muted-foreground` |
| `CandidateActionPanel.tsx:238` | ⚠ 硬检查提示行 → `text-warning`（D6） |
| `CandidateActionPanel.tsx:247` | 读取候选状态失败 → `text-muted-foreground` |
| `CandidateActionPanel.tsx:304` | 选项下方错误说明（`tone === "err"`）→ `text-muted-foreground` |
| `CandidateActionPanel.tsx:319` | `actionError` → `text-muted-foreground` |
| `CandidateDrawCard.tsx:251` | `wordError` → `text-muted-foreground` |
| `StoryTaskNavigationPanel.tsx:122` | 错误提示 → `text-muted-foreground` |
| `content/CandidatePanel.tsx:198-200`（M1） | 候选稿内容面板的 ⚠ 硬检查提示行 → `text-warning`；其容器 `bg-destructive/6` → `bg-warning/6` 保持整块色调一致。同文件 `:191` 的「（超档）」属 B 类保持红色；`:213` 的 `detailQuery.error.message` 位于内容面板而非对话区，不在本次范围 |

### 2.6 明确不改

- B 类语义红：叙事检查「缺失」徽标、候选稿「未通过检查」徽标、计划/流程失败圆点、暂存「删除」标签与撤销悬停、发送/停止主按钮、候选卡与候选面板的字数超档标注。
- `NarrativeCheckCard.tsx:134` 的「⚠ 待处理」已是 `text-warning`，不动。
- `CandidateActionPanel.tsx:241` 的「△ 软检查提示」保持 `text-muted-foreground`。
- 服务层 `planning-tools.ts`、`chat-stream.ts`、`chat-parts.ts` 的失败语义与回合终态判定。
- 面板内（候选操作面板、任务导航面板、换一批设置、候选内容面板）的错误**文案**不做净化，只改颜色：这些文案来自本应用接口的固定中文或网络错误，不承载工具 JSON。
- **已知边界（代码评审 S-1）**：`summarizeOutput` 的裸字符串输出分支（`typeof output === "string"`）不做净化。当前 `src/lib/ai/tools.ts` 的空态返回均为中文，该分支不会露出技术原文；若将来有工具返回裸非中文字符串需另行处理。
- **已知边界（代码评审 S-5）**：`content/CandidatePanel.tsx` 的操作失败提示与 `content/SubAgentPanel.tsx` 的子代理错误卡仍为 destructive 配色——它们位于内容面板而非对话区，不在本轮已批准范围内。

## 3. 风险与控制

| 风险 | 控制 |
| --- | --- |
| 误判人话为技术原文 | 规则只认 JSON / 校验特征 / 无中文；中文业务文案原样保留 |
| 成功路径漏网 | 展开区所有字符串字段统一判定；成功摘要命中技术原文回退「执行完成」 |
| 标题与正文语义错配 | 正文取 `classifyWireError` 的分类文案，与标题同源 |
| 模型自愈受影响 | 只改展示层，模型侧 tool result 不变 |
| 原始信息丢失 | 复制出口保留，复制内容仍为原始数据 |
| 失败与成功难以区分 | 保留 ✕ / ✓ 图标形状差异；成功行不变 |
| 与设计稿措辞差异 | 设计稿案例 4「改后」正文已按 M2 同步为分类文案；净化后短文案不折行，`line-clamp-2` 保留 |

## 4. 测试策略

- **单元**（`tests/unit/chat-message-tone.test.ts`）：判定规则（含紧凑 JSON 形态、`JSON.parse` 异常路径）、`readableMessage`、`summarizeOutput` 失败三分支与成功技术原文回退、`toolInputFields` 字符串入参净化、`INTERNAL_FAILURE_SUMMARY` 再导出兼容。
- **浏览器组件证据**（`tests/browser/chat-message-tone.test.ts`，**新建夹具**：现有 `tests/browser` 无任何用例引用 `ToolCallCard`）：esbuild + tailwind 打包真实 `ChatPanel`（含真实 `ToolCallCard` / `WorkLogRows` / `SubAgentRow` / `CandidateActionPanel`），Chromium 渲染，会话数据经本地 fetch 桩注入；断言可见文本、计算颜色、展开区净化与复制出口。
- **不作为通过依据**：模拟接口、主题外观切换、仅源码字符串断言。

## 5. 验证方式（可执行命令）

**环境前置**：仓库 `package.json` 要求 `engines.node: ">=24 <25"`。本机默认 `node` 为 v20.20.2（Node 20 下全量单元用例会产生 383 个 `Promise.withResolvers is not a function` 假失败），验证必须在 Node 24 下执行：`export PATH="/Users/dt_flys/.nvm/versions/node/v24.18.0/bin:$PATH"`。`git` 需用 `/usr/bin/git`（`/usr/local/bin/git` 为坏二进制）。

1. `npm run typecheck`。
2. `node --import tsx --test tests/unit/chat-message-tone.test.ts`。
3. `node --import tsx --test --test-force-exit --test-concurrency=1 tests/browser/chat-message-tone.test.ts`。
4. 全量核心：`npm test`（= `tests/unit` + `tests/integration`，**不写盘**）。判定口径为「622 新增用例全过，且不新增失败」——Node 24.18.0 下既有基线为 52 项失败（`lotm-import-audit` 22、`release-optimization` 8、`work-lease-main-review` 文件级超时等），全部在 622 范围外。需要落证据时再单独执行 `node scripts/test-core.mjs`，该脚本会写入 `docs/evidence/implementation-01/`。
5. 验收后把 622 条目登记进 `docs/requirements-traceability.json`（含证据路径与据实状态）。
6. 真实目标系统：真实 Electron 中复现「工具入参校验失败」需要一次真实模型回合；本轮不具备真实供应商端点，该路径的原生验收据实保留待验收，不以组件证据替代。
