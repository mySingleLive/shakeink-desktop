# docs/626 创作向导 / 对话创建菜单：代码审核

审核范围：`compose.ts`、`work-entry-rules.ts`（文末）、`work-entry.ts`（路由/确认/取走）、`WorkEntryDialog.tsx`（CreateButton、替换确认、页脚、onOpenChange）、`work-entry-dialog.css`（文末）、`ChatPanel.tsx`（wizardRequest effect、`startChatCreation`）、`SidebarTree.tsx`（wizardRequest effect）、`CreateNovelDialog.tsx`（`composeWizardDraft` 调用），以及 `tests/unit/create-mode-menu.test.ts` 和两个浏览器测试文件里的 CM- 用例。只读审核，没有改动源码或测试。

## 执行结果

- `node --import tsx --test tests/unit/create-mode-menu.test.ts`：5/5 通过。
- `--test-name-pattern="CM-"`，两个浏览器测试文件一起跑（Node v24.18.0）：第 1 次 23/24，CM-25/25a/26 在 31.5 s 时 TimeoutError 失败；第 2 次全部通过。CM-25 单独跑 2 次都通过。见阻断 B1。
- 仓库没有 `eslint.config.*`，无法执行 lint。

## 阻断

**B1 CM-25/25a/26 依赖时序，并发负载下会失败**（`tests/browser/work-entry-dialog.test.ts:459-473`）
fixture 的 `confirm` 在 400 ms 后返回结果。从进入 `confirming` 到按下 Esc，测试要依次执行 getAttribute、count、`hover({force})`、`waitForTimeout(80)`、`click({force})` 和 `calls()`。机器有负载时这些步骤会超过 400 ms，结果先到，对话框正常关闭并写入 `wizardRequest`，之后的 Esc 没有任何效果。`waitForFunction(revoke)` 于是等满 30 s 超时，这和观测到的 31.5 s 一致。按 AGENTS.md，全量用例必须通过，这个用例目前不稳定。
修法：让 `confirm` 返回一个由测试手动 resolve 的 Promise（例如把 resolve 挂到 `window`），按下 Esc 之后再 resolve，不要依赖固定延时。

## 建议

**S1 CM-39b 断言不到它声称的行为**（`tests/browser/chat-empty-state.test.ts` 中 CM-39a/39b 的后半段）
用例表要求 draftId 变化时「停止重试，不聚焦、不改草稿」，测试只断言 `draft === ""`。去掉 `ChatPanel.tsx` 里 `draftId !== draftId` 这个守卫后测试依旧通过，原因有两个：重试循环本身从不写草稿；新会话的文本和本次草稿不同，`editorToText(...) !== draft` 已经让循环一直 `continue`。建议加一条断言 `document.activeElement !== editor`。另外要注意，就算有这条断言，也无法单独证明 draftId 守卫在起作用，最多说明它是双重保险。

**S2 CM-33 里「草稿不变」是空断言**
测试先 `patch({ draft: "" })`，再断言前后草稿相等。可以改为先放入非空草稿，走「仍要替换」流程，再断言草稿和 draftId 都没变；或者在用例表里把这一条的说明改准确。

**S3 菜单在键盘离开后不会关闭**（`WorkEntryDialog.tsx:104-114`）
菜单只在 `mouseleave` 和 Esc 时关闭。用 ↓ 打开菜单后按 Tab 离开，菜单会一直盖在页脚上方。菜单项也没有 `tabIndex={-1}`，所以 Tab 会依次经过它们。另一种情况：用键盘打开菜单后，鼠标划入再划出，菜单会在 160 ms 后卸载，这时焦点仍在菜单项上，会落到 body。建议在 `.we-go` 上加 `onBlur`：`relatedTarget` 不在包装内时关闭菜单；菜单项使用 roving tabindex。

**S4 菜单按钮语义**（`WorkEntryDialog.tsx:105`）
按钮带 `aria-haspopup="menu"`，但点击或 ↩ 直接进入创作向导，读屏用户会预期它打开菜单。建议补充 `aria-controls` 指向菜单 id，并用 `aria-describedby` 加一句隐藏说明（「按 ↓ 选择创建方式」）。这项不影响通过，可以按设计取舍。

**S5 重试循环可能覆盖用户的光标**（`ChatPanel.tsx:1768-1783`）
在最多 45 帧内，如果用户已经点进输入框并把光标放在中间，只要文本还等于草稿，循环仍会把光标移到末尾。时间窗口约 0.75 s，影响小。可以在 `document.activeElement === editor` 且选区不在初始位置时直接结束循环。

**S6 输入框不可用时的提示样式**（`ChatPanel.tsx:1754`）
用的是 `toast.error`，但用例标题写的是 neutral notice，近期改动也在把错误提示改为中性样式。这和 625 的创作向导分支一致，是否改由主代理决定。

**S7 重复的 effect**（`WorkEntryDialog.tsx:138-139`）
两个 effect 都执行 `setReplacing(false)`。`[name, folder]` 这个 effect 在挂载时和每次关闭对话框（`folder` 变为 null）时都会执行，但只是把 false 再写成 false，不会产生副作用。确认替换后 name 和 folder 都不变，所以它不会误把确认态关掉。不需要修改，记录在此作为核对结论。

## 已核对、无问题

- **令牌**：`takeWizardRequest` 读取后立即置空，StrictMode 下第二次执行 effect 时拿到 null，不会重复消费。`wizardRequestConsumer` 同时用在两处 effect 的前置判断和 `take` 中，origin 和 route 的四种组合各只有一个消费方（CM-08）。`confirmWorkEntry` 写新请求前会撤销还没被取走的旧请求。对话创建下的令牌由 `resetConversation` 绑定到新的 `novelCreationRequestId`，离开会话时由 `observeWorkEntryTargets` 撤销（CM-38）。输入框不可用时撤销令牌并提示（CM-33）。
- **effect 顺序**：effect 引用了在它后面声明的 `const startChatCreation`。effect 在渲染结束后才执行，那时同一次渲染的闭包里这个变量已经初始化，不存在 TDZ 问题，也不会读到旧闭包。`requestNewConversation` 会同步触发 ChatPanel 的订阅和 `resetConversation`，所以紧接着读到的 `draftId` 已经是新会话的。
- **重试循环会结束**：最多 45 次 rAF；草稿 id 变化、用户焦点移到其他可编辑元素、或者成功折叠光标时都会 return。含换行的题材草稿在 `editorToText(...).trim()` 后和草稿一致（CM-36）。
- **onOpenChange**：Base UI 1.8 的 `details.reason === "escape-key"` 和 `details.cancel()` 用法和 `CreateNovelDialog.tsx:310` 一致。菜单里的 Esc 由 React 合成事件的 `stopPropagation` 拦住，对话框不关（CM-20 通过）。
- **CSS**：`.we-menu .we-menu-row`（0,2,0）和 `.we-menu .we-menu-row > span`（0,2,1）都高于 `.we-menu span`（0,1,1），所以只有第二行是灰色；CM-27 断言了 `b` 的颜色等于 `--foreground`。`.we-menu-up` 把透明桥移到菜单底部，CM-14 实测鼠标经过间隙时菜单不关。
- **创作向导首行**：`composeWizardDraft` 只改首行，后面的内容和定位解析不变（CM-01/02/03）。
