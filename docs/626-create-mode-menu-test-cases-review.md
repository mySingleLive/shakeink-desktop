# 626 创建作品菜单 测试用例 独立审核

日期：2026-12-10。审核对象：`docs/626-create-mode-menu-test-cases.md`，对照 `docs/626-create-mode-menu-plan.md`（§6 审核修订优先）、`docs/626-create-mode-menu-plan-review.md`、UI 稿 `design/create-mode-menu/index.html`、AGENTS.md，以及现有夹具 `tests/browser/work-entry-dialog.test.ts`、`tests/browser/chat-empty-state.test.ts`。只读审核，未改源码和用例文档。

结论：A、B 两组基本完整，可以直接落到现有夹具上。C 组层级写成「B 或 U 源码级」，CM-33 的前提与源码不符，R-B2 的停止条件和 R-S5 没有用例，E 层没有检查光标是否在末尾。以下阻断项修订后可以进入实现。

## 阻断

### T-B1 C 组不能用源码级测试计为通过
- C 组标题写「B 或 U 源码级」。按 AGENTS.md 和方案审核「测试计划」第 3 条，源码级测试不能证明 ChatPanel 消费请求的行为，不能计为通过。
- 要求：CM-30 至 CM-39 全部定为 B 层，放进 `tests/browser/chat-empty-state.test.ts`，与 R-T 一致。用例文档要写明该夹具需要的扩展，因为它现在缺这些能力：
  1. 侧栏入口。夹具只能从 ChatPanel 打开对话框（origin 固定为 chat），需要暴露 `openWorkEntry("sidebar", preset?)`，CM-34 才能做。
  2. 撤销参数。`window.desktop.workEntry` 现在只记录 `['workEntry', action.type]`，不记录 `target`，CM-33 和 CM-38 无法断言撤销的是哪个令牌。需要记录完整的 action。
  3. confirm 结果可控。现在 confirm 固定立即返回同一个 target，CM-26 的 chat 版本（迟到结果）和「旧请求未被取走」都需要能延迟或排队返回。
- 夹具里没有 SidebarTree，所以 CM-34 的「侧栏向导不打开」在 B 层只能用「请求被 ChatPanel 取走、`wizardRequest` 为 null、夹具里的 CreateNovelDialog 没有打开」来证明。SidebarTree 一侧由 CM-08（U）和 E 层侧栏入口（CM-44）证明。用例要按这个分工写清楚。

### T-B2 CM-33「生成中」与源码不符，R-S5 没有用例
- `canSend = recoveryStatus === "ready" && !creatingNovel`（`ChatPanel.tsx:942`），`canOpenWizard = canSend && !composing`（`:1747`），两者都不看 `isGenerating`。生成中输入框仍然可用。按 R-S5，这时会新建会话并停止生成，不会撤销令牌。CM-33 按现在的写法，实现正确时反而会失败。
- 要求：
  - CM-33 的触发条件改为：`creatingNovel` 为 true、`recoveryStatus` 不是 ready、正在输入法组合中。每种各断言一次：`revoke` 的 target 等于本次令牌；toast 为「暂时无法填入对话，请稍后重试」；`draft`、`draftId` 不变；没有新会话。做法：先打开对话框并选好文件夹，再 `patch` 进入不可用状态，然后点「对话创建」。
  - 新增 R-S5 用例：先让夹具流式响应在生成中暂停（夹具已有 `defer` 机制），再走对话创建。断言旧生成被停止（`isGenerating` 变为 false），新会话草稿为模板，令牌已绑定。E 层顺带确认没有残留的生成状态。

### T-B3 R-B2 的聚焦停止条件和超时行为没有可执行的用例
- 方案审核把 B2 定为阻断。R-B2 规定了每帧聚焦、三个判据（`activeElement`、宽度 > 0、`editorToText === 草稿`）、`draftId` 变化或焦点被用户移走时停止、超时不报错。现有 CM-31、CM-32、CM-39 只覆盖正常结果。CM-39 写的「用户在此期间点击其他输入框」也没给出制造这段时间窗的方法。在夹具里输入框立即可聚焦，重试循环第 0 帧就结束，所以这条用例实际测不到停止条件。
- 要求：给出一种确定的方法让循环停留若干帧。例如用 `f.resize(0, …)` 把输入框宽度压到 0，或者在测试里给面板加 `inert`。在这段时间里分别做三件事：
  1. 聚焦夹具中另一个输入框，恢复宽度后焦点仍在那个输入框。
  2. 触发 `newDraft`，让 `draftId` 变化，旧循环不再移动焦点和光标。
  3. 一直保持宽度为 0，超过 45 帧后：没有 pageerror，没有 toast，草稿已经写入。
- CM-31 要写明光标位置的判定：`getSelection().isCollapsed`，且选区末端位于输入框最后一个文本节点的末尾，或者用 Range 比较得出光标在 `editorToText` 文本的末尾。

