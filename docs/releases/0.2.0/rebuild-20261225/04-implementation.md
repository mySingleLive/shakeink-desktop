# 0.2.0 重新打包实施记录

2026-12-25，使用 [9a3ffe0](https://github.com/mySingleLive/shakeink-desktop/commit/9a3ffe05c915190204f893b2a4a7206a97df4eac)。本轮编排只进入 build/0.2.0-vm。生产源码、主分支、主仓库的 Git 索引和上游 Web 保持不变。

## 清理与隔离

在调研及两轮独立审核后，确认 release 位于本仓库，Git 跟踪数 0。核对两个挂载点确属旧交付，分别普通卸载，检查无剩余挂载。确认无 QEMU 运行、两份虚拟磁盘均无打开句柄。将整套虚拟机移至仓库忽略的 `.tools/accept-local-020/`，83 个条目的设备、文件标识、权限和大小一致。两个 Open 启动脚本及关联脚本通过相对路径与语法检查。没有启动本地 VM。保留匹配锁文件的 Intel 依赖、Node 和 Electron 工具。2026-12-24 17:10:36 UTC 确认 release 为空，详见[清理日志](../../../evidence/rebuild-20261225/cleanup.log)。

以 git archive 从生产提交生成两套独立的 Mac 构建树，分别放入对应架构的依赖。编排使用独立 Git 克隆和索引，业务测试另用临时克隆。没有使用上次的 dist、out、app、安装文件或验收结果。

## 生产编排与审核

[首轮反例](../../../evidence/rebuild-20261225/red.log)检出旧工作流固定引用 12 月 23 日批次。新工作流仅执行原生 Windows 和 Linux 构建。方案经独立代码审核并补入 checkout 提交及上传路径断言后通过。[构建提交](https://github.com/mySingleLive/shakeink-desktop/commit/946c50600b02f2e47f8a2e754846ce3241fd4a6e)相对生产源码仅有两份工作流差异。以只读权限、固定 Actions 版本、Node 24.18.0、npm ci 及 npm run package 在[Windows](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51631953148/job/159593184523)和[Ubuntu](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51631953148/job/159593183972)构建，均成功。仅向 Actions 上传 candidate 中的安装文件和清单，保留七天。该阶段没有验收启动。

## Mac 分发

两个架构分别运行预检、generate:test、build 和 package-desktop.mjs --dmg。Intel 用 Rosetta 执行 x64 工具，目标运行验证单独使用原生 Intel 虚拟机。首次预打包发现临时进程的 umask 077 导致应用目录权限为 0700。终止这两个打包进程并隔离暂存目录，用默认分发权限 022 重新打包，复核应用目录 0755。两套资源审计均覆盖 653 项，签名只通过本机钥匙串。DMG 工具取自重新校验过的官方缓存。

## 验收编排

四包尚未齐备时，生成器因缺少本轮 ready.json 被阻止。独立代码审核后，补充逐目标摘要、run-id、时间、来宾平台和校验后启动顺序断言。固定新生产运行，拒绝未经确认的来源，验收阶段不允许再次编译。工作台验证沿用 [release-vm-smoke.mjs](../../../../scripts/release-vm-smoke.mjs) 的真实应用窗口流程。

## 最终字节和验收提交

生产任务日志和两套 Mac 资源清单均报告 653 项工程资源、PGlite 正常关闭。Windows 和 Linux 从 GitHub 连接器读取构建附件，使用短期地址分段续传，重组后复核完整 ZIP 和其中的安装文件。没有上传任何本地用户目录或测试日志。Mac 完整公证及独立复验记录见[验证](05-verification.md)。

交付目录为 [release/0.2.0](../../../../release/0.2.0/)。四包共同就绪时间为 2026-12-24 17:49:48.912 UTC。[验收提交](https://github.com/mySingleLive/shakeink-desktop/commit/5f029f97030e122249405720dbdde6d1b57bd826)创建于 17:50:18 UTC。在独立 Git 索引里逐段读取并重算两张 DMG 哈希，确认与交付包相符。该提交和生产源差异只有两份工作流、两张 DMG 各六个分片和各一行摘要。Windows 与 Linux 下载指定生产运行的原件。没有重打包、覆盖主分支或创建正式 Release。

## 相同安装文件的补验

[主验收运行](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51639590473)启动后，macOS 26 的 Apple 芯片任务持续排队，Windows Server 2025 长时间停留在安装与启动步骤。为区分系统差异和文件问题，继续使用标准托管虚拟机，按以下顺序补验。

1. [b40eeb5](https://github.com/mySingleLive/shakeink-desktop/commit/b40eeb5a0c5dc0005bdcd5094e82f0a3521453f0) 在 [Windows Server 2022 和 macOS 15](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51640724137) 上调度两个目标。
2. 两种 Apple 芯片镜像仍在排队时，[76f6b87](https://github.com/mySingleLive/shakeink-desktop/commit/76f6b878e1d867b4aa1cb020b0452c04624687c8) 单独调度 [macOS 27](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51641753321)。使用 GitHub 公布的 [xcode-27 标准镜像](https://github.com/actions/runner-images/blob/main/images/macos/xcode-27-arm64-Readme.md)。macos-latest 与 macos-26 指向同一镜像，未重复调度。

两次补验均经独立代码审核，并检查相对原验收提交仅变更调用方 `.github/workflows/release-020.yml`。相同的验收工作流强制检查来宾架构、可执行文件来源和四个独立的期望哈希。没有向云端发送签名凭据。构建和验收附件设为保留七天，两张 DMG 的分片及摘要随公开构建分支的 Git 历史保留。各次任务结果分别记录，排队和超时不计入通过。

本轮测试临时克隆、测试 ZIP、因目录权限中止的暂存均已清理，保留原始回归结果和两个架构的资源审计。

## 补验与临时文件回收

Windows Server 2025 首次任务超时后，先下载并复核部分证据，单独存入 [incomplete](../../../../release/0.2.0/verification/incomplete/win-2025-attempt1/)。仅重跑 [Windows Server 2025 作业](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51639590473/job/159628933409)，沿用同一运行、工作流和 NSIS 文件，其余作业没有重跑。

四种目标均返回完整成功证据后，先逐文件校验，再清理两个本轮临时编译目录、已合并的重复下载分块和未用完的本机虚拟化工具下载。未安装本机虚拟化工具，未拉取完整系统镜像。Intel 工具链仍位于本机忽略目录 `docs/evidence/rebuild-20261225/intel/`，原虚拟机及访问文件仍位于 `.tools/accept-local-020/`。两者均未进入程序包或公开分支。
