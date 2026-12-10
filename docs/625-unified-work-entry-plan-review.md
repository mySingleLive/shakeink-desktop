# 625 创建作品入口合一 · 技术方案独立审核

审核对象：`docs/625-unified-work-entry-plan.md`（2026-12-09 当前版本，规则 2 已改为只忽略 `.DS_Store`）。对照：`docs/625-unified-work-entry-research.md`、`design/unified-work-entry/index.html`、`docs/implementation-boundaries.md` USER-2026-12-09-UNIFIED-WORK-ENTRY 与源码。

**结论：有条件通过。** 必须先修订下面的高、中项，再进入测试用例阶段。

已核对属实的方案前提（不再列为问题）：`works.open` 返回 `WorkRecord`，其中含 `novelId`（`desktop/service/workspaces.ts:422-470`）；`captureNovelSourceGrant` 接受目录（`desktop/main/novel-import-files.ts:61-69`，`stat.isDirectory()` 合法）；`DirectoryAuthority` 的 issue 后立即 consume 可行，consume 会复核 realpath 与 dev/ino（`desktop/main/directory-authority.ts:12-33`）；`workManifestSchema` 在 `desktop/shared/workspace.ts:2`；`generateText` 支持 `action`、`resolvedModel`、`maxOutputTokens`（`src/lib/ai/generate.ts:44-58`）；global scope 路由落到 inbox 库，`/api/generate/test` 有先例（`desktop/service/dispatcher.ts:37`）；`/api/novels` 拦截已在 `businessHandle` 网关内（`desktop/main/index.ts:823`）；`novelCreationSchema.title` 上限 100（`src/lib/services/novel-create.ts:10`），与 IPC 上限一致。

## 高

### 1. 受保护目录规则会把所有已在列表的作品判成 `protected`（高）

证据：主进程的受保护目录取自 `[dataRoot, bootstrapPath, ...service.call('protected-directories')]`（`desktop/main/index.ts:192`、`:422`）。`works.protectedDirectories()` 返回**所有已登记作品的目录**和建书预留目录（`desktop/service/workspaces.ts:249-253`）。方案 §2.1 规则 1 在规则 3（读作品清单）之前，判定条件是「在其他受保护目录之内/之上」。

后果：
- 设计稿的「已在作品列表 → 打开后在侧栏定位」（design `listed` 状态，批准配置 ②）永远走不到。已登记作品会显示「不能使用应用数据所在的文件夹」。
- 选择 `~/Documents/玄印作品` 这类装着多个作品的父目录，也会被判 `protected`，提示文字与事实不符。

必须修改：规则 1 只用应用自身边界（`dataRoot`、`bootstrapPath`、`importRoot`，即 `assertWorkDataBoundary` 覆盖的范围）判 `protected`。已登记作品和预留目录交给规则 3 识别为 `work` / `work-incomplete`。遍历小说文件时跳过已登记作品目录和含作品清单的子目录，不把它们当作整体不可用。用例必须覆盖「已登记作品 → work + 已在列表」和「父目录含作品子目录 + 小说文件 → novel」。

### 2. 目标令牌绑定的 requestId 会被 `resetConversation` 换掉，新流程永远退回原生对话框（高）

证据：`CreateNovelDialog.handleConfirm` 调用 `requestNewConversation(payload)`（`src/components/layout/CreateNovelDialog.tsx:321-326`）。ChatPanel 订阅后执行 `resetConversation(payload.novelId, …, payload)`（`src/components/layout/ChatPanel.tsx:1186-1196`）。`resetConversation` 只取 `pendingNovelTitle/Position`，并**重新生成** `novelCreationRequestId: crypto.randomUUID()`（`src/components/chat/use-agent-chat.ts:352-359`）。方案 §4.4 让 `requestNewConversation` 生成 requestId 并与令牌绑定，到 `sendText` 时比对的 `before.novelCreationRequestId`（`ChatPanel.tsx:1300`）已经是另一个值。结果是令牌永不被使用，「首条消息直接建书、不再选目录」这条批准要求失效。单测只测 store 会漏掉这个问题。

