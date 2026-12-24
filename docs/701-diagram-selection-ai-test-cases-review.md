# 701 测试用例独立审核

日期：2026-12-24。审核者：独立子代理（verifier，只读，未修改任何文件，未运行构建或测试）。审核对象：`docs/701-diagram-selection-ai-test-cases.md` 初稿（对照方案 `docs/701-diagram-selection-ai-plan.md` 修订稿与方案审核记录）。结论：**不通过**——文档结构与大部分接口引用准确，但有 3 条用例按字面无法执行或必然失败、1 条单元用例与方案 §3.5 的算法冲突、多条用例在实现前也会通过，且方案明确列出的若干分支没有用例；修正后可进入 TDD，无需重写。

本文件由主代理根据子代理的审核报告落盘；「处理」一列是主代理在用例修订稿与方案里的处理，子代理未参与修订。

## 1. 必须修正与处理

| 编号 | 审核意见 | 处理 |
| --- | --- | --- |
| M1 | DSA-B05 的 `clickPanel("复制结果")` 在该状态下不存在该按钮：`done` 且未被禁用时只有 放弃 / 重试 / 替换（`SelectionAiPanel.tsx:60-67`） | 拆成两条：续写替换（干净路径）；续写的复制结果（先让「选中原文已改动」进入带「复制结果」的分支，再断言剪贴板是完整源码而不是原文 + 结果） |
| M2 | DSA-B26 的 `[id^="live-mmd-"]` 必然命中画布内正在显示的 SVG，`document.body.children.length` 也不稳定 | 改用 WB-177 的两条既有断言（`[id^="dlive-mmd-"]`、`[id^="ilive-mmd-"]`、`body > svg[id^="live-mmd-"]`；`body` 直接子节点按 `/^(d\|i)?live-mmd-\|^d?mermaid/` 过滤），并加前置断言「状态含『不是合法的图表源码』」证明校验确实跑过 |
| M3 | DSA-B03「更多 AI 修改」里的 缩写 / 重写 / 总结 无法用 `clickCard` 点击（菜单挂在 body 上，菜单项是 `role="menuitem"`） | §0 增加 `clickMore(ctx, name)` 辅助（`getByRole("button", { name: "更多 AI 修改" })` → `getByRole("menuitem")`），并写明菜单列全部六项、本用例只取工具栏上没有的三项 |
| M4 | 取消选中缺 R5 的两条路径：编辑器被禁用、评论输入框打开 | 新增「选中后 `f.setReadOnly(true)`（工具栏 / 输入框 / 处理中）」与「评论输入框打开时点图表」两条。「评论输入框在图表选中时打开」在现有界面里没有入口（段落评论钮在选区卡片打开时隐藏，图表不显示「添加评论」），记为界面上不可达 |
| M5 | 预检缺「正在检查结果…」与「结论作废」两条分支 | 新增两条：「正在检查」用延迟的 `mermaid.parse`（`mermaidImportForTests.load` 返回带延迟 `parse` 的代理）稳定观测；「结论作废」用不合格结果 → 重试 → 合格结果 |
| M6 | `snapshot` getter 的缓存与回退无用例 | 缓存：`diagram-range.ts` 导出查找计数（与既有 `diagramLoadCount` 同风格），用例断言多次读取不增加计数、文档变化后增加。回退（找不到块 / 抛错）无法稳定构造（CodeMirror 在下次更新时会重建被外部移除的控件 DOM），在用例文档里记为未覆盖的已知限制并说明理由 |
| M7 | 控件销毁与切换视图的「触发 × 阶段」覆盖不全 | 新增「块被删掉 / 图表类型变化 × 工具栏 / 输入框 / 处理中」与「切换视图 × 输入框 / 处理中」 |
| M8 | `diagramSyntax` 的 `"unavailable"` 放行无用例 | 新增「Mermaid 加载失败 + 结构合格结果 → 替换可用」 |
| M9 | WU-98「只有围栏没有内容 → `null`」与方案 §3.5 冲突：按方案算法空围栏对返回 `""`，会被当成可替换而清空正文 | 方案 §3.5 补「取内部后为空 → `null`」并写出 `diagramSource` 的完整算法；WU-98 的十个输入全部写死 |
| M10 | WU-100 在 `npm test` 下没有判别力（运行期只是透传），只由 typecheck 判定 | 用例文档写明「由 `npm run typecheck` 判定」，并列入必须执行的验证命令 |
| M11 | 多条用例在实现前也会通过；§0 自述「每个用例都写修复前」与表格不符 | 取消选中、打开源码、只读、未启用 `live.ai` 等用例在动作前先断言前置状态（已选中、工具栏在）；只读 / 未启用各配一条正向对照；「修复前」一列如实填写 |
| M12 | DSA-B23 写「其余四个按钮」，与五个按钮矛盾 | 改为五个 |
| M13 | DSA-B02「处理框显示原文」按字面不成立（图表目标 `whole` 为真，`appends` 恒假，原文段落不渲染） | 改为「状态行含『原文 N 字 → M 字』、流式区显示结果」 |
| M14 | DSA-E03「功能按钮禁用」范围过宽：只有 润色 / 扩写 / 续写 按 `blockedReason` 禁用，「输入修改要求」与「更多 AI 修改」触发器不禁用 | 断言限定为三个功能按钮的 `disabled` 与 `title`；写明「输入修改要求」仍可点开、其内功能按钮禁用、点击不发请求 |

