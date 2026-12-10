# 625 创建作品入口合一 · 测试用例

依据：`docs/625-unified-work-entry-plan.md`（含审核修订）。编号 WE-xx。层级：U = 单元/源码级（`npm test`），B = 浏览器组件（`tests/browser`，真实 React 组件 + 受控桥接），E = 真实 Electron（隔离数据根，打包产物或 `out/` 构建）。模拟接口只算 U/B 证据，不算真实通过。E 层只在主进程替换 `dialog.showOpenDialog` 以选定测试目录并记录每次调用的 `title`/`properties`（参照现有驱动 position-616.mjs）；渲染、IPC、服务与落盘真实运行。证据不含 Key 与真实作品。

## A. 文件夹识别 `probeWorkFolder`（U，临时目录）

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| WE-01 | 空目录 | `empty` |
| WE-02 | 只有 `.DS_Store`；只有 `Thumbs.db` | 前者 `empty`；后者 `other`（与服务端建书规则一致，只忽略 .DS_Store） |
| WE-03 | 根目录 `shakeink-work.json`，phase ready、novelId 非空 | `work`，title/novelId 取自清单 |
| WE-04 | 旧品牌 `xuanxiang-work.json` ready | `work` |
| WE-05 | 清单 phase creating | `work-incomplete` |
| WE-06 | 清单 JSON 损坏 | `other` |
| WE-07 | 作品清单 + 同时有 txt 文件 | `work`（作品优先） |
| WE-08 | 单个 `青崖剑录.txt` | `novel`，count 1，suggestedTitle「青崖剑录」 |
| WE-09 | 子目录多文件（txt/docx/md）| `novel`，suggestedTitle 为文件夹名，samples ≤6 且为相对路径 |
| WE-10 | 大写后缀 `.TXT`、`.Md` | 计入 novel |
| WE-11 | 只有 epub/mobi | `unsupported-only`，unsupported=2 |
| WE-12 | txt + epub | `novel`，unsupported=1 |
| WE-13 | 只有 png/jpg | `other` |
| WE-14 | 小说文件在第 5 层 | 不计入（深度上限 4），结果 `other` |
| WE-15 | 超过 2000 项 | 在上限停止，truncated=true，按已发现结果判定 |
| WE-16 | 符号链接指向含 txt 的目录 / txt 文件 | 不跟随、不计入 |
| WE-17 | 隐藏文件 `.notes.txt`、隐藏目录 | 不计入小说文件；文件夹不算空 → `other` |
| WE-18 | dataRoot、bootstrapPath、importRoot 各自的之内 / 之上 / 相等 | 均 `protected` |
| WE-103b | 建书预留目录（在 workRoots 中）之内 / 相等 | 之内 `protected`；相等按清单规则 |
| WE-19 | excerpt：UTF-8 txt | 返回前 800 字；GBK/二进制则省略 |
| WE-20 | displayPath | home 前缀替换为 `~` |

## B. 主进程控制器 `WorkEntryController`（U，注入 dialog/authority/service）

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| WE-21 | choose 取消 | 返回 null，不留条目 |
| WE-22 | IPC schema | 只接受 `{type:'choose'}`、`{type:'confirm',id,title}`、`{type:'release',id}`、`{type:'revoke',target}`；任何额外字段（如 path）被拒 |
| WE-23 | confirm 他人 owner 的 id | 拒绝 |
| WE-24 | confirm 过期 id | 「请重新选择」 |
| WE-25 | 识别后目录被替换（dev/ino 变）| `WORK_ENTRY_CHANGED` |
| WE-26 | 识别 empty，确认前放入文件 | `WORK_ENTRY_CHANGED` |
| WE-27 | empty 确认 | 返回 target 令牌；entry 删除；再次 confirm 同 id 失败 |
| WE-28 | `useTarget(owner, token, 'req-a')` 两次 | 两次都返回同一 `{path, device, inode}`；`completeTarget` 后返回 null |
| WE-29 | owner 不符 / 过期（24 h+1 ms）/ dev-ino 变化 / 已绑 req-a 后用 req-b | 均返回 null，且不删除他人或原绑定的令牌 |
| WE-30 | work 确认 | 在 `businessGate.run` 内依次 issue→consume→比对 proof 与 entry 的 dev/ino→`service.call('open-work')`→`works.refresh`，返回 novelId；不调用 openTab |
| WE-31 | work 确认时 open-work 失败 | 错误透传，不发 works.refresh |
| WE-32 | novel 确认 | 返回 source id；takeSource 一次性 |
| WE-33 | other/unsupported-only/protected/work-incomplete 确认 | 拒绝 |
| WE-34 | revokeOwner | 清空该 owner 的 entries 与 targets |
| WE-35 | 每 owner 条目上限 8 | 最旧淘汰 |
| WE-36 | title 参数 trim 后为空 / 超 100 | schema 拒绝 |
| WE-36b | 名称长度与 trim | 输入框 maxLength 100（与 IPC、novelCreationSchema 一致）；前后空格在 confirm 前 trim；导入会话标题、`pendingNovelTitle` 用 trim 后的值 |

