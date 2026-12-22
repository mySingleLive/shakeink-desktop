# 686　各面板统一使用通用 Markdown 编辑器

## 方案

按 Markdown 输入和实际渲染方式核对面板。世界线事件编辑中的「事实正文」在 MarkdownPreview 和自制 contentEditable 段落编辑器之间切换。等级体系介绍和规则、伏笔内容和备注、设定概念解释、叙事规划讲述意图、创作要求等虽使用 MarkdownEditor，仍有独立高度、额外边框、限制视图或自动增高配置。

1. 复用文风多字段和世界观单编辑区的共用参数。多字段按文风保留 320 px 最小高度，单编辑区按世界观占满剩余空间。直接渲染 MarkdownEditor，统一默认实时预览、工具栏和代码 / 分屏 / 预览视图。清除面板自己的编辑器样式、固定高度、按字数改高、仅预览、内容自增高等配置。
2. 世界线表格和时间线事件编辑共用同一个事实字段。移除 ParagraphEditor 及其专属输入、粘贴、撤销和样式。保留事件编辑的新增正文、草稿、手动保存、取消、只读限制和浏览态搜索。核对工具层与卡片的键盘、滚动和焦点行为。
3. 保留真实业务上下文。作品 ID 和选区操作沿用字段原有类型，等级体系和事件事实按设定文本接入。仅在已有可用评论目标时传评论目标。保留创作要求的提交命令、样文和伏笔手动保存、内容只读状态和生成时保护。使用相同布局参数整理创作简报和实时预览。
4. 章节正文、候选稿、历史版本已直接使用统一 MarkdownEditor 的作品阅读与评审能力，无独立实现。保留已批准的正文阅读、引用、评审和版本流程。普通文本框、消息输入、评论、搜索及 MarkdownPreview 等静态展示没有 Markdown 编辑入口，不改为编辑器。仅改桌面仓库。
5. 先独审方案与用例，再复现、实现、独立代码审查并验证。保留其他工作区改动，测试只用临时作品。

方案独审通过。清空事实正文应保留编辑器和撤销历史。等级体系两处入口均要传作品上下文。按 630 保留创作要求的 Enter 提交及不启用选区操作。

## 用例

- 686-1　对照文风多字段、世界观单编辑区的真实 MarkdownEditor。核对两种主题、宽窄栏、工具栏、默认实时预览、切换三视图、外框、正文宽度及留白。概念解释长度跨过 300 字、规划讲述意图、创作要求、创作简报、样文与动态预览不应再有单独的尺寸覆盖。原选区类型、评论、草稿、只读与 Enter 命令保持可用。
- 686-2　等级体系两处总览和伏笔的短文、长文、输入、切换视图、撤销、选区与保存。将针对旧增高模式的断言改为核对共用布局及内部滚动，保留内容完整性、状态及工具交互验证。
- 686-3　世界线表格和时间线编辑已有事实及新增事实。点击、清空、重新输入、撤销、粘贴和中文输入，查看 Markdown 标记与源码、点击工具栏和弹层、保存后重新打开、取消及只读。旧的段落 DOM 和换行假设改为核对通用编辑器的实际文本与交互。
- 686-4　先复现差异，再执行改动和独立审查。检查各面板的调用点和样式，执行单元、浏览器、类型检查和生产构建，使用隔离的桌面应用核对真实窗口。区分测试接口、实机结果和未覆盖环境。

用例独审通过。长文要验证滚动到底及内容完整，工具浮层操作应保留编辑状态。核对创作要求在视图切换、表格、提交与忙碌状态下的行为。

## 实现与验证

2026-12-22，macOS。修改前的五组布局对照均发现差异。文风短文最小高度为 320 px，概念解释、讲述意图、创作要求和伏笔内容分别为 224、218、210、256 px。规划区的按钮样式也覆盖了工具栏。现由[共用参数](../src/components/content/setting-markdown.ts)统一提供两种布局。世界线删除了原有的 ParagraphEditor。各面板不再设置独立的视图列表、增高选项或工具栏外观。等级体系的介绍与规则也支持代码和分屏，创作简报和动态预览仍为只读。

