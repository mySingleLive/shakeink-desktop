# 622 AI 对话消息降噪与失败色调 · 测试用例（v2）

> 依据：`docs/622-chat-message-tone-plan.md`（v2，含 M1–M4 修订）、`design/chat-message-tone/index.html`（已批准 UI）。
> v2 修订：按独立审核 `docs/622-chat-message-tone-test-cases-review.md` 的 10 项必须修正逐条处理。

## 0. 环境前置与夹具约定

- **Node 版本**：仓库要求 `engines.node: ">=24 <25"`。本机默认 `node` 为 v20.20.2（Node 20 下全量单元用例产生 383 个 `Promise.withResolvers is not a function` 假失败）。所有验证命令必须在 Node 24 下执行：`export PATH="/Users/dt_flys/.nvm/versions/node/v24.18.0/bin:$PATH"`。
- **git**：使用 `/usr/bin/git`（`/usr/local/bin/git` 为坏二进制）。
- **单元导入写法**：在 `.test.ts` 内用相对路径具名导入，如 `import { summarizeOutput } from "../../src/components/chat/types"`；运行 `node --import tsx --test tests/unit/chat-message-tone.test.ts`。（`node -e` 探测式 ESM 具名导入会因 CJS 语义失败，与用例可行性无关。）
- **依赖的新模块**：本组用例依赖待新建的 `src/lib/chat-message-text.ts`（`isTechnicalMessage` / `readableMessage` / `INTERNAL_FAILURE_SUMMARY` / `TECHNICAL_FIELD_PLACEHOLDER`）。用例先于实现；`INTERNAL_FAILURE_SUMMARY` 从 `src/components/chat/types.ts` 的再导出路径导入，同时验证兼容性。
- **浏览器夹具（新建）**：现有 `tests/browser` 无任何用例引用 `ToolCallCard`，夹具需新写。范式同 `tests/browser/chat-empty-state.test.ts`（esbuild + postcss/tailwind + playwright-core）。
  - **主题固定**：在 `<html>` 上显式加/去 `ink` 类固定应用主题，不依赖系统外观。
  - **剪贴板**：`browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] })`（先例见 `tests/browser/monaco-text-context.test.ts:57`），否则 `navigator.clipboard.writeText` 抛 `NotAllowedError` 并击穿 `pageerror` 断言。
  - **接口**：全部由本地 `fetch` 桩提供，无监听服务、无模型、无 Key。
- **证据落点**：浏览器证据写入 `docs/evidence/chat-message-tone/`；核心用例证据由 `scripts/test-core.mjs` 写入 `docs/evidence/implementation-01/`（该脚本不覆盖浏览器证据目录）。

## 1. 单元用例（`tests/unit/chat-message-tone.test.ts`）

### 1.1 判定规则 `isTechnicalMessage`

| ID | 输入 | 期望 | 覆盖规则 |
| --- | --- | --- | --- |
| U-01 | Zod 多行 issue JSON（`[\n  {\n    "expected": "number",\n    "code": "invalid_type", … ]`） | true | 规则 1 |
| U-02 | 紧凑 JSON 对象 `{"code":"invalid_type","path":["importance"]}` | true | 规则 1 |
| U-03 | JSON 数组字符串 `[]` | true | 规则 1 |
| U-04 | `"123"`（可解析但结果为标量） | true | 规则 1 不命中 → 规则 3 命中 |
| U-05 | `"\\"世界线不存在\\""`（可解析为中文字符串字面量） | false | 规则 1 不命中、规则 2 不命中、含中文 |
| U-06 | 调用栈文本（换行缩进 `at ` + `node_modules/`） | true | 规则 2 |
| U-07 | 仅含 `node_modules/` 的文本 | true | 规则 2 |
| U-08 | `"code": ` 带空格变体（`字段 "code": 缺失`） | true | 规则 2 |
| U-09 | 含中文且夹带 `"path":` / `"expected":` | true | 规则 2 |
| U-10 | 纯英文报错 `Invalid input: expected number, received string` | true | 规则 3 |
| U-11 | `“夺舍失败，元婴被囚”的世界线不存在` | false | 人话保留 |
| U-12 | `已存在同名或同序号的记录，请换个名称，或重新读取现状后重试` | false | 人话保留 |
| U-13 | 空串 `""` | false | 空串视为无内容（方案 2.1 规则 3 前置「非空字符串」） |
| U-14 | 非字符串：`undefined` / `null` / `123` / `{}` / `[]` | false | 非字符串入参 |

### 1.2 `readableMessage`

