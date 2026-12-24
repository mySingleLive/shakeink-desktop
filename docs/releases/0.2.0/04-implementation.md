# 0.2.0 打包实施

2026-12-23。依次完成[调研](01-research.md)、[方案与独立审核](02-plan.md)、[测试用例与独立审核](03-tests.md)。本次运行的源码为 [55489f8](https://github.com/mySingleLive/shakeink-desktop/commit/55489f8058afb1209a91f38b4a5376c9fb39c588)。使用独立 Git 索引承接现有版本修改并推送获准的 `build/0.2.0-vm`，没有改动 master 指针、原暂存区或上游 Web。没有创建公开 Release。

## 已实施

- [分支工作流](../../../.github/workflows/release-020.yml)仅接受专用分支 push。[目标工作流](../../../.github/workflows/release-020-target.yml)只读权限，固定官方 Actions 提交，分开构建与测试虚拟机。构建通过 Node 24.18.0、锁文件、Electron 44.6.0 和原生依赖检查。使用 npm 官方源并保留锁定的完整性校验。构建日志各报告 653 项项目资源及正常关闭的 PGlite。
- Windows 生成 NSIS 安装程序。Linux 保留 AppImage，显式设置空的桌面启动参数，防止打包工具注入默认关闭沙箱参数。测试环境保留用户命名空间，运行时核对实际命令行和窗口沙箱。没有改变用户系统安全策略。
- [收集器](../../../scripts/release-vm-artifact.mjs)只接受本次唯一安装文件，核对原生文件头、版本、来源、大小和 SHA-256，拒绝链接、旧包、多包及篡改。另一台虚拟机单独使用生产任务提供的摘要复核。
- [运行检查](../../../scripts/release-vm-smoke.mjs)在新来宾上无调试参数启动，观测可见窗口和全新数据标记，正常关闭。再用 Playwright 开启 Chromium 沙箱，检查安装程序生成的应用或 AppImage 挂载路径、平台、架构、版本、主窗口、零模型、空作品和实际主题切换，退出再启动。仅存隔离的首屏、重开截图和必要运行元数据。
- 本机通过独立目录为 Intel 准备了 x64 Node、Electron、Sharp、Canvas 及 libvips。Node 发行文件与官方 SHASUMS256 一致，x64 Electron 包与锁定版本附带校验值一致。按照用户授权安装 Rosetta，实际执行 x64 工具。两套生产编译均已完成。Apple 正式入口使用原有钥匙串、公证及信任要求，未导出任何签名私钥和账号凭据。两架构初次均在预检中止，更新协议后复检通过。复用各自的生产构建结果，使用对应架构 Node 24.18.0 执行 `node scripts/package-desktop.mjs --dmg`。
- 修复 foundation 类型检查缺少现有 word-extractor 声明的问题。另在本地补齐两处打包测试样本的 PDF worker、清单和依赖，保持原有断言。该测试修订晚于远端构建，没有修改可执行代码。

## TDD 和代码审核

安装包收集初测 6 项中 4 项失败，运行检查初测缺少模块，工作流初测 2 项失败。补齐实现后 12 项测试全部通过。独立代码审核指出普通启动时并行等待退出会在正常关闭后覆盖证据，以及 Intel 不一定暴露 ARM CPU 特征键。推送前已修复两处。复核来宾 JSON 中的普通启动记录和实测截图，均已保留可见窗口及退出信息。分平台任务分别等待各自文件，不能宣称已完成四包齐备后的整组复验。

原始本地测试日志位于忽略目录 `docs/evidence/release-020/`。最终可直接运行的交付件位于 `release/0.2.0/`，子目录保存验证证据。远端 Actions 附件保留七天。

## 最终批次

两级工作流仅有仓库内容和 Actions 的读权限。加上 `[signed-mac]` 的传输提交会从同库运行 `51210669631` 下载 Windows 与 Linux 原档，核对原始清单、版本、平台、生产提交和硬编码的整包 SHA-256，下载失败直接阻断。本批次传输提交另记在 vm-smoke.json 的 guest.commit。两份 DMG 在签名机分别按预期团队用独立进程复验后才允许传输。最终批次只传输拼包所需的文件分片和每包一行校验值。

原生 macOS 先记录系统版本、主机架构与翻译标志，分架构核对 arm64 能力或 GenuineIntel 厂商。要求探测成功，拒绝翻译执行。先验证映像签名、公证票据和 Gatekeeper，再只读挂载复制，卸载后复查应用并核对主程序 Mach-O 架构。运行前不用移除隔离属性或关闭系统信任检查。

补充用例首次 10/14，修订后 14/14。独立代码审核要求明确绑定每个 DMG 的单行校验表及启动前的架构检查，新增用例显示旧实现接受重复行。修订后 15/15，两个 TypeScript 检查通过。工作流脚本模拟只验证逻辑，来宾结果单独列入验证记录。

## 从已公证应用继续生成镜像

两套应用完成公证和签名检查后，electron-builder 下载 DMG 工具达到内置的 10 分钟限制，均未生成镜像。保留原应用，分段下载[锁定的官方工具](https://github.com/electron-userland/electron-builder-binaries/releases/tag/dmg-builder%401.2.5) `dmgbuild-bundle-arm64-75c8a6c.tar.gz`。合并后 22,995,919 字节，SHA-256 为 `793404d0c96687e27d5ee40a668d498c92e36a64d6c2906df511031adb33cbeb`，同时匹配官方发布记录和本地 dmg-builder 内置校验值。

使用两套工程各自的 Node、架构、构建输入和已公证应用，重复执行正式预检、verifyMacSignature、inspectPackagedApp 与 verifyPackagedDependencies。每个独立暂存目录通过 createPackagingConfiguration 强制 Developer ID。electron-builder 26.15.3 的 prepackaged 入口指向各自已公证的应用，CUSTOM_DMGBUILD_PATH 指向同一台签名机的原生 dmgbuild。仅共用外层镜像制作工具。签名后执行项目原有 finalizeMacRelease，以最终装订字节生成 blockmap 和清单，并由独立进程执行 verify-macos-release.mjs。原始下载的残片没有参与打包。

## Apple 芯片来宾调度

在 [macOS 15 队列](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51227662365/job/158232984451)等待分配期间，[补充提交](https://github.com/mySingleLive/shakeink-desktop/commit/b4e2d8aee6bd399cae88d92629e193a2b9a89c2d)只调整调用方条件和测试，双标记仅触发 macos-26。独立复核通过。本地测试由 15/16 变为 16/16，typecheck 通过。两个提交具有相同的 Apple 芯片分片目录树 `ee623c63bc54104309904011f27d795d8ffdb44a` 和目标工作流 `acaf7d4097eecb2df545ad877cc33dd4e55325c2`。两个运行号和验收提交分别校验，任何排队、跳过或未生成证据的任务不计入通过数。

GitHub 后续确认 Apple 芯片容量不足，未能给原任务分配来宾。[第二次补充](https://github.com/mySingleLive/shakeink-desktop/commit/48258b379081fc048b3b0bbd817a9f4f6844a67e)把已签镜像的分片重组、摘要验证和转运改为 Ubuntu，省去一次 Mac 机位申请。分片树不变，安装和实际运行仍限定在目标原生虚拟机。独立审核通过，测试由 16/17 变为 17/17，typecheck 通过。两次补充都获得 macOS 26 验收来宾并通过。
