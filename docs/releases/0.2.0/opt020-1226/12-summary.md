# 玄印写作 0.2.0 第四轮重打包报告

**候选包已生成。发布仍受阻。** 两套 macOS、Windows x64 和 ARM64、Linux x86_64 共五份文件已完成[同批六台虚拟机复验](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51979826934)。打包回归 55/57，MACREL-11 仍缺两份历史原件。没有发布 GitHub Release。

[调研](07-windows-arm-research.md) · [计划](08-windows-arm-plan.md) · [测试设计](09-windows-arm-tests.md) · [实施](10-windows-arm-implementation.md) · [验证与原始数据](11-verification.md) · [校验和](../../../../release/0.2.0/SHA256SUMS.txt)

## 候选安装文件

| 安装文件 | 包体 MiB | 空目录启动中位秒 | 启动工作集中位 / 最大 MiB |
| --- | ---: | ---: | ---: |
| [macOS Apple 芯片](../../../../release/0.2.0/ShakeInk-0.2.0-mac-arm64.dmg) | 192.10 | 3.626 | 732.36 / 736.56 |
| [macOS Intel](../../../../release/0.2.0/ShakeInk-0.2.0-mac-x64.dmg) | 200.96 | 14.839 | 701.57 / 733.02 |
| [Windows x64](../../../../release/0.2.0/ShakeInk-0.2.0-win-x64.exe) | 170.28 | 5.603 | 631.43 / 645.86 |
| [Windows 11 ARM64 原生](../../../../release/0.2.0/ShakeInk-0.2.0-win-arm64.exe) | 171.86 | 7.556 | 660.44 / 668.43 |
| [Linux x86_64](../../../../release/0.2.0/ShakeInk-0.2.0-linux-x86_64.AppImage) | 166.32 | 5.219 | 863.82 / 882.59 |

各环境新建五个隔离数据目录。首屏主题和账号控件就绪后 5 秒对全部应用进程工作集求和，保留首轮和最大值。四类平台所有包体、工作集中位 960 MiB、单次 1,120 MiB 和适用的配对门槛均通过。托管机器采用标准规格，具体 vCPU 与内存在[验证表](11-verification.md)。macOS 两架构为 15.8.3，Windows x64 为 Server 2022，ARM64 为 Windows 11 Enterprise，Linux 为 Ubuntu 22.04.5 LTS 桌面环境。未据此判定其他发行版或长期工作负载的表现。

## 修复与尚存代价

- 两架构应用及 DMG 已使用 Developer ID Application 签名、公证、装订和复验。[四份 Apple 记录](../../../../release/0.2.0/verification/apple.json)均获接受。Mac 同机逐对计算的工作集差值中位分别为 −306.44 和 −312.00 MiB。Apple 芯片版额外首次写入采样峰值为 1,163.03 MiB。Intel 前两次启动分别为 23.014 和 22.077 秒。
- 分段测量表明 Windows 11 ARM 转译下的数据库打开和迁移耗时明显。新增独立原生安装包，保留原迁移、初始化及业务路径。修复 ARM64 默认压缩过滤器导致的静默漏装，安装后按路径、长度和 SHA-256 核对 4,017 项，见[原生验收](../../../../release/0.2.0/verification/native-audit.json)。Windows 两包均沿用未签名 NSIS 方案。
- ARM 电脑应安装原生版本。原生五次中位 7.556 秒，低于 10.158 秒目标。保留原 x64 转译兼容检查，结果为 15.942 秒、777.39 / 988.80 MiB，仍高于原启动时间参考值。在同一台机器另做[五轮交替对照](../../../../release/0.2.0/verification/guests-native/win-arm64/crossover.json)，原生中位 6.651 秒，相比转译 15.839 秒缩短 58.0%。x64 写入、ARM64 读取并追加、x64 再读均成功。
- Linux 保留 XZ 压缩、1 MiB 数据块及沙箱，使用运行时预读。原 AppImage 就绪中位约 65.66 秒，本轮两次整批验证为 7.116 和 5.219 秒，低于 15 秒上限。跨机器观察存在负载差异。
- 首轮 Intel Mac 在主题单选框断言失败。复验要求主进程状态、页面类名和可用、唯一选中的控件同时一致，重开后再次确认。未换包、未增大超时、未跳过样本。锁屏主机的图片复制失败记录保留，活动桌面使用相同签名包通过全部 14 项图片检查。剪贴板和系统文件对话框端点按原用例隔离。

## 发布阻断

[打包测试](../../../evidence/opt020-1226d/package.tap)执行 57 项，55 项通过，无跳过。上轮缺签名输入导致的 6 项已恢复。仅以下两项在读取历史文件时失败。

1. 2026 年 10 月 16 日的完整受损应用 `release/mac-arm64/玄印写作.app`。需要主程序及 Info.plist 同时匹配，再验证原生签名资源缺失的具体错误。
2. 同期 `release/ShakeInk-0.1.0-alpha-mac-arm64.dmg`，346,533,718 字节。需要匹配固定 SHA-256，验证原生未签名错误、发布工具拒绝和文件前后不变。

[原件恢复记录](../../../evidence/opt020-1226d/history/README.md)列出完整摘要、同批 ZIP 线索和已查范围。10 月 19 日原目录清理时归档了报告与校验清单。当前可访问位置未找到原件。补回对应备份前不能放行。新制负例已验证实际拒绝行为，未替代真实历史原件。

## 回归及交付边界

修正验收工具后的[完整核心回归](../../../evidence/opt020-1226d/reg2/core.tap)为 7,159/7,159，[浏览器](../../../evidence/opt020-1226d/browser/final-coverage.json) 2,300/2,300，[原生 Electron](../../../evidence/opt020-1226d/electron-proof.json) 13/13，两组类型检查通过。安装态验证覆盖 PDF、图片、编辑器、菜单、写锁恢复和跨架构读写。各项证据及适用范围见[验证记录](11-verification.md)。

[发布候选目录](../../../../release/0.2.0/)只以五份 0.2.0 文件供核对，Apple 验证目录及报告不在安装文件内。本轮 20 个临时分支已[独立恢复并清理](../../../evidence/opt020-1226d/close-result.log)，本地工作区和[归档](../../../../.tools/opt020-1226d/branches.bundle)保留变更。远端 master 和标签未变。临时分支曾公开，托管平台可能仍保留记录。
