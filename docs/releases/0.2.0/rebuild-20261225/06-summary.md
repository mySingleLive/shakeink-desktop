# 玄印写作 0.2.0 重打包与验收报告

2026-12-25（北京时间） · 源码 [9a3ffe0](https://github.com/mySingleLive/shakeink-desktop/commit/9a3ffe05c915190204f893b2a4a7206a97df4eac)

**四份发行格式安装文件均已重建，在对应系统的虚拟机中通过安装和启动验收。全量回归仍有失败，建议暂缓公开发布。** 本轮未改产品源码或 master，未创建 GitHub Release。

## 交付件

使用 [release/0.2.0](../../../../release/0.2.0/) 根目录的四个文件和 [SHA-256 校验表](../../../../release/0.2.0/SHA256SUMS.txt)。apple 子目录保存同一批 DMG 的复验副本、清单和 blockmap，verification 保存本地运行证据。

| 安装文件 | 字节 | 虚拟机实测 |
| --- | ---: | --- |
| [Apple 芯片 DMG](../../../../release/0.2.0/ShakeInk-0.2.0-mac-arm64.dmg) | 241,848,900 | macOS 15.8.3、27.0.1 原生 arm64 均通过 |
| [Intel DMG](../../../../release/0.2.0/ShakeInk-0.2.0-mac-x64.dmg) | 251,122,675 | macOS 15.8.3 GenuineIntel 通过 |
| [Windows x64 NSIS](../../../../release/0.2.0/ShakeInk-0.2.0-win-x64.exe) | 206,371,333 | Windows Server 2022 通过，2025 同包复跑通过 |
| [Linux x86_64 AppImage](../../../../release/0.2.0/ShakeInk-0.2.0-linux-x86_64.AppImage) | 260,120,332 | Ubuntu 22.04.5 LTS、FUSE、Xvfb、Openbox 通过 |

两款 Mac 应用及 DMG 使用 Apple Developer Program 的 Developer ID Application 证书，团队 738DY63GV2。[四份公证记录](../../../../release/0.2.0/verification/apple.json)均为 Accepted。已装订，签名、票据与 Gatekeeper 均通过本机和来宾检查。Windows 未签 Authenticode。

## 结果如何判定

- 先卸载旧镜像、迁出既有虚拟机并清空 release。2026-12-24 17:49:48.912 UTC 四包齐备。首次目标验收启动于 18:01:25 UTC。各来宾均核对本轮来源、版本、架构及整包哈希。
- 6 台通过的标准 GitHub 托管虚拟机各完成普通启动、自动化打开和重开。共 18 次启动正常退出，工作台可见，主题更改跨进程保留。查看 [12 张截图对照](../../../../release/0.2.0/verification/comparison.png)和[验收索引](../../../../release/0.2.0/verification/acceptance.json)。实测资源为 3–4 个 vCPU、7–16 GiB 内存。托管虚拟机规格固定，本机没有启动虚拟机。
- macOS 26 因托管容量不足未执行。Windows Server 2025 首次普通启动成功，首次自动化主题检查失败，任务超时。同包复跑通过，原因尚未确定。未覆盖 Windows 10/11、其他 Linux 发行版或整机断网冷启动。自动化接管后仅渲染器离线。
- 用户授权的[公开构建分支](https://github.com/mySingleLive/shakeink-desktop/tree/build/0.2.0-vm)保留 DMG 分片及校验值。Actions 安装文件及验收附件保留期设为七天。本地文档、日志和验收副本可在附件过期后复查。旧本地虚拟机移至 `.tools/accept-local-020/`，原 Intel 工具链另行保留。

## 仍需处理的回归

| 检查 | 首轮结果 | 复核与影响 |
| --- | --- | --- |
| 类型检查 | 基础通过，完整检查失败 | Electron 图表测试第 160 行 TS2339，Element 类型缺少 title |
| 发布流程 | 17/17 | 通过 |
| 打包测试 | 49/51 | 2 项缺失历史损坏应用和未签名的 0.1.0-alpha DMG |
| 单元和集成 | 7,016/7,027 | 导入审计独立复跑通过，其余 10 项仍失败 |
| 浏览器 | 2,239/2,299 | 60 项定向复跑中 32 项通过，28 项仍失败，含 18 项 CSS 测试夹具问题 |
| Electron | 11/13 | E-03、E-04 各超时 300 秒，未记通过 |

发布前应优先复核 Windows 首次主题切换、Electron 异常路径和未通过的业务断言，处理测试类型、样本和夹具问题，再执行完整回归。若产品有变更，须重新将新产物的签名、摘要和来宾实测绑定到相应源码。详见[回归明细](regression.json)。

## 过程文档

[调研](01-research.md) → [计划](02-plan.md) → [验收用例](03-tests.md) → [实施](04-implementation.md) → [验证与运行证据](05-verification.md)
