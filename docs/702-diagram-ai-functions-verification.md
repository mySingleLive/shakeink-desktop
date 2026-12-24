# 702 验证记录：图表 AI 功能

日期：2026-12-24。对应方案 `docs/702-diagram-ai-functions-plan.md`（审核 `-plan-review.md`）、用例 `docs/702-diagram-ai-functions-test-cases.md`（审核 `-test-cases-review.md`，共三轮）、代码评审 `docs/702-diagram-ai-functions-code-review.md`。

## 1. 改动

| 文件 | 改动 |
| --- | --- |
| `src/lib/diagram-ai.ts`（新） | 类型表 `DIAGRAM_KINDS`、功能表 `DIAGRAM_AI_FUNCTIONS`、指令与输出规则、度量、契约、文字结果、`diagramBlockRange`、写回文本 |
| `src/lib/selection-ai.ts` | `DiagramOnlyAction` / `AnySelectionAiAction` / `isDiagramOnlyAction`；`stepPick` 支持自定义功能键列表 |
| `src/lib/selection-ai-request.ts`、`src/lib/services/selection-ai.ts` | diagram shape 接受 11 个功能键；非 diagram shape 仍只收六个文本键；`ask` 缺要求 400 `REQUIREMENT_REQUIRED`；`retype` 缺或错 `diagramType` 400 `INVALID_SHAPE`；用量记 `selection.diagram-<key>` 或复用键的 `selection.<key>` |
| `src/components/content/selection-ai/DiagramAiRow.tsx`（新） | 图表工具栏、⋯ 菜单、「换图表类型」两列子菜单（10 种，当前类型禁用并标「当前」） |
| `SelectionRequestBox.tsx`、`SelectionAiPanel.tsx`、`icons.tsx`、`use-selection-ai.ts`、`text-replacement.ts`、`useSelectionAiLayer.tsx` | 输入框引用区摘要与九项功能、结果卡片与度量行、说明与缩略图、三种写回与撤销、替换可用性判断顺序（原文已改 → 结构 → 与原文相同 → 语法预检 → 功能契约） |
| `src/components/editor/live/LiveSelectionAi.tsx`、`diagram.ts`、`diagram-range.ts`、`diagram-text.ts` | 画布状态 `drawing / ok / error / unavailable`、`diagramStatus`、`changed`、`diagramBlockAround`、`mermaidBlockEndingAt`、源码类写回后把光标移出块（代码评审 M2 之后改为传整块范围，见 §7） |
| `src/app/desktop.css` | 图表工具栏、结果卡片、缩略图样式；流式源码等宽字体的回退（DAF-B12 暴露的缺陷，见 §7） |
| 测试与脚本 | `tests/unit/diagram-ai.test.ts`（新，DA-U01–DA-U58）、`tests/integration/text-selection-ai.test.ts`（新增 WI-17–WI-24）、`tests/browser/markdown-live-diagram-ai-functions.test.ts`（新，DAF-B01–DAF-B67、DAF-B69–DAF-B72）、`tests/browser/markdown-live-diagram-ai.test.ts`（随 702 界面更新）、`scripts/verify-diagram-selection-ai.mjs`（新增 DAF-E01–DAF-E06） |

`src/components/editor/MarkdownEditor.tsx` 与 `docs/reuse-manifest.json` 本条未改动（701 已登记），复用清单无需更新。

## 2. 类型检查与构建

- `tsc --noEmit`（Node 24.18.0）：通过，退出码 0，无错误输出。
- `npm run build:ui`：通过（Next 16.2.10，Compiled successfully，TypeScript 检查完成）；`out/` 为本条改动后重新构建，供真实 Electron 验证使用。

## 3. 单元与集成（Node 24.18.0）

| 文件 | 结果 |
| --- | --- |
| `tests/unit/diagram-ai.test.ts`（DA-U01–DA-U58） | 58/58 |
| `tests/unit/markdown-live-ai.test.ts` | 17/17 |
| `tests/unit/markdown-live-misc.test.ts` | 7/7 |
| `tests/unit/markdown-live-diagram-range.test.ts`（DR-U01–DR-U10） | 10/10 |
| `tests/unit/markdown-live-manifest.test.ts` | 1/1 |
| 合计 | 93/93 |

集成：`tests/integration/text-selection-ai.test.ts` **25/25**（WI-01–WI-24 与 WI-12b；本条新增 WI-17–WI-24）。用例文档的 WI-25（WI-01–WI-16 与章节选区 AI 的既有用例保持通过）由这 25 条以及同一次全量运行中通过的章节选区 AI 用例满足。