## 2. 建议与处理

| 编号 | 审核意见 | 处理 |
| --- | --- | --- |
| S1 | `top − 卡片 bottom = 8`（±1）需等弹出动画结束（`selection-ai-pop` 120ms，`translateY(-3px)`） | §0 增加 `settled(ctx)`（等 `transform` 为 `none`），位置断言前调用 |
| S2 | 输入框引用区把空白折叠（`flatQuote`），按原串 `includes` 会失败 | 断言折叠后的串 |
| S3 | 替换后重绘是异步的，立刻读 SVG 不稳定 | 重绘断言一律用 `until` |
| S4 | B21 缺具体构造 | 贴底：`#app` 固定在视口底部 + 矮编辑器 + 翻转前置条件；滚出：断言 `visibility === "hidden"` |
| S5 | 「没有错误提示条」歧义 | 写明：没有 `.cm-md-diagram-error`，提示条列表为空 |
| S6 | 「不报『正文已变化』」没写判定方式 | 断言提示条列表为空 |
| S7 | B06 与 WU-98 的输入应写死 | 全部写成确切字符串 |
| S8 | `clickAt` 签名与 `bodyFrom` 取法 | 写明 `clickAt(ctx.page, bodyFrom + 5)` 与 `bodyFrom` 的求法 |
| S9 | B09 g / i 与 B16 缺选择器 | 视图按钮 `.md-modes [aria-label="代码"\|"分屏"\|"预览"]`；表格用 `clickCell` |
| S10 | B23 缺 `commentsTarget` 的值 | 写明 `{ novelId: "novel-1", targetType: "WORLD", targetId: "w1" }` |
| S11 | 回归清单补三个直接命中的文件 | 补 `tests/browser/ai-markdown-rich-chat-diagram.test.ts`、`tests/integration/selection-ai-service.test.ts`、`tests/unit/markdown-live-commands.test.ts` |
| S12 | B16「撤销可用」笼统 | 断言撤销后 Monaco 的值回到原文 |
| S13 | B22 未覆盖「整篇单块 + 末尾有换行」 | 增加对照，钉死限制边界 |
| S14 | WI-16 与既有 WI-03 重复 | 只保留回归部分 |
| S15 | WI-15 加顺序断言 | 断言覆盖句在模板「总结时用一段话概括」之后 |
| S16 | Electron 侧不覆盖替换 / 撤销的措辞 | 改为「默认无模型，且不引入 HTTP 监听 / 打桩传输」；验证记录须写明替换与撤销在真实目标系统上未验证 |

## 3. 审核者已核对无误的点（摘要）

- 辅助函数真实存在且语义相符：`HARNESS`（`live` / `value` / `readOnly` / `defaultMode` / `commentsTarget`）、`scenario`、`clickAt`、`useBrowser`、`AI_PAGE`（`f.streams` / `f.answer` / `f.lv` / `f.card()`）、`card`、`clickCard`、`clickPanel`、`panel`、`undoBar`、`until`、`drag`、`doc`、`f.current` / `f.setValue` / `f.setReadOnly` / `f.monaco()` / `f.clipboardWrites` / `f.undoDepth` / `f.setTheme`。
- 选择器正确：图表控件各类名、无 `formatRow` 时的单行工具栏、`selection-ai-*` 各类名、`.md-modes`。
- B01 的五个按钮文案与既有断言一致；「更多 AI 修改」菜单列全部六项。
- 请求体字段名与 `textRequestBody` 一致；`before` / `after` 的切法与 `selectionContext` 一致。
- 定位规则与 `toolbarPlacement` 一致。
- 块几何 DR-U01–U08 与 decorations 的 `FencedCode` 分支逐字一致。
- 提示词断言可成立且有判别力；编号 WU-98–101、WI-13–16 与既有编号不冲突。
- Esc 层栈：`selection-ai` 优先于 `diagram`，B11 的两次 Esc 归属正确。
- B22 / B13 / B19 / B15 / B12 / B25 与方案自洽；样式前提成立。
- 验证界线写清楚了，与 AGENTS.md 一致。

