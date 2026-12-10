# 625 创建作品入口合一 · 代码审核

日期：2026-12-09。审核人：独立子代理（只读，未修改源文件与测试）。
范围：任务指定的 docs/625 新文件与修改文件中的 625 相关 hunk；依据 `docs/625-unified-work-entry-plan.md`（§8 R1、§9 R2 优先）、用例文档、`design/unified-work-entry/index.html`、`docs/implementation-boundaries.md` USER-2026-12-09-UNIFIED-WORK-ENTRY。
已执行：`node --import tsx --test` 跑 6 个 625 单测文件（Node v24.18.0），60 项全部通过。浏览器组件测与真实 Electron 驱动未在本次审核中运行。

## 结论：有条件通过

授权链完整：渲染端只持有不透明 uuid，主进程每次使用都核对 owner、有效期与 dev/ino；confirm 重新识别；建书和打开都比对 proof 与记录身份；导入在 choose 时就取得 grant，`source()` 再复核。窗口释放（`releaseOwner`）会撤销该窗口的全部 entry 和 target。令牌只在 `requestId` 一致时附带，`setPendingNovelTitle(null)`、首屏「新建作品」、数据重置、切换会话都会让令牌失配并由 `observeWorkEntryTargets` 撤销。普通 `file.open`/⌘O、侧栏「导入作品」、普通替换页和 AI 发起的建书路径没有被改动，保持原样。

没有发现高严重度问题。合入前必须修复下面两个「中」级问题（1、2）；「低」级问题可以在本轮或后续一起修复。

## 问题

### 1.（中）主进程 Node 错误码被当作业务码解析，界面显示英文原文和绝对路径

- 证据：`src/lib/desktop/work-entry.ts:43-48` 的 `readError` 用 `/(?:^|:\s)([A-Z_]{3,}):(.+)$/u` 识别 `CODE:message`。Node 文件系统错误的格式恰好是 `EACCES: permission denied, scandir '/path'`，也会命中这个正则。`desktop/main/work-entry-probe.ts:53` 的 `readdir(root)` 没有 try/catch；`desktop/main/work-entry.ts:33`（`realpath`/`lstat`）和 `:65`（probe）的错误也会原样抛出。`desktop/main/index.ts` 的 `desktop:work-entry` 处理器只会改写 `WorkEntryError`，其他错误直接抛出。
- 已验证：输入 `Error invoking remote method 'desktop:work-entry': Error: EACCES: permission denied, scandir '/Users/a/Desktop/x'`，得到 `{code:'EACCES', message:"permission denied, scandir '/Users/a/Desktop/x'"}`。
- 失败场景：用户选了一个根目录不可读的文件夹（权限 000、外接盘掉线、macOS 隐私权限拒绝），或者文件夹在选择后被删除（ENOENT）。对话框的 `we-error` 会显示英文报错和完整路径。这违反 docs/622「技术性原文不在界面渲染」，也与 §5「文案全部来自真实状态」的中文文案要求不一致。
- 必须修改：
  - 主进程 `chooseOnce` 和 `confirm` 把 identity/probe 阶段的文件系统错误包成 `WorkEntryError`，例如 `UNREADABLE`「无法读取这个文件夹，请检查权限或选择其他文件夹。」。
  - 渲染端只接受白名单内的码（至少 `WORK_ENTRY_CHANGED`、`EXPIRED`、`UNUSABLE`、`NOT_DIRECTORY`），并且只在消息含中文时显示原文。不能用一个泛化的大写码正则处理所有错误。
  - 补一条单测：EACCES/ENOENT 的报错显示为中文。

### 2.（中）作品定位请求可能一直不被清除，用户切到其他导航标签时被拉回「作品」

- 证据：`src/components/layout/SidebarTree.tsx:1971-1988`。effect 依赖 `[revealRequest, novels, view]`，每次运行都会执行 `if (view !== "works") chooseView("works")`。只有 rAF 里找到行并聚焦后才会 `clearRevealRequest`，而 `novels` 不含该 id 时会先 `return`。
- 失败场景：
  - 打开作品后列表刷新失败（`isError`，`novels` 是 undefined），或者该作品出现在 `unavailableWorks` 里而不在 `novels` 里，`revealRequest` 就会一直保留。之后用户每次点击「角色」「世界」等标签，`view` 变化都会让 effect 重新运行并立刻切回 works，用户无法离开作品视图，直到成功找到该行为止。
  - 即使最终能找到该行，在 `works.refresh` 到达之前用户切换标签也会被拉回一次。
- 必须修改：`chooseView("works")` 和展开操作只在请求首次到达时执行一次，例如按 nonce 记在 ref 里，不要每次 `view` 变化都重复执行。等待列表时设上限：列表出错、超时，或者 id 只出现在 `unavailableWorks` 里时，也要清除请求。补一条组件测：请求未完成时切换标签，不会被拉回。

### 3.（低）在「确认中」按 Esc 关闭后，迟到的结果处理不完整

