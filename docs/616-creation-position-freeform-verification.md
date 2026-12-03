# 616 · 创建作品引导定位自由填写 验证记录

方案 `docs/616-creation-position-freeform-plan.md`（第 2 版，含 §7 测试用例审核、§8 代码审核的处理）；测试用例 `docs/616-creation-position-freeform-test-cases.md`。

## 自动化（Node v24.18.0）

| 范围 | 结果 |
|---|---|
| `tests/unit/creation-position-freeform.test.ts` | 18/18 通过 |
| `tests/integration/creation-position-freeform.test.ts`（PGlite，桌面 `Workspaces.create`） | 11/11 通过 |
| `tests/browser/chat-empty-state.test.ts`（含 CES-05p、CES-05q） | 35/35 通过 |
| `npm run typecheck` | 通过 |
| `npm test` 全量（代码审核修改前） | 5384 项，5356 通过，28 失败 |
| `npm test` 全量（最终代码） | 5386 项，5358 通过，28 失败（与上一轮同一组） |

全量失败逐项对照：

- 在 HEAD 工作树（`git worktree add --detach HEAD`，链接 `node_modules` 与 `src/generated`）同命令也失败：`CP-13a/CP-01`、`EC-budget`（含 generation 3/4 子项）、`NI-C02`、`NI-PDF17`、`SI-01/03/05`、`legacy-formula-and-working-geometry-and-source-only-zero-AI`、`volume-first chapter title prefix…`。
- 已知存量失败（无本次改动文件）：`lotm-import-audit`（LOTM-AUD01–08）、`release-optimization`（OPT-P01–P03）。
- `LOTM-L-C04` 单独运行 `novel-import-classification.test.ts` 时通过，只在全量负载下失败（与此前记录一致）。
- `tests/unit/work-lease-main-review.test.ts`：子用例均通过，文件进程在全量中 1113 秒未退出。HEAD 工作树单独运行同样 1105 秒后失败（1 通过 1 失败），属存量问题。

失败文件均不引用本次修改的模块（`creation-wizard/position`、`services/theme`、`services/novel-create`、`ai/context`、`ai/chat`、`ai/tools`、`chat-protocol`、`ChatPanel`）。

## 真实目标（安装构建 `npm run build`，LotmVerification 运行时，隔离根 `~/shakeink-test-roots/position-616`，真实 DeepSeek-V4.1-Flash）

驱动：`~/shakeink-test-roots/worldline-ui-583-evidence/drivers/position-616.mjs <label> ask|analyze`。目录选择框在主进程内替换为固定的隔离目录；其余经真实界面操作（首页「科幻」→ 向导「确定」→ 在输入框改写定位段 → 发送 → 问答面板选项 → 提交）。读回经应用 `/api/novels/:id/theme`。证据（去掉对话全文）：`docs/616-creation-position-freeform-evidence/`。

| 运行 | 改写内容 | 结果 |
|---|---|---|
| `pos-ask-r2` | 篇幅「随便写，看心情」，情节「我自己想的情节」 | 发送无报错 toast；建书时 `authorPosition.pending=[length]`；第 1 轮 22 秒弹出问答面板，问题为「无法确认篇幅：作者原文「随便写，看心情」，请选择篇幅」，含微型/短篇/中篇/长篇/不限五项；选中篇后读回 Theme `length=中篇`，`pending` 已清空。13/13 检查通过 |
| `pos-analyze-r1` | 频道「男女都爱看」，篇幅「大概跟《三体》第一部差不多」，题材「赛博修仙」，正文另写一句设定 | 发送无报错；建书时三项待确认；模型分析为「频道不限（男女皆可读）…约二十万字、中篇」，写入主题并在问答面板给出频道/篇幅方案供作者选择；作答后读回 Theme `channel=不限`、`genre=赛博修仙`、`length=中篇`，`pending` 已清空。7/7 检查通过 |
| `pos-long-r1` | 草稿 4257 字 | 发送被拦截，提示「消息最长 4000 字，当前 4257 字，请精简后发送」；作品数不变（2→2），草稿保留。5/5 检查通过 |
| `pos-format-r1` | 标题改为「## 作品定位」、编号列表、「篇幅（字数）：十几万字」、频道「女生」；模板正文另有「・篇幅：短篇」 | 建书即识别为女频/中篇/纯爱，无待确认，段外的「篇幅：短篇」未被当作定位；模型两轮都没有询问篇幅，定位未被改动。7/7 检查通过 |
| `pos-plain-r1` | 首页「科幻」向导草稿原样发送（回归） | 定位男频/长篇/科幻与四个标签原样保存，无待确认；模型没有询问篇幅，定位未被改动。7/7 检查通过 |

截图：`~/shakeink-test-roots/position-616-evidence/<label>/`（`02-turn1.png` 为问答面板）。

隔离根只含从测试根 `worldline-ui-599` 复制的 `state.json`、`model-catalogs.json`、`shakeink-app.json`，新建空 `catalog.json` 与对应 bootstrap `data-root.json`；未读取或复制真实 `~/.shakeink`。
