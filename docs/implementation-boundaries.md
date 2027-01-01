# UI 批准与实施边界

<!-- USER-2026-12-31-MODEL-ACCESS BEGIN -->
> 2026-12-31 用户要求月之暗面等供应商的普通 API 与 Coding Plan 均可配置。文本模型在同一供应商下选择接入方式，按独立授权保存，保留原有默认模型。供应商的工具、用途和配额限制仍然适用。见[接入方案与验证](740-model-access.md)。
<!-- USER-2026-12-31-MODEL-ACCESS END -->

<!-- USER-2026-12-30-AI-FLAVOR BEGIN -->
> 2026-12-30 用户审核通过「AI 味」[交互设计稿 v4](../design/ai-flavor/archive-v4/index.html)（[说明与截图](../design/ai-flavor/archive-v4/README.md)，index.html 的 SHA-256 为 `c60926a1f62c6d8d60a5eef9b26a6f2deb0613b5955bea520deacee437510fe7`），进入技术方案比较，由用户选定后再推进实施。
>
> 正文、角色、物品、场景、世界观、设定、伏笔详情常驻「AI 味」按钮，悬停展开「检测 AI 味」「去除 AI 味」，支持点击与键盘。检测面板顶部显示 AI 率，尚无结果时用标题旁的状态标签。去除前必须有当前范围的有效检测。默认本机检查，模型精读与生成改稿分别确认。作者可定位、勾选、对照、部分采用和撤销，过期或冲突的修改禁止写回。沿用原面板保存方式，伏笔备注不得参与。
>
> 此次批准只涵盖 UI 和交互。演示数据与请求次数仅作示意，检测算法、模型、数据通路、预算和验收标准仍待选型。见[调研与小样](719-ai-flavor-research.md)及[技术方案比较](720-ai-flavor-options.md)。
>
> 同日用户追加两项修改，见[交互设计稿 v5](../design/ai-flavor/archive-v5/index.html)与[对照说明](../design/ai-flavor/archive-v5/README.md)。正文疑似片段使用偏红色底纹，直接点击「AI 味」立即打开面板并开始检测，已完成或进行中的检测不重复执行。保留悬停菜单。
>
> 同日再追加三项修改，见[交互设计稿 v6](../design/ai-flavor/archive-v6/index.html)和[审阅说明](../design/ai-flavor/archive-v6/README.md)。AI 率分低、中、高、极高四色。正文红蓝底色旁分别标「疑似AI」「人工」。检测面板的疑似条目可点开原文、单条 AI 指数与说明，点击弹窗外关闭。
>
> [交互设计稿 v7](../design/ai-flavor/archive-v7/index.html)和[审阅说明](../design/ai-flavor/archive-v7/README.md)取代 v5 的点击即检测。「AI 味」开关默认关闭，底色低调。点击只切换面板显隐，打开后需手动开始检测。正文两类片段都可点击打开相同格式的详情，人工片段显示零或很小的 AI 指数。两类小字标签各有独立底色。追加修改待复核，颜色阈值与模型估值均为演示。
>
> 2026-12-30 用户审核通过[交互设计稿 v8](../design/ai-flavor/index.html)（[审阅说明](../design/ai-flavor/README.md)，批准时 index.html 的 SHA-256 为 `8a0132f774878b6f939071813f64fbd0ebc1e49c002aa7ec1f57249182e8730f`）。去掉「AI 味」弹出菜单。保留默认关闭的面板开关和手动检测。检测、精读、重新检测和勾选后去除均从面板操作。调整红蓝标注、环形 AI 率及建议列表。检测条目中只有「详情」打开弹窗。进入方案比较，技术方案待用户选择。
>
> 用户最新要求将选中与勾选分开。点击检测条目只选中该条，当前条目与原文对应标记同步高亮，正文不滚动。复选框只调整改写范围，「详情」只打开弹窗。
>
> 正文追加[逐段改稿对照](../design/ai-flavor/comparison-paper.png)。采用前在「看改稿」中将原文放在对应改稿上方，以原文、改稿标签及红绿底色区分。每组共用一个建议编号。采用后移除对照，仅写入勾选的新文字。
>
> 用户追加要求，生成改稿后、采用前可针对其中一处[继续优化](../design/ai-flavor/refine.png)，生成该处新稿。原型保留[逐条版本切换](../design/ai-flavor/refined.png)，不影响其他改稿和勾选范围。
>
> 2026-12-30 用户审核通过以上全部追加修改，最新[交互稿](../design/ai-flavor/index.html)的 SHA-256 为 `1e7f7cad715da52e6d2f6a6d095a966ffd1518e4c3fd5df3a90057e01f1aa1f3`。本次进入[技术方案比较](720-ai-flavor-options.md)，检测、改写、单条指数和复核策略仍由用户选定。
>
> 2026-12-30 用户选定 B 上下文精读与定点改写，同时要求允许作者自行选用自己的 LLM 或腾讯朱雀进行检测。见[检测方案](722-ai-flavor-detection.md)。[新增的检测方式选择与结果展示 v9](../design/ai-flavor/v9/index.html)为待审交互稿。沿用本机检查和手动开始，模型检测一次选择一个来源。朱雀仅作检测，生成和单条优化使用作者的文本模型。未授权自动外发作品或默认叠加调用。
>
> 2026-12-30 用户审核通过 [v9 最终稿](../design/ai-flavor/v9/index.html)（SHA-256 `912a706ce91e0b2cd32144ff40f0a3463daca425b14caf9e998f5e47435f8221`），明确进入代码实现阶段。采用 B 上下文精读和定点改写，同时支持腾讯朱雀独立检测。检测模型、改稿模型均沿用聊天输入框的模型菜单与思考强度选择。保留本机检查、逐段对照、单条继续优化、选择与勾选独立、各面板原有保存方式。见[实施与测试用例](723-ai-flavor-tests.md)。
>
> 2026-12-31 用户要求自动填入朱雀网关域名。首次配置使用腾讯云 Makers 固定验证网关，保留已有的企业域名，仍由用户在本机提供密钥。见[配置与验收](723-ai-flavor-tests.md)及[实测](726-ai-flavor-zhuque-api.md)。
>
> 2026-12-31 用户要求移除「本机检查」选项，点选疑似 AI 条目时正文应滚动并聚焦到对应原文标注。此要求取代此前的默认本机检查与正文不滚动约定。保留手动开始、勾选与详情独立。见[检测方式与定位验收](723-ai-flavor-tests.md)。
>
> 2026-12-31 用户追加要求，点击改稿对照条目时，正文滚动并聚焦到同一编号的原文和改稿。勾选改写的疑似段落应获得实际改稿，取消以「建议保留原文」作为改稿结果的旧约定。见[改稿对照与有效版本](746-ai-flavor-comparison.md)。
<!-- USER-2026-12-30-AI-FLAVOR END -->

<!-- USER-2026-12-27-IMPORT-RECOGNITION BEGIN -->
> 2026-12-27 用户审核通过[导入识别设计稿](../design/import-recognition/index.html)，要求继续实现并用指定 TXT 验证导入。第 4 步「选择内容」使用翻页、实测计时和批次进度，支持暂停、继续、超时与停止未确认。单份全部待分类的 TXT 可在明确确认后整篇设为正文，默认不推断。继续沿用未保存导入关闭删除规则，验证使用隔离数据根。[方案](705-import-recognition-plan.md) · [验证](705-import-recognition-verification.md)
>
> 追加实测要求使用已配置的真实模型，走「允许识别」路径完成指定 TXT 的保存和卷章核对。该次测试禁止使用「整篇设为正文」。见[追加测试方案](705-import-recognition-live-plan.md)与[真实模型验证](705-import-recognition-live-verification.md)。
>
> 进一步优化 15 项待分类片段，尽量免去逐项确认。仍需使用真实模型完整导入并比对卷章，不走整篇操作。见[逐项分析和复测](705-import-recognition-automatic.md)。
>
> 最新要求在导入时自动剔除站点提示与作者附言，保护作者栏中的叙事续文和章节标题。真实模型验证完整导入、正文清洗、卷章划分和保存读回，不使用「整篇设为正文」。见[清洗方案与验证](705-import-cleaning.md)。
>
> 跨版式优化要求按文本证据判断，保护叙事、序文与章名，尽量减少人工确认。五份指定文件均需走真实模型与正式保存读回流程，不使用整篇操作。见[基线](705-import-cross-layout.md)与[实现和复测](705-import-editions.md)。
>
> 多卷长篇要求用通用规则改进正文清洗、分卷及失败重试。沿用三本完整原书和真实模型，禁止「整篇设为正文」和「仅按本地结果继续」。核对清洗范围、所有章名、卷章归属、界面进度以及保存读回。见[多卷基线](705-multi-volume.md)与[修复复测](705-multi-volume-retest.md)。
>
> 新增[中文公版多卷小说实测](705-chinese-multi-volume.md)，覆盖无完整目录、卷章标题不规范等排版。沿用真实模型和两项禁用操作，单独记录人工确认、失败重试与未保存结果。
>
> 后续要求按通用规则优化正文清洗、卷章归属、失败重试与识别进度，原五份输入均用真实模型全量复测，核对正文、标题、归属、人工确认和响应情况。见[中文多卷修复与复测](705-chinese-multi-volume-retest.md)。
>
> 继续以[复杂中文多卷基线](705-complex-chinese-volume.md)的三份原件验证通用清洗、分卷、失败恢复及等待反馈，另从公开来源选取三部现代网络小说。沿用真实模型、完整保存读回和两项快捷操作禁令。见[六书方案、用例与实测](705-complex-chinese-volume-retest.md)。
>
> 提高首次识别卷章的成功率。已选正文含真实卷章时，“从文件导入”中的大纲须勾选且不可取消。独立大纲的实际选择和可选的剧情推断保持原有行为。见[首次识别与大纲勾选验收](705-first-pass-chapters.md)。
>
> 导入作品时，原为 3 次的自动重试上限提高到 5 次。继续遵守各阶段的授权、取消和调用预算限制。见[重试规则与验收](706-import-retry-limit.md)。
>
> 导入正文按原书识别连续正文、单层、双层和三层标题。无卷时不补卷号，按原题名展示章、回、目等条目。旧作品仅在导入记录可核对时隐藏占位卷。见[原书层级与验收](707-import-hierarchy.md)。
>
> 用户中断耗时过长的识别，要求定位原因并提速。符合严格条件的连续长篇先在本机检查全文，再经授权用文本模型核对三处原始片段。遇到混排或分类冲突时保留逐段识别。使用本机真实模型在隔离书库验证四种结构，保留原模型与作品。见[识别耗时、方案与复测](708-import-recognition-speed.md)。
>
> 用户要求文件首次识别成功率至少达到 90%，兼顾速度与质量。模型请求前独立核对完整原文与章节，服务明确拒绝且证据充分时单独标明本机核验，不能冒充模型成功。混排、模型有分歧或回执不完整时保留核对流程。见[首次识别验证](709-import-first-pass.md)。
>
> 当物品资料生成被模型明确标记为内容过滤时，暂停该项自动重试。能在所选原文中定位到明确证据时，用户可手动保留标明本机来源的摘录。该项单独计数，后续分析与校验遵循现有授权。

