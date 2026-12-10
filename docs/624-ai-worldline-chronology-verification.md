# 624 · AI 世界线事件时间先后 验证报告

日期 2026-12-09。方案 `624-ai-worldline-chronology-plan.md`（修订 2 + 代码评审处理），用例 `624-ai-worldline-chronology-test-cases.md`。

## 流程记录

| 步骤 | 文档 | 结论 |
|---|---|---|
| 调研 | `624-ai-worldline-chronology-research.md` | 根因：AI 只把相对时间写进 `time.label`，`time.value` 缺省为 0；校验和检查点都不拦 |
| 方案 + 独立审核 | `624-ai-worldline-chronology-plan-review.md`（P1–P13） | 需修改后通过 → 修订 1 |
| 方案修订 + 用例 + 独立审核 | `624-ai-worldline-chronology-cases-review.md`（Q1–Q13） | 需修改后通过 → 修订 2 |
| TDD 实现 + 代码评审 | `624-ai-worldline-chronology-code-review.md`（C1–C7） | C1 必须修改（远古数值容差）已修；C2/C3/C5/C6/C7 已处理；C4 记为后续改进 |

## 自动化测试（Node v24.18.0）

| 范围 | 命令 | 结果 |
|---|---|---|
| 新增单元 | `node --import tsx --test tests/unit/planning-ai-chronology.test.ts` | 33/33 通过 |
| 新增集成（PGlite + 迁移） | `node --import tsx --test tests/integration/planning-ai-chronology.test.ts` | 8/8 通过 |
| 类型检查 | `npx tsc --noEmit -p tsconfig.json` | 通过 |
| 全量 | `npm test`（修改前基线与修改后各跑一次） | 基线 5577 项：56 失败、1 取消；修改后 5618 项：56 失败、0 取消。失败名单逐条对比，新增失败 0。基线中因超时取消的 OPT-M06 修改后通过。其余 56 项为既有失败（lotm-import-audit、release-optimization 等，与本改动无关） |

修改后全量结果中的 41 项新增测试，即上表两个新文件。

## 真实目标系统

隔离根 `~/shakeink-test-roots/position-616`（DeepSeek-V4.1-Flash），本仓库 `npm run build` 后的应用由 `LotmVerification.app` 的 Electron 启动。驱动：`docs/624-ai-worldline-chronology-evidence/wl-624.mjs`（新建作品 → 创作流程选择“搭建世界线” → 回答 AI 提问 → 采用提案），截图：`shot-624.mjs`。作品目录：`position-616-works/r3`、`r4`。

| 运行 | 结果 |
|---|---|
| r1、r2 | 驱动问题，未取得结果：r1 没处理创作流程的“下一步”面板，r2 没处理“其他”选项的 testid。修复驱动后重跑，不计入结论 |
| r3 | AI 提出 26 个事件的世界线，采用后作品共 28 个事件：0 个待定位，28 个起点各不相同，0 处时间相同。顺序：八百年前 → 二十年前 → 五年前 → 故事开始（按小时） → 次年秋。驱动在单问题面板处等待提交按钮超时，读回取自作品数据库 |
| r4 | 采用后共 28 个事件：0 个待定位，28 个起点各不相同，0 处时间相同。事件表从 约-799年（八百年前）、-4年（五年前）、1年1月1日 00:00 / 08:00 / 12:00（故事开始当日）排到 约2年1月1日（一年之后）。世界线面板截图 `r4-worldline-panel.png`：卡片沿时间轴（前6年—后6年）分开排列，不再全部叠在“约1年1月1日” |

读回明细：`docs/624-ai-worldline-chronology-evidence/real-target-readback.json`（AI 生成的合成作品，不含用户数据和 Key）。

两次运行中，模型第一次提交就给出了合格的时间。r3 有 3 份、r4 有 3 份提案通过校验，没有出现 `PLANNING_CHRONOLOGY` 拒绝。拒绝路径由单元测试 AC-19、集成测试 AC-24/AC-28 覆盖。弱模型被拒后重提的真实运行没有执行，不计为已验证。

用户截图对应作品（`test-minimax-1`，只读副本）的规划数据按“全部为新写入”交给新校验：`PLANNING_CHRONOLOGY`，共 254 处（待定位与 227 对时间相同）。同样的数据今后由 AI 提交会被拒绝并返回改法。

## 未覆盖 / 待后续

- 已有作品不会自动修复。截图中的作品需要让 AI 重新整理世界线：评审材料会在开头列出时间相同的事件，评审模型会把它作为 blocking 问题。这一步没有用真实模型验证。
- 面板“采用提案”路由的 400 映射沿用既有 `PlanningError → 400`，没有单独做路由测试，因为路由依赖 `auth()` 会话。
- C4：父事件未定位时的提示没有点名是哪个父事件。
