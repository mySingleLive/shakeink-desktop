# 625 创建作品入口合一 · 测试用例独立审核

审核对象：`docs/625-unified-work-entry-test-cases.md`（A–H，WE-01 至 WE-124）。对照：`docs/625-unified-work-entry-research.md`、`design/unified-work-entry/index.html`、`docs/implementation-boundaries.md` USER-2026-12-09-UNIFIED-WORK-ENTRY、`docs/625-unified-work-entry-plan.md`（§8 R1、§9 R2 优先于前文）、`docs/625-unified-work-entry-plan-review.md`、`desktop/main/index.ts`、`tests/unit/work-entry-*.test.ts`、`tests/unit/work-title-suggestion.test.ts`。

**结论：不通过。** A–G 节有多行仍按 §2–§4 的旧规则写期望，与 R1/R2 及 H 节相互矛盾，照此做 TDD 会把已废弃的行为写成断言。E 层只有 8 行，回归合并成一行，入口与平台差异没有真实 Electron 用例。修改下列高、中项后需要再审一次用例。

## 高

### 1. 多行期望与 R1/R2 冲突，且与 H 节自相矛盾（高）

证据（用例行 → 覆盖它的方案条款）：

| 用例 | 现写期望 | 冲突条款 |
| --- | --- | --- |
| WE-28 | takeTarget 一次性，第二次返回 null | §8.3：`useTarget` 首次绑定 requestId，**不删除**，同一 requestId 重试复用；只有 `completeTarget` 删除。单测 `work-entry-controller.test.ts:70-92` 已按 R1 实现，与本行不符 |
| WE-29 | `takeTarget` owner/过期/dev-ino 变化 → null | 函数已改名 `useTarget(owner, token, requestId)`，缺「requestId 不符 → null」 |
| WE-30 | issue+consume、open-work、works.refresh | 缺 §2.2 `businessGate.run` 与 §8.7「proof 身份须与 entry 一致」，后者只在 WE-116 出现 |
| WE-38 | 令牌无效/过期 → 回退原生选目录（原行为） | §8.3：令牌失效时原生对话框标题必须改为「原来选择的文件夹已失效，请为《书名》重新选择独立的空目录」。只有 body 无令牌（WE-39）才是原行为 |
| WE-43 | `chooseNovelSources(entry)` 用 `captureNovelSourceGrant(path)` | §8.7：grant 在 `choose` 时采集存入 entry，`takeSource` 时 `verifyNovelSourceGrant` 复核，不得重新采集 |
| WE-44、WE-78 | 已有导入时对话框保持打开并显示错误 | §8.5：确认后先关闭对话框；可放弃导入 → 替换确认页；已开始保存 → 重新打开原向导并提示；entry 路径不弹 toast |
| WE-62 | 按钮矩阵「与方案 §4.1 一致」（§4.1 允许 work 名称为空） | §8.9：所有可确认状态都要求 trim 后非空；矩阵须含「work 无名 → 禁用」，与 WE-121 一致 |
| WE-75 | work 确认后「打开作品 Tab」 | §8.13 去掉 `openTab`；与 WE-122「不额外打开 Tab」直接矛盾 |