> 按用户要求，六类资料使用通用事实提取和精简的背景资料，保持证据、章节和模型配置。明确过滤单独处理，无特定作品分支。详见[导入事实提取与验证](717-import-literary-facts.md)。

> 继续优化六类初次提取和详情生成。要求按同一工作正文、同一模型的三轮实测比较首次成功、过滤、最终覆盖及耗时，禁止通过丢弃证据或更改成功口径达标。详见[首次通过与重复请求](718-import-first-pass.md)。

> 用户选择仅保留原模型已核验结果。部分请求持续被过滤时，向导记录缺口，自动继续排序、归组和后续导入。受限范围不计入成功覆盖。详见[受限片段与世界线导入](716-line-filter-continuation.md)。

> 导入世界线和叙事线时，每个失败范围首次请求后最多自动重试 5 次，保留已核验结果。对本次运行中明确过滤的范围只用同一模型按原请求重试，暂停或耗尽后保留受限进度。此项更新原有过滤后立即停止的规则，详见[两步自动重试与验收](715-line-auto-retry.md)。

> 世界线提取逐章选择本批原文证据。首次批次通过率与全书首次完成率分别统计，详见[世界线提取与验收](714-worldline-extraction.md)。

> 第 23 步单独展示叙事线覆盖与已完成的世界线。额度不足后先用未完成批次确认恢复。叙事线及细纲有界等待，未确认停止前禁止重复发送，迟到结果不写入。详见[世界线与叙事线的失败恢复](713-worldline-narrative-recovery.md)。

> 第 22 步的受控事件目录由导入流程限并发调度。每批校验全部事件键，超时确认结束或输出有误时可按原范围拆小，重试不重复已核验的结果。目录小批使用轻量生成，模型选择和持久配置不变。重试预算与处理细节见[世界线导入耗时和失败修复](712-worldline-latency.md)。

> 第 22 步世界线的进度在章节提取后根据排序和归组的真实批次更新。长目录限制回复规模和并发，失败重试复用同一输入的已核验批次。见[世界线等待问题与验收](711-worldline-progress.md)。
<!-- USER-2026-12-27-IMPORT-RECOGNITION END -->

<!-- USER-2026-12-24-DIAGRAM-AI-FUNCTIONS BEGIN -->
> 用户要求：点击 Markdown 中图表弹出的 AI 工具栏应罗列针对图表的 AI 修改功能（按要求修改、扩展图表、精简图表等），并确保这些功能真实有效；输出顺序为调研 → UI 设计稿（用户审核）→ 代码实现 → 测试。用户审核意见追加三项：换图表类型（子菜单）、换成文字、添加文字描述。UI 设计稿 `design/diagram-ai-toolbar/` 已于 2026-12-24 经用户审核通过（「按推荐项进入实现」），十项决策 Q1–Q10 取推荐项：功能集 10 项 + 修复语法（图表无法解析时出现）；工具栏为 按要求修改… · 扩展图表 · 精简图表 · 润色文字 · ⋯；未达功能契约时禁用替换并说明原因；处理框显示渲染后的结果图表与度量摘要；输入框引用区显示图表摘要；换图表类型列 10 种、当前类型置灰；换成文字替换整段图表（含围栏）；添加文字描述在图表下方另起一段、预览里原图表缩成缩略图。两项待用户确认：真实模型实测的次数与费用；文字类结果若其实是 Mermaid 源码时是否拦截（DAF-B68，本轮未实现）。实现与验收已完成（真实模型实测除外）：见[调研](702-diagram-ai-functions-research.md)、[方案](702-diagram-ai-functions-plan.md)、[方案审核](702-diagram-ai-functions-plan-review.md)、[用例](702-diagram-ai-functions-test-cases.md)、[用例审核](702-diagram-ai-functions-test-cases-review.md)、[代码评审](702-diagram-ai-functions-code-review.md)与[验证记录](702-diagram-ai-functions-verification.md)。
<!-- USER-2026-12-24-DIAGRAM-AI-FUNCTIONS END -->

<!-- USER-2026-12-24-DIAGRAM-SELECTION-AI BEGIN -->
> 用户要求（附截图，编辑器里的一张流程图）：鼠标点击选中 Markdown 编辑器中的图表对象时，应和选中文本一样弹出 AI 辅助工具栏；点击工具栏中任意功能，都可让 AI 对选中的图表做各种修改。范围经用户选择为**整张图表**（点图上任意位置选中整张图，AI 修改整段 Mermaid 源码；不做图内单个节点 / 连线的选中）。工具栏、处理框、替换与撤销沿用文本选区 AI 的现有规则（docs/612、docs/630 §4.6、docs/641、docs/698）；图表工具栏不显示「添加评论」。见[方案](701-diagram-selection-ai-plan.md)、[方案审核](701-diagram-selection-ai-plan-review.md)、[用例](701-diagram-selection-ai-test-cases.md)、[用例审核](701-diagram-selection-ai-test-cases-review.md)、[代码评审](701-diagram-selection-ai-code-review.md)与[验证记录](701-diagram-selection-ai-verification.md)。本条不代表实现或验收已完成。
<!-- USER-2026-12-24-DIAGRAM-SELECTION-AI END -->

<!-- USER-2026-12-23-COMPACT-EDITOR-BOTTOM-GAP BEGIN -->
> 用户反馈（附截图，角色面板「核心恐惧」等短字段）：Markdown 编辑器的下边界和外边框之间可以留一点留白（编辑器之外留白）。经确认：留白加在带边框的外层（文本区不贴边框，在编辑器之外），只用于显式启用 `live.grow.compact` 的短字段（角色面板的简介、欲望、弧线、关系等）；文本区自己的内边距、普通编辑器、章节正文与伏笔字段不变。见[实现与验证](699-compact-editor-bottom-gap.md)。
<!-- USER-2026-12-23-COMPACT-EDITOR-BOTTOM-GAP END -->

<!-- USER-2026-12-23-SELECTION-TOOLBAR-BELOW BEGIN -->
> 用户反馈（附截图，角色面板「角色简介」）：Markdown 编辑器框选文字后弹出的 AI 助手工具栏遮住所框选文字。工具栏应和原设计一样位于所框选文字下方，不因编辑器上下边界上移或下移；允许工具栏超出编辑器上/下边框，只有碰到应用窗口上下边界时才受约束。本条覆盖 docs/612「下方放不下则翻到首行上方、上下都不足则贴底」与 docs/641 §4.2「竖直规则不变」中以编辑器窗格为界的部分（同一要求以后者为准）；水平规则、宽度规则与修改要求输入框不变。见[方案](698-selection-toolbar-below-selection-plan.md)、[用例](698-selection-toolbar-below-selection-test-cases.md)与[验证](698-selection-toolbar-below-selection-verification.md)。
<!-- USER-2026-12-23-SELECTION-TOOLBAR-BELOW END -->

<!-- USER-2026-12-23-IMPORT-RETEST BEGIN -->
> 用户要求修复第三轮发现的导入偏差，覆盖称谓、关系、讲述顺序及图片完整性和准确性。不写入作品专用规则。沿用相同原文、现有模型及全部选项另存一份，保留前三份并比较四轮，见[方案、用例与复验](697-import-retest.md)。
<!-- USER-2026-12-23-IMPORT-RETEST END -->

<!-- USER-2026-12-23-IMPORT-QUALITY BEGIN -->
> 改进全选导入的事实、名册、引文、关联和自动配图。保留原作品，沿用原文件及模型另存一次；实测和后续回放分开记录。见[方案、用例与验证](696-import-quality.md)。
<!-- USER-2026-12-23-IMPORT-QUALITY END -->

<!-- USER-2026-12-23-IMPORT-RELATIONSHIP-BINDING BEGIN -->
> 逐条核实上次隔离导入的 98 条文字关系并修复未绑定原因。按已确认、可实际写入的角色清单关联，不创建虚构档案，不依赖导入后的同步，不将作品实例写入提示。见[方案、用例与验证](695-import-relationship-binding.md)。
<!-- USER-2026-12-23-IMPORT-RELATIONSHIP-BINDING END -->

