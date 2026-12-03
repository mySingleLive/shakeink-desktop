# 616 测试用例独立审核

审核对象：`docs/616-creation-position-freeform-test-cases.md`、`tests/unit/creation-position-freeform.test.ts`、`tests/integration/creation-position-freeform.test.ts`、`tests/browser/chat-empty-state.test.ts` 新增的 CES-05p / CES-05q。依据：方案第 2 版 `docs/616-creation-position-freeform-plan.md`，第 1 版审核 `docs/616-creation-position-freeform-plan-review.md`，以及当前源码。

已核实、无问题的部分：

- 集成测试使用的现有 API 都存在，签名一致：`new Workspaces(root, migrations)`、`create(DirectoryProof, input)`（`desktop/service/workspaces.ts:264`）、`run(id, fn)`、`DirectoryAuthority.issue/consume`（与 `tests/integration/workspaces.test.ts:13` 相同写法）、`requestHash`（`content-commit.ts:53`）、`upsertTheme(novelId, input, { source: "author", userId, expectedVersion })`（`theme.ts:18,40`）。作者 id `"local-author"` 等于 `LOCAL_AUTHOR_ID`（`desktop/service/context.ts:4`），满足 `theme.ts:45` 的归属检查。`buildNovelSections(...).theme` 是字符串（`context.ts:323,389`）。同一目录、同一 requestId、同一指纹的重试会走 `workspaces.ts:282-293` 返回原记录，CPF-I02 成立。
- 期望值与方案规则一致：pending 顺序 channel→length→genre→tags；标签按 sub→bg→style→flow（CPF-01 的 `xianxia` 以及 CPF-03、CPF-I01 的行序都与旧解析器 `position.ts:104` 的组序相同）；CPF-04 中 `30万字`→长篇、`29万字`→中篇、`5万字`→短篇、`一万字`→微型、`20-40万字`→null、`短篇（100万字）`→null、`100`→null 都符合 §4.1 的边界和规则；CPF-I03 第三次写入时 length 已不在待确认中，按 §4.3「确实待确认」应忽略 AI 值，测试期望 `中篇`，正确。
- CES-05p 的夹具链路可行：`f.patch({draft})` 写入 store；`ai.send` → `handleSend` 读取 `useChatStore.getState().draft`（`ChatPanel.tsx:1330`）→ `sendText`；点击「科幻」并确定后 `pendingNovelPosition` 非空，所以 `fromWizard=true`；夹具 `/api/novels` POST 和 `/api/chat` POST 都已声明，`posts()` 记录请求体。期望的 position（全频→不限、随便写→""、赛博修仙照存、段外 `・篇幅：短篇` 被忽略、三项 pending）与 §4.1 一致。
- 现有 471 个向导模板的首个非空行都不像字段行（用 tsx 按方案字段正则统计），所以「bullet 可选」不会把模板正文吞进定位段。

## 发现

### 1. 【高】CES-05q 等待的 toast 在这个夹具里不会渲染

证据：夹具只挂载 `ChatPanel` 和 `CreateNovelDialog`（`chat-empty-state.test.ts` 内嵌 `App`），没有 `<Toaster/>`，也没有替换 `sonner`。仓库中 `Toaster` 只出现在 `src/app/providers.tsx` 和 `src/components/ui/sonner.tsx`，ChatPanel 不会自己挂载。`toast.error(...)` 因此不产生 DOM，`page.getByText(/消息最长 4000 字/).waitFor()` 会等到 30 s 超时。实现正确时这条测试也会失败。

修复：在夹具 `App` 中加入 `import {Toaster} from 'sonner'` 并渲染 `<Toaster/>`（`tests/browser/chapter-reader.test.ts:19` 和 `file-export.test.ts:21` 已这样做）；或者像 `desktop-modal-commands-review.test.ts:33-34` 那样把 `sonner` 替换为记录到数组的桩，再断言数组内容。改夹具后跑一次 `chat-empty-state` 全文件，确认已有用例不受影响。

### 2. 【高】未覆盖向导生成的「短篇」「中篇」定位行，方案的边界规则会把它们变成待确认

证据：`composePositionBlock`（`position.ts:79`）输出 `・篇幅：短篇（1-5 万字）`、`・篇幅：中篇（5-30 万字）`（`taxonomy.ts:26-31`）。按 §4.1 的字数映射（≤1 万微型、≤5 万短篇、≥30 万长篇）和「范围两端同类才采用」，`1-5 万字` 两端是微型和短篇，`5-30 万字` 两端是短篇和长篇，都属于跨类；括注与类别也不一致，按规则应返回 `null` 并记 pending。这样，作者完全没改的向导草稿只要选了短篇或中篇，就会产生 pending，违背 §4.1「无待确认项时输出与旧实现一致，`requestHash` 不变」和审核第 11 条。CPF-01 只测了「不限」和「长篇」；首页预设都是长篇（`presets.ts:13`），所以 CES 用例也覆盖不到。