| ID | 输入 | 期望 |
| --- | --- | --- |
| U-15 | 技术原文 | `内部步骤未完成` |
| U-16 | 中文人话 | 原样返回 |
| U-17 | 技术原文 + 自定义 fallback `"自定义兜底"` | `自定义兜底` |
| U-18 | 非字符串 | 默认 fallback |

### 1.3 `summarizeOutput`

| ID | 输入 | 期望 |
| --- | --- | --- |
| U-19 | `{ ok:false, message: Zod JSON }` | `{ ok:false, summary:"内部步骤未完成" }` |
| U-20 | `{ ok:false, code:"TOOL_INPUT_INVALID", internal:true, message:"工具参数无效，本步未执行" }` | 保持 `内部步骤未完成`（既有行为不变） |
| U-21 | `{ ok:false, message:"“夺舍失败，元婴被囚”的世界线不存在" }` | `ok:false` 且文案原样 |
| U-22 | `{ ok:true, message:"已保存" }` | `ok:true` 且文案原样（成功分支人话不净化） |
| U-23 | `{ ok:true, message: Zod JSON }` | `{ ok:true, summary:"执行完成" }`（成功分支技术原文回退既有默认文案） |
| U-24 | 读工具成功摘要（`getOutline` / `getChapterContent` / `listCharacters`） | 与改动前一致 |

### 1.4 展开区字段

| ID | 输入 | 期望 |
| --- | --- | --- |
| U-25 | `toolInputFields("原始 JSON 字符串")` | 单字段 `参数`，值为 `参数未能解析（技术细节已隐藏）` |
| U-26 | `toolInputFields({ name:"甲" })` / `toolInputFields(null)` / `toolInputFields([1,2,3])` | 字段列表不变 / `[]` / 非对象非字符串入参保持既有呈现（不隐藏） |
| U-27 | `toolOutputFields({ ok:false, message: Zod JSON })` | `结果` 字段值为 `内部步骤未完成` |
| U-28 | `toolOutputFields({ ok:true, result:"{...JSON...}" })` | 该字符串字段值为 `（技术细节已隐藏）` |
| U-29 | `toolOutputFields` 中的对象 / 数组 / 中文长文本字段 | 字段值原样保留（键名清单、条数、文本预览由 `FieldValue` 渲染，净化不介入）；`hidden` 为 false |
| U-31 | 字符串数组字段（`tags: ["draft","final"]`） | 不参与净化（方案 §2.3：数组仍显示条数）；`hidden` 为 false |
| U-32 | 返回体含同名「结果」键（`{ ok:false, message, 结果:"另一项" }`） | 只有 message 字段用中性文案，另一字段按自身值处理（不靠 label 字面量串扰） |

### 1.5 兼容性

| ID | 项 | 期望 |
| --- | --- | --- |
| U-30 | 从 `src/components/chat/types.ts` 导入 `INTERNAL_FAILURE_SUMMARY` | 文案仍为 `内部步骤未完成` |

## 2. 浏览器组件用例（`tests/browser/chat-message-tone.test.ts`）

夹具实现为两个挂载入口（覆盖等价）：`mountChatTone`（真实 `ChatPanel` + 会话详情桩）与 `mountTonePanels`（按 `only` 渲染真实 `CandidateActionPanel` / `content/CandidatePanel` / `CandidateDrawCard` + `StoryTaskNavigationPanel`，含 `useCardSelection` 注入与候选/章节/评论/评分端点桩）。断言一律取 `getComputedStyle` 计算值。

### 2.1 工具行与展开区

| ID | 场景 | 期望 |
| --- | --- | --- |
| B-01 | 会话含失败工具调用，`output.message` 为 Zod JSON | 摘要文本 = `内部步骤未完成`；页面可见文本不含 `invalid_type`、`"expected"`、`{` |
| B-02 | 同上（玄墨，`<html class="ink">`） | 摘要与 ✕ 图标 `color` = `rgb(154, 145, 138)`；≠ destructive |
| B-03 | 业务失败工具调用（中文文案） | 文案原样可见；颜色同上 |
| B-04 | 成功工具调用（玄墨） | ✓ 图标 `color` = `rgb(124, 176, 131)`（success）；摘要文案不变 |
| B-05 | 展开失败工具行 | 出现 `技术细节已隐藏，可点右上角复制原始数据查看。`；`结果` 字段值 = `内部步骤未完成`；任一技术原文字段值 = `（技术细节已隐藏）`；不出现 JSON 原文；`复制原始数据` 按钮存在 |
| B-06 | 同 B-02（宣纸，`<html>` 无 `ink`） | 颜色 = `rgb(125, 113, 87)` |
| B-10 | ≥2 条 internal 失败 | 仍折叠为 `有 N 个内部步骤未完成`（既有降噪不回归） |
| B-11 | 子代理中断行（工具名 `requestAIReview`、`status !== "done"`、`ok === false`） | 文案不变；颜色 `rgb(154, 145, 138)` |

