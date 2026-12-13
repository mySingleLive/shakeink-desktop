# 641 代码审核记录

- 审核对象：本轮实现（`docs/641-selection-toolbar-fixed-width-plan.md` v2 落地代码）
- 审核者：独立子代理（verifier，只读；自写针对性探针放在 `/tmp`，未修改项目文件）
- 日期：2026-12-14
- 结论：**需修复后合并**（主路径合格；1 项新引入的定位缺陷 + 真机证据缺失）。两项必须修复均已处理，见 §1。

## 1. 必须修复项与处理

| 编号 | 审核意见（摘要，含实测证据） | 处理 |
| --- | --- | --- |
| M1 | `useSelectionAiLayer.tsx`：浮层被守卫隐藏（`display: none`）时 `toolbarRef.current.offsetWidth` 量到 0，下一帧用 0 宽定位，卡片左缘落在选区中心而不是「中心 − 半宽」；若「不可见 → 可见」不改变根尺寸（如 `inert` 切换，`DashboardShell` 的 `contentInteractionPaused` / `underlayInert` 会用到），只有一次 MutationObserver 触发的渲染，卡片停在错误位置直到下一次 scroll / resize。审核者实测：`hidden` 路径自愈（根尺寸 0→N 触发 ResizeObserver 二次渲染）；`inert` 路径偏移 117.6px，需再触发一次 resize 才回正 | **已修**：保留最近一次非零实测宽高（`toolbarSize` ref），守卫期间与未挂载时不再用 0 参与定位；宽高都非零才更新缓存 |
| M2 | 真实 Electron 证据缺失：`scripts/verify-selection-toolbar-width.mjs` 存在但 `docs/641-selection-toolbar-fixed-width-evidence/` 只有无关的 `full-test-bounded.tap`，没有 report.json / PNG；按仓库约定不得把未执行标为真实通过 | **已补**：真实 Electron 运行 `after-fix` 标签，STW-E01–E06 全部 PASS，`report.json` + 4 张 PNG 落盘（数据见验证文档 §3） |

## 2. 建议项与处理

| 编号 | 审核意见（摘要） | 处理 |
| --- | --- | --- |
| S1 | `live-escape.ts` 注释仍写「menus (heading / more formats / insert diagram)」，「更多格式」菜单本轮已删除 | 已改为「menus (heading / insert diagram)」 |
| S2 | `STW-B14` 标题声称「另一编辑器的浮层不响应本编辑器的 Escape」，实际只断言归属映射 | 标题降为「浮层只归属打开它的编辑器（归属不串）」，断言与标题一致 |
| S3 | 文档台账未同步：`docs/630-*` 三份文档仍写折叠 / `compactWidth`；用例文档留着「单行工具栏预计 360–400px」占位 | 三份 630 文档已加「已被 docs/641 取代」横幅；用例文档 §0 换成实测值（文本双层 424px、单元格 390.55px、章节单行真机 429.55px） |
| S4 | `visibleDesktopCommandTarget` 认 `[aria-hidden="true"]`，而 `placeFloat` 的守卫只看 `[hidden],[inert]`，口径不一致 | **不改**，记为已知边界：若给守卫加 `aria-hidden`，任何把可见编辑器标成 `aria-hidden` 的容器都会让工具栏消失，代价大于收益；当前 Base UI 弹层层级更高，不构成回归 |

## 3. 审核者已核对无误的点（摘要）

- **需求规则（实测）**：R1 宽度恒定（文本双层 424px、单元格 390.55px，340/380/480/500/900 编辑器宽下一致；14/9 个工具常显、无 `.compact`、无 `.selection-ai-fmenu`）；R2 放得下时与旧公式逐字等价；R3 放不下只夹 App 边界（340 窗格下卡片 152→542.6，超出编辑器右界、仍在 1280 视口内）；R4 贴左溢出不缩小；R5 portal 到 body + `position: fixed`，`html/body` 上无 transform/filter/zoom/contain；单行工具栏与单元格卡片走同一条 `placeFloat` 路径。
- **浮层归属（审核者自写探针 3/3 通过）**：焦点在 portal 卡片按钮时 `commandScope = "preview"`、Esc 关闭卡片；链接地址行内 `<input>` 时 `liveEditorEscapeOwner().kind = "link"`、`commandScope = "input"`、Esc 逐层回退；点击卡片外仍关闭。
- **归属改动依赖面**：外部判定（`useSelectionAiLayer` 的 document mousedown、`table/widget.ts` 的 cell focusout、`PlanningWorkspace` 的 `inside()`）均已覆盖；未发现依赖 `.desktop-markdown-editor .selection-ai-*` 的选择器；主题变量与 `--font-ui` 定义在 `html`/`:root`，portal 后仍继承（卡片宽度 portal 前后同为 424px）。
- **死代码 / 残留**：`format-fit.ts` 已删除且全仓无引用；`SelectionToolbar` / `SelectionFormatRow` 无 `fit` / `compact` / `available` 入参；`SelectionRequestBox`、处理面板、撤销条、表格卡片 AI 行未被卷入 portal。
- **独立复跑**：`npx tsc --noEmit` 通过；`tests/unit/{floating-layers,selection-ai,command-scope,markdown-live-commands,markdown-live-misc}` 43 项通过；`markdown-live-table.test.ts` 的 STW-B09 非空跑（单元格卡片 390.55 > 340+16，窄窗格分支确实执行）。

## 4. 审核者未核对或无法确认的部分（如实记录）

1. 真机 Electron 在审核时全部未运行（已由本轮补跑，见验证文档 §3）。
2. 全量套件未由审核者复跑（只跑了上列 43 项单测 + 自写探针）。
3. `inert` 路径的端到端可达性：机制已复现，但「用户实际能否在卡片打开时走到 `contentInteractionPaused` / `underlayInert`」需真机流程确认（`hidden` 路径已实测自愈）。
4. 玄墨主题下的视觉一致性未做像素对比（只核对了选择器可继承性）。
5. 工作区混有其他轮次的未提交改动，审核按「当前文件内容」判断，未以 `git diff` 划分轮次范围。