- 证据：`src/lib/desktop/work-entry.ts:64` 在 `phase === "confirming"` 时跳过 release。`:107-110` 处理迟到结果时，novel 分支发送的是 `release`，但主进程 `confirm` 已经把 entry 置为 `handed=true`（`desktop/main/work-entry.ts:93`），而 `release` 对 handed entry 无效（`:139`）。confirm 失败且对话框已关闭时，`:101-104` 也不释放 entry。
- 失败场景：
  - 识别为小说的文件夹在确认途中按 Esc：entry 留在主进程 30 分钟。它受 owner 绑定，不构成安全问题，但不符合 R1-4「所有放弃路径都有显式撤销」。
  - 作品文件夹在确认途中按 Esc：主进程已经执行 `open-work` 并刷新列表，作品无提示地出现在侧栏，也没有定位。
- 必须修改：迟到的 novel 结果改发 `drop`；confirm 失败且对话框已关闭时补发 `release`。作品分支如果保留「已打开」，应仍然派发 `revealRequest`，或者至少 toast「已打开《x》」。也可以在确认中禁用 Esc 关闭，与设计稿二选一，并写进用例。

### 4.（低）草稿恢复时 `pendingNovelTarget` 随旧 requestId 复活

- 证据：`src/components/chat/use-agent-chat.ts:389` 恢复草稿时会写回持久化的 `novelCreationRequestId`，但不清空 `pendingNovelTarget`。切换到已有会话时（`:327`），requestId 被置为 null，`pendingNovelTarget` 却原样保留。
- 失败场景：从创建作品对话框进入向导得到草稿 A（令牌 T、requestId R），切到会话 B，此时 T 被 observer 撤销；再回到草稿 A，requestId 恢复为 R，`{T,R}` 又被视为有效，首条消息携带已撤销的 T。主进程会回退原生对话框并显示「原来选择的文件夹已失效…」。结果安全，但与 R1-2「草稿切换恢复 → null」不一致：用户只是切换了会话，看到的却是「失效」提示。
- 必须修改：在 `loadConversation` 和草稿恢复的 setState 中同时写 `pendingNovelTarget: null`，或者在 observer 撤销时一并清空 store 字段。

### 5.（低）导入入口的新增错误带着 Electron 前缀显示

- 证据：`desktop/main/novel-import.ts` 的 `chooseEntry` 会抛出「已有未完成的导入，请先删除」，`workEntry.source()` 会抛出「文件夹选择已失效，请重新选择。」（R2-3）。这些错误经 `desktop:novel-import` 到达 `src/lib/desktop/novel-import.ts:68-69`，被原样 `toast.error(error.message)`，显示为 `Error invoking remote method 'desktop:novel-import': Error: …`。普通导入路径也有同样的现象，但 R2-3 的过期提示是本次新增的、用户可能看到的文案。
- 必须修改：在导入的 `call()` 里去掉 Electron 前缀（可以复用 `readError` 里去前缀的逻辑），并为过期场景补一条用例。

### 6.（低）`chooseEntry` 读取失败后，handed entry 无人回收

- 证据：`desktop/main/novel-import.ts` 的 `chooseEntry` 只在 `readChosen` 成功后调用 `entryConsumed`。超出限制、没有可读文件、PDF 失败等情况下，entry 一直保持 handed，renderer 也不发 `drop`。
- 影响：entry 在主进程最多保留 30 分钟。它受 owner 绑定，不构成安全问题。
- 建议：失败时在 `finally` 里根据结果调用 `drop`，或者在主进程失败分支删除 entry。

### 7.（低）向导已打开时再次确认空文件夹，旧令牌泄漏

- 证据：`CreateNovelDialog.tsx:201` 只在 `open` 从 true 变为 false 时撤销当时的 `entry`。SidebarTree 和 ChatPanel 收到新的 `wizardRequest` 时，会直接 `setCreateEntry(新)`，向导仍保持打开。
- 失败场景：向导打开时按 ⌘N（`file.new`），WorkEntryDialog 叠在向导上；再确认一个空文件夹后，旧 entry 的令牌既没有被使用，也没有被撤销，要到 24 小时后才过期。
- 建议：在 `entry` 变化的 effect 里撤销上一份未使用的 target，或者在向导打开时让 `file.new` 无效。

### 8.（低）悬停 ✦ 会关闭「按要求起名」浮窗

- 证据：`WorkEntryDialog.tsx:47` 的 `openMenu` 里执行 `setPop(false)`，`onMouseEnter` 会触发它。浮窗位于名称框下方（`work-entry-dialog.css:44`），鼠标从浮窗移回输入行时容易经过 ✦。
- 失败场景：用户写了一半要求，把鼠标移过 ✦，浮窗消失并切换成菜单（内容保留，但需要重新打开）。
- 建议：浮窗打开时不响应悬停打开菜单。

### 9.（低）可访问性与文案细节

