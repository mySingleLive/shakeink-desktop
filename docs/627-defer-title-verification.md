# 627 暂不起名与列表悬停高亮 · 验证记录

方案 `docs/627-defer-title-plan.md`，用例 `docs/627-defer-title-test-cases.md`，代码审核 `docs/627-defer-title-code-review.md`。台账：`docs/requirements-traceability.json` → `deferTitleRevision`。Node v24.18.0。

## 1. 结论

- 用户要求的两项在最终代码上都已实现，并在真实 Electron 中验证（r5：18/18，`notExecuted` 为空）。
  - 暂不起名：只读形态、×、确认、建书时的占位名，以及作者选定前不改名，都已验证。r5 中 AI 在第 4 轮给出 3 个书名候选，每个附理由；选定《死信必留》后，作品和主题书名都改为它，其他主题字段不变。
  - 悬停高亮：两套主题下，两种菜单的悬停背景都和菜单底色不同。
- r3 暴露了一处真实缺陷：大纲阶段选定书名后没有改名。已修复，并在 r5 复验通过。
- 自动测试：单元 101/101、集成 35/35、浏览器 105/105 加 sidebar-surfaces 14/15。唯一的失败 SS-03 在 HEAD 上同样失败。
- 未执行：Windows。全量 `npm test` 没有重跑，只跑了受影响的文件。最后一轮修复（storyToolHints、段落第 5 条）没有再做独立 code review。

## 2. 自动测试（最终代码）

| 层 | 文件 | 结果 |
| --- | --- | --- |
| U | `tests/unit/defer-title.test.ts`，以及 create-mode-menu、work-entry*、desktop-draft-sources、navigation-chat、navigation-review、recovery-preview-review、conversation-chat-lifecycle、creation-context | 101/101 |
| I | `tests/integration/defer-title.test.ts`（真实 PGlite），以及 creation-position-freeform、conversation-transfer、planning-ai-chronology | 35/35 |
| B | `tests/browser/work-entry-dialog.test.ts` | 41/41 |
| B | `tests/browser/chat-empty-state.test.ts` | 53/53 |
| B | `tests/browser/chat-message-tone.test.ts` | 11/11 |
| B | `tests/browser/sidebar-surfaces.test.ts` | 14/15。SS-03 在 HEAD 副本中同样失败（`git worktree add --detach`，连跑 2 次都失败），不属于本任务 |

TDD 证据：
- DT-01～06 和 I 层 DT-07～14、DT-19 都先写测试并确认失败，再实现。
- 临时去掉 `creationTitle` 的重算后，DT-53/57/58/59 失败；去掉 SidebarTree 传 `deferredTitle` 后，DT-52 失败。两处都已恢复。
- DT-20～28 的 store 实现先于测试写成，不算 TDD 证据。

## 3. 代码审核与修复

`docs/627-defer-title-code-review.md` 提出的阻断问题都已修复：

- **B1**：WE-84 的键盘循环要包括第三项「暂不起名」，测试已更新。
- **B2**：发送时算出的占位书名原先只存在内存里。应用重启后重试会重新编号，因为书名不同，同一请求会一直 REQUEST_CONFLICT。现在新增可选的会话字段 `pendingNovelTitleResolved` 并随草稿保存，旧快照照常可读，`creationTitle` 移到 `src/lib/creation-wizard/fallback-title.ts`。DT-56 验证了保存后的快照，DT-56b/56c 验证了 schema 兼容和函数行为。

同时采纳的建议：
- 「暂不起名」只在未选文件夹或空文件夹时出现。
- 已经处于暂不起名时再选一次，焦点仍落到 ×。
- 确认进行中不能切换暂不起名。
- 菜单项获得键盘焦点时加一圈主色描边。
- upsertTheme 的提示改为「先用 askUserQuestion 请作者选定」。
- 修正 context.ts 里错位的注释。

## 4. 真实 Electron

驱动脚本：`scripts/verify-defer-title-627.mjs`。隔离数据根 `~/shakeink-test-roots/defer-title-627`，从 position-616 复制模型状态，模型为 DeepSeek。脚本只替换 `dialog.showOpenDialog`。证据在 `docs/627-defer-title-evidence/<轮次>/`。