<!-- USER-2026-12-23-IMPORT-EVIDENCE BEGIN -->
> 对照选中卷核实 19 项复核差异，重点核查 4 项人物关系，并在导入阶段纠错。内置指令、工具描述和示例不能写入具体作品信息。仅在隔离目录复用已生成的资料，保留既有验收作品。见[方案、用例与验证](694-import-evidence.md)。
<!-- USER-2026-12-23-IMPORT-EVIDENCE END -->

<!-- USER-2026-12-23-RELATIONSHIP-RULES BEGIN -->
> 导入与创作共用人物关系命名规则。同向近义合并、互动优先用主动动词、被动关系换向。补齐有共同依据的同组关系，保留独立交易等其他层。用户允许现有模型分别实测并保留两部作品，导入另获一次重试授权。见[方案、用例与验证](693-relationship-rules.md)。
<!-- USER-2026-12-23-RELATIONSHIP-RULES END -->

<!-- USER-2026-12-23-IMPORT-CHARACTER-FACTS BEGIN -->
> 按选中卷的原文逐项核对 14 项内容差异，重点查验其中 8 项人物关系，在导入时纠正有原文依据的错误。原验收作品保留，未授权新增付费导入。见[方案、用例与验证](692-import-character-facts.md)。
<!-- USER-2026-12-23-IMPORT-CHARACTER-FACTS END -->

<!-- USER-2026-12-23-IMPORT-RELATIONSHIP-INTEGRITY BEGIN -->
> 新导入作品须在导入阶段完成全部人物关系命名，不能自关联或依赖导入后的 AI 同步。用户允许用现有配置重新导入一次第一卷正文、全部角色及关系并另存对比作品。见[方案、用例与验证](691-import-relationship-integrity.md)。
<!-- USER-2026-12-23-IMPORT-RELATIONSHIP-INTEGRITY END -->

<!-- USER-2026-12-23-IMPORT-RELATIONSHIP-LABELS BEGIN -->
> 导入作品时保留有依据的人物关系名称，分清记录方与对方的称谓，保护手动修改。旧作品只从明确陈述中读取名称，不改写作品或自动发起同步。见[方案、用例与验证](690-import-relationship-labels.md)。
<!-- USER-2026-12-23-IMPORT-RELATIONSHIP-LABELS END -->

<!-- USER-2026-12-23-MARKDOWN-INLINE BEGIN -->
> 用户反馈人物描述的 Markdown 编辑器显示了换行标签和加粗标记。通用实时预览应显示换行与中文加粗，保留源码、编辑定位以及已有 HTML 安全限制。见[方案、用例与验证](689-markdown-inline.md)。
<!-- USER-2026-12-23-MARKDOWN-INLINE END -->

<!-- USER-2026-12-23-CHARACTER-COMPACT BEGIN -->
> 角色简介点击编辑器外部时收起。角色面板的短 Markdown 字段保留约两三行正文高度，长内容自动撑开。本次只调整角色字段的高度和简介收展行为，沿用通用 MarkdownEditor。见[方案、用例与验证](688-character-compact.md)。
<!-- USER-2026-12-23-CHARACTER-COMPACT END -->

<!-- USER-2026-12-22-PROTAGONIST-IMPORT BEGIN -->
> 主角导入首轮合格率目标至少 90%，要求比其他角色有更丰富的人物描述、心理和完整人物弧线。使用指定小说第一卷和已配置模型在隔离目录测试。初轮授权主角 15 次任务及配角对照 1 次。后续单独追加同卷主角 10 次任务，未追加配角。保留证据、授权与审核流程。见[方案、用例与验证](687-protagonist-import.md)。
<!-- USER-2026-12-22-PROTAGONIST-IMPORT END -->

<!-- USER-2026-12-22-CHAT-IMAGE-IMPORT BEGIN -->
> 用户要求 AI 对话支持通过 Command+V、Ctrl+V 粘贴各种来源的图片，包括外部应用，并支持拖入图片文件。沿用已有附件栏，手动发送。见[方案](684-chat-image-import-plan.md)、[用例](684-chat-image-import-tests.md)及[验证](684-chat-image-import-verification.md)。
<!-- USER-2026-12-22-CHAT-IMAGE-IMPORT END -->

<!-- USER-2026-12-22-SHARED-MARKDOWN BEGIN -->
> 用户要求其余面板的 Markdown 编辑器直接使用本项目的通用组件，样式、配置和布局与文风、世界观一致，无面板专属处理。统一替代世界线的自制段落编辑、伏笔增高配置及其他面板的局部编辑器样式和视图限制。保留各字段的业务操作和只读状态。见[方案、用例与验证](686-shared-markdown-panels.md)。
<!-- USER-2026-12-22-SHARED-MARKDOWN END -->

<!-- USER-2026-12-22-MARKDOWN-LABELS BEGIN -->
> 用户要求检查宣纸和玄墨主题窄栏下所有 Markdown 行标，发现裁切时统一在通用组件中修复，不对任何面板做特殊处理。见[实现与验证](685-markdown-labels.md)。
<!-- USER-2026-12-22-MARKDOWN-LABELS END -->

<!-- USER-2026-12-22-MARKDOWN-H2 BEGIN -->
> 用户要求在通用 Markdown 编辑器中修复宣纸主题窄栏 H2 标记显示不全的问题，所有使用该组件的面板统一生效。保留宽栏原有间距，不为角色面板增加例外。见[实现与验证](683-markdown-h2.md)。
<!-- USER-2026-12-22-MARKDOWN-H2 END -->

<!-- USER-2026-12-22-CHARACTER-MARKDOWN BEGIN -->
> 用户要求角色面板所有 Markdown 编辑器直接使用通用组件，样式、配置及布局与文风、世界观一致。角色长文本按文风的多字段布局接入，取代 667 的角色专属高度、计数和样式。保留原有字段上限、暂存和只读约束。见[实现与验证](682-character-markdown.md)。
<!-- USER-2026-12-22-CHARACTER-MARKDOWN END -->

<!-- USER-2026-12-22-PREVIEW-PASTE BEGIN -->
> 图片预览复制后，在 AI 消息输入框按 ⌘V 或 Ctrl+V 可将对应的作品图片加入草稿。复用现有附件和裁剪，保留选中文字，去重并等待手动发送。只对当前窗口内复制并与剪贴板匹配的图片生效。见[粘贴验收](681-preview-paste-verification.md)。
<!-- USER-2026-12-22-PREVIEW-PASTE END -->

<!-- USER-2026-12-22-IMAGE-PREVIEW BEGIN -->
> 用户已批准[图片预览交互设计](../design/portrait-placeholder/README.md)。角色头像使用姓名圆章，立绘使用山水侧影，未配图时仍有悬停反馈。头像和立绘分别用正方形和 2∶3 预览窗。仅真实图片开放缩放、平移、右键菜单和加入对话草稿。另存保留原件，复制和对话引用遵循保存的裁剪。图片引用需用户手动发送，演示图片和审阅工具不进入产品。见[验收记录](680-image-preview-verification.md)。
<!-- USER-2026-12-22-IMAGE-PREVIEW END -->

<!-- USER-2026-12-22-RELATIONSHIP-DETAILS BEGIN -->
> 用户反馈单击图谱头像和标签没有弹出对应窗口。头像直接打开人物详情，关系标签直接打开关系详情并定位该条记录。关闭后保留选中、方向动效及画布状态，单击连线仍可固定。见[修复与验收记录](678-relationship-details.md)。
<!-- USER-2026-12-22-RELATIONSHIP-DETAILS END -->

<!-- USER-2026-12-22-RELATIONSHIP-SAVE BEGIN -->
> 用户已批准[人物关系保存与发送交互稿](../design/relationship-save-flow/README.md)。同步经确认后直接保存关联人物的关系，查看变更和撤销沿用图谱入口。同一批资料只自动询问一次，手动入口保留。手动改名、修改介绍及增删继续使用「修改 → 发送」，按实际回执清理对应修改。同步跳过手动草稿。此约定更新 675 中关于暂存及自动询问的规则。见[方案](677-relationship-save-plan.md)、[用例](677-relationship-save-tests.md)、[验证](677-relationship-save-verification.md)。
<!-- USER-2026-12-22-RELATIONSHIP-SAVE END -->

<!-- USER-2026-12-22-RELATIONSHIP-CANVAS BEGIN -->
> 用户通过[关系画布方案 A](../design/relationship-canvas/README.md)。展开时隐藏导航、AI 对话、角色顶部、子页签及视图切换，保留系统标题行、内容 Tabs、暂存和图谱工具。人数与分页相邻，进度居中或移至第二行。头像、标签和连线支持悬停、固定与方向动效。见[方案](676-relationship-canvas-plan.md)、[用例](676-relationship-canvas-tests.md)、[验证](676-relationship-canvas-verification.md)。
<!-- USER-2026-12-22-RELATIONSHIP-CANVAS END -->

<!-- USER-2026-12-22-RELATIONSHIP-SYNC BEGIN -->
> 用户已通过[同步关系 v2](../design/relationship-sync-v2/README.md)设计审核并要求继续实现和测试。同步确认框复用聊天输入框的模型菜单和目录。以当前角色为中心，确认后核对作品内全部相关人物，补名、按事实更新现有关系和发现新连线。保留缺名询问、Token 提醒、同步动效、变更清单和撤销。见[方案](675-relationship-sync-plan.md)、[用例](675-relationship-sync-tests.md)、[验证](675-relationship-sync-verification.md)。
<!-- USER-2026-12-22-RELATIONSHIP-SYNC END -->

