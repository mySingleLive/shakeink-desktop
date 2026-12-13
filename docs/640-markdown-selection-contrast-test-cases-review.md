# 640 测试用例独立审核记录

审核者：独立子代理（verifier，只读；未修改任何文件，未运行测试/构建/Electron）。
审核对象：`docs/640-markdown-selection-contrast-test-cases.md` v1。
结论：**有条件通过**——方向正确，但至少 5 处断言存在"失效仍通过"风险，另有覆盖缺口与验证层级选择问题；修订后需重审。

## 审核确认的事实

- 根因、修复选择器与 18%/24% 取值与源码一致；CodeMirror 基础主题选区规则在 `@codemirror/view/dist/index.js:7082-7093`，`&`/`&light`/`&dark` 各展开为**恰好一个**生成类（`:6992-7006`），算特异度无需运行 StyleModule。
- 对比度算法成立：`color-mix(in oklab, C N%, transparent)` 预乘 alpha 下通道不变、只得到 alpha=N；合成在 sRGB（gamma）空间。审核复算与方案数字一致（宣纸 18% 10.52 / 24% 9.51 / 24%@#f8f3e4 9.44；玄墨 18% 12.34 / 24% 11.07；修复前 `#d7d4f0` vs `#ece7e1` = **1.17**）。
- Electron 主路径成立：「世界观介绍」用 `MarkdownEditor` + `live`（`WorldPanel.tsx:163-174`），打开即 `.cm-editor.cm-live`；侧栏「创建世界」存在；`scripts/seed-electron-fixture.ts` 不建世界，故建世界是必要步骤。
- 容器底色实际来自 `.desktop-markdown-editor`（`bg-editor` → `--editor-bg`；宣纸在 `.paper .workspace-content` 内为 `#f8f3e4`，`desktop.css:258`）。

## 必须修改项与处置（v2 已采纳）

1. **U01/U02 脆弱**：解析不到基础规则时"大于最大值"恒真；未断言基础规则不含 `!important`；只比 light 分支。→ v2 改为：找不到 light/dark 规则即 FAIL、断言基础选区规则无 `!important`、取 light+dark 最大特异度、聚焦规则必须含 `> .cm-scroller > .cm-selectionLayer .cm-selectionBackground` 形状且类数 ≥ 6，并新增 `@codemirror/view` 版本哨兵（6.44.3）。
2. **对比度口径未定义**：合成空间、oklab 往返容差、容器底色来源。→ v2 §0 写明预乘 alpha + sRGB（gamma）合成、容差 ≤3/255、容器底色取首个 alpha=1 祖先且必须属于已知 `--editor-bg` 令牌。
3. **防空转**：选区缺失/透明/尺寸 0 时合成色≈容器底色会"通过"；向上取底色可能落到 `rgba(0,0,0,0)`；`color-mix` 计算值可能是 `oklab(...)`/`color(srgb …)`，只认 rgb/rgba 会解析失败后误判。→ v2 改为：元素必须存在且宽高 > 0、alpha ≥ 0.1、颜色一律在页面内用 canvas 归一化且解析失败即 FAIL、底色取首个不透明祖先并校验令牌、CM 基础色用数值通道比较。
4. **Electron 流程缺步骤**：切玄墨并断言 `ink` 类；选区 AI 卡片（`live.ai`）可能压住取样区；失焦制造方式未定义；构建前置（`build:ui` 与 `dist/main`）。→ v2 C 节补齐：切主题后断言 `ink`、取样矩形与 `.selection-ai-card` 不相交、`blur()` 后断言 `cm-focused` 消失且选区仍在、写明构建前置。
5. **缺修复前后对比**。→ v2 C 节要求同一脚本在修复前构建跑 `before-fix`（记录 E04 FAIL 与 1.17:1），修复后跑 `after-fix`，两份报告与截图都保留。
6. **§D 限制不全**：≥4.5:1 只对 `--foreground` 成立；只读/分屏同规则；AI mark 叠加时选区色被遮住（既有行为）。→ v2 E 节逐条写明。

## 建议项与处置

1. 增加浏览器层用例（`tests/helpers/markdown-live-fixture.ts` 提供真实 Chromium + 真实 globals/desktop/live CSS + `f.harness`/`f.setTheme`/`page.mouse`）→ **已采纳**（v2 B 节 MSC-B01–B05），并写明该层不在 `npm test` 内、单独运行。
2. 版本哨兵 → **已采纳**（MSC-U01）。
3. E07 改为真实拖选 + 截图诊断，读不到记 `null` → **已采纳**。
4. E06 取样算法写成可复核步骤（CSS 像素 clip、内缩、众数色、与卡片不相交、期望合成色写进报告）→ **已采纳**。
5. U03/U04 在修复前也成立，只能算回归守卫 → **已采纳**（v2 标注"回归守卫，不计入证明修复有效"）。

## 审核未验证项

审核者只做静态核对：未运行 `npm test`、typecheck、构建或任何 Electron/Chromium 实例，未取像素；"修复后实际渲染可读"须由实现后的真实运行兑现。
