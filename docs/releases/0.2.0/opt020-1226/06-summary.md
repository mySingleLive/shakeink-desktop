# 玄印写作 0.2.0 启动优化与重打包报告

> 这是第三轮结束时的历史记录。解锁后已完成第三轮的[四项公证](../../../evidence/opt020-1226c/apple-late.json)，产物独立归档。后续 Windows 11 ARM 原生包及全平台重建见[第四轮实施](10-windows-arm-implementation.md)和[汇总](12-summary.md)。

**暂缓发布。** 第三轮 Windows 与 Linux 候选在三台目标虚拟机中实际安装、运行并通过检查。两套 Mac 输入已编译，[Apple 公证配置不可读](../../../evidence/opt020-1226c/host-availability.json)，未完成 Developer ID 发布打包。四包共同就绪后的五台虚拟机验收仍未执行。正式 `release/` 保持为空，未修改主分支、创建标签或发布 GitHub Release。

[调研](01-research.md) · [计划](02-plan.md) · [进程隔离设计](02a-inbox.md) · [用例](03-tests.md) · [实施](04-implementation.md) · [各轮验证](05-verification.md)

## 最新安装包

[共同源码](../../../evidence/opt020-1226c/source.commit)为 `d2640d8cbbe6b2fb075c4b558c4d88778e5c0659`，包含最新窗口退出修复。两份文件的[校验和](../../../../.tools/opt020-1226c/held/SHA256SUMS.txt)与[三台虚拟机记录](../../../evidence/opt020-1226c/preliminary/measurements.json)一致。目录中的文件供复核，未达到整批发布条件。

| 安装包 | 字节 / MiB | 相较上次同版发布尝试 |
| --- | ---: | ---: |
| [Windows x64 NSIS](../../../../.tools/opt020-1226c/held/ShakeInk-0.2.0-win-x64.exe) | 178,540,661 / 170.27 | 增加 5,605 字节 |
| [Linux x86_64 AppImage](../../../../.tools/opt020-1226c/held/ShakeInk-0.2.0-linux-x86_64.AppImage) | 174,403,769 / 166.32 | 增加 781,573 字节 |

两包低于既定体积上限。各排除约 74.22 MiB 的未压缩冗余资源，Linux 还排除了约 46.08 MiB 不适用的 musl 文件。两者都复核 201 个 PDF 资源摘要、两页真实渲染、损坏资源负例和语言回退。资源裁剪量不能直接作为下载体积缩减量。Windows 沿用未签名 NSIS 配置。Linux 验证范围为 Ubuntu 22.04.5 LTS 桌面、FUSE 和非特权用户命名空间。

## 启动与代价

| 实际安装环境 | [优化前中位 MiB](../../../../.tools/opt020-1226/previous-release/0.2.0/verification/measurements.json) | 最新中位 / 单次最大 MiB | 就绪中位 s |
| --- | ---: | ---: | ---: |
| Windows Server 2022 x64 | 884.19 | 636.85 / 637.54 | 5.71 |
| Windows 11 ARM 转译同一 x64 安装包 | 1081.19 | 803.54 / 1027.82 | 17.06 |
| Ubuntu x64 | 946.61 | 880.87 / 899.61 | 7.22 |

每台使用五个独立空数据根，主题和账号控件就绪后 5 秒，对应用进程工作集求和。上限为中位 960 MiB、单次 1120 MiB。Linux 另要求就绪中位小于 15 秒。托管规格由平台分配，无本机常驻验证虚拟机。

- 首次真实迁移、恢复、初始化和空列表读取改在一次性进程完成。退出后释放初始化内存，首笔工作需要重连。已写入的目录重开，Windows 11 ARM 的一次就绪工作集为 1004.23 MiB，不能将空根结果推广到所有工作区。
- Windows 11 ARM 启动工作集中位下降约 25.7%，就绪中位从 10.16 增至 17.06 秒。这是跨批次观察，虚拟机和转译负载可能不同。尚未隔离耗时增量的具体原因。
- Ubuntu 直接运行 AppImage 的就绪中位从 65.66 降至 7.22 秒，缩短约 89%。同机对照将瓶颈定位到压缩镜像运行时及可执行文件读取。保留 XZ、1 MiB 压缩块和沙箱。

## macOS 开发态测量

[两台原生 VM 的五次测量](../../../evidence/opt020-1226c/preliminary/mac-development.json)使用第三轮编译代码和开发态 Electron。两台均按与安装包相同的空根、界面就绪后 5 秒及完整工作集口径采样，正常退出。没有运行第三轮安装包，也未执行同机的签名包配对基线，因此不能据此判定 Mac 发布包达标。

| 系统 | 中位 / 单次最大 MiB | 就绪中位 s |
| --- | ---: | ---: |
| macOS 15.8.3 Apple 芯片 | 733.73 / 738.92 | 4.92 |
| macOS 15.8.3 Intel | 724.86 / 762.23 | 15.97 |

## 回归与发布阻断

[核心 7,150/7,150](../../../evidence/opt020-1226c/core.tap)、[Intel Mac 原生 Electron 13/13](../../../evidence/opt020-1226c/preliminary/electron-proof.json)、[两组类型](../../../evidence/opt020-1226c/types.exit)通过。[浏览器组件 2,300/2,300](../../../evidence/opt020-1226/browser/README.md)为本轮早期按完整文件复验的结果，第三轮改动未涉及前端及浏览器测试。E-02 仍允许首屏出现文本后立即退出，未扩大超时或放弃草稿回执。

[打包回归 49/57](../../../evidence/opt020-1226c/package.tap)，没有跳过。以下条件全部满足前不能放行。

1. 让本机 Apple 工具能读取 `shakeink-notary` 配置。第三轮 [Apple 芯片](../../../evidence/opt020-1226c/pack-arm64-profile69.log)和 [Intel](../../../evidence/opt020-1226c/pack-x64-profile69.log) 都在预检返回 69。须重新执行标准签名、公证和装订，复验 6 项依赖新 Mac 应用或 ZIP 的检查。第二轮签名应用早于最后的退出修复，不能混用或续签为最新版。
2. 恢复 MACREL-11 的两份历史原件，按[固定摘要和实际错误原因](05-verification.md)复跑。所需文件为历史受损的完整 `玄印写作.app` 和未签名的 `ShakeInk-0.1.0-alpha-mac-arm64.dmg`。新制的篡改副本验证不替代历史样本。
3. 在最终四包共同就绪后重新运行五台 VM，按最终字节核对 SHA-256、签名、体积、功能、内存、启动耗时与持久性。独立诊断不能替代该步骤。

本地已归档并独立恢复本轮 25 个分支头。[临时分支已清理](../../../evidence/opt020-1226c/close-result.log)，远端 master 和标签前后比对一致。已公开的工作流或中间材料仍可能由平台留存。
