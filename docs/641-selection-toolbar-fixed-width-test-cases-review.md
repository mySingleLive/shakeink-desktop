# 641 测试用例独立审核记录

- 审核对象：`docs/641-selection-toolbar-fixed-width-test-cases.md` v1
- 审核者：独立子代理（verifier）。审核者用仓库真实组件在 Chromium 中实测了若干判据（只读场景，临时脚本放在 `/tmp`，未修改项目文件）。
- 日期：2026-12-14
- 结论：**需修订后可用**（8 条必须修复 + 9 条建议）

## 1. 必须修复项与处理

| 编号 | 审核意见（摘要，含实测证据） | v2 处理 |
| --- | --- | --- |
| M1 | 「四角内缩 2px `elementFromPoint`」对单行工具栏是错的：`desktop.css:692` 的 `border-radius: 8px` 使四角落在排除区，460px 单行工具栏实测命中 `["self","other:DIV","self","other:DIV"]`；双层卡片不受影响 | §0 口径改为内缩 **10px**、取 8 点，并新增「点击溢出侧最右工具后内容变化」的可操作判据 |
| M2 | 口径把 R4 也算进「在视口内」，与 R4 已知限制矛盾 | §0 拆成 R3 档（在视口内）与 R4 档（`left === 8` 且 `right > innerWidth`，记录超出像素） |
| M3 | STW-B07 既没写触发机制，也不能用 `card(ctx)` 判定（`markdown-live-ai.ts:24` 不过滤可见性，`display:none` 后仍返回非 null）；`hidden` 本身不触发重算 | 用例改为「经根 `ResizeObserver` 触发重排后每个卡片 `getClientRects().length === 0`」，去掉 `hidden` 后恢复 |
| M4 | STW-B11 在 live fixture 里无法构造窗口滚动（`#panel` 固定 600px 高、视口 900，body 不滚动） | 改为滚动 `.cm-scroller`（`f.lv().scrollDOM`）+ `page.setViewportSize` |
| M5 | R5「可覆盖侧栏 / 对话面板」零覆盖（溢出区只落在 `body` 上） | 新增 STW-B12：旁边放 `z-index:40` 兄弟面板，`elementsFromPoint` 中卡片下标更小 |
| M6 | STW-B08 在 460 宿主下很可能仍放得下（去紧凑后单行约 360–400，编辑根约 428） | 宿主宽度取 340 / 360，并先做「根宽 < 工具栏宽」前提断言 |
| M7 | STW-U03 含空断言（`toolbarPlacement` 不返回也不修改 `size`） | 改为断言返回对象无 `width` 字段 + 具体 `left` 值 |
| M8 | 「输入修改要求 `span` 的 `display !== "none"`」在删除 `.compact` 规则后恒真 | 口径改为 `.selection-ai-ask` 宽度 ≥ 148px 且无 `.compact` 类 |

## 2. 建议项与处理

| 编号 | 审核意见（摘要） | v2 处理 |
| --- | --- | --- |
| S1 | U03/U05 未给 `view`/`bounds` 具体数值，易写出 `fits === true` 的错例 | §1 全部给出具体矩形与期望值 |
| S2 | B01 建议在同一次 scenario 内比对「卡片宽 / 按钮宽之和 / `scrollWidth === clientWidth`」 | STW-B01 增加 `scrollWidth === clientWidth` 断言 |
| S3 | B09 位置不当：单元格卡片既有断言在 `markdown-live-table.test.ts`（WB-140） | STW-B09 移到该文件 |
| S4 | B05「+ 新增」含义不明，且链接行宽度 / Enter 已被 WB-72 / WB-250 覆盖 | B05 只保留浮层归属与 Esc 逐层 |
| S5 | §3 缺真机前置条件 | §3 补 `build:ui` + `dist/main` + `mkdtemp` 隔离 + onboarding「暂不配置」 |
| S6 | E04 应走真实设置项（设置 → 外观 → 界面缩放 200%），`setZoomFactor` 可能被持久化值覆盖 | STW-E04 改为走设置项 |
| S7 | E02 需写死窗口宽度（内容面板 `minSize 30%`，1440 时最小 432 与卡片 424 只差 8px） | 窗口宽取 1000 并加前提断言 |
| S8 | R4 可在浏览器层用 `viewport:{width:380}` 廉价覆盖 | 新增 STW-B13 |
| S9 | 建议增加双编辑器归属用例（`f.harness({ pair })`） | 新增 STW-B14 |

## 3. 审核者已核对无误的点（摘要）

工具数量与顺序（text 14 / cell 9）、900px 下卡片自然宽 424px；`toolbarPlacement` 加 `bounds`/`align` 不改现有调用点且 `fits` 为真时与旧公式等价（SAU-07/08/09 可原样保留）；portal 后 `f.card()` / `clickCard()` / `clickMenuItem()` 等 document 级查询仍成立；会被 portal 打破的 containment 断言只有 WB-68 与 SA-13；外部点击关闭用属性选择器，portal 后无需改代码；被取代清单完整（`format-fit` 仅被 `SelectionFormatRow.tsx` 与 WU-11 引用；`compact` 引用点已全部列出）；`verify-markdown-live-630.mjs` 与 `verify-markdown-selection-contrast.mjs` 无须连带改写。

## 4. 审核者未核对或无法确认的部分（如实记录）

1. 未运行任何新用例（实现尚不存在）；STW-B08 的单行自然宽、STW-E02/E03/E04 的真机可达性均未实测。
2. `--z-selection-float` 目前不存在（走 fallback 45）；侧栏 / 对话面板是否创建 stacking context 未逐个核对，R5 的层级结论待 STW-B12 实测。
3. 「`ResizeObserver` 在根被 `hidden` 时触发」按规范推断，未在 Chromium 实测；STW-B07 依赖该行为，实现后需实测确认。
4. `docs/630-markdown-wysiwyg-test-cases.md` 的紧凑类条目只做了关键字抽样（WU-11、WB-68 已确认），台账补全可能仍有漏项。