| 轮次 | 结果 | 说明 |
| --- | --- | --- |
| r1 | 4 项后中断 | 驱动问题：「取消」定位到两个按钮（另一个是「取消暂不起名」） |
| r2 | 16/18 | 两项失败都是驱动判定问题。DT-61 的侧栏行不是 treeitem；DT-65 把「分卷分章」面板当成了书名问题。第 7 轮时 AI 在面板里给出了书名候选（《四十七号柜》《雾港亡者来信》等，各带理由），但驱动没有选中它 |
| r3 | 17/18 | 第 12 轮 AI 问「这本书的书名，你想用哪个？」，给出 3 个候选，每个附理由。驱动选了《雾港来信》，AI 回复「书名就定《雾港来信》。我先保存这个书名」，但作品仍叫「未命名作品」。原因：当时处于大纲阶段，精简工具集里预装的工具没有 upsertTheme，AI 没有调用它。**这是一处真实缺陷**，已修复：书名待定时，任何阶段都预装 upsertTheme（`storyToolHints`）；段落第 5 条要求选定后的同一轮完成改名，工具未启用时先启用。另加 I 层用例 DT-19 |
| r4 | 16/16，DT-64 未执行 | 第 5 轮 AI 在设定阶段的单次工具调用（检查点评审）超过驱动 10 分钟的单轮上限，运行结束，未进入起名阶段 |
| r5 | **18/18** | 单轮上限 20 分钟，最多 20 轮。第 4 轮 AI 问「这本书的书名，你倾向哪一个？（选定后我就正式改掉占位名）」，给出《死信必留》《十三号滞留格》《雾散之前，把信送到》，每个附理由。驱动选第一个后，作品与主题书名都变为「死信必留」，其他主题字段不变（DT-65）；侧栏和待审核列表也显示「死信必留」（截图 `r5/90-named.png`）。r3 的缺陷修复后已复验 |

各轮稳定通过的检查（r2～r5）：
- DT-30/60：两套主题下菜单里都有「暂不起名」，选中后输入框只读，`aria-label` 为「作品名称：暂不起名」，并有说明文字和 ×，焦点落在 ×，「创建作品」可用。截图 `*/paper-02-deferred.png`、`*/ink-02-deferred.png`。
- DT-66：两套主题下，两种菜单的悬停背景都和菜单底色不同。宣纸主题为 `oklch(0.27 0.02 / 0.08)` 叠在 `rgb(252,248,238)` 上；玄墨主题为 `oklch(0.93 0.01 / 0.08)` 叠在 `rgb(23,19,18)` 上。截图 `*-01-ai-menu-hover.png`、`*-03-create-menu-hover.png`。
- DT-63：侧栏 → 暂不起名 → 创作向导，提示词首行为「我想创作一部新小说，请带我一步步完成它。」，输入框上方显示「《未命名作品》（待创建）」。
- DT-50/61：对话创建后填入暂不起名的模板。发送后在所选文件夹建书，清单 `title` 为「未命名作品」；整个流程只弹一次原生目录对话框；侧栏没有「暂定」徽标。
- DT-62：AI 第一次写入主题后，作品和主题的书名都仍是「未命名作品」（r2～r5 各 1 次，共 4 次）。

## 5. 未覆盖与风险

- 起名的时机由模型决定：r2 在第 7 轮，r3 在第 12 轮，r4 卡在设定阶段没到。提示词只能约束时机，不能保证。
- 「作者选定前不改名」依赖模型如实传 `titleConfirmed`。服务端兜底只拦截没传 `titleConfirmed` 的改名。
- 作者亲手把书名写成「未命名作品」或「未命名作品 N」时，也会被当作书名待定；手写的「未命名作品 7」会被算进编号。
- 作品文件夹清单里的 `title` 不随改名更新，这是现有行为。
- 改名后，之前打开的内容标签页标题（如「未命名作品」主题页）不会立即刷新（截图 `r5/90-named.png` 右上），这是标签页标题的现有行为，本任务未改。
- Windows 未执行。

## 6. 追加修改：创建方式菜单去掉外发光（2026-12-10，用户截图）

- 用户附截图要求去掉「创作向导 / 对话创建」菜单的外发光。`work-entry-dialog.css` 中 `.we-menu.we-menu-up` 删除投影，只保留 `.we-menu` 的 1px 描边。现在对话框里的两个菜单和「按要求起名」浮窗都没有外发光。
- 新增 B 层用例 GLOW-01（两套主题）：断言三者计算后的 `box-shadow` 只有 1px 描边。用旧样式运行时 2 项都失败，改后 `work-entry-dialog.test.ts` 43/43 通过。
- 626 驱动的 CM-60 期望改为「创建作品菜单没有外发光」。重新构建后跑 `verify-create-mode-626.mjs r3`：第 1 次在 CM-40 处，菜单在悬停与点击之间关闭，超时中断；原样重跑第 2 次 22/22 通过，三者都是 `rgba(255, 248, 240, 0.13) 0px 0px 0px 1px`，截图 `docs/626-create-mode-menu-evidence/r3/08-ink-menu.png`。第 1 次中断没有查明原因，记为一次不稳定。