## 4. 审核者未核对或无法确认的部分（如实记录）

1. 未运行任何构建或测试。
2. `[id^="d"]` 在实际页面里是否还会命中与 Mermaid 无关的元素未能确认（已确认 `[id^="live-mmd-"]` 必然命中画布内 SVG）。
3. 「正在检查结果…」窗口在真实 `mermaid.parse` 下的可观测时长未实测；`parse` 是否创建临时 DOM 节点未实测。
4. `diagramBlockAt` 返回 `null` / 抛错在浏览器里能否稳定构造未确认。
5. 评论 Composer 打开后 `composerOpen` 是否确实关闭图表工具栏：核对了层的 `useEffect`，未逐行核对 `LiveComments` / `selection-comment-bridge` 的接线。
6. B21 的翻转依赖 `viewportOf` 不被外层滚动列改写；fixture 里 `#panel` 是否产生 `overflow-y: auto` 的祖先未实测。
7. 未核对 `docs/implementation-boundaries.md` 与 `docs/requirements-traceability.json`（不在本次范围）。
## 5. 第二轮复审（修订稿）

日期：2026-12-24。审核者：独立子代理（verifier，只读，未修改任何文件，未运行构建或测试）。审核对象：按第 1–4 节修订后的 `docs/701-diagram-selection-ai-test-cases.md`。结论：**不通过**——M1–M14 全部真正解决，S1–S16 中 13 条解决、2 条部分解决（S7、S8），单元与集成层的期望值（含 M9 的十个输入）逐条自洽；但仍有 5 条用例按字面无法执行或与已批准方案相反，需一次聚焦修订，无需重写。

审核时工作区已有部分实现（`diagram-range.ts`、`diagramSource`、服务端 shape 与单元 / 集成用例），审核者只用它反向验证期望值。

### 5.1 必须修正与处理

| 编号 | 审核意见 | 处理 |
| --- | --- | --- |
| M-1 | DSA-B20 的前置进不去：`clickAt(ctx.page, bodyFrom + 5)` 无法把光标放进块内（控件 `ignoreEvent()` 为真），`selected === ["preview"]` 不可能成立 | 改为先双击卡片（或点「编辑××」）打开源码、光标落在块内，再点预览卡片 |
| M-2 | DSA-B19 最后一步 `clickPanel("放弃")` 在 queued 阶段不存在（「放弃」只在 stopped / failed / conflict / 禁用 / 完成分支） | 改为 停止 → 继续 → `f.answer` → 完成后点「放弃」；顺带覆盖 R3 的「停止 / 继续」 |
| M-3 | DSA-B26 第二遍（外部把图换成 FLOW2）与方案相反：`DiagramWidget.eq` 比较源码，源码一变控件即销毁重建，按 R5 取消选中 | 第二遍改为断言「工具栏关闭、`selected === []`」；方案 §5 的「控件复用」措辞同步改准（只在源码不变时成立） |
| M-4 | DSA-B14 第三遍（处理中）「描边保留」与只读切换会重建控件冲突（`reconfigured` → 重建 → `eq` 比较 `readOnly` → 销毁） | 第三遍改为「描边消失、处理框仍在，`f.answer` 后正常完成」 |
| M-5 | 预检窗口内「替换」是禁用的，DSA-B04 / B05 / B09 / B20 / B22 / B23 在 `f.answer` 之后直接点「替换」 | 统一写成 `f.answer` → `until` 完成且「替换」可用（`READY`）→ 再点；这一步同时是「预检通过」的断言 |

### 5.2 建议与处理

