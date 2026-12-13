# 630 · 测试用例独立审核（第 2 轮）

日期：2026-12-12。审核对象：`docs/630-markdown-wysiwyg-test-cases.md` 第 2 版。对照：方案第 4 版、设计稿 README v23、`style.css`、`check-flow-items.txt`、AGENTS.md 和相关源码。只读审核，未改任何文件。CodeGraph 连接失败，全部核对用 grep/read 完成。

**结论：可以开始实施。** 本轮没有阻断问题。第 1 轮的 3 个阻断中，B1 已解决，B2、B3 部分解决。新发现 7 个主要问题，分布在真实 Electron 的离线与菜单驱动、右键菜单启用值、夹具组件、悬浮按钮样式和字体断言几处。第 1 期（依赖、许可脚本、`live/` 纯函数）不受影响，可以立即开始；7 个主要问题在用例第 3 版改正，由主代理逐条核对即可；N-M3 同时需要改方案 §4.9，必须在第 8 期之前完成；N-M1、N-M2、N-M7 必须在真实 Electron 验证之前完成。落实见用例第 3 版 §8。

## 第 1 轮问题复核

| 编号 | 结论 | 理由 |
|---|---|---|
| B1 | 已解决 | §0 替身已补 `showTextContextMenu` 等四个方法，右键做法与 `text-context-menu.test.ts:25-27,49-55` 一致。启用值的具体预期仍缺，见 N-M3。 |
| B2 | 部分解决 | 种子内容已写明，但测试根的组装顺序没写，照写跑不通，见 N-M7。 |
| B3 | 部分解决 | WE-19 矩阵已加；应用菜单引用 `smoke-commands.mjs:55`（`getMenuItemById('text.cut').click()`）属实。右键菜单的驱动引用有误，照做会丢失选择，见 N-M2。 |
| M1 | 已解决 | WB-300、WB-301 已加。本机 playwright-core 1.63 对应的 webkit-2359 已在缓存中，可以运行。WB-301 的触发方式未写，见次要。 |
| M2 | 已解决 | WB-00 探针已加；探针不通过时记为未执行。 |
| M3 | 已解决 | WB-15、WB-16 已加；`desktop.css:180` 的正文变量可对照。 |
| M4 | 已解决 | 方案 §4.6 加了 `shape` 与 `shapeGuide`，WI-12 和 WB-220/234/235 已断言。非法 `shape` 没有校验用例，见次要。 |
| M5 | 已解决 | WB-12、WB-200、WB-201、WB-220 都有 CRLF 变体。 |
| M6 | 已解决 | WB-12 和 WB-224 已扩充；方案已注明「文字不等」是不可达的防御分支。 |
| M7 | 已解决 | 路径已写明（经适配器写入 `writeClipboardText`）。但「只有复制启用」与现有行为冲突，见 N-M3。 |
| M8 | 已解决 | 方案 §4.13 改为外链图片不创建 `<img>`，WB-40 与种子相应调整。WE-01 的测量方法有误，见 N-M1。 |
| M9 | 已解决 | `ThemeProvider` 与 `providers.tsx:20` 一致，字体 loader 和加载计数已加。WE-08 的断言不成立，见 N-M6。 |
| M10 | 已解决 | CR611-61（`chapter-reader.test.ts:101-109`，校验 `status` 与 `currentSha256`）；`workspace-surfaces.test.ts:34-44` 用 AST 取最后一个匹配；RB-14b（:272-284，同一个测试覆盖 14b–14e）；RU-03（:33-45）。 |
| M11 | 已解决 | WE-20 已加。 |
| 次要 | 大部分已解决 | 未解决：WE-01 断网方法写错（N-M1）；WE-08、WE-10 新写法仍不可测（N-M6、N-M1）；WU-84 行号偏 1 行。WI-10 引用属实（当前 31 / 502）。§5 证据标签符合 `check-browser-file-regression.mjs:9-12`。 |

## 新问题

### 阻断

无。

### 主要

