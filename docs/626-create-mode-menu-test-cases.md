# 626 创建作品按钮「创作向导 / 对话创建」菜单 · 测试用例

依据：`docs/626-create-mode-menu-plan.md`（含审核修订）。编号 CM-xx。层级：U = 单元/源码级（`npm test`），B = 浏览器组件（`tests/browser`，真实 React 组件 + 受控桥接），E = 真实 Electron（隔离数据根，`out/` 构建）。模拟接口只算 U/B 证据。

## A. 纯函数（U）

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| CM-01 | `composeWizardDraft(f, picks, "雾港来信")` | 首行「我想创作一部新小说《雾港来信》，请带我一步步完成它。」，其后定位段与模板段与不带书名时逐字相同 |
| CM-02 | `composeWizardDraft(f, picks)`、title 为空串或全空白 | 首行保持「我想创作一部新小说，请带我一步步完成它。」 |
| CM-03 | CM-01 的草稿经 `positionFromDraft` / `positionForCreation(draft, true)` | 与不带书名的草稿解析结果相同 |
| CM-04 | `composeChatCreationDraft("雾港来信")` | 「我想创作一部新小说，书名是《雾港来信》，请带我一步步完成它。」 |
| CM-05 | `composeChatCreationDraft("雾港来信", "仙侠")` | 上句 + `\n题材：仙侠` |
| CM-06 | CM-04/05 的草稿经 `positionForCreation(draft, false)` | `undefined`（普通延迟建书） |
| CM-07 | `workEntryHasCreateMenu`：empty + 可确认 / empty 不可确认 / work / novel / other / null | 仅第一种为 true |
| CM-08 | `wizardRequestConsumer` / `takeWizardRequest` 路由：origin sidebar/chat × route wizard/chat | sidebar 消费者只取 sidebar+wizard；chat 消费者取其余三种；被一方取走后另一方取不到 |
| CM-09 | 旧 `wizardRequest` 未被取走时再次确认 | 先撤销旧 target，再写入新请求 |

## B. 对话框（B，`tests/browser/work-entry-dialog.test.ts`）

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| CM-10 | 未选文件夹 / 空文件夹未填名称 / 识别中 | 主按钮不可用、无 `aria-haspopup`、无 ▾；悬停不出菜单 |
| CM-11 | 空文件夹 + 名称 | 主按钮「创建作品」带 ▾、`aria-haspopup="menu"`、`aria-expanded="false"` |
| CM-12 | 作品目录 / 小说文件夹 | 主按钮「打开作品」「导入作品」，无 ▾、无菜单 |
| CM-13 | 悬停主按钮 | 菜单出现，`aria-expanded="true"`，两项「创作向导」「对话创建」及说明；菜单位于按钮上方 |
| CM-14 | 从按钮移到菜单；移出 | 经过间隙不关闭；移出 100ms 时仍在，250ms 时已关闭 |
| CM-14a | 菜单位置与布局 | 菜单底边在按钮顶边之上，右边与按钮右边对齐；每项含图标与两行文字 |
| CM-14b | 菜单打开时清空名称 | 菜单关闭，按钮不可用、无 ▾ |
| CM-15 | 直接点击主按钮 | `confirm` 调用一次，`wizardRequest.route === "wizard"`，标题、target 正确 |
| CM-16 | 名称框按 ↩ | 同 CM-15 |
| CM-17 | 菜单「创作向导」 | 同 CM-15 |
| CM-18 | 菜单「对话创建」，对话草稿为空 | `confirm` 调用一次，对话框关闭，`wizardRequest.route === "chat"`，带 preset（从题材卡进入时） |
| CM-19 | 聚焦主按钮按 ↓ | 菜单打开、焦点在「创作向导」；↓ 到「对话创建」，再 ↓ 回到第一项；↑ 反向 |
| CM-19a | 菜单项上按 ↩ / 空格 | 分别等同点击该项（对话创建 → `route: "chat"`；创作向导 → `route: "wizard"`） |
| CM-19b | 用 ↓ 打开菜单后按 Tab / Shift+Tab（代码审核 S3/S4 补充） | 菜单关闭，焦点留在对话框内；菜单项 `tabindex=-1`；主按钮有 `aria-controls` 与隐藏说明「按 ↓ 选择创建方式」 |
| CM-20 | 菜单中按 Esc | 菜单关闭、焦点回主按钮，对话框仍开 |
| CM-21 | 对话草稿非空时点「对话创建」 | 不调用 `confirm`；页脚文字与 `CreateNovelDialog` 一致：「将替换输入框已有内容，确认？」「返回」「仍要替换」，焦点在「仍要替换」 |
| CM-22 | CM-21 后点「返回」 | 页脚复原，焦点回主按钮，未调用 `confirm` |
| CM-23 | CM-21 后点「仍要替换」 | `confirm` 调用一次，`route === "chat"` |
| CM-24 | CM-21 后修改名称 / 更换文件夹 | 页脚复原 |
| CM-24a | CM-21 确认态下名称框按 ↩ | 不调用 `confirm` |
| CM-24b | CM-21 确认态下按 Esc | 只退出确认态，对话框仍开，焦点回主按钮 |
| CM-24c | 草稿只有空白 | 视为空，直接确认（不出替换确认） |
| CM-25a | 确认中按钮不重挂载 | 确认前后主按钮是同一 DOM 节点；▾ 与 `aria-haspopup` 在确认中隐藏 |
| CM-25 | 确认进行中 | 菜单关闭且不可再打开；重复点击不再调用 `confirm` |
| CM-26 | 对话创建确认中按 Esc 关闭对话框，迟到的 empty 结果 | 令牌被撤销（`revoke` 调用），无 `wizardRequest` |
| CM-27 | 两套主题（宣纸 / 玄墨） | 菜单背景为 `--popover` 计算值，标题文字为 `--foreground` 计算值；存截图 |
| CM-27a | 对话创建 confirm 返回 CHANGED / 失败 | 对话框保持打开，显示已变化 / 灰字错误，无 `wizardRequest` |
| CM-27b | 回归：按名称「创建作品」查找主按钮的既有用例 | 全部通过（▾ 为 `aria-hidden`） |