<!-- USER-2026-12-21-CHARACTER-PANEL BEGIN -->
> 用户已通过[角色面板 v15](../design/character-panel/README.md)审核并要求继续。调整五个页签、长文与图片查看、弧线卡片和人物关系，复用既有公用 Markdown 编辑器，保持角色数据模型。方向决定标签配色，箭头只在标签内。双向关系允许双方独立命名和填写介绍，同名合并标签。见[方案](667-character-panel-plan.md)、[用例](667-character-panel-tests.md)、[验证](667-character-panel-verification.md)。
<!-- USER-2026-12-21-CHARACTER-PANEL END -->

<!-- USER-2026-12-21-WORLD-DETAIL BEGIN -->
> 用户要求改善社会设定的首次提取、八条候选未定位问题和主世界介绍的详尽程度。沿用已配置文本模型，在隔离空库中重新导入完整第一卷的正文与世界观，核对无需人工重试或裁决时的保存结果、质量和费用。见[方案](666-world-detail-plan.md)、[测试用例](666-world-detail-tests.md)和[验收结果](666-world-detail-verification.md)。
<!-- USER-2026-12-21-WORLD-DETAIL END -->

<!-- USER-2026-12-21-WORLD-CANDIDATES BEGIN -->
> 用户要求排查概念和社会设定的首轮回落及 29 条目录候选无法定位问题。用桌面既有文本模型在新的隔离副本中从头完成第一卷世界观导入，核对自动重试、冲突、保存重开、费用与内容质量。原窗口和正式库保持不变。见[方案](665-world-candidates-plan.md)、[用例](665-world-candidates-tests.md)和[验证](665-world-candidates-verification.md)。
<!-- USER-2026-12-21-WORLD-CANDIDATES END -->

<!-- USER-2026-12-20-WORLD-HISTORY BEGIN -->
> 用户要求修复一条世界历史异议，提高主世界与地图首轮成功率并保留细节。单独核实旧稿，再在全新隔离副本用桌面已配置文本模型从第一卷重新识别、提取、复核并尝试保存与重开。手动重试、人工确认、跳过和本地摘录均不能计为完整自动导入。见[方案](664-world-history-plan.md)、[用例](664-world-history-tests.md)和[验证](664-world-history-verification.md)。
<!-- USER-2026-12-20-WORLD-HISTORY END -->

<!-- USER-2026-12-20-WORLD-ADJUDICATION BEGIN -->
> 用户要求处理 15 条世界观内容冲突，提升自动核查能力和主世界、地图的详尽程度。从第一卷重新导入，使用已配置的桌面文本模型与隔离库，保留当前窗口及配置。分别核查自动重试、自动消解、保存重开、内容质量和费用。见[方案](663-world-adjudication-plan.md)、[用例](663-world-adjudication-tests.md)和[实测结果](663-world-adjudication-verification.md)。
<!-- USER-2026-12-20-WORLD-ADJUDICATION END -->

<!-- USER-2026-12-20-WORLD-REVIEW BEGIN -->
> 用户要求核查上次势力、世界历史和地图三条争议，提高地图和社会首轮成功率，并以桌面已配置文本模型在隔离副本从指定第一卷重新识别和导入。验证无人重试、无人确认冲突能否完成，区分提取、校验、保存重开和实际绘图。不得把确认后继续计为自动通过。见[方案](662-world-review-plan.md)、[用例](662-world-review-tests.md)和[结果](662-world-review-verification.md)。
<!-- USER-2026-12-20-WORLD-REVIEW END -->

<!-- USER-2026-12-20-WORLD-CONFLICTS BEGIN -->
> 用户要求排查地图与社会设定的两条旧争议，并用原桌面模型在隔离副本从头验收第一卷的世界观导入。保留原配置，核验首轮、自动重试、用时、费用、内容质量及保存重开。不得将跳过、手动重试、孤立重放或模拟结果计入自动成功。见[方案](661-world-conflicts-plan.md)、[用例](661-world-conflicts-tests.md)和[结果](661-world-conflicts-verification.md)。
<!-- USER-2026-12-20-WORLD-CONFLICTS END -->

<!-- USER-2026-12-20-WORLD-LIVE BEGIN -->
> 用户授权使用桌面已配置的文本模型，在隔离副本重测指定第一卷世界观，发现问题直接修复。范围包括目录、容器与设定、自动重试、内容质量、复核与保存重开。保留个人配置与作品库。仅对本卷世界观使用真实模型，仓库只收录汇总统计和合成用例。见[方案](660-world-live-plan.md)、[用例](660-world-live-cases.md)和[实测验收](660-world-live-verification.md)。
<!-- USER-2026-12-20-WORLD-LIVE END -->

<!-- USER-2026-12-20-WORLD-CONTAINER BEGIN -->
> 用户要求改善世界观首次导入与重复失败，重点是主世界，并明确选择保留当前窗口，只完成修复和验证。单目标使用已确认的目录字段，原文证据和归属仍需校验。世界容器在模型格式或引文错误耗尽自动重试后可用有据的本地摘录恢复。测试仅使用隔离副本与合成样稿。见[方案](659-world-container-plan.md)、[用例](659-world-container-cases.md)与[验证](659-world-container-verification.md)。
<!-- USER-2026-12-20-WORLD-CONTAINER END -->

<!-- USER-2026-12-20-IMPORT-LIST-SCROLL BEGIN -->
> **用户批准[导入长清单设计稿](../design/import-list-scroll/index.html)并要求实现与测试。** 卷章、角色、场景、物品、世界观、其他设定与核验结果各自使用独立的列表滚动区，固定标题、紧凑工具行和底部操作。每步并发任务的批次卡片默认展开，可手动收起。保留真实选择、授权、跳过、重试与保存逻辑。见[调研](658-import-list-scroll-research.md)、[实施方案](658-import-list-scroll-plan.md)、[验收用例](658-import-list-scroll-cases.md)和[验证记录](658-import-list-scroll-verification.md)。
<!-- USER-2026-12-20-IMPORT-LIST-SCROLL END -->

<!-- USER-2026-12-20-IMPORT-FILE-PREVIEW BEGIN -->
> **2026-12-20 用户批准「确认文件」开头预览设计并要求实现与测试。** 依据[调研](657-import-file-preview-research.md)和[设计稿](../design/import-file-preview/index.html)，正文截断时末行向下渐隐，整卡与行尾按钮共用文件阅读弹窗，右上角增加同款关闭按钮。仅变更此步的来源预览，不带入审核控件、示例文本或模拟分页。
<!-- USER-2026-12-20-IMPORT-FILE-PREVIEW END -->

<!-- USER-2026-12-19-IMPORT-RESILIENCE-V4 BEGIN -->
> **2026-12-19 用户批准导入作品 v4 实现和测试。** 依据 [设计稿](../design/import-resilience/index.html) 和 [调研](650-import-resilience-design-research.md)，改造导入向导七组 27 步、来源管理、树形清单、正文及设定预览、并发任务和失败处理。生产界面从真实会话读取，不带入示例、调试栏或虚构进度。允许跳过可选处理，保留来源授权、证据、目录和保存完整性检查。整卷与其他小说仅在隔离目录本地导入，真实 AI 限桌面已配置文本模型的小规模样本。见[验证记录](650-import-resilience-verification.md)。

> 后续用户明确授权以桌面已配置文本模型完成第一卷全量真实 AI 导入、从断点复测、修复后从头重跑与对比。范围限本次验收和相关失败项，使用隔离副本，不调用图片模型。见[第一卷可靠性复验](654-import-reliability-verification.md)。

> 本轮按用户要求复核其余 12 项分歧，修复角色和世界设定提取并重新从头运行第一卷 27 步。旧分歧与本轮失败项的诊断分别计费，保留同一次导入的独立结果。见[首轮成功率复测](655-import-first-pass-verification.md)。

> 用户随后要求检查世界观、角色、物品首轮失败及上轮 11 项分歧。以新会话对同一卷重新运行，分别核对正式进度、断点离线保存及定向复测，费用分列。见[实体提取与存储复验](656-import-recheck-verification.md)。
<!-- USER-2026-12-19-IMPORT-RESILIENCE-V4 END -->

