# 玄印写作 0.2.0 重打包报告

2026-12-26 · **四包已重建，暂缓正式发布。**

从已冻结的 0.2.0 源码 `6413623` 重新构建。两份 macOS 应用和磁盘映像均经 Developer ID Application 签名、Apple 公证、装订和最终复验。四个安装包就绪后，在五台相应操作系统虚拟机上实际打开，均能进入工作台并正常退出。两款 Mac 和额外的 Windows 11 ARM 兼容测试超过本轮内存预算，完整回归也有未通过项。

|安装包|体积|虚拟机实测|启动工作集中位数|安装与功能检查|内存结论|
|---|---:|---|---:|---|---|
|[Mac Apple 芯片 DMG](../../../../release/0.2.0/ShakeInk-0.2.0-mac-arm64.dmg)|192.12 MiB|macOS 15.8.3 arm64|1108.13 MiB|通过|超限|
|[Mac Intel DMG](../../../../release/0.2.0/ShakeInk-0.2.0-mac-x64.dmg)|200.94 MiB|macOS 15.8.3 Intel|1063.54 MiB|通过|超限，较基线成对增加 2.76%|
|[Windows EXE](../../../../release/0.2.0/ShakeInk-0.2.0-win-x64.exe)|170.26 MiB|Windows Server 2022 x64|884.19 MiB|通过|通过|
|[Linux AppImage](../../../../release/0.2.0/ShakeInk-0.2.0-linux-x86_64.AppImage)|165.58 MiB|Ubuntu 22.04.5 LTS x86_64|946.61 MiB|通过|通过|

[校验表](../../../../release/0.2.0/SHA256SUMS.txt) · [Apple 公证回执](../../../../release/0.2.0/verification/apple.json) · [各来宾测量](../../../../release/0.2.0/verification/measurements.json) · [验收判定](../../../../release/0.2.0/verification/audit.json) · [截图、日志与测试明细](05-verification.md)

## 发布判断

- 本轮沿用裁剪和 sharp 按需加载。相对裁剪前，四包减少 13.49%–33.25%，与上一批已裁剪包的差异均小于 11 KiB。为避免损伤功能，未纳入效果不稳定的实验性内存参数，保留编辑器、PDF、数据库与图像依赖。
- 既定门槛为五次独立空目录启动，在工作台就绪 5 秒后统计进程工作集之和，中位 ≤960 MiB、单次 ≤1120 MiB。共享页可能重复计数。Windows 11 ARM64 虚拟机额外转译运行同一 EXE，中位 1081.19 MiB、最高 1246.11 MiB。Windows 包未签 Authenticode。Linux 就绪时间中位 65.66 秒，值得独立排查。
- 托管虚拟机规格固定，本机无需启动虚拟机。虚拟机完成普通启动、渲染器离线、主题持久化、图像按需加载和语言回退等指定检查。未做整机断网、全部 Linux 发行版、Windows 11 原生 x64 或所有业务流程的逐平台验证。
- 两项类型检查均报 CloseOwner 未定义。单元和集成 7113/7115，打包用例 51/53，源码版 Electron 10/13。浏览器首轮 2232/2295，失败项复测 59/63。历史损坏样本缺失、窗口异常路径、关闭回执、弹窗和侧栏等缺口详见验证记录。
- 解除阻断需要先降低 Mac 启动工作集，重点核查主进程初始化的常驻与临时分配，再解决或逐项确认回归失败。产品改动后需从一致源码重新生成产物，重新签名公证，并按相同口径验证。

## 交付与留存

[研究](01-research.md) → [计划](02-plan.md) → [用例](03-tests.md) → [实施](04-implementation.md) → [验证](05-verification.md) → 本报告。

[交付目录](../../../../release/0.2.0)仅根目录四个安装包用于分发评估。apple 与 verification 为验证材料。旧版完整移至[归档目录](../../../../.tools/repack-20261226/previous-release/0.2.0)。本轮仅改动验收驱动、测试和交付记录，未修改产品业务逻辑。经授权使用的公开临时分支已在[本地归档](../../../../.tools/repack-20261226/temporary-branches.bundle)后清理。公开运行和相关内容仍可能留存。未发布 GitHub Release、改动 master 或创建标签。
