# 627 暂不起名与列表悬停高亮 · 测试用例

依据：`docs/627-defer-title-plan.md`（§6 审核修订优先）。编号 DT-xx。层级：U = 单元/源码级，B = 浏览器组件（真实 React 组件 + 受控桥接），E = 真实 Electron（隔离数据根，`out/` 构建，DeepSeek）。模拟接口只算 U/B 证据。

## A. 规则与提示词（U）

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| DT-01 | `isDeferredNovelTitle`：「未命名作品」「未命名作品 2」「 未命名作品 12 」/「未命名作品·12月10日」「未命名作品二」「雾港来信」、空串、null | 前三个为 true，其余为 false；`isTentativeNovelTitle` 对这些输入的结果与改动前相同 |
| DT-02 | `canConfirmWorkEntry`：空文件夹 + 名称为空 + `deferTitle` | true |
| DT-03 | 同上，但文件夹为 work / novel / other，或没选文件夹，或 busy | false（work / novel 名称为空时）；busy 和未选文件夹时为 false |
| DT-04 | `deferTitle` 为 false 时，空文件夹 + 空名称 | false（与改动前相同） |
| DT-05 | `composeChatCreationDraft("未命名作品", undefined, true)`；带 preset「仙侠」 | 「我想创作一部新小说，书名暂不确定，等主题、设定和剧情成形后请帮我起名。请带我一步步完成它。」；带 preset 时再加 `\n题材：仙侠` |
| DT-06 | `composeChatCreationDraft` 不传 deferred | 与 626 的输出逐字相同 |
| DT-07 | `renderTitlePendingNotice("未命名作品 2")` | 含「书名待定」「未命名作品 2」「askUserQuestion」「titleConfirmed」「模板」；不含「作者选择了暂不起名」「自己填写」选项；`renderTitlePendingNotice("雾港来信")` 与带日期占位名都返回空串 |
| DT-08 | 对话系统提示（full、compact 两档；默认与任务定向）对书名「未命名作品」的作品 | 都带书名待定段落；书名为「雾港来信」或「未命名作品·12月10日」时不带 |
| DT-09 | 下一步指令：无主题、书名「未命名作品」 | 指令含「title 原样填当前书名「未命名作品」」，不含「title 必须非空」；书名为「雾港来信」时与改动前逐字相同 |
| DT-10 | upsertTheme 工具：作品「未命名作品」，传 title「长灯照雪」、不传 `titleConfirmed` | 作品和主题的书名仍为「未命名作品」；工具结果含「书名待作者选定」 |
| DT-11 | 同上，传 `titleConfirmed: true` | 作品和主题书名都改为「长灯照雪」 |
| DT-12 | 作品「未命名作品 2」，title 传空串 | 保留「未命名作品 2」（不变成带日期的占位名） |
| DT-13 | 作品「雾港来信」，传 title「长灯照雪」、不传 `titleConfirmed` | 改为「长灯照雪」（与改动前相同） |
| DT-14 | 作品为带日期的占位名，传新 title、不传 `titleConfirmed` | 改为新书名（与改动前相同） |

## B. store 状态（U，`src/lib/desktop/work-entry.ts`）

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| DT-20 | 有名称时 `deferWorkTitle()` | `deferTitle` 为 true，`name` 为 ""，`autoFilled` 为 null，`naming.error` 为 null |
| DT-21 | 暂不起名时 `suggestWorkTitle("quick")` 成功 | `deferTitle` 为 false，名称为 AI 结果 |
| DT-22 | 暂不起名时 `suggestWorkTitle` 失败 | `deferTitle` 为 false，名称为空，`naming.error` 为灰字错误 |
| DT-23 | 起名进行中（busy）再调用 `suggestWorkTitle` | 直接返回，`deferTitle` 不变 |
| DT-24 | 暂不起名时选到 work / novel 文件夹 | `deferTitle` 为 false，书名按 `applyProbeName` 填入 |
| DT-25 | 暂不起名时选到 other / protected / work-incomplete / 空文件夹 | `deferTitle` 保持 true |
| DT-26 | 关闭再打开对话框 | `deferTitle` 为 false |
| DT-27 | 暂不起名时确认（向导、对话创建） | IPC `confirm` 的 `title` 为「未命名作品」；`wizardRequest` 的 `title` 为「未命名作品」，`deferredTitle` 为 true，`route` 与 626 相同 |
| DT-28 | 不是暂不起名时确认 | `wizardRequest.deferredTitle` 为 false 或不存在，其余与 626 相同 |