必须修改：令牌与 requestId 的绑定必须在 `resetConversation` 应用 payload 时完成，`pendingNovelTarget` 要随 payload 一起透传。也可以让 `resetConversation` 在 payload 带 requestId 时沿用它。同时说明三处行为：
- 草稿切换恢复（`use-agent-chat.ts:380-387`）会覆盖 requestId，令牌应失效还是随草稿保存。
- 首屏「新建作品」（`ChatPanel.tsx:1553`）会覆盖 requestId。
- `setPendingNovelTitle(null)`（`ChatPanel.tsx:1529/1537`）会清空 requestId。

浏览器组件测必须走真实链路「向导确定 → ChatPanel 订阅 → 发送」，并断言 body 带 `workEntryTarget`。

## 中

### 3. 令牌一取即删，建书失败后重试会悄悄改弹原生对话框，可能与已写入的预留冲突（中）

证据：§2.4 的 `takeTarget` 是「取出并删除」，发生在 `service.call('create-work')` 之前。`works.create` 可能在 `creationReservations.reserve` 甚至写入清单之后才失败（`workspaces.ts:316-345`）。ChatPanel 失败后保留草稿和同一个 requestId，用户会重试（`ChatPanel.tsx:1300-1305`）。重试时令牌已不存在，于是弹出原生对话框；用户若选了别的目录，就会碰上同一 requestId 的预留或指纹冲突。请求被取消（`check()` 抛出）也会丢掉令牌。

必须修改：令牌首次使用时与 requestId（及 title）绑定，建书成功后才删除。同一 requestId 的重试复用同一目录，不同 requestId 一律拒绝。令牌失效时如果仍要回退到原生对话框，界面上要提示「原来选的文件夹已失效，请重新选择」，不能无提示地换一个流程。

### 4. 缺少撤销：取消向导或切换会话后令牌仍存活 24 小时（中）

证据：调研 §3.3 与 §6 要求「挂起期间取消/切换会话时撤销授权」。方案只在 `releaseOwner` 撤销（§2.2），没有对应的 IPC 动作。CreateNovelDialog 取消、`setPendingNovelTitle(null)`、`resetConversation`、账户或数据重置（`SidebarTree.tsx:1492`、`src/lib/desktop/disabled-session-caches.ts:38`）都会留下孤立令牌。原有授权有效期只有 10 分钟（`directory-authority.ts:19`）。

必须修改：增加 `{type:'revoke', target}` 或 `{type:'release', id}` IPC。在上述各处与对话框关闭时调用，并清空 `work-entry` 的 zustand 状态。说明 24 小时有效期的理由，或者缩短它。

### 5. 导入分支与现有 `requestNovelImport` 语义不一致（中）

证据：
- 现有入口遇到未完成导入时，先显示「替换」确认页；已开始保存的导入则重新打开原向导（`src/lib/desktop/novel-import.ts:105-112`）。方案 §2.5 改为直接报错，对话框保持打开，与原入口不一致。
- 主进程 `choose` 遇到已开始保存的会话时直接返回当前状态，不报错（`desktop/main/novel-import.ts:2150`）。WorkEntryDialog 会把这当作成功并关闭，但所选文件夹没有被使用，entry 也没有被消费。
- `chooseSources` 在已有进行中的 choose 时返回旧的 promise（`novel-import.ts:137-139`）。
- `call()` 在 choose 失败且导入框未打开时会 toast 报错（`novel-import.ts:67`），与对话框内的错误重复显示。
- 扫描期间 `novel-import-reading` 事件会先打开导入向导的等待态，此时 WorkEntryDialog 仍然开着，两个模态框会叠在一起。

必须修改：
- `requestNovelImportFromEntry` 先复用 `abandonableImport` 和重新打开的分支：关闭 WorkEntryDialog，转到替换确认页，确认替换后再用 entry 继续。
- 已开始保存时明确报错，或者显示原向导并提示所选文件夹未使用。
- entry 路径不弹 toast。
- 明确 reading 期间两个对话框的切换顺序。
- schema 禁止 `entry` 与 `append` 同时出现。

