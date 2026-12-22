# 688　角色简介收起与字段高度

## 技术方案

角色资料、观念、弧线和关系的多字段编辑器共用 MarkdownEditor 的 live.grow 和设定类选区工具。短字段按两三行留高，长字段在三个视图中按内容排版。保留正文排版、标记和工具栏，普通设定、文风和单编辑器不变。

简介初始显示可点击的三行摘要。短文原位编辑，长文保留全文入口。首次打开后保留实例，输入跨越长短阈值时不重置撤销栈。外部点击时收起，点内部工具栏、菜单和所属浮层时保持展开。保留失焦保存、校验定位与只读状态。

独立方案审核要求区分弹层归属，避免遮挡点击目标或重复保存，收起后隐藏的编辑器不得占用焦点。

## 验收用例

- 短简介、空简介、长简介均可点击展开。手动收起或点击无焦点文字、姓名、下一编辑器后恢复摘要，点击目标仍正常工作。验证工具栏、插图菜单与选区工具不误收起。
- 输入跨越摘要阈值，核对失焦暂存、超限定位、重新打开后的撤销及只读长文。只浏览不写入。
- 实测预览、代码、分屏下的短字段高度和内容增删后的变化。两主题、窄宽布局、长文换行均检查，文风对照保留原尺寸与排版。
- 覆盖身份、心理、能力、弧线及人物关系的编辑和只读入口。用隔离临时作品在 Electron 复核实际尺寸和点击行为。

## 验证记录

- 旧版复现了短简介无摘要入口，空白人物描述内高 318 像素，弧线与代码视图短字段过高。独立用例审核要求以实际尺寸代替旧的固定高度断言，补测点击目的地和字段缩回。
- 独立代码审核后把紧凑留白限定到显式启用 live.grow.compact 的编辑器。新增普通自适应编辑器对照，并修复代码和分屏重新打开时的输入焦点。增量复核通过。
- 角色、关系、Markdown 与选区相关单元及集成测试通过 219 项。Chromium 相关回归通过 401 项。补充代码及分屏焦点、长文撤销和普通间距对照后，角色资料、弧线及关系三套用例复跑 34 项全部通过。两轮用例有重叠。
- TypeScript、桌面进程构建与 Next 静态导出通过。macOS Electron 在隔离目录用临时角色验证，短简介编辑框高 100 像素，改为 14 行后增至 447 像素，还原短文后回到 100 像素。点击别名、姓名及人物描述均收起。两主题、工具栏、三种视图、弧线、关系列表和双向关系弹窗均通过。未使用用户书稿或调用模型。

### 复跑命令

```sh
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=2 --test-timeout=180000 tests/unit/{character*,relationship*,markdown*,selection-ai*}.test.ts tests/integration/{character*,relationship*,selection-ai-service,text-selection-ai}.test.ts
node --import tsx --test --test-concurrency=3 --test-timeout=180000 --test-force-exit tests/browser/{character-*,relationship-*,arc-stage-chapter-picker,markdown-live-*,markdown-selection-contrast,foreshadow-grow}.test.ts
node --import tsx --test --test-concurrency=2 --test-timeout=180000 --test-force-exit tests/browser/character-{profile,arc,relations}.test.ts
node node_modules/typescript/bin/tsc --noEmit
node scripts/build-desktop.mjs
env NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next build
node scripts/verify-character-panel.mjs --markdown --temporary-evidence
```
