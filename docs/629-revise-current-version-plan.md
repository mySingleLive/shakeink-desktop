# 629 · 「告诉 AI 怎么改」技术方案（第 2 版）

日期：2026-12-11。依据：
- 调研 `docs/629-revise-current-version-research.md`。
- 用户批准的 UI 设计稿 v4 `design/revise-current-version/index.html`，批准记录 `docs/implementation-boundaries.md` USER-2026-12-11-REVISE-CURRENT-VERSION。
- 第 1 轮独立审核 `docs/629-revise-current-version-plan-review.md`，落实情况见 §7。

## 1. 范围

| 文件 | 改动 |
| --- | --- |
| `src/components/chat/RevisionComposer.tsx`（新） | 「告诉 AI 怎么改…」收起与展开输入框 |
| `src/components/chat/StoryTaskNavigationPanel.tsx` | 首页列表末尾挂 `RevisionComposer`；删除「修改要求」；草稿；提交；Esc 归属 |
| `src/components/chat/AskUserPanel.tsx` | 透传可选 `novelId` |
| `src/components/layout/ChatPanel.tsx` | 三处小改：<br>① `<AskUserPanel novelId={entityNovelId}>`；<br>② `getMentionAtCaret` 移出本文件，改为 import；<br>③ `ai.stop.enabled` 增加 `!storyNavigationEscapeOwner()`，`composer.focus` 在主输入框不存在时展开修改框 |
| `src/components/chat/composer-editor.ts` | 导出 `getMentionAtCaret`（原样移入）与 `filterMentionGroups`（ChatPanel `:1095` 的过滤逻辑原样移入） |
| `src/lib/desktop/story-navigation-escape.ts`（新） | Esc 归属登记，照 `selection-ai-escape.ts` |
| `desktop/shared/commands.json`、`command-registry.ts`、`command-catalogs.generated.json` | 新命令 `storyNavigation.escape`（global，Escape）及上下文 |
| `src/lib/desktop/composer-shortcuts.ts` | `composerBindingHint` 增加可选动词参数（默认「发送」） |
| `src/lib/services/story-task.ts` | `validateTaskScope` 多对象 revise；收尾目标合并 |
| `src/lib/services/chat-action.ts` | revise 多对象回执与提示词 |
| `src/lib/services/story-workflow.ts` | `storyStepContext` 多对象上下文 |
| `src/lib/planning-adjustment.ts` | `focusKeys` 优先取 `scope.targetKeys` |

不改：
- 评审、评分与认可规则；
- 目录里的「重新设计已有内容」表单（仍为单选）；
- 主输入框的编辑与发送逻辑。

## 2. 服务端

1. **范围校验** `validateTaskScope`：
   - `:216` 的 `targetKeys.length > 1` 改为只对非 revise 任务生效。
   - `:232` 改为 revise 需要 1–20 个且不重复的对象。
   - 对象必须存在、不得为正文（`:221`），这两条不变。
2. **回执** `chat-action.ts:104`：
   - improve 仍为 `every`。
   - revise 改为 `some`，至少有一个所选对象得到实际写入回执。
3. **执行提示词** `chat-action.ts:45` 的 revise 句补充：
   - scope.targetKeys 是作者允许修改的范围，只修改 requirements 实际涉及的对象，其余保持原样；
   - requirements 中 `@[类型/名称](标识)` 是作者引用的资料。
4. **多对象上下文** `storyStepContext`：`action.scope?.targetKeys.length > 1` 时给出 `targets: [{ artifact, review }]` 全部对象，`target` 字段保留第一个以兼容。改进类多对象（improve-current）同样受益。
5. **`focusKeys`** `planning-adjustment.ts:61`：来源为 storyTask 且 `scope.targetKeys` 非空时用它，否则保持原逻辑。
6. **收尾目标** `prepareStoryTask`：
   - 当前回合 action 为 revise 且带 `scope.targetKeys` 时，评审只针对实际回执中的对象（`completed`）。
   - 面板 `targets` 取 `completed ∪ scope 内仍存在的对象`，保持作者选定的顺序，让未改的对象留在「这一版」里继续可认可。
   - 未改对象不重新评审，沿用已有检查点。
   - 其他任务行为不变。

