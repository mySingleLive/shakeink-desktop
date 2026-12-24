# 0.2.0 验证记录

[本次免费标准虚拟机运行](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51210669631)使用提交 `55489f8058afb1209a91f38b4a5376c9fb39c588`。下表时间为 2026-12-23 UTC。来宾资源来自实测，标准机规格固定，不在本机分配虚拟机 CPU、内存或磁盘。没有在其他系统上切换外观代验。

| 目标 | 实际环境和时间 | 实际动作 | 状态 |
| --- | --- | --- | --- |
| Windows x64 | Windows Server 2025 Datacenter 10.0.26100，4 vCPU、约 16 GiB，00:46:29–00:46:46 | [构建](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51210669631/job/158176230359)后在[新 VM](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51210669631/job/158178682065)静默安装，启动安装后的 exe | 通过，未验 Windows 10/11 |
| Linux x64 | Ubuntu 22.04.5 LTS，内核 6.8.0-1077-azure，4 vCPU、约 15.6 GiB，00:45:19–00:45:36 | [构建](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51210669631/job/158176230578)后在[新 VM](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51210669631/job/158178030381)安装 libfuse2、GTK、中文字体等，Xvfb 下直接执行 AppImage | 通过，仅限该发行版与显示环境 |
| macOS arm64 | 本机 macOS 27.0.1 | Node 24 原生生产编译 | 首轮未触发 Mac VM |
| macOS x64 | 本机 Rosetta x64 进程 | 独立生产编译，运行库实测为 x64 | 首轮未触发 Intel VM |

## 原四平台验收时的交付文件

Linux 后续修复版本的校验值和实测记录见[修复与复验报告](10-linux-startup-results.md)。

| 文件 | 字节 | 安装文件 SHA-256 |
| --- | ---: | --- |
| `ShakeInk-0.2.0-win-x64.exe` | 206358162 | `a057b7be7d185afa324977594fb978233f576df7dc6cd47030b7a481d370a535` |
| `ShakeInk-0.2.0-linux-x86_64.AppImage` | 260107955 | `a0e0405f9fd216276be3d1e7b8f1747a64023552960eb1c8b5df3bb2f7d3bd9e` |
| `ShakeInk-0.2.0-mac-arm64.dmg` | 241824432 | `11e6be12db8b89021bf7f0788a3a24c66ffdd46b66f6d9aebba338d43ce2a749` |
| `ShakeInk-0.2.0-mac-x64.dmg` | 251101323 | `d08261ed1664e1c0af37cc7370a34e5521d4907f0da4a780a27c89011056edca` |

进入 `release/0.2.0` 执行 `shasum -a 256 -c SHA256SUMS.txt`，四项均为 OK。NSIS 安装引导可识别为 PE32，实际安装后的应用进程为 x64。当前 Windows 配置未使用 Authenticode。

## 首轮 Windows 和 Linux 运行

本地先核对 GitHub 返回的外层 ZIP 摘要，再对照来宾证据内的 artifact.json、vm-smoke.json、源码提交与包摘要。

两端各完成三次启动。第一次无调试参数打开正式程序并正常关闭。后两次检查应用路径、isPackaged、0.2.0、沙箱开启、窗口可见、无模型无作品、主题从宣纸切换为玄墨并重开保留，退出码均为 0。两次检查均无记录到的页面异常、崩溃、HTTP 请求或采样时正在监听的 Node TCP 服务。Playwright 接管后将渲染上下文设为离线，未断开整台 VM 网络。未外推至全离线冷启动、其他 Linux 发行版、物理桌面或全部业务功能。

本地证据在 `release/0.2.0/51210669631/evidence-win-x64/` 和 `evidence-linux-x64/` 下，含系统信息、文件清单、vm-smoke.json、vm-first.png 和 vm-reopen.png。已逐张查看重开截图，均呈现真实工作台和玄墨主题引导。独立审阅确认两套证据支持上述限定结论。

## Mac 发布预检