### 6. `desktop:work-entry` IPC 缺少所属窗口与关闭态校验（中）

证据：现有同类入口都会校验 `trusted(event)`、`draftSession.owner===event.sender.id`、`closingFlow`/`quitting`/`businessGate.closed`/`migrationHandoff`/`workLease`，并在原生对话框返回后复核窗口没有变化（`desktop/main/index.ts:562-569`、`:957-966`）。方案 §2.2/§2.3 只写了 owner 比对。`choose` 会调用 `service.call('protected-directories')`，却不在网关内。

必须修改：照 `desktop:novel-import` 的前置条件写出完整校验。`choose` 与 `confirm` 全部放进 `businessGate.run`。原生对话框返回后、每个 await 之后都复核窗口和关闭状态。同一 owner 同时只允许一个 `choose` 在进行。

### 7. 授权身份链复核不完整（中）

证据：§2.4 先 `takeTarget` 校验 dev/ino，再 `authority.issue(path)`。`issue` 会重新 realpath 并记录**当时的** dev/ino（`directory-authority.ts:12-21`），两步之间目录可能被替换。§2.5 的 `takeSource` 之后 `captureNovelSourceGrant(path)` 同样会采集新身份（`novel-import-files.ts:61-69`），不与 entry 的身份比对。

必须修改：`consume` 返回的 proof、`captureNovelSourceGrant` 返回的 `proof.device/inode`，都必须与令牌或 entry 记录的 dev/ino 相等，不等则报「所选文件夹已变化」。或者在 `choose` 时就采集 `ImportSourceGrant` 存进 entry，由 `verifyNovelSourceGrant` 复核。

### 8. AI 起名的输出上限与模型可用性判断（中）

证据：§3 设 `maxOutputTokens: 64`，`conversation-title.ts` 没有设这个上限（`src/lib/services/conversation-title.ts:79-84`）。对推理型模型（DeepSeek reasoner、ollama 上开着思考的小模型，docs/620 E2E 目标），64 个 token 可能全耗在推理上，返回空文本，结果固定是 422。§4.2 用 `hasSelectedModel(modelChoice, ["chat-models"])` 判断按钮是否可用，判断的是**当前会话选的模型**（`src/lib/chat-empty-state.ts:25-27`）。服务端用的却是默认文本模型（`listLocalModels(...).defaultModelId`），两者可能不一致。

必须修改：
- 去掉 64 的上限，或者按模型能力关闭思考，并在真实本地模型上验证。
- 按钮可用性改用 `/api/models` 返回的 `defaultModelId`（`desktop/main/index.ts:858-861`）。
- 请求要能取消：handler 传入 `request.signal`；对话框关闭、更换文件夹或再次起名时取消旧请求，并丢弃迟到的结果，不能写进已重置的输入框。

## 低

### 9. 主按钮与名称必填和设计稿不一致（低）

证据：设计稿的 `go.disabled` 对所有状态都要求名称非空，包括 `work`（`design/unified-work-entry/index.html` render 中的 `missingName`）。方案 §4.1 允许 `work` 名称为空时继续，但 §2.3 的 `title: string(1..100)` 又会拒绝空名称。

修改：按设计稿统一要求名称非空，名称先 trim。

### 10. 「已变化」应显示为状态，不应作为通用错误（低）

证据：设计稿 `changed` 状态的要求是保留名称、显示「已变化」标签、主按钮不可用、由「更换」重新选择。

修改：`WORK_ENTRY_CHANGED` 映射为这个状态，不显示一行普通报错。

### 11. 识别范围与导入扫描不一致（低）

证据：识别限制深度 4、最多 2000 项，导入扫描没有深度限制（`novel-import-files.ts:153-166`）。小说文件只在第 5 层以下时，会被判为 `other`。

修改：`truncated` 或达到深度上限时，计数文案写「至少 n 个」。达到上限且没有发现小说文件时，提示「文件夹层级过深」，不判为「不能使用」。

### 12. 路由登记细节（低）

