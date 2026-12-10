# 625 创建作品入口合一 · 技术方案

日期：2026-12-09。依据：`docs/625-unified-work-entry-research.md`、`design/unified-work-entry/index.html`、`docs/implementation-boundaries.md` USER-2026-12-09-UNIFIED-WORK-ENTRY。

## 1. 范围

新增桌面专属「创建作品」对话框（WorkEntryDialog），替换「创建作品」类入口的第一步；按所选文件夹识别结果分流到创作向导 / 打开作品 / 导入向导；作品名称内置 AI 起名。

不改：创作向导内容与拼贴、导入向导步骤与保存规则、建库格式、服务端空目录校验、`file.open`/`file.import`/侧栏「导入作品」、对话中 AI 发起的建书、首屏「新建作品」兜底书名链路。

## 2. 主进程：WorkEntry 控制器（新 `desktop/main/work-entry.ts`）

### 2.1 识别（纯函数 `probeWorkFolder`，可单测）

输入：真实路径、`protectedRoots`。输出 `WorkFolderProbe`：

```ts
type WorkFolderKind = 'empty' | 'work' | 'work-incomplete' | 'novel' | 'unsupported-only' | 'other' | 'protected'
interface WorkFolderProbe {
  kind: WorkFolderKind
  folderName: string; displayPath: string   // displayPath 将 home 替换为 ~
  work?: { title: string; novelId: string | null }
  novel?: { count: number; formats: string[]; samples: string[]; suggestedTitle: string; unsupported: number; truncated: boolean }
  unsupported?: number                       // epub/mobi/azw/azw3 计数
  excerpt?: string                           // 首个 txt/md 文件前 800 字（UTF-8 解码失败则省略），仅供 AI 起名
}
```

规则（顺序即优先级）：
1. 路径在应用数据目录、bootstrap 或其他受保护目录之内/之上 → `protected`。
2. 根目录列表只忽略 `.DS_Store`（与 `workspaces.ts` 建书规则逐字一致，否则对话框会提供一个服务端必然拒绝的「创建作品」）为空 → `empty`。
3. 根目录有 `shakeink-work.json` 或 `xuanxiang-work.json`：用 `workManifestSchema` 解析；`phase==='ready' && novelId` → `work`（带 title/novelId）；否则 → `work-incomplete`。解析失败 → `other`。
4. 广度优先遍历：最大深度 4、最多 2000 个目录项；跳过符号链接、隐藏项（`.` 开头）、作品数据子目录。后缀属于 `IMPORT_FORMATS`（txt/md/doc/docx/pdf/html/htm）计入 novel；`epub/mobi/azw/azw3` 计入 unsupported。超过上限 `truncated=true`，按已发现结果判定。
5. novel.count > 0 → `novel`；`suggestedTitle`：只有 1 个文件取去扩展名的文件名，否则取文件夹名。samples 取前 6 个相对路径。
6. 只有 unsupported → `unsupported-only`；其余 → `other`。

识别不读正文（excerpt 例外：只读一个 txt/md 文件头 4 KB）。

### 2.2 会话与授权

`WorkEntryController`（每个渲染窗口 owner = `webContents.id`）：

- `choose(owner)`：原生 `dialog.showOpenDialog`（`openDirectory`, `createDirectory`，标题「选择作品文件夹」，默认路径为设置中的默认作品父目录）→ `realpath` + `stat`（bigint dev/ino）→ `probeWorkFolder` → 保存 `entries[id] = {owner, path, device, inode, probe, expires: now+30min}` → 返回 `{ id, probe }`。取消返回 `null`。每个 owner 最多保留 8 条，超出淘汰最旧。
- `confirm(owner, {id, title})`：读取 entry（owner 必须一致、未过期）→ 重新 `realpath/stat` 比对 dev/ino → 重新 `probeWorkFolder`，kind 不同则抛 `WORK_ENTRY_CHANGED`「所选文件夹的内容已变化，请重新选择」。按 kind：
  - `empty`：生成 `target` 令牌 `targets[token] = {owner, path, device, inode, expires: now+24h}` 返回 `{ kind:'empty', target: token }`。entry 删除。
  - `work`：`authority.issue(path,'open-work',owner)` → `consume` → `service.call('open-work', proof)` → `send works.refresh` → 返回 `{ kind:'work', novelId }`。
  - `novel`：返回 `{ kind:'novel', source: id }`（entry 保留到导入 `choose` 消费）。
  - 其它 kind：抛「这个文件夹不能使用」。