<!-- USER-2026-12-18-CANDIDATE-READER-LAYOUT BEGIN -->
> **2026-12-18 用户「UI审核通过，继续」：批准候选稿页面改用正文页同款布局 / 样式 / Markdown 编辑器设计稿 v8（docs/649）。** 调研 `docs/649-candidate-reader-layout-research.md`（§9 记录 v2–v8 审核修订）；设计稿 `design/candidate-reader-layout/index.html`（审核控制条与示例作品 / 正文 / 评分不进入产品）。批准配置（按设计稿 v8 绘制）：① 顶栏与正文页同构（面包屑 + 候选稿 / 变体 / 状态三项平铺文字 + 次要文本 + 右侧候选操作），三项文字的颜色与样式同右侧次要文本；② 阅读器章首 meta 用分色标签（候选稿加深中性、变体主题色、状态语义色，后两者与对话侧抽卡卡片一致），结尾「候选稿完」；③ 同一 `MarkdownEditor`，只读「预览 + 评审」，接入 `reader` 并与正文共用阅读设置；④ 取消底部操作条，硬检查警告与采用失败提示移到顶栏下的横幅区；⑤「以此为基础改进…」输入框改为锚在按钮下方的弹出框；⑥ 悬浮「生成 N 张新候选」弹出抽卡设置浮层（数量 1–5、字数范围、重置，主按钮「生成新候选」）；⑦ 评分指示器锚在面板根。Q1–Q10 按设计稿推荐项执行（不开放编辑、不设 `⋯` 菜单、不启用框选 AI；抽卡设置与对话侧共用会话内记忆；数量与字数生效需同步改进文案与提示词条款）。**本条覆盖 docs/630「候选稿保持原样」、docs/611「阅读器为 chapter-content 专用」、docs/612「框选 AI 仅作品正文」的相应范围（同一要求以后者为准）。** 方案 `docs/649-candidate-reader-layout-plan.md`（v6；独立审核 `docs/649-candidate-reader-layout-plan-review.md`、`-review-2.md`、`-review-3.md`、`-review-4.md`）。**Q9 按设计稿推荐项执行**（默认取候选当前档位、零新增读取，浮层说明文案保持设计稿原文）；独立复审指出此前把备选方案（读取本章规划档）写成「按推荐项执行」不成立，已回退。已知局限与后续可选方案见方案 AD-6。**实现与验证状态（2026-12-18）**：实现已完成；类型检查、新增单元 11/11、新增浏览器 31/31、阅读器回归 45/45、受影响浏览器回归 105/105 通过；真实 Electron 已核对候选稿页面（顶栏 / 章首标签 / 结尾 / 改进浮层 / 抽卡设置浮层 / 阅读设置共用）。未执行项（真实模型发送、全量 tests/browser、Windows 真机）与既有失败见 `docs/649-candidate-reader-layout-verification.md`；本条不代表全部验收完成。
<!-- USER-2026-12-18-CANDIDATE-READER-LAYOUT END -->

<!-- USER-2026-12-17-AI-MARKDOWN-RICH BEGIN -->
> **2026-12-17 用户「UI设计审核通过，继续」：批准 AI 生成 Markdown 丰富元素设计稿（docs/647）。** 调研 `docs/647-ai-markdown-rich-research.md`；设计稿 `design/ai-markdown-rich/index.html`（说明 `design/ai-markdown-rich/README.md`；审核控制条、示例作品「青冥界」及全部样例内容不进入产品）。批准配置（按设计稿绘制，即 Q1–Q8 推荐项）：① 对话内图表默认渲染为**只读卡片**（沿用编辑器图表卡片规格，无编辑入口）；② 卡片右上角提供「查看源码」切换，hover / 聚焦显示；③ 流式期间先显示源码，静默 400ms 后绘制；④ 语法错误与组件加载失败显示**源码 + 一行提示**，不弹错误卡；⑤ AI 使用图表每条回复最多 2 张，仅在纯文本表达力不足时使用；⑥ 提示词覆盖 `chat.system`、`chat.system.compact`、剧作家模板与写工具字段描述；⑦ 等级体系 / 势力的纯文本字段本次不改（列为后续项）；⑧ 对话内公式 / 高亮 / 下划线本次不做。设定面板（世界观介绍、文风、金手指、伏笔等）渲染不改，只补提示词。本条不代表实现或验收已完成。
<!-- USER-2026-12-17-AI-MARKDOWN-RICH END -->

<!-- USER-2026-12-17-SIDEBAR-HEADER-ALIGNMENT BEGIN -->
> **2026-12-17 用户「选方案 C，并按图中方案继续」：批准左上角（系统窗口按钮 / 品牌行 / 新建对话 / 分类 Tabs）左边界对齐与图标规格统一设计（docs/646）。** 调研 `docs/646-sidebar-header-alignment-research.md`；设计稿 `design/sidebar-header-alignment/index.html`（审核控制条、基准线与树区占位条不进入产品）。批准配置（按设计稿截图）：① Tabs 采用**方案 C 胶囊轨道**（轨道高 34px、底板前景色 6%、左右内缩 10px、上下间距 20px），**覆盖** 2026-10-13 批准的左侧导航 v8「无外底板」条款；② Logo **24px**，以中心轴 x=24 居中，左缘不参与 16px 左对齐；③ 左基准线 16px 保留给系统窗口按钮可见左缘与「新建对话」图标盒左缘；④ 树区左缘**同步基准线**（容器左内边距 6 → 10px，整树右移 4px）；⑤ 入口名称「新对话」改为「新建对话」；⑥ 图标统一 16px / 线宽 2（窗控与新建对话一致）；⑦ 系统窗口按钮 `trafficLightPosition` 由 (14,14) 改为 (16,15) 并随缩放同步；⑧ 窗控按钮 28×28、图标 16px、按钮盒左缘 88 不变。方案 `docs/646-sidebar-header-alignment-plan.md`（独立审核 `docs/646-sidebar-header-alignment-plan-review.md`），用例 `docs/646-sidebar-header-alignment-test-cases.md`（独立审核 `docs/646-sidebar-header-alignment-test-cases-review.md`）。本条不代表实现或验收已完成。
<!-- USER-2026-12-17-SIDEBAR-HEADER-ALIGNMENT END -->

<!-- USER-2026-12-15-MENU-UNIFICATION BEGIN -->
> **2026-12-15 用户「批准，按推荐项实现」：批准菜单 / 下拉框 / 弹出菜单统一风格设计稿（docs/644）。** 调研 `docs/644-menu-unification-research.md`（含「图一」像素实测）；设计稿 `design/menu-unification/index.html`（阅读说明 `design/menu-unification/README.md`）。批准配置：① 禁止使用操作系统本地菜单与原生 `<select>` 下拉，全部自绘，且只能用图一这一种风格（容器 `--popover` 底 / 1px `--border` / 圆角 6px / 内边距 4px / 两层中性阴影；列表项行高 28px、字号 14px、图标槽 16px、项圆角 4px、1px 通栏分隔线）；② 悬停与键盘高亮 = 前景色 8%、按下 12%、选中 = `--primary` + 右侧 ✓、危险 = `--destructive`、禁用 = 40% 不透明度；③ Q1–Q8 取推荐项（系统菜单栏不纳入；Monaco 内置弹层用主题 colors + CSS 覆盖；悬停信息卡 / 预览卡不纳入；文本菜单「编辑器操作」改为统一风格子菜单；图标槽按菜单内是否有图标决定；分 P0/P1/P2 三阶段；原生文件 / 消息对话框与 `window.confirm` 不纳入；密度按图一实测 28px / 14px / 16px）。**本条覆盖 2026-10-13 批准的「文本右键菜单正式产品使用 Electron 原生菜单」（同一要求以后者为准）。** 方案 `docs/644-menu-unification-plan.md`（独立审核 `docs/644-menu-unification-plan-review.md`），用例 `docs/644-menu-unification-test-cases.md`（独立审核 `docs/644-menu-unification-test-cases-review.md`）。本条不代表实现或验收已完成。
<!-- USER-2026-12-15-MENU-UNIFICATION END -->

<!-- USER-2026-12-14-WORLDLINE-EMPTY BEGIN -->
> **2026-12-14 用户确认（ask_user）：修复「作品尚未生成世界线时点击进入世界线导致整个应用界面崩溃」。** 确认配置：① 零世界线时世界线面板显示**新增的空态引导**（「还没有世界线」+ 创建第一条世界线的入口），属于界面变更；② 修复范围 = **根因 + 错误边界**（面板级 + 顶层兜底），不含关闭链路加固与时间锚点成环的显式修复；③ 验证阶段可终止当前运行中的应用实例并重新构建，做真实 Electron 验证。依据 `docs/638-worldline-empty-freeze-research.md`；方案 `docs/639-worldline-empty-freeze-plan.md`（独立审核 `docs/639-worldline-empty-freeze-plan-review.md`），用例 `docs/639-worldline-empty-freeze-test-cases.md`（独立审核 `docs/639-worldline-empty-freeze-test-cases-review.md`）。本条不代表实现或验收已完成。
<!-- USER-2026-12-14-WORLDLINE-EMPTY END -->

<!-- USER-2026-12-14-WORLDLINE-EMPTY-UI BEGIN -->
> **2026-12-14 用户「UI设计稿通过，继续」：批准世界线空态引导与「世界线设置」弹窗的美化设计（docs/643）。** 设计稿 `design/worldline-empty-state/index.html`（v2；审核控制条与设计说明不进入产品）。批准配置：① 空态改为居中卡片（最大 520px）+ 时间线图形标记 + 三层文案（标题「还没有世界线」、说明「世界线记录客观发生的历史。事件、时期与角色变化都挂在这条线上。」、主按钮「＋ 创建第一条世界线」）+ 小字「创建后可设置历法、参考零点与时间基准。」；② 只读作品按钮禁用并显示「当前作品为只读，无法新建世界线。」；③ 弹窗字段与现有「世界线设置」完全一致（标题、关闭方式、提交语义不变），结构为标题+说明、基础/历法两组、可展开的时间基准映射、底部左危险操作右取消/确认，头尾固定中间滚动；④ 控件统一 32px 高、8px 圆角、细边，聚焦主色描边；⑤ 遮罩与阴影沿用产品现有变量。方案 `docs/643-worldline-empty-ui-plan.md`（独立审核 `docs/643-worldline-empty-ui-plan-review.md`），用例 `docs/643-worldline-empty-ui-test-cases.md`（独立审核 `docs/643-worldline-empty-ui-test-cases-review.md`）。本条不代表实现或验收已完成。
<!-- USER-2026-12-14-WORLDLINE-EMPTY-UI END -->

