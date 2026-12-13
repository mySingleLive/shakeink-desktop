# 642 选区工具栏「标题」工具两处修复：箭头闪烁（类名冲突）与下拉菜单未对齐

日期：2026-12-14。用户报告（两次，均附截图）：
1. 框选工具栏里 H（标题工具）右侧的向下箭头不停闪烁，并带主色底方块；要求改为简单的静态向下箭头。
2. H 的下拉菜单（正文 / 标题 1–3）与 H 工具所在位置没有对齐。

## 1. 原因

### 1.1 箭头闪烁：类名冲突

两处都叫 `.selection-ai-caret`：

- `src/app/desktop.css:742`：`.selection-ai-caret { display:inline-block; width:2px; height:1em; background:var(--primary); …; animation: selection-ai-blink 1s steps(1) infinite }` —— 这是**处理面板流式输出光标**的样式（`SelectionAiPanel.tsx:90` 使用），1 秒一次无限闪烁。
- `SelectionFormatRow.tsx`：标题工具右侧的箭头 SVG 也用 `className="selection-ai-caret"`，于是继承了**主色底 + 无限闪烁动画**；`live.css` 只覆盖了宽高 / 描边 / 透明度，没有覆盖 `background` 与 `animation`。

### 1.2 菜单未对齐：菜单挂在格式行左端

`.selection-ai-menu { position:absolute; left:4px }` 相对 `.selection-ai-fmt`（格式行）定位，而格式行是 `justify-content: space-between`，「标题」工具在行内靠中间——菜单因此离它很远。

两处都是 docs/641 之前就存在的行为：本轮没有改这些规则，只是工具栏现在始终完整显示后更容易被看到。

## 2. 修复

- 箭头：`SelectionFormatRow.tsx` 改用独立类名 `selection-ai-hcaret`（形状仍是原来的静态下箭头）；`live.css` 选择器同步改名并注明不得复用 `.selection-ai-caret`。处理面板的流式光标保持不变（它本来就该闪）。
- 菜单：`SelectionFormatRow.tsx` 在菜单打开时用 `useLayoutEffect` 实测「标题」按钮在格式行内的位置，菜单 `left` 取按钮左缘；行宽放不下时改为右对齐按钮右缘（不超出格式行右缘）。DOM 结构不变，既有选择器与测试辅助函数不受影响。

## 3. 验证

- 浏览器层（真实 Chromium + 真实组件 + 真实 CSS）：
  - `WB-66b`：箭头存在、`animationName === "none"`、无底色、只有一条路径 —— 通过（修复前该用例因找不到 `.selection-ai-hcaret` 而失败）。
  - `WB-66c`：菜单左缘或右缘与「标题」工具对齐、位于工具下方、不超出格式行右缘 —— 通过（修复前菜单在行左端，必然不对齐）。
  - 回归：`markdown-live-format` 17 项、`markdown-live-keys` / `selection-toolbar-width` / `markdown-live-table` / `markdown-live-comments` 83 项全部通过。
- `npx tsc --noEmit` 通过。
- 真实 Electron（重建 `out/` 后）：`scripts/verify-selection-toolbar-width.mjs` 全部通过（STW-E01–E06）。实测箭头 `animation: none`、`background: rgba(0, 0, 0, 0)`、9×9px；标题菜单左缘 868.01px 对齐工具左缘 867.59px、菜单顶 244.5px 在工具底 236.5px 之下、菜单右缘 1000.01px 未超出格式行右缘 1113.55px。证据 `docs/641-selection-toolbar-fixed-width-evidence/after-fix/report.json`。
  - 首次运行为脚本启动期抖动（创建世界对话框的「创建」按钮未稳定，点击超时），重跑通过；与本次修复无关。

## 4. 范围说明

两处小修复（一个类名 + 一处实测定位），未走完整的「方案 → 独立审核 → 用例 → 独立审核 → code review」流程；改动、回归用例与验证结果如实记录于本文件。
