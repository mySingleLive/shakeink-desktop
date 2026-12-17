# UI 批准与实施边界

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