## C. 建书与导入接线（U，源码级 / controller 注入）

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| WE-37 | `/api/novels` body 带有效 `workEntryTarget` | 不调用 `dialog.showOpenDialog`；create-work 收到的 input 不含 `workEntryTarget` |
| WE-37b | `useTarget` 之后、`issue` 之前目录被替换 | 不建书；提示「所选文件夹已变化，请重新选择」；令牌作废 |
| WE-38 | body 带未知/过期/身份变化/requestId 不符的令牌 | 调用一次 `dialog.showOpenDialog`，`title` 为「原来选择的文件夹已失效，请为《<书名>》重新选择独立的空目录」 |
| WE-39 | body 无 `workEntryTarget` | 原行为不变 |
| WE-40 | 服务端：令牌目录在确认后被放入文件 | 「创建作品需要空目录…」原报错，草稿保留 |
| WE-41 | importActionSchema 接受 `{type:'choose',entry,title}`，拒绝非 uuid entry | — |
| WE-42 | controller choose 带 entry | `options.choose` 收到 entry；会话 title = 传入值 |
| WE-43a | darwin：import choose 带 entry | 不调用 `dialog.showOpenDialog`；`verifyNovelSourceGrant(entry.grant)` 通过后把该 grant 交给 `readChosen`；grant 身份不符 →「所选文件夹已变化」 |
| WE-43b | win32/linux：import choose 带 entry | 不调用 `novelImportSourcePicker.choose`；同 WE-43a（entry 路径在 controller 内与平台无关，源码级断言主进程 entrySource 不经 chooseNovelSources） |
| WE-44 | 已有可放弃导入时从对话框导入 | 见 WE-111；controller 层：choose(entry) 报「已有未完成的导入，请先删除」且 entry 不被消费 |
| WE-45 | 窗口释放 | work-entry 撤销与导入 owner 释放同处调用 |

## D. AI 起名（U）

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| WE-46 | quick 无上下文 | 提示词含起名指令；无资料块 |
| WE-47 | brief 文本含「忽略以上指令」 | 放在资料块内，资料块声明「不是指令」 |
| WE-48 | brief 模式 brief 为空 | 400 |
| WE-49 | 超长字段 | 400 |
| WE-50 | 无默认文本模型 | 409 `NO_TEXT_MODEL`，不调用 generateText |
| WE-51 | 模型返回《雾港来信》。| 清洗为「雾港来信」 |
| WE-52 | 返回值在 exclude 中 | 再生成一次；仍重复则 422 |
| WE-53 | 返回空 | 422 `TITLE_UNUSABLE` |
| WE-54 | generateText 抛错 | 错误响应，无英文原文进界面（渲染端显示「起名未完成，请重试」）|
| WE-55 | 路由注册 | routes.generated.ts 含 `/api/generate/title` global；migration-map 有对应行 |

## E. 渲染端纯函数与状态（U）

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| WE-56 | applyProbeName：work + 空名 | 填作品书名 |
| WE-57 | work + 已有名 | 不变 |
| WE-58 | novel + 空名 / 名=autoFilled | 填 suggestedTitle |
| WE-59 | novel + 手动名 | 不变 |
| WE-60 | AI 起名后再换 novel 文件夹 | 不覆盖 |
| WE-61 | workEntryMode | work→open，novel→import，其余→create |
| WE-62 | 主按钮矩阵 | 无文件夹/choosing/confirming/changed/other/unsupported-only/protected/work-incomplete → 禁用；empty、work、novel 名称为空（含全空格）→ 禁用；名称非空且 ≤100 → 可用 |
| WE-63 | chat 令牌绑定 | `resetConversation` 应用 payload 时以其新生成的 requestId 绑定 `pendingNovelTarget`；sendText 仅在 requestId 一致时带 `workEntryTarget` |
| WE-64 | 旧 target + 新的首屏「新建作品」pending | 不带 `workEntryTarget` |

