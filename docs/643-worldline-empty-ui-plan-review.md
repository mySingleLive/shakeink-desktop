# 独立审核：世界线空态与弹窗美化方案

审核对象：`docs/643-worldline-empty-ui-plan.md`（送审版）。审核方：独立子代理（verifier，只读，未修改任何仓库文件）。

## 结论

**有条件通过。** 方案方向正确，未擅自增删设计元素，也未越界改造其他对话框；但有 9 处必须修改，否则验收标准 ②（按批准设计呈现）与 ③（字段与行为完全不变）会出现实质偏差，现有回归清单也守不住 ④。

## 必须修改项与本版处理

| 编号 | 问题 | 本版处理 |
| --- | --- | --- |
| M1 | 早返回分支落点未指定，依赖未声明的 `previous / mapping / mappingEdit` | F2 明确落点：`const mapping …`、`const titles … previous …` 之后、共享 `return (` 之前；分支内复用已算好的变量与状态 |
| M2 | 丢失 `key={mapping?.id || "new"}` 重挂载与受控 `baseId`，切换时间基准后字段不刷新 | F2 明确保留该 `key` 与受控 `select`；不变量第 5 条；新增用例 WD-11 |
| M3 | 共享样式特指度会静默压掉新样式；DIA-05 钉死 `.dialog > form` 的 600px | F3 规定两段以上选择器、只新增不修改共享规则、世界线弹窗宽度 560px；回归清单加入 `dialog-appearance.test.ts` 与 `workspace-surfaces.test.ts` |
| M4 | 空态「居中」在当前 DOM 下无法实现（`wl.root` 是 `display:block`、高度自适应） | F1 给出机制：仅零世界线时给世界线根节点加 `wl.rootEmpty` 修饰类做 flex 居中，不动 `wl.root` 的 container 语义 |
| M5 | `required` 等校验属性未纳入不变量 | 不变量第 4 条逐条列出；新增用例 WD-10（名称留空不能提交） |
| M6 | 台账 sha256 未列入方案（WU-87 会红） | 新增第五节：实现后更新两条 `currentSha256`，`reason` 保留原两段标记并追加 docs/643；核对 `worldline.module.css` 是否在清单内 |
| M7 | `message`「放在主体末尾（始终可见）」自相矛盾 | F2 改为固定区（footer 上方一行），保留 `role="alert"`；新增用例 WD-12 |
| M8 | 短窗口用例需改共用夹具（22 个文件共用） | 第四节改为用例内 `page.setViewportSize`，不改夹具 |
| M9 | 设计稿 CSS 的 `--overlay / --dialog-shadow` 在产品里不存在 | F3 给出变量白名单并明令禁止；实现只用品里真实存在的变量 |

## 建议改进项与本版处理

1. 文案写死（说明行、空态三段、`details` 摘要与提示） —— F1/F2 逐条写明。
2. 回归清单补 `dialog-appearance.test.ts` 与 `workspace-surfaces.test.ts` —— 第四节已补。
3. WD-08 证明力不足 —— 用例文档改为断言其他对话框不含世界线专用结构与类，并复用 DIA-05。
4. 只读删除按钮 `disabled={readonly}` —— 不变量第 2 条已补。
5. 初始聚焦行为 —— F2 明确「不变」。
6. 真实验证维度 —— 第六节补主题/宽度/场景/时间基准四维与其他对话框对照截图。
7. 尺寸不统一（空态按钮 34px、弹窗控件 32px） —— F3 明确。
8. 遮罩保持 `position:fixed` 全窗 —— F3 明确。
9. 点名保留 `baseId` 下拉与 `removeBase` 勾选 —— F2 字段清单已点名。
10. 占位符与可访问名 —— 与设计稿一致，保留占位符方案，不新增 DOM 文本。

## 审核方核查范围

读过的文件：`docs/643-worldline-empty-ui-plan.md`、`docs/643-worldline-empty-ui-test-cases.md`、`docs/implementation-boundaries.md` 的批准块、`design/worldline-empty-state/index.html`、`PlanningWorkspace.tsx`（`:184`、`:436-545`、`:666-725`、`:2311-2340`、`:2400-2410`、`:2540-2560`、`:2858-2935`、`:3100-3120`、`:3235-3320`、`:3340-3460`、`:3700-3712`、`:3761-3778`、`:3846-3860`、`:4357-4368`、`:4151`）、`planning.module.css`（`:1-33`、`:305-310`、`:346-388`、`:640-680`）、`worldline.module.css`（`:370-390`）、`tests/browser/planning-worldline-empty.test.ts`、`tests/browser/planning-worldline-workspace.test.ts:100-125`、`tests/browser/dialog-appearance.test.ts`、`tests/browser/workspace-surfaces.test.ts:35-55`、`tests/unit/markdown-live-manifest.test.ts`、`tests/helpers/worldline-browser-fixture.ts:105-120`、`src/app/globals.css`、`src/app/desktop.css:90-99`。

执行的命令：`grep`（`.empty` 使用点、`mappingEdit`、Escape、`renderWorld()`、测试中的相关文案与字段、样式模块被哪些测试引用、变量存在性）、`wc -l`、`ls tests/browser`、`grep -rl withWorldline tests/browser | wc -l`（=22）、Node 脚本比对清单与文件 sha256（两条 MATCH）、`node --import tsx --test tests/unit/markdown-live-manifest.test.ts`（WU-87 通过）。

未做的检查：未运行浏览器用例（实现尚未开始）；未渲染真实 Electron。「其他对话框零变化」在实现前只能以代码路径与静态耦合为依据，最终仍需实现后实测。
