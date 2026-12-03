# 616 技术方案独立审核（第 1 版方案）

审核对象：`docs/616-creation-position-freeform-plan.md`。依据：当前源码（下列行号）、用 tsx 实跑 `positionFromDraft`。

已核实的现状：方案第 2 节表格全部属实（`频道：全频`、`题材：赛博修仙`、`篇幅：100万字` 报错，`情节：我自己写的情节` 通过，段外字段行报错）；另外实测 `风格：甜宠`（男频）和 `题材子类：科技修仙`（玄幻）也报错「不属于当前…候选」，方案 3.1 的「标签全部保留」能覆盖这两种情况。

桌面版建书链路：渲染进程 `fetch("/api/novels", POST)` 由主进程拦截（`desktop/main/index.ts:803-811`），先弹目录选择，再调 `service.call("create-work")` → `WorkspaceRegistry.create`，后者先执行 `novelCreationSchema.parse(input)`（`desktop/service/workspaces.ts:267`），并用 `parsed.position` 计算目录 manifest 的 `requestHash`（`workspaces.ts:269`），最后才调 `createNovelOnce`。`desktop/handlers/novels/route.ts:42` 只在 Web 形态的路由中使用。主进程没有独立的定位校验，只要 `novelPositionSchema` 放宽，两条路径都会放行。

首条消息的上下文：`desktop/handlers/chat/route.ts:250-252` 用 `buildChatSystemPrompt(conversation.novelId, …, taskContext)`。新书没有章节、角色、设定、场景，所以 `buildTaskNovelContext` 在 `src/lib/ai/task-context.ts:23` 回落到 `buildNovelContext`，其中包含 `renderTheme`（`context.ts:306`）。因此首条消息时 `renderTheme` 的追加文案能送到模型。后续轮次见第 7 条。

## 发现

### 1. 【高】`pending` 会被展开进 Prisma Theme 写入，建书和 AI 写主题都会抛错

- `src/lib/services/novel-create.ts:38`：`theme: { create: { …, ...(position ? { ...position, authorPosition: position } : {}) } }`。按方案，`position` 带 `pending` 后，展开会把 `pending` 当成 Theme 列，Prisma 报 `Unknown argument pending`，建书失败（即本需求要消除的报错）。
- `src/lib/services/theme.ts:63-64`：`Object.assign(data, author.data)`。`savedPositionSchema` 加了 `pending` 之后，`author.data.pending` 也会进入 `data`，再经 `changes` 进入 `tx.theme.update/create`（`theme.ts:68-71`），AI 每次 `upsertTheme` 都会失败。

方案只写了「不写进 Theme 普通列」，没有说明怎么做到。

修复：两处都显式解构，例如 `const { pending, ...columns } = position`，只展开 `channel/genre/length/tags`，`authorPosition` 写完整对象。theme.ts 里只 assign 四个字段。集成测试需覆盖「带 pending 建书」和「带 pending 的书由 AI upsertTheme」两条真实 PGlite 写入。

### 2. 【高】缺失字段、无 bullet 的行、空行分隔、改了标题行，都会被静默锁成默认值，AI 无法再写入

方案 3.1 规定：缺失或空值时频道写 `不限`、题材写 `全部`、篇幅写 `""`，且「均不算待确认」。段内不符合 `・字段：值` 的行忽略。没有定位段时返回 `emptyPosition()`。这些值都写进 `authorPosition`，而 `theme.ts:64` 在 AI 路径上会用 `authorPosition` 整体覆盖，于是它们被锁定。

具体场景：
- 作者删掉行首 `・`，写成 `篇幅：一百多万字`。当前正则 `position.ts:96` 要求行首有 `[・·*-]`，这一行会被忽略，篇幅锁为「不限」。
- 作者在定位段中间插入空行。段落在 `position.ts:95` 遇到空行即结束，后面的 `・题材：…` 落到段外被忽略，题材锁为「全部」。
- 作者把标题改成 `作品定位：` 或 `我的作品定位：男频、长篇、玄幻`（同一行），找不到定位段，返回 `emptyPosition()`，三项都锁成默认值。

这三种都属于需求所说的「提示词模板中的内容也可以随意修改」。LLM 能从正文读出这些属性，但写不进主题，`renderTheme` 还会告诉它「作者已确定上述定位」。

修复：
- 字段行的 bullet 改为可选：`^[・·*-]?\s*(字段)[：:]`。
- 定位段内允许空行，直到遇到明显的非字段段落为止。
- 向导草稿（`fromWizard=true`）中「缺失」和「无法识别」要区分对待：作者显式写的 `不限/全部` 锁定；缺失、删除、无法定位的字段一律记为 `pending`（`raw` 为空），交给 LLM 从全文分析。
- 「完整删除即清除」可以保留，但清除后应不写 `authorPosition`，或者三项都标记为待确认。不能把它们锁成默认值。

### 3. 【中】作者任何一次主题保存都会清空全部 `pending`，包括作者没有动过的字段