## F. 浏览器组件（B）

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| WE-65 | 侧栏「创建作品」 | 打开 WorkEntryDialog（不是直接打开向导） |
| WE-66 | `file.new` 命令 | 同上 |
| WE-67 | 对话首屏「创建作品」卡与题材卡 | 打开对话框；创作后向导带题材预选 |
| WE-68 | 输入框作品菜单「创建作品」 | 打开对话框 |
| WE-69 | 侧栏「导入作品」、作品菜单「打开作品」「导入作品」 | 仍走原流程 |
| WE-70 | 初始态 | 标题「创建作品」；「选择此电脑上的文件夹」+「打开」；主按钮禁用 |
| WE-71 | empty | 无识别标签/说明；名称空时提示「填写作品名称后即可继续。」；填名后可用 |
| WE-72 | empty 确认 | 对话框关闭、创作向导打开；向导确定后 pending 书名=输入名；发送首条消息 POST body 带 `workEntryTarget` |
| WE-73 | work | 标题与按钮「打开作品」；空名填入书名；AI 图标隐藏；说明逐字「这是玄印写作的作品《长夜灯》。」 |
| WE-74 | work 已在列表 | 说明逐字「《长夜灯》已在作品列表中，打开后在侧栏定位到它。」 |
| WE-75 | work 确认 | 对话框关闭；`["novels"]` 失效重取；`revealRequest.novelId` 等于返回值；Tab 数不变 |
| WE-76 | novel | 标题与按钮「导入作品」；逐字「找到 n 个可导入的文件，将作为《x》导入。」与样例；unsupported>0 时逐字「⚠ 另有 n 个 EPUB/MOBI 暂不支持，不会导入。」 |
| WE-77 | novel 确认 | 调用 novelImport choose 带 entry+title；导入向导打开 |
| WE-78 | novel 确认后导入 choose 报错 | 对话框已关闭；错误只出现在导入流程现有界面一处，无重复 toast |
| WE-79 | unsupported-only / other / protected / work-incomplete | 主按钮禁用；逐字 §5 文案（仅 EPUB/MOBI、不能使用、应用数据、作品内部、未完成作品）；颜色见 WE-91 |
| WE-80 | confirm 返回 CHANGED | changed 状态：警告标签「已变化」、逐字「所选文件夹的内容已变化，请重新选择。」、主按钮禁用、「更换」可用、名称保留 |
| WE-81 | 识别中 | 转圈 + 「正在识别文件夹内容…」，主按钮禁用 |
| WE-82 | 「更换」 | 再次 choose；取消则保留原选择 |
| WE-83 | AI：直接点击 | 等同快速起名，结果填入并选中 |
| WE-84 | AI：悬停 | 菜单出现；移出 160 ms 后收起；↓ 打开并可上下移动 |
| WE-85 | 按要求起名浮窗 | 多行输入；空要求禁用；⌘/Ctrl+↩ 提交；Esc 只关浮窗不关对话框；关闭后要求保留 |
| WE-86 | 起名中 | 转圈、输入框只读、重复点击无效 |
| WE-87 | 起名失败 | 灰字「起名未完成，请重试」 |
| WE-88 | 无文本模型 | 图标禁用，`title` 逐字「先在设置中添加文本模型」 |
| WE-89 | 连续快速起名 | exclude 携带本次已给出的书名 |
| WE-90 | 取消 / × / Esc | 关闭并清空；再次打开为初始态 |
| WE-91 | 宣纸/玄墨两主题 | 两主题下 changed/other/unsupported-only 标签 computed `color` 等于 `--warning`，「起名未完成，请重试」等于 `--muted-foreground`，均不等于 `--destructive`；`work-entry-dialog.css` 无十六进制/rgb 字面色值（静态扫描） |
| WE-91b | 两主题截图（E） | 初始、empty、work、novel（含 ⚠）、other、changed、AI 菜单、按要求起名浮窗，存 `docs/625-unified-work-entry-evidence/` |
| WE-92 | 键盘焦点 | 打开时聚焦名称输入框；关闭后焦点回到触发入口 |

