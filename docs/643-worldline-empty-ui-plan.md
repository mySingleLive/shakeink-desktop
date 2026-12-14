# 技术方案：世界线空态引导与「世界线设置」弹窗美化（修订版）

依据：用户 2026-12-14 批准的设 计稿 `design/worldline-empty-state/index.html`（v2）。独立审核：`docs/643-worldline-empty-ui-plan-review.md`（有条件通过，M1–M9 已在本版落实）。

## 一、目标与验收标准

1. 零世界线空态按批准设计呈现：居中卡片、时间线图形标记、三层文案、主按钮与说明小字；只读作品按钮禁用并给出说明。
2. 「世界线设置」弹窗按批准设计呈现：标题与说明、基础/历法两组、可展开的时间基准映射、底部左危险操作右取消/确认、头尾固定中间滚动。
3. **字段与行为完全不变**：不新增、不删除任何字段；提交链路、校验属性、Esc 关闭、只读禁用、删除语义都与现在一致。
4. 其他对话框渲染完全不变：`setDialog({ kind })` 共 16 种，其中 `period-detail`、`event-detail` 与「冻结前史的时期」走各自的早返回，其余 14 种共用同一个 `return (`；本轮把 `world` 拆成独立分支后，**其余 13 种**必须保持不变。
5. 自动化用例与真实 Electron 验证通过。

不在本次范围：关闭链路加固、时间锚点成环、弹窗之外的任何世界线界面。

## 二、实现项

### F1 空态卡片

- `PlanningWorkspace.tsx` 的 `renderWorld()`：`!worldId` 分支改为批准结构，保留 `data-worldline-empty` 与 `aria-label="还没有世界线"`：
  - 图形标记：内联 SVG（一条线 + 三个圆点，最右一点 `var(--primary)`），放在 56px 圆角徽标里，`aria-hidden`；
  - 标题「还没有世界线」（h3，20px/600）；说明「世界线记录客观发生的历史。事件、时期与角色变化都挂在这条线上。」；
  - 主按钮「＋ 创建第一条世界线」（34px 高，沿用 `setDialog({ kind: "world" })`）；
  - 小字「创建后可设置历法、参考零点与时间基准。」；只读时按钮禁用并显示「当前作品为只读，无法新建世界线。」。
- **居中机制**：空态挂在 `worldline.module.css` 的 `.root`（`display:block`、高度自适应）里，直接加宽度只会顶部左对齐。做法：给世界线根节点加一个**仅在零世界线时出现**的修饰类 `wl.rootEmpty`（`flex:1; display:flex; align-items:center; justify-content:center; padding:24px`），不改动 `wl.root` 的 `container-type` 与非空态布局。
- 样式新增在 `planning.module.css`：**不改动** 现有 `.empty`（叙事线与大纲面板仍在用，`PlanningWorkspace.tsx:3853`、`:4363`）。

### F2 世界线弹窗独立分支

- **落点**：在 `renderDialog()` 里，`const mapping …`、`const titles … previous …`（`:3235-3261`）**之后**、共享 `return (`（`:3262`）**之前**插入 `if (dialog.kind === "world") { … }` 早返回；分支内复用已算好的 `previous`、`mapping` 与状态 `mappingEdit / setMappingEdit`，不重复计算。
- 结构：`header`（h3「世界线设置」+ 仅新建时出现的说明「名称与历法决定这条世界线上的时间怎么显示。」）、可滚动 `body`（基础组、历法组、时间基准 `details`）、固定 `footer`（编辑时左下「删除（有引用时先解除，可撤销）」，右下「取消」「确认」）。
- **字段逐条保留**（`name` 与校验属性都不变）：
  - `title`（`required`）、`calendarKind`、`epoch`、`day`（`type=number min=1`）、`month`（`type=number min=1`）、`year`（`type=number min=1`）；
  - `baseId`（**受控** `value={mappingEdit}` + `onChange`）、`baseAnchor`、`baseBoundary`、`baseName`、`baseKind`、`baseEpoch`、`baseOffset`（`step=any`）、`baseScale`（`step=any min=0.000001`）、`removeBase`；
  - **保留 `<div key={mapping?.id || "new"}>` 重挂载**：切换时间基准后下方字段必须按所选基准重新初始化（「新增基准」时为空）。
- 标签文案：`一月天数（留空未知）` → `一月天数` + `placeholder="留空未知"`；`一年月数（留空未知）` 同理；`参考点对应值（留空未知）` 保留原文案。
- `details` 的 `summary`「添加或修改时间基准映射」与提示「只改变刻度显示，不移动事件。对应值留空即保留未知。」原样保留。
- 保存失败提示 `message` 仍为 `role="alert"`，放在**固定区**（footer 上方一行），不放在滚动主体末尾。
- `role="dialog"`、`aria-modal="true"`、`aria-label="世界线设置"`、按钮文案、Esc 关闭、只读禁用（确认与删除）、初始聚焦行为（现有 `:506-509` 聚焦对话框内第一个按钮）**全部不变**。