### 2.2 回合失败卡

| ID | 场景 | 期望 |
| --- | --- | --- |
| B-07 | `attempt.errorMessage` 为 JSON、`errorCode = "TOOL_FAILED"` | 标题 = `生成未完成`；正文 = 错误分类中文文案 `执行未完成，请核对状态后重试；持续出现请反馈`（**不是** `内部步骤未完成`，后者是工具行专用文案）；正文不含 `invalid_type` / `{`；标题与正文颜色 = muted-foreground；卡片 `border-*-color` 计算值 = `var(--border)` 计算值且 ≠ destructive 25% 混色 |
| B-08a | 用户停止类（`USER_STOPPED`）+ 中文人话 `errorMessage` | 中性卡文案原样 |
| B-08b | 用户停止类 + 技术原文 `errorMessage` | 正文被净化为中性文案，不出现 JSON 原文 |

### 2.3 ⚠ 与其余颜色位置

| ID | 场景 | 期望 |
| --- | --- | --- |
| B-09 | 候选操作面板硬检查提示行（带 ⚠；需注入 `useCardSelection` selection + 候选/章节端点桩 + 会话带 `novelId`） | 该行 `color` = `rgb(217, 164, 91)`（玄墨 warning）；同面板 `未通过检查` 徽标仍为 destructive |
| B-12 | 内容面板 `content/CandidatePanel` 的 ⚠ 行 | 行文字 `color` = `rgb(217, 164, 91)`；容器背景为 warning 6% 混色（不再是 destructive 6%）；同面板 `（超档）` 仍为 destructive |
| B-14 | 原始字符串入参（`input` 为字符串）与含独立技术原文字段的输出 | 展开区出现 `参数未能解析（技术细节已隐藏）` 与 `（技术细节已隐藏）`；不出现原文；`ok:true` + 技术原文的工具行摘要为 `执行完成` |
| B-13 | 其余 5 处消息类颜色：`CandidateActionPanel` 读取失败（`:247`）、选项错误说明（`:304`）、`actionError`（`:319`）、`CandidateDrawCard` `wordError`（`:251`）、`StoryTaskNavigationPanel` 错误提示（`:122`） | 每处 `color` = `rgb(154, 145, 138)`（玄墨 muted-foreground） |

> B-09 / B-12 / B-13 若本期夹具无法覆盖某一项，必须在验证文档中标注「待夹具补齐，未执行不计通过」，不得以未执行项宣称通过。

## 3. 回归与边界

| ID | 项 | 期望 |
| --- | --- | --- |
| R-01 | 模型侧工具结果不变 | `src/lib/ai/planning-tools.ts`、`src/lib/chat-stream.ts`、`src/lib/chat-parts.ts` 无改动。基线取实施前工作区状态（本机工作区已有与 622 无关的未提交改动，核对时须排除） |
| R-02 | 回合终态判定不变 | `finalizeAttempt` / `unresolvedToolFailures` 无改动 |
| R-03 | 复制出口 | 点击 `复制原始数据` 后写入剪贴板的内容 = `JSON.stringify({ input, output }, null, 2)` 原始值；点击 `复制错误详情` 后写入 = 原始 `message.error`（含 JSON 原文） |
| R-04 | B 类语义红 | 缺失/未通过徽标、失败圆点、删除标签、停止按钮、字数超档标注仍为 destructive |
| R-05 | 类型检查 | Node 24 下 `npm run typecheck` 通过 |
| R-06 | 核心用例 | 622 新增用例全部通过；`npm test` 不新增失败。既有基线：Node 24.18.0 下 52 项失败（`lotm-import-audit` 22、`release-optimization` 8、`work-lease-main-review` 文件级超时等），全部在 622 范围外 |
| R-07 | 台账 | 验收后把 622 条目登记进 `docs/requirements-traceability.json`（含证据路径与据实状态） |

## 4. 不作为通过依据

- 平台外观（macOS 深浅色）切换；模拟接口响应；仅对源码字符串做断言。
- 夹具内固定**应用主题**（`.ink` / `.paper`）属组件级证据，不在此列。

## 5. 真实目标系统待验收

- 在真实 Electron 中复现「工具入参校验失败」需要一次真实模型回合；本轮不具备真实供应商端点，该路径的原生验收据实保留待验收，不以组件证据替代。