| 编号 | 审核意见 | 处理 |
| --- | --- | --- |
| S-1 | §0 没有定义新测试文件必须自己挂载的 `f.lookups` 与 `f.mermaidImport` | §0 补 bundle 片段 |
| S-2 | 几何类断言没有等图表画完；卡片高度变化不触发工具栏重排 | `clickDiagram` 先等画布出现 `svg` / `.cm-md-diagram-error`；方案 §3.3 增加「选中期间观察卡片尺寸，变化时重排」，并新增用例「卡片画完后工具栏跟随」 |
| S-3 | DSA-B02 的状态行断言与预检竞争 | 等 `READY` 后再断言状态行 |
| S-4 | DSA-B11 路径 c（ArrowRight）要等 300 ms（按键发布器防抖） | 路径 c 用 `until` |
| S-5 | 覆盖缺口：停止 / 继续、⌘Z、未选中时点「编辑××」、销毁另一张图不影响当前选中、未聚焦 + 光标在块内 + 点卡片、玄墨下不用投影、缩进围栏的缩进量 | 逐条补用例（B19、B37–B42）；缩进写明 2 个空格 |
| S-6 | §4 Electron 表没有「修复前」列 | 补列并如实标注 |
| S-7 | WU-99 的输入未写死；已落地的 WU-98 比文档弱（少了首尾空格） | WU-99 写死；已落地的 WU-98 改成与文档一致 |
| S-8 | `toolbarBox` 的实现被省略 | 写明标签取法（`aria-label` 优先，否则 `textContent`） |
| S-9 | DSA-B36「滚出」与 DSA-B11 h「点左侧 Monaco」缺具体动作 | 写明滚动与点击位置 |

### 5.3 审核者未核对或无法确认的部分

1. 未运行任何构建或测试。
2. `mermaid.parse` 的实际行为未实测（INVALID 是否抛错、报错文案是否匹配修复链的入口条件、`parse` 是否留下临时节点）——由 DSA-B08 / B32 / B34 实测。
3. `coordsAtPos` 对块控件内部位置返回的矩形未实测（不影响 M-1 的结论）。
4. DSA-B31 的延迟 `parse` 代理需包住 `load()` 返回值的 `.default`（`loadMermaid` 取 `m.default`）——用例文档已写明。
5. Electron 用例无法核对（脚本尚不存在）。
6. 未核对台账文件（不在范围）。

## 6. 第三轮聚焦复审（第二轮修订稿）

日期：2026-12-24。审核者：独立子代理（verifier，只读，未修改任何文件，未运行构建或测试）。审核对象：按第 5 节修订后的 `docs/701-diagram-selection-ai-test-cases.md`。结论：**不通过**——第二轮 14 条中 11 条已解决、3 条部分解决（M-3、M-5、S-2）；新发现 4 条必须修正（含 1 条按字面必然失败的断言 DSA-B26②）与 5 条建议，修正后可进入 TDD，无需重写。

### 6.1 必须修正与处理

| 编号 | 审核意见 | 处理 |
| --- | --- | --- |
| M1 | DSA-B26②「源码变了，控件重建」按字面必然失败：CodeMirror 在 `eq` 失败后第二趟调 `updateDOM`，`DiagramWidget.updateDOM` 在源码变化时返回 `true` → DOM 复用，不触发 `destroy`；方案 §5 与 R5 触发列表同样建立在 `eq` 单趟判断上 | 主代理用真实浏览器探针复核：源码变化后卡片是同一个 DOM 节点并已重绘；只读切换、删块、改类型才销毁。按「复用」语义修订——R5 去掉「源码变化」，§5 改写，DSA-B26② 改为「工具栏仍在、仍选中、`quote` 变为 FLOW2」 |
| M2 | `READY` 不是「预检通过」的可靠判据：按 effect 写入的写法，`done` 第一帧 `replaceBlocked` 为空、「替换」已启用 | 方案 §3.4 写死「渲染期派生：当前任务 + 输出还没有结论时 `replaceBlocked` 即 `CHECKING`」；`READY` 因此可靠 |
| M3 | DSA-B41 的 `clickDiagram(0, 0, false, { drawn: false })` 多了一个位置参数，`{ drawn: false }` 会被丢弃 | 改为 `clickDiagram(0, false, { drawn: false })`；§0 写明省略 `ctx` 的约定 |
| M4 | B30 与 B42 没有等主题真正生效（`f.setTheme` 的 class 在 effect 里落），断言可能空转 | 两处都等 `ink` 类；B30 再等画布重绘；B42 的宣纸一遍用默认主题 |

### 6.2 建议与处理

| 编号 | 审核意见 | 处理 |
| --- | --- | --- |
| S1 | B01 的 8 点 `elementFromPoint` 没写内缩量（工具栏有 8px 圆角） | 写明四角与四边中点各内缩 10px |
| S2 | B42 的「边框色与未选中时不同」基线未定义，且 `.selected` 与 `:hover` 特异度相同 | 改为 `border-top-color` 等于 `var(--primary)` 的计算值；基线取另一张未选中的卡片 |
| S3 | §0 的辅助调用约定不一致 | 写明哪些辅助省略首参 `ctx` |
| S4 | B41 缺「工具栏能放在下方」的前置 | 补前置条件 |
| S5 | B35 的「修复前」已不属实 | 改为「前置断言即失败（无选中）」 |