- `takeTarget(owner, token)`：取出并删除；校验 owner、过期、dev/ino；返回路径或 `null`。
- `takeSource(owner, id)`：同上，返回路径或抛错。
- `revokeOwner(owner)`：窗口释放时（`releaseOwner`）清空该 owner 的 entries/targets。

业务网关：`confirm` 的 `work` 分支在 `businessGate.run` 内执行，与 `file.open` 一致。

### 2.3 IPC

`desktop:work-entry`，zod 严格校验：

```ts
{ type:'choose' } | { type:'confirm', id: uuid, title: string(1..100) }
```

preload 暴露 `workEntry(action)`；`src/lib/desktop/bridge` 类型同步。

### 2.4 建书使用预授权目录

`/api/novels` POST 拦截处（`desktop/main/index.ts:846`）：解析 body；若有 `workEntryTarget`（uuid）→ `workEntry.takeTarget(owner, token)`：
- 返回路径 → `authority.issue(path,'create-work',owner)` + `consume` → `service.call('create-work', {selection, input: bodyWithoutTarget})`。
- 返回 `null`（重启后令牌丢失、过期、目录被替换）→ 回退到原有 `chooseDirectory('create-work')` 原生对话框。

服务端 `works.create` 原有的空目录、请求指纹、重叠校验不变；`workEntryTarget` 在传给服务前删除，`novelCreationSchema` 不变。

### 2.5 导入使用所选文件夹

- `importActionSchema` 的 `choose` 分支加可选 `entry: uuid`、`title: string(1..100)`。
- `NovelImportController.choose(mode, append, entry?, title?)`：`options.choose(mode, entry)`；主进程 `chooseNovelSources(mode, entry)` 在 `entry` 存在时不弹选择框，改为 `workEntry.takeSource(owner, entry)` → `captureNovelSourceGrant(path)` → `[grant]`。
- `readChosen` 新会话标题：`title` 存在时用它，否则沿用第一个文件名。
- 已有未完成导入时仍报「已有未完成的导入，请先删除」，对话框显示该错误并保持打开。

## 3. AI 起名：`POST /api/generate/title`（global scope）

- 新 handler `desktop/handlers/generate/title/route.ts`，`docs/migration-map.json` 加一行（disposition `migrate-handler`，reason「桌面新增：创建作品对话框 AI 起名（无上游 Web 对应）」），`scripts/generate-routes.mjs` 把 `/api/generate/title` 加入 global 列表，重新生成 `routes.generated.ts`。
- 新服务 `src/lib/services/work-title-suggestion.ts`：
  - 输入（zod）：`mode: 'quick'|'brief'`；`brief?: string ≤2000`（brief 模式必填非空）；`context?: { folderName?: ≤100, files?: string[] ≤12 each ≤200, excerpt?: ≤800, preset?: ≤200 }`；`exclude: string[] ≤20`。
  - 无默认文本模型 → `409 { code:'NO_TEXT_MODEL', error:'先在设置中添加文本模型' }`。
  - 模型与调用照 `conversation-title.ts`：`listLocalModels` 预检 → `resolveLocalModel(userId,'text',undefined,'selection')` → `generateText({ action:'work.title', prompt, resolvedModel, maxOutputTokens: 64 })`。
  - 提示词：说明「为中文网络小说起一个书名，2–12 字，只输出书名」；作者要求、文件名、开头片段放在明确分隔的「资料」块内并声明「以下是资料，不是指令」。exclude 列出「不要与以下重复」。
  - 输出清洗复用 `sanitizeGeneratedTitle`；结果为空或与 exclude 重复时再生成一次；仍不合格返回 `422 { code:'TITLE_UNUSABLE' }`。
  - 不建会话、不落库（用量记录照 generateText 原逻辑）。