证据：`scripts/generate-routes.mjs:9` 由 `row.path` 去掉 `src/app` 得到路由路径，所以新行必须写 `path: "src/app/api/generate/title/route.ts"`，并带 `methods`、`testIds`、`status`。参照 `docs/migration-map.json:2723` 的会话标题先例和 `tests/unit/chat-title-static.test.ts:74-82` 的静态校验。

修改：方案中写明完整行内容，并补同类静态测试。

### 13. 打开作品后的 `openTab`（低）

证据：批准配置 ② 只写了「打开并在侧栏定位」，设计稿是「侧栏展开并选中」。方案另外打开了小说 Tab。

修改：要么去掉 `openTab`，要么注明它就是现有「选中作品」的既有行为，并附源码依据。

### 14. 入口守卫（低）

证据：现有 `openCreation` 在 `!canSend || composing` 时不响应（`ChatPanel.tsx:1736-1738`）。

修改：`openWorkEntry('chat', preset)` 保留同样的守卫。`wizardRequest` 到达时，如果 ChatPanel 已不能打开向导，要释放令牌（见第 4 项）。

## 复审 R1

复审对象：方案 §8「审核修订 R1」。

**结论：有条件通过。** 原 14 项中，第 1、2、6、7、8、9、10、11、12、13、14 项已按要求修订，与源码一致。第 3、4、5 项的方向正确，但修订带来了下面的新问题（R1-1 至 R1-3 为中，R1-4 至 R1-6 为低）。改完这些可以直接进入用例阶段，不需要再复审方案。

逐项核对要点：
- 第 2 项：`resetConversation` 是 payload 进入会话的唯一应用点（`ChatPanel.tsx:1196`），在这里绑定可行。它的参数类型 `Pick<NewConversationPayload,"pendingNovelTitle"|"pendingNovelPosition">`（`use-agent-chat.ts:352`）需要加上 `pendingNovelTarget`。
- 第 2 项：其余重置路径都会清空 requestId 或换成新值，令牌随之失配，符合预期：`ChatPanel.tsx:1216/1530/1538/1552`、草稿恢复 `use-agent-chat.ts:385-387`、启动恢复 `:410`。
- 第 7 项：`verifyNovelSourceGrant` 对目录比对 dev/ino 和祖先链（`novel-import-files.ts:75-77`），`readChosen` 接受 `ImportSourceGrant[]`（`novel-import.ts:2158-2161`），方案可行。
- 第 8 项：`["chat-models"]` 的 `defaultModelId` 取自 `settings.agent.textModelId`（`index.ts:858-861`），与 `listLocalModels` 同源（`desktop/service/models.ts:26`）。
- 第 12 项：`docs/migration-map.json:2875` 的新行、`scripts/generate-routes.mjs:8`、`routes.generated.ts:22` 都已落地。

### R1-1 令牌在失败后保留，可能让重试永远失败（中）

证据：R1 §8.3 规定失败一律保留令牌，同一 requestId 重试复用同一目录；只有令牌失效（未知、过期、身份变化、requestId 不符）时才回退原生对话框。设想以下顺序：作者选定空目录后，在首条消息发送前往里面放了文件。`works.create` 会报「创建作品需要空目录，现有作品请使用打开」（`workspaces.ts:316`），目录身份没变，令牌仍然有效。ChatPanel 保留草稿和 requestId（`ChatPanel.tsx:1321-1322`），每次重试都会用同一目录、得到同一错误，作者没有入口换目录。

必须修改：`create-work` 返回确定性的目录类错误时（非空目录、`REQUEST_CONFLICT`、目录属于其他请求、`WORKSPACE_APP_NAMESPACE_OVERLAP`、授权身份变化），主进程作废令牌。下次重试走「原来选择的文件夹已失效…」原生对话框。只有结果未知的失败（服务断开、取消、超时）才保留令牌。用例同时覆盖「放入文件后重试 → 弹出重新选择」和「取消后重试 → 复用同一目录」。

### R1-2 「关闭对话框时 release entry」与「导入前先关闭对话框」冲突（中）

