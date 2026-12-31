# 0.2.0 新批次验证记录

本轮只认源码 `9a3ffe05c915190204f893b2a4a7206a97df4eac`、本次构建和验收提交。时间使用 UTC。对照[本轮用例](03-tests.md)。外层归档摘要由 GitHub Actions 提供，本机将分段下载的每份 ZIP 重新计算 SHA-256，检查完整 CRC、文件表及内层清单，拒绝上轮任何同名旧文件。

## Windows 与 Linux 构建文件

[生产运行 51631953148](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51631953148) 两项成功。两个归档都仅含单份安装包和 artifact.json。针对 Windows 检查 PE 与 NSIS 标记，针对 Linux 检查 ELF x86-64 和 AppImage Type 2。明细见 [GitHub 生产元数据](../../../evidence/rebuild-20261225/producer.json)。

| 目标 | 安装文件字节 | ZIP SHA-256 | 安装文件 SHA-256 |
| --- | ---: | --- | --- |
| Windows x64 | 206371333 | `cb4370df3bdc8fafcfacf905cf9b2cd5aa39458aae4ca16c2ee02c129ea7253b` | `3baeac09a9f44a53af09dc34852c898a326856a5bd1fd183a6da376949a972fb` |
| Linux x86_64 | 260120332 | `290fdf0d18f83b7ae10591b11971e7eb83ec18d8b6236780ee3715a2edccbf20` | `8630a18fa5715f3f1d759368e2c2398ada0c3b1d2391339207aa4be303224c2a` |

## 反例与回归口径