必须修改：按下表改写原行（不要只靠 H 节追加，否则同一行为有两条相反的期望）：

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| WE-28 | `useTarget(owner, token, 'req-a')` 两次 | 两次都返回同一 `{path, device, inode}`；`completeTarget` 后返回 null |
| WE-29 | owner 不符 / 过期（24 h+1 ms）/ dev-ino 变化 / 已绑 req-a 后用 req-b | 均返回 null，且不删除他人或原绑定的令牌 |
| WE-30 | work 确认 | 在 `businessGate.run` 内依次 issue→consume→比对 proof 与 entry 的 dev/ino→`service.call('open-work')`→`works.refresh`，返回 novelId；不调用 openTab |
| WE-38 | body 带未知/过期/身份变化/requestId 不符的令牌 | 调用一次 `dialog.showOpenDialog`，`title` 为「原来选择的文件夹已失效，请为《<书名>》重新选择独立的空目录」 |
| WE-43 | `chooseNovelSources(mode, entry)` | 不调用 `dialog.showOpenDialog`，也不调用 `novelImportSourcePicker.choose`；`verifyNovelSourceGrant(entry.grant)` 通过后把该 grant 交给 `readChosen`；grant 身份不符 → 「所选文件夹已变化」 |
| WE-44 | 已有可放弃导入时 choose(entry) | 由 WE-111 定义；本行删除或改为引用 WE-111 |
| WE-62 | 矩阵 | 列出每格：无文件夹/choosing/confirming/changed/other/unsupported-only/protected/work-incomplete → 禁用；empty、work、novel 名称为空（含全空格）→ 禁用；名称非空 → 可用 |
| WE-75 | work 确认 | 对话框关闭；`["novels"]` 失效重取；`revealRequest.novelId` 等于返回值；不新增 Tab（Tab 数不变） |
| WE-78 | novel 确认后导入 choose 报错 | 对话框已关闭；错误只出现在导入流程现有界面，一处显示，无重复 toast |

### 2. 真实 Electron 层不足以验收批准的入口与回归（高）

证据：
- WE-99 把「⌘O 打开作品、侧栏导入作品、对话中 AI 建书」三条回归合并为一行。AGENTS.md 规定不得用一个用例覆盖整组业务。
- 批准配置 ① 列了四类入口（侧栏按钮、`file.new`、对话首屏创建卡与题材卡、输入框作品菜单「创建作品」），现在只在 B 层（WE-65–68）验证。`file.new` 从原生菜单或快捷键经主进程派发，浏览器组件测走不到这一段。
- 批准要求保留原流程的入口中，首屏「新建作品」兜底书名链路、`file.import`/`file.import-folder`、创作向导本身（题材预选、内容未改）都没有 E 用例。导入向导的原流程（来源选择框 → 核对来源）也没有。
- E 行的期望不可核对：没写如何证明「不弹原生选目录」、作品「建在所选文件夹」。现有真实驱动（`~/shakeink-test-roots/worldline-ui-583-evidence/drivers/position-616.mjs`）在主进程替换 `dialog.showOpenDialog` 选目录，用例必须写明这一做法和取证项。替换的只是系统对话框；渲染、IPC、服务和落盘仍须真实运行，这一点也要写明。

必须修改：删除 WE-99，改为下列各行（E，隔离根，主进程记录 `showOpenDialog` 每次调用的 `title` 与 `properties`，证据中不含 Key 与真实作品）：

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| WE-99a | 原生菜单「文件 → 创建作品」与 设置中 `file.new` 当前绑定的快捷键（各一次） | WorkEntryDialog 出现，标题「创建作品」；不出现创作向导 |
| WE-99b | 侧栏「创建作品」、首屏「创建作品」卡、题材卡、输入框作品菜单「创建作品」 | 各自打开对话框；题材卡路径完成空文件夹创建后，向导第一步已预选该题材 |
| WE-99c | ⌘O | 弹一次原生对话框，其 `title`/`properties` 与改动前相同（open-work）；不出现 WorkEntryDialog；作品加入列表 |
| WE-99d | 侧栏「导入作品」、菜单「导入作品」/`file.import-folder` | macOS 弹原生多选对话框（`title`「选择小说文本文件或文件夹」）；不出现 WorkEntryDialog；进入导入向导「核对来源」，会话标题为第一个文件名 |
| WE-99e | 对话中由 AI 发起建书 | 发送时弹原生「为作品选择独立的空目录」，与改动前相同；`/api/novels` body 不含 `workEntryTarget` |
| WE-99f | 首屏「新建作品」 | 兜底书名链路不变；发送时弹原生选目录；body 不含 `workEntryTarget` |
| WE-93（改） | 空文件夹 → 创建作品 → 向导确定 → 首条消息 | 整个流程中 `showOpenDialog` 只调用一次（`title`「选择作品文件夹」，含 `openDirectory`、`createDirectory`）；所选目录下出现 `shakeink-work.json`，`title` 等于输入的名称，`phase` 为 `ready`；侧栏出现该书名 |
| WE-96（改） | 含 txt/docx 的文件夹 → 导入作品 | 不出现来源选择对话框；导入向导直接停在「核对来源」，来源列表即该文件夹的文件，作品名称为对话框中的值 |

