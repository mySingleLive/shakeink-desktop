# 0.2.0 验证记录

> 这是第三轮结束时的历史记录。解锁后已完成第三轮的[四项公证](../../../evidence/opt020-1226c/apple-late.json)，产物独立归档。后续 Windows 11 ARM 原生包及全平台重建见[第四轮实施](10-windows-arm-implementation.md)和[汇总](12-summary.md)。

## 判定口径

沿用[原验收规则](03-tests.md)。内存指首次启动空根、真实主题可见且账号控件挂载、再等待 5 秒时的所有 Electron 进程工作集之和。五个不同数据目录，中位数不超过 960 MiB，单次不超过 1120 MiB。它会重复计算部分共享页，也不等于整个启动期间的峰值。两台 Mac 另按同机成对差值中位复核，若同时超过 16 MiB 和基线中位的 2% 则失败。Linux 从直接运行 FUSE AppImage 计时到上述界面就绪，中位须小于 15 秒。未更改沙箱、显卡、工作集采样或触发强制回收。

使用经授权的标准 GitHub Actions 虚拟机，规格由平台分配，未使用大型付费机型，未在本机另开虚拟机。不能据此推断最低系统配置。Windows x64 在 Windows Server 2022 Datacenter 桌面运行，Windows 11 Enterprise ARM 运行同一份 x64 NSIS 安装包，后者属于转译。Linux 为 Ubuntu 22.04.5 LTS 的 X11、Openbox 和 FUSE 环境。

## 第一轮四包联验

[首轮工作流](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51917752646)和[五组数据](../../../../.tools/opt020-1226b/previous-release/0.2.0/verification/measurements.json)均保留。四份安装包摘要在[隔离前复核](../../../evidence/opt020-1226b/prev-sums)。五个系统的普通启停、功能、持久化均通过。两台 Mac 内存未过，整轮失败。

| 来宾 | 逻辑核 / 内存 MiB | 就绪中位 s | 工作集中位 / 最大 MiB | 结论 |
| --- | ---: | ---: | ---: | --- |
| macOS 15.8.3 ARM64 | 3 / 7168 | 5.86 | 1003.52 / 1007.41 | 超中位值 |
| macOS 15.8.3 Intel | 4 / 14336 | 15.35 | 978.94 / 985.25 | 超中位值 |
| Windows x64 | 4 / 16379 | 5.42 | 719.80 / 722.18 | 通过 |
| Windows 11 ARM | 4 / 16374 | 15.70 | 945.91 / 1089.78 | 通过 |
| Ubuntu x64 | 4 / 15989 | 6.90 | 940.34 / 969.28 | 通过 |

## 第二轮独立诊断

[构建记录](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51919381091)对应[共同源码](../../../evidence/opt020-1226b/source.commit)。[两包原始输入](../../../evidence/opt020-1226b/precheck-input.json)和[诊断工作流](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51921574346)与四包联验分开。三个安装任务全部成功。该工作流的独立 Electron 构建因编译堆不足失败，整条工作流因此失败。下表采用来宾中直接运行实际安装包的数据，未用首轮结果补位。

| 来宾 | 5 个样本 MiB | 中位 / 最大 MiB | 就绪中位 s |
| --- | --- | ---: | ---: |
| Windows x64 | 650.26、652.48、627.84、636.79、637.76 | 637.76 / 652.48 | 5.29 |
| Windows 11 ARM | 996.61、773.19、768.54、775.22、787.95 | 775.22 / 996.61 | 16.92 |
| Ubuntu x64 | 876.25、874.20、903.25、877.20、874.20 | 876.25 / 903.25 | 6.72 |

Ubuntu 五次分别为 6.720、6.370、6.694、6.825、6.974 秒。Windows 11 ARM 达到内存目标，启动时间较首轮增约 1.22 秒。三台均核对安装包摘要、目标系统、普通启动、离线模式、无监听、沙箱、无默认模型、图片模块延迟加载、语言回退、主题持久化、截图和正常退出。[独立审计结果](../../../evidence/opt020-1226b/preliminary/audit.json)及[来宾原始文件](../../../evidence/opt020-1226b/preliminary/guests/)可逐项复核。