补充方案、测试及实现通过独立审核。实测并修复了三个交互问题。

- 长文编辑器高于外层表单时，选区操作可能出现在可视区域之外。通用选区工具按实际滚动容器定位。短文仍在框内显示操作，长文测试覆盖滚动到处理、替换和撤销区域。
- 创作要求里用 Enter 选图表曾触发一次任务提交。提交事件只处理表单本身的输入，图表菜单现在仅插入所选图表。
- 时间线的画布在超高卡片增高时会把光标拉出视野。画布现在跟随插入点，空行无光标矩形时按所在行定位。40 段正文和窄窗连续 11 次换行均保持光标可见，避开小地图。表格的代码视图和时间线的分屏视图直接保存，均核对请求与读回内容。

### 验证范围

- 相关单元和集成测试 432 项通过。浏览器测试按用例名去重后 711 项通过，包括 71 项世界线卡片编辑和 143 项画布、缩放及小地图回归。浏览器用例采用 Chromium、合成数据和测试接口。宣纸、玄墨各验证 1100 和 455 px 两种容器宽度下的文风对照。长文按实际文本与文风比较，不强制固定高度。
- 类型检查、Next.js 生产构建及本次涉及文件的空白检查通过。另用 Next.js core-web-vitals 进行静态检查时，已有的 React Hooks 规则报错仍存在，涉及渲染期 ref、effect 内更新状态和测试工具命名。对照既有源码，未在此次编辑的行发现此类错误。
- [桌面验证脚本](../scripts/verify-shared-markdown.ts)在隔离临时作品上启动了本机 Electron 44.6.0，Chromium 152.0.7977.130。确认数据目录隔离、无模型且渲染进程离线。以下字段均验证默认预览、可编辑及切换代码、分屏和预览。世界线事件另验证插入、保存和重新打开。无渲染异常。
- 此次验证针对相关模块，未执行仓库其余套件、真实模型调用、Windows 或安装包验收。

| 本机字段 | 短文视图尺寸（CSS px） |
| --- | --- |
| [事实正文](686-shared-markdown-evidence/事实正文.png) | 259 × 320 |
| 概念解释 | 207 × 320 |
| [体系介绍](686-shared-markdown-evidence/体系介绍.png)、等级规则 | 223 × 320 |
| 伏笔内容、备注 | 323 × 320 |
| [讲述意图](686-shared-markdown-evidence/讲述意图.png) | 175 × 320 |

### 复跑命令

```sh
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=2 --test-timeout=160000 tests/unit/{markdown*,selection-ai*,planning*,worldline*,character*,relationship*}.test.ts tests/integration/{selection-ai-service,text-selection-ai,planning-ai-chronology,character*}.test.ts
node --import tsx --test --test-concurrency=2 --test-timeout=160000 tests/browser/{markdown-live-panels,markdown-live-chrome,markdown-live-split,planning-card-menu,planning-worldline-editor,planning-worldline-renders,planning-worldline-regression,planning-worldline-table,planning-worldline-timeline,planning-worldline-workspace,character-profile,character-arc,character-relations,revise-current-version,chat-message-tone-panels}.test.ts
node --import tsx --test --test-concurrency=2 --test-timeout=160000 tests/browser/markdown-live-{clipboard,comments,diagram,fidelity,format,keys,table,typing}.test.ts
node --import tsx --test --test-concurrency=2 --test-timeout=160000 tests/browser/planning-worldline-{minimap,infinite,canvas,canvas-polish,card-zoom,table-card-scale}.test.ts
node --import tsx --test --test-concurrency=2 --test-timeout=160000 tests/browser/{foreshadow-grow,novel-import-semantic-native,markdown-live-ai,markdown-selection-contrast,selection-ai}.test.ts
node --import tsx --test --test-concurrency=1 tests/browser/planning-worldline-card-edit.test.ts
node node_modules/typescript/bin/tsc --noEmit
env NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next build
node --import tsx scripts/verify-shared-markdown.ts
```
