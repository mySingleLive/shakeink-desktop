# 0.2.0 构建与验收工作流独立代码评审

2026-12-29。**本轮改动通过，未发现阻断项。** 仅评审隔离目录 `/private/tmp/shakeink-rc-1229` 内生成器、本次生成的生产工作流和来宾测试。此结论不涵盖后续实际提交、Apple 回执、程序运行或最终发布放行。

## 输入与检查

| 相对路径 | 评审时 SHA-256 |
| --- | --- |
| producer.py | 4ec14fc7b91e62837a18d2aabd36eccd08311da45d63b58bde4816b894e9c620 |
| producer/.github/workflows/release-020.yml | 21d748b3bb72a095960971a638ed591723410809a5b686b517523f876bf06273 |
| producer/.github/workflows/opt-electron.yml | 73df4510391e9b09aa8a590b68e6f67bbd31c27a08d0dec673f471c71ce04474 |
| guest/generate.mjs | 46ecaa6fe97625335f248e5d69acd980cabf0bef68dc5d2a2ce5a940102af579 |
| guest/verify.test.mjs | a6b3d438698b7bca6ad020a798dc74f1fee62c03f2f03748f47822a0e15622b7 |

- 比对上轮工作流差异，用 js-yaml 解析两份生成结果，对显式 Bash 步骤执行 bash -n 共 20 段，均成功。生产触发限定本批分支和提交标记。三项生产作业依赖预检。Windows ARM64 采用同批提交和 BCJ，检查实际压缩选项。安装前后均按相同排序、相对路径、文件长度与摘要算法核对文件树。
- 生产上传目录核对安装包和 artifact.json。分片分支另含摘要与精简静态统计，stageDir 只留末级名。Apple 本地钥匙串和构建树不在生成器输出中。验收沿用隔离托管机证据目录，排除原始日志，仍需按当前轮次核对公开增量。
- guest/generate.mjs 固定模板和跨架构脚本摘要，验证五个安装包的名称、长度、文件头或尾及校验和。公共检查绑定三项原生生产任务、成功状态、提交和共同就绪时序，六个验收作业均依赖它。guest/old.tap 记录旧分支不符，guest/green.tap 记录两项合成测试通过，包含缺件、错提交、错误作业时序及分片损坏等反例。

## 执行时复核

生成器将 sourceSnapshot 当作调用方提供的标识。应保留快照与生产提交的文件差异，并核对验收提交继承相同的 package.json、锁文件、release-vm-artifact.mjs 和 release-guest-accept.mjs。Mac 同机比较仍依赖固定历史基线可下载。基线不可用时应记录检查受阻。

## 本机归集脚本追加评审

对 docs/evidence/rc-20261229/pipeline 中五份脚本进行静态审阅，按从主仓启动、W 与 E 为绝对路径、Node 24 的条件核对。未执行脚本。

- assemble-native.py 校验生产提交、架构、版本、分片连续性、总长度、SHA-256 与裁剪报告。package-reg.sh 先准备签名应用的测试 ZIP 与独立 PDF 测试目录，再将打包测试退出码写入 package.exit 并原样退出。NI-PDF15 既有本地样本和原始日志应留在隔离环境。
- check-mac.sh 第 11、30 行的首次版本允许复用已有目标，且通配符可匹配多次构建。此次检查时两种架构各只有一个 staging。重试时应将目标与本次签名源逐字节比对，存在多份静态报告时先确定对应批次。
- ready.sh 第 11–29 行的首次版本只检查 PDF 结果存在，重新生成清单时未和三份非 Mac 来源摘要逐一绑定。共同就绪前须核对 PDF 成功、架构、三份构建元数据里的名称、版本、提交、字节和 SHA-256，防止中途替换或旧证据造成误判。后续公共检查另核对生产任务完成时间。
- stage.sh 使用独立索引和允许路径清单。首次提交可沿用生产索引。若更换产物再试，应从对应生产提交重新准备索引，避免旧分片混入；推送前核对实际提交增量。

## 修订复审与 Apple 芯片镜像续做

**静态复审通过。** check-mac.sh 增加签名源与目标镜像、发布清单逐字节核对，静态报告限制为唯一匹配。ready.sh 在写入最终时间前核对三份构建元数据、两份 Apple 清单、PDF 结果、资源、架构及五项最终 SHA-256 与长度。stage.sh 从本批生产提交重置隔离索引，避免旧分片残留。此前三处意见已处理。

1. resume-arm.mjs 从本批 arm64 隔离树工作目录启动，锁定原应用所在 staging。再次预检 Developer ID Application 与团队、验证原应用签名及内嵌原生对象、强化运行时、架构、票据和系统信任，要求 0.2.0 及 653 项工程资源。镜像工具摘要与锁定的 dmg-builder/out/dmgUtil.js 一致，运行时应确保未设置 CUSTOM_DMGBUILD_PATH 覆盖该工具。
2. app-builder-lib/out/macPackager.js 中 packMacTargets 对 prepackaged 输入沿用指定应用，单独生成镜像。正式配置启用镜像签名，[finalizeMacRelease](../../../../scripts/macos-release.mjs) 对 DMG 执行公证、装订、签名链与时间戳检查，挂载后复验内部应用及其资源。开发证书或临时签名不能通过上述校验。仍需按本批实际四份公证结果和产物复验判断。
3. reject.sh 仅修改隔离副本的许可证文件，另造未签名镜像，分别要求系统签名检查和项目验证器拒绝，随后复核原应用完整性。两项负例单列，MACREL-11 保留原始判定。本次复审未执行脚本或提交公证。

## 已提交镜像的公证恢复

**complete-apple.mjs 静态复审通过。** 对已取得 Apple 提交 ID 的同一镜像，脚本重新预检团队与凭据，仅接管当前文件的提交环节。Apple 的 info 与 log 都需返回相同任务号、文件名与 Accepted 状态，公证日志的 SHA-256 还需匹配查询前后两次读取的原始镜像。任何一项不符、服务仍在处理至轮询耗尽或查询异常均终止该流程。此处沿用默认钥匙串；若另行指定钥匙串，查询需同步传递该参数。

脚本向 [finalizeMacRelease](../../../../scripts/macos-release.mjs) 返回真实 info 响应，原装订、票据验证、系统信任和包内应用复验继续由正式工具执行。查询证据中的摘要属于装订前提交件，交付清单以装订后最终字节重算。该评审未发起网络请求、运行公证脚本或判定本次任务已获接受。