## C. 对话面板消费（B，`tests/browser/chat-empty-state.test.ts`，真实 ChatPanel）

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| CM-30 | `route: "chat"`，输入框可用 | 新会话；草稿为 CM-04/05 模板；`pendingNovelTitle` = 作品名；`pendingNovelTarget.token` = target 且 `requestId === novelCreationRequestId`；`pendingNovelPosition`、`draftNovelId` 为 null；创作向导未打开；没有发出 `/api/novels` 或对话请求 |
| CM-31 | 输入框获得焦点，光标在末尾 | `document.activeElement` 为输入框；`getSelection()` 折叠，且光标前文本 = 全部草稿 |
| CM-32 | 对话面板收起时 | `chatFocusNonce` 增加，面板展开后输入框获得焦点 |
| CM-33 | 输入框不可用（`creatingNovel` 进行中 / `recoveryStatus` 非 ready） | `revoke` 调用且 target 为本次令牌，提示「暂时无法填入对话，请稍后重试」，草稿与会话不变 |
| CM-33a | 生成中执行对话创建 | 当前生成被停止（与创作向导相同），新会话照常填入草稿 |
| CM-34 | 从侧栏入口（`openWorkEntry("sidebar")`）发起的对话创建 | ChatPanel 处理（同 CM-30）；侧栏不消费由 CM-08 与 E 层 CM-44 证明（浏览器夹具不挂载 SidebarTree） |
| CM-35 | 对话首屏发起的创作向导，确定 | 输入框首行「我想创作一部新小说《作品名》，请带我一步步完成它。」，`pendingNovelTarget.token` = target |
| CM-36 | 题材卡「仙侠」→ 对话创建 | 草稿第二行「题材：仙侠」 |
| CM-37 | 对话创建后发送首条消息（受控 `/api/novels`） | 请求体 `title` = 作品名、带 `workEntryTarget`、无 `position` |
| CM-38 | 对话创建后不发送、切换到其他会话 | target 被撤销（`revoke` 调用） |
| CM-39 | 面板宽度先置 0（夹具控制）再恢复 | 恢复前不移动光标；恢复后输入框聚焦、光标在末尾 |
| CM-39a | 宽度为 0 期间用户聚焦其他输入框，再恢复宽度 | 不抢回焦点 |
| CM-39b | 宽度为 0 期间切换会话（draftId 变化） | 停止重试，不聚焦、不改草稿 |
| CM-39c | 宽度一直为 0 超过 45 帧 | 无报错、无 toast，草稿已在输入框中 |

## D. 真实 Electron（E，隔离数据根）

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| CM-40 | 空文件夹，名称「雾港来信」，悬停主按钮 | 菜单出现（截图） |
| CM-41 | 选「对话创建」 | 对话框关闭；输入框内容为模板、获得焦点且光标在末尾；作品菜单显示「《雾港来信》（待创建）」；文件夹中没有作品清单 |
| CM-42 | 有模型时发送 CM-41 的草稿 | 在所选文件夹建书，不弹目录对话框（记录 `showOpenDialog` 调用次数为 0） |
| CM-43 | 另一个空文件夹走「创作向导」，确定 | 输入框首行「我想创作一部新小说《…》，请带我一步步完成它。」 |
| CM-44 | 收起对话面板后从侧栏走「对话创建」 | 侧栏向导未打开；面板展开、输入框聚焦且光标在末尾 |
| CM-45 | 输入框已有草稿时「对话创建」 | 出现替换确认；「仍要替换」后草稿替换 |
| CM-46 | 回归：打开作品、导入作品、AI 起名 | 与 625 行为一致 |
| CM-47 | 题材卡「仙侠」入口 → 对话创建；窗口 800×700 | 草稿带题材行；对话面板显示，输入框聚焦且光标在末尾 |
| CM-48 | CM-42 建书后读回 | 作品清单 `title` 与所选文件夹路径正确，侧栏出现该作品 |
| CM-60 | 玄墨主题：AI 起名菜单、「按要求起名」浮窗、创建方式菜单（用户 2026-12-10 截图要求去掉外发光） | 前两者计算后的 `box-shadow` 只有 1px 描边；创建方式菜单仍有投影；存截图 |

CM-42、CM-48 需要可用模型；没有可用模型时标为「未执行」，不算通过。

## E. 台账

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| CM-50 | `docs/implementation-boundaries.md` | 有 2026-12-10 批准 626 的记录 |
| CM-51 | `docs/requirements-traceability.json` | 有 626 条目，引用本文件用例编号与证据；JSON 合法，原有条目不变 |