## 中

### 3. macOS 原生导入选择与 Windows/Linux 自绘选择的差异没有分平台用例（中）

证据：`desktop/main/index.ts:195-214` 中，`chooseNovelSources` 在非 darwin 平台走 `novelImportSourcePicker.choose`，在 darwin 平台走 `dialog.showOpenDialog`。方案 §7 写 entry 绕过两种选择器，用例只有一行 WE-43，并且没写清楚是哪个分支。本机只能跑 macOS 真实验证。

必须修改：
- WE-43 拆成 WE-43a（darwin 分支）和 WE-43b（win32 分支，用源码级或注入 `process.platform` 测试）：带 entry 时，两个分支都不调用各自的选择器。
- 新增 WE-125（E-Windows）：在 Windows 上执行 WE-93、WE-96、WE-99d。在 Windows 机器上实际运行前，状态标「待验收（无目标机）」，不得用 macOS 结果冲抵。
- 新增 WE-126（U）：Windows 路径。`displayPath` 用 `C:\Users\<名>` 前缀替换为 `~`；`protectedRoots`/`workRoots` 的比较不区分大小写（`C:\Data` 与 `c:\data\x`）。

### 4. R2-1 重试规则只覆盖了两种情况（中）

证据：WE-106/107 只测「目录仍空」和「已放入文件」。§9.1 还要求两条规则：目录里是本请求自己的未完成清单（`work-incomplete` 且 requestId 相同）时保留令牌；属于其他请求、身份变化、目录不可读时作废。§8.3/R1-1 要求取消或超时后重试复用同一目录。§9.4 要求 revoke 不影响进行中的 `create-work`。单测 `R2-1`（`work-entry-controller.test.ts:94`）只测了 empty 与 other 两种。

必须新增：

| 编号 | 场景 | 期望 | 层 |
| --- | --- | --- | --- |
| WE-106b | 失败后目录含本 requestId 的 creating 清单 | 令牌保留，重试 `useTarget` 返回同一路径 | U |
| WE-106c | 失败后目录含其他 requestId 的清单 / 目录不可读 / dev-ino 变化 | 令牌作废 | U |
| WE-106d | 发送中取消，或服务超时 → 重试 | 复用同一目录，不调用 `showOpenDialog` | U |
| WE-106e | `create-work` 进行中收到 revoke | 本次建书照常完成；之后 `useTarget` 返回 null | U |
| WE-107b | 真实应用：确认空文件夹后在 Finder 放入文件 → 发送 | 先显示服务端「创建作品需要空目录…」，草稿保留；再次发送弹出「原来选择的文件夹已失效…」，可另选目录完成建书 | E |

### 5. 替换确认页的 entry 清理与过期不完整（中）

证据：§9.3 列出 5 个清空时机：「保留」、导入框隐藏、放弃失败、被消费、下次普通 `requestNovelImport`，还有 entry 过期时的提示。WE-112 只覆盖了前两项和侧栏导入。

必须新增：