首次写入与重开另用独立数据根，校验创建结果、退出码、重开后 ID 与字段。表内写入峰值为约每 100 ms 采样的最大值，可能遗漏瞬时峰值。空根的内存改善不能直接推广到有数据的工作区。

| 来宾 | 首写 s | 写入采样峰值 MiB | 非空重开就绪 s / MiB |
| --- | ---: | ---: | ---: |
| Windows x64 | 0.530 | 813.37 | 2.003 / 794.41 |
| Windows 11 ARM | 2.252 | 966.45 | 7.187 / 981.84 |
| Ubuntu x64 | 0.664 | 1060.92 | 5.560 / 925.77 |

## 回归与数据完整性

- [两组 TypeScript](../../../evidence/opt020-1226b/types.exit) 退出码 0。[核心套件](../../../evidence/opt020-1226b/core.tap)共 7,142 项，全部通过，0 跳过、取消或待办。[审计器负向测试](../../../evidence/opt020-1226b/audit-green.log)通过 23 项。
- [浏览器](../../../evidence/opt020-1226/browser/README.md)共 144 个文件、2,300 项，按完整文件复跑后全部通过。首次失败留档，SA-79b 复跑未重现，不能据此断定波动原因。浏览器组件回归包含受控接口，不能代替目标系统验证。
- [宿主 Electron 复现](../../../evidence/opt020-1226b/electron-reg/README.md)为 12/13。WD-E01 原生窗口在锁屏时未取得焦点，系统剪贴板接口明确拒绝请求。保持原有窗口安全校验和断言。
- ARM 应用在外层 DMG 提交前已取得 Apple 公证和装订。[原生应用和 ZIP 复核](../../../evidence/opt020-1226b/preliminary/zip-check.log)、[实际编辑器和菜单](../../../evidence/opt020-1226b/preliminary/signed-editor.tap) 3/3、[租约](../../../evidence/opt020-1226b/preliminary/signed-lease.tap) 1/1。宿主[一次离线空闲观测](../../../evidence/opt020-1226b/preliminary/provisional-idle.jsonl)在 5、30、60、120 秒分别为 804.02、756.20、673.33、673.47 MiB。
- [打包相关测试](../../../evidence/opt020-1226b/preliminary/package.tap) 55/57。实际进程隔离、种子加载、写入回滚和重开等 OPT-P05 通过。两条 MACREL-11 按原样执行，均因指定文件缺失失败。原件的哈希和拒绝原因固定于[测试源码](../../../../tests/packaging/macos-trust.test.ts)。[历史清理记录](../../../evidence/rebuild-2026-10-19/cleanup.json)、[本地清点](../../../evidence/opt020-1226/history-inventory.log)及[本仓库发布附件检查](../../../evidence/opt020-1226b/remote-historical.log)未提供原件。系统拒绝读取废纸篓，不能排除其中仍有备份。[补充负例](../../../evidence/opt020-1226b/preliminary/negative.log)证实被篡改的当前应用副本、可挂载但未签名的 DMG 均被原生检查和发布工具拒绝，不能替代指定的两条历史测试。

## 第二轮四包联验前的阻断项（历史）

[ARM 构建日志](../../../evidence/opt020-1226b/pack-arm64.log)包含应用公证成功及通过签名核验的记录。签名 DMG 的外层提交随后在 `finalizeMacRelease` 处遇到 `xcrun (69)`。[Intel 构建日志](../../../evidence/opt020-1226b/pack-x64.log)显示 Intel 已完成编译，签名前 `preflightMacRelease` 查询历史时也遇到同一错误。此前能读取配置时已观察到本轮 ARM 应用提交。后续主机处于锁屏，开发者身份仍可见，但 Apple 工具无法读取 `shakeink-notary` 公证配置。约 20 分钟 27 次只读重试期间未恢复。尚无证据证明该配置已删除。