### 6.3 审核者未核对或无法确认的部分

1. 未运行任何构建或测试；M1 的 CodeMirror 复用语义建议用最小探针复核（主代理已做，见 6.1）。
2. M2 的窗口是否真实存在取决于实现取向（方案已写死）。
3. B42 的 `box-shadow: none` 未穷举其它样式表。
4. B41 卡片撑高后是否触发翻转未实测（已补前置）。
5. Electron 用例无法核对（脚本尚不存在）。

## 7. 第四轮确认性复审

日期：2026-12-24。审核者：独立子代理（verifier，只读，未修改任何文件，未运行构建或测试）。审核对象：按第 6 节修订后的 `docs/701-diagram-selection-ai-test-cases.md` 与方案的三处改动。结论：**有条件通过**——第三轮 M1–M4 全部已解决，S1 / S2 / S4 / S5 已解决，S3 部分解决；方案 R5 / §5 / §3.4 与 DSA-B26②、B14 第三遍、B17、B39、`READY` 自洽；本轮未引入按字面必然失败的新用例。

### 7.1 非阻断问题与处理

| 编号 | 审核意见 | 处理 |
| --- | --- | --- |
| 1 | §0 的省略 `ctx` 约定不全（`clickMore` / `drag` / `until` / `panel` 同样省略；`until` 混用两种写法；B34 的 `leftovers(ctx)` 与「一律省略」矛盾） | 约定句补全；`until` 统一写作 `until(表达式)`；`leftovers(ctx)` 明确带参数 |
| 2 | B41 的前置在卡片撑高前量，撑高后越界会翻转 | 前置改为撑高后复测 |
| 3 | 方案 §5 称主题切换「走 `updateDOM`」不实（实为 `observeTheme()` 就地重绘），结论不变 | 方案 §5 改准 |


## 8. 实现阶段的发现（主代理记录）

日期：2026-12-24。TDD 实现时用真实浏览器探针与用例实测，发现方案里有四处与 CodeMirror 实际行为不符，已按实测修订方案（§2 R5、§3.1–§3.3、§5）与用例（DSA-B06 输入、DSA-B43）。这些改动没有再送独立复审，由本轮的独立 code review 一并核对。

| 编号 | 发现 | 处理 |
| --- | --- | --- |
| I-1 | 图表滚出编辑器可见区时 CodeMirror 会销毁控件，滚回时重建；方案原先把「控件被销毁」一律当作取消选中，会导致滚一下就丢选中 | R5 增加「滚出保留选中、滚回挂到新卡片」；宿主新增 `gone` / `reborn`；新增 DSA-B43 |
| I-2 | 缩进 1–3 个空格的围栏，语法节点从缩进之后开始，按位置闭区间查不到 | `diagramBlockAt` 改为按 `pos` 所在行查找；DSA-B27 的「缩进两个空格」子项覆盖 |
| I-3 | 输入框按 Esc 回到工具栏后焦点在 `body`，第二次 Esc 落不到编辑器的 Esc 归属上 | `reselect()` 把焦点还给编辑器；DSA-B12 覆盖 |
| I-4 | DSA-B06 原输入在选中源码末尾追加一行，选中的文字并未改变，不会进入「选中原文已改动」 | 改为改动源码内部（`flowchart LR` → `flowchart TD`） |

另外：锚点在卡片滚出后回来时仍闭包着旧卡片元素（矩形为零，工具栏一直隐藏），已改为始终使用当前选中的卡片。

编写浏览器用例的子代理对本文档做了五处偏离（已在用例文件里注明），主代理复核后接受：

- `SLOW`：包装真实加载器返回的模块（页面 `setup` 里裸 `import('mermaid')` 无法解析）；文档已同步。
- DSA-B36①：文档的 `LONG` 图在文档开头，末尾没有图；用例改用「40 段 + 末尾的图」，并去掉编辑器底部内边距，使翻转前置成立。
- DSA-B30：等画布换成新的 SVG 元素（只等「有 SVG」会在旧图上立即通过）。
- DSA-B15：只要求评论输入框存在，不要求唯一。
- DSA-B41：撑高后的前置在 `svg` 出现之后复测（文档已同步）。