初次预检时找到项目预期团队的唯一有效 Developer ID Application 签名身份，Gatekeeper 开启。Apple notarytool history 返回 HTTP 403 并提示必需的团队协议缺失或过期。未生成临时替代包。账户恢复后先核实对应团队[协议与公证权限](https://developer.apple.com/help/account/access/resolving-access-issues/)，再执行签名机预检。

## 账户恢复后复检与回归

2026-12-23 09:16（北京时间）复检同一团队正式入口。Apple 服务继续返回 HTTP 403，响应指向团队协议，未报告网络、账户锁定或密码错误。两架构对应的生产源码、打包配置及 lock 均与上述构建提交相符。预检未通过，未提交新公证请求。

同日开发者账户页确认原许可协议已更新。用户接受后，预期团队的《Apple Developer Program License Agreement》显示已于 2026 年 12 月 23 日接受。公证接口短时间内仍报 403，09:26:54（北京时间）正式入口通过签名团队、Gatekeeper 和 Apple 公证历史读取检查。此次检查只表明服务权限恢复。两套应用分别通过打包后的 653 项项目资源检查及 PGlite 关闭检查。

两份应用均通过 codesign 深度严格校验。主程序分别为 arm64 与 x86_64，均为单架构，团队 738DY63GV2，启用 Hardened Runtime。安全时间戳为北京时间 09:40:08、09:41:03。Apple 公证历史中 01:40:32 和 01:41:31 UTC 的两次应用提交均已 Accepted，两架构均输出 signed-app-verified。

## Mac 最终文件复验

两个应用各核对 25 个签名对象、16 个 Mach-O 和 653 项项目资源。镜像独立签名时间为北京时间 10:02:33、10:02:49。Apple 接受了 02:02:42、02:02:52 UTC 送审的两个 DMG。装订后经 hdiutil、codesign、stapler 和 Gatekeeper 复核，实际挂载检查内层应用，重新计算 SHA-256、SHA-512 及 blockmap，再以独立进程运行 `node scripts/verify-macos-release.mjs <发行目录> --team-id 738DY63GV2`，两份均返回 macos-release-reverified。复制后复核了两份完整清单和四包校验表。

本地保留 [Apple 芯片版清单](../../../release/0.2.0/apple/mac-arm64/release.json)和 [Intel 版清单](../../../release/0.2.0/apple/mac-x64/release.json)，分别在 02:11:14、02:11:43 UTC 生成。传输提交 `e3c7e635a661432ddf3907e744416cad550d5492` 只改验收脚本、测试、工作流和传输分片。已从提交中读回分片并与本地 DMG 逐字节比较，两份完全一致。

## 项目回归

| 检查 | 观察结果 |
| --- | --- |
| 生产编译 | arm64 原生与 x64 隔离工程均成功。Intel 运行库预检为 x64、Electron 44.6.0、Sharp 0.34.5、libvips 8.17.3 |
| 类型与发布定向回归 | typecheck 和 typecheck:foundation 均通过，发布 VM、包装配置和版本用例合计 22/22 |
| npm run test:package | 首轮 39/51，补齐 PDF 资源样本并在沙箱外运行系统工具后 42/51。用本次签名后的 arm64 应用和 ditto 制作的测试专用 ZIP 再跑 48/51。实际资源、归档 CRC、截断拒绝、依赖与数据库跨进程重开均通过。剩余 MACREL-11 两项缺少固定的旧版损坏应用和未签名 DMG，NI-PDF15 未提供专用隔离安装样本。测试 ZIP 不作交付 |
| 核心单元和集成 | 全量 6867/6886，19 项失败。涉及沙箱回环监听和 codesign 的文件在沙箱外分别复验 21/21 和 18/18。补齐依赖裁剪样本的第六入口与 PDF 元数据后，该文件复验 7/7，覆盖首轮 4 个失败。仍有标题栏、原生提示、维护窗口、目录重定位、路径和拖入文件等失败。未将定向复验折算成全量通过 |
| 本地 Electron | 9/11 通过。E-03 和 E-04 各 300 秒超时取消，未计通过 |
| 浏览器 | 全量 2037/2128，91 项失败。匹配的 Chromium 定向复测首批 32/38、消息交互 38/38、窄屏 1/1、重定位 1/2、侧栏 0/2。关于页、标题栏、命令清单、重定位、侧栏仍有失败。另有 18 个工作租约测试的 esbuild 夹具无法处理 CSS，隔离诊断还发现模拟模块缺少导出，未计作功能通过 |

日志位于本地 `docs/evidence/release-020/`。以上回归均独立于最终程序包的目标虚拟机验收。

## 四包齐备后的独立虚拟机验收

[首批最终验收](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51227662365)的传输提交为 `e3c7e635a661432ddf3907e744416cad550d5492`。[补充验收](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51229501088)的传输提交为 `b4e2d8aee6bd399cae88d92629e193a2b9a89c2d`。二者生产源码均为 `55489f8058afb1209a91f38b4a5376c9fb39c588`。下表时间为 2026-12-23 UTC，均晚于本机两份 DMG 的独立复验。

| 目标 | 新虚拟机和资源 | 运行时间 | 结果与重开截图 |
| --- | --- | --- | --- |
| [Windows](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51227662365/job/158233326241) | Windows Server 2025 Datacenter 10.0.26100 x64，4 vCPU，约 16 GiB | 02:26:07–02:26:28 | [NSIS 实装，三次启动通过](../../../release/0.2.0/51227662365/evidence-win-x64/vm-reopen.png) |
| [Linux](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51227662365/job/158233329046) | Ubuntu 22.04.5 x64、Xvfb，4 vCPU，约 15.6 GiB | 02:25:21–02:25:41 | [AppImage 直接运行，三次启动通过](../../../release/0.2.0/51227662365/evidence-linux-x64/vm-reopen.png) |
| [Intel Mac](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51227662365/job/158233635035) | macOS 15.8.3 (24H241)，GenuineIntel x86_64，4 vCPU，14 GiB | 02:27:12–02:28:34 | [DMG 挂载复制，三次启动通过](../../../release/0.2.0/51227662365/evidence-mac-x64/vm-reopen.png) |
| [Apple 芯片 Mac](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51229501088/job/158242191310) | macOS 26.7.3 (25G342)，arm64，3 vCPU，7 GiB | 02:42:21–02:43:10 | [DMG 挂载复制，三次启动通过](../../../release/0.2.0/51229501088/evidence-mac-arm64/vm-reopen.png) |
| [Apple 芯片 Mac 复验](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51230372558/job/158242307951) | macOS 26.7.3 (25G342)，arm64，3 vCPU，7 GiB | 02:42:22–02:43:04 | [同一份 DMG，三次启动通过](../../../release/0.2.0/51230372558/evidence-mac-arm64/vm-reopen.png) |

首批最终验收的 macos-15 arm64 任务因 GitHub 容量不足取消，整次工作流显示失败。该任务没有执行验收。表中的 Apple 芯片结果来自两次 macos-26 独立运行。复验提交为 `48258b379081fc048b3b0bbd817a9f4f6844a67e`。三次调度仅使用同一个生产版本和同一份最终 arm64 DMG。

两个 Mac 架构均先核对原生硬件、镜像的 Developer ID 签名、票据及 Gatekeeper。只读挂载镜像、复制应用、卸载后复查应用签名、票据、系统信任和 Mach-O，再执行应用。Intel 报告 GenuineIntel、x86_64，翻译键查询成功但键不存在。Apple 芯片两台均报告 hw.optional.arm64=1 和 sysctl.proc_translated=0。主进程分别报告 x64 与 arm64。

五台来宾共 15 次实际启动。普通启动无调试参数，有隔离数据标记和可见窗口，正常退出。每台另两次自动化启动核对实际安装路径、0.2.0 版本、沙箱、空作品和无模型状态，主题从宣纸切换到玄墨后重开保留。15 次退出码均为 0。已查看五张重开截图。十次交互观测均无页面异常、崩溃或 HTTP 请求，采样时无 Node TCP 服务监听。自动化接管后仅渲染上下文设为离线，不代表来宾整机断网冷启动。

已逐份核对下载证据的 GitHub ZIP 摘要、PNG 完整性、应用启动记录、平台、构建及验收提交、运行编号、时间顺序和最终安装包字节。[第一次四平台核对](../../../release/0.2.0/51229501088/acceptance.json)及[第二次四平台核对](../../../release/0.2.0/51230372558/acceptance.json)均为 passed=true。两份核对报告共用 Windows、Linux 和 Intel 的同一批证据。未计入早期诊断启动，未覆盖 Windows 10/11、其他 Linux 发行版或全部业务场景。
