# 0.2.0 启动与回归专项调研

依据[上一轮虚拟机记录](../repack-20261226/05-verification.md)，Mac arm64、Intel 和 Windows 11 ARM 转译的工作集中位分别为 1108.125、1063.543、1081.188 MiB。原生 Windows 和 Ubuntu 已过内存线。Ubuntu 自动化就绪中位 65.66 秒，计时包含 AppImage 启动到真实主题及账号控件可用。不能把某一阶段的推测当成瓶颈。

[主进程](../../../../desktop/main/index.ts)等待服务 Worker 确认根目录就绪、取得 sessionData，之后再创建窗口。[服务入口](../../../../desktop/service/index.ts)先验种子、恢复根、打开 Workspaces、初始化模板、恢复转移再对外服务。[数据库打开](../../../../desktop/service/workspaces.ts)包括带租约的 PGlite、迁移、Prisma。上次仅修改 V8 启动参数效果不稳。按照 [Electron 性能建议](https://www.electronjs.org/docs/latest/tutorial/performance)分阶段量测并延迟无必要的加载，结合 [PGlite 接口](https://pglite.dev/docs/api)和锁定版本的本地实现核对初始化选项。[内存统计](https://www.electronjs.org/docs/latest/api/structures/process-memory-info)需区分私有与共享，验收继续用同一工作集求和。

上批缺陷清单包括类型 CloseOwner、RPM-12/M71-12、E-03/E-04 及菜单竞态、E-WU90、RH33-01、SN-01/03/05/08/16、SS-06、CP-07 抖动、MACREL-11 两套指定历史损坏样本缺失。后两套原件绑定固定 SHA，本地 Spotlight 及项目、临时目录初查未命中，不能删断言。先查是否可恢复指定原件。未发布、版号保持 0.2.0。

## 本轮实测

[Linux 同机分段](../../../evidence/opt020-1226/linux/timings.json)显示未改包 FUSE 启动 48.571 秒，另建 D-Bus 后 48.383 秒。解包副本 2.954 秒，PGlite 打开 0.516 秒，迁移 0.648 秒。主要差额来自压缩映像启动和读取。

[Mac 隔离诊断](../../../evidence/opt020-1226/probe2.log)基于同一应用资源和 Electron，开发启动器仅作分阶段比较。一次启动中主进程 RSS 从打开数据库前 267 MiB 到数据库打开后 501 MiB，再到初始化模板、恢复后 571 MiB，其他试次也出现百 MiB 以上瞬时缓冲。页面请求了两类列表。Worker 堆和数据库缓存参数试验仍有 1030–1063 MiB。启动门槛要求真实完成收件箱迁移、模板初始化和数据恢复，不能仅写就绪标记。

## 追加对照

在[第二组 Ubuntu 测量](../../../evidence/opt020-1226/linux/timings-perf.origin.json)中，四组均以 FUSE 挂载真实 AppImage 并打开窗口。原版 66.864 秒，仅更新运行时 18.290 秒，仅在入口顺序读取 ELF 16.116 秒，二者同时启用 8.508 秒。实验每组一次，正式结论以五轮安装验收为准。原版两组启动相差约 18 秒，不能把其中一组当作固定基准。启动优化选用顺序读与新版 Type 2 运行时，继续保留磁盘压缩、沙箱、原始窗口和账号就绪标准。

[服务线程试验](../../../evidence/opt020-1226/probe3.log)测到 530.19、400.97 和 368.31 MiB，宿主机并发负载会影响内存驻留。试验保留真实空库初始化、迁移、作者和模板写入、传输恢复及业务请求。从旧签名包隔离试跑[写入、重开](../../../evidence/opt020-1226/driver/host-old-package.json)，确认验收驱动能够以真实安装包执行用户模板写入和读回。

[旧清理清单](../../../evidence/rebuild-2026-10-19/cleanup.json)包含整个 release，保存范围没有 MACREL-11 三个指定哈希。核查项目、临时目录、项目相关归档、Git 对象、Time Machine 和本地快照，未发现原件。废纸篓无法读取。原件应包含 346,533,718 字节的 DMG 以及主二进制与 Info.plist 皆匹配的受损应用。下载其他版本或生成损坏副本不能证明历史原件通过。