## C. 对话框（B，`tests/browser/work-entry-dialog.test.ts`）

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| DT-30 | 未选文件夹、空文件夹时悬停 ✦ | 菜单三项：「快速起名」「按要求起名」「暂不起名」（说明「创作中由 AI 根据主题、设定和剧情起名」） |
| DT-31 | 小说文件夹（导入作品）时悬停 ✦ | 只有两项，没有「暂不起名」 |
| DT-32 | 选「暂不起名」 | 菜单关闭；输入框 `readOnly`，`aria-label` 为「作品名称：暂不起名」，值为空；覆盖层显示「暂不起名」与说明，覆盖层 `aria-hidden`；× 按钮（「取消暂不起名」）获得焦点；「填写作品名称后即可继续。」不显示 |
| DT-33 | 暂不起名时在输入框里打字 | 值不变 |
| DT-34 | 点 × | 恢复为空的可编辑输入框，焦点在输入框，`aria-label` 为「作品名称」 |
| DT-35 | 暂不起名时选快速起名 | 恢复可编辑，名称为 AI 结果 |
| DT-36 | 暂不起名时选按要求起名并提交 | 同上 |
| DT-37 | 暂不起名时快速起名失败 | 可编辑、名称为空、显示错误、主按钮不可用 |
| DT-38 | 暂不起名 + 空文件夹 | 主按钮「创建作品」可用并带 ▾（626 菜单） |
| DT-39 | 主按钮 / 名称框 ↩ / 创作向导 | 写入 `route: "wizard"`、`deferredTitle: true`、`title: "未命名作品"` |
| DT-40 | 对话创建 | 写入 `route: "chat"`、`deferredTitle: true` |
| DT-41 | 暂不起名时换成小说文件夹 | 退出暂不起名，名称为文件推测的书名，按钮「导入作品」 |
| DT-42 | 暂不起名时换成其他内容的文件夹，再换回空文件夹 | 仍是暂不起名，按钮可用 |
| DT-43 | 对话框处于替换确认（626 CM-21）时切换暂不起名 | 退出替换确认 |
| DT-44 | ↑↓ 在三项间循环 | 第三项后回到第一项 |
| DT-45 | 两套主题下悬停 AI 起名菜单项与创建方式菜单项 | 背景计算值与 `--popover` 不同；与 `color-mix(in oklch, var(--foreground), transparent 92%)` 的计算值相同；未悬停的项为透明 |
| DT-46 | 回归：626 的全部 CM 用例 | 通过 |

## D. 请求消费（B，`tests/browser/chat-empty-state.test.ts`，真实 ChatPanel）

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| DT-50 | `route: "chat"`、`deferredTitle: true` | 草稿为 DT-05 的模板；`pendingNovelTitle` 为「未命名作品」；作品菜单显示「《未命名作品》（待创建）」 |
| DT-51 | 对话首屏 `route: "wizard"`、`deferredTitle: true`，向导确定 | 输入框首行为「我想创作一部新小说，请带我一步步完成它。」，不含《未命名作品》 |
| DT-52 | 侧栏 `route: "wizard"`、`deferredTitle: true` | `SidebarTree` 把 `deferredTitle` 传给向导：源码级断言 `createEntry` 赋值带上它，E 层 DT-63 实际验证 |
| DT-53 | 已有「未命名作品」时，发送 DT-50 的草稿 | `/api/novels` 请求体的 `title` 为「未命名作品 2」，并带 `workEntryTarget` |
| DT-54 | 没有同名作品时发送 | `title` 为「未命名作品」 |
| DT-55 | `pendingNovelTitle` 为「雾港来信」时发送 | `title` 为「雾港来信」，不重算 |

## E. 真实 Electron（E，隔离数据根，DeepSeek）

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| DT-60 | 空文件夹 → 悬停 ✦ → 「暂不起名」 | 截图：只读形态、×、说明文字；主按钮可用 |
| DT-61 | 对话创建 → 发送 | 所选文件夹的作品清单 `title` 为「未命名作品」（根已有同名作品时带序号）；侧栏出现该作品；只弹一次原生目录对话框 |
| DT-62 | 让 AI 推进主题环节（自动回答问答面板，最多 6 轮） | AI 第一次 upsertTheme 后，作品仍叫「未命名作品…」（这一条必须通过） |
| DT-63 | 侧栏 → 暂不起名 → 创作向导 → 确定 | 输入框首行为「我想创作一部新小说，请带我一步步完成它。」 |
| DT-64 | 继续推进到角色、世界观（最多 12 轮） | 观察 AI 是否用 askUserQuestion 给出书名候选：出现时记录问题和选项；未出现记为「未观察到」，不算通过也不算失败 |
| DT-65 | 出现候选时选第一个 | 作品书名改为该候选；主题的其他字段（简介、频道、题材、篇幅、标签、卖点、受众）改名前后相同 |
| DT-66 | 两套主题下悬停两种菜单项 | 截图，并读取背景计算值，与 `--popover` 不同 |
| DT-67 | 回归：626 驱动 r2 的全部检查 | 通过 |

DT-64、DT-65 依赖模型行为，只能记为观察到 / 未观察到。DT-62 是「作者选定前不改名」的硬性检查。

