# 0.2.0 第四轮验证

[启动研究](07-windows-arm-research.md) · [方案](08-windows-arm-plan.md) · [用例](09-windows-arm-tests.md) · [实现](10-windows-arm-implementation.md) · [结论](12-summary.md)

## 候选身份

所有时间以 UTC 记。2026-12-26 [确认发布目录为空](../../../evidence/opt020-1226d/empty-release)后，在独立工作目录从 `03bca806ab07b260dce2b2658126a2ced245acf7` 重建。生产提交 `1f18b5ea893ed20b5a299065d6cb102ca8aeffe8` 仅增加构建工作流。组装时再次核对 [81 份输入摘要](../../../evidence/opt020-1226d/workspace-at-assembly.log)。[原始构建](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51971863394)与[ARM64 修正任务](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51974340788)均使用这份生产提交。只有后者的 Windows ARM64 包进入候选目录。原生初版三次安装失败和预验保留于[实施记录](10-windows-arm-implementation.md)。

[五包清单](../../../../release/0.2.0/verification/all-packages.json)共同就绪于 16:46:44.911。可在[候选目录](../../../../release/0.2.0/)运行 `shasum -a 256 -c SHA256SUMS.txt`。下列上限为既定逐包严格上限，新增 Windows 架构沿用同一上限。百分比是本轮体积低于上限的幅度。

| 目标 | 实际字节 | MiB | 上限字节 | 低于上限 |
| --- | ---: | ---: | ---: | ---: |
| macOS Apple 芯片 | 201,431,154 | 192.10 | 241,848,900 | 16.71% |
| macOS Intel | 210,720,344 | 200.96 | 251,122,675 | 16.09% |
| Windows x64 | 178,548,495 | 170.28 | 206,371,333 | 13.48% |
| Windows ARM64 | 180,207,768 | 171.86 | 206,371,333 | 12.68% |
| Ubuntu x86_64 | 174,403,814 | 166.32 | 260,120,332 | 32.95% |

每份产物排除 77,829,694 字节未压缩冗余资源，Linux 另排除 48,314,827 字节不适用的 musl 文件。未把资源排除量算作安装包压缩后的净节省。两个 Mac 的 [ARM64 清单](../../../evidence/opt020-1226d/package-static-darwin-arm64.json)和 [Intel 清单](../../../evidence/opt020-1226d/package-static-darwin-x64.json)各复核 653 个项目资源、真实依赖执行及中英文语言文件。参见 [Windows x64](../../../../release/0.2.0/verification/win-x64.json)、[Windows ARM64](../../../../release/0.2.0/verification/win-arm64.json)、[Linux](../../../../release/0.2.0/verification/linux-x64.json)的未压缩裁剪量、负例与资源检查。AppImage 的 XZ 块大小为 1 MiB。

## 签名和公证

本机解锁后，先对上一轮两份编译输入完成[续办](../../../evidence/opt020-1226c/apple-late.json)，独立归档。第四轮对两个架构重新执行 Developer ID Application 签名，团队 738DY63GV2。已核对每个架构提交应用的 ZIP 和外层 DMG 各一份，[Apple 四份回执](../../../../release/0.2.0/verification/apple.json)均为 Accepted。ZIP 是提交载体，供用户安装的是 DMG。应用及 DMG 分别装订，完成 [ARM64](../../../evidence/opt020-1226d/trust-arm64.log)和 [Intel](../../../evidence/opt020-1226d/trust-x64.log)二次信任验证。各自只读挂载后取出应用，再次验证签名、装订和 PDF 渲染。未给 Windows 追加 Authenticode 签名。

## 回归

