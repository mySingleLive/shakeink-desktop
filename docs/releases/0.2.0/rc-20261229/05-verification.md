# 玄印写作 0.2.0 验证记录

## 安装包来源与共同就绪

按[验收用例](03-tests.md)执行。五份最终文件于 **2026-12-29 03:14:04.610 UTC** 完成共同校验。由[构建任务](https://github.com/mySingleLive/shakeink-desktop/actions/runs/52433950118)及 Apple 双架构产物生成[同批清单](../../../../release/0.2.0/verification/all-packages.json)。[项目输入复查](../../../evidence/rc-20261229/workspace-check.txt)通过。[SHA-256 清单](../../../../release/0.2.0/SHA256SUMS.txt)只覆盖五个顶层安装包。apple 子目录保存可按项目工具复验的完整 Mac 发布目录，包括相同镜像和各自的 blockmap。下发文件只需取顶层对应包。

- Mac 两架构的应用及 DMG 使用 Developer ID Application，团队 738DY63GV2。四份[Apple 公证记录](../../../../release/0.2.0/verification/apple.json)均为 Accepted。按架构比对 Apple 票据中的 CDHash 与镜像中实际应用，应用每份有 30 项票据记录，DMG 各 31 项。每份最终镜像与其发布目录逐字节相同。[Apple 芯片复核](../../../evidence/rc-20261229/trust-arm64.log)及 [Intel 复核](../../../evidence/rc-20261229/trust-x64.log)含项目正式核验、只读挂载取出、系统严格验签、装订及 Gatekeeper 检查。初次上传异常的两个任务在[查询时](../../../evidence/rc-20261229/apple-history.json)仍在处理，未计入通过。装订前后摘要用途见[实施记录](04-implementation.md)。
- Windows 两份 NSIS 包沿用项目无 Authenticode 签名设置。ARM64 使用 BCJ 且要求安装后复算[全部 4,017 个负载文件](../../../../release/0.2.0/verification/payload.json)，不含安装器另写的卸载程序。Linux 采用 glibc x86_64、XZ 和 1 MiB 块。实际使用时需要可执行权限和 FUSE 2 支持。
- 各目标按白名单剔除 227 个运行时冗余文件，共 77,829,694 字节，Linux 另排除 48,314,827 字节的 musl 依赖。数据是未压缩文件总量。各 Mac 另记录移除 267 个依赖包，保留 653 个项目资源。双语、原生图像、PGlite、PDF 与编译资源保留。五份静态证据分别为 [Mac ARM](../../../evidence/rc-20261229/package-static-darwin-arm64.json)、[Mac Intel](../../../evidence/rc-20261229/package-static-darwin-x64.json)、[Win x64](../../../../release/0.2.0/verification/win-x64.json)、[Win ARM](../../../../release/0.2.0/verification/win-arm64.json)、[Linux](../../../../release/0.2.0/verification/linux-x64.json)。
- 五端 PDF 合成文档检查了 201 个资源摘要，均渲染出两页有墨迹的内容。两架构 Mac 的资源缺失与损坏负例通过，恢复后重新渲染成功，详见 [ARM](../../../evidence/rc-20261229/pdf-arm64/pdf-synthetic-result.json) 和 [Intel](../../../evidence/rc-20261229/pdf-x64/pdf-synthetic-result.json)。Windows 及 Linux 另核对三项编译器与 PDF 负例。打包回归所需 NI-PDF15 单独使用隔离的未签名资源夹具。
- 另在宿主 Mac 通过正式 DMG 中的 ARM64 应用验证合成封面与场景图、预览复制保存、头像和聊天粘贴。[四条路径](../../../evidence/rc-20261229/signed-images/verify-image-paths-packaged.json)通过，无 HTTP 请求和应用错误。只在测试进程替换原生选图、剪贴板和另存对话框端点。此项不计入虚拟机次数。

## 回归

| 范围 | 首轮结果 | 复测与依据 |
| --- | --- | --- |
| 两套类型检查 | 均退出 0 | [项目](../../../evidence/rc-20261229/reg/typecheck.log) · [基础](../../../evidence/rc-20261229/reg/foundation.log) |
| 单元与集成 | 7,618 / 7,619 | [ROOT11-07 迁移恢复等待超时](../../../evidence/rc-20261229/reg/core.tap)，[原用例复测](../../../evidence/rc-20261229/reg/core-retest.tap) 1/1 |
| 浏览器 | 2,363 / 2,366 | [CD-03、CP-07、ZB-20](../../../evidence/rc-20261229/reg/browser.tap)涉及宽度切换、滚轮缩放及帧时长，[单并发复测](../../../evidence/rc-20261229/reg/browser-retest.tap) 3/3 |
| Electron 源码回归 | 13 / 13 | [Intel Mac 任务](https://github.com/mySingleLive/shakeink-desktop/actions/runs/52433950147)与[用例明细](../../../evidence/rc-20261229/electron-proof.json) |
| 打包 | 55 / 57 | [原日志](../../../evidence/rc-20261229/package.tap)保留两处 ENOENT，退出 1 |
| 来宾验收工具 | 生成器 2 / 2，审计 5 / 5 | [生成器](../../../evidence/rc-20261229/pipeline/green.tap) · [审计](../../../evidence/rc-20261229/pipeline/audit-test.log)使用离线夹具测试判定逻辑 |

各组未跳过或取消用例。[源码回归记录](../../../evidence/rc-20261229/reg/coverage.json)区分整套首轮和局部复测。没有修改用例或放宽超时。各业务项的验收范围仍以[追踪表](../../../requirements-traceability.json)为准。没有使用真实账户、在线模型或用户书库。

### 时间线缩放性能仍未稳定达标

四份受影响文件保持原断言串行重跑，[结果 80/81](../../../evidence/rc-20261229/reg/affected.tap)。ROOT11-07、CD-03 和 ZB-20 在单独复测和完整文件复测中均通过。CP-07 在 F885 时间线连续滚轮缩放 30 次，要求超过 50 ms 的长任务不多于 2 个。全量并发时测得 12 个，单项复测 2 个。三轮完整画布文件依次为 **3、1、3** 个，对应 14/15、[15/15](../../../evidence/rc-20261229/reg/canvas-2.tap)、[14/15](../../../evidence/rc-20261229/reg/canvas-3.tap)。只有一轮满足门槛，保留为未通过。此处测量的是浏览器画布交互，不足以推断安装包启动内存或打包引入了性能变化。2,457 个隔离输入前后哈希一致。

### MACREL-11 保留失败

[固定历史样本用例](../../../../tests/packaging/macos-trust.test.ts)要求 2026-10-16 的两个原件。初始 release 清单没有这两件。[本地索引](../../../evidence/rc-20261229/historical.json)与[10 月 16–19 日的本地快照](../../../evidence/rc-20261229/history-backups.json)中未找到匹配项。备份列表查询退出 1，外部备份的内容未能确认。[公开 0.1 版](https://github.com/mySingleLive/shakeink-desktop/releases/tag/0.1)只有正式包，ARM DMG 的[摘要](../../../evidence/rc-20261229/historical-releases.json)不同。

1. 原受损的 release/mac-arm64/玄印写作.app。主程序 SHA-256 必须为 `c9da78c3c79b9e6d6714fbf2a1136c4eb4a93cc5edad0f8ccfb058d681325e7e`，Info.plist 为 `65318907738efce8f2837619ae8e363c409cad3a332f9f5d3fd9c25f9d466c44`，且应重现指定的签名资源缺失错误。
2. 同期未签名的 release/ShakeInk-0.1.0-alpha-mac-arm64.dmg。SHA-256 必须为 `2abef4f3708c20b4dd19e09db39ddc7c0659bf6dbba154b50dc2d19a3c291cda`。应原地拒绝且内容保持不变。

[本批另制负例](../../../evidence/rc-20261229/reject.log)中，篡改许可文件的签名应用副本和未签名镜像均被系统及项目工具拒绝。它们只证明当前拒绝路径生效。恢复上述原件后需在隔离树中重跑打包回归。

## 实际目标系统

[首轮任务](https://github.com/mySingleLive/shakeink-desktop/actions/runs/52440171537)在共同就绪后触发。执行前通过[独立校验](../../../../release/0.2.0/verification/guests/gate/gate-result.json)。[首轮七项任务](../../../evidence/rc-20261229/r1-jobs.json)包含一次前置核验、五个原生环境和一个额外转译环境。前六项通过。转译项失败，首轮整体为失败。[原始离线复核](../../../../release/0.2.0/verification/audit.json)不改写，逐项列有安装包摘要、证据清单、架构、功能和内存判定。

Mac 两架构分别在 Apple 芯片和 Intel 虚拟机挂载对应 DMG，拷出应用后运行。两者均检查本机架构与转译标志。Windows 在 Server 2022 x64 和 Windows 11 ARM64 桌面分别安装相应 NSIS 包，核对安装路径、PE 架构与进程退出。Windows ARM64 安装后文件树摘要与构建时完全相同。Ubuntu 在 Xvfb 与 Openbox 图形会话通过 FUSE 直接运行 AppImage，保留用户命名空间和渲染器沙箱。

使用标准托管完整虚拟机，表内规格取自来宾实际报告。未在本机分配常驻虚拟机。托管机规格固定，没有测定最低可用内存。原生 Windows x64 覆盖 Server 2022 桌面，对 Windows 10/11 x64 实机及其他 Linux 发行版没有独立结论。

| 来宾及证据 | 系统 | vCPU / RAM GiB | 验收开始 UTC | 首写耗时秒 / 采样峰值 MiB | 窗口证据 |
| --- | --- | ---: | --- | ---: | --- |
| [macOS Apple 芯片](../../../../release/0.2.0/verification/guests/mac-arm64/guest-accept.json) | macOS 15.8.3 | 3 / 7.0 | 03:22:38 | 0.851 / 1083.92 | [首次](../../../../release/0.2.0/verification/guests/mac-arm64/vm-first.png) · [重开](../../../../release/0.2.0/verification/guests/mac-arm64/vm-reopen.png) |
| [macOS Intel](../../../../release/0.2.0/verification/guests/mac-x64/guest-accept.json) | macOS 15.8.3 | 4 / 14.0 | 03:23:39 | 2.548 / 937.31 | [首次](../../../../release/0.2.0/verification/guests/mac-x64/vm-first.png) · [重开](../../../../release/0.2.0/verification/guests/mac-x64/vm-reopen.png) |
| [Windows x64](../../../../release/0.2.0/verification/guests/win-x64/guest-accept.json) | Microsoft Windows Server 2022 Datacenter | 4 / 16.0 | 03:22:32 | 0.804 / 802.57 | [首次](../../../../release/0.2.0/verification/guests/win-x64/vm-first.png) · [重开](../../../../release/0.2.0/verification/guests/win-x64/vm-reopen.png) |
| [Windows ARM64](../../../../release/0.2.0/verification/guests/win-arm64/guest-accept.json) | Microsoft Windows 11 Enterprise | 4 / 16.0 | 03:23:42 | 0.775 / 870.20 | [首次](../../../../release/0.2.0/verification/guests/win-arm64/vm-first.png) · [重开](../../../../release/0.2.0/verification/guests/win-arm64/vm-reopen.png) |
| [Linux x86_64](../../../../release/0.2.0/verification/guests/linux-x64/guest-accept.json) | Ubuntu 22.04.5 LTS | 4 / 15.6 | 03:22:01 | 0.469 / 1034.15 | [首次](../../../../release/0.2.0/verification/guests/linux-x64/vm-first.png) · [重开](../../../../release/0.2.0/verification/guests/linux-x64/vm-reopen.png) |

| 运行方式 | 五轮就绪秒 | 五轮工作集 MiB | 中位 / 最大 MiB |
| --- | --- | --- | ---: |
| macOS Apple 芯片 | 6.043、4.833、4.277、4.323、5.655 | 731.09、725.88、733.17、735.11、732.31 | 732.31 / 735.11 |
| macOS Intel | 13.328、15.532、27.072、19.161、16.194 | 713.01、712.82、712.04、686.22、710.95 | 712.04 / 713.01 |
| Windows x64 | 7.191、7.046、6.714、6.681、6.771 | 632.90、655.55、636.93、632.71、654.01 | 636.93 / 655.55 |
| Windows ARM64 | 8.191、7.397、7.885、7.436、7.867 | 677.74、680.81、680.17、678.37、678.50 | 678.50 / 680.81 |
| Linux x86_64 | 5.621、5.302、5.282、5.163、5.128 | 883.82、859.12、885.75、904.19、859.59 | 883.82 / 904.19 |

- 每台在五个新目录启动。按首屏主题弹窗可见且账号按钮已挂载定义就绪。每次就绪后等 5 秒，累加 Electron 的全应用进程工作集。共享页可能重复计数。五端 25 次均低于 1,120 MiB，五次中位均低于 960 MiB。可取得私有字节的 Windows x64 和 ARM64 中位分别为 375.79 和 382.38 MiB。首写另按 100 ms 间隔采样，初次写入有两个环境超过 1 GiB。启动采样值并非运行期上限。
- Linux 就绪中位 5.282 秒，Windows ARM64 为 7.867 秒，均在计划上限内。Intel Mac 第三轮耗时 27.072 秒。Mac 交替运行旧基线镜像与新包，分别逐对计算新减旧，Apple 芯片与 Intel 的工作集差值中位为 −386.78 和 −364.65 MiB。这是与验收驱动锁定的旧基线比较，不能解读为相对上一轮 0.2.0 的降幅。
- 五个原生环境都实际观察到普通启动窗口及正常退出。在隔离目录切换宣纸到玄墨，复核持久化状态、单选框、主题类及重启后状态。已逐一查看上表十张截图，首次选择和重开均可见中文工作台、主题对话框及玄墨选中状态。仅选择主题，保留引导页以便重启检查。空目录下作品及模型数量为零，Sharp 按需加载、语言回退和真实提示词模板写入、退出、再开读回均通过。
- 自动化阶段检查可见窗口、版本 0.2.0、打包标志、沙箱、无监听和渲染器离线条件，记录的 HTTP 请求、页面异常、崩溃为零。运行器联网下载依赖及传回证据。未对整台来宾实施物理断网，未测大书库、长时间编辑或每个业务面板的跨平台全流程。
- Windows 11 ARM64 [额外交叉试验](../../../../release/0.2.0/verification/guests/win-arm64/crossover.json)在同一虚拟机交替启动两种架构各五次，就绪中位原生 6.292 秒、转译 14.965 秒，随后 x64、ARM64、x64 依次读写同一隔离目录，互读通过。Windows ARM 设备优先使用原生包。

### Windows 11 ARM64 额外运行 x64 包

[首次记录](../../../../release/0.2.0/verification/guests/win11-arm/guest-accept.json)已核对 x64 包哈希。普通启动和五轮内存完成，就绪中位 16.050 秒，工作集中位 795.73 MiB。随后首次切换主题，综合状态检查完成后，[单选框即时断言](../../../../scripts/release-guest-accept.mjs#L1353)读到 false。该次后续检查和截图未完成，不能从此记录得出原因或判为成功。

[额外复测](https://github.com/mySingleLive/shakeink-desktop/actions/runs/52441273516)只运行共同检查和该转译任务。新提交与前次的[差异范围](../../../evidence/rc-20261229/r2-delta.txt)只有验收工作流，保留的两项任务除轮次编号外[逐字相同](../../../evidence/rc-20261229/r2-check.txt)。输入清单、签名文件、生产任务和驱动断言均保持不变。新 Windows 11 ARM64 来宾为 4 vCPU，约 16 GiB 内存。

- [复测通过](../../../../release/0.2.0/verification/r2/win11-arm/guest-accept.json)。五轮就绪中位 16.098 秒，工作集中位 791.83 MiB，最大 979.23 MiB。已查看[首次选择](../../../../release/0.2.0/verification/r2/win11-arm/vm-first.png)与[重开](../../../../release/0.2.0/verification/r2/win11-arm/vm-reopen.png)，均是玄墨选中，持久化、图片与语言等检查完成。首轮偶发失败的原因未确定。
- [分轮复核](../../../../release/0.2.0/verification/supplemental.json)分别记录首轮五台原生系统通过、首轮六台未全过、额外转译单项复测通过。对照[复测任务记录](../../../evidence/rc-20261229/r2-jobs.json)及[审计器测试](../../../evidence/rc-20261229/pipeline/supplemental-test.log)。公开临时分支验收结束后清理，托管平台可能仍保留运行记录和缓存。

## 本地复核

从项目根目录执行以下命令。第一份审计会按原样报告首次转译失败并退出 1。第二份审计会重新计算首轮核对保存的结果，再独立检查额外复测的证据。它只在首轮原生矩阵和额外复测都通过时成功。

```sh
(cd release/0.2.0 && shasum -a 256 -c SHA256SUMS.txt)
R=release/0.2.0
V="$R/verification"
P=docs/evidence/rc-20261229/pipeline
python3 -B "$P/audit.py" "$R" "$V/guests"
python3 -B "$P/supplemental.py" "$R" "$V/audit.json" "$V/guests" "$V/r2"
```

## 归档、清理及最终复算

本地[增量归档](../../../../.tools/rc-20261229/branches.bundle)需要基线提交 `9a3ffe05c915190204f893b2a4a7206a97df4eac`。完成 [Git bundle 校验](../../../evidence/rc-20261229/bundle-verify.txt)、[SHA-256 核验](../../../evidence/rc-20261229/bundle.sha256)以及独立共享克隆的 fetch 和连通性检查。[归档引用](../../../evidence/rc-20261229/archived-refs.txt)与[还原结果](../../../evidence/rc-20261229/restored-refs.txt)逐字节相同。

远端先对照[删除前列表](../../../evidence/rc-20261229/pre-clean-refs.txt)，按每条完整 SHA 设置租约，以一次原子推送删除[本轮 14 个临时分支](../../../evidence/rc-20261229/deleted-refs.txt)。包括一条构建、一次预检、三条产物、七条首轮证据及两条复测证据。[事后查询](../../../evidence/rc-20261229/cleaned-refs.txt)确认这些引用为零，master 和 0.1 标签未变。[本机清理](../../../evidence/rc-20261229/local-cleanup.json)已删除本轮隔离构建树和 PDF 夹具，相关挂载和运行进程均为零。清理后[最终校验](../../../evidence/rc-20261229/final-check.txt)再次核对五个顶层文件及 Mac 镜像附件。
