# 615 · 导入作品：角色大五人格推导与重要角色深度分析 验证

依据：`docs/615-character-import-depth-plan.md`（第 2.1 版）、`docs/615-character-import-depth-cases.md`。本文只记计数和结论，不含小说正文、角色资料原文或 Key。

## 1. 自动化测试（Node 24.18.0）

| 范围 | 结果 |
|---|---|
| `tests/unit/novel-import-character-depth.test.ts`（U） | 12/12 |
| `tests/unit/novel-import-character-depth-service.test.ts`（S） | 9/9 |
| `tests/unit/novel-import-character-depth-main.test.ts`（M） | 8/8 |
| `tests/integration/novel-import-wizard-publish.test.ts`（含 CD-I01） | 7/7 |
| 全量 `npm test` | 5357 项，5329 通过，28 失败；28 项与改动前基线（5327 项、28 失败）逐条相同，无新增失败 |

变异检查（改坏实现后对应用例应失败，恢复后通过）：

- 去掉名额池优先级：CD-M07b 失败。
- 去掉失败后取消兄弟段：CD-M08 失败。
- 去掉 `state.failed` 检查：CD-M08b 失败。

未实现的用例：CD-M13（仅复制路径，本次未改）、CD-M14（汇总预算自检失败分支，正常输入到达不了）。原因见 `docs/615-character-import-depth-code-review.md` 末尾的处理表。

提示词金样 `tests/fixtures/novel-import-prompt-golden.json` 已重新生成。去掉夹具中的 `bigFive` 后再生成，只有 `analyze/entity/character` 两组不同，其余 8 组的变化来自夹具数据。

## 2. 真实目标（CD-E）

运行 `cd-r1`，2026-12-02。条件：

- 隔离根 `~/shakeink-test-roots/worldline-ui-583`；`LotmVerification.app`；主仓库构建（`npm run build:ui` 加 `npm run build:desktop`，含本次改动）。
- DeepSeek 文本模型。
- 《诡秘之主》第一卷「小丑」，目标只选角色，跑完校验并保存作品，再读回。

驱动与证据在 `~/shakeink-test-roots/worldline-ui-583-evidence/`：

- 驱动：`drivers/launch-615.mjs`、`drivers/readback-615.mjs`、`drivers/shot-615.mjs`
- 证据：`import-runs/evidence/cd-r1/`，其中 `615/characters-readback.json` 和 `615/克莱恩·莫雷蒂-big-five.png`

| ID | 结果 |
|---|---|
| CD-E01 五维覆盖 | 保存后 133 个角色全部是推断角色，133 个都有完整五维（改动前两次运行：0/131、0/142）。9 个角色五项全 50（6.8%），都是戏份很少的角色。五维最大值与最小值之差的中位数为 40。 |
| CD-E02 重要角色 | 24 人：主角 1、配角 18、反派 5。按方案公式用保存的会话独立重算的名单，与实际发出 `depth:'major'` 请求的角色集合完全相同。方案按旧会话估算为 28 人，差异来自本次清单 133 人（旧会话 142 人）和单字别名不计。 |
| CD-E02 分段 | 12 人分段：主角 6 段，另一人 4 段，其余 10 人各 2 段。共 30 次分段、12 次汇总（估算为 15 人、36 段、15 次汇总）。 |
| CD-E03 深度（与基线 `c83ecd63` 对比） | 见下文 |
| CD-E04 完整性 | 全部任务完成，零跳过；作品角色数 = 会话角色数 = 133，名称一致；关系 `characterId` 全部指向已存在角色。 |
| CD-E05 时长 | 见下文 |
| CD-E06 界面 | 克莱恩「心理」页的性格五维显示 85/80/42/60/63，与读回的数据库值一致，页面上没有「未评估（拨动滑杆即设定）」。 |

### CD-E03 深度

- **主角：**
  - 简介 126 → 513 字；
  - 阶段弧线 5 → 33 段，按章节顺序排列，只有一处前后颠倒（第 168 章排在第 164 章之前）；
  - 能力 169 → 610 字；
  - 成长轨迹 135 → 442 字；
  - 背景 255 → 432 字；
  - 关系 30 → 31 条。
- **配角：** 大多数主要配角的阶段弧线、关系、能力和成长轨迹都比基线多。例如有一人阶段弧线 6 → 21、关系 17 → 40。
- **低于基线的项：** 24 人中有 8 人至少一项低于基线，主要是简介长度和阶段弧线。另有 5 名重要角色没有阶段弧线，其中包括 3 名反派。这是质量缺口，如实记录，没有为此改阈值。

### CD-E05 时长

- **整步耗时：** 从角色导入开始到进入下一步共 328 秒。docs/246 的 5 分钟目标是 300 秒，超出 28 秒。用户已决定质量优先，所以不作为失败。
- **关键路径：** 最长的汇总在任务开始后 329 秒完成（各次请求的计时来自 `SHAKEINK_IMPORT_DEBUG` 的 `character-timing` 行）。
- **结束原因：** 260 条 `import-usage` 记录的 `finishReason` 全部是 `stop`，没有截断。
- **重发：** 单次请求 2 次、重要角色单次请求 1 次、汇总 2 次。

## 3. 运行中的问题

驱动结束时用 SIGKILL 关闭应用，留下了作品写入锁，读回时报「作品目录锁需要恢复」。确认锁记录的进程已经不存在后，手动删除了这个测试作品的锁目录（只在隔离根内）。这是测试驱动的关闭方式造成的，与本次改动无关。