| 范围 | 结果 | 依据 |
| --- | --- | --- |
| 类型 | 两套通过 | [主项目](../../../evidence/opt020-1226d/typecheck.log)及[基础模块](../../../evidence/opt020-1226d/foundation.log)，[合并退出码](../../../evidence/opt020-1226d/types.exit)为 0 |
| 单元与集成 | 7,157 / 7,157 | [648 个完整文件](../../../evidence/opt020-1226d/core.files)及 [TAP](../../../evidence/opt020-1226d/core.tap) |
| 浏览器 | 2,300 / 2,300 | [144 个文件、6 组逐项对账](../../../evidence/opt020-1226d/browser/README.md)，[覆盖记录](../../../evidence/opt020-1226d/browser/final-coverage.json) |
| 原生 Electron | 13 / 13 | [Intel Mac 虚拟机](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51971863506)及[逐项记录](../../../evidence/opt020-1226d/electron-proof.json) |
| 打包回归 | **55 / 57** | [完整结果](../../../evidence/opt020-1226d/package.tap)，无跳过，两个 MACREL-11 缺原件 |
| 安装态业务补测 | 3 / 3 和 1 / 1 | 签名应用的[编辑器与菜单](../../../evidence/opt020-1226d/signed-editor.tap)、[写锁恢复和连续重开](../../../evidence/opt020-1226d/signed-lease.tap) |
| 安装态 PDF | 两架构通过 | [ARM64](../../../evidence/opt020-1226d/signed-pdf-arm64/pdf-synthetic-result.json)、[Intel](../../../evidence/opt020-1226d/signed-pdf-x64/pdf-synthetic-result.json)分别核验 201 项资源、两页渲染、缺失与损坏拒绝、还原再渲染 |

各组有重叠，不能相加作为去重后的用例总数。主机签名 ARM64 应用进入首屏后[空闲采样](../../../evidence/opt020-1226d/host-idle.jsonl)为 5 秒 805.09、30 秒 758.81、60 秒 676.31、120 秒 676.47 MiB。该组仅辅助观察，正式指标由目标系统 VM 独立采集。

### 历史原件

MACREL-11 两次失败都发生在读取原件时，尚未执行到规定的系统拒绝判断。已复查[旧清理记录、归档与存储位置](../../../evidence/opt020-1226d/history/README.md)。保留原固定摘要、拒绝原因和前后不变性要求。新包另做两项[负向检查](../../../evidence/opt020-1226d/negative.log)，原生校验与发布工具均拒绝篡改后的应用副本以及新制未签名镜像。结果独立记录，不计入 MACREL-11。

### 图片路径

[主机首测](../../../evidence/opt020-1226d/signed-images/verify-image-paths-packaged-failure.json)在封面和场景图 7 项成功后，预览菜单复制返回失败。[随后系统状态](../../../evidence/opt020-1226d/host-lock.json)为锁屏。应用保留原有窗口权限限制，未模拟窗口焦点。补验使用[同一签名 DMG 和脚本](../../../evidence/opt020-1226d/image.yml)。图片用例在隔离目录使用合成 PNG，替换操作系统剪贴板、文件选择和保存端点，验证应用的处理和对应数据。范围不包括人工操作系统弹窗。

[补测任务](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51978229352)在 macOS Apple 芯片虚拟机上核对 DMG 与应用签名、装订、团队和 Gatekeeper，实际启动与本地 SHA-256 一致的程序。[回执](../../../evidence/opt020-1226d/image-proof.json)确认封面与场景 7 项、复制与另存 2 项、头像 2 项、粘贴 3 项全部通过，处于离线及沙箱状态，监听数 0，退出码 0。保留本地失败，无法仅凭锁屏状态断定本地失败的唯一原因。

## 共同就绪后首次完整运行

[第一次运行](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51978186751)于 16:51 启动。共同检查通过，六个来宾任务五个通过。原报告见[常规五机](../../../../release/0.2.0/verification/attempt-1/audit.json)、[原生 ARM64 与对照](../../../../release/0.2.0/verification/attempt-1/native-audit.json)、[实际工作流作业](../../../evidence/opt020-1226d/jobs-51978186751.json)。保留每个目标的全部样本。