<!-- USER-2026-12-14-SELECTION-TOOLBAR-WIDTH BEGIN -->
> **2026-12-14 用户指令（附截图）：Markdown 编辑器里框选文字弹出的工具栏，不得因编辑器过窄被挤压，必须始终维持固定宽度；编辑器宽度小于工具栏宽度时，工具栏作为弹出浮层超出编辑器左侧或右侧；若某一侧已是 App 应用边界之外，则向另一侧仍在 App 界面内的一侧突出，使工具栏宽度始终恒定。** 同轮确认（ask_user）：① 覆盖全部选区工具栏——文本类双层卡片（格式 + AI）、作品正文单行工具栏、表格单元格文字卡片；② 「固定宽度」= 全部格式工具常显（不再折叠进「更多格式」），「输入修改要求」保持文字，宽度恒定。本条覆盖 docs/630 已批准的「窄编辑器折叠 / 紧凑」行为（同一要求以后者为准）。方案 `docs/641-selection-toolbar-fixed-width-plan.md`（独立审核 `docs/641-selection-toolbar-fixed-width-plan-review.md`），用例 `docs/641-selection-toolbar-fixed-width-test-cases.md`（独立审核 `docs/641-selection-toolbar-fixed-width-test-cases-review.md`）。已知限制：界面缩放 200% + 最小窗口时卡片比视口宽，左缘贴 App 左边界、右端超出视口不可点击（宽度恒定优先，不做 max-width）。本条不代表实现或验收已完成。
<!-- USER-2026-12-14-SELECTION-TOOLBAR-WIDTH END -->

<!-- USER-2026-12-11-MARKDOWN-WYSIWYG BEGIN -->
> **2026-12-11 用户「UI 审核通过,继续」，批准 Markdown 编辑器所见即所得（docs/630）设计稿 v23。** 来源为 `docs/630-markdown-wysiwyg-research.md` 与 `design/markdown-wysiwyg/index.html`（README 修订记录 v1–v23，均为用户同日逐轮修改）。范围：除作品正文（`ChapterContentPanel`）外的全部 `MarkdownEditor` 调用点；调研 Q1 按推荐排除章节候选稿与历史版本，Q2「创作要求」纳入所见即所得但不加框选工具栏、Enter 仍开始任务，Q4 非正文替换不写版本历史。批准配置（以 README v23 为准）：预览为 CodeMirror 6 可编辑实时预览（标记始终隐藏、块标记空格后渲染、格式提示与行左标注、表格渲染态逐格编辑）；框选弹出「文本格式 + AI」双层工具栏；表格「表格工具 + AI」双层卡片、单元格框选与整表框选、复制粘贴为独立表格、格内文字工具栏、远离表头时贴在所选单元格旁；Mermaid 图表渲染与「插入图表」；分屏按源码位置双向同步滚动；去掉顶部工具栏、底部状态栏、字数与评论数；「插入图表 | 代码 / 分屏 / 预览」图标按钮悬浮于编辑器内右上角，仅悬停或聚焦时显示；正文左右留白 44 px（窄面板 22 px）。**本批准覆盖上表「正文及长文本：外观配置和命令注册接入」对上述非正文编辑器预览视图的限制**：预览视图改用 CodeMirror 实时预览，代码 / 分屏左侧仍为 Monaco，`MarkdownEditor` 仍为同一 Web 组件，作品正文、候选稿、历史版本保持原样。审核控制条、示例文字、模拟 AI 输出不进入产品。按技术方案及独立审核 → 用例及独立审核 → TDD/code review → 真实 Electron 验证继续；批准不代表实现或测试通过。
<!-- USER-2026-12-11-MARKDOWN-WYSIWYG END -->

<!-- USER-2026-12-11-WORK-ENTRY-DRAG-DROP BEGIN -->
> **2026-12-11 用户「UI 设计通过，继续」，批准创建作品弹窗的标题下拉三种模式与拖入（docs/631）。** 来源为 `docs/631-work-entry-drag-drop-research.md` 与 `design/work-entry-drag-drop/index.html`（含四轮审核修改）。批准配置：① 标题可下拉：悬停或点击标题弹出「创建作品 / 打开作品 / 导入作品」，标题右侧有向下箭头小图标，选择后切换模式；② 方框文案按模式：创建「选择或拖入文件夹」（文案不含文件，但实际仍可打开和拖入作品文件，按内容自动切换）、导入「选择或导入文件夹、作品文件」、打开「选择或拖入作品文件夹」；③ 无论在哪种模式，都按打开或拖入的文件夹或文件内容识别并切换到实际模式；不能用的内容不切换模式，只显示「不能使用」；④ 作品名称下方的大方框是放置区，拖入未松开时整块高亮；已有选择时同样可拖入并直接更换；⑤ 拖入的文件夹或文件交给预加载取路径后走主进程校验。用户未回答的十个问题按设计稿推荐项执行：打开模式文案取「选择或拖入作品文件夹」；文件是作品清单或位于作品文件夹内判定为打开作品，其余文件为导入；已有选择时手动切换模式清空选择；打开作品模式隐藏 AI 起名、暂不起名仅创建模式可用；Windows/Linux 三种模式都显示「选择文件夹」「选择文件」；标题下拉悬停或点击都打开并支持键盘；多个文件作为一个导入来源；混合拖入只提示不做选择；本次加入 EPUB 解析（MOBI/AZW 仍不支持）；多个文件的建议书名取共同父文件夹名。审核切换条与示例数据不进入产品。按技术方案及独立审核 → 用例及独立审核 → TDD/code review → 真实 Electron 验证继续；批准不代表实现或测试通过。
<!-- USER-2026-12-11-WORK-ENTRY-DRAG-DROP END -->

<!-- USER-2026-12-11-REVISE-CURRENT-VERSION BEGIN -->
> **2026-12-11 用户「UI审核通过,继续」，批准创作流程「这一版如何继续？」面板的「告诉 AI 怎么改」输入框（docs/629）。** 来源为 `docs/629-revise-current-version-research.md` 与 `design/revise-current-version/index.html`（含三轮审核修改，v4）。批准配置：① 推荐任务 A–E 下方常驻一条输入框样式的入口，文案「告诉 AI 怎么改…」（待认可与已认可相同），笔形图标与 A–E 序号同为灰色；② 点击后原地展开为完整输入框，没有填写任何内容时点击输入框以外的任何地方即收起，已有内容时保持展开；③ 多产物时显示「修改范围」勾选标签，默认全选，至少保留一个；④ 输入框与 AI 对话输入框一致：支持 `@` 引用与「＋」插入引用、全部 AI 输入框快捷键（跟随用户绑定）、复制剪切粘贴与拖入实体卡片；⑤ 不显示「不会认可当前版…」提示，提交后不认可当前版，走「修改已有内容」任务，AI 改完再弹出本面板；⑥ 删除次级行原「修改要求」入口。
<!-- USER-2026-12-11-REVISE-CURRENT-VERSION END -->

<!-- USER-2026-12-11-CHAT-WORKFLOW-BAR-REMOVAL BEGIN -->
> **2026-12-11 用户指令：去掉对话面板顶部的「创作进度」提示栏。** 同轮范围确认：对话面板内全部去掉（新对话空态页与有消息的会话顶部都不显示）；`StoryWorkflowBar` 组件保留、不再被调用；侧栏「创作进度」入口、内容区创作进度面板与创作进度数据接口不变。方案 `docs/632-chat-workflow-bar-removal-plan.md`（独立复核 `docs/632-chat-workflow-bar-removal-plan-review.md`），用例 `docs/632-chat-workflow-bar-removal-test-cases.md`（独立复核 `docs/632-chat-workflow-bar-removal-test-cases-review.md`），code review `docs/632-chat-workflow-bar-removal-code-review.md`。本条不代表实现或验收已完成。
<!-- USER-2026-12-11-CHAT-WORKFLOW-BAR-REMOVAL END -->
<!-- USER-2026-12-10-CUSTOM-WIZARD-TAGS BEGIN -->
> **2026-12-10 用户「通过，按推荐项开始实现」，批准创作向导自定义标签（docs/628）。** 来源为 `docs/628-custom-wizard-tags-research.md` 与 `design/custom-wizard-tags/index.html`（含四轮审核修改）。批准配置：① 题材、题材子类、背景、风格、情节五类标签行末尾各有一个 [+] 胶囊按钮（虚线边框、比标签更暗的灰色、加号居中、宽度约 51px），点击弹出浮框填写名称；② 自定义标签外观与内置标签完全一致（单层边框、不用虚线），悬停时右上角出现 [×]，点击删除，已选则同时取消选中；③ 添加后自动选中；④ 选中任意具体题材（内置或自定义）都显示子类行，可为该题材添加自定义子类；删除自定义题材时其子类一并删除，不二次确认；⑤ 自定义标签持久化在用户本地配置（`state.json` 的 `settings.creationWizard.customTags`），重开应用与向导仍在；⑥ 自定义题材/标签不参与模板筛选，模板只按选中的内置条件过滤；⑦ 名称上限：题材 ≤50 字、标签 ≤30 字，每类最多 100 个；重名、空值、超长在浮框内提示。频道、篇幅不加自定义。审核场景条与示例数据不进入产品。按技术方案及独立审核 → 用例及独立审核 → TDD/code review → 真实 Electron 验证继续；批准不代表实现或测试通过。
<!-- USER-2026-12-10-CUSTOM-WIZARD-TAGS END -->
<!-- USER-2026-12-10-DEFER-TITLE BEGIN -->
> **2026-12-10 用户（附 AI 起名菜单截图）要求：① AI 起名菜单加「暂不起名」，留到创作流程中由 AI 根据主题、设定、世界观、剧情起名；选中后作品名称输入框显示「暂不起名」与简要说明并不可编辑；② 创建作品对话框中所有展开列表的选项悬停时高亮。** 同轮选择：AI 给出候选书名与理由、作者选定后才改名；作品先叫「未命名作品」（重名加序号）；输入框右侧 × 取消暂不起名（选快速起名 / 按要求起名也取消）；悬停高亮原选 `--accent`，方案审核算得其在玄墨主题下对比度仅 1.046:1，用户同日改选「前景色 8% 叠加」。方案见 `docs/627-defer-title-plan.md`。按技术方案及独立审核 → 用例及独立审核 → TDD/code review → 真实 Electron 验证继续；记录不代表实现或测试通过。
<!-- USER-2026-12-10-DEFER-TITLE END -->
<!-- USER-2026-12-10-CREATE-MODE-MENU BEGIN -->
> **2026-12-10 用户「UI审核通过,继续」，批准创建作品按钮的「创作向导 / 对话创建」菜单（docs/626）。** 来源为 `docs/626-create-mode-menu-research.md` 与 `design/create-mode-menu/index.html`。批准配置：① 「创建作品」对话框选了空文件夹且主按钮可用时，主按钮右侧显示 ▾，鼠标悬停（或聚焦后按 ↓）向上弹出菜单「创作向导 / 对话创建」；打开作品、导入作品与不可用的按钮没有菜单；② 直接点击主按钮或在名称框按 ↩ 等同「创作向导」，流程不变，向导生成的提示词首行写上书名「我想创作一部新小说《作品名》，请带我一步步完成它。」；③ 「对话创建」关闭对话框、新建对话、聚焦 AI 对话输入框，填入「我想创作一部新小说，书名是《作品名》，请带我一步步完成它。」（从题材卡进入时第二行加「题材：…」），不自动发送，首条消息发送时在所选文件夹建书；输入框已有草稿时先确认替换。三个审核问题按设计稿推荐项执行（加 ▾；模板文字如上；点击 = 创作向导）。审核开关与示例数据不进入产品。按技术方案及独立审核 → 用例及独立审核 → TDD/code review → 真实 Electron 验证继续；批准不代表实现或测试通过。
<!-- USER-2026-12-10-CREATE-MODE-MENU END -->

