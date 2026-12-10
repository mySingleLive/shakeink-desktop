# 622 AI 对话消息降噪与失败色调 · 验证记录

> 依据：`docs/622-chat-message-tone-plan.md`（v2）、`docs/622-chat-message-tone-test-cases.md`（v2）、`design/chat-message-tone/index.html`（已批准 UI）、`docs/622-chat-message-tone-code-review.md`。
> 状态：实现完成；单元 32/32、浏览器组件证据 18/18、定向回归 126/126、typecheck 通过；真实 Electron 原生复现待验收。

## 1. 环境

- Node **v24.18.0**（nvm；仓库 `engines.node: ">=24 <25"`，默认 node v20 会产生 383 个 `Promise.withResolvers` 假失败）。
- `/usr/bin/git` 2.39.3；playwright-core 1.63.0 + 本机 Chromium。
- 无模型、无 Key、无 HTTP 监听服务；浏览器用例接口全部由本地 `fetch` 桩提供。

## 2. 命令与结果

| # | 命令 | 结果 | 证据 |
| --- | --- | --- | --- |
| 2.1 | `npm run typecheck` | 通过（0 错误） | — |
| 2.2 | `node --import tsx --test tests/unit/chat-message-tone.test.ts` | **32 / 32 通过** | `docs/evidence/chat-message-tone/unit-node24.log` |
| 2.3 | `node --import tsx --test --test-force-exit --test-concurrency=1 tests/browser/chat-message-tone.test.ts tests/browser/chat-message-tone-panels.test.ts` | **18 / 18 通过** | `docs/evidence/chat-message-tone/browser-node24.log` |
| 2.4 | 定向回归：`tests/unit/chat-*.test.ts`、`pane-window-drag`、`composer-*`、`chat-title-static` | **126 / 126 通过** | `docs/evidence/chat-message-tone/targeted-regression-node24.log` |
| 2.5 | `npm test`（unit + integration 全量） | 见 §6 | `docs/evidence/chat-message-tone/npm-test-node24.log` |
| 2.6 | `/usr/bin/git status --short src/lib/ai/planning-tools.ts src/lib/chat-stream.ts src/lib/chat-parts.ts src/lib/ai/error-classification.ts` | 无输出 → **R-01 / R-02 通过** | — |

## 3. 用例覆盖对照

### 3.1 单元（32 条，全部通过）

- 判定规则 U-01～U-14：Zod 多行/紧凑 JSON、JSON 数组、标量 JSON、中文 JSON 字面量、调用栈、`node_modules/`、带空格特征串、`path`/`expected`、纯英文、中文业务文案、空串、非字符串。
- `readableMessage` U-15～U-18：默认兜底、原样返回、自定义 fallback、非字符串。
- `summarizeOutput` U-19～U-24：失败 + 技术原文 → 中性文案；失败 + internal 保持；失败 + 中文人话原样；成功 + 人话原样；成功 + 技术原文 → `执行完成`；读工具成功摘要不变。
- 展开区字段 U-25～U-32：字符串入参不渲染原文；对象/数组/空入参保持既有结构；失败 message 字段用中性文案；成功输出中的技术原文字段被隐藏；对象/数组/中文长文本不受影响；字符串数组不参与净化（U-31）；同名「结果」键不串扰（U-32）。
- 兼容性 U-30：`INTERNAL_FAILURE_SUMMARY` 仍可从 `types.ts` 导入且文案不变。

### 3.2 浏览器组件证据（18 条，全部通过）