方案 3.3 说：作者保存（`options.source="author"`）时，`authorPosition` 设为当前表单且不带 `pending`。但这条作者路径不只在作者主动确认时触发：
- ThemePanel 是自动保存（`ThemePanel.tsx:188-196`，`schedule(next)`），作者只改了简介也会触发保存。
- 三阶段暂存提交 `src/lib/services/staged-commit.ts:129` 也走 `source: "author"`。

结果是：AI 正在用 askUserQuestion 询问篇幅时，作者顺手改一句简介，篇幅就被锁成 `""`。作者在问答面板选择之后，AI 写入会被 `authorPosition` 覆盖，选择丢失，而且不报错。

修复：作者保存时，只移除取值确实变化的字段的 `pending`（与保存前的 `existing` 相比）。未变化且仍为默认值的字段保留 `pending`。补测：作者只改简介，`pending` 不变；作者改了篇幅，`pending.length` 移除。

### 4. 【中】作者回答「不限」之后无法结束待确认，LLM 会反复询问

方案 3.3 规定「提交默认值则仍待确认」。如果作者在问答面板里选「不限／暂不确定」，AI 只能写 `""` 或 `不限`，`pending` 永远不会移除。`renderTheme` 每轮都会再要求分析和询问，形成循环。

修复：给 AI 一个明确的「确认为不限」写法。可选做法：upsertTheme 增加可选参数 `confirmPending: ["length"]`；或者约定 AI 在待确认状态下写入默认值也视为确认。工具描述和 `renderTheme` 文案同步说明。

### 5. 【中】篇幅「超出范围必须提示并给选项」这一要求只靠模型自觉，方案文案还鼓励模型自己判断

需求对篇幅单独写明：超出可选范围时，要提示用户无法确认篇幅，并给出多个选项。方案 3.4 的文案却是「能判断就调用 upsertTheme 写入…无法判断时用 askUserQuestion」。对于 `随便写`、`看情况` 这类原文，模型很可能自己挑一个篇幅写入，作者不会看到「无法确认篇幅」的提示。

修复：
- 篇幅单独给出更硬的规则：`pending.length` 存在且原文不含可换算的字数或类别词时，必须调用 askUserQuestion，问题写明「无法确认篇幅：作者原文「…」」，选项固定为 `微型（1 万字以内）/短篇（1-5 万字）/中篇（5-30 万字）/长篇（30 万字以上）/不限`（正好 5 个，符合 `tools.ts:350-353` 的 2~5 项限制）。只有原文含可换算信息（如「十几万字」）时才允许直接写入。
- 真实目标验证至少跑两条：一条不可分析（如「随便写」），必须出现上述问答面板；另一条可分析（如「十几万到二十万字」），应直接写成中篇。两条都要读回 Theme 行确认结果。

### 6. 【中】题材不进 `pending`，像「随便/待定/你定」这样的原文会被当成自定义题材锁定

需求把题材列为「无法识别可分析」的关键属性。按方案 3.1，任何题材文本都原样存入并锁定，`题材：随便` 会让主题题材永久显示「随便」，AI 无法修正。另外，超过 50 字时静默截断，同样不提示。

修复：题材不在候选题材中时，原文照存，同时记 `pending: genre`（字段枚举加上 `genre`）。`renderTheme` 提示模型：原文是具体题材就保留（写回同值即视为确认）；原文是占位词或无法理解，就分析或询问。超过 50 字时，截断值加 `pending: genre`，并附原文。

### 7. 【中】`renderTheme` 的待确认指令也会进入非对话场景，而后续对话轮次可能看不到它

- `buildNovelSections` 在 `context.ts:389` 也调用 `renderTheme`，结果会进入大纲生成、评审、封面提示词、级联、选区 AI 等模板（`src/lib/services/outline.ts:81`、`review.ts:135`、`desktop/handlers/novels/[id]/cover/image-prompt/route.ts:48` 等）。这些场景没有 upsertTheme 和 askUserQuestion 工具，「请调用 upsertTheme / askUserQuestion」这类指令不适用。
- 反过来，对话轮次在任务定向时（`task-context.ts:23` 命中章节、角色、设定或场景名）不走 `renderTheme`，而是输出 `【主题】${JSON.stringify(novel.theme)}`（`task-context.ts:25`）。模型能看到 `authorPosition.pending` 的原始 JSON，但看不到处理指令。

修复：让 `renderTheme` 接收参数（如 `{ chat: true }`），只在对话上下文（`buildNovelContext`）里追加处理指令，`buildNovelSections` 只显示「篇幅：待确认」。`buildTaskNovelContext` 在 `pending` 非空时，追加与 `renderTheme` 相同的待确认指令行。补单元测试，两条路径都要断言。

### 8. 【中】改模板后草稿超过 4000 字时，书已经建好，消息却发不出去

`src/lib/chat-protocol.ts:28` 规定 `message` 不超过 4000 字。用 tsx 统计模板 prompt 的最大长度：主题 650、世界 638、角色 656、情节 1221，加上首行和定位段约 3400 字。作者「随意修改模板」时很容易超过 4000。超过后的流程是：`sendText` 先 POST `/api/novels` 建书成功，`/api/chat` 再被 zod 拒绝（`desktop/handlers/chat/route.ts:55`）。目前的输入框和 `sendText` 都没有长度预检，与需求「都可以被 LLM 接受」相矛盾。

