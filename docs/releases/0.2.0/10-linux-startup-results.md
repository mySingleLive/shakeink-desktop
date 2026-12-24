# Linux 0.2.0 网络子进程修复与复验

2026 年 12 月 23 日。关联文档为[排查报告](07-linux-network-startup.md)、[修复方案](08-linux-startup-plan.md)和[验证计划](09-linux-startup-tests.md)。

## 变更与审核

- 原因及对照实验见排查报告。将[共享启动等待](../../../desktop/shared/root-startup.ts)改为 `Atomics.waitAsync`，让 Electron 主进程在等待本地数据时能继续处理 Chromium 进程间消息。保留发布顺序、结果验证及 45 秒超时，超时后不采用迟到的成功结果。没有修改 Chromium 的超时策略、网络设置、沙箱或日志级别。
- [普通启动和导入修复](../../../desktop/main/index.ts)都异步等待。每次新建工作线程都检查当前实例和断开状态，等待前后校验锁和归属。普通启动在确认数据根后设置会话目录，等待期间的退出不进入配置重置。导入修复只在同一数据根、有效窗口和服务就绪后恢复业务。
- 方案审核补充了等候中退出、服务失效及会话位置检查。用例审核要求覆盖握手时限、窗口实际内容和正常关窗。代码审核发现替代线程已持有租约时直接终止的风险，先补失败用例，再让仍可用的就绪线程限时关闭数据后终止，独立复审通过。
- [独立分支提交](https://github.com/mySingleLive/shakeink-desktop/commit/735aa8bc6e56250b5cc75e87297c3145716a796c)只构建 Linux。主分支指针不变，没有发布 GitHub Release。分支本次工作树不再携带历史 Mac 磁盘映像分片，原有历史仍可追溯。

## 本机回归

初始红测复现了主循环阻塞、异步生命周期和导入重建问题。最终版本的[定向回归](../../evidence/release-020/linux-net-targeted.tap)通过 84/84，含 76 项启动、恢复、租约回收、元数据和导入单元用例，以及 8 项[源码构建的真实服务线程集成测试](../../../tests/integration/root-startup.test.ts)，包括既有目录迁移和已提交日志恢复。两项 TypeScript 检查、桌面编译、[本机 Electron 回归](../../evidence/release-020/linux-net-electron-final.tap)通过。在两次真实 Electron 启动中检查了默认会话实际存储位置、缓存保留及沙箱。

[独立超时实验](../../evidence/release-020/linux-retest/timeout.json)让真实工作线程延迟 50 秒发布，使用默认上限，实测 45.003 秒返回 ROOT_STARTUP_TIMEOUT。主线程 250 毫秒定时器在此期间触发 179 次，随后确认线程终止、共享结果未发布。应用失败分支中先终止线程再提供恢复操作的顺序由定向用例覆盖。

[全量单元与集成回归](../../evidence/release-020/linux-retest/core-summary.json)在开发期间执行一次，6,923 项中通过 6,912 项，11 项失败，无跳过。与原版 `core.tap` 比对，10 个同名失败涉及标题栏、原生提示、维护窗口与目录重定位。另 1 个元数据测试单独执行断开回调，桩缺少新增变量，补齐后在 84 项定向复测中通过。最后的测试桩调整仅保留在工作区，不影响打包产品。未将定向通过折算为全量通过。

## 打包与托管机验证

在[标准 Ubuntu 执行器](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51245528868/job/158292069347)通过项目生产流程打包。独立的[Ubuntu 22.04.5 x86_64 验收机](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51245528868/job/158293649239)先无调试参数打开和关闭 AppImage，再进行工作台首启与重开检查。三次退出码均为 0，两次工作台检查均有可见窗口和渲染沙箱，主题从宣纸切换为玄墨，重开后仍为玄墨。托管机记录只用于运行验收，进程是否重启另在本地虚拟机检查。

安装包名为 `ShakeInk-0.2.0-linux-x86_64.AppImage`，260,107,637 字节。[构建输入](https://github.com/mySingleLive/shakeink-desktop/commit/735aa8bc6e56250b5cc75e87297c3145716a796c)与本地两个产品文件一致。两份下载的 ZIP 均通过 GitHub Actions 提供的 SHA-256 校验，包内清单与独立验收机清单相同。核对过 ELF x86_64、AppImage Type 2 标记、长度、版本、提交和实际包哈希。

| 校验对象 | SHA-256 |
| --- | --- |
| 旧 AppImage | `a0e0405f9fd216276be3d1e7b8f1747a64023552960eb1c8b5df3bb2f7d3bd9e` |
| 新 AppImage | `399fd60c70572172f87c71f892fff301d4ff4378507048119422c246d15ccf26` |
| Actions 安装包 ZIP | `7ac79c4205f106c6ffda634da98e2cbf9b36f673c036032e7146e3861094d271` |
| Actions 验收记录 ZIP | `8651a648d53e128ce8adaedf659ee6b2fa03dd486ea353a656d90ac9ca99d97a` |

## 本地验收方法

本地在原 Ubuntu 22.04.5 LTS x86_64 虚拟机上运行，2 个虚拟处理器、2560 MiB，Apple 芯片宿主使用 QEMU TCG。使用普通用户、独立的 Xvfb 和 Openbox、独立 D-Bus 以及新的 HOME、XDG 目录，保留桌面验收会话。通过 [verify.sh](../../evidence/release-020/linux-retest/verify.sh) 运行实际 AppImage，启用 Chromium 诊断参数 `--enable-logging=stderr --v=1`。关窗退出后在同一次脚本中重用数据目录。

[监测程序](../../evidence/release-020/linux-retest/watch.py)在启动前建立只跟踪本次进程树的内核跟踪实例，结合进程启动时刻、PID、内核退出事件、窗口状态和过滤后的诊断信息检查。以窗口管理器发出关闭请求的单调时钟时刻为界，单独核对正常退出。首次用旧包校准时因 Chromium 合并进程标题漏记 PID，诊断记录出现重启，监测数据作废。已兼容空格和空字符两种形式，首版 6 项监测自测通过，并核对原实例 PID。历史基线采用[原包复现数据](../../evidence/release-020/network-startup-local.json)。

## 本地结果

**两次独立的空配置首启和两次同目录重开均未观察到网络子进程重启。** 四次运行的工作台和主题引导均正常显示，每次只观察到一个 NetworkService PID。每个 PID 在工作台可见之前都已跨过 15 秒，保持到窗口可见至少 35 秒后再关窗。四次握手超时、网络重启和致命错误的日志计数均为 0。内核记录显示每个网络进程都在关闭命令完成后以状态 0 退出，应用主进程退出码也都是 0。

| 运行 | 主进程 PID | 网络 PID | 启动至窗口可见 | 网络进程首次采样至窗口可见 | 首次采样至请求关窗 | 关窗命令完成至网络退出 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 第一轮首启 | 7673 | 7728 | 59.24 秒 | 42.55 秒 | 77.63 秒 | 1.88 秒 |
| 第一轮重开 | 7836 | 7882 | 47.08 秒 | 31.77 秒 | 67.06 秒 | 1.50 秒 |
| 第二轮首启 | 8302 | 8353 | 53.22 秒 | 36.02 秒 | 71.22 秒 | 1.47 秒 |
| 第二轮重开 | 8403 | 8449 | 48.37 秒 | 25.88 秒 | 60.98 秒 | 1.37 秒 |

第一轮的网络检查符合预期，整体验收标记为失败。原测试按目录末级名称排查缓存，误报了 `$XDG_CONFIG_HOME/ShakeInk/GPUPersistentCache/GPUCache`。旧版验收实例在 11:07:51 已创建该路径，在 11:08:26 创建 `~/.shakeink/session`。该独立 GPU 路径在新旧两版均存在。改为只区分这个完整路径，同时要求 Local Storage、Session Storage、Cache 和 Code Cache 均在实际会话目录，新增反例检查后 7 项脚本自测通过。用同一个包重做第二轮，全部检查通过。每轮重开前后会话目录 inode 相同。第一轮原始结果保留，未改写为通过。

[进程结果汇总](../../evidence/release-020/linux-retest/verified-linux.json) · [第一轮原始记录](../../evidence/release-020/linux-retest/verified-wrXry2rJ/result.json) · [第二轮原始记录](../../evidence/release-020/linux-retest/verified-x2Ebspe8/result.json) · [第二轮进程日志](../../evidence/release-020/linux-retest/verified-x2Ebspe8/process.log) · [首启截图](../../evidence/release-020/linux-retest/verified-x2Ebspe8/cold.png) · [重开截图](../../evidence/release-020/linux-retest/verified-x2Ebspe8/reopen.png)

结果限于该包、此 Ubuntu 环境和所列观测时段。进程角色来自 /proc 采样，结合 Chromium 日志和内核退出事件判断。无法排除在两次采样间生灭且未留下相关日志的极短进程。没有使用真实模型或外网请求作验证，也没有覆盖其他发行版。

## 交付

[新 AppImage](../../../release/0.2.0/ShakeInk-0.2.0-linux-x86_64.AppImage)沿用 0.2.0，原包与原清单另存于 [本地备份](../../../release/.staging/linux-51245528868/before-linux-fix/)。仅更新[校验表](../../../release/0.2.0/SHA256SUMS.txt)中的 Linux 行。重新计算四个文件的 SHA-256 均通过。Windows 和两种 macOS 文件保持原样。[本次验收归档](../../../release/0.2.0/51245528868/verified-linux.json)仅绑定新的 Linux 文件。

本地 Ubuntu 的 `/opt/ShakeInk.AppImage` 已在原文件备份后原子替换。正式路径及备份 `/opt/.ShakeInk-0.2.0-a0e0405f.before-linux-fix` 分别通过新、旧哈希检查。替换过程中未关闭原桌面会话。后续清理时宿主上已无该 QEMU 进程，虚拟机中的临时副本未能清理，可能仍保留在 `/tmp/si-net-020r1/`。宿主的分段下载和重复包已清理。