[签名阶段 DMG 摘要](../../../evidence/opt020-1226b/stage-arm.sha256)对应未完成外层公证的中间产物，不得分发。第二轮当时可用[续跑脚本](../../../evidence/opt020-1226b/resume-signing.zsh)对冻结目录再验源码和签名，调用原发布工具继续 ARM 的外层提交、装订和验签，继续 Intel 的签名与双层公证。若临时构建目录已失效，需按冻结快照重建。所有正式验收必须基于最终装订字节重新计算 SHA-256、blockmap、四包共同就绪时间及所有 VM 样本。已完成的诊断不得计入这轮正式验收。

受阻测试需要来自当次构建的整个 `release/mac-arm64/玄印写作.app` 和 `release/ShakeInk-0.1.0-alpha-mac-arm64.dmg`。原件只在隔离目录复核，不允许覆盖当前候选。历史 DMG 的预期长度为 346,533,718 字节。

| 样本 | 预期 SHA-256 |
| --- | --- |
| 应用主程序 | `c9da78c3c79b9e6d6714fbf2a1136c4eb4a93cc5edad0f8ccfb058d681325e7e` |
| 应用 Info.plist | `65318907738efce8f2837619ae8e363c409cad3a332f9f5d3fd9c25f9d466c44` |
| 未签名 DMG | `2abef4f3708c20b4dd19e09db39ddc7c0659bf6dbba154b50dc2d19a3c291cda` |

[测试文件复核](../../../evidence/opt020-1226b/test-sources.json)覆盖 648 个核心文件、144 个浏览器文件、7 个 Electron 文件，实际运行版本和冻结副本逐文件一致。35 份[源码变更摘要](../../../evidence/opt020-1226b/check-workspace.log)与当前工作区一致。

## 已公证 ARM 应用的 ZIP 虚拟机复核

[独立工作流](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51922964442)在 macOS 15.8.3 ARM64、3 逻辑核、7168 MiB 的真实 VM 解压 ZIP，验证 Developer ID、应用的公证装订、Gatekeeper、实际架构和签名，执行与正式联验相同的来宾驱动。该输入经过项目原有 ZIP 验签器，独立于待完成的外层 DMG。首轮补充图片任务曾因 GitHub ARM Mac 容量不足在取得运行器前取消，没有记为成功。

| 启动样本 MiB | 中位 / 最大 MiB | 同机配对差值中位 MiB | 就绪中位 s |
| --- | ---: | ---: | ---: |
| 734.30、737.97、726.83、735.44、720.75 | 734.30 / 737.97 | −404.75 | 3.27 |

[ZIP 审计](../../../evidence/opt020-1226b/preliminary/zip-audit.json)及[来宾原始记录](../../../evidence/opt020-1226b/preliminary/guests/mac-arm64/guest-accept.json)表明首次写入耗时 0.845 秒，写入采样峰值 1099.86 MiB，写入后重开就绪为 2.022 秒和 1035.41 MiB。两次均正常退出。空根预算只适用于规定的首次启动采样。

[离线图片验证](../../../evidence/opt020-1226b/preliminary/image-proof.json)通过 4 条路径、14 项检查，分别是封面与场景上传 7 项、预览复制保存 2 项、设置头像 2 项、聊天粘贴 3 项。实际安装应用、窗口焦点和沙箱均保留，自动化使用合成图片并替换原生文件选择、剪贴板和保存对话框端点，不能据此宣称手工验证过系统对话框。

## 第三轮重新构建和验证

此节取代第二轮作为最新状态。源码为 `d2640d8cbbe6b2fb075c4b558c4d88778e5c0659`。第二轮的 Apple 归档及其 VM 证据均不能覆盖本轮。[逐文件复核](../../../evidence/opt020-1226c/test-sources.json)确认 648 个核心测试文件、144 个浏览器文件及 7 个 Electron 测试文件与执行副本一致。第三轮未改浏览器代码，复用此前按完整文件跑出的 2,300 项浏览器结果，未将它们当作新的原生结果。

