# 640 测试用例 v2（Markdown 实时预览框选文字看不清）

方案：`docs/640-markdown-selection-contrast-plan.md` v2；方案审核：`docs/640-markdown-selection-contrast-plan-review.md`；用例审核：`docs/640-markdown-selection-contrast-test-cases-review.md`；代码审核：`docs/640-markdown-selection-contrast-code-review.md`。
v2 依据用例审核修订：新增浏览器层（真实级联）用例；补齐防空转断言；写明合成空间与容差；补修复前后对比；补限制说明。本文档与实现保持一致（代码审核后已回写像素证据口径）。

## 0. 颜色与对比度口径（三层共用）

- `color-mix(in oklab, var(--primary) N%, transparent)`：与 alpha=0 的颜色在预乘 alpha 下混合，矩形色彩空间下通道不变、只得到 alpha=N。
- 合成：`N × primary_srgb + (1-N) × 容器底色_srgb`，在 **sRGB（gamma 编码）** 空间按预乘 alpha 合成；WCAG 相对亮度用同一组 gamma 编码值。
- 颜色归一化：计算值可能是 `rgb()` / `color(srgb …)` / `oklab(…)`，一律在页面内用 1×1 canvas 归一化为 sRGB+alpha；**解析失败即 FAIL，不回退默认值**。
- 容差：canvas 归一化与 oklab 往返每通道误差 ≤ 3/255；与期望合成色比较时通道差 ≤ 3。
- 容器底色：从 `.cm-editor.cm-live` 向上取**首个 alpha=1** 的祖先背景（应为 `--editor-bg`：宣纸 `#f8f3e4`、玄墨 `#100d0c`）；取不到或不属于已知令牌值即 FAIL，并把取到的元素与颜色写进报告。
- 对比度断言一律写 `ratio >= 4.5`（`NaN` 不通过）。

## A. 单元测试（`tests/unit/markdown-selection-contrast.test.ts`，随 `npm test` 运行）

文本形状哨兵，**不能**证明渲染结果（unit 层无真实级联）；证明渲染的是 B/C 层。

| ID | 用例 | 断言 |
| --- | --- | --- |
| MSC-U01 | 版本哨兵 | `node_modules/@codemirror/view/package.json` 版本为 `6.44.3`；变了即 FAIL，提示人工复核基础主题形状 |
| MSC-U02 | 未聚焦规则压过 CodeMirror 基础主题 | 从 `@codemirror/view/dist/index.js` 解析含 `cm-selectionBackground` 的基础主题规则：必须**找到** light 与 dark 各一条未聚焦规则（找不到即 FAIL），`&`/`&light`/`&dark` 各记 1 个类；`live.css` 未聚焦规则特异度严格大于两者最大值 |
| MSC-U03 | 聚焦规则压过 CodeMirror 基础主题 | 同上，聚焦规则必须包含 `> .cm-scroller > .cm-selectionLayer .cm-selectionBackground` 形状且类数 ≥ 6，并严格大于 CodeMirror light/dark 聚焦规则最大值 |
| MSC-U04 | 基础主题选区规则不得带 `!important` | 解析到的选区规则声明中不含 `!important`（一旦带上，特异度断言将失效，必须 FAIL） |
| MSC-U05 | 选区底色取产品令牌（回归守卫） | `live.css` 选区规则使用 `var(--primary)` 的 `color-mix`；声明里不含 `#d7d4f0` / `#d9d9d9` |
| MSC-U06 | 不破坏既有选区约定（回归守卫） | `live.css` 没有覆盖 `.cm-line ::selection`；表格 ranging 规则（`transparent !important`）仍在 |
| MSC-U07 | 合成对比度达标 | 宣纸（容器 `#f8f3e4`）与玄墨（`#100d0c`）下 18%/24% 合成色对 `--foreground` 的对比度 ≥ 4.5:1 |

MSC-U05/U06 在修复前也成立，只作回归守卫，不计入"证明修复有效"。

## B. 浏览器层（`tests/browser/markdown-selection-contrast.test.ts`，真实 Chromium + 真实 globals/desktop/live CSS + 真实 CodeMirror）

运行：`node --import tsx --test tests/browser/markdown-selection-contrast.test.ts`（`npm test` 不含该层）。