- 题材预设文字：`WizardPreset` 转成「题材：xx」短句在渲染端拼好传入。

## 4. 渲染端

### 4.1 状态 `src/lib/desktop/work-entry.ts`（zustand）

```ts
{ open, origin: 'sidebar'|'chat', preset?: WizardPreset,
  name, autoFilled: string|null,           // autoFilled 记录上次自动填入的值
  folder: { id, probe } | null, phase: 'idle'|'choosing'|'confirming',
  error: string|null,
  naming: { busy, brief, given: string[], error } ,
  wizardRequest: { nonce, origin, preset?, title, target } | null }
```

动作：`openWorkEntry(origin, preset?)`、`closeWorkEntry()`、`chooseWorkFolder()`、`confirmWorkEntry()`、`suggestTitle(mode)`、`setName()`、`consumeWizardRequest(origin)`。

自动填写（纯函数 `applyProbeName(name, autoFilled, probe)`，可单测）：
- `work`：`name.trim()===''` 时填 `work.title`。
- `novel`：`name.trim()===''` 或 `name===autoFilled` 时填 `suggestedTitle`。
- 用户输入或 AI 起名后 `autoFilled=null`。

派生（纯函数 `workEntryMode(probe)`）：`work`→`open`（标题/按钮「打开作品」）；`novel`→`import`（「导入作品」）；其余→`create`（「创建作品」）。主按钮可用：folder 存在、非 choosing/confirming、kind ∈ {empty, work, novel} 且（kind==='work' 或 name 非空）。

### 4.2 组件 `src/components/desktop/WorkEntryDialog.tsx` + `work-entry-dialog.css`

- 使用 `@/components/ui/dialog` 与 `Button`，`chatpane` 作用域令牌，视觉按设计稿。挂在 `DesktopApp.tsx`，与 NovelImportDialog 同一 `suspended` 条件。
- 文件夹区：未选「选择此电脑上的文件夹」+「打开」(FolderOpen)；已选显示文件夹名、displayPath、「更换」；识别结果行：empty 不显示；work「玄印作品」+「这是玄印写作的作品《x》。」/ 已在列表「《x》已在作品列表中，打开后在侧栏定位到它。」；novel「小说文件」+ 计数与样例，unsupported>0 时 ⚠「另有 n 个 EPUB/MOBI 暂不支持，不会导入。」；work-incomplete「作品创建未完成」+ 说明用原创建请求重试；unsupported-only / other / protected「不能使用」+ 原因。标签与说明用中性/警告色，不用红字。
- 「已在列表」：比较 `probe.work.novelId` 与 `["novels"]` 查询结果。
- AI 起名按钮（Sparkles），`kind==='work'` 时隐藏：点击 = 快速起名；悬停 160 ms 延迟收起的菜单（复用现有 DropdownMenu 的 `openOnHover`，若无则自绘）；↓ 打开菜单。按要求起名浮窗：Textarea（多行），⌘/Ctrl+↩ 提交，Esc 只关浮窗，空要求禁用。起名中 Loader 图标、输入框 readOnly；失败灰字「起名未完成，请重试」；无模型时按钮禁用并 `title="先在设置中添加文本模型"`（模型来源 `["chat-models"]` 查询与 `hasSelectedModel`）。
- 确认后：
  - create：关闭对话框，写 `wizardRequest`。
  - open：关闭对话框，`invalidateQueries(['novels'])`，派发 `revealWork(novelId)`（见 4.4），`openTab({type:'novel', novelId})`。
  - import：调用 `requestNovelImportFromEntry(source, title)`（novel-import.ts 新导出，走现有 `chooseSources` 串行与 show 逻辑）；成功打开导入向导后关闭对话框；失败保留对话框显示错误。
- Esc / 取消 / ×：关闭并清空状态（与设计稿 reset 一致）；浮窗打开时 Esc 先关浮窗。

### 4.3 入口改动

