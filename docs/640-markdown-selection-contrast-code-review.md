# 640 代码审核记录

审核者：独立子代理（verifier，只读；未修改任何文件，未运行 npm test / typecheck / 构建 / Electron）。
审核对象：`src/components/editor/live/live.css`（选区规则）、`tests/unit/markdown-selection-contrast.test.ts`、`tests/browser/markdown-selection-contrast.test.ts`、`scripts/verify-markdown-selection-contrast.mjs`、640 系列文档。
结论：**有条件通过**——CSS 修复正确且有真实 Electron 计算值证明；遗留问题都在验证资料与卫生面，不改变产品行为。

## 审核确认的事实

1. `live.css` 现状：未聚焦 0,4,0、聚焦结构性选择器 0,6,0，无 `!important`，取值仍为 `--primary` 18%/24% 淡洗。
2. CodeMirror 基础主题真实写法（`@codemirror/view/dist/index.js:7082-7093`）与 `buildTheme.finish`（`:6996-7000`）只把单个 `&`/`&light`/`&dark` 换成一个生成类，0,5,0 / 0,2,0 的算法正确，产品 6/4 稳定胜出，与注入顺序无关。
3. 真实 Electron 数值证据：`after-fix` 的 MSC-E04 选区计算值为 `oklab(0.687824 … / 0.24)`（玄墨 `--primary`），合成 `rgb(66,39,32)` 对 `rgb(236,231,225)` = **11.08:1**；未聚焦 12.36:1；宣纸 9.49:1 / 10.44:1；容器实测 `#f8f3e4` / `#100d0c`。`before-fix` 报告保留 `rgb(215,212,240)` + **1.17:1**。
4. 回归面未受影响：变更只作用于 `.cm-selectionBackground`；`hideNativeSelection` 在 `::selection` 上、与绘制层无关；表格 ranging 规则仍在；`mark.selection-ai-range` 为行内 mark、绘制层 zIndex 为负；只读/分屏同用一份规则。
5. 全仓仅一个 CodeMirror 实例（`LiveMarkdownView.tsx:278`）；Monaco 与预览面板 `::selection` 不在本改动面。
6. 单元测试静态自洽：版本哨兵与安装版本一致；三处 CSS 正则目标存在；特异度正则对 `::selection` 计 1、`&light` 记 1 类。
7. 隔离与合规：`mkdtemp` + `SHAKEINK_TEST_ROOT`，结束删除临时根；夹具只含夹具数据；未改设计令牌；无示例作品/模型/Key；无 HTTP 监听。

## 必须修复项与处置

1. **文档与脚本口径不一致**：用例文档的 MSC-E06 仍写"内缩后众数色、通道差 ≤ 3"，实现已改为"选区矩形内产品色像素占比 ≥ 30% + 正文色字形像素 ≥ 200，容差 ±12/通道"。→ **已处置**：用例文档 C 节已回写为实现口径。
2. **`scripts/tmp/` 临时探查脚本留在仓库**（`contrast.mjs`、`probe-*.mjs`、`analyze-*.mjs`、`live.css.fixed`）。→ **已处置**：验证完成后整目录删除。

## 建议项与处置

1. 像素占比分子取自外扩 30px 区域 → **已采纳**：改为只在选区矩形内计数。
2. 退出码只统计已登记用例 → **已采纳**：脚本现在要求 `MSC-E01`–`MSC-E06`、`MSC-E08` 全部执行且 PASS。
3. MSC-B05 只读用例过弱 → **已采纳**：补 `cm-live-readonly`、`contenteditable="false"`、期望合成色与对比度断言。
4. 重复的"与卡片不相交"断言 → **已采纳**：`measure` 中的那条已删除，只保留像素检查里的一条。
5. 缺 640 验证总结文档；中途两次 FAIL 报告被覆盖 → **已采纳**：新增 `docs/640-markdown-selection-contrast-verification.md`，并如实记录被覆盖的中间运行。
6. `match(...)![1]` 建议 assert 化 → **未采纳**（本轮不改，避免扩大改动面；失败时会以 TypeError 暴露，同样不会静默通过）。
7. 证据目录体积与孤儿截图 → **部分采纳**：孤儿截图已随目录清理；整窗截图保留（像素断言需要）。
8. `playwright-core` 未在 package.json 声明 → 与既有脚本同惯例，**不改**。

## 审核未验证项

审核者未运行任何测试、构建或 Electron；单元与浏览器层的实际通过状态由本轮实现后的真实运行给出（见验证总结）。Windows 实机与安装包离线启动不在范围。
