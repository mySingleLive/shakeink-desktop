# 0.2.0 验证记录

本轮 2026-12-26，时间均为 UTC。按[用例与限制](03-tests.md)区分产物、虚拟机、本机补测和源码回归。各结果仅覆盖所列用例，未扩大已有[需求台账](../../../requirements-traceability.json)及迁移清单的通过范围。

## R01 / R04 / R05　交付文件

[旧目录摘要](../../../evidence/repack-20261226/old-check.txt)和[清理记录](../../../evidence/repack-20261226/clean-state.txt)在重建前生成。生产任务见[构建运行](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51884785124)。四包于 03:18:58.362 [全部就绪](../../../../release/0.2.0/verification/ready.json)。总计 728.91 MiB。大小按 1 MiB = 1,048,576 字节换算。

|目标|新包字节|MiB|比裁剪前减小|与 12 月 25 日已裁剪包相差字节|
|---|---:|---:|---:|---:|
|macOS arm64|201,452,182|192.12|16.70%|+7,871|
|macOS x64|210,705,778|200.94|16.09%|−8,603|
|Windows x64|178,535,056|170.26|13.49%|+10,997|
|Linux x86_64|173,622,196|165.58|33.25%|+146|

体积均满足[计划](02-plan.md)。本次重建与上一批已裁剪包基本持平。基准见[上轮调研](../slim-release-20261225/01-research.md)和上一批 ready.json。新旧四包摘要逐一不同。复核命令为在 release/0.2.0 执行 `shasum -a 256 -c SHA256SUMS.txt`。[校验文件](../../../../release/0.2.0/SHA256SUMS.txt)仅列四份安装包。

[arm64](../../../evidence/repack-20261226/final-reverify-arm64.log) 与 [x64](../../../evidence/repack-20261226/final-reverify-x64.log) 均从最终 apple 子目录复验，应用和 DMG 通过 Developer ID Application、团队、时间戳、签名、装订与系统信任检查，应用使用强化运行时。[公证回执](../../../../release/0.2.0/verification/apple.json)共四项 Accepted。两份 blockmap 也通过摘要复核。Windows 沿用项目的未签 Authenticode 配置，可能出现系统信誉提示。Linux 交付支持 FUSE 2 的 glibc x86_64 AppImage。

## R02 / R03　裁剪与本机补测

- [Mac arm64](../../../evidence/repack-20261226/package-static-darwin-arm64.json) 与 [Intel](../../../evidence/repack-20261226/package-static-darwin-x64.json) 各检查 653 项工程资源，排除 267 个包，另裁剪 227 个文件。保留中英文、已引用的 PostgreSQL 编译器与封存的 PDF 资源。[Windows](../../../evidence/repack-20261226/build-info/20261226r1/win-x64/slimming-static.json) 与 [Linux](../../../evidence/repack-20261226/build-info/20261226r1/linux-x64/slimming-static.json) 各裁剪 227 个文件、77,829,694 字节，三项编译器和 PDF 反例均被拒绝。Linux 另跳过 48,314,827 字节 musl 依赖，实测 squashfs 使用 xz。
- 两份签名 DMG 内的应用资源分别通过 [arm64 PDF](../../../evidence/repack-20261226/signed-pdf-arm64/pdf-synthetic-result.json) 和 [x64 PDF](../../../evidence/repack-20261226/signed-pdf-x64/pdf-synthetic-result.json) 合成文档验证，含 201 个资源摘要、中英文字体与许可证、两页渲染、缺失与损坏拒绝及恢复后再渲染。Intel 补测使用宿主转译下的 x64 Node。Windows/Linux 构建阶段也分别校验资源并渲染两页。
- Apple 芯片签名应用通过[编辑器与菜单](../../../evidence/repack-20261226/signed-editor.tap)，包括在真实编辑器插入两幅可渲染的图和一幅语法错误图，11 个操作到达本地服务。夹具使用无效模型，仅验证请求与拒绝路径，未调用线上模型。菜单补测等待真实引导按钮出现。[作品锁恢复和两次冷启动](../../../evidence/repack-20261226/signed-lease.tap)均读回原章节。
- [图像用例](../../../evidence/repack-20261226/signed-images/verify-image-paths-packaged.json)通过封面与场景上传、预览复制和保存、设置头像、聊天粘贴共 14 项检查。使用合成图，文件对话框和剪贴板端点由测试替换，未验证人工系统交互。页面错误和 HTTP 请求均为零，退出码 0。
- [单次宿主诊断](../../../evidence/repack-20261226/host-idle.jsonl)在第 5、30、60、120 秒工作集分别为 1148.28、1093.16、1010.70、348.53 MiB。单次回落受系统内存调度影响，不能推断其他机器的稳定内存，也不替代正式启动预算。