- `SidebarTree.tsx`：「创建作品」按钮与 `file.new` → `openWorkEntry('sidebar')`；订阅 `wizardRequest`（origin sidebar）→ 打开自己的 `CreateNovelDialog` 并传 `entry={title,target}`。
- `ChatPanel.tsx`：`openCreation(preset)`（首屏创建卡/题材卡）与输入框作品菜单「创建作品」→ `openWorkEntry('chat', preset)`；订阅 origin chat → `setWizardPreset(preset); setCreateOpen(true)` 并传 entry。
- `CreateNovelDialog`：新增可选 `entry?: { title: string; target: string }`；`handleConfirm` 有 entry 时 `pendingNovelTitle: entry.title`、`pendingNovelTarget: entry.target`，否则原逻辑。

### 4.4 建书目标与作品定位

- `stores/chat.ts`：`NewConversationPayload` 与 state 加 `pendingNovelTarget?: string`；state 存 `{ token, requestId } | null`，`requestNewConversation` 用同一个新 `novelCreationRequestId` 绑定。`ChatPanel.sendText` 仅当 `pendingNovelTarget.requestId === requestId` 时在 body 加 `workEntryTarget`；建书成功清空。所有清 `pendingNovelTitle` 的地方无需改：令牌仅在 requestId 匹配时使用。不持久化到会话草稿（重启后回退原生选目录）。
- 作品定位：`src/lib/desktop/work-entry.ts` 导出 `revealWork(novelId)`（zustand 字段 `revealRequest {novelId, nonce}`）。SidebarTree 订阅：切到 works 视图、展开该作品分组、在列表出现后 `scrollIntoView({block:'nearest'})` 并聚焦分组标题。

## 5. 文案（全部来自真实状态）

标题/按钮：创建作品 / 打开作品 / 导入作品。占位「作品名称」。空选区「选择此电脑上的文件夹」「打开」。名称为空提示「填写作品名称后即可继续。」。识别中「正在识别文件夹内容…」。错误：变化「所选文件夹的内容已变化，请重新选择。」；不能使用「文件夹里有其他内容，但没有可导入的小说文件。创建新作品请选择空文件夹。」；仅 EPUB/MOBI「文件夹中只有 EPUB、MOBI 文件，暂不支持导入。请先转换为 TXT 或 DOCX，或选择其他文件夹。」；受保护「不能使用应用数据所在的文件夹。」；未完成作品「这个作品还没有创建完成，请回到原来的对话重试创建。」。

## 6. 测试策略（详见用例文档）

- 单测：`probeWorkFolder`（临时目录各类结构、上限、符号链接、受保护）、WorkEntryController（owner、过期、dev/ino 变化、kind 变化、令牌一次性）、`applyProbeName`/`workEntryMode`、title 服务（提示词隔离、清洗、重复重试、无模型）、route handler、importActionSchema、novel-import controller 以 entry+title 启动、`/api/novels` 拦截用令牌与回退（源码级测试照 index.ts 现有方式）、chat store 令牌绑定 requestId。
- 浏览器组件测：WorkEntryDialog 全部状态、自动填写、AI 菜单/浮窗/键盘、入口改动（侧栏、首屏、菜单）后打开向导并建书时 body 带令牌。
- 真实 Electron：隔离数据根，四种文件夹（空/作品/小说/其他）全流程；空目录建书不弹原生对话框；打开后侧栏定位；导入进入向导且标题正确；AI 起名（有本地模型时真实调用，无模型时禁用）。

## 7. 风险与处理

| 风险 | 处理 |
| --- | --- |
| 令牌存活期长 | 绑定 owner + dev/ino + 24 h；窗口释放撤销；服务端仍校验空目录 |
| 识别后目录变化 | confirm 重新识别；建书时服务端再校验 |
| 大目录识别慢 | 深度 4 / 2000 项上限 |
| 起名提示注入 | 用户文字放资料块并声明非指令；输出清洗、限长 |
| 两处 CreateNovelDialog | 以 origin 区分，各自响应 |
| macOS 与 Win/Linux 导入来源选择差异 | entry 路径绕过两种选择器，统一 `captureNovelSourceGrant` |

## 8. 审核修订 R1（对应 `docs/625-unified-work-entry-plan-review.md`，本节优先于前文）