| 首轮来宾 | 空目录就绪中位秒 | 工作集中位 MiB | 单次最高 MiB | 结论 |
| --- | ---: | ---: | ---: | --- |
| macOS Apple 芯片 | 5.586 | 728.17 | 732.89 | 通过 |
| macOS Intel | 12.206 | 717.07 | 757.38 | 首次切换主题的选中断言失败 |
| Windows Server 2022 x64 | 6.105 | 652.12 | 656.77 | 通过 |
| Windows 11 ARM 转译 | 12.453 | 828.73 | 1087.62 | 原门槛通过，耗时高于 10.158 秒 |
| Windows 11 ARM 原生 | 7.154 | 661.72 | 666.70 | 通过 |
| Ubuntu x86_64 | 7.116 | 895.90 | 900.54 | 通过 |

[Intel 失败现场](../../../../release/0.2.0/verification/attempt-1/guests/mac-x64/guest-accept.json)位于原驱动第 1339 行。已观测到页面主题类名和主进程持久化状态，下一次读取受控单选框却返回 false。这符合异步更新时序差异，但原采样没有持续跟踪该控件，不能排除其他原因。未执行到的功能不计通过。

[驱动修正](../../../evidence/opt020-1226d/driver.diff)在同一次等待内，异步读取设置之后重查根节点类名、当前对话框、目标单选框、选中唯一性、可用状态和错误反馈。仍只点击一次，保留原超时、两个 isChecked、保存再开和所有截图要求。重开额外核对完整条件，新增 themeConverged 记录。独立审核后先执行[两个新增反例](../../../evidence/opt020-1226d/theme-red.tap)，实现后[定向用例 43 项通过](../../../evidence/opt020-1226d/theme-green.tap)。

[第二次工作流](../../../evidence/opt020-1226d/recheck.yml)仅更换验收驱动、轮次标识及证据目的地。原程序和五份文件摘要保持不变，全部六台重跑。首轮结果未混入第二轮。驱动以[单独摘要](../../../evidence/opt020-1226d/driver-r2.sha256)留存，运行的安装包不含该驱动。

[原验收脚本的首个归档用例失败](../../../evidence/opt020-1226d/last-audit-test.log)是引入图片复验提交后，原测试临时目录缺少该元数据。现新增验证原有提交、图片提交和第二轮复验的完整链，区分无后续轮次的单元夹具与必须收齐两轮的最终归档。[37 项审计与归档测试](../../../evidence/opt020-1226d/audit-both-rounds.log)、[21 项原生及重验检查](../../../evidence/opt020-1226d/native-both-rounds.log)、[4 项交替样本检查](../../../evidence/opt020-1226d/crossover.tap)全部通过。它们只验证工具行为。

## 六台真实目标虚拟机

[正式工作流](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51979826934)为一次共同检查与六个来宾任务。[时间与标签](../../../evidence/opt020-1226d/jobs-51979826934.json)同[四包五机复核](../../../../release/0.2.0/verification/audit.json)、[原生 ARM64 复核](../../../../release/0.2.0/verification/native-audit.json)相互校验。使用标准托管规格，不创建本机常驻虚拟机，平台分配的核数和内存不可自定义。每台均校验安装文件摘要、实际系统和架构、普通启动、首屏、离线与沙箱、语言、图片模块延迟加载、持久化和正常退出。

| 环境 | 系统 | vCPU | 来宾内存 MiB | 截图 |
| --- | --- | ---: | ---: | --- |
| Apple 芯片 | macOS 15.8.3 | 3 | 7168.0 | [首屏](../../../../release/0.2.0/verification/guests/mac-arm64/vm-first.png) · [重开](../../../../release/0.2.0/verification/guests/mac-arm64/vm-reopen.png) |
| Intel | macOS 15.8.3 | 4 | 14336.0 | [首屏](../../../../release/0.2.0/verification/guests/mac-x64/vm-first.png) · [重开](../../../../release/0.2.0/verification/guests/mac-x64/vm-reopen.png) |
| Windows x64 | Microsoft Windows Server 2022 Datacenter | 4 | 16378.7 | [首屏](../../../../release/0.2.0/verification/guests/win-x64/vm-first.png) · [重开](../../../../release/0.2.0/verification/guests/win-x64/vm-reopen.png) |
| Ubuntu x64 | Ubuntu 22.04.5 LTS | 4 | 15988.7 | [首屏](../../../../release/0.2.0/verification/guests/linux-x64/vm-first.png) · [重开](../../../../release/0.2.0/verification/guests/linux-x64/vm-reopen.png) |
| Windows 11 ARM 转译 | Microsoft Windows 11 Enterprise | 4 | 16374.0 | [首屏](../../../../release/0.2.0/verification/guests/win11-arm/vm-first.png) · [重开](../../../../release/0.2.0/verification/guests/win11-arm/vm-reopen.png) |
| Windows 11 ARM 原生 | Microsoft Windows 11 Enterprise | 4 | 16374.0 | [首屏](../../../../release/0.2.0/verification/guests-native/win-arm64/vm-first.png) · [重开](../../../../release/0.2.0/verification/guests-native/win-arm64/vm-reopen.png) |