- [Intel 上一次失败](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51922964442/job/160534365335)发生在 E-02 正常退出阶段。[低速失败](../../../evidence/opt020-1226b/reopen/slow.tap)与[修复后同一实验](../../../evidence/opt020-1226b/reopen/slow-final-1.tap)均在主题弹窗与账号控件出现前就退出。后者在 35 秒内正常结束。保留原 E-02，未加入延时或等待真正可交互后再执行原关窗请求。
- 第三轮 [Intel 原生 Electron 回归](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51926178932)的[全部 13 项](../../../evidence/opt020-1226c/preliminary/electron-proof.json)通过，无跳过。WD-E01 真实剪贴板和 E-02 恢复早退均通过。仅 TypeScript 编译使用与生产构建同样的 Node 堆上限，运行 Electron 时未设置该参数。
- [Windows 和 Linux 原生打包](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51926178816)完成后，按[两包摘要](../../../evidence/opt020-1226c/producer-metadata.json)进行[三台诊断虚拟机复测](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51926899193)。内存每台五次，保留全部样本。真实普通启动、退出、设置持久化、沙箱与首笔写入重开均通过。
- [ARM](../../../evidence/opt020-1226c/native-build-arm64.log)和 [Intel](../../../evidence/opt020-1226c/native-build-x64.log) 已在各自目标架构工具链编译。两次标准签名入口均在 Apple 公证配置预检失败，见 [ARM 日志](../../../evidence/opt020-1226c/pack-arm64-profile69.log)和 [Intel 日志](../../../evidence/opt020-1226c/pack-x64-profile69.log)。未生成未签名交付包。上面的第二轮续签脚本仅适用于历史版本，第三轮要用[新编译结果的标准签名入口](../../../evidence/opt020-1226c/sign-compiled.zsh)。
- [本轮打包回归](../../../evidence/opt020-1226c/package.tap)执行 57 项，49 通过、8 失败，未跳过。2 项 MACREL-11 缺固定原件。6 项依赖本轮 Mac 应用或 ZIP 的真实输入，包括归档完整性、截断检测、应用内容、缺 worker 负例、依赖隔离和 OPT-P05。最后一项报告本地服务断开，期望的包内入口未生成。不能以旧应用代跑。用于 PDF 的资源专用临时夹具不属于发布包。
- [两组类型](../../../evidence/opt020-1226c/types.exit)通过。首次类型检查发现新测试中空数组断言导致类型被收窄为 never，改为断言数组副本后保留原检查，重新通过类型及[19 项回归](../../../evidence/opt020-1226c/final-edges.tap)。[独立验收脚本负例](../../../evidence/opt020-1226c/audit-green.log)为 23/23。

### 第三轮实包诊断

| 运行平台 | 五次工作集 MiB | 中位 / 最大 MiB | 就绪中位 s | 首次写入 s / 采样峰值 MiB | 非空重开 s / MiB |
| --- | --- | ---: | ---: | ---: | ---: |
| Windows x64 | 634.24、636.85、637.54、636.24、637.35 | 636.85 / 637.54 | 5.71 | 0.626 / 794.91 | 2.301 / 786.42 |
| Windows 11 ARM 转译 | 1027.82、863.09、798.59、803.54、802.10 | 803.54 / 1027.82 | 17.06 | 2.248 / 970.42 | 6.964 / 1004.23 |
| Ubuntu x64 | 867.625、880.87、872.75、881.51、899.61 | 880.87 / 899.61 | 7.22 | 0.770 / 1071.52 | 5.346 / 952.71 |

Ubuntu 五次就绪用时 7.218、7.649、7.209、7.100、7.584 秒。见[机器记录与界面截图](../../../evidence/opt020-1226c/preliminary/guests/)。Windows 11 ARM 的首次启动内存中位达标，重开时的即时样本超过 960 MiB，不能把首次启动结论延伸到所有工作区。正式四包同批验收仍待签名完成。