## R02 / R03　回归结果

|范围|执行结果|说明|
|---|---|---|
|[验收驱动](../../../evidence/repack-20261226/driver-exit-green.tap) / [审计器](../../../evidence/repack-20261226/audit-test.log)|23/23、20/20|驱动使用单元测试，审计器使用合成正反例，不计入真实系统通过数|
|[全量类型检查](../../../evidence/repack-20261226/typecheck.tap) / [基础类型检查](../../../evidence/repack-20261226/foundation.tap)|两项均退出 2|tests/unit/root-maintenance-main-review.test.ts 第 188 行缺少 CloseOwner|
|[单元与集成](../../../evidence/repack-20261226/core.tap)|7113/7115|RPM-12 多出 window-load-wiring.ts 的原生消息框调用。M71-12 静态文档错误的关闭回执数期望 1、实测 2|
|[打包检查](../../../evidence/repack-20261226/package.tap)|51/53|两项 MACREL-11 依赖此前特定损坏应用和 0.1.0-alpha DMG，均因文件不存在失败。另以新包受损副本和未签 DMG 完成[拒绝测试](../../../evidence/repack-20261226/negative.log)，未改写原结果|
|[源码版 Electron](../../../evidence/repack-20261226/electron.tap)|10/13，1 失败、2 超时取消|E-MU-02 首次等待笔名超时。[原样复测](../../../evidence/repack-20261226/menu-retest.tap)中 E-MU-02 通过，E-MU-01 同一步超时。E-03 异常说明页和 E-04 持续失败后退出各超过 300 秒，仍无通过结论|
|[浏览器首次](../../../evidence/repack-20261226/browser.tap)|2232/2295|58 项找不到 Playwright 指定的 Chromium 程序。其余 5 项[隔离复测](../../../evidence/repack-20261226/browser-isolated.tap)仅 CP-07 长任务数通过|

打包检查包含临时 ZIP 完整性、截断拒绝与 OPT-P05 在不同进程完成打包服务写入、错误变更拒绝、关闭和重开。NI-PDF15 的长文档使用独立测试目录，签名成品覆盖为上文的两页 PDF 测试。没有把诊断 ZIP 放入交付目录。

### 浏览器复查

安装匹配的 Chromium Headless Shell 153.0.8010.12（Playwright 1243）后，[按原始失败名称](../../../evidence/repack-20261226/browser-retest-input.json)逐一串行[复跑](../../../evidence/repack-20261226/browser-retest.tap)。核对 63 项名称完全匹配。59 通过、4 失败。此前因运行环境缺失的 58 项及 CP-07 均通过。另在关闭页面前[取证](../../../evidence/repack-20261226/browser-screenshots.tap)，结果独立列出。

|用例|复查观察|
|---|---|
|E-WU90|470 px 窄面板点击“关键”超时。另一次取证时通过，收尾截图已卸载面板，不能确认稳定|
|RH33-01|等不到“无法修复数据目录”标题。[测试页面](../../../evidence/repack-20261226/fixture-screenshots/root-relocation-routing-1.png)在关闭时为空白|
|SN-01/03/05/08/16|找不到“创建作品”按钮。[侧栏](../../../evidence/repack-20261226/fixture-screenshots/sidebar-navigation-1.png)显示“新建对话”|
|SS-06|没有观察到预期对话框。[截图](../../../evidence/repack-20261226/fixture-screenshots/sidebar-surfaces-1.png)可见悬浮卡片|