### T-B4 E 层没有检查光标是否在末尾
- 方案审核 B2 要求 E 层在「对话面板收起」「窄屏、内容区在前」两种起点都检查焦点和光标末尾。CM-44 只写了「面板展开、输入框聚焦」，CM-47 只写了「显示并聚焦」，CM-41 也没有检查光标。
- 要求：CM-41、CM-44、CM-47 都断言 `document.activeElement` 是输入框，选区折叠在文本末尾，截图作为证据。CM-47 要写明窗口宽度的具体数值，以及起点是「内容区在前」。

### T-B5 菜单项不能用 ↩ 或空格选择
- UI 稿写的是「↑↓ 切换，↩ 选择」，方案 §3 写的是「↩/空格由原生 button 触发」。CM-19 只测了 ↑↓ 循环，没有测选择。
- 要求：CM-19 补充两步：焦点在「对话创建」时按 ↩，`confirm` 调用一次且 `route === "chat"`；焦点在「创作向导」时按空格，`route === "wizard"`。按键用 `page.keyboard`，并断言对话框没有因为 Base UI 的默认行为被关闭两次，也没有出现 pageerror。

## 建议

- S1 CM-13 补充布局断言。UI 稿要求菜单向上展开、右对齐。R-S4 要求菜单项为横排（图标 + 两行文字），透明桥在菜单底部。用 boundingBox 断言：菜单底边 ≤ 按钮顶边；菜单右边与按钮右边相差 ≤ 1px；菜单项内图标的 x 小于文字的 x，两行文字上下排列。
- S2 CM-14 写清时间点。移出后 100ms 时菜单仍在，移出后 250ms 时菜单已关闭。鼠标停在按钮和菜单之间的 8px 间隙时，菜单不关闭。
- S3 CM-10 补充两种情况：名称全为空白，以及菜单打开时清空名称。§3 规定按钮变为不可用时菜单要关闭，现在只有 CM-25 测了确认中关闭。
- S4 补充 confirm 失败的用例：confirm 返回 CHANGED 或抛错，对话创建路径下页脚和菜单恢复，令牌不残留，`wizardRequest` 为 null。方案审核「测试计划」第 2 条列过这一项。
- S5 CM-18 拆成两条：从 `#trigger` 进入不带 preset，`wizardRequest.preset` 为 undefined；用 `mountWorkEntry({ preset: "仙侠" })` 进入时 preset 为「仙侠」。另外补充一条：「对话创建」路径下对话框关闭后，焦点不回到入口（`handedOff`）。
- S6 CM-21 写明文字要与 `CreateNovelDialog.tsx:473/477` 逐字相同：「将替换输入框已有内容，确认？」「仍要替换」。另外补充：确认态下菜单不可打开。
- S7 CM-30 补充以下断言：`pendingNovelTarget.requestId === novelCreationRequestId`；`draftNovelId` 为 null；夹具中的 CreateNovelDialog 没有打开；`/api/chat` 没有 POST。
- S8 CM-34 扩展为 ChatPanel 侧的四种 origin × route 组合。sidebar + wizard 这一种不能被 ChatPanel 取走（`wizardRequest` 保留）。其余三种由 ChatPanel 消费，并分别检查结果：chat 路线填入草稿，chat + wizard 打开向导。
- S9 CM-35「行为同 625」太含糊。应写成可检查的期望：向导打开，`preset` 与入口一致；确定后草稿首行带书名；`pendingNovelTarget.token` 等于本次令牌。至少在 chat-empty-state 夹具里做一次带书名的首行断言，因为 CM-01 是纯函数测试，不能证明 `CreateNovelDialog` 真的传了 `entry?.title`。
- S10 CM-37 写明 `workEntryTarget` 的值等于本次 target，并断言 POST `/api/novels` 只发生一次。CM-38 补充「点创建对话」的变体，以及发送建书后令牌不再被撤销。
- S11 CM-27「对比可读」不可检查。改为：菜单背景、文字、悬停色的计算值等于当前主题令牌的计算值；说明文字的对比度 ≥ 4.5:1。两套主题各截图一次，作为证据。
- S12 现有用例回归：`work-entry-dialog.test.ts` 中用 `primary(page, "创建作品")` 精确匹配主按钮的用例（例如 WE-70/71/72）在加上 ▾ 后必须原样通过。▾ 图标需要 `aria-hidden`，不能改变按钮的可访问名称。chat-empty-state 中的 `throughWorkEntry` 同理。建议在用例文档里列为一条回归用例。
- S13 CM-09 写明观察方式：`calls` 中先出现 `{type:"revoke", target: 旧}`，后出现第二次 confirm 对应的 `wizardRequest`。这条在 work-entry-dialog 夹具里可以做，因为那里没有消费者，请求会一直留在 store 中。建议放在 B 层，或者同时放在 U 层和 B 层。
- S14 CM-42/48 依赖模型。没有可用模型时只能记为「未执行」，不能记为通过。建议写明使用 `position-616` 的小模型根，并说明怎样读回作品元数据（书名、文件夹路径、作品清单）。
- S15 R-S7 台账没有对应的验收项。建议加一条检查：`docs/implementation-boundaries.md` 中有 2026-12-10 的批准块；`docs/requirements-traceability.json` 中有 626 条目，且已有的未提交条目没有被改动。