修复：
- CPF-01 对四个篇幅各生成一份向导草稿（用 `composeWizardDraft`），断言结果与旧形状相同、无 `pending` 键、`requestHash` 不变。
- CPF-04 增加 `["微型（1 万字以内）","微型"]`、`["短篇（1-5 万字）","短篇"]`、`["中篇（5-30 万字）","中篇"]`、`["长篇（30 万字以上）","长篇"]`。
- 方案 §4.1 需补一条规则，例如「括注与 `WIZARD_LENGTH_META` 原文相同即视为与类别一致」，或者「范围按 META 的闭区间解释」，否则实现者无法同时满足 CPF-04 和这条用例。

### 3. 【中】没有测试证明对话系统提示带上了待确认段

证据：§4.4 要求 `buildChatSystemPrompt` 在有 pending 时追加「作者定位待确认」段，并且任务定向上下文（`contextOverride`，审核第 7 条）也要能看到。CPF-15 只测了新函数 `renderPositionPendingNotice` 的文案，CPF-I08 只测了非对话场景。`buildChatSystemPrompt`（`src/lib/ai/chat.ts:54`）是否调用它、`contextOverride` 分支是否也追加，都没有测试。现有 `tests/unit/conversation-chat-lifecycle.test.ts:69` 把它替换成了桩，也覆盖不到。

修复：在集成文件中加一条，用带 pending 的书分别调用 `buildChatSystemPrompt(novelId)` 和 `buildChatSystemPrompt(novelId, "standard", "", "任务上下文")`，断言两者都包含「作者定位待确认」和 `confirmPending`；再对无 pending 的书断言不包含。

### 4. 【中】没有测试证明 upsertTheme 工具接受并透传 `confirmPending`

证据：§4.4 最后一条要求工具参数加 `confirmPending`。当前工具 `inputSchema`（`src/lib/ai/tools.ts:664-674`）没有这个字段，`execute` 把 `data` 原样交给服务。所有集成用例都直接调用服务层 `upsertTheme`。如果工具 schema 漏加这个字段，zod 会剥掉未知字段，模型的确认永远不生效，而所有测试仍会通过。这正是审核第 4、5 条要解决的链路。

修复：加一条测试，经工具层（用 `tools.ts` 中构造工具集的导出函数，或直接取 `upsertTheme.execute`）提交 `confirmPending: ["length"]`，读回 Theme 的 `length` 和 `authorPosition.pending`；同时断言工具描述提到 `confirmPending`。

### 5. 【低】作者路径只测了直接调用，没有覆盖 staged-commit

证据：审核第 13 条要求覆盖「经 `staged-commit` 提交时 `pending` 的处理」（`src/lib/services/staged-commit.ts:129`）。CPF-I07 只直接调用 `upsertTheme(..., { source: "author" })`。如果 staged-commit 走的是同一个函数，风险较低，但测试文档应写明这一点。

修复：在 CPF-I07 中加一步经 staged-commit 只改简介的提交，断言 pending 不变；或者在测试文档中注明 staged-commit 调用的是同一个 `upsertTheme`，并给出源码行号。

### 6. 【低】旧数据和无定位旧书的行为没有回归用例

证据：§4.2「`savedPositionSchema` 增加可选 `pending`，旧数据照常读回」；§4.3「无作者定位的旧书照旧走 `positionError`」，并且不带 pending 的 `authorPosition` 仍要整体锁定。新文件没有直接覆盖这三点。`npm test` 全量回归里也只有导入路径会调用 `positionError`。

修复：加一条集成用例。对 `authorPosition` 不带 pending 的书，AI 写入不同的频道和篇幅后仍保留作者值。对 `authorPosition` 为 null 的书，AI 写入不适用的题材时仍返回「题材不适用于当前频道」。

### 7. 【低】CES-05p 在本轮生成结束前就退出，可能漏掉迟到的错误

证据：CES-05p 只等到 `/api/chat` POST 出现就结束。`scenario` 随后检查 `errors` 和 `unexpected`，然后卸载。这时流式响应和标题请求可能还在进行。CES-05c 会等 `!isGenerating` 且标题 POST 已发出（`chat-empty-state.test.ts` 中 CES-05c）。