- **N-M1 WE-01 的断网方法和 WE-10 的请求记录都测不到要测的东西**：`session.enableNetworkEmulation` 本仓库没有使用，是运行时 session 方法，只影响 Chromium 网络；主进程模型网关用 Node `globalThis.fetch`（`desktop/main/index.ts:452`、`model-service.ts:109`）。产品已在 `index.ts:522` 装了 `onBeforeRequest`，驱动再注册会替换产品的过滤器；要记录被取消的请求须包装注册函数，现成做法见 `scripts/smoke-onboarding.mjs:32`、`scripts/smoke-byok.mjs:52-56`（拒绝 `net.fetch`、TCP 守卫、`SHAKEINK_OFFLINE_GUARD_REPORT`）。WE-10「`onBeforeRequest` 记录中只有模型端点的请求」永远空着通过（模型请求不经 session webRequest），违反证据要求。修改：WE-01 照 smoke-onboarding 的守卫启动；WE-10 改为「渲染层 http(s) 请求为 0」，模型请求经网关真实响应确认。
- **N-M2 右键菜单的选择方式引用有误**：`verify-api-key-reveal.mjs:51-58` 只记录菜单项，:93 调用 `closePopup`，从不点菜单项；正文右键菜单 `popup` 带 `callback: cancel`（`desktop/main/text-context-menu.ts:37`），先 `closePopup` 会让 `finish(null)` 先完成。修改：钩子里按 id 直接调用菜单项 `click()`，不先关闭；照 `verify-text-context-menu.mjs:45-46` 包装 `desktop:text-context-menu` 处理器读出返回的命令作证据。应用菜单可先 `closePopup` 再 `click`（`verify-plot-template-library.mjs:48-53`）。
- **N-M3 右键菜单启用值没有预期，WB-129 的预期会让现有功能退化**：创作简报现由通用捕获处理，选中文字时「引用到对话」（`text.quote`）启用，「全选」恒为启用（`text-context-selection.ts:46,53`）；范围内编辑器现默认 Monaco，提供 `text.quote`、`text.delete`、`editor.context`（`monaco-text-context.ts:23,26`）。方案适配器只写了复制、剪切、粘贴、全选，照此实施会失去「引用到对话」。修改：方案 §4.9 补齐四种形态（可编辑正文、只读、单元格、框选）的 capabilities；§3.7 列逐项预期表；新增 `text.quote` 与 `text.delete` 用例。
- **N-M4 WB-07 与 v20 / WYS-17 矛盾**：WB-07「按钮组无底色」是 v16 的规定；v20 改为半透明编辑器底色加模糊（原型 `style.css:67-68`）。修改：WB-07 改为「按钮无边框无底色；按钮组有半透明底色和模糊，无边框」，WB-03 加计算样式断言。
- **N-M5 浏览器夹具的组件对不上**：流式只读不在 `StoryWorkflowPanel`：:44 创作简报是一次查询结果；:64 `StoryActivityPanel`、:72 `StoryLivePreview` 由 `useStoryActivityStore` 驱动，仅在 `activity.conversationId` 等于当前对话、`state === "working"`、`targetTabId === tab.id` 时渲染。WB-200、WB-270 需要 `SettingContentEditor`（或 `SettingPanel`）、`PlanningWorkspace`、`ProseView`，§0 未列。修改：§0 补组件、store 驱动方式与端点桩。
- **N-M6 WE-08「KaTeX_* 字体均为 loaded」必然失败**：`document.fonts` 按需加载，未用到的为 `unloaded`。修改：只断言所用字体（如 KaTeX_Main、KaTeX_Math）为 `loaded`、无 `error`、协议处理器日志无失败请求。
- **N-M7 真实测试根与种子的组装顺序没写**：只复制 3 个文件、写空 `catalog.json` 的根没有 `inbox` 目录；`Workspaces.initialize` 要求 `inbox` 存在（`desktop/service/workspaces.ts:214-215`）；`seed-selection-ai.ts:21-23` 另建 `base/data` 根、用 `defaultState`（无模型）并断言目录名，不能照搬；「移出租约回执」对只复制 3 个文件的根不适用。修改：写明顺序（种子脚本用 `Workspaces` 新建根并写数据 → 从 position-616 只复制 `state.json`、`model-catalogs.json` → 按新根标记写 bootstrap `data-root.json` → 读回核对），或照 `verify-text-context-menu.mjs` 直接用 `Workspaces` 加 prisma 建数据。创作简报只需一条带 `brief` 的创作流程记录（`StoryWorkflowView.brief`）。