| ID | 用例 | 断言 |
| --- | --- | --- |
| MSC-B01 | 宣纸·聚焦 | 真实鼠标拖选后 `.cm-selectionBackground` 存在、宽高 > 0、alpha ≥ 0.1；归一化颜色与期望合成色（`--primary` 24% over 容器底色）通道差 ≤ 3；数值上不等于 CodeMirror 基础主题色；对正文计算色对比度 ≥ 4.5:1 |
| MSC-B02 | 宣纸·未聚焦 | `document.activeElement.blur()` 后 `cm-focused` 消失且选区仍存在；alpha 为 18% 档；同 B01 断言 |
| MSC-B03 | 玄墨·聚焦 | 同 B01（修复前该场景为 `#d7d4f0` vs `#ece7e1` = 1.17:1） |
| MSC-B04 | 玄墨·未聚焦 | 同 B02 |
| MSC-B05 | 只读实时视图同色同强度 | 断言 `cm-live-readonly` 类存在且 `contenteditable="false"`；框选后与 B01/B03 同强度断言（期望合成色、对比度、非基础主题色） |

## C. 真实 Electron（`scripts/verify-markdown-selection-contrast.mjs`）

前置：`npm run build:ui`（CSS 改动需重新生成 `out/`；主进程入口 `dist/main/index.cjs` 已存在，本轮不改主进程）；隔离数据根 + `scripts/seed-electron-fixture.ts`；不用真实模型与 Key。
流程：启动 → 关闭首启提示 → 侧栏「创建世界」→ 打开「世界观介绍」实时预览 → 真实鼠标拖选。
退出码：`MSC-E01`–`MSC-E06`、`MSC-E08` 必须全部执行且 PASS，否则非零退出。

| ID | 用例 | 断言 |
| --- | --- | --- |
| MSC-E01 | 实时预览可达 | `.cm-editor.cm-live` 存在且正文非空 |
| MSC-E02 | 宣纸·聚焦 | 选区元素存在、非空选区、宽高 > 0、alpha ≥ 0.1；容器底色为 `--editor-bg`；合成色为 `--primary` 24% 淡洗（通道差 ≤ 3）；数值上不等于 CodeMirror 基础主题色；对正文色对比度 ≥ 4.5:1 |
| MSC-E03 | 宣纸·未聚焦 | 失焦后 `cm-focused` 消失且选区仍存在；18% 档；同 E02 |
| MSC-E04 | 玄墨·聚焦 | 切换主题后断言 `html` 带 `ink` 类；同 E02（修复前 1.17:1） |
| MSC-E05 | 玄墨·未聚焦 | 同 E03 |
| MSC-E06 | 像素证据 | 整窗截图后**只在选区矩形内**统计：产品选区色像素占矩形面积 ≥ 30%、正文色字形像素 ≥ 200（容差 ±12/通道，因 `body::before` 纸纹颗粒叠加会让实际像素比计算合成色最多暗约 9 级）；选区矩形与 `.selection-ai-card` 不相交 |
| MSC-E07 | 原生选区诊断（不改代码） | 真实点进表格单元格并用 Shift+→ 选中文字后记录 `getComputedStyle(cell, "::selection")`、焦点状态与截图；读不到就记 `null`，不设通过门槛 |
| MSC-E08 | 运行期无脚本错误 | `pageerror` 为空 |

**修复前后对比**：同一脚本在修复前构建上跑一轮（标签 `before-fix`），记录 MSC-E02/E04/E06 = FAIL 与 1.17:1；修复并重新构建后再跑（标签 `after-fix`）。两份 `report.json` 与截图都保留在 `docs/640-markdown-selection-contrast-evidence/`。迭代过程中被覆盖的中间报告（像素取样口径调整前）在验证总结里如实记录。

## D. 回归

| ID | 用例 | 断言 |
| --- | --- | --- |
| MSC-R01 | 全量单元 + 集成 | `npm test` 退出码 0 |
| MSC-R02 | 类型检查 | `npm run typecheck` 退出码 0 |
| MSC-R03 | 浏览器层 | `node --import tsx --test tests/browser/markdown-selection-contrast.test.ts` 退出码 0 |

## E. 限制（如实记录）

- ≥4.5:1 只对**正文前景色 `--foreground`** 成立；选中弱化/彩色文字时为 3.0–4.4（玄墨 `--muted-foreground` 4.40；宣纸 `--primary` 3.90、`--ink-blue` 4.43、`--muted-foreground` 3.01）。这是已批准选区色的固有取舍，本轮不改。
- 只读实时视图与可编辑同色（`live.css` 规则不区分 `cm-live-readonly`），分屏右侧同理。
- AI 处理高亮（`mark.selection-ai-range`）与 `cm-md-hl` 是行内背景，绘制层 zIndex 为 -1，被选中范围内选区色会被 mark 遮住——既有行为，非本次回归。
- 原生选区（表格单元格）本轮只诊断不改；如实测看不清另立条目。
- 不执行：Windows 实机、安装包离线启动、系统输入法。
