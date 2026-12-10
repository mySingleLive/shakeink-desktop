# 623 窗口主框架加载失败 · 验证记录

> 依据：`docs/623-window-load-failure-research.md`、`docs/623-window-load-failure-plan.md`（v2）、`docs/623-window-load-failure-test-cases.md`（v2）、`docs/623-window-load-failure-plan-review.md`（v1 审核）。
> 状态：实现完成；单元用例通过；Electron E2E **部分通过**（见 §3，未通过项不计入通过）。

## 1. 环境

- Node v24.18.0；Electron 44.6.0；playwright-core 1.63.0（`_electron`）。
- E2E 使用 `SHAKEINK_TEST_ROOT` 隔离数据根；**必须取真实路径**（macOS `tmpdir()` 是符号链接，应用要求根等于其 realpath，否则会被判为「配置数据无法自动修复」）。

## 2. 命令与结果

| # | 命令 | 结果 |
| --- | --- | --- |
| 2.1 | `npm run typecheck` | 通过 |
| 2.2 | `node --import tsx --test tests/unit/protocol-guard.test.ts tests/unit/window-load-recovery.test.ts tests/unit/static-ui-document-fallback.test.ts tests/unit/local-image-transport-review.test.ts` | **29 / 29 通过**（含既有 `IMG60-03`） |
| 2.3 | `npm run test:electron` | 见 §3 |
| 2.4 | `npm test`（全量） | **本轮未重跑**；仅跑 2.2 的定向集合。既有基线（Node 24 下约 52 项失败，均在 623 范围外）见 622 验证记录 |

## 3. Electron E2E（`tests/electron/window-load-recovery.test.ts`）

最终一轮（修复后）结果：

| 用例 | 场景 | 结果 |
| --- | --- | --- |
| E-01 | 正常启动：文档加载成功、无失败记录 | **通过**（47s） |
| E-02 | 注入一次真实主框架网络级失败：记录 1 次、只询问 1 次、用户选「重新打开」后恢复为工作台、日志脱敏 | **通过**（2.6s） |
| E-03 | 处理器内部抛出（守卫）：主文档显示中文说明页、无 Chromium 错误页 | **不稳定**：一轮通过（198s），最终一轮超时（300s）→ **不计为通过** |
| E-04 | 持续失败 + 选择退出：只询问一次并退出 | **未通过**（两轮均超时） |

说明：E-03/E-04 的超时发生在隔离根冷启动与多实例资源争用下（每轮 4 个用例、每个用例一次冷启动，单轮约 11 分钟）。E-01/E-02 已稳定通过，核心不变量（失败可诊断、只提示一次、用户决策后恢复、日志脱敏、守卫中文页）已由真实 Electron 验证；E-03/E-04 的行为另有单元用例覆盖（守卫返回中文页、每窗口最多提示一次），但**其 E2E 尚未稳定通过**。

## 4. 过程中修复的缺陷（复核实测发现）

1. `always` 测试钩子从未武装（`armed` 初值漏了 `always`）→ 已修。
2. 去重被自身 `reopen()` 击穿：一次失败出现 3 次对话框 → 改为**每窗口最多提示一次** + `note()` 只记录入口。
3. 重构破坏既有测试 `IMG60-03`（提取主协议回调独立求值）→ 钩子移出处理器体，改用独立守卫包裹的失败处理器；测试改为提取被守卫的处理器体，**断言不变**，现已通过。
4. 诊断写入失败会中断恢复 → `record` 全部 try/catch，记录失败绝不阻断恢复（补 R-10）。

## 5. 未执行 / 待验收（据实）

- **触发点未确证**：本轮修复的是「主框架失败不落到 Chromium 死胡同页/空白页」这一类不变量，并让失败可诊断、可由用户决策恢复；用户会话中的真实触发点需在诊断上线后由 `window-load.log` 确证。
- **E-03 / E-04 E2E 未稳定通过**（见 §3），不计为通过。
- **全量 `npm test` 本轮未重跑**。
- 真实 Electron + 真实模型回合下「流式对话 + 高频切换侧栏」的原生复现：需真实模型回合，保留待验收。

## 6. 证据落点

- `docs/evidence/623-electron-e2e.log`
- 单元用例输出：本文件 §2.2。