- 旧编排因硬编码历史运行被拒。缺少四包就绪清单时，验收生成器中止。两份非 Mac 安装包已到位、Mac 还在公证时，再次核对流程，确认没有生成就绪记录或触发虚拟机验收。
- 单独运行旧有发布流程定向测试 17/17。两次独立 code review 分别覆盖本次生产与验收编排。产品回归在独立克隆内运行，使用本轮生产源码及锁定版本。类型检查 typecheck:foundation 通过，typecheck 报告 [diagram-selection-ai-ui-e2e.test.ts 第 160 行](../../../../tests/electron/diagram-selection-ai-ui-e2e.test.ts#L160) TS2339，选择器返回 Element，访问 title 缺少类型约束。
- [Electron 回归](../../../evidence/rebuild-20261225/electron.log) 13 项通过 11 项。E-03 与 E-04 各在 300 秒超时，Node 将它们计为 cancelled。其余用例含图表 AI 工具栏请求、无模型验证、启动、消息和目录恢复等。未执行真实付费模型请求。
- [打包用例](../../../evidence/rebuild-20261225/package.log) 51 项中通过 49 项。使用本轮已签名装订的 arm64 应用和 ditto 创建的临时 ZIP，实测应用文件与许可、ZIP CRC、损坏归档拒绝、Sharp、PGlite 跨进程提交及重开。NI-PDF15 由独立可丢弃的测试安装副本通过，离线检查 201 个资源、3 次渲染和 3 组资源破坏测试。临时 ZIP 和资源测试副本不作为交付物。两项 MACREL-11 要求锁定哈希的历史损坏应用和未签名 0.1.0-alpha DMG，清理前已不存在，报告 ENOENT，未伪造替代样本。
- 全量执行中，Node 在合成导入审计用例内发生 V8 SIGTRAP。[该文件独立复跑](../../../evidence/rebuild-20261225/lotm-retry.log) 25/25。浏览器套件有三个文件默认从 Windows 绝对路径启动 Chrome。在 macOS 使用测试预留的 SHAKEINK_TEST_CHROMIUM 指向匹配的 Chromium 后，[定向复跑](../../../evidence/rebuild-20261225/chromium-retry.log) 31/31。两次定向结果均不折算进首轮全量通过数。
- [单元与集成](../../../evidence/rebuild-20261225/core.log) 使用 Node 24.18.0、并发 3，共 7,027 项，7,016 通过、11 失败，无取消或跳过。与[上轮日志](../../../evidence/release-020/linux-net-core.tap)提取的失败名称做集合交集，10 项同名，涉及 DRAG-01、RPM-12、M71-02/10、WCO-F03、W71-01/02/03、RL100-08/09。其余 1 项为上述导入审计进程。名称交集不证明根因相同，不表示这些失败已解决。
- [核心串行复核](../../../evidence/rebuild-20261225/core-targeted.log)重现 10 项失败，包括测试未定义 testFailureHooks 和 createLoadRecovery、路径参数为空、标题栏结构与消息框断言差异。
- [浏览器回归](../../../evidence/rebuild-20261225/browser.log) 2,299 项，2,239 通过、60 失败。按最初失败名称和 [Chromium](../../../evidence/rebuild-20261225/chromium-retry.log)、[其余浏览器定向](../../../evidence/rebuild-20261225/browser-exact.log)、[工作租约审核](../../../evidence/rebuild-20261225/lease-4.log) 对齐，覆盖原 60 项，复测 32 项通过，28 项未通过。复测通过的有 31 项浏览器路径问题及 686-1 planning。18 项工作租约测试因 esbuild 夹具不能处理导入的 CSS 而中止，其余 10 项涉及关于页、拖动区、命令目录预期 420 与实际 431、窄面板、重定位和侧栏。窄面板 E-WU90 一次复测通过、再次复测点击超时，按最后一次保留失败。首次扩大筛选时一个零匹配侧栏子进程未退出，已结束该子进程，按实际用例重新执行。所有原始总数和复测后仍失败的用例名见[回归明细](regression.json)。

## Mac 原生签名与公证

签名团队为 `738DY63GV2`，Developer ID Application。应用签名含可信时间戳和 runtime 标志，两应用目录权限为 0755，lipo 读取分别为 arm64、x86_64。团队、公证和 Gatekeeper 均经打包入口和独立进程复验。[四次公证记录](../../../evidence/rebuild-20261225/apple.json)按提交时间对应本轮两个应用和两张最终镜像，均为 Accepted。下表为 UTC，签名时间由本机北京时间换算。

| 目标 | 应用签名 | 应用提交 | DMG 提交 | 独立复验完成 |
| --- | --- | --- | --- | --- |
| Apple 芯片 | 17:26:19 | 17:26:51 | 17:35:32 | [17:44:20](../../../evidence/rebuild-20261225/sign-arm64.log) |
| Intel | 17:29:38 | 17:30:41 | 17:39:45 | [17:49:40](../../../evidence/rebuild-20261225/sign-x64.log) |

| 格式 | 最终字节数 | 装订后 SHA-256 |
| --- | ---: | --- |
| [arm64 清单](../../../../release/0.2.0/apple/mac-arm64/release.json) | 241848900 | `c4296f41893b4dd207878ff5e4a2cb446370cd87cd911a23ad53db539d4234db` |
| [x64 清单](../../../../release/0.2.0/apple/mac-x64/release.json) | 251122675 | `5f13a74f0304c430a24bac01a18ed1ce2b895f652315953d09e4d977637ff922` |

安装文件和各自 blockmap 以最终装订字节重新生成校验值。2026-12-24 17:49:48.912 UTC，四包核对通过并写入[共同就绪记录](../../../evidence/rebuild-20261225/ready.json)。最终验收以此为起点。

## 虚拟机实测

四类目标均有完整的验收记录。下表按实际运行的系统列出 6 台通过的 GitHub 标准托管虚拟机，均在 2026-12-24 17:49:48.912 UTC 四份交付文件共同就绪后启动。时间范围是脚本开始至三次启动结束，精确到秒。内存按系统报告的字节数换算为 GiB。点击系统名查看该次任务，证据列为本地副本。

| 目标虚拟机 | vCPU / GiB | UTC | 证据 |
| --- | ---: | --- | --- |
| [macOS 15.8.3 arm64](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51640724137/job/159622451997) | 3 / 7.0 | 18:18:45–18:19:11 | [系统](../../../../release/0.2.0/verification/mac-arm64/os.txt) · [运行](../../../../release/0.2.0/verification/mac-arm64/vm-smoke.json) · [初次](../../../../release/0.2.0/verification/mac-arm64/vm-first.png) · [重开](../../../../release/0.2.0/verification/mac-arm64/vm-reopen.png) |
| [macOS 27.0.1 arm64](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51641753321/job/159625892480) | 3 / 7.0 | 18:20:42–18:21:40 | [系统](../../../../release/0.2.0/verification/mac-arm64-51641753321/os.txt) · [运行](../../../../release/0.2.0/verification/mac-arm64-51641753321/vm-smoke.json) · [初次](../../../../release/0.2.0/verification/mac-arm64-51641753321/vm-first.png) · [重开](../../../../release/0.2.0/verification/mac-arm64-51641753321/vm-reopen.png) |
| [macOS 15.8.3 Intel](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51639590473/job/159618697098) | 4 / 14.0 | 18:03:19–18:04:56 | [系统](../../../../release/0.2.0/verification/mac-x64/os.txt) · [运行](../../../../release/0.2.0/verification/mac-x64/vm-smoke.json) · [初次](../../../../release/0.2.0/verification/mac-x64/vm-first.png) · [重开](../../../../release/0.2.0/verification/mac-x64/vm-reopen.png) |
| [Windows Server 2022 x64](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51640724137/job/159622451715) | 4 / 16.0 | 18:09:17–18:09:41 | [系统](../../../../release/0.2.0/verification/win-x64/os.json) · [运行](../../../../release/0.2.0/verification/win-x64/vm-smoke.json) · [初次](../../../../release/0.2.0/verification/win-x64/vm-first.png) · [重开](../../../../release/0.2.0/verification/win-x64/vm-reopen.png) |
| [Windows Server 2025 x64](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51639590473/job/159628933409) | 4 / 16.0 | 18:21:18–18:21:32 | [系统](../../../../release/0.2.0/verification/win-x64-51639590473/os.json) · [运行](../../../../release/0.2.0/verification/win-x64-51639590473/vm-smoke.json) · [初次](../../../../release/0.2.0/verification/win-x64-51639590473/vm-first.png) · [重开](../../../../release/0.2.0/verification/win-x64-51639590473/vm-reopen.png) |
| [Ubuntu 22.04.5 x86_64](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51639590473/job/159618696761) | 4 / 15.6 | 18:01:25–18:01:38 | [系统](../../../../release/0.2.0/verification/linux-x64/os.txt) · [运行](../../../../release/0.2.0/verification/linux-x64/vm-smoke.json) · [初次](../../../../release/0.2.0/verification/linux-x64/vm-first.png) · [重开](../../../../release/0.2.0/verification/linux-x64/vm-reopen.png) |

### 实际操作和检查范围

- Mac 核对硬件及系统记录。两台 Apple 芯片机器的机器类型为 arm64，hw.optional.arm64 为 1，sysctl.proc_translated 为 0。Intel 机器为 GenuineIntel、x86_64，翻译字段不存在。三台均验证同团队的 Developer ID Application、票据和 Gatekeeper，先检查镜像，再只读挂载、复制、卸载，检查内层应用及可执行架构，最后打开应用。
- Windows 运行交付的 NSIS EXE，在全新目录静默安装，安装退出码为 0，再打开安装目录中的玄印写作.exe。未配置 Windows Authenticode 签名。没有评估下载信誉、交互式安装向导或 Windows 10/11。
- Ubuntu 在普通用户会话下使用 libfuse2、Xvfb 和 Openbox 直接运行可执行 AppImage。检查用户命名空间、AppImage 及挂载路径，启用 Chromium 沙箱。Linux 覆盖限于这一发行版与图形环境。
- 每次通过均含无命令行参数的普通启动、自动化首次启动和重开。普通启动观察实际窗口、隔离目录标记并正常关闭。自动化另开空目录，检查 packaged、可执行路径、0.2.0、平台、架构、可见窗口、沙箱状态、无 Node TCP 监听，核对 shakeink 协议工作台、零模型、零作品，宣纸切换至玄墨并在重开后保持。6 台共 18 次启动均正常退出，退出码 0。Playwright 接管后将渲染器置于离线，观测到的 HTTP 请求、页面异常和崩溃均为 0。虚拟机未整体断网，未验证整机断网冷启动。
- 对照 [完整验收索引](../../../../release/0.2.0/verification/acceptance.json) 核对 6 份成功的外层 ZIP 及运行身份、各端文件长度和哈希、开始时间、实际资源、进程状态、主题和退出码。解码检查 12 张 PNG 尺寸和像素变化，逐张确认工作台与中文主题选项可见，玄墨已选中，重开保留。查看[对照图](../../../../release/0.2.0/verification/comparison.png)，从上到下依次为 Ubuntu、两种 Apple 芯片系统、Intel、两种 Windows，左为切换后，右为重开。
- 使用固定规格的标准托管机器，未选付费大规格，未在本机分配虚拟机内存或 CPU。表中为实际配置，不能据此推断应用所需最小内存。

### 未通过的尝试

1. [macOS 26 ARM](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51639590473/job/159618696342) 排队约 15 分钟后取消。[GitHub 批注](../../../../release/0.2.0/verification/159618696342-annotations.json)确认托管容量不足，未分配机器。该系统未执行。采用上表两次原生 ARM 成功结果。
2. [Windows Server 2025 首次任务](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51639590473/job/159618696945)已安装并正常打开、退出。[部分记录](../../../../release/0.2.0/verification/incomplete/win-2025-attempt1/vm-smoke.json)显示自动化打开了工作台，18:02:05 在 first-theme 阶段记录失败，没有生成完整截图，随后作业达到 [18 分钟上限](../../../../release/0.2.0/verification/159618696945-annotations.json)。具体根因未确定。同一任务仅重跑 Windows，原包原脚本在 2025 的第二次运行通过，Server 2022 独立通过。初次失败仍保留。
3. 原验收运行含取消作业，不能把整条 Actions 流水线标为绿色。按来宾逐项取证，以[原始四项](../../../../release/0.2.0/verification/guests-initial.json)、[双平台补验](../../../../release/0.2.0/verification/additional-guests.json)、[macOS 27](../../../../release/0.2.0/verification/mac27-guests.json)和 [Windows 复验](../../../../release/0.2.0/verification/win-retry.json)区分运行号、尝试和归档。重跑时平台复制的其他任务状态未重复计数。

### 验收结论

T01 至 T08 的四类目标要求已满足。T09 已执行，业务和测试工程回归仍有未通过项。四份安装文件的交付摘要见 [SHA256SUMS.txt](../../../../release/0.2.0/SHA256SUMS.txt)，在交付目录执行 `shasum -a 256 -c SHA256SUMS.txt` 逐项验证。两份 Mac 的复验清单和 blockmap 保留在 apple 子目录。

最终重新运行校验命令，根目录四项和两个 apple 子目录的镜像与 blockmap 四项均为 OK。独立审核复核了 6 台机器、30 个证据文件的哈希、时间顺序和首次失败披露，未发现偏差。远端分支只读复核见[最终提交](../../../evidence/rebuild-20261225/remote-heads.txt)。
