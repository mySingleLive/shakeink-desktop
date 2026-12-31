# 0.2.0 构建记录

[方案评审](02-plan-review.md)和[用例评审](03-tests-review.md)通过后，于 UTC 2026-12-29 02:28:03 开始清理。旧目录内的 Finder 元数据移入隔离目录，移除空暂存目录，确认 release 下零条目。未删用户源码、其他批次归档或虚拟机磁盘。见[清理证据](../../../evidence/rc-20261229/clean.json)。

## 源码与工具

在隔离仓库中从 9a3ffe0 创建产品快照 `226f434b9d47eb4cdc15874ddc659fd1e0f7309a`。保留当前树内产品改动和本次构建、验收所用脚本，逐项[核对增量](../../../evidence/rc-20261229/changes.sha256)。构建用的迁移表 routes 已与本地逐值比较一致，未公开本地额外记录和测试材料。另用完整本地树跑源码回归。生产提交 `ca0521635050cc0fdae39b93b09fc6515731614c` 只新增或替换两份工作流。没有修改业务逻辑、安装版本、项目配置或主仓索引。

- Node 24.18.0，Electron 44.6.0。首次本地探测早于依赖复制完毕，报缺 Prisma engines。复制结束后重新生成并对隔离快照执行类型检查通过。Intel 工具从 Node 官网取得并核对 SHA-256。Electron 安装器识别 Rosetta 并默认回退到 ARM，终止该下载，改用 npm 镜像中的官方发行文件并核对 Electron 包内 checksums.json。Intel ZIP 的 SHA-256 为 `25076a029742bb6bc4a1110db208658837c9febb0688a6f34acddcc645bdfb45`，[运行库检查](../../../evidence/rc-20261229/verified-intel-runtime.txt)同时确认 x64 Sharp 和 libvips。
- Mac 两棵隔离树分别执行 Apple 预检、generate:test、npm run build、node scripts/package-desktop.mjs --dmg。正式包保持 Developer ID 和公证强制开启。Windows ARM 先验证[默认设置缺少 BCJ](../../../evidence/rc-20261229/bcj-red.txt)，再验证[开启后的压缩参数](../../../evidence/rc-20261229/bcj-green.txt)，并在原生 Windows 构建机重复检查。
- 复用上一批已归档的生产与来宾工作流，将 Windows ARM 的修复任务合入[同次生产](https://github.com/mySingleLive/shakeink-desktop/actions/runs/52433950118)。[Electron 源码回归](https://github.com/mySingleLive/shakeink-desktop/actions/runs/52433950147)独立运行。验收工作流对缺包、混用来源和不完整生产任务设置拒绝条件。本批变更见[代码评审](04-code-review.md)。

## 归集和镜像

[生产任务记录](../../../evidence/rc-20261229/producer-jobs.json)含三个原生构建和一次传输预检，四项均成功。Git SSH 取回时单路不足 30 KB/s，改用系统已配置的 HTTP 代理从同一 GitHub 仓库通过 HTTPS 取回公开分片，核对全部远端提交号、各片顺序、体积与发行包 SHA-256。[归集脚本](../../../evidence/rc-20261229/pipeline/assemble-native.py)同时检查两页 PDF 像素、201 项资源、三项资源负例、双语、裁剪量、ARM BCJ 及 Linux XZ。Windows ARM 记录了 4,017 项安装前文件的路径、长度和内容组合摘要，供安装后逐项核对。

ARM 应用首次发布构建已正常签名、公证、装订和验签，生成镜像时遇到 DMG 工具下载过慢。通过本机现有代理获取 electron-builder 锁定的同版 dmg-builder 1.2.5，校验官方 SHA-256 后停止旧下载。从同一份已签名应用[继续生成 DMG](../../../evidence/rc-20261229/pipeline/resume-arm.mjs)，再次检查启动文件、团队、签名、票据、架构和 653 项项目资源。使用 electron-builder 的 prepackaged 参数和项目原有 finalizeMacRelease 继续镜像签名、公证、装订与完整复核。Intel 工具同样从锁定版本预取。

[本机复核](../../../evidence/rc-20261229/pipeline/check-mac.sh)对两份镜像分别核对清单、逐字节比对源、只读挂载、拷出后卸载、验证签名和票据，运行合成 PDF 正反例。独立评审提出的同名报告、旧文件及多次构建混用风险已处理。[共同检查](../../../evidence/rc-20261229/pipeline/ready.sh)核对源摘要、四项公证、三个原生生产任务、五份文件和报告，最后记录时间。[验收提交](../../../evidence/rc-20261229/pipeline/stage.sh)以同一个构建提交的文件树为起点，只允许新增本轮校验输入、两份 DMG 分片和验收工作流。

## 公证续办

两个架构的应用均由 electron-builder 报告签名和公证成功。外层 DMG 的 notarytool submit --wait 在返回完整结果前两次异常结束。ARM 的诊断记录为 EXC_BAD_ACCESS。按原提交编号查询时均仍处于 In Progress。保留[首次查询](../../../evidence/rc-20261229/apple-x64-history.json)，不将其作为成功凭据。没有更改证书、应用或镜像内容。分别将原签名 DMG 的逐字节副本以 Apple 非加速通道提交，分开上传和状态查询。

[续办程序](../../../evidence/rc-20261229/pipeline/complete-apple.mjs)使用官方工具取得指定提交的 info 和 log。两者都需 Accepted，日志内容、任务号、名称和装订前 SHA-256 必须与本次输入一致，之后交给项目原有流程装订和验签。最终公开校验和以装订后的文件为准。首次与补传的装订前 SHA-256 如下。

| 文件 | 装订前 SHA-256 |
| --- | --- |
| mac-arm64.dmg | `1a5720f60830857bc58f61e8c3d3fffc82af3eda0fded31b858de7883fd31b89` |
| mac-x64.dmg | `6c850bb61d32e2026257b139e701a5c29189b098d2fb0ea32784ee25691440ef` |

测试和负例使用单独目录。旧版受损样本不在清理目录中。新制负例篡改应用副本中的许可文件并单独生成未签名镜像，验证后重新检查未修改的签名应用。未把临时 ZIP、负例或签名材料加入安装包。
