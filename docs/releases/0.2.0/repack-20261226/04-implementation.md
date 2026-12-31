# 实施记录

## 构建来源与清理

2026-12-26。主仓 master 保持在 9a3ffe0。核对旧目录四包和附加 ZIP 摘要，普通卸载 /Volumes 下的旧 arm64 磁盘映像，将 release 完整移至本地忽略目录 `.tools/repack-20261226/previous-release`。02:28:55 UTC 确认新的 release 为空，见 [清理证据](../../../evidence/repack-20261226/clean-state.txt)。虚拟机磁盘、个人配置、历史证据保留。

本轮采用上次冻结的 [S2](https://github.com/mySingleLive/shakeink-desktop/commit/641362301a1cbab8516f372f1c3436b17f45e95c)。比对了工作树中 16 个未跟踪的脚本、源码与测试输入，内容均与 S2 一致。S2 另有针对 Windows PDF 资源路径尾斜杠的修复。构建工作树使用 git archive 从 S2 新导出，复用分架构的锁定工具与依赖，不复制旧产物。两套 Mac 以各自 Node 24.18.0 重新生成 Prisma、静态界面、应用入口和空库。沙箱内首次 Next 编译停滞后终止，仅在隔离环境重跑，两套均成功。临时诊断应用只位于临时树。

## 四平台

- 宿主依次运行 `node scripts/package-desktop.mjs --dmg` 和 `node scripts/verify-macos-release.mjs <verified-dir> --team-id 738DY63GV2`。钥匙串证书和公证配置留在宿主。Intel 构建用 x64 Node/原生模块，原生 Intel 来宾另验。
- 用户已明确同意本轮公开临时分支及标准托管 VM。独立 Git 目录生成提交 [cf32ae0](https://github.com/mySingleLive/shakeink-desktop/commit/cf32ae0ba382aaf383d2063adb0073f51c7ac8e1)，与 S2 差异仅在工作流。临时分支 `build/0.2.0-repack-20261226`。[构建运行](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51884785124)在 windows-2022 和 ubuntu-22.04 分别重新安装依赖并打包。产物按 40 MiB 分块，取回时核对来源提交、连号、Git 对象和整包摘要。未创建标签、Release 或修改官网。
- 保留资源白名单和默认裁剪规则，封存 PDF 资源及其许可证、PGlite、PostgreSQL 查询编译器、编辑器、字体、图像及其目标原生模块均保留。Linux 仅清理 glibc 不使用的变体。源码、开发依赖、测试与诊断文件不进入正式包。

## 内存实验

隔离空数据，工作台就绪 5 秒时汇总 Electron 工作集，单位 MiB。首轮临时路径未规范化，等待主题弹窗超时。规范化后对照默认启动与 V8 optimize-for-size，默认 1146.94、1149.13，命令行实验 1051.97、1051.50。第二轮只修改临时诊断副本，在主进程内追加 optimize-for-size 与 memory-saver-mode，实测 1136.58、1138.31。外部传入两参数为 1042.92、1052.02，单传 memory-saver-mode 为 1065.05、1064.77。这些实验未达到预算，外部启动参数的效果无法由常规打开稳定复现。未合入实验参数，保留按需加载 sharp 的生产实现。原始记录见[第一次对照](../../../evidence/repack-20261226/probe2.log)、[第二次对照](../../../evidence/repack-20261226/probe3.log)。本机实验不算 VM 验收。

## 驱动改动与独立审查

Playwright 1.63.0 在 Windows 通过 shell 启动，旧脚本错误要求 cmd 和 Electron PID 相同。修复仅影响验收驱动及其单测，不进入已打包程序。Windows 通过进程内父 PID、系统 Win32_Process 及安装 EXE 路径核对完整链路。正式采样在启动 PowerShell 之前，操作系统进程树从真实 Electron 主 PID 计算。内存超限也继续验证主题、重开、图片和语言，最终保留失败。

- 驱动测试 RED 20/22 → GREEN 22/22。独立审查要求退出时单独证明主程序正常结束。新增测试 RED 22/23 → [GREEN 23/23](../../../evidence/repack-20261226/driver-exit-green.tap)。持有真实进程句柄直至读取退出码，同时验证启动器退出码。第二轮审查通过。
- CI 独立审核后增加分支、来源、两个构建任务、完成时间及四项大小的校验，移除分支中的原始诊断日志，仅传递验证所需信息。Windows 11 ARM64 以额外托管 VM 实测 x64 安装包，单独列出。所有平台的正式验收依赖同一完成检查。保留完整签名、副本、安装、图形会话、工作集、离线范围和功能证据的独立判定。

## 归集与复核

本轮 [四项 Apple 公证](../../../../release/0.2.0/verification/apple.json) 全部 Accepted。分别于 02:57:18、03:18:48 UTC 完成两套 macOS 产物的独立复验。保留签名清单、SHA-256 和 blockmap 于 [apple](../../../../release/0.2.0/apple) 子目录，DMG 与根目录硬链接共享同一份字节，避免本机额外拷贝。

[归集程序](../../../evidence/repack-20261226/assemble.py)在全新目录复核产品版号、四包摘要与大小、Mac 团队 ID、Windows/Linux 来源及裁剪检查，逐包再算 SHA-256 后记录 [ready.json](../../../../release/0.2.0/verification/ready.json)。UTC 03:18:58.362 四包齐备。与构建工作流相比，[验收提交](https://github.com/mySingleLive/shakeink-desktop/commit/9e81ff6622f6aec0d3fb647984aed5170f27d812) 仅新增两份已验签 DMG 的分片、验收输入与工作流，并更新来宾测试驱动及其单测。由公共门禁核对先后顺序。

[本机补测脚本](../../../evidence/repack-20261226/host-after.zsh)只在临时工作树中调整测试启动方式，直接指向从这次 DMG 中取出并验签的程序。菜单补测等待首屏真实按钮可见，原始测试和首次失败记录保留。[额外检查](../../../evidence/repack-20261226/host-extra.zsh)验证失效的作品锁、两次冷启动和原章节读取，另按 5、30、60、120 秒留取宿主内存诊断。上述适配均未写入发行包。