## 3. RevisionComposer

### 3.1 数据与提交
- **可修改对象** `revisable`：`navigation.targets` 中属于 `catalogEntities`（非正文、非 `phase:*`）的项。为空时不渲染：正文版本不提供此入口，正文修改继续走候选稿与抽卡流程，属于有意设计。
- **草稿**：面板 `drafts` 键 `revise-current`，值 `{ text, scope: { targetKeys, sourceKeys: [] } }`。
  - `targetKeys` 默认全选，恢复时过滤失效 key，过滤后为空则回到全选。
  - 展开状态由面板持有，挂载时草稿非空则展开。面板因发送卸载、失败后又出现时，同一 interaction 的草稿还在，入口自动展开。
- **提交** `run`：
  1. 依次检查：
     - `guard`、`busy`；
     - 有效模型（`hasSelectedModel` + `["chat-models"]` 缓存），没有时显示「请先选择可用模型」；
     - `meaningfulRequirements("revise", text)` 为空时显示「请写下要修改的地方」；
     - 长度：`label` 为 `按意见修改（标题、…）\n`，`label + text ≤ CHAT_MESSAGE_MAX(4000)`，超出时显示「修改意见过长：当前 N 字，最多 M 字」（芯片标识计入字数）。
  2. 调面板 `send(label + text, { kind: "catalog", taskId: "revise", scope: { targetKeys, sourceKeys: [] }, requirements: text })`。
  3. 提交成功后记入历史，见 §3.3。
- **失败**：与 A–E 等其他面板回答走同一路径。
  - 409 等错误显示在对话流里（`use-agent-chat.ts`）。
  - 面板重新出现时由草稿恢复展开。
  - 主输入框可能被写入包装文本（`ChatPanel.tsx:1324`）。这是现有回答路径的行为，本次不改，用例记录。

### 3.2 外观与结构
- **收起态**：原生 `<button data-revision-entry aria-expanded=false aria-controls=…>`，外观同 AI 输入框收起态。
  - 笔形图标为灰色描边，与 A–E 序号一致。
  - 文案：草稿为空时显示「告诉 AI 怎么改…（@ 引用角色 / 设定；{提示}）」，`{提示}` 为 `composerBindingHint(..., "提交")`；草稿非空时显示首行，截断。
- **展开态**：
  - **修改范围**：多对象时为标签，`aria-pressed`；只剩一个时该标签 `aria-disabled` 并带 title「至少保留一个」；单对象时显示「修改 {标题}」。
  - **编辑区**：`div.chat-composer-editable`，`contentEditable`、`role=textbox`、`aria-multiline`、`aria-label="修改意见"`、`data-text-input`，`aria-describedby` 指向错误行。
    - 桌面端同步 `data-desktop-empty`，其他平台在文本为空时清空 innerHTML，同 ChatPanel `:1591-1610`。
    - 带 `.chat-composer-editable` 类，命令作用域即为 `composer`，`installComposerTextCommands` 的复制、剪切、粘贴、撤销、按词移动等对芯片整体生效。
  - **@ 引用**：`useMentionCandidates(novelId)`、共享的 `getMentionAtCaret` / `filterMentionGroups`、`MentionPopup`，并带 dismissed 语义（Esc 关闭后过滤词不变则不再弹出）。`novelId` 为空时不弹出，「＋」也不可用。
  - **芯片**：`renderDraftIntoEditor`、`insertMentionChip`、`insertDraftAtCaret`、`selectedEditorText`、`deleteDraftSelection`、`getDropTextOffset`，水合方式同 ChatPanel `chipHydrate`。`ComposerChipHoverCard` 只在展开分支内渲染。
  - **复制、剪切、粘贴、拖放**：处理函数与 ChatPanel `:2180-2235` 一致，包括 `consumeDesktopComposerPaste` 与场景芯片的作品归属检查。
  - **工具条**：「＋」分组子菜单，结构同 ChatPanel；「按意见修改」按钮，空文本或 busy 时 `aria-disabled`。

