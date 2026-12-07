# 620 实现 —— 独立 code review 记录

- 审核者：独立子代理（verifier，只读，未修改任何文件）
- 日期：2026-12-07
- 结论：**有条件通过**——核心实现（空 Key 判定、换范围不沿用旧 Key、凭据边界、http 放行范围）经代码与实测探针核对成立，**无阻断级缺陷**；2 项中、3 项低。

## 1. 中等问题与处置

| # | 问题 | 证据 | 处置 |
| --- | --- | --- | --- |
| 中 1 | 本地模型首轮必被 `CONTEXT_SAFETY_BUDGET` 拦下；E2E 通过依赖把上限填成超过模型真实容量 | `src/lib/ai/context-budget.ts` 的 `reserveOutputTokens` / `effectiveBudget`；`src/lib/ai/prompt-budget.ts` 的 `assertPromptFits`；声明 32K 时有效预算 24576 < 估算 32148；`electron-ollama.json` 记录 `firstStepInputTokens=2050`、`promptEstimate=32148` | **部分采纳**：对话框「高级配置」补充说明「本地小模型首轮对话可能需要填更大的上限（如 64K）才能通过安全预算」；默认预算策略是否调整（按模型目录回填真实窗口 / 启用实测校准）属产品决策，已列为待用户决定事项，本轮未改。验证记录 §5.2 如实披露 |
| 中 2 | 方案文档行号大面积漂移（文档被台账引为实现依据） | 多处 `文件:行号` 因实现改动而失准 | **已采纳**：调研与用例文档改为「文件 + 函数锚点」引用，不再依赖行号 |

## 2. 低等问题与处置

| # | 问题 | 处置 |
| --- | --- | --- |
| 低 1 | 界面「可留空」与连接测试门禁自相矛盾：已保存 keyless 模型换端点后，连接测试要求「请重新输入 API Key」，而 keyless 模型无 Key 可填 | **已采纳**：`ModelConfigurationService.prepareAuthorization` 改为——无 Key 的 custom TEXT 草稿在范围已变时按**新的无 Key 范围**测试（没有旧凭据可沿用）；范围未变仍用保存的 Key（可能为空）；非 custom 仍 `SAVED_SCOPE_MISMATCH`。CLM-U54/U55 与文档同步更新 |
| 低 2 | 全量失败集合未逐名一致 | **已采纳（披露）**：`after-core-summary.json` 固定逐名 diff；`NI-LB07` 单独复跑两次通过（负载抖动），`ROOT11-07` / `LP-29` 为基线失败本次通过 |
| 低 3 | `assertProtection()` 对无 Key 保存仍强制 | **保持现状**（方案 §3.2 已列为不变项，验证记录 §5.6 披露）；是否放宽属产品决策 |

## 3. 审核者已核实正确的关键点

- 判定源唯一：`isCustomTextModel`；四层判定（`prepareModel`、`ModelService.resolve`、`ModelGateway.fetch`、`validateDraft` / `prepareAuthorization`）一致；`AuthorizedModel.provider` 必填且两个构造点（`publish`、`useGateway`）均已补齐。
- 三条缝隙闭合（审核者实测探针）：keyless custom TEXT 保存成功且请求无 `authorization` 头；换端点后旧 Key 不落盘、不带往新端点且 `authRevision` 递增撤销旧授权；新端点不发凭据。
- 凭据边界：空 Key 且非 custom TEXT 仍 `MODEL_KEY_MISSING`；先删除 `authorization` / `x-api-key` / `x-goog-api-key` / `cookie` / `host` / `proxy-authorization` 再按需设置；同源同前缀 + 限次重定向不变。
- `validateModelEndpoint` 默认行为未变（仅 https 或回环 http；URL 内账号密码、`#`、凭据类查询参数、非 http(s) 仍拒）；`allowHttp` 只对 custom TEXT 生效。
- 空 Key 不外泄：不入 `op.secrets`；`publicModel` 去掉 `encryptedKey`；空密文短路且不碰 safeStorage；只放宽 `encryptedKey` 下限，旧 `state.json` 仍可解析、不会被隔离。
- 范围未外溢：custom 预设只出现在 TEXT；IMAGE 与预设供应商仍 `KEY_REQUIRED` / `MODEL_KEY_MISSING`。
- 证据真实：服务层 E01–E04、Electron E10–E18 均通过；只留哈希；台账与验证文档齐备。
- 审核者复跑：`npx tsc --noEmit` 通过；集成 8/9（唯一红为 CLM-I08）；10 个相关单元套件 159/159。

## 4. 审核者未核对项

- 非回环 http 主机无真实 E2E；Windows 与安装包未验证；浏览器与打包套件未运行。
- 未亲自复跑全量 core 套件，只对 `baseline-core.tap` / `after-core.tap` 做逐名 diff。
- `CLM-I08`（本地模型拒绝 tools 时主进程脱敏致降级失效，改动前既有）按指示未要求修复；审核者指出本轮让本地小模型可用后，该缺口从理论存在变为首次对话即可能命中，需决策。

## 5. 本轮据审核所做的改动

1. `desktop/main/model-configuration.ts`：`prepareAuthorization` 对无 Key 的 custom TEXT 草稿在范围已变时按新无 Key 范围测试（低 1）。
2. `src/components/desktop/ModelConfigurationDialog.tsx`：高级配置补充安全预算提示（中 1）。
3. `tests/unit/model-configuration.test.ts`：CLM-U54/U55 改为覆盖「范围未变用保存的 Key / 范围已变 keyless / 非 custom 仍拒绝」；既有「saved blank Key」用例移除已不适用的 provider→custom 分支。
4. 文档：调研 / 用例改为函数锚点引用（中 2）；用例 U54/U55 期望同步。
5. 重新构建并重跑：真实 Electron E2E 9/9、服务层 E2E 5/5、全量核心用例（结果见验证记录）。