上述截图仅反映合成数据的浏览器用例。失败可能涉及测试预期、装配或实际行为，不能直接推断所有安装版存在同样问题。尚未据此调整已批准的界面或改写断言。

## R05 / R06　真实目标系统

[同一组 GitHub Actions 虚拟机任务](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51889994972)在四包就绪之后启动。Windows/Linux 生产任务最晚于 02:41:44 结束。[共同检查](../../../../release/0.2.0/verification/guests/gate/producer-gate.json)运行时间为 03:24:09–03:24:51。所有应用任务依赖共同检查。资源按来宾实际可见 CPU 和内存报告。采用标准托管虚拟机的固定配额，未在本机启动额外虚拟机，未测出可运行的最低硬件配置。

安装方式为 Mac 挂载已公证 DMG 并拷贝应用，Windows 静默运行 NSIS、核查 PE 机器码和实际主程序，Ubuntu 使用 Xvfb 与 Openbox 图形会话、FUSE 直接运行 AppImage。Windows Server x64 为原生执行，Windows 11 ARM64 由系统转译同一 x64 程序。Linux 范围限本次 Ubuntu 版本及图形会话。

验收包含无自动化参数的普通启动、发现可见窗口与正常退出。独立自动化启动检查打包身份、版本、架构、渲染沙箱、无 Node 监听、默认零作品和零模型、切换主题、同数据目录重开、sharp 延迟加载并生成 40×60 图像以及日语参数下的语言回退。通过 Playwright 使渲染器离线，统计页面 HTTP 请求、崩溃和异常。没有关闭来宾整机网络，也未验证在线模型调用或全部业务面板。

