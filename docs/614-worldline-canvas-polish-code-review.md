# 614 · 世界线时间线画布美化 code review 记录

独立子代理审查未提交 diff（2026-12-01）。下表为结论与处理；"已修" 均有对应用例。

| 级别 | 问题 | 处理 |
|---|---|---|
| P2 | 减少动效下 `.tcard .card` 的新 transition（0,2,0）压过原 `.card { transition: none }`，时间线卡片多出边框/透明度过渡 | 已修：媒体查询内 `.tcard .card { transition: none }`；WCB-33 改为断言 `transitionProperty === "none"` |
| P2 | 时期条改为不透明后，重叠的时期条互相遮盖（原为半透明叠色） | 已修：时期条保持原半透明色；每条下方加一条面板底色的不透明衬底（`data-period-under`），所有衬底在所有时期条之下。新增 WCB-08b：重叠处与 HEAD 同数据像素一致（±2），延伸线在每条时期条处被遮住 |
| P2 | 悬停中的刻度标签因平移卸载时收不到 pointerleave，平移回来后重新高亮 | 已修：标尺 `onPointerLeave` 清空；新增 WCB-12c |
| P2 | WCB-25 展开卡片断言在 `if` 里可能静默跳过 | 已修：先展开再在空白处点击清除选择，断言无条件执行 |
| P2 | WCB-26d 没有断言命中外圈 | 已修：第一层 = `0 0 0 2px --event-scheme`，其余 = S0 |
| P3 | 编辑中且悬停的卡片会得到新的深阴影 | 已修：`.tcard .card.editing { --cs: transparent }`；实测编辑卡片悬停时仍是编辑规则（与改动前相同），WCB-26c 断言 |
| P3 | 层叠父事件顶层悬停不加深 | 已修：`.tcard .card.stack.hot` 用悬停档 |
| P3 | `.lane` z-index 使新层级参与外层层叠上下文 | 已修：`.timeline` 加 `isolation: isolate` |
| P3 | 表格卡片计算值从 `none` 变为透明阴影 | 审查前已修（TSB-15 波动时发现）：基础阴影只在 `.tcard :where(.card)`，表格卡片恢复 `none`；外圈规则用 `var(--cs, 0 0 0 0 transparent)` |
| P3 | 纪年判断在两个函数里重复；`start` 参数未用 | 已修：内部 `tickPlan` 返回 `{ step, era }`；`timelineTickStep(span, calendar, width)` |
| P3 | WCU-05 无法发现舍入变化 | 已修：加精确值断言（值取自 HEAD 实际输出） |
| P3 | 每帧多一次 map/Map 查找 | 已修：`keyTickMarks` 泛型返回原对象 + x，删除 `keyEc` |
| P3 | 标点层是较大的合成层 | 保留；以真实 Electron 平移/缩放帧与基线对比（WCE-06/07）判定 |
| P3 | 角色变化轨道项没有阴影 | 不改：轨道项是角色变化按钮（`PlanningWorkspace.tsx` `characterChange`），不是事件卡片，不在批准范围 |

审查确认：`timelineTicks` 改动前后 200,000 组随机输入输出一致；网格偏移公式正确；无彩色发光、无 inset、无「更强」数值。