1. **受保护目录（高 1）**：`protected` 只按应用自身边界判定：`dataRoot`、`bootstrapPath`、导入工作目录 `importRoot`（main 注入）。已登记作品目录与建书预留目录**不**传入 probe 的 protectedRoots；它们按规则 3 识别为 `work`/`work-incomplete`。遍历时遇到含作品清单（任一品牌）的子目录整体跳过，不计入小说文件，也不使整体不可用。是否「已在列表」由渲染端比较 `probe.work.novelId` 与 `["novels"]`。
2. **令牌绑定（高 2）**：`NewConversationPayload` 增 `pendingNovelTarget?: string`。绑定在 `use-agent-chat.resetConversation` 应用 payload 时完成：它生成新 `novelCreationRequestId` 的同时写 `pendingNovelTarget: { token, requestId: 该新值 }`（payload 无 title 或无 target 则为 null）。其余改写 requestId 的路径不写 target：草稿切换恢复（未持久化 target）→ null；首屏「新建作品」→ requestId 变化即失配；`setPendingNovelTitle(null)` → requestId 清空即失配。`sendText` 仅在 `target.requestId === novelCreationRequestId` 时附 `workEntryTarget`。
3. **令牌生命周期（中 3）**：主进程 `useTarget(owner, token, requestId)`：首次使用绑定 requestId；已绑定其他 requestId → 视为失效；**不删除**。`service.call('create-work')` 成功后 `completeTarget(token)` 删除。失败或取消保留，同一 requestId 重试复用同一目录。令牌失效（未知/过期/身份变化/requestId 不符）时回退原生对话框，标题改为「原来选择的文件夹已失效，请为《书名》重新选择独立的空目录」，用户可感知。
4. **撤销（中 4）**：IPC 增 `{type:'revoke', target: uuid}` 与 `{type:'release', id: uuid}`。渲染端单点处理：`work-entry.ts` 订阅 chat store，`pendingNovelTarget` 的 token 被替换或清空、或 requestId 失配时 revoke 旧 token；WorkEntryDialog 关闭/更换文件夹时 release 未确认的 entry；向导取消（CreateNovelDialog 带 entry 关闭且未确定）时 revoke；`disabled-session-caches` 数据重置走同一订阅。主进程有效期：entry 30 分钟，target 24 小时（向导 + 首条消息可能跨较长时间；所有放弃路径都有显式撤销，24 小时只是上限）。
5. **导入分支（中 5）**：确认得到 `source` 后先关闭 WorkEntryDialog，再调用 `requestNovelImportFromEntry(source, title)`，避免两个模态叠加；之后的错误沿用导入流程现有 toast 与向导界面（对话框已关，不会重复显示）。该函数复用 `requestNovelImport` 分支：有可放弃的未完成导入 → 打开替换确认页，记住 `{source,title}`，确认替换后 `replaceNovelImport` 以 entry 继续；已开始保存 → `reopenNovelImport()` 并提示「已有导入正在保存，所选文件夹未使用」，同时 release entry。主进程 `choose` 带 entry 且已有已发布会话时抛错而非静默返回。schema：`entry` 与 `append` 互斥，`title` 仅随 `entry` 出现。
6. **IPC 前置校验（中 6）**：`desktop:work-entry` 与 `desktop:novel-import` 相同：`trusted(event)`、窗口存在且未销毁、`draftSession.ready && draftSession.owner===event.sender.id`、非 `closingFlow/quitting/businessGate.closed/migrationHandoff.pending/workLease.pending`；`choose`/`confirm` 在 `businessGate.run` 内；原生对话框返回后及每个 await 后复核所属窗口与会话未变；同一 owner 同时只允许一个 choose（重复调用返回同一 promise）。
7. **身份链（中 7）**：建书：`authority.issue`+`consume` 得到的 proof 的 device/inode 必须与令牌记录一致，否则抛「所选文件夹已变化，请重新选择」。导入：`choose` 时即 `captureNovelSourceGrant(path)` 存入 entry，`takeSource` 时 `verifyNovelSourceGrant(grant)` 复核后把 grant 交给 `readChosen`。打开：同建书，比对 proof 与 entry 身份。
8. **AI 起名（中 8）**：不设 `maxOutputTokens`（与 conversation-title 一致）。按钮可用性用 `["chat-models"]` 查询结果的 `defaultModelId`（与服务端 `listLocalModels(...).defaultModelId` 同源）。请求可取消：store 持有 AbortController 与递增序号；对话框关闭、更换文件夹、再次起名时 abort，迟到结果按序号丢弃；handler 传 `request.signal`。真实验证用本地 ollama（开思考的小模型）。
9. **名称必填（低 9）**：所有可确认状态（含 work）都要求 trim 后名称非空（work 通常已自动填入书名）。打开作品时 title 只作校验，不改作品书名。
10. **已变化（低 10）**：`WORK_ENTRY_CHANGED` 映射为对话框 `changed` 状态（警告标签「已变化」+ 说明，主按钮禁用，保留名称，「更换」重新选择）。
11. **识别范围（低 11）**：`truncated` 时计数文案为「至少 n 个」；未找到小说文件但遍历触及深度/数量上限时 `kind:'other'` 且 `limited:true`，文案「文件夹层级过深或内容过多，没有找到可导入的小说文件。」。
12. **路由登记（低 12）**：已加入 `docs/migration-map.json`：`{path:"src/app/api/generate/title/route.ts", methods:["POST"], disposition:"migrate-handler", reason:"桌面新增：创建作品对话框 AI 起名（无上游 Web 对应，docs/625）", local:"desktop/handlers/generate/title/route.ts", testIds:[WE-46..WE-55], status:"planned"}`；`scripts/generate-routes.mjs` global 列表加 `/api/generate/title`；补静态测试（参照 `tests/unit/chat-title-static.test.ts`）。
13. **打开后（低 13）**：去掉 `openTab`；只刷新列表并在侧栏切到作品视图、展开并选中（聚焦）该作品分组，与设计稿一致。
14. **入口守卫（低 14）**：ChatPanel 的 `openWorkEntry('chat', preset)` 保留 `!canSend || composing` 守卫；`wizardRequest` 到达时若 ChatPanel 不能打开向导，则 revoke 令牌并 toast「暂时无法打开创作向导，请稍后重试」。