按独立空目录五轮完整计入，保留首轮。就绪指主题及账号控件达到约定状态，随后等待 5 秒，求和各进程工作集。内存中位 ≤960 MiB，单次 ≤1120 MiB。Linux 启动中位 <15 秒。新增 Windows ARM64 要求中位 ≤10.158 秒。x64 转译仍执行原有验收并单列相对同一参考值的差距。

| 环境 | 启动中位秒 | 内存中位 MiB | 最大 MiB |
| --- | ---: | ---: | ---: |
| [Apple 芯片](../../../../release/0.2.0/verification/guests/mac-arm64/guest-accept.json) | 3.626 | 732.36 | 736.56 |
| [Intel](../../../../release/0.2.0/verification/guests/mac-x64/guest-accept.json) | 14.839 | 701.57 | 733.02 |
| [Windows x64](../../../../release/0.2.0/verification/guests/win-x64/guest-accept.json) | 5.603 | 631.43 | 645.86 |
| [Ubuntu x64](../../../../release/0.2.0/verification/guests/linux-x64/guest-accept.json) | 5.219 | 863.82 | 882.59 |
| [Windows 11 ARM 转译](../../../../release/0.2.0/verification/guests/win11-arm/guest-accept.json) | 15.942 | 777.39 | 988.80 |
| [Windows 11 ARM 原生](../../../../release/0.2.0/verification/guests-native/win-arm64/guest-accept.json) | 7.556 | 660.44 | 668.43 |

| 环境 | 五次就绪秒 | 五次工作集 MiB |
| --- | --- | --- |
| Apple 芯片 | 4.348、3.377、3.965、3.626、3.554 | 727.19、734.42、732.36、731.47、736.56 |
| Intel | 23.014、22.077、14.089、14.839、13.147 | 733.02、724.96、694.78、684.75、701.57 |
| Windows x64 | 7.121、5.603、5.314、5.696、5.561 | 645.86、631.43、633.83、630.21、630.66 |
| Ubuntu x64 | 5.235、5.154、5.509、5.219、5.151 | 863.82、862.23、882.59、862.54、878.14 |
| Windows 11 ARM 转译 | 17.929、15.640、16.100、15.942、15.664 | 988.80、776.91、777.39、775.07、789.58 |
| Windows 11 ARM 原生 | 7.739、7.556、7.441、7.354、7.623 | 660.44、658.62、666.25、656.85、668.43 |

### macOS 同机配对

两个架构均与原基线同机逐对采样。每对按新包减基线计算差值，若差值中位同时超过基线中位的 2% 和 16 MiB 则失败。

| 架构 | 五次旧包 MiB | 旧包中位 MiB | 差值中位 MiB | 差值占比 |
| --- | --- | ---: | ---: | ---: |
| Apple 芯片 | 752.09、1036.62、1061.67、1037.91、1138.00 | 1037.91 | -306.44 | -29.52% |
| Intel | 994.05、1014.09、1113.40、1090.80、1013.57 | 1014.09 | -312.00 | -30.77% |

### Windows 11 ARM 同机交替

在正式五轮之后追加同一 VM 的[交替启动和旧数据互通](../../../../release/0.2.0/verification/guests-native/win-arm64/crossover.json)。复制已验证的 ARM64 安装树并比对，安装同批 x64 后交替启动。