修复：照 CES-05c 的写法，等待 `!isGenerating` 和标题 POST 都完成，再断言 `sent.map(path)` 为 `["/api/novels","/api/chat","/api/chat/conversations/fixture-sent-conversation/title"]`，并断言 `sent[1].body.novelId === "fixture-created-work"`。

### 8. 【低】有几处断言规定了方案没有写明的细节

- CPF-08 `篇幅：一百多万字`→长篇：§4.1 没有说明「多/余/几」的处理。§5 只写了「大概一百万字」。要么在方案中写明「数字后的多/余/左右等修饰词忽略」，要么把测试值改成 `一百万字`。
- CPF-14 `题材：赛博修仙（待确认）`：§4.4 只给出了篇幅的格式「篇幅：待确认（作者原文「…」）」。建议在方案中写明题材和频道的显示格式，或者把断言放宽为 `/题材：赛博修仙[^\n]*待确认/`。
- CPF-15 `题材（作者未填写）`，以及函数名 `renderPositionPendingNotice`、`renderTheme` 改为导出：方案没有写，属于 TDD 时新定的接口。在方案 §4.4 中补上名称和空 raw 的文案即可，不需要改测试。
- CPF-14 的 locked 用例断言无 pending 时不出现「待确认」，也就是说「除待确认项外」只在有 pending 时使用。方案原文「一行改为」没有区分两种情况，建议补写。

### 9. 【低】方案列出的部分解析规则没有用例

未覆盖的规则：字段别名 `子类`、分隔符 `/`、频道去括注（如 `男频（男性向）`）和单字 `男/女`、`raw` 超过 200 字时截断（只测了 tags 的 ≤200，没有测 channel/length/genre 的 raw 截断）、字段行顺序与组序不同时的标签顺序。对最后一项，方案也没有规定：旧解析器按组序输出，如果新实现改成按行序，`requestHash` 仍然确定，但与旧实现不同。

修复：在 CPF-06/09/10 中各补一行。在方案中写明标签按 sub→bg→style→flow 组序输出（与旧实现一致），并加一条「情节行写在题材子类行前面」的用例。

### 10. 【低】标题行冒号可省，非向导草稿可能被误判为带定位

证据：§4.1 的 `POSITION_HEADER = /^\s*(?:我的)?作品定位\s*[：:]?\s*(.*)$/` 能匹配「作品定位很重要，帮我想想」这类普通句子。`positionForCreation(text, false)` 改用同一正则后，这种非向导草稿会带上三项 pending 的定位并锁定作者定位，这是行为变化。CPF-12 只测了正向情况。

修复：加一条反例 `positionForCreation("作品定位很重要，帮我想想", false) === undefined`。如果方案希望冒号可省，至少要求标题行在去掉冒号后只剩标题或接字段内容；或者规定非向导分支必须有冒号。

### 11. 【低】长度预检的边界和常量没有测试

证据：§4.5 要求导出 `CHAT_MESSAGE_MAX = 4000`、chat schema 引用它，并按 `text.trim().length` 判断。CES-05q 只测了明显超长的情况。

修复：加一条单元断言，内容为 `CHAT_MESSAGE_MAX === 4000`，且 `chatRequestSchema` 拒绝 4001 字、接受 4000 字。可选再加一个首尾带空白、trim 后正好 4000 字的浏览器用例，断言照常建书。

### 12. 【低】测试文档有缺项

- 浏览器表格缺少「方案条目」列，其他两张表都有。CES-05q 对应 §4.5 和审核第 8 条。
- 文档没有写到 AGENTS.md 要求的台账：应注明在 `docs/requirements-traceability.json` 中登记的条目，以及真实目标验证的证据路径（隔离根、不含 Key）。
- 真实目标第 2 条「写入（或询问）」两种结果都算通过，可以接受。建议同时记录模型实际采用了哪一种，并按 §5 再加一条由代码直接归类的情况（如「大概一百万字」建书后 `length=长篇`、无 pending）。

## 结论

测试与方案总体一致，能编译所需的现有 API 都对得上，pending 顺序、标签组序和长度边界的期望值也与方案相符。必须先修改两条高级别问题：第 1 条 CES-05q 在当前夹具里无论实现是否正确都会超时；第 2 条遗漏了向导自身生成的「短篇/中篇」括注，按方案规则这些草稿会被误判为待确认，而现有测试发现不了。第 3、4 条是方案要求的对话提示和工具链路没有测试。

裁定：**修改后通过**。
