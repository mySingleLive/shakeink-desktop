# 701 验证记录：图表选中 AI（整张图表）

日期：2026-12-24。对应方案 `docs/701-diagram-selection-ai-plan.md`（方案审核 `-plan-review.md`）、用例 `docs/701-diagram-selection-ai-test-cases.md`（用例审核 `-test-cases-review.md`，共四轮）、代码评审 `docs/701-diagram-selection-ai-code-review.md`。

## 1. 改动

| 文件 | 改动 |
| --- | --- |
| `src/components/editor/live/diagram-range.ts`（新） | `diagramBlock` / `diagramBlockAt`（块的区间与源码，装饰层与选中共用）、`caretOutside` / `caretUnfolds`（光标落点）、`diagramLookupCount` |
| `src/components/editor/live/diagram.ts` | `diagramTools`（`select` / `drop` / `gone` / `reborn`）、两个控件的按下选中与销毁、`repairable`、`diagramSyntax` |
| `src/components/editor/live/decorations.ts` | `FencedCode` 分支改用 `diagramBlock`（行为不变） |
| `src/components/editor/live/live.css` | 选中样式（主题色边框 + 2px 描边，不用投影） |
| `src/components/editor/live/LiveSelectionAi.tsx` | 图表锚点（带缓存的 `snapshot`）、`select` / `drop` / `gone` / `reborn`、`leaveBlock`、`validateReplacement`、视图切换与外部改动的处理 |
| `src/components/editor/MarkdownEditor.tsx` | `SelectionTarget` 增加 `diagram`；`onSelection` 返回是否接收 |
| `src/components/content/selection-ai/useSelectionAiLayer.tsx` | `onRelease` / `close()` 包装、`onSelection` 返回值、图表的工具栏与评论隐藏、`escapeLayer`、替换原因（结构 / 语法 / 相同 / 检查中）、预检 effect、`close` 返回值 |
| `src/components/content/selection-ai/use-selection-ai.ts` | `onSelection` 返回 boolean；`replacementText()` 的图表分支；请求体 shape 类型 |
| `src/components/content/selection-ai/text-replacement.ts` | `diagramSource`、图表分支 |
| `src/lib/services/selection-ai.ts` | shape `diagram`、图表输出规则与六条动作说明 |
| `docs/reuse-manifest.json` | `MarkdownEditor.tsx` 的当前哈希与原因 |

测试：`tests/unit/markdown-live-diagram-range.test.ts`（新）、`tests/unit/markdown-live-ai.test.ts`、`tests/integration/text-selection-ai.test.ts`、`tests/browser/markdown-live-diagram-ai.test.ts`（新）、`scripts/verify-diagram-selection-ai.mjs`（新）。

## 2. 类型检查

`tsc --noEmit`（Node 24.18.0）通过。

## 3. 单元与集成（Node 24）

| 文件 | 结果 |
| --- | --- |
| `tests/unit/markdown-live-diagram-range.test.ts`（DR-U01–DR-U10） | 10/10 |
| `tests/unit/markdown-live-ai.test.ts`（WU-90–WU-101） | 17/17 |
| `tests/unit/selection-ai.test.ts` | 30/30 |
| `tests/integration/text-selection-ai.test.ts`（WI-01–WI-16） | 17/17 |

实现前：块几何模块不存在；WU-98 / WU-99 失败；WI-13–WI-15 因 `INVALID_SHAPE` 失败。实现后全部通过。

## 4. 浏览器（真实 Chromium + 真实组件 + 真实 Mermaid + 真实 CSS；仅本地 API 与 Electron 桥打桩）

`tests/browser/markdown-live-diagram-ai.test.ts`：**96/96**（DSA-B01–DSA-B45，含子项）。实现前 91 个节点中 5 个通过（正是文档里标为「实现前也成立」的子项）。

实现阶段发现并修正的四处（详见用例审核记录 §8）：图表滚出视口时控件会被销毁（改为保留选中、滚回时挂到新卡片，DSA-B43）；缩进围栏按行查找（DSA-B27）；输入框按 Esc 后焦点回到编辑器（DSA-B12）；DSA-B06 的输入改为改动源码内部。

### 4.1 受影响的既有浏览器用例（最终代码上重跑）