### 3.3 快捷键
在组件根节点用 `useDesktopCommands(…, rootRef)` 注册。主输入框此时已卸载，不会出现两个注册同时接收的冲突。

| 命令 | enabled | run |
| --- | --- | --- |
| `ai.send` | `!composing && !mention` | §3.1 `run`；条件不满足时提示，不插入换行 |
| `ai.newline` | `!mention` | `insertLineBreak` |
| `ai.mention` | `!!novelId` | 插入 `@` |
| `ai.mentionNext/Prev/Confirm/Close` | 同 ChatPanel | 候选导航；Close 记录 dismissed |
| `ai.clear` | 恒 | 全选后 `execCommand("delete")`，保留撤销 |
| `ai.historyPrev/Next` | 恒 | 独立历史 |
| `ai.models` | 恒 | `dispatchChatUiEvent(CHAT_OPEN_MODEL_PICKER_EVENT)` |

- **输入历史**：模块级 `new ComposerHistory()`，键为 `revise:${conversationId}`，只记修改意见原文，提交时 `remember`，不做 seed。主输入框历史里是包装文本，不能共用。
- **Web 回退**：`!bootstrap` 时由 `onKeyDown` 处理 Enter、Shift+Enter 与候选键，同 ChatPanel `:2236-2280`。
- 输入法组合中一律不处理。

### 3.4 Esc
- 新命令 `storyNavigation.escape`：global，默认 Escape，组「AI 输入框」，标签「收起修改框 / 关闭创作面板」。
  - 上下文 `{ storyNavigation: true, mention: false, worldlineEdit: false, selectionAi: false }`。
  - `ai.stop` 上下文加 `storyNavigation: false`。
- **归属登记**：`story-navigation-escape.ts` 照 `selection-ai-escape.ts` 实现。面板挂载时登记：
  - `root` 为面板 section；
  - `wants(t)` 在 `!mentionOpen` 时成立；
  - `run` 依次执行：展开中则收起并把焦点还给入口按钮；在子页则返回；否则 `onCancel`。
- 面板在根节点用 `useDesktopCommands({ "storyNavigation.escape": … }, sectionRef)` 注册。
- `ai.stop.enabled` 增加 `!storyNavigationEscapeOwner()`。面板只在非生成中显示，这一条是保险。
- **Web**：面板 window Esc 监听（`:42`）改用同一 `run`。修改框根节点的 `onKeyDown` 处理 Esc 并 `preventDefault`，所以焦点在标签或「＋」上时也先收起。
- 候选打开时由 `ai.mentionClose`（默认含 Escape，`command-registry.ts:11`）关闭候选。

### 3.5 点击外部收起
展开时在 document 捕获阶段监听 `pointerdown`，同时满足以下条件时收起：
- 目标不在修改框根节点内；
- 不在 `[role="menu"]` 或 `[data-slot$="-content"]` 内；
- 草稿判空为真。

打开菜单时点击外部，菜单与修改框会同时关闭。空草稿下这样处理可以接受。

## 4. 面板改动
- 首页推荐列表之后（含空选项提示）渲染 `RevisionComposer`，已认可状态同样显示。
- 删除「修改要求」按钮。
- `busy` 和 `guard` 共用。
- `composer.focus`（Cmd+L）：ChatPanel 里主输入框不存在时，点击 `[data-revision-entry]` 展开修改框并聚焦。

## 5. 风险
- **ChatPanel 移出两个函数**：只移动、不改逻辑，由主输入框 @ 相关的浏览器用例回归。
- **revise 回执放宽为 `some`**：只影响 revise。improve 保持 `every`。
- **新 Escape 命令**：用快捷键冲突单元测试和真实 Electron 的 `sendInputEvent` 验证。

