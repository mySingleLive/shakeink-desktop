# 0.2.0 时间线改动独立代码评审

2026-12-29。对照本轮保留的 EventTimeline.orig 和 worldline-layout.orig 审阅两个生产文件及新增单元测试。**评审通过，未发现阻断性问题。** 结论限于静态审查，性能、实际交互与发布状态须另取验证记录。

## 正确性核对

- [布局排序与碰撞](../../../../src/lib/planning/worldline-layout.ts#L1601)将已放置项按 y 维护在局部数组。二分使用上界，等 y 后插。对任一候选，按横向严格相交筛选后保留的顺序与旧实现先筛选再稳定排序相同。maxGap 覆盖候选与点、卡的两种可能间距。若候选底部加最大间距已不超过当前障碍顶部，则后续障碍也不满足碰撞所需的严格大于条件。相等时停止安全。
- [全量和增量路径](../../../../src/lib/planning/worldline-layout.ts#L1627)仍按原规则处理保留障碍、固定项、已知项和新项。输出 Map 独立保留原放置顺序。home、built、bottom、缩放与宽度触发的完整重排规则均保留。只改变布局计算与界面渲染，未修改持久化数据或业务写入。
- [锚点](../../../../src/components/content/planning/worldline/EventTimeline.tsx#L488)记录滚轮帧的容器和矩形。仅在容器、宽度、目标跨度匹配且未切换自动展开时复用，支配上方位置的[标尺和时期行](../../../../src/components/content/planning/worldline/worldline.module.css#L278)为固定高度，当前布局内子卡重排不会改变画布起点。原有切级隐藏时的最近点选择、边界清理和异步测高重新取坐标路径保留。若今后引入同一提交内会平移画布的上层布局，应重新检查该位置假设。
- [缩略图标记](../../../../src/components/content/planning/worldline/EventTimeline.tsx#L707)的家族、构建范围和高度在同一份延后快照中读取。拖动和[点击命中](../../../../src/components/content/planning/worldline/EventTimeline.tsx#L1042)仍读取当前构建范围及高度。没有改变输入累积、滚轮步长、主视图渲染或标记分类规则。

## 测试边界

[新增单测](../../../../tests/unit/worldline-packing-order.test.ts#L13)枚举候选底边求最早可用位置，对比有序条目、重排模式和底边，覆盖混排、保留、回填与尺寸变化。第二条通过深层横坐标读取次数验证提前停止。该计数不能单独证明任何未来实现都不会重新排序，本轮消除逐项排序可由布局代码直接核对。实际性能仍以原 CP-07 的完整多轮结果判断。

对 [CP-07](../../../../tests/browser/planning-worldline-canvas.test.ts#L291) 和 [MACREL-11](../../../../tests/packaging/macos-trust.test.ts#L14) 的 git diff HEAD 为空。未运行测试或修改被审代码。
