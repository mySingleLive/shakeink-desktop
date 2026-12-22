# 683　宣纸窄栏二级标题行标

## 技术方案

宣纸 H2 的左竖线宽 3 px。通用编辑器正文左右留白在容器宽度不足 520 px 时从 44 px 缩到 22 px，行标却始终向左偏移 20 px，导致标记伸出滚动区域。见 [682 的窄栏截图](682-character-markdown-evidence/profile.png)。

只修改通用组件的 [live.css](../src/components/editor/live/live.css)。宣纸 H2 的行标间距跟随正文留白，宽栏仍为 20 px，窄栏复用普通行标的 8 px。保留标题竖线、字号和正文留白。紧凑自增高模式的正文只有 10 px 留白，在该模式下为宣纸 H2 行预留差额，避免行标越界或聚焦时标题移动。玄墨、其他行标、编辑逻辑和各面板均不改动。

方案独立审核通过。紧凑模式不分宽窄，宣纸 H2 行始终补足 12 px 左侧空间，行标偏移采用 8 px。

## 测试用例

- 扩展通用编辑器 Chromium 用例 WB-29，点击二级标题，实测行标左右边界。要求内容为 H2，完整位于滚动视口内，右侧与标题竖线留有空隙。保留原有宽栏 H2、H3 和分隔线检查。
- 在聚焦状态下调整容器宽度，检查窄栏、520 px 分界两侧、宽栏再缩回窄栏。核对正文 22 / 44 px 留白、宣纸的 3 px 竖线和 8 / 20 px 行标偏移。玄墨宽窄栏保持原样。
- 在紧凑自增高模式检查宣纸 H2 宽窄栏行标可见且聚焦前后位置稳定，普通正文仍保留 10 px 内边距。
- 先记录旧样式失败，再修复并独立审核代码。回归 Markdown 及跨面板用例，构建后在隔离的 macOS Electron 窄栏复核截图。

用例独立审核通过。分界以容器实际内容宽度为准，行标位置从标题内边距框算起，计入左边框宽度。

## 实现与验证

2026-12-22，macOS arm64。修改前普通窄栏和紧凑模式的 H2 左缘分别超出滚动视口 8.66 px 和 20.66 px，宽栏对照通过。修改后在 326、519、520、800 px 和缩回 326 px 时行标均在视口内。普通窄栏的行标左缘距视口约 3.34 px，右缘距竖线 5 px。

产品改动仅在通用编辑器样式中。紧凑模式仅宣纸 H2 行向右移 12 px，长标题可能提早换行。正文、宽栏常规模式、玄墨和各面板组件保持原样。代码及测试复审通过。

- 使用临时作品启动真实 macOS Electron。对照[修复前](682-character-markdown-evidence/profile.png)和[修复后](683-markdown-h2-evidence/profile.png)，H2 两个字符均完整显示。编辑框内仅行标位置的像素有变化，框外标题分隔线上有 7 个像素不同。[玄墨截图](683-markdown-h2-evidence/profile-ink.png)与 682 逐字节一致。拖动分栏、切换代码、分屏和预览均通过。
- Chromium 相关回归 165/165 通过。涵盖通用编辑器、角色与文风同宽对照、世界观、伏笔和等级体系等。浏览器用例使用真实组件及测试接口。补充伪元素可见性和实际定位检查后，输入测试复跑 73/73 通过。
- Markdown 与选区单元测试 110/110 通过。TypeScript、修改测试文件的 Next.js Core Web Vitals 检查及 Next.js 生产构建通过。
- 未执行 Windows 实机或安装包验证。本轮回归聚焦编辑器和使用它的面板，未重跑上轮的全仓单元与集成测试。

### 复跑命令

```sh
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=2 --test-timeout=160000 tests/unit/{markdown*,selection-ai}.test.ts
node --import tsx --test --test-concurrency=2 --test-timeout=160000 tests/browser/{markdown-live-typing,markdown-live-chrome,markdown-live-panels,markdown-live-split,markdown-live-fidelity,markdown-live-format,character-profile,foreshadow-grow,novel-import-semantic-native}.test.ts
node node_modules/typescript/bin/tsc --noEmit
env NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next build
sed 's@docs/682-character-markdown-evidence@docs/683-markdown-h2-evidence@' scripts/verify-character-panel.mjs | node --input-type=module - --markdown
```