<!-- USER-2026-12-09-UNIFIED-WORK-ENTRY BEGIN -->
> **2026-12-09 用户「UI审核通过,继续」，批准创建作品入口合一（docs/625）。** 来源为 `docs/625-unified-work-entry-research.md` 与 `design/unified-work-entry/index.html`（含三轮审核修改）。批准配置：① 「创建作品」类入口（侧栏按钮、`file.new`、对话首屏创建卡与题材卡、输入框作品菜单「创建作品」）先弹对话框：作品名称输入框 + 选择此电脑上的文件夹（「打开」按钮，打开文件夹图标；已选后为「更换」）+ 取消/主按钮；② 按所选文件夹识别：空文件夹→标题与主按钮「创建作品」，不显示识别标签与说明，点击后进入创作向导，首条消息发送时直接在该文件夹建书、不再选目录；玄印作品→标题与主按钮「打开作品」，名称为空时填入作品书名，点击后打开并在侧栏定位；可导入小说文件→标题与主按钮「导入作品」，自动填写书名，点击后以该文件夹为来源进入导入向导；其他内容→不可用；③ 作品名称输入框右端 ✦ AI 起名按钮：直接点击 = 快速起名，悬停弹出「快速起名 / 按要求起名」，按要求起名弹出多行输入浮窗；打开作品时隐藏。用户未回答的三个问题按设计稿推荐项执行：导入保存位置维持现状（保存时另选空目录）；EPUB/MOBI 识别但标注暂不支持，仅含这两种时不可用；小说书名仅在名称为空或仍为上次自动填入值时填写，作品书名仅在名称为空时填写。侧栏「导入作品」、菜单「打开作品」（⌘O）/「导入作品」与对话中 AI 发起的建书保持原流程。审核切换条与示例数据不进入产品。按技术方案及独立审核 → 用例及独立审核 → TDD/code review → 真实 Electron 验证继续；批准不代表实现或测试通过。
<!-- USER-2026-12-09-UNIFIED-WORK-ENTRY END -->

<!-- USER-2026-12-08-CHAT-MESSAGE-TONE BEGIN -->
> **2026-12-08 用户「UI 审核通过，继续」，批准 AI 对话消息降噪与失败色调（docs/622）。** 来源为 `docs/622-chat-message-tone-research.md` 与 `design/chat-message-tone/index.html`。批准配置：① 技术性原文（JSON、调用栈、纯英文报错）不在对话界面渲染，显示中性文案「内部步骤未完成」，原始数据仍可通过「复制原始数据 / 复制错误详情」取得；② 消息类红字统一改为淡灰 `muted-foreground`（工具行失败摘要与 ✕、回合失败卡、子代理中断行、候选面板提示、换一批字数错误、任务导航错误）；③ 带 ⚠ 的提示用警告黄 `text-warning`；④ 回合失败卡标题「生成失败」改「生成未完成」并改用中性卡样式；⑤ 语义徽标、失败圆点、删除标签与停止按钮保持红色。范围仅展示层：不改模型侧工具结果、不改回合终态判定、不改服务层返回。按技术方案及独立审核 → 用例及独立审核 → TDD/code review → 真实 Electron 验证继续；批准不代表实现或测试通过。
<!-- USER-2026-12-08-CHAT-MESSAGE-TONE END -->

<!-- USER-2026-12-07-CUSTOM-LOCAL-LLM BEGIN -->
> **2026-12-07 用户指令：自定义文本模型接入本地部署 LLM。** 目标：自定义 LLM 模型支持本地部署的模型接口；支持 HTTP（非 HTTPS）协议的 baseURL；可在本地电脑安装 ollama + 小参数开源 LLM 做 E2E。已确认决策：① 任意 http 主机放行，对话框在 http 时提示明文传输；② 自定义文本模型 API Key 可留空，保存后仍以占位符形式展示（实际为空）。范围仅「自定义供应商 + TEXT」，预设供应商与文生图不变；更换供应商/协议/端点/类别且未输入新 Key 时新授权一律无 Key，不沿用旧 Key。此指令覆盖本文与 `docs/02-product-design.md` 中「HTTP 仅本机回环」「Key 必填」的旧约束（同一要求以后者为准）。调研与方案 `docs/620-custom-local-llm-research.md`（独立审核 `docs/620-custom-local-llm-research-review.md`），用例 `docs/620-custom-local-llm-test-cases.md`（独立审核 `docs/620-custom-local-llm-test-cases-review.md`），验证 `docs/620-custom-local-llm-verification.md`。本条不代表实现或验收已完成。
<!-- USER-2026-12-07-CUSTOM-LOCAL-LLM END -->

<!-- USER-2026-11-29-WORLDLINE-CANVAS-POLISH BEGIN -->
> **2026-11-29 用户「UI 设计通过，可以按图中的配置进行代码实现」，批准世界线时间线画布美化（docs/614）。** 来源为 `docs/614-worldline-canvas-polish-research.md` 与 `design/worldline-canvas-polish/index.html`（第 5 轮）。批准配置：① 背景标点开，**圆点**，家族框**不**遮住标点；② 事件刻度开，**仅关键**（重要程度 3）；③ 卡片阴影开，**标准档**（不用「更强」）；④ 刻度延伸线开。附加约束（审核各轮）：阴影只用中性投影，不得有彩色外发光、内发光或亮边；阴影作用于时间线卡片（含悬停加深、选中/悬停外圈叠加、层叠父事件下层纸片）及子事件已展开的家族框外沿，事件表格与时间点不变；玄墨「禁投影」约定对时间线卡片与家族框开例外，其他界面不变；刻度延伸线为 1px 背景虚线，从标尺下沿纵向贯穿画布，位于时期条与时间轴之下（时期条改为不透明同色）；悬停标尺刻度日期时，该日期与其延伸线同时高亮（中性前景色，区别于事件色的悬停胶囊）；背景标点格距为相邻刻度像素间距的整数等分（约 40px），每条刻度线上都有一列标点，平移、缩放后保持对齐。审核开关栏与示例数据不进入产品。按技术方案及独立审核 → 用例及独立审核 → TDD/code review → 真实 Electron 验证继续；批准不代表实现或测试通过。
<!-- USER-2026-11-29-WORLDLINE-CANVAS-POLISH END -->

<!-- USER-2026-11-29-READER-FONT-DOWNLOAD BEGIN -->
> **2026-11-29 用户「UI 审核通过，可以继续」，批准阅读设置正文字体下载 v4。** 来源为 `design/reader-font-download/index.html`（v4）与 README：原生下拉框换为自绘分组列表；未安装的开源（OFL 1.1）字体可点击，点击即从官方发布地址下载并校验指纹，进度在该行（起点固定于 12 点、终点随百分比顺时针增长的圆环 + 百分比），收起后选择框下显示进度条与取消；成功后列表不收起，该行变为已选中并显示「已安装」；失败弹出对话框（原因 + 重试）。商业字体不显示、不列出（本机已装的仍列入「本机字体」）。用户未答存放位置，按默认存于应用数据目录、不写系统字体目录。仅在点击时联网，不影响离线启动、不新增 HTTP 监听。按技术方案及独立审核 → 用例 → TDD/code review → 真实 Electron 验证继续；批准不代表实现或测试通过。
<!-- USER-2026-11-29-READER-FONT-DOWNLOAD END -->

