# 玄印写作 0.2.0 发布验收报告

2026 年 12 月 23 日

**四个安装包均已生成，四个目标平台的虚拟机启动验收均通过。** 两种 Mac 的应用与外层 DMG 均使用团队 `738DY63GV2` 的 Developer ID Application 签名，四次 Apple 公证均获 Accepted。签名机和原生 Mac 虚拟机分别验证了票据与 Gatekeeper。全量业务回归仍有失败及超时，暂未放行公开发布。

**Linux 修订。** 0.2.0 的 Linux 包已按[网络进程修复与复验报告](10-linux-startup-results.md)替换。本地 Ubuntu 两轮首启和同目录重开均未观察到网络进程重启。以下原四包整组验收和历史记录中的 Linux 摘要指修复前的文件，当前 Linux 交付件以新校验表和本次独立验收为准。

## 交付文件

| 安装包 | 实际验收系统 | 结果 |
| --- | --- | --- |
| [macOS Apple 芯片 DMG](../../../release/0.2.0/ShakeInk-0.2.0-mac-arm64.dmg) | [macOS 26.7.3 arm64](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51230372558/job/158242307951) | 两台原生虚拟机均通过，没有经 Rosetta 运行 |
| [macOS Intel DMG](../../../release/0.2.0/ShakeInk-0.2.0-mac-x64.dmg) | [macOS 15.8.3 Intel](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51227662365/job/158233635035) | 只读挂载、复制应用、卸载、复验和启动通过 |
| [Windows x64 NSIS](../../../release/0.2.0/ShakeInk-0.2.0-win-x64.exe) | [Windows Server 2025 Datacenter](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51227662365/job/158233326241) | 实装后运行通过，未使用 Authenticode 签名 |
| [Linux x64 AppImage](../../../release/0.2.0/ShakeInk-0.2.0-linux-x86_64.AppImage) | [Ubuntu 22.04.5 LTS、Xvfb](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51245528868/job/158293649239) | 使用 FUSE 直接运行通过，保留 Chromium 沙箱 |

[SHA-256 校验表](../../../release/0.2.0/SHA256SUMS.txt)覆盖四个交付文件。进入 `release/0.2.0` 执行 `shasum -a 256 -c SHA256SUMS.txt` 可复核。Mac 的完整清单与增量更新文件另存于 [Apple 芯片版](../../../release/0.2.0/apple/mac-arm64/release.json)和 [Intel 版](../../../release/0.2.0/apple/mac-x64/release.json)目录。

## 验收结论与范围

四包齐备后，五台免费标准托管虚拟机实际启动程序共 15 次，全部正常退出。每台先无调试参数打开应用，再用同一安装文件验证工作台、版本、沙箱、空作品与无模型状态，切换主题后重启，均保留玄墨。全部文件与来宾记录逐包核对通过，见[整组核对结果](../../../release/0.2.0/51230372558/acceptance.json)。托管机配置固定，本机无需常驻虚拟机。

最初的 Apple 芯片 macOS 15 任务因 GitHub 容量不足取消，导致[该次工作流](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51227662365)显示失败。Intel、Windows、Linux 对应任务均成功。Apple 芯片改以同一份 DMG 在 macOS 26 [单独验收](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51229501088/job/158242191310)并再次复验，两次均通过。

**公开发布前的遗留项。** 发布流程定向测试 17/17 和两项类型检查通过。打包测试 48/51，剩余 3 项缺少特定样本。核心、浏览器和本地 Electron 回归仍有未通过项，具体见[验证记录](05-verification.md)。本次没有验证 Windows 10/11、其他 Linux 发行版或整机断网冷启动。Playwright 接管后只对渲染上下文设置了离线模式。

授权范围内仅推送[独立公开构建分支](https://github.com/mySingleLive/shakeink-desktop/tree/build/0.2.0-vm)，含已公证的 DMG 分片。GitHub Actions 附件设置保留七天，分支提交中的分片不随附件到期清除。签名私钥和公证凭据只在签名机使用。未改 master 指针，未创建 GitHub Release。

[调研](01-research.md) · [计划与审核](02-plan.md) · [测试用例与审核](03-tests.md) · [实施及代码审核](04-implementation.md) · [验证记录](05-verification.md)
