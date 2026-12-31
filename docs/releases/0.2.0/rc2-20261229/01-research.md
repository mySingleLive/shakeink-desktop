# 0.2.0 发布阻断复核

## CP-07

[上轮记录](../../../evidence/rc-20261229/reg/coverage.json)在 885 件事件的时间线执行 30 次滚轮缩放，完整画布文件三轮分别有 3、1、3 个大于 50 ms 的长任务，原门槛为最多 2 个。保留[原用例](../../../../tests/browser/planning-worldline-canvas.test.ts#L291)，包含缩放跨度、逐步单调及零卡片重叠断言。夹具使用真实 React 和时间线组件，数据为合成数据。此组与安装包验收分开计数。

使用上轮相同的 Node 24.18.0、项目 Playwright 与 Chromium headless shell 1243。[开发者工具采样](../../../evidence/rc2-20261229/cpu-before.log)两轮各有 97、98 次布局。V8 栈定位到 [EventTimeline](../../../../src/components/content/planning/worldline/EventTimeline.tsx) 在滚轮帧开始已取画布矩形，React 提交布局后再次取同一矩形导致强制计算布局。[worldline-layout](../../../../src/lib/planning/worldline-layout.ts) 中 settle 为每个家族重新过滤并按顶部排序。小地图标记虽延后处理打包数据，仍在同步渲染中依赖每帧新建的 build。采样带有额外开销，只用于定位，判定使用未插桩的原用例。

## MACREL-11

[原始调查](../../../macos-gatekeeper/02-analysis.md)与[对比材料](../../../macos-gatekeeper/evidence/comparison.json)均记载原 DMG 大小 **345,736,762** 字节。此前报告误引了修复后镜像的 346,533,718 字节。本次按正确大小、原文件名、主程序和 Info.plist 摘要查询，最终以[原测试](../../../../tests/packaging/macos-trust.test.ts)固定的三个 SHA-256、系统拒绝原因和文件不变性判定。旧记录不替代本次实际执行。仅可从原 DMG 只读提取或从可信备份恢复原应用。测试保持失败时不准放行。

[再次查询](../../../evidence/rc2-20261229/historical-spotlight.json)中，索引未找到匹配的文件，APFS 本地数据卷没有 10 月快照，Time Machine 备份列表查询未成功。项目对象和备份目录另查。
