# 0.2.0 重新打包调研 · 2026-12-26

## 发布输入

- 项目、锁文件与上一批冻结源码 S2（`641362301a1cbab8516f372f1c3436b17f45e95c`）均为 0.2.0。当前 master 是 9a3ffe0，工作区含未提交的 703 裁剪与按需加载等修改。对照 `git diff 6413623 -- desktop/main/novel-import-pdf-resources.ts`，工作区少了 Windows PDF 路径分隔符修复。应从 S2 隔离构建，保留现有改动。[上一批报告](../slim-release-20261225/06-summary.md)只用于对照。
- [打包入口](../../../../scripts/package-desktop.mjs)按进程平台和架构确定目标。采用 Node 24.18.0、Electron 44.6.0、electron-builder 26.15.3。宿主 macOS 27.0.1、arm64、10 核、16 GiB，初查剩余 46 GiB。现有 arm64 DMG 挂载在 /Volumes，release/0.2.0 还含用户额外的 EXE ZIP、签名和验证材料，应先无损移出。
- 本机开发者身份和公证预检返回 ready=true。按 [Apple 公证说明](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)，用 Developer ID Application、强化运行时和时间戳，应用与磁盘映像分别公证、装订、校验。钥匙串仅在宿主使用。
- 本机有 Ubuntu x64 和 Windows 11 ARM 的 QEMU 磁盘，无原生 Intel Mac 来宾。依 [GitHub 规格](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)，可用标准 macos-15、macos-15-intel、windows-2022、ubuntu-22.04 分别验证。单核 Linux 是容器，排除。公开构建分支需要本轮授权。Windows Server 与 Windows 桌面客户端覆盖分开。
- [既有裁剪](../../../703-package-slimming-plan.md)保留中英、PostgreSQL 编译器、201 个 PDF 资源与 glibc 原生依赖，图像处理按需加载。上一批较裁剪前缩小 13–33%。无理由删除字体、编辑器、迁移、所需原生库或许可证。
- 上轮首批来宾原始数据在 docs/evidence/release-slim-20261225/raw-branches。arm64 Mac 首样本主进程约 647 MiB、标签页 288 MiB；Mac 两架构五次中位约 1052 / 1066 MiB，均超 960 MiB。Windows 普通启动后自动化遇到 PID 不一致。[Electron 内存说明](https://www.electronjs.org/docs/latest/api/structures/process-memory-info)区分共享与私有页，进程工作集求和可能重复。保持相同时点、口径与预算。已知 64 MiB WASM 会失败，保留数据库安全设置和 128 MiB 下限。
