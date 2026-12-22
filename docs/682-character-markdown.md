# 682　角色面板复用通用 Markdown 编辑器

## 技术方案

1. 以文风的多字段布局为准。将 SettingContentEditor 中 BigTextarea 传给 MarkdownEditor 的 live 与 className 提取成共用参数，保留原来的 h-full min-h-[320px]、默认预览、代码和分屏、设定类选区工具。世界观介绍是单编辑器占满余高，使用相同的通用外观。保持文风、世界观和通用编辑器行为不变。
2. 删除 CharacterMarkdown 编辑器封装。资料、观念、弧线（含阶段属性和关系快照）、关系列表和弹窗、只读详情、旧文与草稿预览均直接渲染 MarkdownEditor。字段层只管标题、空值、超限反馈、定位和失焦保存。只读内容传 readOnly，禁止写入。可编辑字段把本书 novelId 交给与文风相同的 setting 选区工具。评论接口没有角色目标，不用角色 ID 冒充设定或世界观。
3. 删除角色对编辑器、表格、工具栏、聚焦和字数的专属样式、逐字段高度及独立计数。按文风的字段间距放置正文，避免给独立编辑区叠加卡片。保留角色的导航、基本资料、弧线和关系等业务结构，保留原有字段校验、撤销、暂存和只读边界。非 Markdown 输入不改。
4. 独立审核方案及用例后，先在现状验证失败，再改代码、独立审查、执行回归和隔离的真实 Electron 验证。只使用临时虚构作品。

方案独立审核通过。按审核意见，对比文风实际父容器和编辑器尺寸，验证双向关系和窄栏，保留焦点在字段内部移动时不触发额外保存的保护。

## 测试用例

- 682-1　在 Chromium 挂载真实文风设定和角色面板，使用相同 Markdown 和可用宽度，比较宣纸、玄墨下的高度、边框、背景、正文留白与排版、工具栏相对位置和聚焦态。覆盖宽窄栏，检查表格、分组和横向溢出。不得出现角色专属计数、外框或自动增高配置。
- 682-2　逐页核对身份、心理（含观念）和能力的可编辑字段都有设定选区工具、默认预览和标准视图按钮。实测框选格式工具、中文输入、超限提示与拦截、撤销、分屏与预览切换、合法暂存，禁止角色发起错误的评论请求。
- 682-3　检查阶段描述、属性变化和阶段关系介绍，以及关系列表和双向编辑弹窗共用同一配置。验证超限不截断，修正可暂存。展开原有经历、查看只读角色、折叠阶段、草稿及人物关系详情时不能写入。保留已有交互回归。
- 682-4　执行类型检查、构建、单元与集成测试、受影响的浏览器套件。本机真实 Electron 用隔离数据检查人物描述聚焦后工具栏位于内部，模式切换、弧线与关系可用。记录遇到的现有失败和未测平台。

用例独立审核通过。文风用有效的设定评论目标，角色请求单独核查。对照实际尺寸与位置，原先要求自动增高的断言改为核对通用布局与输入完整性。

## 实现与验证

2026-12-22，macOS arm64。修改前 4 项针对性测试均复现差异。宣纸宽栏下，人物描述正文的水平留白为 0，文风为 44 px。聚焦时角色工具栏上沿高于编辑区约 52 px，文风在框内约 9 px。弧线和关系弹窗也缺少设定选区工具。

所有角色长文本现在直接使用 `MarkdownEditor`。[共用配置](../src/components/content/setting-markdown.ts)由文风和角色共同引用。[表单字段](../src/components/content/CharacterField.tsx)仅负责字段标题、空值、超限反馈、定位和失焦保存。移除角色及关系对通用编辑器内部的样式覆盖。既有的世界观、通用编辑器源码、数据结构和上游 Web 项目均未改动。

代码独审指出最小高度可能失效。补测短文发现，文风和角色切换到代码后，输入区都只有 5 px 高。通用外框的 `min-height: 0` 优先于 Tailwind 层内的尺寸声明。两边共用的 `min-h-[320px]!` 使文风原先声明的最小高度在所有视图中生效。短文本也会保留这一高度。三种视图的等高、可用性和样式对照已通过复审。

| 验证 | 结果 |
| --- | --- |
| 真实 Electron | 使用临时账号与临时作品，在 [宣纸窄栏](682-character-markdown-evidence/profile.png) 和 [玄墨宽栏](682-character-markdown-evidence/profile-ink.png) 点击人物描述。实际拖动分栏，切换代码、分屏和预览。核对两个展开阶段、关系列表以及单向和双向编辑弹窗。无页面异常。 |
| Chromium | 相关用例 136/136 通过。强化同宽主题和标题标记的对照后，角色资料、弧线和人物关系三组复跑 28/28 通过。使用真实组件，接口和桌面桥接为测试夹具。图片预览测试曾在菜单焦点返回前连续发送缩放按键，现等待焦点返回，保留原有缩放边界断言。 |
| 角色、关系、选区和 Markdown 单元及集成 | 184/184 通过。 |
| 静态检查与构建 | TypeScript、涉及的 17 个文件 Next.js Core Web Vitals 检查、桌面构建及 Next.js 静态生产构建通过。 |

宣纸窄栏聚焦二级标题时，左侧 H2 行标可能部分被裁切。角色和文风的行标、外框和留白规则一致，未增加角色特例。未执行 Windows 实机、安装包验证或真实模型请求。

### 全仓单元与集成回归

本轮全仓共报告 6,537 项，通过 6,516，失败 21（含按文件统计的中止项）。复跑单独统计。

- 5 条失败记录涉及回环访问、系统签名工具和用户目录临时文件。沙箱外分别复跑本机模型 9/9、图片资源 12/12、macOS 发布 18/18、作品路径 27/27 通过。
- 其余 16 项与[上次全仓验收](680-image-preview-verification.md)记录的范围一致。8 个测试文件串行复跑 49/65 通过，失败名称与本轮全仓对应 16 项完全相同。涉及导入字段与提示词快照 3 项、打包资源 4 项、原生消息框清单 1 项、主进程和维护迁移窗口测试夹具 8 项。未修改相关实现及期望值。

### 复跑命令

```sh
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=2 --test-timeout=160000 tests/unit/{character*,relationship*,markdown*,selection-ai}.test.ts tests/integration/{character*,relationship*}.test.ts
node --import tsx --test --test-concurrency=2 --test-timeout=160000 tests/browser/{character-*,relationship-*,arc-stage-chapter-picker,markdown-live-panels,markdown-live-chrome,markdown-live-split,markdown-live-format}.test.ts
node node_modules/typescript/bin/tsc --noEmit
node scripts/build-desktop.mjs
env NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next build
node scripts/verify-character-panel.mjs --markdown
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=3 --test-timeout=140000 tests/unit/*.test.ts tests/integration/*.test.ts
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=1 --test-timeout=140000 tests/unit/{novel-import-roster-ai,novel-import-scene,novel-import-wizard-prompt,release-optimization,renderer-prompts,root-maintenance-main-review,root-maintenance-window-review,root-relocation-navigation-100-review}.test.ts
```
