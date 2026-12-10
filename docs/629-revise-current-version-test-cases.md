# 629 · 「告诉 AI 怎么改」测试用例（第 2 版）

日期：2026-12-11。依据：方案 `docs/629-revise-current-version-plan.md`（第 2 版加 §8）。已按第 1 轮审核修订，审核记录见 `docs/629-revise-current-version-test-cases-review.md`，落实情况见 §6。

## 0. 分层与运行（Node 24）

| 层 | 文件 | 证明 | 台账口径 |
| --- | --- | --- | --- |
| 单元 | `tests/unit/revise-current-version.test.ts` | 命令目录与冲突、提示动词、@ 检测与过滤、Esc 归属 | unit |
| 集成 | `tests/integration/revise-current-version.test.ts` | PGlite 上的真实提交、范围校验、回执、收尾目标、上下文 | integration |
| 浏览器 | `tests/browser/revise-current-version.test.ts` | 真实组件与样式、DesktopCommandController，bootstrap 为模拟 | **模拟环境**，不算真实通过 |
| 真实 Electron | `scripts/verify-revise-629.mjs` | 真实按键（`webContents.sendInputEvent`）、真实模型执行修改与回读 | real-electron-real-model |

运行方式：`node --import tsx --test <文件>`；Electron 层先 `npm run build`。

**浏览器夹具**：
- 打包真实 `StoryTaskNavigationPanel` 与 `DesktopCommandController`，样式为 `globals.css` 加 `desktop.css`，并打包 monaco worker（照 `tests/browser/selection-ai.test.ts`）。
- `targets` 为三项：`brief:x`（创作简报，标题「未命名作品 6」，kind brief）、`world:w1`（「玄梁」，kind world）、`setting:s1`（「玄梁社会制度与顺律」，kind setting）。三项都在 `entities` 中。
- `fetch` 桩：
  - `/api/models` 返回一个模型；
  - `/api/novels/novel-1` 返回含上述世界与设定的作品，供 @ 候选。
- 夹具状态：`useChatStore` 设置 `modelChoice.modelId` 与 `["chat-models"]` 缓存；`onSubmit` 记录参数，可配置为抛错或挂起。
- 按键：编辑键（Cmd+Z/C/X/V）与 Esc 用 CDP `Input.dispatchKeyEvent`，不使用 `keyboard.press`（docs/598）。
- 全程断言无 pageerror。

**真实测试根**：`~/shakeink-test-roots/revise-629`，照 `verify-defer-title-627.mjs` 建立：
- 从 position-616 根复制 `state.json`、`model-catalogs.json`、`shakeink-app.json`；
- 写入空的 `catalog.json` 与 bootstrap 的 `data-root.json`；
- 证据目录不复制 `state.json`，日志过滤 Key。

## 1. 单元（RU）

| ID | 用例 | 预期 |
| --- | --- | --- |
| RU-01 | darwin、win32 上的 `storyNavigation.escape` | scope global，默认 `["Escape"]`，组「AI 输入框」，上下文 `storyNavigation:true, mention:false` |
| RU-02 | `ai.stop` 的上下文 | 含 `storyNavigation:false` |
| RU-03 | `commandContextsOverlap(storyNavigation.escape, x)`，x 为 ai.stop、selectionAi.escape、worldline.escape、ai.mentionClose | 均为 false |
| RU-04 | `bindingConflicts(…, "storyNavigation.escape", "Escape")` | 显式等于 `[input.cancel, md.selectionCancel, storyNavigation.escape]`（与 ai.stop 同构）；ai.stop 的列表不含新命令 |
| RU-05 | 改绑为 darwin `Cmd+L`、win32 `Ctrl+L` | 抛「快捷键与其他命令冲突」；transfer 后 `composer.focus` 绑定被移除 |
| RU-06 | 运行 `scripts/verify-command-catalogs.mjs`；`tests/unit/release-optimization.test.ts` 的目录比对 | 均通过 |
| RU-07 | `composerBindingHint` 默认、带「提交」、ai.send 未绑定 | 依次为「Enter 发送，Shift+Enter 换行」「Enter 提交，Shift+Enter 换行」「点击提交按钮，Shift+Enter 换行」 |
| RU-08 | `getMentionAtCaret`：`("改 @玄",4)`、`("a@b c",5)`、`("无",1)`、`("@",1)` | `{2,"玄"}`、null、null、`{0,""}` |
| RU-09 | `filterMentionGroups` 的固定期望值（按 HEAD `ChatPanel.tsx:1095` 逻辑写死） | 按名称或 insertText 不区分大小写匹配；场景按 detail 去空白匹配；空组移除 |
| RU-10 | `meaningfulRequirements("revise", 模板行)` | 空串 |
| RU-11 | `registerStoryNavigationEscape` 与 `storyNavigationEscapeOwner` | root 内且 wants 为真时返回 owner；root 外、wants 为假、注销后返回 null |