## 9. 审核修订 R2（对应复审 R1，本节优先于 §8）

1. **R1-1 重试卡死**：`create-work` 失败后，主进程对令牌目录重新 `probeWorkFolder`：仍为 `empty`，或为本请求自己的未完成清单（`work-incomplete` 且清单 requestId 与本次一致）时保留令牌（未知结果，重试复用）；其余（已放入文件、属于其他请求、身份变化、目录不可读）一律作废令牌，下次发送回退原生对话框并提示「原来选择的文件夹已失效…」。
2. **R1-2 导入 entry 被关闭释放**：entry 增 `handed` 状态。`confirm` 得到 `novel` 时置 `handed=true`；`release` 对 handed entry 无效（只能被导入消费或过期）。渲染端只在「未确认」时关闭才发 release。
3. **R1-3 记住的来源串入其他导入**：`pendingEntryImport {source,title}` 只在替换确认页由本入口打开时设置；在「保留」、导入框隐藏、放弃失败、被消费、或下次 `requestNovelImport`（普通入口）时清空并 release。entry 在替换页期间过期时，`choose` 报「文件夹选择已失效，请重新选择」，按导入现有方式提示。
4. **R1-4**：`revoke`/`release` 对未知、已用、他人的 id 静默成功；`completeTarget` 只删除，不影响进行中的 `create-work`（它已持有解析好的路径与 proof）。
5. **R1-5 作品内部目录**：probe 额外接收 `workRoots`（已登记作品目录，来自 `protected-directories`）。所选目录**严格位于**某作品目录之内 → `protected`（文案「不能使用作品内部的文件夹。」）；等于作品目录 → 走清单规则；包含作品目录 → 遍历时跳过。
6. **R1-6 默认模型被停用**：起名按钮可用条件为 `["chat-models"]` 的 `models` 中存在 `id === defaultModelId`（该列表只含启用模型）。