## 6. 验证分层（用例另文）
- **单元**：命令目录与冲突（`storyNavigation.escape` 不与 `ai.stop`、`selectionAi.escape`、`worldline.escape`、`ai.mentionClose` 产生新冲突）；`composerBindingHint` 动词；`getMentionAtCaret`、`filterMentionGroups`；`validateTaskScope`。
- **集成（PGlite）**：多对象 revise 经 `consumeStoryTask` 成功且不写认可；收尾目标合并；`some` 回执；`storyStepContext` 多对象。
- **浏览器（真实组件与样式，bootstrap 为模拟）**：交互、键盘、提交载荷。台账标为模拟环境。
- **真实 Electron**（`sendInputEvent` 或 CDP 按键）：Esc 分层、快捷键、@ 引用；真实模型执行修改，回读设定内容变化、未认可，面板再次出现。

## 7. 第 1 轮审核落实
| 问题 | 落实 |
| --- | --- |
| B1 | §3.4 |
| B2 | §2.1 |
| B3 | §2.2、§2.3、§2.6。保留用户批准的「默认全选」，范围语义为允许修改的对象 |
| M1 | §2.4、§2.5 |
| M2 | §3.3 独立历史 |
| M3 | §3.1 模型预检与失败路径 |
| M4 | §3.3 `ai.send` enabled 只看 composing 和 mention |
| M5 | §1 共享函数移入 composer-editor，带 dismissed 语义 |
| M6 | §3.2 |
| 次要 | 长度、占位、动词、clear、菜单 data-slot、Esc 焦点、无障碍、Cmd+L、正文说明、文案，分别见 §3.1–§4 |

## 8. 第 3 版修订（据用例审核 `docs/629-revise-current-version-test-cases-review.md`）

1. **消息格式与长度**：
   - 面板 `send` 会包装为 `【回答问题】「{title}」接下来做什么？\n我的回答：{label}`，再 `.slice(0, 4000)`。
   - 修改框不绕开包装，与 A–E 一致。包装函数提为面板内 `answerText(label)`，修改框用它校验整条消息 `≤ CHAT_MESSAGE_MAX`。超出时显示「修改意见过长：当前 N 字，最多 M 字」，其中 M = 4000 − 包装与前缀长度，整条消息因此不会再被 slice 截断。
   - `requirements` 是原文，必然 ≤ 4000。
2. **Esc 与其他作用域**：
   - `storyNavigation.escape` 与 `ai.stop` 一样，静态上与 `input.cancel`、`md.selectionCancel` 重叠。
   - 运行时 `wants(t)` 只在 `commandScope(t)` 为 `composer` 或 `none` 且候选未打开时成立。
   - 焦点在子页面的 MarkdownEditor（markdown/preview）或普通输入框、下拉框（input）里时，Esc 交给这些控件自己的命令，不会出现两个可用的完全匹配。
3. **提交结果**：
   - `send` 内 `onSubmit` 抛错时，面板显示错误，草稿和展开状态保留（面板仍挂载）。
   - 发送后面板卸载、失败后同一 interaction 重新出现时，由非空草稿自动展开。
   - 输入历史在校验通过、调用 `send` 前 `remember`，与主输入框在发送时记录的语义一致；面板无法得知服务端最终是否成功。
4. **收尾目标合并的细化**（§2.6）：
   - `reviewKeys` 为原逻辑得到的 `unique`：有回执时取回执，规划类修改没有回执时取模型传入的 keys。评审只针对 `reviewKeys`。
   - 当前回合是带 scope 的 revise 时，面板 `targets` = `scope 内仍存在的对象（按 scope 顺序）` + `reviewKeys 中范围外的对象`。
5. **focusKeys**：`planning-adjustment.ts` 抽出 `storyTaskFocusKeys(source)` 并导出，便于测试。
6. **Esc 的 busy 与焦点**：
   - busy 时 `run` 不做任何事。
   - 桌面端焦点不在面板内时，`storyNavigation.escape` 不接管；改动前桌面端此时 Esc 同样被拦截，没有回归。
   - Web 端 window 监听保持原样：焦点在任何地方都会关闭面板，但修改框已先处理过的 Esc 除外。