### F3 样式

- **只新增、不修改**：`.workspace`、`.workspace button/input/select`、`.dialog`、`.dialog > form`、`.footer`、`.empty`、`.emptyAction` 一律不动（`tests/browser/dialog-appearance.test.ts` 的 DIA-05 断言非抽屉表单宽度 600，`tests/browser/workspace-surfaces.test.ts` 解析 `.workspace` 规则）。
- 新类一律写成**两段及以上选择器**，以压过共享规则：`.dialog > .worldForm`（宽度 `min(560px,100%)`、`display:flex; flex-direction:column; max-height:90vh; overflow:hidden; padding:0`）、`.worldForm .worldHead`、`.worldForm .worldBody`（`flex:1; min-height:0; overflow:auto`）、`.worldForm .worldGroup`、`.workspace .worldField input` / `.workspace .worldField select`（32px 高、8px 圆角、`var(--input)` 细边、聚焦 `var(--primary)` 描边 + 柔光）、`.workspace .worldPrimary` / `.workspace .worldCancel` / `.workspace .worldDanger`、`.worldForm .worldBases`、`.worldForm .worldFoot`、`.worldForm .worldAlert`。
- 空态主按钮 34px、弹窗控件 32px，**不统一**。
- 遮罩仍用 `.dialog` 现有的 `position:fixed` 全窗遮罩，不照抄设计稿的面板内绝对定位。
- **变量白名单**：`--card`、`--border`、`--input`、`--primary`、`--primary-hover`、`--primary-foreground`、`--muted`、`--muted-foreground`、`--destructive`、`--desktop-dialog-overlay`、`--desktop-dialog-shadow`。**禁止**使用设计稿里自造的 `--overlay` / `--dialog-shadow`（产品里不存在）。
- 窄面板（≤640px）下两列/三列网格退化为单列。

## 三、不变量（实现与用例都必须守住）

1. 弹窗可访问名仍是「世界线设置」；「名称」仍可用 `getByLabel("名称", { exact: true })` 定位。
2. 「取消」「确认」文案与可用性（只读时确认禁用、删除禁用）不变；Esc 仍可关闭；初始聚焦行为不变。
3. 删除按钮文案与行为不变，仅在编辑已有世界线时出现。
4. 全部 `name` 与校验属性（`required`、`type=number`、`min`、`step`）逐条保留；名称留空不能提交。
5. 切换时间基准后，下方字段按所选基准重新初始化。
6. 其他对话框的 DOM 与样式不变；共享 CSS 规则不被修改。
7. 空态仍不写库、不渲染工具栏与视图容器。

## 四、测试用例（草案，单独成文送审）

正式用例见 `docs/643-worldline-empty-ui-test-cases.md`，经独立审核后进入实现。短窗口用例用 `page.setViewportSize` 实现，**不改共用夹具**（22 个世界线浏览器用例共用它）。

回归清单除 `planning-worldline-*` 与 `content-tabs*` 外，还必须包含 `tests/browser/dialog-appearance.test.ts` 与 `tests/browser/workspace-surfaces.test.ts`（两者强耦合 `planning.module.css`）。

## 五、台账

实现后必须更新 `docs/reuse-manifest.json` 中 `src/components/content/planning/PlanningWorkspace.tsx` 与 `src/components/content/planning/planning.module.css` 两条的 `currentSha256`；`reason` 追加 docs/643 说明，但**保留**原有的 `docs/630` 与 `USER-2026-12-11-MARKDOWN-WYSIWYG` 两段标记（`tests/unit/markdown-live-manifest.test.ts` 的 WU-87 会校验哈希与这两段标记）。`worldline.module.css` 若新增 `.rootEmpty`，同样核对清单是否收录该文件。

## 六、真实应用验证

- 前置：重新构建；隔离根（`SHAKEINK_TEST_ROOT`）+ 零世界线作品。
- 维度：主题（宣纸/玄墨）× 面板宽度（1280/900/560）× 场景（新建/编辑）× 时间基准（收起/展开）；并出一张**其他对话框的对照截图**，证明其外观未变。
- 检查：空态按设计呈现；从空态创建第一条世界线；再次打开「世界线设置」编辑并保存；展开时间基准映射；全程无页面错误。
- 证据：`docs/643-worldline-empty-ui-evidence/`（截图与报告），不含真实作品内容。

## 七、风险

- `renderDialog()` 有 3 处早返回与 1 个共用 `return (`（14 种 kind 共用）；本轮新增的 `world` 分支必须只命中 `world`、且落在 `previous / mapping` 声明之后，其余 13 种由 WD-08 与 DIA-05 守住。
- 共享 CSS 规则的特指度会静默压掉单类选择器（既有教训：`.emptyAction`）；新类一律两段以上。
- 头尾固定 + 中间滚动依赖 `max-height` 与 flex 布局，需在窄窗口与短窗口下实测。
- 设计稿自造的变量名不可照抄（见 F3 白名单）。
