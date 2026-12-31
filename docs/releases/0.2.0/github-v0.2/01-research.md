# 玄印写作 v0.2 · GitHub 发布调研

2026-12-26（北京时间） · 桌面版 · 等待[发行注记](02-release-notes.md)审核

**四个候选包都与构建记录一致，整体验收尚未通过。** 建议先以 GitHub 预发布版提供同一批文件，保留标签和标题 `v0.2`。如决定按正式版发布，使用同一份已披露限制的文案，并设为 Latest。预发布版不会取代正式版 `v0.1` 的 Latest 标记。审核前不创建标签、草稿或公开附件。

## 发布对象与源码

| 项目 | 核对结果 |
| --- | --- |
| 目标 | [mySingleLive/shakeink-desktop](https://github.com/mySingleLive/shakeink-desktop) 是公开的桌面仓库。已登录的[发行列表](https://github.com/mySingleLive/shakeink-desktop/releases)只显示 v0.1，未见 v0.2 草稿。 |
| 比较基线 | [v0.1](https://github.com/mySingleLive/shakeink-desktop/releases/tag/0.1) 的实际标签是 `0.1`，指向 `6f9811d`。新标签严格使用 `v0.2`。两次源码之间共有 135 个提交，含合并提交。 |
| 标签目标 | [本批次构建清单](../../../../release/0.2.0/verification/ready.json)指定的源码快照 `641362301a1cbab8516f372f1c3436b17f45e95c`（S2）。其父提交是远端 `master` 的 `9a3ffe0`。快照中的 package.json 和锁文件均为 `0.2.0`。 |
| 交叉验证 | [实际构建任务](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51725578257)对应提交 `f4246ec`。本地比对 S2 与该提交，差异仅有四个 GitHub Actions 工作流文件。S2 包含打包裁剪、图像处理按需加载及 Windows PDF 路径修正。 |
| 推送范围 | `git ls-remote` 只见 `0.1` 标签。仅向 `refs/tags/v0.2` 的 SSH 推送预演返回 `[new tag]`。使用现有 S2 提交，不提交工作区、不移动 master 或构建分支。 |
| 发布渠道 | GitHub 连接器确认有写权限，但没有 Release 上传接口。本机 `gh` 返回 HTTP 401。Chrome 已登录，并显示新建和编辑 Release 入口，可用网页发布。 |
| 官网 | 当前网站工作区的 `src/lib/releases.ts` 固定到 `0.1`，并只列出 Apple 芯片和 Windows。仅发布 GitHub 不会更新这份配置。本次不改官网或旧 Release。 |

## 发行注记取材

| 读者关心的变化 | 核对依据 |
| --- | --- |
| 把已有稿件带入工作台，选择是否用模型整理资料 | [文件与目录](../../../novel-import/13-summary.md)、[导入和重试](../../../650-import-resilience-verification.md)、[文件预览](../../../657-import-file-preview-verification.md)、[原文依据](../../../669-import-fact-review-verification.md) |
| 梳理时间与人物关系 | 世界线提交 `9f14dfb`、`1e9a337`、`9dca205`、`052627a` 中与视图、筛选、编辑有关的变更，以及[关系画布实测](../../../676-relationship-canvas-verification.md) |
| 就地改稿，处理图表，调整阅读版面 | [正文选区](../../../612-selection-ai-toolbar-product.md)、[工具栏定位](../../../698-selection-toolbar-below-selection-verification.md)、[图表工具](../../../702-diagram-ai-functions-verification.md)、[阅读设置](../../../611-chapter-reader-verification.md) |
| 本地模型和图文对话 | [本地模型验证](../../../620-custom-local-llm-verification.md)、[图片附件](../../../684-chat-image-import-verification.md)、消息编辑提交 `f220656` |
| 平台覆盖 | 对比上一版四个附件，本次首次提供 Intel Mac 与 Linux x86-64 安装包。旧版还有两个 ZIP，本次没有对应的独立便携包。 |

## 唯一上传清单

交付目录为 [release/0.2.0](../../../../release/0.2.0/)，批次 `20261225c`。四包共 764,304,801 字节，约 728.9 MiB。逐项重算 SHA-256，并与构建清单的字节数、摘要及 [SHA256SUMS.txt](../../../../release/0.2.0/SHA256SUMS.txt) 对照，一致。每个文件都小于 [GitHub 的单文件限制](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases)。

| 文件 | 字节数 | SHA-256 |
| --- | ---: | --- |
| `ShakeInk-0.2.0-mac-arm64.dmg` | 201,444,311 | `fe396048c9902ec385522e12b3a6d038102982a962db3c6cd2a0a8519c8eb720` |
| `ShakeInk-0.2.0-mac-x64.dmg` | 210,714,381 | `fb7c63f1d231b19396d66f7950e1ebbb4d760e97e837a67ea670042ccb5bad4b` |
| `ShakeInk-0.2.0-win-x64.exe` | 178,524,059 | `04fb2cdd6e17b174b92bca88c0e082edeca92629b5203732e7156aa28bd77b43` |
| `ShakeInk-0.2.0-linux-x86_64.AppImage` | 173,622,050 | `11396295bbc7e83721fe82eacc12aab563a1a7626be3c6be18f948732482401e` |
| `SHA256SUMS.txt` | 384 | `6d3574c73fea2bf403c3b03c0b80da33935af7d7e62f5008286b212eba15f839` |

单独的 `.exe.zip` 解压后与 EXE 逐字节相同，另含 `__MACOSX` 元数据，未列入构建清单。排除该文件、Apple 子目录中的重复镜像及更新元数据、验证日志、截图和内部报告。

## 验收结果与公开范围

本次重新检查了包类型、架构、字节数、摘要及两个 DMG 的外层签名。下表中的系统运行结果来自[最终验收记录](../../../../release/0.2.0/verification/acceptance.json)和[本批次报告](../slim-release-20261225/06-summary.md)，没有沿用旧包的通过结论，也没有重新跑完整测试。

| 平台 | 已确认 | 仍有限制 |
| --- | --- | --- |
| macOS 两种架构 | DMG 外层严格签名检查通过。[Apple 记录](../../../../release/0.2.0/verification/apple.json)显示两个应用和两份 DMG 均获公证。 | 两种架构在托管测试中内存中位数均超过内部 960 MiB 目标。与瘦身前同版包对照未见回退。 |
| Windows x64 | NSIS 文件包含 x64 程序，未做 Authenticode 签名。Windows 11 ARM64 模拟 x64 安装成功。 | Windows Server 2022 / 2025 的主进程 ID 与测试预期不一致。Windows 11 ARM64 模拟环境中关闭窗口后返回 1。不能据此判断原生 Windows 11 x64 的表现。 |
| Linux x86-64 | Ubuntu 22.04 x64 托管测试通过。 | 本地 2 核、2.5 GiB 的跨架构模拟环境启动超时。 |

构建与签名检查通过，四平台整体验收与全量回归均未通过。S1 首轮核心测试 7,109 / 7,111，浏览器测试 2,233 / 2,300，Electron 10 / 13（1 失败、2 取消）。基线比对和个别重跑结果见[详细验证](../slim-release-20261225/05-verification.md)。S2 做了增量验证与打包，不能将 S1 数字当作 S2 全量通过的证明。

## 审核后的执行顺序

1. 复查远端同名标签、Release、草稿和本地文件。仅推送指向 S2 的附注标签 `v0.2`，核对远端标签解析后的提交。发现同名冲突时不覆盖。
2. 使用已有标签、标题 `v0.2` 和用户核准的 Markdown。按照审核选择设置正式版或预发布版。依照[GitHub 发布流程](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository)核对仓库是否启用不可变发布。
3. 按用户指定顺序发布后上传以上五项。若启用了不可变发布，须在同一 Release 草稿中附齐文件再公开，避免发布后锁定而无法补传。
4. 回读公开页面和 [Release 附件接口](https://docs.github.com/en/rest/releases/assets)，核对标签、文案、发布类型和五项附件的上传状态、名称、字节数、SHA-256。返回 Release 链接与逐包下载链接。