## 2. 集成（RI，PGlite；种子为两个已过结构检查的物品 A、B）

| ID | 用例 | 预期 |
| --- | --- | --- |
| RI-01 | `beginChatRequest` 携带 catalog revise [A,B] | action 为 revise，`scope.targetKeys=[A,B]`，`targetKey=A`，`sourceKey=A`，requirements 原文；approvals 不含 A、B |
| RI-02 | `validateTaskScope` 的 revise 参数：0 个、重复、21 个、含不存在 key | 抛 `STORY_SCOPE_INVALID`；1 个和 2 个通过 |
| RI-03 | arc 或 custom 有 2 个对象 | 仍被拒绝 |
| RI-04 | requirements 只有模板行 | `STORY_REQUIREMENTS_REQUIRED` |
| RI-05 | 面板生成后改动 A，再提交 | `VERSION_CONFLICT` |
| RI-06–08 | `hasActionReceipt`：revise 只有 A 的回执、没有回执、只有范围外 C 的回执；improve 只有 A、A 和 B 都有 | true、false、false；false、true |
| RI-09 | 在 `runInChatExecution` 中运行真实 turn、attempt 和 A 的 `chatToolExecution`，然后调 `prepareStoryTask([A], review)` | targets 为 [A,B]；B 的检查点不变，A 的检查点已更新 |
| RI-09b | 同上，回执只有范围外对象 C | targets 为 [A,B,C] |
| RI-09c | revise 的对象是规划类（worldline），没有回执，模型传入 keys=[worldline] | targets 为 scope 加该 key，去重后按 scope 顺序 |
| RI-10 | 非 revise（item）回合 | targets 仍等于实际产物 |
| RI-11 | `storyStepContext`：revise [A,B]、improve [A,B] | JSON 含 `targets` 两项，每项有 artifact 和 review；`target` 为 A |
| RI-12 | 单对象 | 没有 `targets` 字段 |
| RI-13 | `chatActionNote(revise)` | 含「只修改requirements实际涉及的对象」和 `@[类型/名称](标识)` 说明 |
| RI-14 | `storyTaskFocusKeys` | 有 scope.targetKeys 时取它；否则取 `[targetKey]`；非 storyTask 返回 undefined |

## 3. 浏览器（RB，模拟 bootstrap）

### 3.1 入口与展开
| ID | 用例 | 预期 |
| --- | --- | --- |
| RB-01 | 三项、待认可 | A–E 之后有 `[data-revision-entry]` 按钮：<br>- 文案以「告诉 AI 怎么改…」开头，含「Enter 提交」；<br>- `aria-expanded=false`；<br>- 面板中没有「修改要求」按钮，也没有「不会认可当前版」文字 |
| RB-02 | 入口图标颜色 | 与 A 序号圆圈的计算 color、border-color 相同 |
| RB-03 | 点击入口 | 展开：<br>- 编辑区获得焦点；<br>- 三个标签都是 `aria-pressed=true`；<br>- `aria-expanded=true`；<br>- 仍没有「不会认可当前版」文字 |
| RB-04 | 单个对象 | 不显示标签，显示「修改 玄梁社会制度与顺律」 |
| RB-05 | targets 只有 `phase:brainstorm` 或正文 | 没有入口；正文加设定混合时只列设定 |
| RB-06 | 已认可状态 | 入口存在，文案相同 |
| RB-07 | Tab 聚焦入口后按 Enter 或空格 | 展开；`scrollY` 不变 |

