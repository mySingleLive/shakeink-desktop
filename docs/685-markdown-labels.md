# 685　通用 Markdown 编辑器窄栏行标

## 技术方案

[行装饰](../src/components/editor/live/decorations.ts)实际产生 H1 至 H6、下划线标题的「标题 1」「标题 2」、「分隔线」和 Mermaid 源码的「图表」共十种行标。两种主题逐项测量。普通预览、自动增高预览的侧边留白为 44 或 22 px，紧凑预览固定为 10 px。

产品只改[通用样式](../src/components/editor/live/live.css)。保留行标原文、字号和单行显示。仅在空间不足的行补足行标所需宽度。紧凑标题预先补足普通窄栏的留白，避免获得焦点时横移，保持宣纸 H1 居中及 H2 竖线。中文标记只随相应源码显示，为这些行预留可容纳完整标记和间隔的空间，避免影响普通正文或未标注的代码块。保留常规宽栏、正文留白及编辑行为，不在面板中添加规则。

方案独审通过。实测含空格的标题行标宽度，宣纸 H1 两侧对称，H2 不重复缩进。图表只在源码首行显示标记。

## 测试用例

- 扩展 WB-29。真实点击各级标题，输入分隔线、两种下划线标题和图表源码。核对十种行标文字、可见性、左右边界、与竖线或正文的间隔以及水平溢出。
- 在宣纸和玄墨下覆盖普通窄栏、自动增高窄栏、紧凑模式和普通宽栏。核对聚焦前后标题位置、宣纸 H1 居中、H2 竖线、正文留白及图表结束围栏。复跑 683 的栏宽切换用例。
- 记录修改前的越界项。修改后执行代码独审、编辑器和面板回归、构建，用临时作品在 macOS Electron 中复核两种主题。

用例独审通过。中文行标在聚焦状态下切换宽窄，检查滚动范围、图表结束围栏和普通代码块。

## 结果

2026-12-22，macOS arm64。旧样式在六组新增用例中均复现越界。以下为 Chromium 实测行标左缘超出可见区域的距离，单位为 px。

| 行标 | 普通及自动增高窄栏 | 紧凑模式 |
| --- | ---: | ---: |
| H1 至 H6 | 0 | 11.66，宣纸 H2 已在 683 修复 |
| 分隔线 | 20.39 | 32.39 |
| 标题 1、标题 2 | 22.58 | 34.58 |
| 图表 | 8.94 | 20.94 |

普通宽栏的「标题 1」「标题 2」也越界 0.58 px。现用 6 px 间隔放下完整行标。分隔线和标题下划线仅在源码可见时补足 44 px 行标空间。紧凑模式的各级标题使用 22 px 留白。宣纸一级标题两边对称，普通正文留白保持原样。

首轮实机检查发现图表开头的围栏未和源码对齐。补测确认普通窄栏和紧凑模式分别右偏 10 px 和 22 px。独审后改用围栏已有的 16 px 内边距，紧凑模式的图表行标与源码相隔 2 px。复审通过。产品只改共用样式，未改业务面板。

### 验证

- Markdown 和选区单元测试 110/110 通过。Chromium 使用真实组件及测试接口，相关回归 166/166 通过。增加围栏对齐检查并修正后，行标和图表用例复跑 26/26 通过。
- TypeScript、修改测试文件的 Next.js Core Web Vitals 检查及生产构建通过。
- macOS Electron 用临时作品的普通窄栏逐个输入。两种主题各 10 项全部可见，无水平溢出。图表源码四行文字起点完全对齐。截图来自本机构建，未请求模型。
- 未执行 Windows 实机、安装包及全仓无关用例。不同系统的中文回退字体可能有宽度差异。

| 主题 | H1 | H3 | 分隔线 | 下划线标题 | 图表 |
| --- | --- | --- | --- | --- | --- |
| 宣纸 | [H1](685-markdown-labels-evidence/paper-h1.png) | [H3](685-markdown-labels-evidence/paper-h3.png) | [分隔线](685-markdown-labels-evidence/paper-rule.png) | [标题 1](685-markdown-labels-evidence/paper-setext1.png) | [图表](685-markdown-labels-evidence/paper-diagram.png) |
| 玄墨 | [H1](685-markdown-labels-evidence/ink-h1.png) | [H3](685-markdown-labels-evidence/ink-h3.png) | [分隔线](685-markdown-labels-evidence/ink-rule.png) | [标题 1](685-markdown-labels-evidence/ink-setext1.png) | [图表](685-markdown-labels-evidence/ink-diagram.png) |

### 复跑命令

```sh
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=2 --test-timeout=160000 tests/unit/{markdown*,selection-ai}.test.ts
node --import tsx --test --test-concurrency=2 --test-timeout=160000 tests/browser/{markdown-live-typing,markdown-live-chrome,markdown-live-panels,markdown-live-split,markdown-live-diagram,character-profile,foreshadow-grow,novel-import-semantic-native}.test.ts
node --import tsx --test --test-concurrency=2 --test-timeout=160000 --test-name-pattern='WB-(29[: ]|16[0-9]|17[0-7])' tests/browser/markdown-live-{typing,diagram}.test.ts
node node_modules/typescript/bin/tsc --noEmit
env NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next build
```