### 次要

- WU-84：方案新通道 text ≤ 200000、html ≤ 400000，现有 `desktop:clipboard-write` 允许 1 MiB（`index.ts:751`），大表格经新通道会失败而纯文本成功；「超长拒绝」没写数值。
- WU-84 行号：`backup-removal-main.test.ts` preload 范式在 :20-26，主进程处理器在 :8-14；`clipboard-ipc.test.ts:16-20` 有夹具，其 `clipboard` 桩没有 `write`，需要补。
- WI-03：没有非法 `shape`、`cells` 缺范围的用例；`INVALID_KIND` 方案中未定义。
- WB-47 中位数 < 16 ms 与方案「单次事务 < 16 ms」不一致。
- WB-35「第一帧截图」不可测，改为第一个 rAF 回调中检查 DOM（表格控件存在、无 `|` 源码行）。
- WE-15「截图比对一致」无标准（像素差阈值、遮盖光标与时间等变化区域）。
- WB-301 未写原生 `copy`/`paste` 触发方式（如 CDP `dispatchKeyEvent` 带 `commands:["copy"]`）与 `grantPermissions`。
- §3.16 排在 §3.15 前；WB-300 文件在 `tests/browser/` 下会被全量回归扫入，应排除或单独标注。
- §6.2：第 105 项应映射 WB-235；第 3 项「正文从编辑器顶边开始」与第 111 项「框选操作后表格复原」没有对应断言。
- 方案 §4.1「其余不传 `defaultMode`」有误：`StoryWorkflowPanel.tsx:44/64/72`、`ChapterHistory.tsx:184` 都传了 `defaultMode="preview"`。
- WE-06、WE-13 需要真实模型，没写归入联网那次运行。
- 缺：代码视图中悬浮按钮避开 Monaco 自绘滚动条；单元格 DOM 中 `javascript:` 链接输出为文字（WU-23 只测 `tableHtml`）。

## 确认无误

- `smoke-commands.mjs:55` 经主进程调用菜单项 `click()`；`verify-api-key-reveal.mjs:51-58` 是 `Menu.prototype.popup` 钩子（只记录）。
- `scripts/seed-selection-ai.ts` 存在，只建合成数据并断言路径。
- `plot-template-library.test.ts:23-24` 断言两个计数，加 1 条后应为 32 / 503。
- `desktop:command` 的 `detail` 为命令 id 字符串（`DesktopApp.tsx:160`），监听在 `DesktopCommandController.tsx:87-99,161`；`md.*` 在非 markdown/preview 作用域被忽略，与 WB-147 一致。
- 引用的命令 id 全部存在；提示文案「此命令在当前视图不可用」（`DesktopCommandController.tsx:46`）、「文本操作未完成…」（:49）存在。
- 「编辑」菜单含全部 `text.*`；右键菜单 editor 形态含撤销与重做，preview 形态不含（`text-context-menu.ts:24`）。
- `selection-ai.ts:43-50` 错误码与状态码和 WI-03 一致。
- `liveEditor.escape` 与 `ai.stop`、`selectionAi.escape`、`storyNavigation.escape`、`worldline.escape`、`ai.mentionClose` 互斥，WU-64、WU-65 成立（`command-registry.ts:14-21`）。
- reuse-manifest 字段为 `source`、`sha256`、`disposition`、`allowedChanges`、`status`；7 个调用点与 `use-editor-commands.ts` 当前 `imported-unmodified`，WU-87 范围正确。
- 用例 ID 260 个无重复，引用都能对上；§6.1 仅 WU-44（占位）、WE-18 未映射，合理；§6.2 覆盖 1–220。
- `chat-message-tone-panels:22,60`、`work-menu-items:74-75` 引用属实。
- 证据分级符合 AGENTS.md。