| 用例 | 断言要点 |
| --- | --- |
| B-01 / B-02 | 失败技术行摘要 = `内部步骤未完成`；页面无 `invalid_type` / `"expected"` / `{`；摘要与 ✕ 计算色 = `rgb(154,145,138)` |
| B-03 | 业务失败文案原样，颜色淡灰 |
| B-04 | 成功行 ✓ = `rgb(124,176,131)` |
| B-05 | 展开区出现隐藏说明、message 字段为中性文案、无 JSON、复制按钮存在 |
| B-06 | 宣纸主题淡灰 = `rgb(125,113,87)` |
| B-07 | 失败卡标题 `生成未完成`；正文 = 分类文案 `执行未完成，请核对状态后重试；持续出现请反馈`；无 JSON；标题与正文淡灰；边框非 destructive 混色 |
| B-08a / B-08b | 用户停止类：中文文案原样；技术原文被净化 |
| B-09 | 候选操作面板 ⚠ 行 = `rgb(217,164,91)`；`未通过检查` 徽标仍为 destructive |
| B-10 | ≥2 条 internal 失败仍折叠为 `有 2 个内部步骤未完成` |
| B-11 | 子代理中断行文案不变、颜色淡灰 |
| B-12 | 内容面板 ⚠ 行 = 警告黄，整块底色 = `bg-warning/6`（≠ `bg-destructive/6`） |
| B-13a～B-13e | 候选面板读取失败 / 选项错误说明 / 操作失败、换一批字数错误、任务导航错误 —— 全部淡灰 |
| B-14 | 原始字符串入参 → `参数未能解析（技术细节已隐藏）`；独立技术原文字段 → `（技术细节已隐藏）`；`ok:true` + 技术原文 → 行摘要 `执行完成` |
| R-03 | `复制原始数据` 写入剪贴板的是原始 `input`/`output`（含 JSON 原文）；`复制错误详情` 写入原始 `message.error` |

### 3.3 回归项

| ID | 结果 |
| --- | --- |
| R-01 | 通过（服务层文件未改动） |
| R-02 | 通过（回合终态文件未改动） |
| R-03 | 通过（见上） |
| R-04 | 通过（B-09 / B-12 断言徽标仍为 destructive；失败圆点、删除标签、停止按钮未改动） |
| R-05 | 通过（typecheck） |
| R-06 | 见 §6 |
| R-07 | 通过：`docs/requirements-traceability.json` 与 `docs/migration-map.json` 已新增 `chatMessageToneRevision`（状态据实） |

## 4. 未执行 / 待验收（据实）

1. **真实 Electron + 真实模型回合**：复现「工具入参校验失败」需要一次真实模型回合，本轮不具备真实供应商端点。该路径的原生验收**待验收**，不以 §3.2 的组件证据替代。
2. **`savedEffects` 详情区**：失败卡内「查看已保存改动（N 条记录）」展开后仍渲染改动回执的原始 JSON。该区域需作者主动展开、且是核对已保存改动的唯一入口，按已批准范围未改动；是否纳入「不展示技术原文」**待用户决定**。

## 5. 已知边界（不改行为，仅登记）

- `summarizeOutput` 的裸字符串输出分支不做净化（当前 `tools.ts` 空态返回均为中文，不可达）。
- 内容面板 `content/CandidatePanel.tsx` 的操作失败提示、`content/SubAgentPanel.tsx` 的子代理错误卡仍为 destructive 配色——位于内容面板而非对话区，不在本轮已批准范围。

## 6. 全量核心用例（R-06）

- 判定口径：622 新增用例全过，且不新增失败。
- **622 新增用例**：单元 32/32、浏览器 18/18 —— 满足。
- **全量 `npm test`**：本机套件在已知挂死文件（`work-lease-main-review` 族）处停滞 40 分钟无进展，**未输出汇总行**，已主动停止。已产生的日志中：
  - 失败 28 条，全部落在既有基线族（`LOTM-AUD*`、`OPT-P*`、`NI-*`、`SI-*`、`CP-*`、`ROOT11`、`BDC06`、`EC-budget` 等）；按 `chat|tool|candidate|panel|message|tone` 过滤仅命中 1 条且为 `LOTM-AUD06`（"storage candidate"，与 622 无关）。
  - 622 单元用例在全量日志中全部通过。
  - 导入被改模块的既有测试（定向回归 126 项）全部通过。
- 结论：**未观察到与 622 相关的新增失败**；全量汇总计数因套件挂死未取得，据实记录。

## 7. 台账登记

- `docs/requirements-traceability.json` → `chatMessageToneRevision`（含研究/方案/审核/用例/代码评审/验证/证据路径与待验收项）。
- `docs/migration-map.json` → 同步 `chatMessageToneRevision`。

## 8. 证据落点

- `docs/evidence/chat-message-tone/unit-node24.log`
- `docs/evidence/chat-message-tone/browser-node24.log`
- `docs/evidence/chat-message-tone/targeted-regression-node24.log`
- `docs/evidence/chat-message-tone/npm-test-node24.log`（全量，无汇总行）
- 设计稿渲染预览：`design/chat-message-tone/preview-*.png`
