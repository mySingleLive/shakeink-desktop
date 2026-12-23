# 699 紧凑短字段：编辑器文本区底边与边框之间留白

日期：2026-12-23。用户反馈（附截图，角色面板「核心恐惧」等短字段）：图中 Markdown 编辑器的下边界和外边框之间可以留一点留白（编辑器之外留白）。

## 1. 确认后的理解

先在真实应用里量了这个字段（隔离数据根，窗口 1440×940）：

- 只有一层边框：编辑器根节点 `.desktop-markdown-editor` 的 1px 边框；字段容器、分组、面板都没有边框。
- 编辑器文本区（`.cm-editor` / `.cm-scroller` / `.cm-content`）的底边正好贴在这条边框上（间距 0）。
- 文字离边框的 8px 来自文本区自己的 `.cm-content { padding-block: 34px 8px }`。

用户选择：

1. 留白加在带边框的外层（文本区不贴边框，在编辑器之外），不是加大文本区自己的内边距。
2. 只用于图中这类 grow compact 短字段（`compactSettingMarkdownProps`：角色面板的简介、欲望、弧线、关系等）。

## 2. 改动

`src/components/editor/live/live.css`（紧凑字段规则之后）一行：

```css
.md-live-shell.md-live-compact > .desktop-markdown-editor { padding-bottom: 8px; }
```

- 只作用于显式启用 `live.grow.compact` 的编辑器（`.md-live-compact`）；普通编辑器、章节正文、伏笔字段不变。
- 文本区自己的内边距不变；预览 / 代码 / 分屏三个视图一致。
- 最小高度 100px 的字段：框高不变（border-box，内边距计入），文本区相应矮 8px；内容超过最小高度的字段：框高 +8px。

## 3. 验证

浏览器（真实组件 + 真实 CSS，系统 Google Chrome）：

| 文件 | 结果 |
| --- | --- |
| `character-profile` | 21/21 |
| `character-arc` | 5/5 |
| `character-relations` | 9/9 |
| `arc-stage-chapter-picker` | 2/2 |
| `selection-toolbar-width`（含 STB-B03 grow 短字段） | 14/14 |

真实 Electron（`out/` 重新构建，隔离数据根，窗口 1440×940；同一会话里临时关掉这条规则量「改动前」）：

| 检查 | 结果 |
| --- | --- |
| 字段是 grow compact 短字段 | 通过 |
| 文本区底边与边框内缘之间 8px（±0.5） | 通过（实测 8，根节点 `padding-bottom: 8px`） |
| 改动前文本区底边贴着边框（对照） | 通过（实测 0） |
| 文字到边框的距离随之 +8 | 通过（9 → 17） |
| 文本区自己的内边距不变 | 通过（`34px 22px 8px`） |
| 无 pageerror | 通过 |

证据：`docs/699-compact-editor-bottom-gap-evidence/report.json`、`before.png`、`after.png`。

## 4. 范围说明

- 一处 CSS；未走完整的「方案 → 独立审核 → 用例 → 独立审核 → code review」流程（沿用 docs/642 的小修复先例），改动、回归用例与验证结果如实记录于本文件。
- 未执行：Windows、安装包；全量 `npm test` 未重跑（样式改动，单元与集成用例不覆盖样式；受影响的组件浏览器用例已全部通过）。
- 留白量取 8px（与文本区现有底部内边距同量）；如需更小或更大，改这一处数值即可。