<!-- USER-2026-11-29-SELECTION-AI-TOOLBAR BEGIN -->
> **2026-11-29 用户“UI 设计通过，可以继续”，批准正文框选 AI 助手工具栏 v9。** 来源为 `docs/612-selection-ai-toolbar-product.md`、`docs/612-selection-ai-toolbar-research.md` 与 `design/selection-ai-toolbar/index.html`（v9）：作品正文编辑/分屏/预览框选后选区下方工具栏（添加评论 · 输入修改要求 · 润色 · 扩写 · 续写 · ⋯）；修改要求输入框（宽 560 px，↑↓ 移动光标，默认高亮润色，⌘↑↓/Alt+↑↓ 选择功能，@ 引用与模型选择，无作品选择/模式/发送）；底部处理框（只显示 AI 消息，停止/继续）；结果框放弃/重试/替换；替换前后各记历史版本并可撤销；版本历史显示原因标签。用户附加要求：润色、扩写、缩写、续写、重写等修改除本章上下文外，还要参考小说主题、角色、设定、世界线、叙事线、大纲。产品设计 §9 未答问题按设计稿默认执行（仅作品正文；续写为原文 + 续写写回；总结保留替换；去掉标准/计划模式；框选时隐藏原选区评论圆钮）。添加评论直接复用现有 CommentComposer 与评论流程；正文仍复用真实 MarkdownEditor/Monaco/CommentablePreview。按技术方案及独立审核 → 用例及独立审核 → TDD/code review → 真实 Electron 验证继续；批准不代表实现或测试通过。
<!-- USER-2026-11-29-SELECTION-AI-TOOLBAR END -->

<!-- USER-2026-10-25-NOVEL-IMPORT BEGIN -->
> **2026-10-25 用户“UI 设计审核通过，可以继续”，批准导入作品 v4。** 来源为 `docs/novel-import/02-product.md`、`04-ui-design.md` 和 `design/novel-import/approval-v4.json` 绑定的 HTML：普通来源复选框、补全卡片始终展开、真实设定分类与文件图标、AI 识别等待、三类冲突与正文逐处批准。继续技术方案及独立审核 → 本任务定向用例及独立审核 → TDD/代码审核 → 本任务定向验证。**用户明确禁止全量测试，本任务不运行全仓测试。** 仍复用真实工作台/业务面板，批准不代表实现或真实平台验证通过。
<!-- USER-2026-10-25-NOVEL-IMPORT END -->

<!-- USER-2026-10-13-CONTENT-DRAWER BEGIN -->
> **2026-10-13 用户“UI 交互审核通过，可以继续”，批准右侧内容抽屉设计。** 来源为 `design/content-drawer/product-design.md` 和对应 HTML：收放期间完整宽度及布局固定、向右平移与裁切，沿用左侧曲线和时长；快速换向、状态保活、焦点、窄窗口及 resize 边界按设计落实。本范围覆盖原总体显隐动画不得修改的限制，继续复用真实 DashboardShell、Group/Panel、ContentTabs、29 类面板和 MarkdownEditor。按技术方案及独立审核、用例及独立审核、TDD、code review、回归和实际目标验证自动推进；批准不代表实现或测试通过。
<!-- USER-2026-10-13-CONTENT-DRAWER END -->

<!-- USER-2026-10-13-SIDEBAR-NAVIGATION BEGIN -->
> **2026-10-13 用户“UI 设计审核通过，可以继续”，批准左侧导航 v8。** 实施来源为 `design/sidebar-navigation/product-design.md`、对应 HTML 与正式技术方案：五分类 Tabs、真实作品分组折叠、品牌、入口及图标/身份色、条件渐隐、场景/试验场单行入口与固定形态抽屉。此范围覆盖下表导航原排版和收放动画的限制；仍复用真实 SidebarTree、DashboardShell、Group/Panel，保留真实业务查询、操作与右侧面板。ChatPanel/ContentTabs 仅允许 caption 恢复入口联动，不改业务渲染。按独立方案审核、用例审核、TDD、code review、回归和实际目标验证继续，无须重复 UI 批准；批准不代表测试通过。
<!-- USER-2026-10-13-SIDEBAR-NAVIGATION END -->

<!-- USER-2026-10-13-TEXT-CONTEXT-MENU BEGIN -->
> **2026-10-13 用户“UI 设计审核通过，可以继续”，批准文本右键菜单修订稿。** 依据 `design/text-context-menu/product-design.md` 与对应HTML：覆盖已有可选文本，引用追加现有草稿不发送；非输入框/非编辑文字无撤销重做；用户聊天消息部分/整段选区可复制。真实产品复用Web组件并使用Electron原生菜单。按独立方案审核、用例审核、TDD、code review和实际验收继续；此批准不代表已完成实现或测试。
<!-- USER-2026-10-13-TEXT-CONTEXT-MENU END -->

<!-- USER-2026-10-12-CHAT-EMPTY-STATE BEGIN -->
> **最新批准（2026-10-12）：用户“UI 审核通过，可以继续”，批准 AI 对话首屏 v3.4。** 对纯净空态允许采用 `design/chat-empty-state/product-design.md` 与对应 HTML 的中央 Logo/标题/七卡、底部输入框、双主题和悬停动画；四功能卡同尺寸、左图标固定，宣纸右图暖黄灰，题材入口预选原创作向导，三功能入口填入提示词。此范围覆盖下表对话行“保留原排版”的空态限制；消息/业务状态仍保留原真实 React、同一 composer 及原向导，不将 HTML 或模拟数据导入产品。无模型可准备草稿但发送禁用。方案、用例、代码审核和真实目标验证仍按 AGENTS.md 顺序执行。实施记录见 `docs/reviews/2026-10-12-chat-empty-state-plan.md`，此批准不代表实现或验收已完成。
<!-- USER-2026-10-12-CHAT-EMPTY-STATE END -->

<!-- USER-2026-10-08-CANCEL-BACKUPS CURRENT-SCOPE BEGIN -->
> **当前范围（2026-10-08）：用户取消全部备份功能。** 最新用户scope覆盖下面“目录/备份/恢复”：仅备份/从备份恢复撤销；正常迁移/重定位、异常草稿恢复/导出、writer lease及其它已批准UI保持。原边界全文保留，旧备份字样不能复活功能。
> 活动清单：[acceptance-active-scope.json](acceptance-active-scope.json)；原文和退役明细：[backup-scope-retirement.json](backup-scope-retirement.json)。此处不声明实现完成或验收通过。
<!-- USER-2026-10-08-CANCEL-BACKUPS CURRENT-SCOPE END -->

批准日期：2026-10-07（Asia/Shanghai）。用户明确批准 UI v0.13，基线提交 `6f79382a86f1cb2f81b3b3936492fa6dc66bb8cb`；Web 基线 `55a62560dc4818143469abb12717a23c752ade8c`。本记录绑定所有前序设计变更，并允许依原顺序推进后续工作。

## 实现的两个来源

| 范围 | 唯一实施来源 | 可修改范围 |
| --- | --- | --- |
| 总体两栏/三栏、比例和显隐动画 | Web `DashboardShell.tsx` | 系统窗控/导航插槽、拖拽区、平台安全间距；不能重写原分栏 |
| 完整左导航及账户菜单 | Web `SidebarTree.tsx` | 本地资料替代在线身份、账户菜单增加设置、顶部桌面控制；保留作品/会话树与全部入口 |
| 对话、全部交互卡片和 AI 输入框 | Web `ChatPanel.tsx`、`components/chat/*` | IPC 通信、本地模型/目录门控及 Logo；保留原排版、引用 chip、问答/抽卡占槽、队列/停止/草稿 |
| 右内容区和全部业务面板 Tab | Web `ContentTabs.tsx`、`components/content/registry.tsx` | 本地数据适配；原 29 类面板及业务操作全部保留 |
| 正文及长文本 | Web `MarkdownEditor`、Monaco、评论/自动保存组件 | 外观配置和命令注册接入，不重挂载丢选区/撤销/草稿 |
| 桌面专属交互 | 已批准 UI v0.13、产品 v0.12、补充契约 v0.5 和本次用户说明 | 原生菜单/窗控/两平台布局、设置全部配置、目录/备份/恢复、模型与用户编辑、快捷键逐项实现 |

设计原型仅为桌面新增区域的审核媒介，禁止把其模拟工作台作为正式实现。禁止把示例作品、对话、作者、Key、精选示例型号、虚构空间大小、模拟成功状态、UI 版本号、调试工具条带入产品。主题图仍使用无文字占位示意；合理字段名、说明、错误及空态不是应删除的演示内容。

## 逐条执行与验证

`requirements-traceability.json` 记录要求、设计依据、实施模块、测试 ID 与状态；`migration-map.json` 覆盖上游 29 面板、98 工具、121 路径、65 服务和54数据模型，逐项记录本地迁移或平台专属排除。列表完整性检查只证明未漏项，业务成功必须由对应测试另证。

每轮实现更新实际路径和结果。正式验证使用真实 Electron，运行真实原组件：鼠标拖拽/点击/滚动，键盘和输入法，关闭重开，离线落盘与目录迁移；macOS/Windows 各自执行原生验收。截图按同样数据/尺寸/主题与 Web 比较，允许差异仅限上表。

本次批准已解除 UI 阶段门。下一阶段依次完成技术方案审核、测试用例审核、TDD 和代码审查；无须重复 UI 批准。未具备真实供应商端点或目标机器的项目据实保留待验收，不能拿 mock 或风格切换冲抵。