### 3.2 收起与 Esc
| ID | 用例 | 预期 |
| --- | --- | --- |
| RB-08 | 空草稿时点击标题文字、A 选项空白区、面板外 | 每次都收起 |
| RB-09 | 有文字时点击外部 | 保持展开 |
| RB-10 | 空草稿时打开「＋」，悬停子菜单并点击设定 | 插入芯片，不收起 |
| RB-10b | 空草稿时打开「＋」后点击面板外 | 菜单与修改框都关闭 |
| RB-10c | 空草稿时悬停芯片出现卡片，再点击卡片 | 不收起 |
| RB-10d | 空草稿时点击标题栏 ModelPicker | 修改框收起（预期行为），模型菜单正常打开 |
| RB-11 | 编辑区按 Esc（CDP，无候选） | 收起，草稿保留，焦点回到入口，入口显示草稿首行，面板未关闭 |
| RB-12 | 焦点在范围标签或「＋」按钮上按 Esc | 收起，面板未关闭 |
| RB-13 | 已收起时按 Esc | `onCancel` 调用一次 |
| RB-14 | 候选打开时按 Esc | 只关闭候选；同一过滤词不再弹出；继续输入后重新弹出 |
| RB-14b | 子页面（如「其他任务 +」→ 创建角色）焦点在 MarkdownEditor 中按 Esc | 不出现 blocked：Monaco 自身的 Esc 可用（如关闭查找框）；面板不关闭 |
| RB-14c | 子页面焦点在下拉框或输入框中按 Esc | 不被吞掉，面板不关闭（交给 input.cancel） |
| RB-14d | busy（onSubmit 挂起）时按 Esc | 面板不关闭 |
| RB-14e | 焦点在面板外（body 上的按钮）时按 Esc，桌面模拟 | 面板不关闭，`storyNavigation.escape` 未接管 |

### 3.3 编辑、@ 与快捷键
| ID | 用例 | 预期 |
| --- | --- | --- |
| RB-15 | 输入「@玄」，↓，Tab | 候选只含匹配项；插入芯片；草稿含 `@[世界观/玄梁]` 序列 |
| RB-16 | 候选中按 Enter | 插入芯片，不提交 |
| RB-17 | 「＋」菜单选设定 | 光标处插入芯片 |
| RB-18 | Shift+Enter | 换行，不提交 |
| RB-19 | 有文字时按 Enter | `onSubmit` 调用一次：<br>- 第一个参数等于 `【回答问题】「未命名作品 6、玄梁、玄梁社会制度与顺律」接下来做什么？\n我的回答：按意见修改（未命名作品 6、玄梁、玄梁社会制度与顺律）\n{原文}`；<br>- selection 为 `{kind:"catalog", taskId:"revise", scope:{targetKeys:[三项], sourceKeys:[]}, requirements:{含芯片序列的原文}}` |
| RB-20 | 取消一个标签后提交 | targetKeys 剩两项；只剩一项时该标签 `aria-disabled=true`，点击无效 |
| RB-21 | 空文本或只有模板行时按 Enter、点按钮 | 不提交；错误「请写下要修改的地方」，经 `aria-describedby` 关联；编辑区没有多出换行 |
| RB-22 | 长度边界：整条消息恰好 4000、超出 1 字、含芯片序列 | 恰好 4000 时提交，`onSubmit` 收到的消息未被截断；超出时不提交，错误含当前字数和上限 |
| RB-23 | 无有效模型 | 不提交；错误「请先选择可用模型」 |
| RB-24 | onSubmit 挂起时连按 Enter 两次 | 只提交一次 |
| RB-24b | onSubmit 抛出「内容已变化，请查看新版本后选择」 | 显示错误；草稿保留；保持展开；busy 解除 |
| RB-24c | 提交后卸载面板，再以同一 interaction 重新挂载 | 自动展开，草稿与范围恢复 |
| RB-25 | 改绑 ai.send 为 Cmd+Enter | Enter 换行，Cmd+Enter 提交；入口提示变为 Cmd+Enter 提交 |
| RB-26 | 提交后以新 interaction 重新挂载，Alt+↑、Alt+↓ | 依次为上次修改意见原文、当前草稿；历史里没有包装文本 |
| RB-27 | 绑定 ai.clear 后按下，再按 Cmd+Z | 清空，然后恢复 |
| RB-28 | Cmd+Shift+M | 标题栏 ModelPicker 打开 |
| RB-29 | 粘贴含 `@[世界观/玄梁]` 的文本 | 以芯片呈现 |
| RB-30 | 投放 chip-drag 载荷；投放其他作品的场景载荷 | 前者在落点插入芯片；后者被拒绝并提示 |
| RB-31 | 选中含芯片的文本，复制、剪切 | 剪贴板为序列文本；剪切后选区删除 |
| RB-32 | 悬停芯片 | 出现 ComposerChipHoverCard |
| RB-33 | 草稿恢复：正常；含一个失效 key；全部失效 | 依次为原样恢复、只保留有效项、回到全选 |
| RB-33b | 输入法组合中（CDP `Input.imeSetComposition`）按 Enter、Esc | 不提交，不收起 |
| RB-35 | 宣纸和玄墨主题下截图收起、展开、候选状态 | 与设计稿 v4 人工比对 |

