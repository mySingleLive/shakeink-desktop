# 0.2.0 重新打包调研

2026-12-25（北京时间）。本轮独立于 [12 月 23 日批次](../06-summary.md)。工作树及远端 master 指向 [9a3ffe0](https://github.com/mySingleLive/shakeink-desktop/commit/9a3ffe05c915190204f893b2a4a7206a97df4eac)。package.json 与 lock 为 0.2.0，Node 24.18.0、Electron 44.6.0、electron-builder 26.15.3。已有未跟踪的 701/702 截图不参与编译。项目约定见 [实施边界](../../../implementation-boundaries.md)，不改产品功能与验收台账的业务通过状态。

## 输入与风险

- [配置](../../../../electron-builder.config.cjs)指向 release。旧交付和暂存合计约 36 GiB，两盘仍挂载。暂存中含约 25 GiB 独立 QEMU 机器、私有 VM 接入文件及 Intel 工具链。未见在运行的 QEMU。清理必须保护虚拟磁盘、密钥和用户原有证据。dist 有其他测试目录，采用空白源码导出隔离编译。
- [打包程序](../../../../scripts/package-desktop.mjs)按实际进程架构检查 Electron、Sharp、Canvas、libvips 等组件。两份 Mac 独立编译。Intel 旧依赖的 lock SHA-256 与本次一致。dmgbuild 1.2.5 已缓存，压缩包 SHA-256 为 793404d0c96687e27d5ee40a668d498c92e36a64d6c2906df511031adb33cbeb，匹配[上次校验](../04-implementation.md)。
- 本机 macOS 27.0.1 arm64，10 核、16 GiB RAM、可用约 58 GiB。项目签名预检 ready=true。按 [Apple Developer ID](https://developer.apple.com/developer-id/) 和[验签逻辑](../../../../scripts/macos-release.mjs)，使用 Developer ID Application、强化运行时、可信时间戳，应用和 DMG 均公证并装订。本机钥匙串承担签名和认证，不外发凭据。预检通过不代表本次公证通过。
- 现有目标工作流的复用逻辑固定至旧提交 55489f8、旧运行 51210669631 和旧哈希。直接重跑可能误验历史文件，且各目标没有共同的打包完成点。此次必须生成全新批次并独立绑定来源、摘要和验收时间。

## 目标系统

用户已同意使用公开的 build/0.2.0-vm 分支、DMG 分片和七天构建附件。GitHub 插件确认仓库 public，SSH 读到构建分支 735aa8b。gh 本地认证返回 401。使用 SSH 推送及 GitHub 连接器读取运行与附件，不替换用户凭据。采用 [GitHub 标准托管虚拟机](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)，不启本机虚拟机，无本机虚拟 CPU 和内存开销。托管规格固定，排除单核容器和付费大机型。

| 目标 | 交付格式 | 验收系统与预期资源 |
| --- | --- | --- |
| Apple 芯片 | arm64 DMG | macos-26，3 核、7 GB |
| Intel | x64 DMG | macos-15-intel，4 核、14 GB，拒绝翻译运行 |
| Windows | x64 NSIS EXE | windows-2025，4 核、16 GB，沿用未签 Authenticode 的配置 |
| Linux 桌面 | x86_64 AppImage | Ubuntu 22.04，4 核、16 GB，[FUSE](https://docs.appimage.org/user-guide/troubleshooting/fuse.html) 直接挂载与 Xvfb 图形会话 |

Windows、Linux 架构和发行版沿用上轮默认值。Windows Server 和单个 Ubuntu 版本各有覆盖边界。旧版[业务回归](../05-verification.md)有未通过项，须重测并单列，不能将启动成功扩展为全面放行。