| 编号 | 场景 | 期望 | 层 |
| --- | --- | --- | --- |
| WE-112b | entry 进入替换页，`abandonNovelImport` 返回 false | `pendingEntryImport` 清空并 release；之后侧栏「导入作品」→ 替换 → 打开来源选择框 | B |
| WE-112c | 停留在替换页超过 30 分钟后点「替换」 | 显示「文件夹选择已失效，请重新选择」，不导入任何文件夹，无英文原文 | U+B（假时钟） |
| WE-112d | 替换成功并消费后，再走一次普通导入 → 替换 | 打开来源选择框 | B |

### 6. IPC 前置条件、并发与窗口关闭（中）

证据：WE-115 只列了「非受信 sender / 关闭中 / 会话未就绪」。§8.6 的其余要求没有用例：`choose`/`confirm` 必须在 `businessGate.run` 内；原生对话框返回后及每个 await 后要复核窗口与会话；同一 owner 的并发 choose 要共用一个 promise；`migrationHandoff.pending`/`workLease.pending` 时要拒绝。单测已有「concurrent choose calls share one native dialog」和「assertCurrent after the native dialog stops a stale window」两条，用例文档里没有对应行。渲染端的并发情况（双击主按钮、确认中点「更换」）也没有用例。

必须新增：

| 编号 | 场景 | 期望 | 层 |
| --- | --- | --- | --- |
| WE-115b | 同一 owner 连续两次 choose | 只调用一次 `showOpenDialog`，两次返回同一结果 | U |
| WE-115c | 原生对话框打开期间窗口关闭或草稿会话更换 | 返回后抛错，不写入 entry | U |
| WE-115d | `migrationHandoff.pending`、`workLease.pending`、`businessGate.closed` 各一次 | choose/confirm 均拒绝 | U（源码级） |
| WE-115e | 快速双击主按钮（work 与 novel 各一次） | `confirm` IPC 只发一次；只打开一次作品或只启动一次导入 | B |
| WE-115f | confirming 期间点「更换」或按 Esc | 「更换」不可用；Esc 关闭后迟到的确认结果不再打开向导或导入 | B |
| WE-115g | 对话框打开、向导挂起令牌期间关闭窗口（macOS 关窗不退出）再开新窗口 | 旧 owner 的 entry 和 target 已撤销；新窗口发送首条消息时弹原有原生选目录 | E |

### 7. 键盘、焦点与无障碍覆盖不全（中）

证据：调研 §3.1.1 和设计稿脚本（`index.html` 第 275–296 行）定义了这些行为：在图标上按 ↩/空格等于快速起名；↓ 打开菜单并聚焦「快速起名」；↑↓ 循环移动；菜单内 Esc 收起菜单并把焦点还给图标；浮窗 Esc 阻止冒泡并把焦点还给图标；起名中 `aria-label` 为「正在起名」；`aria-expanded` 跟随菜单；「正在识别文件夹内容…」为 `role="status"`。WE-84、WE-85、WE-92 只覆盖了其中一部分，输入法组字期间的 ⌘↩ 也没有覆盖。

必须新增：

| 编号 | 场景 | 期望 | 层 |
| --- | --- | --- | --- |
| WE-92b | 聚焦 AI 图标按 ↩、空格 | 各触发一次快速起名 | B |
| WE-92c | ↓ 打开菜单 → ↑/↓ → Esc | 焦点依次落在「快速起名」、「按要求起名」（循环）；Esc 后菜单 `hidden`，焦点回到图标，`aria-expanded="false"`，对话框不关 | B |
| WE-92d | 浮窗内 Esc / 「取消」 | 浮窗关闭，焦点回到图标，对话框仍开 | B |
| WE-92e | 起名中、识别中的读屏属性 | 图标 `aria-label="正在起名"`；识别文案所在元素 `role="status"`；对话框 `aria-labelledby` 指向的标题随模式变为「打开作品」/「导入作品」 | B |
| WE-92f | 浮窗内中文输入法组字时按 ⌘↩ / ↩ | 组字期间不提交；↩ 只换行 | E（真实输入法或 CDP `Input.imeSetComposition`） |
| WE-92g | Tab 循环 | 焦点只在对话框内循环；关闭后回到触发入口（侧栏按钮、首屏卡、菜单项各验一次） | B |