### 3.4 回归
| ID | 用例 | 预期 |
| --- | --- | --- |
| RB-36 | `tests/browser/chat-message-tone-panels.test.ts`、`selection-ai.test.ts`、主输入框 @ 相关用例、worldline Esc 相关用例（`planning-worldline-*`） | 通过（与基线按测试名比对） |
| RB-37 | 「其他任务 +」→「重新设计已有内容」表单 | 仍为单选，提交 1 个对象 |

## 4. 真实 Electron（RE，测试根见 §0，真实模型，按键全部用 sendInputEvent）

| ID | 用例 | 预期 |
| --- | --- | --- |
| RE-01 | 在真实作品中让 AI 创建世界与两项设定（同一版至少两个产物），出现「这一版如何继续？」 | 入口可见，截图 |
| RE-02 | 依次：点击入口；输入并用 @ 选择；Esc 关闭候选；Esc 收起；再点入口；Esc 两次 | 候选关闭 → 收起 → 面板关闭；每步截图并做 DOM 断言 |
| RE-03 | 再次出现面板后，保持全选，意见只点名设定 S1，并要求加入检测词「赤霄律」，Enter 提交 | 对话中出现包装后的用户消息；AI 调用修改工具；回读结果：<br>- S1 含「赤霄律」；<br>- 另一项内容哈希不变；<br>- 两项都未认可；<br>- 新面板的 targets 含两项 |
| RE-04 | Shift+Enter、Alt+↑、Cmd+Shift+M、复制粘贴芯片、Cmd+Z | 与 RB 预期一致 |
| RE-05 | Cmd+L：收起态时、已展开时 | 展开并聚焦编辑区；已展开时直接聚焦 |
| RE-06 | 从真实侧栏 SidebarTree 把设定拖入编辑区 | 插入芯片 |

证据目录：`docs/629-revise-current-version-evidence/`，内容为截图、回读 JSON、日志摘要，不含 Key 和 state.json。

## 5. 全量
- `npm run typecheck`。
- `npm test`。
- 全部 `tests/browser/*.test.ts`，用 xargs 传入文件列表，并检查测试数大于 0。
- 与改动前基线（`/tmp/629-baseline/`）按测试名比对；新增失败逐条说明。

## 6. 台账映射与审核落实

| 需求 | 用例 |
| --- | --- |
| 批准 ①：入口与灰色图标 | RB-01、RB-02、RB-06 |
| 批准 ②：展开与点击外部收起 | RB-03、RB-07、RB-08–10d |
| 批准 ③：范围默认全选、至少保留一个 | RB-03、RB-20、RB-33 |
| 批准 ④：@、快捷键、复制剪切粘贴、拖入 | RB-14–18、RB-25–33b、RE-02、RE-04–06 |
| 批准 ⑤：没有提示文字、不认可、修改后再出面板 | RB-01、RB-03、RI-01、RI-09、RE-03 |
| 批准 ⑥：删除「修改要求」 | RB-01 |
| 方案 §2：服务端 | RI-01–14 |
| 方案 §3.4 与 §8.2：Esc | RU-01–05、RU-11、RB-11–14e、RE-02 |
| 方案 §1：ChatPanel 移出的函数与目录 | RU-06、RU-08、RU-09、RB-36 |

第 1 轮审核落实：

| 问题 | 落实 |
| --- | --- |
| B1 | RB-19、RB-22、方案 §8.1 |
| B2 | RU-04、RB-14b、RB-14c、方案 §8.2 |
| M1 | RB-24b、RB-24c |
| M2 | RB-01、RB-03 |
| M3 | RB-33 |
| M4 | RB-33b |
| M5 | RB-10b–d |
| M6 | RB-14d、RB-14e |
| M7 | 移到 RE-05 |
| M8 | RI-09、RI-09b、RI-09c |
| M9 | RU-09 |
| M10 | 本节 |
| M11 | RE-03 |
| 次要 | RU-05、RU-06、RI-01、RI-11、§0 夹具、RB-37、RB-31、RE-06、RB-26、RB-05、RB-06、§0 按键与测试根、§5 |