Node 20 无法运行集成用例（`desktop/service/models.ts` 用了 `Promise.withResolvers`，仓库 `engines` 要求 `>=24 <25`），所有运行都使用 Node 24.18.0。

## 4. 浏览器（真实 Chromium + 真实组件 + 真实 Mermaid + 真实 CSS；仅本地 API 与 Electron 桥打桩）

- `tests/browser/markdown-live-diagram-ai.test.ts`（701 规则，随 702 界面更新）：**96/96**。第一轮代码评审的 M1 修正前 DSA-B04、DSA-B20 失败（替换后光标未移出块），修正后定向重跑 2/2 通过、全量 96/96（152 s）；M2 修正后在最终代码上再次全量 **96/96**（153 s，含 DSA-B44「相邻的块不连带展开」）。
- `tests/browser/markdown-live-diagram-ai-functions.test.ts`（DAF-B01–DAF-B67、DAF-B69–DAF-B72；DAF-B68 待用户确认，未实现）：**71/71**。首次全量运行 69 条中 68 条通过，唯一失败 DAF-B12（流式源码不是等宽字体）是产品缺陷，在 `src/app/desktop.css` 补回退后转绿；M2 修正后新增的 DAF-B71、DAF-B72 首次运行即通过（177 s）。按第二次聚焦复审的 S1、S3 补强断言（相邻代码块不展开、光标落在空行）后再次全量：**71/71**（225 s，与回归批次、全量 `npm test` 并行）。

### 4.1 受影响的既有浏览器套件（最终代码上重跑）

| 文件 | 结果 |
| --- | --- |
| `markdown-live-diagram` | 20/20 |
| `markdown-live-ai` | 31/31 |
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
| `text-selection` | 8/8 |
| `text-selection-cards` | 70/70 |
| 合计 | 422/422 |

全部在最终代码（M2 修正与字体回退之后）上重跑；`markdown-live-ai` 本次 31/31（701 记录里 WB-224 曾因焦点时序失败，本次通过）。

## 5. 全量 `npm test`（Node 24，最终代码）

**7051 项，7039 通过，12 项失败**（812 s）。这一轮包含 DA-U58（上一轮全量运行早于该用例加入，所以是 7050 项）。本条相关用例在同一次运行中全部通过（`diagram-ai` 58 条、集成 25 条、`markdown-live-diagram-range` 10 条等，无一失败）。

12 项失败的分类（各自所在文件单独重跑；确定性失败再在不含任何未提交改动的 HEAD 工作树 677a7d2 里复跑）：

| 失败 | 单独重跑 | HEAD 工作树 | 结论 |
| --- | --- | --- | --- |
| `pane-window-drag` DRAG-01 | 仍失败 | 同样失败 | 与本条无关 |
| `renderer-prompts` RPM-12 | 仍失败 | 同样失败 | 与本条无关 |
| `root-maintenance-main-review` M71-02、M71-10 | 仍失败 | 同样失败 | 与本条无关 |
| `root-maintenance-window-review` WCO-F03、W71-01、W71-02、W71-03 | 仍失败 | 同样失败 | 与本条无关 |
| `root-relocation-navigation-100-review` RL100-08、RL100-09 | 仍失败 | 同样失败 | 与本条无关 |
| `database-seed-recovery` OPT-M06 | 通过（1/1，32.9 s；全量里 164.6 s 超时） | 未跑 | 并发负载下的超时 |
| `root-startup` ROOT11-07 | 通过（8/8，73.5 s；全量里 108.7 s 超时） | 未跑 | 并发负载下的超时 |

10 项确定性失败位于本条未触及的区域（面板拖拽、渲染器提示、root 维护窗口、root 迁移），其测试文件与被测模块都不引用本条改动的文件；HEAD 工作树里的错误与当前工作树一致（`createWindowDiagnostics` 的 `path` 为 undefined、`testFailureHooks` / `createLoadRecovery` 未定义、`window-load-wiring.ts:message` 多出一个原生消息框、面板首行不是 AI 标题）。本条未修改这些文件。临时 HEAD 工作树已删除（本机 git 2.15.0 没有 `git worktree remove`，已手工删除目录并 `git worktree prune`）。
- 2 项超时（OPT-M06、ROOT11-07）都是等待真实启动 / 恢复进程的用例，失败值均为 `timed-out`；全量运行期间同时有浏览器回归批次与 702 用例重跑在跑，单独重跑即通过。上一轮全量里因负载抖动的 `novel-import-session` NI-LB07 与 `reader-font-store` RFI-07/14 这一轮通过。

## 6. 真实 Electron

