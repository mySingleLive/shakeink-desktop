# 641 技术方案独立审核记录

- 审核对象：`docs/641-selection-toolbar-fixed-width-plan.md` v1
- 审核者：独立子代理（verifier，只读，未修改任何文件，未运行测试）
- 日期：2026-12-14
- 结论：**需修订后实施**（方向正确，5 条必须修复 + 8 条建议）

## 1. 必须修复项与处理

| 编号 | 审核意见（摘要） | v2 处理 |
| --- | --- | --- |
| M1 | 失效用例清单漏了章节宿主 `tests/browser/selection-ai.test.ts` 的 SA-13（断言 `.selection-ai-toolbar.compact` 数量为 1，且卡片完全在编辑器根内），与新规则直接冲突；§7 也未列该文件 | §5.6 与 §7 增列 SA-13 与该文件，按新规格改写 |
| M2 | portal 到 body 后，切换内容标签页（`ContentTabs` 保持挂载、仅 `hidden`）会让浮层残留：根与窗格 `getBoundingClientRect()` 全 0，`fits` 为假、`hidden` 为假，卡片会可见地悬在窗口左上角 | §4.3 增加「不可见守卫」（根无盒、`[hidden]/[inert]`、窗格宽高为 0 → `display: none`），并加入浏览器用例 |
| M3 | `place()` 同时服务工具栏与修改要求输入框；统一返回视口坐标会让仍留在根内的 `SelectionRequestBox` 整体偏移 | §4.3 拆成 `placeFloat()`（视口 + fixed）与 `placeInRoot()`（保持现状），明确请求框调用点不改 |
| M4 | R4 在真实配置下可达：主窗口 `minWidth: 760` + 界面缩放最高 200%（`webContents.setZoomFactor`）→ CSS 视口约 380 px，卡片自然宽约 430 px，右端约 50 px 落在视口外不可点击；方案未写清后果 | §3 R4 写明已知限制（宽度恒定优先，不加 `max-width`），§6 增加 100% / 200% 缩放实测 |
| M5 | `command-scope.ts` 补丁点写错：文件中没有 `editor` 变量，真正要改的是最后一条 `target?.closest(".desktop-markdown-editor")` 判定 | §4.4 改为「只替换最后一条判定，不新增变量、不改判定顺序」 |

## 2. 建议项与处理

| 编号 | 审核意见（摘要） | v2 处理 |
| --- | --- | --- |
| S1 | 首屏宽度需在 layout 阶段测量，否则首帧用兜底值定位再跳位 | §4.5 改为 `useLayoutEffect` 绘制前测量并 `force()` |
| S2 | `document.body` 只能在 `toolbar` 分支内取，避免预渲染抛错 | §4.3 明确 |
| S3 | 章节宿主根无 transform/contain，可能不需要 portal | **不采纳**：统一 portal 更稳（实时预览根有 `container-type: inline-size`，章节路径的祖先是否有包含块未实测），归属解析已覆盖两类宿主 |
| S4 | `floatingOwner` 用属性标记 + 查表更简单可测 | 采纳：容器带 `data-floating-owner`，`floatingOwner` 先 `closest` 再查表 |
| S5 | `tests/helpers/markdown-live-ai.ts` 的 `compact` 字段删除 | §5.6 采纳 |
| S6 | `docs/630` 相关条目需标注被取代 | §7 采纳 |
| S7 | 验收文档显式写明表格控件 AI 行不随之变更 | §1 采纳 |
| S8 | z-index 45 用具名变量 | §4.3 采纳（`--z-selection-float`） |

## 3. 审核者已核对无误的点（摘要）

裁切根因、宽度随编辑器变化的两条通路、定位夹取、宽编辑器下删除 `fit` 的几何等价性（`WB-61`、表格 cell 行断言仍应成立）、现有 placement 单测在 `fits` 为真时等价、Escape 归属扩展的必要性与充分性、点击外部关闭与表格控件判断对 portal 安全、命令派发不会改写浮层焦点、章节宿主根推断仍成立、主题变量继承、缩放坐标同域。

## 4. 审核者未核对或无法确认的部分（如实记录）

1. 未运行任何测试 / 脚本；失效用例清单为源码推断，非执行结果。
2. 未实测卡片自然宽度（R1 的具体 px 为推算）。
3. `container-type: inline-size` 使 fixed 后代被裁切这一结论基于 CSS Containment 规范，未在 Chromium 实测（方案选择 portal，不依赖该结论）。
4. 未逐行通读 `docs/630-markdown-wysiwyg-test-cases.md` 的全部紧凑类条目。
5. 未验证多显示器 / 高 DPI 下 fixed 坐标与 `elementFromPoint` 表现，以及窗口最大化 / 全屏切换时重定位监听是否足够。
