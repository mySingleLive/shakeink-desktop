# 玄印写作 0.2.0 重打包报告

**五份 Release 配置的安装包已完成，全部通过对应原生系统虚拟机验收。暂缓对外发布。** 一项浏览器缩放性能用例仍有波动，两项历史样本用例缺少原件。没有创建 GitHub Release、更新网站或打标签。

[调研](01-research.md) · [计划](02-plan.md) · [用例](03-tests.md) · [实施](04-implementation.md) · [验证、截图和复核命令](05-verification.md) · [SHA-256](../../../../release/0.2.0/SHA256SUMS.txt) · [验收结论](../../../../release/0.2.0/verification/acceptance.json)

## 安装文件

| 平台及安装包 | 包体 MiB | 就绪中位秒 | 启动工作集中位 / 最大 MiB |
| --- | ---: | ---: | ---: |
| [macOS Apple 芯片](../../../../release/0.2.0/ShakeInk-0.2.0-mac-arm64.dmg) | 192.26 | 4.833 | 732.31 / 735.11 |
| [macOS Intel](../../../../release/0.2.0/ShakeInk-0.2.0-mac-x64.dmg) | 201.08 | 16.194 | 712.04 / 713.01 |
| [Windows x64](../../../../release/0.2.0/ShakeInk-0.2.0-win-x64.exe) | 170.37 | 6.771 | 636.93 / 655.55 |
| [Windows ARM64](../../../../release/0.2.0/ShakeInk-0.2.0-win-arm64.exe) | 171.95 | 7.867 | 678.50 / 680.81 |
| [Linux x86_64](../../../../release/0.2.0/ShakeInk-0.2.0-linux-x86_64.AppImage) | 166.43 | 5.282 | 883.82 / 904.19 |

每个目标系统在五份文件齐备后安装或挂载对应文件，另用五个全新隔离目录测量启动。工作集为首屏就绪 5 秒后所有应用进程的合计，共享内存可能重复计入。全部低于项目的启动中位 960 MiB、单次 1,120 MiB 和逐平台包体上限。与[上次 0.2.0 记录](../opt020-1226/12-summary.md)相比，文件增大约 0.09–0.16 MiB。本次沿用已验证的资源白名单与依赖裁剪，没有修改业务逻辑或进一步删减功能资源。

- 两份 Mac 应用和 DMG 均使用正式 Developer ID Application 证书签名。[四张 Apple 回执](../../../../release/0.2.0/verification/apple.json)获接受，已装订并复验。Apple 芯片和 Intel 分别在 macOS 15.8.3 原生来宾运行。Intel 有一次就绪耗时 27.07 秒。
- Windows x64 在 Server 2022 桌面通过，Windows ARM64 在 Windows 11 Enterprise 原生通过。Windows 包未签 Authenticode。ARM 设备建议安装 ARM64 包。附加的 Windows 11 ARM 转译 x64 测试首次在切换主题时失败，[原样单项复测](https://github.com/mySingleLive/shakeink-desktop/actions/runs/52441273516)通过，首次失败原因未确定。
- Linux 在 Ubuntu 22.04.5 LTS x86_64 的图形会话打开 AppImage。其他发行版和 Windows 10/11 x64 原生桌面未单独验证。全部使用标准托管虚拟机，无本机常驻来宾。规格固定，未测最低硬件配置。
- 首次写入提示词模板另行采样。Apple 芯片和 Linux 的进程工作集峰值分别为 1,083.92 和 1,034.15 MiB。尚无大书库或长时间编辑的内存上限结论。

## 发布阻断

1. **CP-07 缩放性能。** 浏览器全量首轮 2,363/2,366。三项单独复测均通过，随后三轮完整画布文件中有两轮超过长任务上限。需排查 F885 连续滚轮缩放的耗时，再按原门槛重跑。单元与集成首轮 7,618/7,619，迁移恢复用例及所在文件复测通过。两套类型检查和 13 项 Electron 用例通过。
2. **MACREL-11 缺少两个原件。** 打包回归 55/57。受损应用和未签名 0.1.0-alpha DMG 均在清理前已缺失。[验证记录](05-verification.md#macrel-11-保留失败)列明固定摘要和恢复路径。新制篡改副本和未签名镜像均被正确拒绝。找回原件后应在隔离树中重跑打包回归。

涉及产品输入的修复需要重新构建受影响的文件、按需重新签名公证并在五包齐备后重新验收。当前[首轮](https://github.com/mySingleLive/shakeink-desktop/actions/runs/52440171537)及复测数据只适用于本报告列明的文件摘要。

## 交付与清理

放行后只分发[安装包目录](../../../../release/0.2.0/)顶层对应文件及校验清单。apple 和 verification 子目录用于本地复核。已清理本机临时构建树，14 个临时分支经[归档、还原和远端复查](05-verification.md#归档清理及最终复算)后删除。主分支和原有标签未更改。托管平台仍可能保留可见的运行记录。
