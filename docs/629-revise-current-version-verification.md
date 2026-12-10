# 629 · 「告诉 AI 怎么改」验证记录

日期：2026-12-11。运行环境：Node 24.18.0、macOS（darwin）。Windows 未执行。

## 1. 各层结果

| 层 | 文件 | 结果 | 台账口径 |
| --- | --- | --- | --- |
| 单元 | `tests/unit/revise-current-version.test.ts` | 10/10 通过 | unit |
| 集成（PGlite） | `tests/integration/revise-current-version.test.ts` | 14/14 通过 | integration |
| 浏览器 | `tests/browser/revise-current-version.test.ts` | 25/25 通过（含 RB-30b） | **模拟环境**：真实组件、样式与 DesktopCommandController，bootstrap 为模拟 |
| 相关回归 | composer-command-review、selection-ai、shortcuts、composer-shortcuts、story-navigation-refresh | 与上面的单元、集成用例合计 67/67 通过 | unit/integration |
| 真实 Electron + DeepSeek | `scripts/verify-revise-629.mjs` r4、r7（最终构建） | 各 18/18 通过 | real-electron-real-model |

真实运行的模拟项，记录在 `report.json` 的 `simulated` 字段：
- 主进程替换了 `dialog.showOpenDialog`，用来选择作品文件夹。
- 无头会话无法激活窗口，所以模拟了窗口焦点（`BrowserWindow.isFocused` 加 CDP `Emulation.setFocusEmulationEnabled`）。

按键全部通过 `webContents.sendInputEvent` 发出。渲染进程、IPC、服务、模型调用和磁盘写入都是真实运行。

## 2. 真实 Electron r4 摘要（`docs/629-revise-current-version-evidence/r4/`）

AI 创建作品后出现「这一版如何继续？」面板。这一版包含 12 个产物：主题、世界、5 项设定、5 个角色。

| 用例 | 结果 |
| --- | --- |
| RE-01 | 推荐任务下方出现入口「告诉 AI 怎么改…」 |
| RE-02 | 点击后展开并聚焦。Esc 依次：只关闭候选 → 收起修改框（草稿保留，焦点回到入口）→ 关闭面板 |
| RE-05 | Cmd+L 展开修改框并聚焦；再按一次，焦点仍在修改框 |
| RE-04 | Shift+Enter 换行不提交；Cmd+Shift+M 打开模型选择；复制得到序列 `@[设定·等级体系/顺律九序]`；剪切后清空，粘贴恢复芯片，撤销生效；Alt+↑ 调出上次的修改意见原文 |
| RE-03 | 范围全选，修改意见只点名「顺律九序」并要求加入检测词「赤霄律」。提交后：对话中出现包装后的用户消息；回读「顺律九序」包含「赤霄律」；其余 11 个产物内容哈希不变；没有任何产物被认可；新面板仍列出全部 12 项 |
| console | 无页面错误 |

r1–r3 是驱动脚本的调试轮次，都没有发现产品缺陷：
- r1：流程直接进入正文写作，测试根里没有写作模型。
- r2：窗口焦点未模拟，原生编辑键无效；读取角色内容的函数缺失。
- r3：读取设定的请求漏传 `worldId`，内容比对读到的是空值。r4 先断言每个产物都能读到，再做比对。

RE-06（从侧栏拖入）r4 未执行，原因是设定行在树中处于折叠状态。r5 结果见 §4。

## 3. 全量用例与基线比对

运行命令见 `/tmp/629-suite.sh`：基线是 HEAD 加上 628 的未提交改动，在 `/tmp/629-base` worktree 中运行；当前树同样运行一遍。按测试名比对。

| 套件 | 基线失败 | 当前失败 | 当前新增失败 |
| --- | --- | --- | --- |
| unit + integration（5706 / 5783 项） | 157 | 58 | 4，已修复，见下 |
| browser（1381 / 1430 项） | 81 | 76 | 1，与负载有关，见下 |

当前新增的失败：
- `CMP47-03`、`CMP47-16`、`CMP47-17`、`DC-10`（`tests/unit/composer-command-review.test.ts`）：这几个用例会求值 ChatPanel 中注册命令的源码。ai.stop 新增了 `storyNavigationEscapeOwner()` 判断和 `storyNavigation:false` 上下文后，夹具缺少对应的参数。已在夹具中补上，修复后该文件 11/11 通过。
- `ZB-20`（`planning-worldline-card-zoom`，帧耗时 p95 < 20ms）：在全量并发下失败；单独重跑时当前树和基线树都通过。属于负载相关的波动，与 629 无关。

其余失败两边都有，属于已知的负载相关失败（记忆 598），数量随运行时的负载变化。

`npm run typecheck`：只剩 `tests/integration/pglite-adapter.test.ts` 的 12 处错误，基线同样存在。

## 4. r5–r8 与 RE-06

- **r5 发现真实缺陷**：修改框为空时，从框外拖入侧栏卡片，在按下鼠标时就收起了修改框，导致拖不进去。
  - 原因：点击外部收起监听的是 `pointerdown`。
  - 修复：改为监听 `click`（`RevisionComposer.tsx`）。拖动不会产生 click，普通点击仍能收起。
  - 新增浏览器用例 RB-30b（空草稿时从框外拖入，修改框不收起，并插入芯片），已通过。
- **r6**：驱动脚本拖的是设定行，而侧栏里只有角色行可以拖动（`SidebarTree` 的 `dragChip`）。属于驱动问题。
- **r7（最终构建，02:59 构建，03:07 运行完）**：18/18 通过。RE-06 记为未执行：这次运行在出现面板前没有创建角色。
- **r8**：在测试准备阶段通过真实 API 先创建一个角色，再测拖入。但创作流程中途模型服务返回「模型服务额度不可用」（截图 `r8/t08-idle.png`），面板始终没有出现，RE-01 到 RE-06 都没有执行。这是外部服务原因，不是产品失败。

RE-06 的结论：真实侧栏拖入**未执行**。组件层的 RB-30 和 RB-30b 通过，属于模拟环境。
