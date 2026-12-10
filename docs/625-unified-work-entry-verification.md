# 625 创建作品入口合一 · 验证记录

日期：2026-12-09 至 2026-12-10。Node v24.18.0，macOS（本机）。Windows 未执行。

## 1. 结论

- 单元 + 源码级：本任务新增 7 个测试文件，71 个测试全部通过。
- 浏览器组件（真实 React 组件 + 受控桥接）：`work-entry-dialog` 17/17，改动影响的 `chat-empty-state` 35/35、`sidebar-surfaces` 中 SS-06 通过；这些是组件证据，不算真实平台通过。
- 真实 Electron（隔离数据根，真实 DeepSeek 模型，只替换系统目录对话框）：r5 共 20 项，19 项通过；WE-100 在 Playwright 下失败，原因是 Playwright 自带的调试端口，见 §4。之后为修复 r5 暴露的问题又改了两处代码（§5），重跑 r6 时 Playwright 无法启动 Electron（运行环境 `pgrep` 报 `sysmond service not found`），**r6 未执行**。
- 全量 `npm test`：见 §3。

## 2. 本任务测试

| 文件 | 结果 | 覆盖 |
| --- | --- | --- |
| tests/unit/work-entry-probe.test.ts | 16/16 | WE-01–20、WE-18b（R1-1/R2-5）、WE-14 limited |
| tests/unit/work-entry-controller.test.ts | 19/19 | WE-21–36、R2-1/R2-2/R2-4、代码审核 #1 |
| tests/unit/work-entry-rules.test.ts | 5/5 | WE-56–62 |
| tests/unit/work-title-suggestion.test.ts | 10/10 | WE-46–54、WE-47b |
| tests/unit/novel-import-work-entry.test.ts | 6/6 | WE-41–44、WE-114、代码审核 #6 |
| tests/unit/work-entry-wiring-static.test.ts | 7/7 | WE-30/37/37b/38/39/43/55/115/116/124 |
| tests/unit/work-entry-errors.test.ts | 1/1 | 代码审核 #1 渲染端 |
| tests/browser/work-entry-dialog.test.ts | 17/17 | WE-63、70–92g、105、109、115f、117–119 |
| tests/browser/chat-empty-state.test.ts | 35/35 | 入口改动后回归；WE-67、68、104（真实链路 body 带 workEntryTarget）、109 |

## 3. 全量 npm test

最后一次（2026-12-10，含全部修复）：5682 个测试，5624 通过，**56 失败**，19 个文件。日志中无任何 docs/625 代码（workEntry、probeWorkFolder 等）出现在失败栈里。

分类（对照 `git worktree add --detach` 的 HEAD 副本，同一命令逐文件重跑）：

| 类别 | 失败所在 | 依据 |
| --- | --- | --- |
| HEAD 已失败 | lotm-import-audit、lotm-local-import-audit、novel-import-*（细纲、识别、PDF、场景、会话）、macos-release（codesign）、release-optimization（运行时闭包 ENOENT）等 | HEAD 副本同样失败 |
| 其他未提交改动（docs/623 窗口加载防护，非本任务） | root-relocation-*、root-maintenance-*、startup-recovery-window、work-lease-main-review、renderer-prompts RPM-12 | 栈为 `createWindowDiagnostics` path undefined、`createLoadRecovery`/`testFailureHooks is not defined`，RPM-12 计数的是 `window-load-wiring.ts`；这些文件均不是本任务所改 |
| 全量负载下偶发 | LOTM-L-C04、NI-LB07、OPT-M06 | 单独运行均通过 |

第一次全量运行中有 6 个失败由本任务引起：源码级测试抽取 `releaseOwner` / `DesktopApp` 运行时缺少新标识 `workEntry`、`WorkEntryDialog`。已在 `tests/helpers/main-function.ts` 默认值和 4 个夹具中补齐，并把新 effect 放到原有 effect 之后；这 5 个文件复跑全部通过（configuration-files-review 18/18、file-export-main-review 3/3、file-export-main 4/4、recovery-export-review 7/7、desktop-backup-removal-ui 8/8）。

浏览器层另有 HEAD 已失败的 text-context-menu（11 项）与 sidebar-surfaces SS-03；sidebar-surfaces SS-06 因侧栏入口改为先弹对话框而失败，已在夹具中挂载 WorkEntryDialog 并修正断言，复跑通过。