- `WorkEntryDialog.tsx:59-60`：按钮因无模型而禁用时，原因只放在 `title` 上，读屏得不到原因，而注释说「包裹层保持提示可达」，代码实际没有这样做。应把 `title` 或 `aria-describedby` 放到包裹层，或者用可见提示。
- `WorkEntryDialog.tsx:124-130`：识别结果行不在 live region 里，识别完成后读屏没有播报。可以给结果容器加 `role="status"`。
- `WorkEntryDialog.tsx:127`：`line.text.replace("{title}", name)` 使用字符串替换，名称里的 `$&`、`$'` 会被当作替换模式。应改用函数形式 `replace("{title}", () => …)`。

### 10.（低）AI 起名资料块可被正文片段闭合

- 证据：`src/lib/services/work-title-suggestion.ts:37`。`excerpt` 来自用户文件夹里的文件，内容中如果出现 `</资料>`，可以提前闭合资料块，后面的文字就会位于声明之外。
- 影响：输出只是一个经过清洗、最长 20 字的书名，填入可编辑的输入框，不会触发任何操作，实际影响很小。
- 建议：拼入资料块之前，把资料中的 `<资料>` 和 `</资料>` 转义或去除，并补一条提示词隔离单测。

## 已核对、未发现问题的点

- IPC 前置校验与 R1-6 一致。choose 按 owner 去重；每个 await 后都会调用 `assertCurrent`；choose 和 confirm 在 `businessGate.run` 内执行，与 `file.open` 一致。
- `/api/novels`：`workEntryTarget` 在传给服务之前已删除。令牌必须是 uuid，并且需要 requestId。proof 身份不一致时撤销令牌。失败时 `failedTarget` 按 R2-1 重新识别，成功时调用 `completeTarget`。没有令牌时调用原生对话框，标题与原来相同；令牌失效时显示「原来选择的文件夹已失效」标题。
- 受保护目录：`dataRoot`（即 importRoot）和 `bootstrapPath` 按「之内/之上」判定。位于作品目录内部时判为 protected；所选目录等于作品目录时按清单识别；嵌套的作品目录在遍历时跳过。与 R1-1 和 R2-5 一致。
- `importActionSchema`：`entry` 与 `title` 必须成对出现，并且与 `mode`/`append` 互斥。普通 choose 的行为不变。
- 替换页：`pendingEntry` 在「返回当前导入」、隐藏导入框、放弃失败和普通 `requestNovelImport` 时都会被清空并 drop，与 R2-3 一致。替换成功后改用 entry 继续导入。
- 一次性 store 请求在 StrictMode 下二次运行 effect 时，`takeWizardRequest` 返回 null，不会重复打开向导。ChatPanel 的 R1-14 守卫在不能打开向导时会撤销令牌并 toast。
- 起名请求：store 持有 AbortController 和递增序号，handler 把 `request.signal` 传给 `generateText`。可用性按 `defaultModelId ∈ models` 判定（R2-6），没有设置 `maxOutputTokens`（R1-8）。

## 修复记录（主代理，2026-12-09）

| 项 | 修复 | 证据 |
| --- | --- | --- |
| 1 中 | 主进程 `choose` 的识别、身份与 grant 采集失败统一转为 `UNREADABLE:无法读取这个文件夹…`；`confirm` 重新识别失败转为已变化。渲染端 `readableDesktopError` 只认已知错误码，去掉 Electron 前缀，无中文或含路径的文本一律显示「操作未完成，请重试。」 | `tests/unit/work-entry-controller.test.ts`「file-system failures…」、`tests/unit/work-entry-errors.test.ts` |
| 2 中 | 定位请求每个 nonce 只切换一次视图；列表出错、作品只在不可用作品中、或 5 秒未出现时清除请求 | `SidebarTree.tsx` 两个 effect；真实应用 WE-95 |
| 3 低 | 确认中 Esc：失败时补 release；迟到 novel 改发 drop；迟到 work 仍派发定位 | `src/lib/desktop/work-entry.ts` confirmWorkEntry |
| 4 低 | observer 撤销令牌时同时清空 store 中同一 token 的 `pendingNovelTarget`，草稿恢复不会复活 | `observeWorkEntryTargets` |
| 5 低 | 导入 `call()` 去掉 Electron 远程调用前缀 | `importErrorMessage` |
| 6 低 | `chooseEntry` 无论成败都在 finally 中消费 entry | `tests/unit/novel-import-work-entry.test.ts`「a failed read still releases…」 |
| 7 低 | 向导打开期间 entry 被新的替换时撤销旧令牌 | `CreateNovelDialog.tsx` lastEntry |
| 8 低 | 浮窗打开时悬停不再打开菜单 | `WorkEntryDialog.tsx` openMenu |
| 9 低 | 禁用原因放到包裹层 title 并以 `aria-describedby` 关联；识别结果行 `role="status"`；`{title}` 替换改用函数 | `WorkEntryDialog.tsx` |
| 10 低 | 资料内容中的 `<资料>`/`</资料>` 被去除 | `tests/unit/work-title-suggestion.test.ts` WE-47b |
