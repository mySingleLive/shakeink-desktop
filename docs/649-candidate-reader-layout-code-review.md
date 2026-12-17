# 649 候选稿页面改用正文页同款布局 · 代码审核（独立）

> 审核对象：本次实现改动（见 §1）。审核者：独立子代理（verifier，只读；按指示未运行测试，测试执行结论以主代理留证为准）。
> 结论：**VERDICT: PASS**（无阻断项；三条非阻断建议，其中两条已当场落实并复验）。

## 1 审核范围

| 文件 | 改动 |
| --- | --- |
| `src/components/content/CandidatePanel.tsx` | 重写：顶栏 / 横幅区 / 改进浮层 / 阅读器接入 / 评分锚点 / 章节加载兜底 |
| `src/components/content/candidate-draw-settings.tsx` | 新增：主按钮 + 悬停抽卡设置浮层 |
| `src/components/content/ChapterReader.tsx` | `useReaderLayout` 抽取、`useCandidateReader` 与候选章首 / 结尾、`useReaderPageZoom` 单例 + 引用计数 |
| `src/lib/candidate-improve.ts` | 新增纯模块：`candidateWordDefaults` / `candidateImproveSend` |
| `src/lib/card-select-actions.ts` | `improveMessage` 增加可选 `settings` |
| `src/lib/prompts/chat-system.ts`、`src/lib/ai/tools.ts` | 底稿改进条款的数量 / 字数口径 |
| `src/app/desktop.css` | 章首候选标签、顶栏容器查询、改进浮层与设置浮层样式 |
| `tests/browser/chapter-reader.test.ts` | CR611-59 / CR611-75 候选模式断言更新 |

依据：技术方案 v6（AD-1 ～ AD-8）、测试用例 v4、设计稿 v8；参考实现 `ChapterContentPanel.tsx`、对话侧 `CandidateDrawCard.tsx`。

## 2 核查方式

只读源码与文档，逐条对照方案 / 用例 / 设计稿；核验了 hook 顺序、四态发送口径与边界、`improveMessage` 默认路径、提示词与工具条款、单例缩放引用计数、Base UI 1.8 嵌套浮层行为（`hasBlockingChild` / floating-tree 判定）、CSS 覆盖关系及 CR611-59 / CR611-75 更新。

## 3 结论

**无阻断项。** 核心批准行为均有一致实现：

- 顶栏顺序 / 平铺文字 / 容器查询（`CandidatePanel.tsx` 顶栏段、`desktop.css` 新增段）。
- 章首三标签类名与对话侧一致，`incomplete` 归入朱红；结尾不受 `readOnly` 影响、空稿隐藏。
- 四态发送与预填 / 留空 / 重置语义（`candidate-improve.ts`、`candidate-draw-settings.tsx`）。
- `useReaderLayout` 抽取后正文调用点仅一处（`ChapterContentPanel.tsx:300`），单例监听按引用计数卸载。
- 嵌套浮层满足 Esc 仅关最上层。
- `improveMessage` 缺省参数逐字兼容；提示词与工具描述只补底稿条款，`chat-system-compact.ts` 无对应条款。
- 未改对话侧文件；无密钥入源码；无 HTTP 监听。

## 4 建议项与处理

| # | 建议 | 处理 |
| --- | --- | --- |
| 1 | 章节请求失败 / 加载中无兜底：正文区空白且无重试；`!chapter` 时「采用这张」仍可点但 `accept()` 静默返回 | **已落实**：正文区补章节加载态与失败重试；`!chapter` 时采用按钮禁用并给出 `title` 原因 |
| 2 | 设置浮层悬停打开会抢焦点：内层 `Popover.Popup` 未传 `initialFocus={false}`，改进输入框正在输入时焦点被夺走，并触发 `onKeyDown` 钉住 | **已落实**：内层 Popup 加 `initialFocus={false}`（悬停打开不抢焦点） |
| 3 | 可访问性小项：设置主按钮非 `Popover.Trigger`，缺 `aria-haspopup` / `aria-expanded`；`data-testid="candidate-head-tag"` 重复三次 | **已落实前两项**（补 `aria-haspopup="dialog"` + `aria-expanded`）；重复 testid 为三个标签的既定测试约定，保留 |

落实后复验：`npx tsc --noEmit` 通过；`tests/browser/candidate-reader-layout.test.ts` 31 / 31 通过（证据见 `docs/evidence/candidate-reader-layout/`）。