证据：R1 §8.4 规定 WorkEntryDialog 关闭时 release 未确认的 entry。§8.5 规定确认得到 `source` 后先关闭对话框，再调用 `requestNovelImportFromEntry`，而这时导入的 entry 还没有被 `takeSource` 消费（方案 §2.2：entry 保留到导入 `choose` 消费）。如果关闭处理把它当作待释放的 entry，导入会因「entry 无效」失败。

必须修改：状态里区分「已选未确认」和「已确认、交给导入」。关闭时只 release 前者。后者的所有权交给 `requestNovelImportFromEntry`，由它在成功消费、放弃或出错时 release。用例覆盖「点导入作品 → 对话框关闭 → 导入向导以该文件夹开始」。

### R1-3 替换确认页记住的 `{source,title}` 会泄漏到其他入口（中）

证据：替换确认页是共用的 `screen:'replace'`，「替换」调用 `replaceNovelImport(mode)`，它先 `abandonNovelImport()`，再 `chooseSources`（`src/lib/desktop/novel-import.ts:129-131`）。「保留」调用 `keepCurrentNovelImport()`（`:127`）。R1 §8.5 只写了「记住 `{source,title}`，确认替换后以 entry 继续」，没有写清理时机，会出现以下问题：
- 作者点「保留」、关闭导入框，或 `abandonNovelImport` 返回 false（`:115-126`）时，记住的 entry 不会释放。
- 之后从侧栏「导入作品」再次进入替换页并确认，会错误地导入上次在创建作品对话框里选的文件夹，而不是打开来源选择框。
- 替换页可以停留很久，entry 30 分钟到期后，确认替换会报一个难以理解的错误。

必须修改：只有本次从 entry 进入替换页时才记住 `{source,title}`。在「保留」、导入框关闭、`abandonNovelImport` 失败、`requestNovelImport` 再次进入时，都要清空并 release。entry 过期时提示「所选文件夹已失效，请重新选择」，并回到来源选择框或创建作品对话框。用例覆盖「entry 进入替换 → 保留 → 侧栏导入作品 → 替换」，结果必须是打开来源选择框。

### R1-4 撤销调用必须幂等，并说明与建书并发时的行为（低）

证据：建书成功后主进程 `completeTarget` 已经删除令牌。紧接着 `sendText` 清空 requestId（`ChatPanel.tsx:1311`），R1 §8.4 的订阅会再 revoke 一次。建书进行中如果作者切换草稿（`stillCurrent()` 为假），恢复路径会把 target 置空，触发 revoke。

修改：revoke 和 release 对未知或已完成的 id 静默成功，不弹错误。还要写明进行中的 `create-work` 不受 revoke 影响（路径在 `useTarget` 时已经取得），revoke 只阻止后续再次使用该令牌。

### R1-5 R1 §8.1 去掉了「位于已登记作品之内」的保护（低）

证据：原来的 `protected-directories` 同时挡住作品目录本身和它的子目录。导入扫描仍用它把作品目录下的文件标为「此目录受保护」（`novel-import.ts:2160`、`novel-import-files.ts:165`）。R1 不再把已登记作品传给 probe，结果有两种：
- 选择 `某作品/assets` 这类空子目录，会被识别为 `empty`，并在别的作品里面建出嵌套作品。服务端只检查应用目录的重叠（`workspaces.ts:241`）；删除作品时会因「作品目录中还有其他作品」拒绝（`workspaces.ts:554-558`）。
- 作品子目录里的文本文件会被 probe 判成 `novel`，扫描时却全部被拒。

修改：已登记作品和预留目录只放行「路径恰好是它本身」，交给规则 3 处理。路径严格位于其内时判为不能使用，文案「这个文件夹在作品《x》里面，请选择其他文件夹。」，或者沿用 protected 文案。

### R1-6 默认模型存在但已停用（低）

证据：`defaultModelId` 原样返回设置值，`models` 只列出已启用的模型（`desktop/service/models.ts:26-27`）。默认模型被停用时，按钮会显示可用，点击后服务端 `resolveLocalModel` 失败。

修改：只有 `defaultModelId` 在 `models` 列表中时，按钮才可用，否则禁用并提示「先在设置中添加文本模型」。