[核心回归 TAP](../../../evidence/opt020-1226c/core.tap)共 7,150 项，7,150 通过，0 失败、取消、跳过、待办。较第二轮增加 8 项关闭通道与启动期验证。[安装包核对](../../../evidence/opt020-1226c/verify-local.log)包括两份候选的来源与最终 SHA、三台 VM 安装字节、时间、平台和架构、全进程逐项求和、5 次就绪和 13 项 Electron 用例名的独立比对。详见[验收审计](../../../evidence/opt020-1226c/preliminary/audit.json)和[工作集明细](../../../evidence/opt020-1226c/preliminary/measurements.json)。此处没有四包共同门禁。


## 本轮归档与复现条件

第三轮的[签名环境检查](../../../evidence/opt020-1226c/host-availability.json)仅存布尔状态、时间和 Apple 工具退出码。签名身份仍能找到，主机显示锁屏，公证历史访问失败。请在本机恢复正常登录和公证配置，切勿把证书私钥、密码或公证凭据放入仓库或聊天。

本机保留未进入发布目录的两套最新编译输入。恢复后应先核对[冻结摘要](../../../evidence/opt020-1226c/source-files.sha256)，通过[原版签名入口](../../../evidence/opt020-1226c/sign-compiled.zsh)生成并复核已公证的对应 DMG。若系统清理了临时树，使用归档中的第三轮源码提交重新生成，无需恢复用户数据。若托管机可下载的原始构建附件已过期，需从相同快照重建 Windows 和 Linux，并对应更新包摘要及联验输入。不得沿用旧时间、旧签名或过期证据。

[本地 Git 归档](../../../../.tools/opt020-1226c/branches.bundle)包含三个快照及本轮所用 25 个分支头。已在不含原对象的空仓库中恢复，逐条比对[原始清单](../../../evidence/opt020-1226c/bundle-heads.txt)和[恢复清单](../../../evidence/opt020-1226c/restore-bundle.txt)并执行完整性检查。此归档含中间产物，仅供追溯，不属于发行包。

### 第三轮 macOS 补充测量

[独立诊断流水线](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51927191580)的 ARM 任务因[托管容量不足](../../../evidence/opt020-1226c/mac-queue.log)首次未获运行器，随后单独重试成功。Intel 任务首次成功。两台均使用标准 macOS 15.8.3 运行器，各自从同一份源码编译，以开发态 Electron 实际创建窗口。每次隔离全新根，页面离线，等待真实主题弹窗和账号控件，5 秒后采样并检查正常退出。进程报告 `isPackaged=false`，**不作为 DMG 验收**。正式验收还要执行 Mac 同机成对比较，门槛不变。

| 系统 | 逻辑核 / 内存 MiB | 五次工作集 MiB | 中位 / 最大 MiB | 就绪中位 s |
| --- | ---: | --- | ---: | ---: |
| [ARM64](../../../evidence/opt020-1226c/preliminary/dev-arm64.json) | 3 / 7168 | 738.92、729.55、723.19、733.73、738.69 | 733.73 / 738.92 | 4.92 |
| [Intel](../../../evidence/opt020-1226c/preliminary/dev-x64.json) | 4 / 14336 | 703.56、704.66、762.23、724.86、751.37 | 724.86 / 762.23 | 15.97 |

按[独立复算脚本](../../../evidence/opt020-1226c/verify-mac-probes.py)核对两台 VM 架构、每个进程的采样值、样本数量、提交及任务结论。[结果](../../../evidence/opt020-1226c/mac-probe-audit.log)仅适用于本节的开发态应用。

## 收尾

核对空仓恢复和远端 SHA 后，已按逐分支租约一次性清理本轮 25 个临时分支。[执行结果](../../../evidence/opt020-1226c/close-result.log)与[逐条记录](../../../evidence/opt020-1226c/retired-refs.txt)已保存。[执行前](../../../evidence/opt020-1226c/remote-stable.before)与[执行后](../../../evidence/opt020-1226c/remote-stable.after)的远端 master 及标签完全一致。没有发布 Release。分支删除后，公开工作流、缓存或已上传材料仍可能在托管平台保留一段时间。