## 4. 真实 Electron r5

驱动：`scripts/verify-work-entry-625.mjs r5`；报告与截图：`docs/625-unified-work-entry-evidence/r5/`。根目录 `~/shakeink-test-roots/work-entry-625`（模型状态复制自 position-616，作品目录为空）。证据不含 Key。

| 编号 | 结果 | 说明 |
| --- | --- | --- |
| WE-99a | 通过 | 原生菜单「文件 → 创建作品」与 ⌘N（sendInputEvent 真实按键）都打开对话框，不直接打开向导 |
| WE-71 | 通过 | 空文件夹无识别标签和说明，标题「创建作品」 |
| WE-93 | 通过 | 全流程 `showOpenDialog` 只调用 1 次（标题「选择作品文件夹」，openDirectory+createDirectory）；所选目录出现 `shakeink-work.json`，title「雾港来信·验证」、phase ready；侧栏出现书名 |
| WE-73/95 | 通过 | 同一文件夹再选：标题与按钮「打开作品」，名称自动填入，AI 图标隐藏，「已在作品列表中…」 |
| WE-95/122 | 通过 | 不重复加入，侧栏行获得焦点，Tab 数不变 |
| WE-94 | 通过 | 从列表移除（保留文件）后再选：「这是玄印写作的作品《…》。」，打开后回到列表 |
| WE-76 | 通过 | 小说文件夹：「导入作品」、书名「青崖剑录」、「找到 3 个可导入的文件…」、「⚠ 另有 1 个 EPUB/MOBI 暂不支持，不会导入。」 |
| WE-96 | 通过 | 不弹来源选择框（showOpenDialog 0 次），导入向导停在来源核对步骤（向导标题「确认文件」），会话标题为对话框中的「青崖剑录·导入验证」 |
| WE-97 | 通过 | 图片文件夹「不能使用」、仅 EPUB/MOBI「暂不支持」，主按钮禁用 |
| WE-98 | 通过 | DeepSeek-V4.1-Flash：快速起名 3 次（2.0–2.7 s）互不重复，按要求起名 1 次，均非空、2–20 字。**用例要求的本地 ollama 开思考小模型未执行**（本机只有 qwen2.5:0.5b，未配置进隔离根） |
| WE-107b | 通过 | 确认空文件夹后放入文件再发送：toast「创建作品需要空目录…」，草稿保留；再次发送弹出「原来选择的文件夹已失效，请为《变化验证》重新选择独立的空目录」 |
| WE-99c | 通过 | 菜单「打开作品」：原生「打开作品目录」，不出现新对话框 |
| WE-99d | 通过 | 侧栏「导入作品」：原生多选「选择小说文本文件或文件夹」，不出现新对话框 |
| WE-100 | 未通过（测量方法） | Playwright 以 `--remote-debugging-port=0` 启动，Electron 监听 2 个 127.0.0.1 调试端口。另以不经 Playwright 的普通方式启动同一构建（`SHAKEINK_TEST_ROOT=… Electron <repo>`），主进程及其 3 个子进程 `lsof -iTCP -sTCP:LISTEN` 均无输出 |
| 控制台 | 通过 | 无页面错误 |

未执行：WE-99e（对话中 AI 自主建书依赖模型决策）、WE-99f（首屏「新建作品」）、WE-91b 玄墨截图（驱动只切换了 class，没有经过主题设置，截图 12/13 不作为主题证据）、WE-92f、WE-105c、WE-115g、WE-125（Windows，无目标机）。

## 5. r5 之后的修改（未经真实 Electron 复验）

1. `ChatPanel.sendText` 建书失败 toast 去掉 Electron 远程调用前缀。r5 中 toast 显示为「Error invoking remote method 'desktop:request': Error: 创建作品需要空目录…」（WE-107b 截图）；改后只显示中文原因。该路径在 docs/625 之前就存在。
2. `DesktopApp` 中 `observeWorkEntryTargets` 的 effect 移到原有 effect 之后（不改行为，保持源码级测试的 effect 顺序）。

两处均有类型检查与单元/组件测试覆盖，真实 Electron 复验（r6）因运行环境无法启动 Electron 未完成。

## 6. 代码审核

`docs/625-unified-work-entry-code-review.md`：有条件通过，2 中 8 低，已全部修复（见该文件「修复记录」）。
