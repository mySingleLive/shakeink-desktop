# 测试用例：世界线空态引导与「世界线设置」弹窗美化（修订版 3）

依据：`docs/643-worldline-empty-ui-plan.md`（已按方案审核修订）。批准设计：`design/worldline-empty-state/index.html` v2。独立审核：`docs/643-worldline-empty-ui-test-cases-review.md`（两轮，M1–M9 与 P1–P7 已在本版落实）。本文件通过后进入 TDD 实现。

## 0 口径

- 「无页面错误」= `pageerror` 为空且 `console.error` 为空（沿用世界线夹具的既有口径）。
- 断言一律针对可观察行为：角色、可访问名、可见性、文本、占位符、DOM 属性、提交后的数据、对话框子节点序列；**不对 CSS 类名做断言**（样式由真实应用截图与设计稿对照验证）。
- 夹具：`tests/helpers/worldline-browser-fixture.ts`（真实 `WorldlinePanel` + 真实 `PlanningWorkspace` + 页面内 fetch 替身，POST 走真实 `applyPlanningOperations`）。**本轮不改夹具**：宽度用 `withWorldline(..., { width })` 传入，短窗口在用例内用 `page.setViewportSize` 只改高度。
- 夹具在保存失败时**仍会把请求体推进 `posts``（`worldline-browser-fixture.ts:60` 先 push，`:63` 才返回 500），相关断言按「恰好 1 条失败请求」写。
- **对话框数量口径**：`setDialog({ kind })` 共 16 种；`period-detail`、`event-detail` 与「冻结前史的时期」（可访问名「冻结时期详情」）走各自的早返回，其余 14 种共用同一个 `return (`。本轮把 `world` 拆成独立分支后，**其余 13 种**必须保持不变。
- **定位提醒**：工具栏弹出菜单里也有一个 `aria-label="时间基准"` 的下拉，所有弹窗内定位必须限定在 `getByRole("dialog", { name: "世界线设置" })` 内，否则会 strict-mode 冲突。
- **可滚动主体定位（WD-06/WD-12 共用）**：从「名称」输入框向上、遇到 `FORM` 停止，找第一个 `overflow-y` 为 `auto/scroll` 且 `scrollHeight > clientHeight` 的祖先；它就是弹窗主体。
- **用例替换关系**：原 WE-01/01b/02/03/04 → ES-01/03/04/05/02，WE-08 → ES-06；WE-05/06/07 原样保留。

## 一、空态（`tests/browser/planning-worldline-empty.test.ts`）

| 编号 | 场景 | 断言 | 覆盖 |
| --- | --- | --- | --- |
| ES-01 | 零世界线空态结构（产品默认配置） | 无页面错误；`[data-worldline-root]` 仍唯一；`[data-worldline-empty]` 可见；图形标记存在（`svg` 一个，且其祖先带 `aria-hidden="true"`）；标题「还没有世界线」；说明「世界线记录客观发生的历史。事件、时期与角色变化都挂在这条线上。」；主按钮「＋ 创建第一条世界线」可用；小字「创建后可设置历法、参考零点与时间基准。」；工具栏与视图容器不渲染；挂载后与点开对话框后 `posts.length === 0`；`searchOwner(page, "[data-worldline-root]") === "disabled"` | F1 |
| ES-02 | 只读作品 | 空态可见；按钮 `toBeDisabled()`；「当前作品为只读，无法新建世界线。」可见；`click({ force: true })` 后无对话框、`posts.length === 0` | F1 |
| ES-03 | 对照配置（缩放分级关、无命令控制器） | 同一空态、无页面错误 | F1 |
| ES-04 | 零世界线 + 孤儿事件（对抗性 / 旧数据） | 仍为空态、无页面错误 | F1 |
| ES-05 | 从空态创建第一条世界线 | 对话框可访问名「世界线设置」；填名称「主世界线」确认 → `operations` 含 `{ kind: "put", collection: "worlds" }`；对话框关闭；空态消失、工具栏出现；「当前世界线」下拉值为新 id、选项文案「主世界线」；`planningState().data.worlds.length === 1`；`searchOwner(page, "[data-worldline-search]") === "enabled"` | F1/F2 |
| ES-06 | 删除最后一条世界线 → 空态 | 空态出现、工具栏消失、`posts` 含一条 delete | F1 |

## 二、世界线设置弹窗（`tests/browser/planning-worldline-dialog.test.ts`）

| 编号 | 场景 | 前置 | 断言 | 覆盖 |
| --- | --- | --- | --- | --- |
| WD-01 | 新建场景的结构 | 零世界线视图，点空态创建按钮 | 对话框 `role=dialog`、可访问名「世界线设置」；标题「世界线设置」；说明「名称与历法决定这条世界线上的时间怎么显示。」；可见字段：名称、历法类型、参考零点、一天的小时数、一月天数、一年月数；时间基准映射默认收起（`details.open === false`）；底部有「取消」「确认」；**没有**「删除（有引用时先解除，可撤销）」 | F2 |
| WD-02 | 提交语义不变 | 零世界线视图，只填名称 | `operations[0].value` 为 `{ id, name, calendar: { kind: "fixed", epoch: "故事开始", hoursPerDay: 24, daysPerMonth: null, monthsPerYear: null }, timeBases: [], worldId: null }` | F2 |
| WD-02b | 只读入口禁用 | 1 条世界线 + `readonly: true` | 「世界线设置」「＋ 世界线」「单位与对应」三项 `toBeDisabled()`；`click({ force: true })` 后无对话框、`posts.length === 0`（只读下弹窗不可达，弹窗内 `disabled={readonly}` **未自动化**，由代码审查确认） | F2 |
| WD-03 | 标签与占位符 | 编辑态 | 「一月天数」「一年月数」的可访问名为纯字段名；两者输入框 `placeholder === "留空未知"`；「名称」可用 `getByLabel("名称", { exact: true })` 定位；「参考点对应值（留空未知）」标签保持原文案 | F2 |
| WD-04 | 编辑场景 | 1 条世界线，打开「世界线设置」 | 名称预填现值；**出现**「删除（有引用时先解除，可撤销）」；说明行不出现；改名保存后 `worlds[0].name` 更新 | F2 |
| WD-05 | 时间基准映射 | 编辑态 + 展开 details | 展开后含：时间基准、参考点、事件参考边界、基准名称、历法、显示零点、参考点对应值、本线一单位对应多少显示单位；新增基准（名称「甲」、显示零点「零点甲」）保存 → `worlds[0].timeBases.length === 1` 且本次 POST 的 `operations` 只含 `worlds`；重开弹窗 → 在「时间基准」下拉**选中该基准** → 出现「删除此时间基准」；切回「新增基准」→ 勾选不存在；再次选中并勾选保存 → `timeBases.length === 0` | F2 |
| WD-05b | 切换两条既有基准后勾选重置 | 编辑态 + 展开 details；夹具带 2 条 timeBase | 为「甲」勾选删除 → 切到「乙」→ 勾选为 false；确认后两条基准都还在 | F2 |
| WD-06 | 头尾固定、中间滚动 | `width: 1440` + 用例内 `setViewportSize({ height: 560 })`；编辑态 + 展开 details | 标题与「取消」「确认」`toBeInViewport()`；按 §0 定位到的主体存在并可 `scrollTop = 120`；滚动后标题与「确认」仍 `toBeInViewport()` | F2/F3 |
| WD-07 | 关闭方式 | 编辑态 | Esc 关闭；点「取消」关闭；两者都不发请求 | F2 |
| WD-08 | 其他对话框不变 | 1 条叙事线 + 1 个事件；③ 先 `revealTimelineCard` 再点卡片标题选中事件，聚焦「世界时间线」后按 Backspace | ①「更多操作 → ＋ 时期」②「更多操作 → 跨世界连接」③「删除事件」：可访问名正确；按钮顺序为「取消」在前「确认」在后；**不出现**世界线专用结构（说明行、「基础」「历法」分组标题、「添加或修改时间基准映射」） | 不回归 |
| WD-09 | 入口一致 | 1 条世界线 | 「更多操作 → ＋ 世界线」：新建态（有说明行、无删除按钮）；「世界线设置」：编辑态（无说明行、有删除按钮）；两者标题、六个字段与页脚一致 | F2 |
| WD-10 | 名称必填 | 零世界线视图，名称留空点确认 | `name.evaluate(el => el.validity.valid) === false`、对话框仍可见、`posts.length` 不变 | F2 |
| WD-11 | 切换时间基准重置字段 | 编辑态 + 展开 details；先建基准 A | 时间基准选 A → 基准名称与显示零点为 A 的值；切回「新增基准」→ 两者清空 | F2 |
| WD-12 | 保存失败提示 | `width: 1440` + `setViewportSize({ height: 560 })`；编辑态 + 展开 details；`failNextSave` | 对话框内出现 `role="alert"`、`toBeInViewport()`；按 §0 定位到的主体 `contains(alert) === false`；对话框不关闭；`posts` 恰好增加 1 条 | F2 |
| WD-13 | 字段与校验属性逐条保留 | **编辑态 + 展开 details + 在「时间基准」选中已有基准**（夹具带 1 条 timeBase） | 15 个 `name` 全部存在；`title[required]`、`day/month/year[type=number][min=1]`、`baseOffset[step=any]`、`baseScale[step=any][min=0.000001]`、`removeBase[type=checkbox]` | F2 |
| WD-14 | 初始聚焦不变 | 1 条世界线 | 新建 → 「取消」`toBeFocused()`；编辑 → 「删除（有引用时先解除，可撤销）」`toBeFocused()` | F2 |
| WD-15 | 双面板 id 不串 | `panels: 2`；先在 p0 打开弹窗，再用脚本触发 p1 的菜单（p0 的全窗遮罩会挡住点击） | 两个弹窗的「名称」控件 id 互不相同；每个标签的 `control` 落在自己面板内 | F2 |

## 三、回归

`bash
npm test                                   # unit + integration（含 WU-87）
npm run typecheck
node --import tsx --test tests/browser/planning-worldline-*.test.ts
node --import tsx --test tests/browser/content-tabs*.test.ts
node --import tsx --test tests/browser/dialog-appearance.test.ts tests/browser/workspace-surfaces.test.ts
`

`dialog-appearance.test.ts`（DIA-05 断言非抽屉表单宽度 600）与 `workspace-surfaces.test.ts`（解析 `.workspace` 规则）强耦合 `planning.module.css`，必须回归。自动化只直接守卫 3 种其他对话框；其余 10 种由真实应用对照截图与「早返回只命中 world」的代码路径保证。

## 四、台账

实现后必须更新 `docs/reuse-manifest.json` 中 `src/components/content/planning/PlanningWorkspace.tsx` 与 `src/components/content/planning/planning.module.css` 两条的 `currentSha256`；`reason` 追加 docs/643 说明并**保留** `docs/630` 与 `USER-2026-12-11-MARKDOWN-WYSIWYG` 两段标记（WU-87 校验哈希与这两段标记）。`worldline.module.css` **不在**该清单内，新增 `.rootEmpty` 无需更新哈希。

## 五、真实应用验证（不属于自动化用例）

隔离根 + 零世界线作品，按 主题（宣纸/玄墨）× 面板宽度（1280/900/560）× 场景（新建/编辑）× 时间基准（收起/展开）出证据，并出一张其他对话框的对照截图。证据放 `docs/643-worldline-empty-ui-evidence/`。

## 六、不在本次用例范围

- 其他 13 种对话框的美化（本轮不改）。
- 关闭链路、时间锚点成环（本轮不修）。
- Windows、安装包、输入法、实体鼠标。
