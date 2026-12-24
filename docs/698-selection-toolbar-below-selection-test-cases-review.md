# 698 测试用例独立审核

日期：2026-12-23。审核者：独立子代理（verifier，只读，未修改任何文件，未运行构建或测试）。审核对象：`docs/698-selection-toolbar-below-selection-test-cases.md` 初稿。结论：**有条件通过**（规则覆盖与单元算术全部正确；5 条用例修复前后同结果不判别、STB-B01 描述与实际不符、用户报告的短字段场景无浏览器用例、STB-E02 不可达）。已按 M1–M4 / S1–S5 修订用例文档。

## 1. 必须修正与处理

| 编号 | 审核意见 | 处理 |
| --- | --- | --- |
| M1 | STB-B02 不判别：编辑器贴窗口底时 `view.bottom ≈ bounds.bottom`，单行选区 `above` 在新旧参考框下都成立，旧实现同样翻上 | 改为跨满编辑器可见区的多行选区（首行贴近窗格顶、末行贴近窗口底），并加两条前置断言；旧实现贴窗格底压住选区，新实现翻到选区上方并超出编辑器上边框 |
| M2 | STB-B01 描述错：160px 编辑器单行选区贴底时旧实现是翻到选区上方，不是压住选区；用户实际场景 `grow:{min:100,compact:true}`（`character-profile-pages.tsx:71` → `setting-markdown.ts:19`）无浏览器用例 | STB-B01 描述改为「修复前翻到选区上方」；新增 STB-B03 覆盖 grow 短字段（修复前夹在编辑器内压住选区） |
| M3 | STB-U02/U03/U04 与旧实现同结果 | 三条输入改为可判别：U02 `view={top:800,bottom:900}` + `rect(150,820,300)`（新 743 / 旧 823）；U03 `view={top:200,bottom:700}`（新 492 / 旧 292）；U04 `view={top:100,bottom:200}` + `rect(150,120,300)`（新 8 / 旧 108）。每条用例表增加「旧结果」列 |
| M4 | STB-E02 不可执行：`scripts/seed-electron-fixture.ts` 只建作品 / 卷 / 章节，无角色数据 | E02 写明经角色面板「新建角色」创建角色再打开资料；并加 E02b 备用场景，E02 未执行时如实记录、不以 E02b 记为通过 |

## 2. 建议与处理

| 编号 | 审核意见 | 处理 |
| --- | --- | --- |
| S1 | STB-B03 与 STW-B11 重复，且默认 BODY 在 900×600 内无可滚动内容，滚动为空操作 | 改为长文并断言 `scrollTop` 确实变化（现 STB-B04） |
| S2 | STB-B02 给出 `setup` 串并加前置断言 `root.bottom ≈ innerHeight`（`body{overflow:hidden}`，desktop.css:100） | 已写入 STB-B02 |
| S3 | 方案 §2.5（`allowScroll` + `bounds`）与 `align` 单元格卡片的竖直新规则无用例 | 新增 STB-U08（`align` + `bounds`）与 STB-U09（`allowScroll` + `bounds`） |
| S4 | FG-06 新断言新旧规则都成立（`pickVisible` margin 150 保证下方放得下）；写明 `toBeInViewport()` 去留与 `within` 的其它用途 | §2.2 注明「只作不回归」、保留 `toBeInViewport()`、`within` 仍供请求框使用 |
| S5 | STB-B01 用条件等待并加前置断言（末行 bottom 与 scroller 底差 ≤ 2px），防 `scrollIntoView(y:'end')` 未对齐的假阳性 | 已写入 STB-B01（并改为按坐标拖选，不依赖 `drag` 的居中滚动） |

## 3. 审核者已核对无误的点（摘要）

- 单元算术逐条重算正确（U01 208 / 无 bounds 183、U02 723、U03 492、U04 8、U05 183 + `scrollBy` 25、U06、U07 278）；`rect` / `card` 与现有写法兼容，未踩 `box(left, right, top, bottom)` 的参数顺序。
- `placeFloat` 传 `bounds`、`placeInRoot` 不传；`view = viewportOf(scrollDOM)`；夹具中 `column()` 为 null；160px 矮编辑器成立（`live.css:7–8`，320px 下限来自调用方）。
- WB-60（≤ 40px）与 WB-140（0–12px）在 gap = 8 下仍成立；其余引用卡片的用例未断言竖直位置；200% 缩放与世界观编辑器可达。

## 4. 审核者未核对或无法确认的部分（如实记录）

- 按只读要求未运行任何测试或浏览器：STB-B01 / B02 的实际行高与对齐精度为源码推算。
- 未穷举全部浏览器用例的竖直断言；角色面板真实可达路径未验证（实现阶段由真实 Electron 脚本核实）。