修复（二选一，需明确取舍）：
- 在 `sendText` 建书前预检 `text.length`，超出时给出中文提示，不建书，草稿保留。
- 或者放宽 `message` 上限（需评估模型上下文和 `HISTORY_LOAD_LIMIT` 回放成本）。

测试计划加一条「超过 4000 字的向导草稿」用例。

### 9. 【中】频道待确认被解锁后，会被 `positionError` 对旧标签的复查挡住

方案第 5 节只说明了「自定义题材跳过题材复查」。但 `position.ts:51-52` 在频道变化时，还会对所有子类和风格标签重新执行 `tagAllowed`。新方案在建书时已经不检查标签归属，所以存在这样的组合：男频书带了 `甜宠`，或自定义题材 `赛博修仙` 带了 `科技修仙`（这种题材的子类候选为空，`position.ts:24`）。之后 AI 写入待确认的频道时，会返回 `标签“…”不适用于当前频道或题材`，写入失败。

另外，「跳过」逻辑如果直接写进 `positionError`，会同时改变 `desktop/core/novel-import-semantics.ts:234`（导入）和 `ThemePanel.tsx:200` 的行为。这与方案第 4 节「导入流程用法不变」冲突。

修复：在 `theme.ts` 的 AI 待确认分支里，用专门的校验只检查待确认字段本身（频道取值合法、篇幅取值合法），不改 `positionError`。或者给 `positionError` 加显式参数（如 `{ authorTags: true }`），默认行为不变。补导入回归测试，确认 `themePositionValid` 结果不变。

### 10. 【低】`novelPositionSchema` 的频道没必要放宽成任意字符串

客户端按方案总会把频道归一为 `不限/男频/女频`，服务端改成 `string 1..50` 只会让其他调用者存入自定义频道，ThemePanel 会把它显示为历史值（`ThemePanel.tsx:227`），与方案第 4 节「自定义频道不会出现」矛盾。

修复：频道保持 `z.enum(POSITION_CHANNELS)`。只放宽题材，并去掉 superRefine 中的候选校验。

### 11. 【低】幂等指纹与跨版本重试

`requestHash` 对 position 做 canonical 序列化（`content-commit.ts:53`），桌面版还把它写进目录 manifest（`workspaces.ts:269`、manifest 写入约在 `:332`）。因此 `positionFromDraft` 对同一草稿的输出必须完全确定：标签顺序、去重、`pending` 的顺序和截断。另外，`pending` 为空时必须省略，不能写成 `[]`，否则旧版本已登记、结果待确认的请求在升级后重试会出现 `REQUEST_CONFLICT`。

修复：规定 `pending` 为空时不输出该键，`pending` 按字段固定顺序排列。单元测试断言「同一草稿两次解析的 `requestHash` 相同」，以及「无待确认项时输出与旧版本完全相同」（可以拿旧实现对几份标准向导草稿生成的结果做比对）。

### 12. 【低】`positionForCreation` 的标题识别与方案不一致

方案说标题行「冒号可省」，但 `positionForCreation` 的非向导分支仍用 `/^我的作品定位[：:]\s*$/m`（`position.ts:121`）。修复：两处共用同一个标题正则，并补一条非向导草稿用例。

### 13. 【低】测试计划缺口

- 桌面主进程路径：`tests/integration/workspaces.test.ts` 应增加用例，覆盖带 `pending` 和自定义题材的 `WorkspaceRegistry.create`，包括 manifest `requestHash` 和重试幂等。现有浏览器夹具走的是 Web 形态路由，覆盖不到 `workspaces.ts:267`。
- 当前仓库没有任何 `positionFromDraft`、`novelPositionSchema` 或 theme 定位的单元/集成测试（在 tests/ 下 grep 无结果）。方案「第 2 节表格全部变为通过」应逐行写成用例，并补上第 2、6、8 条的场景：无 bullet、段内空行、标题改写、`题材：随便`、草稿超过 4000 字。
- AI 写入链路：覆盖第 3 条（作者只改简介时 `pending` 保留）、第 4 条（确认为不限）、第 9 条（频道解锁且有旧标签）。另加一条：经 `staged-commit` 提交时 `pending` 的处理。
- 上下文：断言 `buildNovelSections` 不含工具指令，`buildTaskNovelContext` 含待确认指令（第 7 条）。
- 真实目标：按 AGENTS.md，必须用安装版、隔离根、真实模型跑完「建书 → 问答面板 → 选择 → 读回 Theme 行」。第 5 条要求的两条都要跑，不能用模拟接口替代。

## 结论

方案的方向正确：客户端不拦截、服务端只校验形状、待确认字段交给 LLM 分析或询问。桌面主进程也确实没有另外的定位拦截。但存在两个问题必须先修改：第 1 条按现方案实现后会直接导致建书和 AI 写主题失败；第 2 条会让大部分「随意修改」的情形被静默锁成默认值，违背「分析不出再询问」。第 3 至 9 条会导致需求部分不满足，或者出现不报错的数据丢失。

裁定：**修改后通过**。
