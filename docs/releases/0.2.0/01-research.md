# 玄印写作 0.2.0 发布调研

2026-12-23 · 调研记录。验收状态以本目录验证记录为准。

## 版本和构建约束

工作树基于 `3b2e7c0`，已存在 22 个未提交的版本相关文件。包版本和锁文件均为 0.2.0，界面短版本为 0.2。远端 master 在预检时仍为 0.1.0。只从当前桌面仓库取材，禁止误用旧成品或父目录。项目固定 Node 24、Electron 44.6.0、electron-builder 26.15.3。

[打包入口](../../../scripts/package-desktop.mjs)在原生运行库检查后使用隔离暂存目录，检查六个入口、离线资源、数据库种子和依赖。Sharp、libvips、Canvas、Electron 必须与目标匹配，详见[本地运行库](../../../scripts/packaging-runtime.mjs)和 [electron-builder 26 平台说明](https://www.electron.build/v26/docs/features/multi-platform-build/)。不能拿 arm64 依赖目录直接生成其他平台包。Windows 和 Linux 未指定 CPU，沿用常见的 x86-64，按[现有配置](../../../electron-builder.config.cjs)选择 NSIS 和 AppImage。Windows 当前未启用 Authenticode。Linux 需要检查 [FUSE](https://docs.appimage.org/user-guide/troubleshooting/fuse.html) 和 [Chromium 沙箱](https://docs.appimage.org/user-guide/troubleshooting/electron-sandboxing.html)，保留用户系统安全设置。

## Apple 分发前提

按 [Apple 公证说明](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution/) 和[仓库发布程序](../../../scripts/macos-release.mjs)，站外分发使用 Developer ID Application、强化运行时、时间戳、公证、装订及系统信任检查。DMG 内外均检查，不能用临时签名代替。钥匙串仅在签名机访问。历史成功只证明旧版本。

本机为 macOS 27.0.1 arm64，10 逻辑 CPU、16 GiB 内存、初检约 124 GiB 可用磁盘，支持硬件虚拟化。沙箱外只读统计有 1 个有效 Developer ID Application 身份，Gatekeeper 开启，四个 Apple 工具均可定位。使用项目既有 profile 调用 notarytool history 初次返回 HTTP 403，提示团队必需协议缺失或过期。[Apple 对协议和公证权限的说明](https://developer.apple.com/help/account/access/resolving-access-issues/)要求账户持有人处理。不得代签、导出私钥或降级验收。

## 虚拟机选择

本机无可直接复用的四类虚拟机或对应系统安装镜像。x86_64 进程探测报 Bad CPU type。[Rosetta](https://support.apple.com/en-us/102527) 可以辅助执行 x64 构建工具，但不能证明通过 Intel macOS 虚拟机测试。

[GitHub 标准托管机](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)提供 Intel 和 Apple 芯片的 macOS、Windows x64、Ubuntu x64 独立虚拟机。公开仓库标准规格免费，无需本机为这些来宾预留内存。排除单核容器。Windows Server 和 Windows 11、Xvfb 和手动桌面操作分别标注。仓库公开，Git SSH 可读，初检 gh 认证已失效。公开分支、上传产物与 GitHub Release 是不同操作，任何外发均需符合授权。

本机备用 Linux 虚拟化可用 [Lima VZ](https://lima-vm.io/docs/config/vmtype/vz/) 运行同架构系统，异架构须另选支持完整客体的方案。Windows 11 本地虚拟机参考[微软要求](https://support.microsoft.com/en-us/windows/experience/compatibility/windows-11-system-requirements)，至少 2 核、4 GB 内存、64 GB 磁盘，须满足安全启动和 TPM 等要求。不能以 Docker、外观模拟或宿主机启动顶替。