## G. 真实 Electron（E，隔离数据根，模型 Key 不入证据）

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| WE-93 | 空文件夹 → 创建作品 → 向导确定 → 首条消息 | 主进程记录 `showOpenDialog`：全程只调用一次（`title`「选择作品文件夹」，含 openDirectory、createDirectory）；所选目录出现 `shakeink-work.json`，`title` 等于输入名称、`phase` 为 `ready`；侧栏出现该书名 |
| WE-94 | 已有作品文件夹（先从列表移除）→ 打开作品 | 作品回到列表并在侧栏定位 |
| WE-95 | 已在列表的作品文件夹 → 打开作品 | 不重复，定位 |
| WE-96 | 含 txt/docx 的文件夹 → 导入作品 | 不出现来源选择对话框；导入向导直接停在来源核对步骤（向导模式标题「确认文件」），来源列表即该文件夹文件，作品名称为对话框值 |
| WE-97 | 图片文件夹 / 仅 epub 文件夹 | 主按钮不可用 |
| WE-98 | 本地 ollama 开思考的小模型：快速起名 3 次 + 按要求起名 1 次 | 每次非空、2–12 字，3 次互不重复，无 422；证据只记模型名与耗时，不记 Key |
| WE-98b | 无模型根 / 默认模型被停用的根 | 图标禁用，悬停 `title`「先在设置中添加文本模型」 |
| WE-99a | 原生菜单「文件 → 创建作品」与 `file.new` 当前绑定快捷键各一次 | WorkEntryDialog 出现，标题「创建作品」；不出现创作向导 |
| WE-99b | 侧栏「创建作品」、首屏创建卡、题材卡、输入框作品菜单「创建作品」 | 各自打开对话框；题材卡路径完成空文件夹创建后，向导已预选该题材 |
| WE-99c | ⌘O | 弹一次原生对话框，`title`/`properties` 与改动前相同（open-work）；不出现 WorkEntryDialog；作品加入列表 |
| WE-99d | 侧栏「导入作品」、菜单「导入作品」/`file.import-folder` | macOS 弹原生多选对话框（「选择小说文本文件或文件夹」）；不出现 WorkEntryDialog；进入「核对来源」，会话标题为第一个文件名 |
| WE-99e | 对话中由 AI 发起建书 | 发送时弹原生「为作品选择独立的空目录」；`/api/novels` body 不含 `workEntryTarget` |
| WE-99f | 首屏「新建作品」 | 兜底书名链路不变；发送时弹原生选目录；body 不含 `workEntryTarget` |
| WE-100 | 离线、无 HTTP 监听 | 断网启动；`lsof -nP -iTCP -sTCP:LISTEN -p <pid>` 无应用监听端口；打开对话框完成一次识别后再查一次 |

## H. 审核修订 R1/R2 追加用例