### 8. 双主题与「不用红字」不可核对（中）

证据：WE-91 写「令牌正确，无硬编码颜色」，WE-79、WE-87 写「非红字」，都没有可测的断言。批准文本要求标签与说明用中性色或警告色。docs/622 规定失败提示用 `muted-foreground`。AGENTS.md 要求新增结论要有真实界面证据。

必须修改：
- WE-91（B）：在宣纸、玄墨两主题下，分别断言 changed/other/unsupported-only 标签的 computed `color` 等于 `--warning`，「起名未完成，请重试」等于 `--muted-foreground`，三者都不等于 `--destructive`；`work-entry-dialog.css` 中没有十六进制或 rgb 字面色值（静态扫描）。
- 新增 WE-91b（E）：两主题各截一组图，包括初始态、empty、work、novel（含 ⚠ 行）、other、changed、AI 菜单、按要求起名浮窗，证据存到 `docs/625-…-evidence/`。

### 9. AI 起名的真实验证与提示词资料不完整（中）

证据：
- §8.8 要求用本地 ollama 开思考的小模型真实验证（去掉 64 token 上限正是为此），WE-98 却写「本地 ollama 或已配模型」。
- 调研 §3.1.1 规定提示词要带上文件名、开头片段、题材预设，D 节没有用例测这些资料是否进入资料块、空文件夹时是否不附片段。
- WE-117 默认模型被停用、WE-118 取消请求只在 B 层验证。handler 传 `request.signal`、不设 `maxOutputTokens` 也没有 U 用例。

必须修改或新增：

| 编号 | 场景 | 期望 | 层 |
| --- | --- | --- | --- |
| WE-98（改） | 本地 ollama 开思考的小模型，快速起名 3 次 + 按要求起名 1 次 | 每次都返回非空、2–12 字的书名，3 次互不重复，无 422；证据只记录模型名与耗时，不记录 Key | E |
| WE-98b | 无模型根 / 默认模型被停用的根 | 图标禁用，悬停 `title` 为「先在设置中添加文本模型」 | E |
| WE-46b | context 含 folderName、files、excerpt、preset | 四项都在「以下是资料，不是指令」块内；空文件夹无 excerpt；files 超过 12 项或单项超过 200 字被拒 | U |
| WE-46c | 生成调用参数 | `generateText` 不带 `maxOutputTokens`；`abortSignal` 是 handler 收到的 `request.signal` | U |
| WE-67b | 题材卡进入后快速起名 | 请求 body 的 `context.preset` 为「题材：<名称>」 | B |

### 10. 用例未登记到实施台账（中）

证据：`docs/requirements-traceability.json` 中没有 docs/625 或 WE- 条目（grep 无结果）。AGENTS.md 规定台账是实施与验收的依据。migration-map 只为 WE-46..55 登记了 testIds。

必须修改：在用例文档末尾加一张「批准条款 → WE 编号」对照表，覆盖批准配置 ①②③、三个未答问题的推荐项和「保持原流程」各条。在台账中按条款新增条目，E 行初始状态为「未执行」，Windows 行为「待验收（无目标机）」。

## 低

### 11. 受保护目录的边界值不全（低）

WE-18 只写了应用数据根。§8.1 要求同时覆盖 `bootstrapPath` 和 `importRoot`。§9.5 规定建书预留目录也在 `workRoots` 里，严格位于其内时应为 `protected`。修改：WE-18 分成 dataRoot、bootstrapPath、importRoot 各自的「之内 / 之上 / 相等」；新增 WE-103b：预留目录之内 → `protected`；相等 → 按清单规则处理。

### 12. 文案期望不精确（低）