| 架构 | 五次就绪秒 | 中位秒 | 首轮秒 | 内存中位 MiB | 最大 MiB |
| --- | --- | ---: | ---: | ---: | ---: |
| x64 | 22.138、15.854、15.839、14.969、14.579 | 15.839 | 22.138 | 808.11 | 981.12 |
| arm64 | 6.651、6.701、6.643、6.802、6.171 | 6.651 | 6.651 | 682.39 | 683.75 |

x64 写入、ARM64 读取并追加、x64 再读共三次真实启动与正常退出，校验同一目录和此前写入的中文模板。互通测试范围为同批 0.2.0 两种架构。

### 首次实际操作和重开

以下为另外一组真实持久化测试，每个环境一次。写入耗时包括初始化进程结束后的重连，峰值来自定时采样。重开数据来自已写入的目录，工作集采样时刻与五轮空目录口径不同。

| 环境 | 写入秒 | 写入采样峰值 MiB | 重开秒 | 重开就绪 MiB |
| --- | ---: | ---: | ---: | ---: |
| Apple 芯片 | 0.594 | 1163.03 | 1.930 | 989.36 |
| Intel | 1.555 | 965.54 | 5.709 | 906.46 |
| Windows x64 | 0.584 | 804.34 | 2.206 | 787.34 |
| Ubuntu x64 | 0.629 | 1077.65 | 4.084 | 915.50 |
| Windows 11 ARM 转译 | 2.070 | 970.96 | 6.432 | 992.86 |
| Windows 11 ARM 原生 | 0.765 | 895.50 | 2.770 | 837.33 |

首轮与重验的 Windows ARM64 原生启动中位都低于 10.158 秒。x64 在 Windows 11 ARM 上依旧较慢，原生版本应作为 ARM 机器的安装选择。首次写入实测 Apple 芯片样本达到 1,163.03 MiB，超过仅适用于五次空目录启动后采样的单次上限数值。不能声称所有业务操作或长期运行均低于 1,120 MiB。Intel 首两次就绪为 23.014 和 22.077 秒，不能据整体中位数推断所有首启均小于 15 秒。

本轮执行的两次 VM 验收均在相同安装包组装完毕后开始，第一轮失败未覆盖。第二轮七项任务全部成功，六份来宾报告均含完整的主题确认。审计对归档中的提交链、启动器摘要、每个来宾的安装文件、进程指标、截图、每轮起止时间和退出状态分别查验。复核命令为 [check-final.zsh](../../../evidence/opt020-1226d/check-final.zsh)，从项目根目录运行。Git 溯源使用本轮独立工作仓库，临时仓库过期时可先由 [本地归档](../../../../.tools/opt020-1226d/branches.bundle) 恢复成脚本使用的独立裸仓库。

## 最终复核和临时分支

加入两条主题反例之后，从冻结编译目录复制到新的隔离位置，先核对原输入，再仅替换验收驱动与测试。两组[类型检查](../../../evidence/opt020-1226d/reg2/types.exit)与 [648 个文件](../../../evidence/opt020-1226d/reg2/core.files)的[全量回归 7,159 / 7,159](../../../evidence/opt020-1226d/reg2/core.tap)通过。失败、取消、跳过、待办均为零。新增测试不影响业务代码及成品字节。浏览器、原生 Electron、打包回归和独立签名应用功能结果如前。发布阻断仍为 MACREL-11 两项。

[20 个临时头](../../../evidence/opt020-1226d/archive-refs.json)包括构建、预检、4 份构建输出和两轮各 7 份证据。原生 ARM64 初版安装器有缺陷，仅做诊断保全。[本地 Git 归档摘要](../../../evidence/opt020-1226d/bundle.sha256)与[空仓库恢复清单](../../../evidence/opt020-1226d/restore-bundle.txt)已核对，独立恢复仓库通过完整性检查。按确切提交回收了[本轮全部临时分支](../../../evidence/opt020-1226d/close-result.log)。远程 master 与标签[前](../../../evidence/opt020-1226d/remote-stable.before)[后](../../../evidence/opt020-1226d/remote-stable.after)逐字节相同。托管平台可能继续保留运行日志、对象和附件。
