# 启动优化实施

[诊断](07-windows-arm-research.md)表明，Windows 11 ARM 转译路径的数据库、入口模块、进程和界面都有耗时。按[方案](08-windows-arm-plan.md)新增 ARM64 原生分发。保持 x64 主包、x64 转译兼容性检验和其他原有平台。用户选择对应架构安装包，不给 x64 用户附加一套运行时。本次没有修改启动业务、数据库迁移、加密、存储结构、窗口逻辑或验收采样时点。

- [安装包采集](../../../../scripts/release-vm-artifact.mjs)新增 win-arm64，要求暂存目录唯一且匹配目标。区分 NSIS 引导程序和实际安装的可执行文件，拒绝混用旧目录。
- [虚拟机验收](../../../../scripts/release-guest-accept.mjs)新增 Windows 11 ARM64 原生目标，核对系统、驱动、主进程和真实安装的 PE 架构。图片处理前后对比模块清单，确认 Sharp 和 libvips 在应用安装路径内真实加载，排除重定向目录和错架构。新增五轮 ≤10158 ms 检查。保留原五机所有标准。
- [同机对比](../../../evidence/opt020-1226d/crossover.cjs)在原生正式样本之后运行。相同应用 ID 可能触发旧版卸载，先保留经文件树摘要复核的 ARM 安装副本。用同批 x64 安装包独立安装后核对实际进程链、可执行文件和目录树。交替五轮空目录，另在隔离目录检验 x64 创建中文模板、ARM64 读写、x64 再读和每次正常退出放锁。
- [构建任务](../../../evidence/opt020-1226d/producer.yml)固定 Node 24.18.0、Electron 44.6.0、0.2.0 和原有锁文件。三套非 Mac 产物均在原生虚拟机编译，Mac 在本机用匹配的 Node 与 Electron 编译。所有平台都从[同一源码快照](../../../evidence/opt020-1226d/source.commit)出发，临时的[构建提交](../../../evidence/opt020-1226d/producer.commit)只有工作流差异。该轮相对上轮只改两份验收脚本及两份测试，未改变产品执行代码。
- [共同验收](../../../evidence/opt020-1226d/verify-final.yml)保留四包输入格式，额外输入绑定同一就绪时间、源码、构建提交和 ARM64 版本的单独摘要。两份 Mac 应用及 DMG 仍使用 Developer ID Application 身份签名、公证、装订和系统信任验证。单机探针与正式验收分开。

[用例](09-windows-arm-tests.md)经独立方案和测试审查。[首批红灯](../../../evidence/opt020-1226d/red.tap)包括 ARM64 采集、身份、启动边界。[Sharp 红灯](../../../evidence/opt020-1226d/red-sharp.tap)验证加载证明。独立代码审查后补齐[重定向目录与混合暂存反例](../../../evidence/opt020-1226d/red-review.tap)，[最终定向 41/41](../../../evidence/opt020-1226d/green-review.tap)。

## 修正 Windows 11 ARM 安装器

[原生首包](../../../evidence/opt020-1226d/producer-metadata.json)使用默认压缩选项。安装器即使返回 0，也会漏掉主程序，见[安装失败记录](../../../evidence/opt020-1226d/smoke-outcome.json)。保留这份失败包的摘要并排除分发。主程序的数据块明确标注 [ARM64 LZMA2](../../../evidence/opt020-1226d/filter-out.log)。

[修正构建](../../../evidence/opt020-1226d/repair.yml)仅对 Windows ARM64 配置环境变量 `ELECTRON_BUILDER_7Z_FILTER=BCJ`。在 Windows 11 ARM 上使用 ARM64 Node 24.18.0、项目锁文件和同一生产提交。依赖安装和测试资源准备完成后，先核实锁定的 app-builder-lib 实际压缩参数含 `-mf=BCJ`，再执行 `npm run package`。后续重建该架构应复用这个环境与校验，直接沿用未设置变量的旧流程会复现缺件风险。[参数用例](../../../evidence/opt020-1226d/filter-test.cjs)分别保留[原配置失败](../../../evidence/opt020-1226d/filter-red.log)及[新配置通过](../../../evidence/opt020-1226d/filter-green.log)的结果。

[修正任务](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51974340788)生成的安装包为 180,207,768 字节，仍小于 206,371,333 字节上限。对打包前目录用[相同算法](../../../evidence/opt020-1226d/tree-proof.js)把相对路径、长度与每个文件的 SHA-256 按确定顺序组合，得到 [4,017 项摘要](../../../evidence/opt020-1226d/payload.json)。安装后排除由 NSIS 现场产生的卸载器，再逐文件复算。额外要求真实 PE、Sharp 和服务入口存在，拒绝符号链接。同批四个基本包按原流程验证，补充包记录自身任务号与原生产提交，两个清单共用就绪时刻。

主程序解压前后的对照只读取 NSIS 内嵌的 app-arm64.7z 文件表。新旧两包内主程序的逻辑长度均为 226,472,448，CRC 均为 5569740C，[修正归档](../../../evidence/opt020-1226d/filter-fix.log)变为 BCJ LZMA2。CRC 仅辅助定位，正式验收使用 SHA-256。

[独立预验](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51975412924)通过实际安装、全部文件校验、PE、原生 Sharp、离线启动和交叉读写。[原始测量](../../../evidence/opt020-1226d/probe4-outcome.json)的五次空根中位 7.553 秒、660.58 MiB，同台交替的原生中位 6.289 秒，x64 转译中位 14.629 秒。该轮早于共同就绪，仅用于诊断。