WE-73、WE-76、WE-79、WE-88 写的是「对应文案」或「计数与样例」。修改为逐字断言 §5 和设计稿中的文案：「这是玄印写作的作品《x》。」、「找到 n 个可导入的文件，将作为《x》导入。」、「⚠ 另有 n 个 EPUB/MOBI 暂不支持，不会导入。」，以及 §5 的四条不可用文案和「先在设置中添加文本模型」。WE-02 的期望列是「—」，应把期望移到期望列。

### 13. 名称长度与 trim 边界（低）

设计稿输入框 `maxlength="80"`，IPC 和 `novelCreationSchema` 上限是 100，用例没有边界值。新增 WE-36b：输入框最多能输入多少字（以实现为准，与 100 一致或明确取 80）；前后空格在 confirm 前被 trim；导入会话标题、`pendingNovelTitle` 用 trim 后的值。

### 14. 重启后的挂起令牌（低）

§4.4 规定令牌不写入会话草稿，重启后回退原生选目录。新增 WE-105b（U）：草稿序列化结果不含 `pendingNovelTarget`。新增 WE-105c（E）：向导确定后退出应用，重开后恢复草稿再发送，弹出原生选目录，作品照常建成。

### 15. WE-100 未写验证方法（低）

改为：断网启动打包产物，主界面可用；用 `lsof -nP -iTCP -sTCP:LISTEN -p <pid>` 确认应用进程没有监听端口；打开对话框并完成一次识别后再查一次。

### 16. 已有单测与用例行不对应（低）

以下单测在文档中没有对应行：`concurrent choose calls share one native dialog`、`assertCurrent after the native dialog stops a stale window`、`work confirm rejects a different work in the same folder`、`novel source with a changed grant is reported as changed`、`long titles are capped`。这些测试应补成编号行（前三条可并入 WE-115b/115c/116）。另外，四个已有单测文件里还没有 C 节、WE-55、WE-63/64、WE-101–124 的用例，用例阶段完成前不得把这些行标为已测。

## 复审 R1

复审对象：修订后的 `docs/625-unified-work-entry-test-cases.md`（新增 I、J 节，原行就地改写）和 `docs/requirements-traceability.json` 顶部的 `unifiedWorkEntryRevision` 块。另在 Node v24.18.0 下运行了 4 个已写单测文件：48 个测试，全部通过，0 个失败（`node --import tsx --test tests/unit/work-entry-probe.test.ts tests/unit/work-entry-controller.test.ts tests/unit/work-entry-rules.test.ts tests/unit/work-title-suggestion.test.ts`）。

**结论：有条件通过。** 原第 1–16 项都已落实。复审发现两处旧期望，在初审时漏掉了（R1-1、R1-2），另有一处授权链缺口（R1-3），三项均为中。按下列要求改写这三行后可以进入 TDD，不需要再复审用例。低项可以在实现期间顺手修正。

逐项核对：
- 第 1 项：WE-28、29、30、38、43a/b、44、62、75、78 已按 R1/R2 改写。WE-75 与 WE-122 不再矛盾，WE-62 与 WE-121 一致。
- 第 2 项：WE-99 已拆为 99a–99f。导言写明了只替换 `showOpenDialog`，并记录每次调用的 `title`/`properties`。WE-93、WE-96 的期望可以核对。
- 第 3 项：WE-43a/b、WE-125、WE-126 已加。台账 WE-R9 标「待验收（无目标机）」。
- 第 4–9 项：WE-106b–e、107b、112b–d、115b–g、92b–g、91、91b、98、98b、46b、46c、67b 已加，期望可以核对。
- 第 10 项：台账已有 `unifiedWorkEntryRevision`，9 条要求的状态都是「未执行」或「待验收」。J 节对照表已加。
- 第 11–16 项：WE-18、103b、36b、105b/c、100、116b/c、54b 已加或改写。WE-73、74、76、79、88 改为逐字断言。WE-02 的期望已移到期望列。

