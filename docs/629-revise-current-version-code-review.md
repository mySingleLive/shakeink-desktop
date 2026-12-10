# 629 · 代码审核（第 1 轮）

日期：2026-12-11。审核人：独立子代理，只读。审核范围仅限 629 的改动，工作区里 628 的未提交改动不在范围内。

## 发现与处理

| # | 级别 | 问题 | 处理 |
| --- | --- | --- | --- |
| M1 | 主要 | revise 回合中的显式单产物认可（`requestStoryApproval` 传入 `useReceiptTargets=false`）会被扩大成整个修改范围 | 只在 `useReceiptTargets` 为真时合并范围（`story-task.ts`）；新增 RI-09e |
| M2 | 主要 | 范围内未修改的对象检查点缺失或过期时，`ready` 和 `canImprove` 为假，整版无法认可 | 这类对象一并重检，有效的检查点沿用；新增 RI-09d |
| m1 | 次要 | 修改框根节点的 Esc 不检查 busy 和桌面 bootstrap；面板的 window 监听也不检查桌面环境 | 两处都改为忙碌时、桌面环境下不处理；新增 RB-14f |
| m2 | 次要 | `storyNavigation.escape` 的 enabled 直接读 `activeElement`，与 `ai.stop` 判定口径不一致 | 照 PlanningWorkspace 的写法：accepts 与 enabled 都按归属登记判断 |
| m3 | 次要 | 提交中切换 `contentEditable` 会让焦点掉到 body | 编辑区保持可编辑，忙碌时用 `beforeinput` 拦下输入；RB-24b 断言焦点仍在编辑区 |
| m4 | 次要 | 恢复的草稿自动展开时抢走焦点 | 只有作者主动展开时才聚焦；RB-33 断言恢复时不抢焦点 |
| m5 | 次要 | `focusKeys` 对 improve 也改成了整个范围 | 只对 revise 生效；RI-14 补充 improve 的断言 |
| m6 | 次要 | 台账缺少 629 条目 | 验收完成后写入 `requirements-traceability.json` |

## 审核确认无问题的部分

- Escape 与 mentionClose、ai.stop、worldline、selectionAi 互斥。
- 主输入框没有回归。
- `composer.focus` 回退。
- 长度计算。
- 草稿过滤与排序。
- 独立历史。
- 粘贴、剪切、拖放与主输入框一致。
- 服务端范围校验，`some` 与 `every` 回执口径。
- `storyStepContext`。
- 复用了 Web 的真实组件。