`node scripts/verify-diagram-selection-ai.mjs 702-after-fix`：窗口 1440×940、隔离数据根（临时目录，结束后删除）、真实鼠标、默认无模型、不使用真实 Key、不引入 HTTP 监听或打桩传输。渲染层为本条改动后重新构建的 `out/`，主进程为既有 `dist/`。

| 编号 | 场景 | 结果 |
| --- | --- | --- |
| DSA-E01 | 点选与描边（恰一张 `selected`、2px 实线描边、边框变主题色） | 通过 |
| DSA-E02 | 工具栏五个按钮（按要求修改 / 扩展图表 / 精简图表 / 润色文字 / 更多图表功能）与位置（卡片下方 8px ±1.5、在窗口内） | 通过 |
| DSA-E03 | 无模型：三个功能按钮禁用并提示；输入框可打开、其内九项禁用；点击不发请求；Esc 回到工具栏 | 通过 |
| DSA-E04 | Esc：工具栏与描边消失 | 通过 |
| DSA-E05 | 双击：源码 + 实时预览，工具栏消失 | 通过 |
| DSA-E06 | 另一张图：选中切换、工具栏在其下方 8px | 通过 |
| DSA-E07 | 切换视图：工具栏与描边消失；无 pageerror | 通过 |
| DAF-E01 | 工具栏五个按钮、没有「添加评论」 | 通过 |
| DAF-E02 | 无模型：扩展图表 / 精简图表 / 润色文字 / ⋯ 禁用并提示 | 通过 |
| DAF-E03 | ⋯ 菜单与「换图表类型」子菜单内容 | 未执行：默认无模型时 ⋯ 禁用，菜单打不开；菜单内容由浏览器用例覆盖 |
| DAF-E04 | 输入框：引用区显示图表摘要与「图表」、九项功能、默认「按要求修改」；Esc 两次后工具栏与选中都消失 | 通过 |
| DAF-E05 | 语法错误的图表：工具栏出现「修复语法」（在润色文字之后），禁用并提示无模型 | 通过 |
| DAF-E06 | Esc 关闭工具栏并取消选中 | 通过 |

证据：`docs/702-diagram-ai-functions-evidence/702-after-fix/`（`report.json` 与 7 张截图）。`report.pageErrors` 与 `report.selectionAiRequests` 均为空。

## 7. 代码评审

见 `docs/702-diagram-ai-functions-code-review.md`。第一次聚焦复审另记两处「方案文字与实现有出入」（S6、S7），方案未回改，以实现为准：方案 §4 改动清单没有列 `sourceWrite`、`leaveRestoredBlock` 与 record 的 `diagram` 字段（都是评审后新增）；方案 §3.7 写「换成文字的撤销沿用现有 `leaveBlock(start, end)`」，实现走 `leaveRestoredBlock` 的 else 分支 `leaveBlockAt`（整块范围，更正确）。第一轮独立评审结论为不通过（唯一必须修正项 M1：预览视图里图表源码类功能「替换」后光标不再移出块），主代理已修正 M1 并落实 S1–S5。第一次聚焦复审结论仍为不通过（新发现 M2：`leaveBlock` 传入的块范围不含开围栏行，块在文末且末尾无换行、块后紧跟另一段代码块 / 另一张图时光标落在块内、图表被展开），主代理改为传整块范围，并修复了浏览器用例暴露的 DAF-B12 字体缺陷、订正 DAF-B37 / DAF-B39、新增 DAF-B71 / DAF-B72。第二次聚焦复审结论为**通过**（无必须修正项；S1、S3 已落实，S2 记为后续事项，S4、S5 为既有 / 范围外问题）。

## 8. 未覆盖与已知限制