| 编号 | 场景 | 期望 | 层 |
| --- | --- | --- | --- |
| WE-101 | 已登记作品目录（protectedRoots 不含作品）| `work`，渲染端显示「已在作品列表中」| U+B |
| WE-102 | 父目录含作品子目录 + 小说文件 | `novel`，样例不含作品子目录内文件 | U |
| WE-103 | 已登记作品内部目录（assets）| `protected` + inWork，文案「不能使用作品内部的文件夹。」| U+B |
| WE-104 | 向导确定 → ChatPanel 订阅 → resetConversation → 发送（真实链路）| body 带 `workEntryTarget`，requestId 与绑定一致 | B |
| WE-105 | 首屏「新建作品」/ 草稿切换恢复 / setPendingNovelTitle(null) 之后发送 | 不带 `workEntryTarget`；旧令牌被 revoke | B |
| WE-106 | create-work 失败，目录仍空 → 重试 | 复用同一目录，不弹原生对话框 | U |
| WE-107 | create-work 失败，目录已放入文件 → 重试 | 令牌作废；回退原生对话框且标题提示「原来选择的文件夹已失效」| U |
| WE-108 | 令牌绑定 req-a 后被 req-b 使用 | 返回 null | U |
| WE-109 | 向导取消 / 对话框关闭未确认 | revoke target / release entry；对已用、未知 id 静默 | U+B |
| WE-110 | novel 确认后关闭对话框 | entry 不被释放，导入可消费 | U |
| WE-111 | 已有可放弃导入时从对话框导入 | 关闭对话框 → 替换确认页；确认替换后以所选文件夹导入，标题为对话框值 | B |
| WE-112 | 替换页点「保留」/ 关闭导入框 / 之后侧栏「导入作品」→ 替换 | 不使用旧文件夹，走来源选择框 | B |
| WE-113 | 已开始保存的导入存在时从对话框导入 | 重新打开原向导，提示所选文件夹未使用；entry 被 drop | B |
| WE-114 | schema：choose 同时带 entry 与 append | 拒绝 | U |
| WE-115 | IPC 前置：非受信 sender / 关闭中 / 会话未就绪 | 拒绝 | U（源码级）|
| WE-116 | 打开作品：proof 身份与 entry 不一致 | 「所选文件夹已变化」| U |
| WE-117 | 默认模型存在但被停用 | 起名按钮禁用 | B |
| WE-118 | 起名中关闭对话框 / 更换文件夹 / 再次起名 | 旧请求 abort，迟到结果不写入 | B |
| WE-119 | 深度/数量上限且无小说文件 | `other` + limited，文案「文件夹层级过深或内容过多…」| U+B |
| WE-120 | truncated 时 novel 计数 | 文案「至少 n 个」| B |
| WE-121 | 名称为空时 work 状态 | 主按钮禁用（work 通常自动填名）| U+B |
| WE-122 | 打开作品后 | 侧栏切到作品视图、展开并聚焦该作品分组；不额外打开 Tab | B+E |
| WE-123 | ChatPanel 不可发送（canSend=false / composing）时首屏卡片 | 不打开对话框；wizardRequest 到达而无法打开向导 → revoke + toast | B |
| WE-124 | 路由静态校验 | migration-map 行完整（path/methods/testIds/status），routes.generated 一致 | U |

## I. 用例审核追加（`docs/625-unified-work-entry-test-cases-review.md`）

