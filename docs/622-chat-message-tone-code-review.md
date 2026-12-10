# 622 实现代码独立评审（verifier）

> 评审对象：622 实现（`src/lib/chat-message-text.ts`、8 个组件改动、3 个新测试文件）。
> 评审方式：独立子代理（verifier），只读核对源码、运行 typecheck / 单元 / 浏览器用例 / 定向回归。
> 结论：**有条件通过**（3 项必须修正）。全部必须修正项已处理并复跑通过。

## 必须修正与处理

| # | 评审意见 | 证据 | 处理 |
| --- | --- | --- | --- |
| M-1 | 展开区对「字符串数组」过度净化：数组中任一元素无中文即整段隐藏并贴「技术细节已隐藏」，与方案 §2.3「数组仍显示条数」和已批准 U-29 冲突 | 实测 `toolOutputFields({ ok:true, message:"已保存", tags:["draft","final"] })` → tags 被替换为占位且 `hidden:true` | `isTechnicalFieldValue` 改为**只判字符串**；数组交回 `FieldValue` 的条数/内联分支。新增 U-31 固定该行为 |
| M-2 | 两条已批准的展示路径无浏览器覆盖：「参数未能解析（技术细节已隐藏）」与「（技术细节已隐藏）」占位；「成功 + 技术原文 → 执行完成」也只有单测 | 夹具中 `tc-tech` 的 `input` 是对象、`output` 只有 `message` 一个字段 | 夹具新增三条调用（`input` 为原始字符串、`output` 含独立技术原文字段、`ok:true` + 技术原文），新增 B-14 断言三条路径 |
| M-3 | 验收台账与证据未登记：`requirements-traceability.json` / `migration-map.json` 无 622 条目；浏览器证据未落盘 | grep `622` 零命中；`docs/evidence/` 无 `chat-message-tone/` | 浏览器、单元、定向回归与全量日志落盘 `docs/evidence/chat-message-tone/`；两份台账新增 `chatMessageToneRevision` 条目（状态据实：展示层已验证，真实 Electron 原生复现待验收） |

## 建议改进与处理

| # | 建议 | 处理 |
| --- | --- | --- |
| S-1 | `summarizeOutput` 裸字符串输出分支未纳入净化（当前不可达） | 登记为方案 §2.6 的已知边界，不改行为 |
| S-2 | 中性文案靠 `field.label === "结果"` 字面量匹配，同名键会串扰 | 改为内部 `neutral` 标记（不靠 label）；新增 U-32 固定 |
| S-3 | `failed` 仅由 `output.ok === false` 推导 | `toolOutputFields(output, failed)` 显式接收调用状态，组件传入 `failed`（`status === "error"` 或 `done` 且 `!ok`） |
| S-4 | `toolInputFields` 兜底条件是「不是普通对象」，数组入参会被整体隐藏 | 收紧为 `typeof input === "string"` 才隐藏；数组/标量保持既有呈现（U-26 补断言） |
| S-5 | 内容面板 `CandidatePanel.tsx` 操作失败提示、`SubAgentPanel.tsx` 子代理错误卡仍是 destructive | 不属本轮已批准范围，登记为方案 §2.6 已知边界 |
| S-6 | 已批准用例列出 5 个浏览器夹具，实现合并为 2 个 | 用例文档 §2 补注「实现为两个挂载入口，覆盖等价」 |

## 评审实测（评审时点）

| 检查 | 结果 |
| --- | --- |
| `npm run typecheck`（Node v24.18.0） | 退出 0 |
| 单元 `tests/unit/chat-message-tone.test.ts` | 30 / 30 |
| 浏览器两个文件 | 17 / 17 |
| 定向回归（`tests/unit/chat-*.test.ts`、`pane-window-drag`、`composer-*`、`chat-title-static`） | 124 / 124 |
| 范围纪律 | `planning-tools.ts` / `chat-stream.ts` / `chat-parts.ts` / `error-classification.ts` 无改动 |
| B 类语义红 | `src/components/chat/**` 剩余 7 处、`content/CandidatePanel.tsx:176/191` 均保持红色 |
| 产品代码未混入设计稿示例 | grep `夺舍失败|元婴被囚|合成助手正文|fixture` 在 `src/` 无命中 |

## 修正后复跑（本次收尾）

| 检查 | 结果 |
| --- | --- |
| `npm run typecheck` | 通过 |
| 单元 | **32 / 32**（新增 U-31、U-32） |
| 浏览器 | **18 / 18**（新增 B-14） |
| 定向回归 | **126 / 126** |

## 评审未验证项

1. 全量 `npm test` 的汇总计数：本机套件在已知挂死文件（`work-lease-main-review` 族）处停滞，未输出汇总行。已出现的失败全部落在既有基线族（LOTM-AUD / OPT-P / NI-* / SI-* / CP-* / ROOT11 / BDC06 等），无一条涉及 622 改动模块。
2. 真实 Electron + 真实模型回合的原生复现：无真实供应商端点，本轮不可验证。