- **真实模型端到端未测**：AI 请求、流式输出、替换与撤销只在打桩的浏览器用例与集成层（脚本化模型网关）验证；真实 Electron 默认无模型，未执行这些步骤，真实模型的输出质量未评估。实测的次数与费用待用户确认，本轮未执行；执行时在隔离目录进行，Key 由用户自行配置，不进入源码、日志或证据。
- **DAF-B68**（「换成文字 / 添加文字描述」的结果其实是 Mermaid 源码时是否拦截）待用户确认，本轮未实现，浏览器用例也未覆盖该条。
- 无模型时 ⋯ 菜单与「换图表类型」子菜单在真实 Electron 里打不开（DAF-E03 未执行），菜单内容只有浏览器打桩证据。
- **既有问题（本条未修）**：桌面构建从未定义 `--font-jbmono`，`--font-mono` 因此在计算值时失效；同类「无回退的字体令牌」还有约 40 条——`src/app/globals.css`（`--font-mono` 14 处、`--font-serif` 5 处、`--font-kai` 4 处、`--font-brush` 1 处）、`src/components/editor/live/live.css`（10 处）、`src/app/desktop.css`（`--font-ui` 9 处，运行时才设置）。最可见的剩余症状是实时编辑器里的行内代码 / 代码块 / 表格源码仍继承衬线体。本条只修了结果卡片的流式源码（DAF-B12），其余建议另立条目处理。
- **701 既有（本条未改）**：图表块在文首、后面紧跟另一个已渲染块且中间没有空行时，`caretOutside` 的 `before` 为 `null`，兜底落到下一块的开围栏行首，**下一块**被展开；701 文档只写了「取块前」，未覆盖这一支。M2 修正后写回 / 撤销与按压路径的兜底表现一致，不是 702 引入的新缺陷。
- 整篇文档只有一个图表块（块外没有任何位置可以放光标）时，源码类替换后 `caretOutside` 返回 `null`，不再移动光标，图表因此展开为源码 + 预览；这是 701 已接受的行为，本条未改变（修正前是把光标放到开围栏行，同样在块内）。
- Windows / Linux 与安装包未执行。
- 701 记录的已知限制（整篇文档只有一个图表块且末尾没有换行时点卡片不选中等）见 `docs/701-diagram-selection-ai-verification.md` §7，本条未改变这些行为。

## 9. 流程记录

1. 调研 → UI 设计稿（用户 2026-12-24 审核通过，Q1–Q10 取推荐项）→ 技术方案 → 独立子代理审核（不通过，M1–M5 与 S1–S15 已处理）→ 修订。
2. 测试用例 → 独立子代理审核三轮（第一轮 M1–M9、第二轮 2-1…2-6、第三轮 3-1…3-2 均已修订）。
3. TDD 实现（纯函数层 → 服务端 → 界面层）→ 独立子代理代码评审（第一轮不通过，M1）→ 修正 M1 与 S1–S5 → 第一次聚焦复审（不通过，M2）→ 修正 M2 与 DAF-B12 字体缺陷、订正 DAF-B37 / DAF-B39、新增 DAF-B71 / DAF-B72 → 第二次聚焦复审（通过）。
4. 全量用例、受影响套件回归与真实 Electron 验证（本文件）。

## 10. 运行中发现的问题：桌面产物过期（2026-12-24 晚）

用户在真实应用里点「扩展图表」得到「扩展图表失败：未知的选区类型」。原因：`dist/service/index.cjs`（桌面服务端产物）构建于当天 10:02，早于 702 的服务端改动（17:46 之后），而 `out/`（渲染层）是 18:47 构建的——新渲染层 + 旧服务端。浏览器用例打桩 `/api`、集成用例跑源码，都不会暴露产物过期。

- **修复**：`npm run build:desktop`（23:47）。重建后的产物含 `REQUIREMENT_REQUIRED`、`isDiagramOnlyAction`、`selection.diagram-` 等 702 标记；`out/` 已是最终代码，无需重建。已启动的应用仍在用旧产物，**需要重启**。
- **新增 E2E**（随 `npm run test:electron` 运行，两条）：
  - `tests/electron/diagram-selection-ai-e2e.test.ts`：启动真实 Electron（隔离数据根、默认无模型），向真实路由逐个发送 11 个图表功能键的请求，断言都走到模型解析（428 + `MODEL_*`）而不是被校验拒绝（400），并断言 702 的校验仍在产物里：text / table + 图表专用键 → `INVALID_ACTION`；ask 缺要求或只有空白 → `REQUIREMENT_REQUIRED`；retype 类型未知或缺失 → `INVALID_SHAPE`；未知 shape → `INVALID_SHAPE`；六个文本功能键在 text shape 下仍可用。在旧产物上该用例会失败（`shape: "diagram"` → 400「未知的选区类型」）。结果 1/1 通过（7 s）。
  - `tests/electron/diagram-selection-ai-ui-e2e.test.ts`：在真实应用里创建世界、输入两张可绘制图表与一张语法错误的图表，逐个点击 11 个功能（工具栏、⋯ 菜单、换图表类型子菜单、修改要求输入框、修复语法），断言应用发出的请求体（`shape` / `action` / 选中的图表源码 / `requirement` / `diagramType`）与预期一致、真实服务端返回 428（停在模型步）、面板不出现「未知的选区类型」。种子脚本新增可选的 `--with-model`（占位模型，密钥不可解密，只为启用按钮；不含真实 Key）。结果 1/1 通过（39 s）。应用走自定义协议，Playwright 的请求事件看不到，所以请求体与状态由页面内只读包装 `fetch` 的记录器采集。