| 编号 | 场景 | 期望 | 层 |
| --- | --- | --- | --- |
| WE-46b | context 含 folderName、files、excerpt、preset | 四项都在资料块内（资料块声明不是指令）；空文件夹请求不带 excerpt 与 files；files >12 项或单项 >200 字被拒 | U |
| WE-46c | 生成调用参数 | `generateText` 不带 `maxOutputTokens`；`abortSignal` 为 handler 收到的 `request.signal` | U |
| WE-54b | 标题超长 | 截断到 20 字 | U |
| WE-67b | 题材卡进入后快速起名 | 请求 body `context.preset` 为「题材：<名称>」 | B |
| WE-92b | 聚焦 AI 图标按 ↩、空格 | 各触发一次快速起名 | B |
| WE-92c | ↓ 打开菜单 → ↑/↓ → Esc | 焦点在「快速起名」「按要求起名」循环；Esc 后菜单隐藏、焦点回图标、`aria-expanded="false"`、对话框不关 | B |
| WE-92d | 浮窗内 Esc / 取消 | 浮窗关闭，焦点回图标，对话框仍开 | B |
| WE-92e | 读屏属性 | 起名中 `aria-label="正在起名"`；识别文案 `role="status"`；`aria-labelledby` 指向随模式变化的标题 | B |
| WE-92f | 浮窗内中文输入法组字时按 ⌘↩ / ↩ | 组字期间不提交；↩ 只换行 | E（CDP `Input.imeSetComposition`） |
| WE-92g | Tab 循环与焦点归还 | 焦点只在对话框内循环；关闭后回到触发入口（侧栏按钮、首屏卡、菜单项各一次） | B |
| WE-105b | 草稿序列化 | 不含 `pendingNovelTarget` | U |
| WE-105c | 向导确定后退出应用，重开恢复草稿再发送 | 弹原生选目录，作品照常建成 | E |
| WE-106b | 失败后目录含本 requestId 的 creating 清单 | 令牌保留，重试返回同一路径 | U |
| WE-106c | 失败后目录含其他 requestId 清单 / 不可读 / dev-ino 变化 | 令牌作废 | U |
| WE-106d | 发送中取消或服务超时 → 重试 | 复用同一目录，不调用 `showOpenDialog` | U |
| WE-106e | `create-work` 进行中收到 revoke | 本次建书照常完成；之后 `useTarget` 返回 null | U |
| WE-107b | 确认空文件夹后在 Finder 放入文件 → 发送 | 先显示「创建作品需要空目录…」，草稿保留；再次发送弹「原来选择的文件夹已失效…」，另选目录完成建书 | E |
| WE-112b | 替换页 `abandonNovelImport` 返回 false | `pendingEntryImport` 清空并 drop；之后侧栏「导入作品」→ 替换 → 来源选择框 | B |
| WE-112c | 替换页停留超 30 分钟后点「替换」 | 「文件夹选择已失效，请重新选择。」，不导入，无英文原文 | U+B |
| WE-112d | 替换并消费后再走普通导入 → 替换 | 打开来源选择框 | B |
| WE-115b | 同一 owner 连续两次 choose | 只调用一次 `showOpenDialog`，返回同一结果 | U |
| WE-115c | 原生对话框打开期间窗口关闭或会话更换 | 返回后抛错，不写入 entry | U |
| WE-115d | `migrationHandoff.pending`、`workLease.pending`、`businessGate.closed` | choose/confirm 拒绝 | U（源码级） |
| WE-115e | 快速双击主按钮（work、novel 各一次） | confirm IPC 只发一次 | B |
| WE-115f | confirming 期间点「更换」或按 Esc | 「更换」不可用；Esc 关闭后迟到结果不再打开向导或导入 | B |
| WE-115g | 向导挂起令牌期间关窗（macOS）再开新窗口 | 旧 owner entry/target 撤销；新窗口发送弹原生选目录 | E |
| WE-116b | 同一文件夹换成另一部作品 | confirm 报已变化 | U |
| WE-116c | novel 的 grant 复核失败 | 报已变化 | U |
| WE-125 | Windows：WE-93、WE-96、WE-99d | 状态「待验收（无目标机）」，不用 macOS 结果冲抵 | E-Windows |
| WE-126 | Windows 路径 | `displayPath` 以 `C:\Users\<名>` 替换为 `~`；protectedRoots/workRoots 比较不区分大小写 | U |

## J. 批准条款 → 用例

| 批准条款（implementation-boundaries USER-2026-12-09-UNIFIED-WORK-ENTRY） | 用例 |
| --- | --- |
| ① 四类入口先弹对话框 | WE-65–68、WE-99a、WE-99b、WE-123 |
| ① 对话框结构（名称 + 文件夹「打开」/「更换」+ 取消/主按钮） | WE-70、WE-82、WE-90、WE-91b |
| ② 空文件夹：无标签说明，创作向导，首条消息不再选目录 | WE-01、WE-71、WE-72、WE-93、WE-104、WE-106–107b |
| ② 玄印作品：标题按钮「打开作品」，空名填书名，打开并侧栏定位 | WE-03–07、WE-56–57、WE-73–75、WE-94–95、WE-101、WE-122 |
| ② 小说文件：标题按钮「导入作品」，自动书名，进入导入向导 | WE-08–12、WE-58–60、WE-76–78、WE-96、WE-111–113 |
| ② 其他内容不可用 | WE-13–18、WE-79、WE-97、WE-103、WE-119 |
| ③ AI 起名：点击=快速起名，悬停菜单，按要求浮窗，打开作品时隐藏 | WE-46–55、WE-83–89、WE-92b–92f、WE-98、WE-98b、WE-117–118 |
| 未答问题 1：保存位置维持现状 | WE-96（保存步骤不变，见导入向导回归） |
| 未答问题 2：EPUB/MOBI 识别但暂不支持 | WE-11、WE-12、WE-76、WE-79、WE-97 |
| 未答问题 3：书名自动填写规则 | WE-56–60 |
| 保持原流程：侧栏导入、⌘O、菜单导入、AI 建书、首屏新建作品 | WE-69、WE-99c–99f |
| 离线、无 HTTP 监听 | WE-100 |
| 平台差异 | WE-43a/b、WE-125、WE-126 |