| 文件 | 结果 |
| --- | --- |
| `markdown-live-diagram` | 20/20 |
| `markdown-live-ai` | 30/31（WB-224，见 §4.2） |
| `markdown-live-table` | 42/42 |
| `markdown-live-comments` | 19/19 |
| `markdown-live-format` | 17/17 |
| `markdown-live-typing` | 79/79 |
| `markdown-live-keys` | 15/15 |
| `markdown-live-panels` | 23/23 |
| `markdown-live-split` | 8/8 |
| `markdown-live-chrome` | 18/18 |
| `selection-toolbar-width` | 14/14 |
| `selection-ai` | 30/30 |
| `foreshadow-grow` | 10/10 |
| `ai-markdown-rich-chat-diagram` | 18/18 |

### 4.2 WB-224：基线既有的时序不稳定用例（与本条无关，未修改）

`markdown-live-ai` 的 WB-224「替换后切到代码视图：撤销条、菜单撤销、⌘Z 都恢复原文」在「菜单撤销」一轮超时：切到代码视图后 Monaco 还没拿到焦点，菜单撤销被判为「此命令在当前视图不可用」。

- 在不含任何未提交改动的 HEAD 工作树里连跑 3 次 WB-224：3 次同样失败（更早的一次通过）。
- 探针对照：HEAD 与本条改动在第二个场景里都停在「代码」按钮上，命令不可用；等 150ms 让焦点落地后即恢复。
- 结论：与本条改动无关的既有竞态，不在本条范围内修改。

## 5. 全量 `npm test`（Node 24）

6983 项，6971 通过，12 项失败：

- 2 项由本条引起（`docs/reuse-manifest.json` 里 `MarkdownEditor.tsx` 的当前哈希）：已更新清单，`markdown-live-manifest` 与 `chapter-reader` 复跑 20/20。
- 10 项与本条无关：在 HEAD 工作树里同样失败（41 项中 31 通过、10 失败），位于 `pane-window-drag`、`renderer-prompts`、`root-maintenance-main-review`、`window-native-theme-source`、`root-maintenance-window-review`、`root-relocation-navigation-100-review`。

`npm test` 是在落实代码评审意见之前跑的；之后的改动只涉及宿主、层与块几何，§3 的相关单元与集成用例已在最终代码上重跑。

## 6. 真实 Electron

`node scripts/verify-diagram-selection-ai.mjs 701-after-fix`：窗口 1440×940、隔离数据根（临时目录，结束后删除）、真实鼠标、默认无模型、不使用真实 Key、不引入 HTTP 监听或打桩传输。渲染层为本次改动后重新构建的 `out/`，主进程为既有 `dist/`。

| 编号 | 场景 | 结果 |
| --- | --- | --- |
| DSA-E01 | 点选与描边（恰一张 `selected`、2px 实线描边、边框变主题色） | 通过 |
| DSA-E02 | 工具栏内容（五个按钮）与位置（卡片下方 8px ±1.5、在窗口内） | 通过 |
| DSA-E03 | 无模型：三个功能按钮禁用并提示；输入框可打开、其内功能禁用；点击不发请求；Esc 回到工具栏 | 通过 |
| DSA-E04 | Esc：工具栏与描边消失 | 通过 |
| DSA-E05 | 双击：源码 + 实时预览，工具栏消失 | 通过 |
| DSA-E06 | 另一张图：选中切换、工具栏在其下方 8px | 通过 |
| DSA-E07 | 切换视图：工具栏与描边消失；无 pageerror | 通过 |

证据：`docs/701-diagram-selection-ai-evidence/701-after-fix/`（`report.json` 与 5 张截图）。`report.selectionAiRequests` 为空。

## 7. 未覆盖与已知限制

- **真实模型端到端未测**：AI 请求、流式输出、替换与撤销只在打桩的浏览器用例与集成层（脚本化模型网关）验证；真实 Electron 未执行这些步骤，真实模型的输出质量未评估。
- **整篇文档只有一个图表块且末尾没有换行**：点卡片不选中（照旧打开源码），点下方的实时预览卡片才选中。
- **`snapshot` 找不到块时的回退**没有用例；**评论输入框在图表选中时打开**在界面上不可达。
- 两侧都是已渲染的块且都没有空行时（极少见），光标仍取块前，那一侧会展开。
- Windows / Linux 与安装包未执行。
- `table` / `cells` 续写时「复制结果」会把原文与完整结果拼在一起，是本条之前就有的现象，未改。

## 8. 流程记录

1. 技术方案 → 独立子代理审核（有条件通过，M1–M8 / S1–S12）→ 修订。
2. 测试用例 → 独立子代理审核四轮（前三轮不通过，第四轮有条件通过）。
3. TDD 实现（纯函数层 → 界面层）→ 独立子代理代码评审（有条件通过，S1–S5 全部落实）。
4. 全量用例与真实 Electron 验证（本文件）。