启动工作集在每次独立空目录就绪后 5 秒采集。对 Electron 主进程、GPU、辅助进程和页面工作集求和，可能重复计算共享页。中位数上限 960 MiB，单次上限 1120 MiB。Mac 另与[裁剪前同机基线](https://github.com/mySingleLive/shakeink-desktop/commit/5f029f97030e122249405720dbdde6d1b57bd826)交错配对。差值中位数同时大于 16 MiB 与基线中位数的 2% 即记退化。单次总量以就绪后 5 秒为准，不代表启动全过程的峰值。驱动在功能检查结束后判定内存，所以可区分正常启动与预算失败。

### 虚拟机结果与截图

[工作流时间线](../../../evidence/repack-20261226/jobs-51889994972.json)、[测量汇总](../../../../release/0.2.0/verification/measurements.json)与[独立复核](../../../../release/0.2.0/verification/audit.json)均可查。时间段为验收驱动在来宾内的运行时间。下表各行链接到本轮对应系统的原始记录。

|来宾与执行方式|vCPU / 可见内存 MiB|运行时间 UTC|普通启动与功能|内存|截图|
|---|---:|---|---|---|---|
|[macOS 15.8.3 arm64](../../../../release/0.2.0/verification/guests/mac-arm64/guest-accept.json)|3 / 7168|03:26:05–03:28:52|通过|中位数超限|[首开](../../../../release/0.2.0/verification/guests/mac-arm64/vm-first.png) · [重开](../../../../release/0.2.0/verification/guests/mac-arm64/vm-reopen.png)|
|[macOS 15.8.3 Intel](../../../../release/0.2.0/verification/guests/mac-x64/guest-accept.json)|4 / 14336|03:27:31–03:31:47|通过|中位数超限、成对退化|[首开](../../../../release/0.2.0/verification/guests/mac-x64/vm-first.png) · [重开](../../../../release/0.2.0/verification/guests/mac-x64/vm-reopen.png)|
|[Windows Server 2022 x64](../../../../release/0.2.0/verification/guests/win-x64/guest-accept.json)|4 / 16379|03:26:07–03:27:53|通过|通过|[首开](../../../../release/0.2.0/verification/guests/win-x64/vm-first.png) · [重开](../../../../release/0.2.0/verification/guests/win-x64/vm-reopen.png)|
|[Ubuntu 22.04.5 LTS x86_64](../../../../release/0.2.0/verification/guests/linux-x64/guest-accept.json)|4 / 15988|03:25:44–03:37:23|通过|通过|[首开](../../../../release/0.2.0/verification/guests/linux-x64/vm-first.png) · [重开](../../../../release/0.2.0/verification/guests/linux-x64/vm-reopen.png)|
|[Windows 11 企业版 ARM64 转译 x64](../../../../release/0.2.0/verification/guests/win11-arm/guest-accept.json)|4 / 16374|03:27:44–03:30:30|通过|中位数和单次超限|[首开](../../../../release/0.2.0/verification/guests/win11-arm/vm-first.png) · [重开](../../../../release/0.2.0/verification/guests/win11-arm/vm-reopen.png)|

复核十张截图均能看到中文工作台、主题窗口和选中玄墨的标记，重开保持一致。普通进程退出码均为 0，未强退。自动化启动的页面错误、崩溃与页面 HTTP 请求计数均为零。两台 Windows 各 9 次自动化启动均已核对父子进程和安装目录，主程序与启动器都正常退出。两台 Mac 都无转译，Intel 来宾报告 GenuineIntel。三台超限环境的验收脚本最终返回 1，具体失败阶段均为 memory。

### 启动与内存

|目标|五次工作集 MiB，按执行顺序|中位 MiB|最大 MiB|就绪时间中位秒|
|---|---|---:|---:|---:|
|Mac arm64|1111.09 / 1119.42 / 1108.13 / 1042.98 / 1053.95|1108.13|1119.42|5.21|
|Mac Intel|1098.50 / 993.66 / 1036.18 / 1063.54 / 1077.53|1063.54|1098.50|12.40|
|Windows x64|884.19 / 861.78 / 885.31 / 867.89 / 887.71|884.19|887.71|6.18|
|Ubuntu x64|947.99 / 948.72 / 946.61 / 946.58 / 945.07|946.61|948.72|65.66|
|Windows 11 ARM 转译|1246.11 / 1022.71 / 1103.14 / 1009.23 / 1081.19|1081.19|1246.11|10.16|

arm64 的成对差值中位为 −7.95 MiB（−0.71%），Intel 为 +28.59 MiB（+2.76%）。两机主进程的工作集中位数分别为 710.77 和 640.13 MiB，渲染进程分别为 285.45 和 313.63 MiB。后续应重点测量主进程启动过程中数据库初始化与临时缓冲的生命周期。Linux 虚拟机从自动化启动到就绪中位 65.66 秒，需排查启动延迟，现有测量无法确定具体原因。

复核命令在仓库根目录执行 `python3 -B docs/evidence/repack-20261226/audit.py release/0.2.0 release/0.2.0/verification/guests`。四包摘要、共同检查、来宾系统与证据清单均通过，五组功能检查完整。内存限制未全部满足，独立复核按设计退出 1，四个原生平台的合并结论为失败。

## R07　收尾

五个验收任务均结束，来宾无清理告警。宿主复查无本轮挂载和测试程序。临时分支[十个提交号](../../../evidence/repack-20261226/archive-refs.json)已保存，并生成本地[增量归档](../../../../.tools/repack-20261226/temporary-branches.bundle)，依赖主仓提交 `9a3ffe05c915190204f893b2a4a7206a97df4eac`。经 bundle verify 和独立临时仓库解包，十个引用均与[复原记录](../../../evidence/repack-20261226/restore-bundle.txt)一致。按远端提交号逐个限制、原子[清理十个临时分支](../../../evidence/repack-20261226/retired-refs.txt)并确认远端不再列出。公开提交、Actions 运行与工件仍可能在 GitHub 保留。

完成归档和校验后移除了本轮 /private/tmp 下的隔离构建树。日志中的临时文件路径指向执行时的位置。原包与附加 ZIP 在[旧目录](../../../../.tools/repack-20261226/previous-release/0.2.0)，新包位于[交付目录](../../../../release/0.2.0)。主仓 master、原有工作区改动及虚拟机磁盘保留。没有新建标签、发布 GitHub Release 或更改网站。
