# 代码审查：世界线空态与弹窗美化

审查对象：docs/643 的实现改动。审查方：独立子代理（verifier，只读，未修改任何仓库文件）。

## 结论

**首轮不通过**（M1–M4）；本轮已全部修复并补齐对应用例，修复后用例与类型检查全绿，等待真实应用验证。

## 必须修改项与处理

| 编号 | 问题 | 处理 |
| --- | --- | --- |
| M1 | 切换时间基准后「删除此时间基准」勾选不再重置（勾选框被移出了 `key={mapping?.id || "new"}` 容器），可能误删另一条基准；审查方实测「为甲勾选 → 切到乙 → 确认 → 乙被删除」 | 勾选框移回 keyed 容器内；新增 **WD-05b**（两条既有基准之间切换后勾选为 false，且保存后两条基准都还在） |
| M2 | `label htmlFor` + 静态 id 在两个世界线标签同时挂载时 id 重复，可见面板的标签指向隐藏面板的控件（`TabPanelHost` 只隐藏不卸载） | 15 个 id 全部改用 `useId()` 前缀（`dialogUid`）；新增 **WD-15**（双面板同时打开弹窗：id 互不相同、每个标签的 `control` 落在同一面板） |
| M3 | 复用清单哈希与 reason 未同步（WU-87 实测失败），且没有 docs/643 台账条目 | 已同步 `PlanningWorkspace.tsx` 与 `planning.module.css` 的 `currentSha256`，`reason` 追加 docs/643 并保留原有两段标记；WU-87 与 chapter-reader 20/20 通过。台账条目在真实应用验证后补 |
| M4 | 639 台账与用例文档引用的 WE-01…WE-04 / WE-08 已被改名，台账悬空 | 639 台账 `WEF-R1…R3` 的 testIds 改为 ES-01…ES-06 并加 `note`；`docs/639-worldline-empty-freeze-test-cases.md` 顶部加改名说明 |

### 修复过程中引入并已修掉的问题（记录备查）

把 id 前缀变量命名为 `uid` 时，遮蔽了模块级的 `const uid = () => crypto.randomUUID()`，`submitDialog` 的 `dialog.id || uid()` 把字符串当函数调用，导致所有保存失败（WD-02 / WD-04 / WD-05 / WD-11 / WD-12 / ES-05 / ES-06 / WE-07 同时变红）。改名为 `dialogUid` 后恢复，类型检查与全部用例通过。

## 建议改进项与处理

1. 占位符配色缺失 → 已补 `.workspace .worldField input::placeholder`。
2. `summary::before` 缺过渡 → 已补 `transition: transform 0.15s`。
3. 共享分支里三段 `dialog.kind === "world"` 死代码 → 已加注释标明「已被 docs/643 早返回接管、不可达」（未删除，避免大范围改动）。
4. WD-02b 的覆盖声明与 WD-13 不符 → 用例文档改为如实标注「弹窗内只读禁用未自动化（只读下弹窗不可达）」。
5. WD-12 的 `document.querySelector('[role="alert"]')` 过宽 → 改为在对话框作用域内取。
6. 空态 `section` 的 `aria-label` 与标题重复播报 → 改为 `aria-labelledby` 指向标题（视觉不变）。
7. `expandBases` 的条件展开 → 加注释说明「弹窗关闭即卸载，重开必为收起」。

## 审查方确认无问题的项（正向证据）

- **设计几何一致**（宣纸主题实测）：空态卡片 520×312、圆角 12px、`var(--card)`；徽标 56×56/16px；主按钮 34px/8px/主色；标题 20px/600；水平居中偏差 0（`wl.rootEmpty` 的 `flex:1` 生效，`container-type` 保留）。弹窗表单 560px、圆角 12px、`overflow:hidden`、主体 `overflow-y:auto`、确认按钮 32px、遮罩 `rgba(0,0,0,.1)`、阴影取自 `--desktop-dialog-shadow`。
- **变量白名单**：新增规则只用产品真实存在的变量；`--overlay / --dialog-shadow` 在规划样式中无命中。
- **共享 CSS 未被改动**：本轮对 `planning.module.css` 是纯新增；`.dialog > .worldForm`（0,2,0）确实压过 `.dialog > form`（0,1,1），实测 560 而非 600；DIA-05 四个探针通过。
- **其他对话框零变化**：早返回只命中 `world`。
- **不变量**：可访问名、按钮文案与顺序、Esc、只读禁用、初始聚焦、15 个 `name` 与校验属性、受控 `baseId`、`submitDialog` 的 FormData 读取全部与 HEAD 一致。
- **用例**：`planning-worldline-dialog.test.ts` 17/17、`planning-worldline-empty.test.ts` 9/9（修复后）、类型检查通过。

## 未验证 / 环境边界

- 审查方在合并跑时遇到 `DIA-01/DIA-02 ink` 两条失败，单独重跑 11/11 通过，判定为并发负载抖动，与本轮无关。
- 审查方未整体运行世界线浏览器全量；主代理另行执行并记录在 `docs/643-worldline-empty-ui-verification.md`。
- 真实 Electron 验证在代码审查之后执行。
