# 621 测试用例独立审核记录（v1）

- 审核者：独立子代理（verifier），**只读**，未修改仓库任何文件
- 日期：2026-12-07
- 审核对象：`docs/621-local-small-model-flow-test-cases.md`（v1），对照方案 v4
- 审核方式：通读两份文档 + 对照源码核实（`model-authorization.ts`、`model-service.ts`、`context-budget.ts`、`context-compression.ts`、`context-protection.ts`、`compact-tools.ts`、`tool-compatible-model.ts`、`chat/route.ts`、`ModelConfigurationDialog.tsx`、`prisma/seed-templates.ts`）+ **实跑**既有测试确认基线状态。

## 审核结论

**不通过** —— 用例覆盖了 v4 的绝大部分组件（授权矩阵、预算、截断、精简档、面板链路、E2E 骨架都在），但存在 **4 项阻断级缺陷**：2 处数值期望与方案自身算术矛盾（按方案实现则用例必然失败）、1 处预算口径与最小可用窗口冲突、1 处基线证据与实际文件不符；另有 16 项方案条款在用例中找不到可判定落点。

## 阻断项

1. **LSM-U65 期望值与判据 2 算术矛盾**。`W=32768, actual=17162, expected=22000` → `half=16384`，带 `[14745.6, 18022.4]` 含 17162；`window×0.15 = 4915.2`；`|22000−16384| = 5616 > 4915.2` → 函数返回 `true`，而用例要求 `false`。要让其为 `false`，`expected` 须落在 `[11468.8, 21299.2]`（建议 `expected = 20000`）。LSM-U64 / LSM-U66 复算与期望一致。
2. **LSM-U89「13 件 6624 ≤ toolBudget」与 v4 公式矛盾且件数应为 14**。按 v4 公式 32K：`safeInputBudget = 17554` → `remaining = 17554 − 2700 − 2500 = 12354` → `toolBudget = max(1568, min(16000, 5559)) = 5559`，而 6624 > 5559。`6624` 是 v2 旧实测（目录仍内嵌）；v4 懒加载后 14 件核心实测 ≈4690 ≤ 5559。件数应为 14（v4 名单含 `listCreationTools`、不含 `startNovelFromChat`）。
3. **LSM-U57 / LSM-U98 的「16K → 8571」与最小可用窗口 16384 冲突**。8571 对应 **W=16000**；而 C6.7 规定 `W < 16384` 直接拒绝。真正的最小可用窗口 16384 的安全预算是 **8777**，未被任何用例固定。
4. **§5 基线证据与实际文件不符**。`docs/evidence/621-local-small-model-evidence/` 当时只有 `baseline-core.tap`（914 B，内容为 BDC01/BDC02/BDC03 四个子测试），**不含 CLM-I08**，且无 `baseline-core-summary.json`——§5 的「逐名比对」在当前基线产物上不可执行。底层事实成立（实跑确认 CLM-I08 红）。

## 中等问题

- **A 文档自洽与时效**：头部标注方案 v3 / 两轮审核，与正文 v4 不一致；§9「8K 按降级模式」与 C6.7 矛盾；§8 台账 ID 与实际不符（含 `LSM-U25b` 与合并用例）。
- **B 方案条款无可判定落点（16 项）**：C1 授权出口 / 5 秒超时 / 256 KB 上限 / 成功 TTL 10 分钟；C2 `content` 数组拼接 / `temperature·top_p·stop` 映射 / 适配异常不静默回退；C3 `W` 下限 2048 与无 `context_length` 兜底；C4 路由错误码与文案、custom TEXT 探测失败分支；C6.3 16K 中层工具去留与大窗口不变；C6.4 归档引用格式；C6.5 `maxSummaryTokens` 本地派生与摘要窗口校验；C6.6 收缩顺序与确定性；C6.7 推荐窗口标注；C7 `content-improvement.ts` / `selection-ai.ts`；C5「其余保持 `HTTP_<status>`」与不回显原文。
- **C 安全矩阵遗漏**：路径精确性变体（`/api/chat/`、`/api//chat`、`/api/chat%20`、`/API/CHAT`、`/api/chat;`）、方法限定、端点自身带 query。
- **D §6 遗漏回归面**：`tests/unit/model-service.test.ts`（C5 宿主）、`tests/unit/model-configuration.test.ts`（C8）。实跑确认二者及邻接文件 62/62 绿，且全仓无「64K」文案断言。
- **E 可判定性**：LSM-U62/U63 未钉 `native`/`window`（判据 2 可能叠加命中）；实测数字（names-only ≈413、toolMin ≈1568、活跃集 6624）无证据文件承载，建议改上界断言。

## 核实过但无问题的点（摘要）

- **CLM-I08 现状＝红已实跑确认**：`# tests 9 / # pass 8 / # fail 1`，错误 `模型接口请求失败（HTTP 400）`，栈经 `src/lib/ai/tool-compatible-model.ts:75`。
- **既有绿基线全部核实**：`creation-context.test.ts` 5/5、`model-authorization.test.ts` 15/15、`model-context-budget.test.ts` 1/1、`conversation-chat-lifecycle.test.ts` 3/3；`model-service / model-defaults-review / model-repository / onboarding-repository` 合计 62/62。
- **方案引用的源码行号准确**：`context-compression.ts:212`（`planSplit` 唯一调用点）、`chat/route.ts:263`（`loadContextProtection(..., contextWindow * 4)` 字节上限）、`route.ts:311-315`（首步 usage 写校准字段）、`model-authorization.ts:32-38`（`requestUrl` 无 native 分支）、`model-service.ts` 的 `start()`（先 `body.cancel()` 再整段替换）。
- **预算公式复算一致**：`reserveOutputTokens = min(32768, max(2048, floor(W×0.25)))`、`effectiveBudget = max(1024, W − reserve)`，与 17554 / 8571 / 4388 一一对应。
- **LSM-U70–U73 期望与实现一致**（含中文工具词补强）；`ModelConfigurationDialog.tsx:235` 的「64K」文案替换点真实存在；`prisma/seed-templates.ts:389/391` 的 `chat.system` 与 `variables: ["novelContext"]` 属实；`createAgentTools` 实测 97 个工具、活跃集 9008 / 目录 2043 复现。
- **证据纪律合规**：占位密钥、回环与保留域端点、非回环只作 stub、`mkdtemp` 隔离、受控端点标注为测试仪器、真实模型行为只由 `LSM-E*` 证明。

## v2 处置

见 `docs/621-local-small-model-flow-test-cases.md` §11（4 项阻断 + A/B/C/D/E 全部逐条处置）。
