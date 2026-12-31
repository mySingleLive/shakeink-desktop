# 0.2.0 重打包调研 · 2026-12-29

## 本轮范围

本地 master 与远端 master 均为 9a3ffe0。package.json 标记 0.2.0、Node 24、Electron 44.6.0。当前树还包括未提交的导入识别、窗口修复、打包瘦身与启动优化。重新从本地产品输入取快照，避免仅取 HEAD 漏掉改动。旧输出 release 内仅有 .DS_Store 和空 .staging，无跟踪文件或附属工作树。保留其他目录和所有源码改动。

本机 macOS 27.0.1 arm64，初查剩余 89 GiB。沙箱内查不到有效身份，本机项目预检 scripts/verify-macos-release.mjs --preflight 已返回 ready=true，含 Developer ID Application 和钥匙串公证查询。此前 Intel 工具目录已不存在，需要按架构重装并验哈希。[Apple 公证说明](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)及项目 [macos-release.mjs](../../../../scripts/macos-release.mjs) 是签名、时间戳、公证、装订与分发复验的依据。

## 目标与证据

按[既有发布矩阵](../opt020-1226/12-summary.md)，两种 Mac 各一份 DMG，Windows x64、ARM64 各一份 NSIS，Linux glibc x86_64 一份 AppImage。上次工作集五次中位范围 631–864 MiB，只作参考。Windows ARM 必须沿用[已验证的 BCJ 压缩参数](../opt020-1226/10-windows-arm-implementation.md)，检查安装后主程序和文件树。保留既有 [资源白名单](../../../../electron-builder.config.cjs)、依赖审计、双语、PDF、PGlite、原生图像模块与 Linux XZ 预读。启动使用现有空库子进程机制。无数据支持时不进一步删资源或降低沙箱强度。

[GitHub 标准托管机规格](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)区分完整 VM 和共享单核容器。选可提供目标架构和桌面会话的标准 VM，本机额外来宾内存为零。无法据此宣称已确定应用最低硬件。GitHub 插件可读仓库与运行记录，无法推送构建分支。本机 gh API 认证返回 401，Git SSH 能读取公开仓库，采用已授权的临时分支传输，分支清理后公开记录仍可能保留。上次有两项 MACREL-11 固定历史样本缺失，须重新实测并单列。工作集以[进程内存口径](https://www.electronjs.org/docs/latest/api/structures/process-memory-info)对全应用进程求和，共享页可能重复计入。