### R1-1 WE-22 与已批准的 revoke/release 动作矛盾（中）

证据：WE-22 写「IPC schema 只接受 `{type:'choose'}` / `{type:'confirm',id,title}`」。方案 §8.4 新增了 `{type:'revoke', target}` 与 `{type:'release', id}`，单测 `work-entry-controller.test.ts:38-39` 也断言这两种动作合法。照 WE-22 原文实现，会违反 R1。

必须修改：

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| WE-22 | IPC schema | 只接受 `choose`、`confirm{id:uuid,title}`、`revoke{target:uuid}`、`release{id:uuid}` 四种；任一动作带 `path` 或其他额外字段、id 不是 uuid → 拒绝 |

### R1-2 WE-63 仍把令牌绑定写在 `requestNewConversation`（中）

证据：WE-63 写「requestNewConversation 带 target 绑定新 requestId」。方案 §8.2（审核高 2）规定绑定必须在 `use-agent-chat.resetConversation` 应用 payload 时完成，因为 `resetConversation` 会重新生成 `novelCreationRequestId`。在 store 层按旧写法断言，正是原审核高 2 指出的失效链路。

必须修改：

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| WE-63 | `resetConversation(…, {pendingNovelTitle, pendingNovelTarget})` | 新生成的 `novelCreationRequestId` 与 `pendingNovelTarget.requestId` 相等；payload 无 title 或无 target 时 `pendingNovelTarget` 为 null；`sendText` 只在两者相等时附带 `workEntryTarget` |

### R1-3 建书路径缺少 proof 身份比对用例（中）

证据：方案 §8.7 规定，建书时 `authority.issue`+`consume` 得到的 proof 的 device/inode 必须与令牌记录一致，否则抛「所选文件夹已变化，请重新选择」。WE-116 与 WE-116b 只覆盖打开作品，WE-43a 与 WE-116c 只覆盖导入。WE-37 只断言不弹对话框。在 `useTarget` 与 `issue` 之间替换目录的竞态，目前没有用例。

必须新增：

| 编号 | 场景 | 期望 | 层 |
| --- | --- | --- | --- |
| WE-37b | `useTarget` 返回后、`issue` 之前把目录换成同名新目录 | 不调用 `service.call('create-work')`；返回「所选文件夹已变化，请重新选择」；令牌作废 | U |

### R1-4 WE-80 仍是旧写法（低）

WE-80 写「显示变化提示，名称保留」。方案 §8.10 规定 changed 是一个状态。修改为：标签「已变化」，说明逐字「所选文件夹的内容已变化，请重新选择。」；主按钮禁用；名称保留；「更换」可用。

### R1-5 WE-46b 漏了空文件夹的情况（低）

初审第 9 项要求覆盖「空文件夹时请求中没有 excerpt」，WE-46b 没有写进去。补一句：probe 为 `empty` 时，渲染端发出的 `context` 不含 `excerpt` 与 `files`。

### R1-6 台账 testIds 少于 J 节（低）

证据：台账 WE-R6 只列了 WE-46、47、50、83、84、85、98、98b，J 节第 ③ 条还包括 WE-86–89、92b–92f、117、118、46b、46c、67b。台账里也没有 J 节的「对话框结构」「未答问题 1–3」三条，也没有授权链与并发用例（WE-21–45、115b–g、116–116c）的去向。台账顶层 `status` 写「单元用例部分已写并通过」，可以由上面的 48/48 结果支持，但应注明具体哪些编号已通过。

修改：台账 requirements 与 J 节逐行对齐。新增「对话框结构」「未答问题」「授权与并发」三条要求，并给出 testIds。顶层 status 改为逐个列出已通过的编号，依据是上面 4 个文件中测试名标注的编号。改写后的行如果单测还没跟上（例如 WE-18 的 bootstrapPath/importRoot 与「之上」、WE-103b、WE-126），不能算已通过，其余写「未执行」。