## F. 台账

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| DT-70 | `docs/implementation-boundaries.md` | 有 USER-2026-12-10-DEFER-TITLE 记录，含悬停颜色改选 |
| DT-71 | `docs/requirements-traceability.json` | 有 627 条目，引用本文件编号与证据；JSON 合法，原有条目不变 |

## G. 审核修订（`docs/627-defer-title-test-cases-review.md`）

本节与前文冲突时以本节为准。

- **R-B1 新增 I 层**：DT-08～DT-14 改为集成测试（`tests/integration/defer-title.test.ts`，真实 PGlite + `Workspaces`）。建作品和设置提示词缓存照 CPF-I10（`creation-position-freeform.test.ts:138-152`），执行工具照 `conversation-transfer.test.ts:87-103` 的 `createAgentTools`。不用 mock prisma。DT-10、DT-11 各分「主题不存在」「主题已存在」两种。另加：
  - DT-15：`titleConfirmed: true` 但 title 为空，书名保持占位名；
  - DT-16：书名改为正式书名后，系统提示不再带书名待定段落，下一步指令恢复原文；
  - DT-17：主题面板 / 侧栏改名（PATCH `/api/novels/:id`）不受兜底影响；
  - DT-18：以前在向导里书名留空建的「未命名作品」同样带段落、受兜底。
- **R-B2 DT-07 改为断言具体语句**：
  - 含：「作品还没有正式书名（当前为占位名「未命名作品 2」）」「3 个书名候选」「不要在刚开始时」「自由输入框」「不要另加」「只改 title」「titleConfirmed: true」「模板里的主题标题不是书名」「不要重复询问」；
  - 不含：「作者选择了暂不起名」。
- **R-B3 重试幂等**：发送时算出的书名按 `novelCreationRequestId` 记在内存里（`ChatPanel.tsx` 的 `creationTitle`），同一请求重试沿用。
  - DT-56（B）：首次 `/api/novels` 返回 500，夹具把 novels 改成含「未命名作品」，再发送；第二次请求的 `title`、`requestId` 都与第一次相同。
  - 应用重启后内存清空，再重试会重新计算，这一点写进风险。
- **R-B4 最新列表**：来源是 React Query 的 `["novels"]` 缓存，缓存为空时用组件里的 `novels`。`chat-empty-state` 夹具的 novels 改为测试中途可修改：先空列表确认并填入草稿，再改成含「未命名作品」并使缓存失效，然后发送。DT-53 断言 `title` 为「未命名作品 2」。同一断言覆盖：
  - DT-57：向导书名留空（无 entry）；
  - DT-58：首屏「新建作品」；
  - DT-59：暂不起名 + 创作向导，并带 `workEntryTarget`。
- **R-B5 DT-62 的执行规则**（E 层驱动复用 624 `wl-624.mjs` 的面板处理）：
  - 一轮 = 作者一次提交（发送、回答问答面板、点步骤导航）。每轮等回合结束再进入下一轮。
  - 回答策略：问答面板选第一项，不用自由输入；步骤导航选主题步骤。问题或选项含「书名」时不自动回答，停下记录，并转入 DT-64。
  - 识别：每轮结束后读数据库里的主题（`/api/novels/:id/theme` 或等价接口）。主题第一次出现时，读作品书名，并记录该轮 upsertTheme 工具卡片的入参（title、titleConfirmed）和结果。
  - 判定：6 轮内主题没出现，记为「未执行」并重跑，最多 3 次。主题出现时书名仍是占位名，记为通过。作者没选却改了名，记为失败，不能靠重跑掩盖。每次运行的结果都记录下来。
- **建议采纳**：
  - DT-47（B）：没有文本模型时 ✦ 不可用，暂不起名进不去；打开作品时 ✦ 不显示。
  - DT-48（B）：键盘：↓ 打开 AI 起名菜单，↓↓ 到「暂不起名」，↩ 选中；焦点落在 ×，按空格取消，焦点回到输入框。
  - DT-52：侧栏 + 向导的消费放到 `tests/browser/sidebar-navigation.test.ts`（它挂载了 SidebarTree），断言向导首行不含《未命名作品》。
  - DT-60、DT-66：两套主题都截图，并确认侧栏没有「暂定」徽标（§6 已取消徽标扩展）。
  - DT-46、DT-67：回归按整个测试文件运行。
  - TDD 证据：DT-01～DT-06 在实现前运行，3 项全部失败；DT-20～DT-28 的 store 实现先于测试写成，不算 TDD 证据，已在 code review 中单独核对。之后的新用例都先写测试、确认失败，再实现。

- **实施中新增**：
  - DT-19（I）：书名待定时，任何阶段都预装 upsertTheme。来源：r3 真实运行中，大纲阶段选定书名后没有改名。
  - DT-56b/56c（U）：发送时编号的书名随草稿保存（`pendingNovelTitleResolved`），重启后重试沿用。来源：代码审核 B2。
