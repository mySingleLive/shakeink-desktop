# Windows 11 ARM 再调研与双架构公证续办

本轮延续 0.2.0 的全部硬门槛。原始 [Windows 11 ARM](../../../../.tools/opt020-1226/previous-release/0.2.0/verification/measurements.json) 空数据根就绪中位 10.158 秒，工作集 1081.19 MiB，有单次 1246.11 MiB。初始化转入[嵌套线程](../../../../.tools/opt020-1226b/previous-release/0.2.0/verification/measurements.json)后约 15.70 秒与 945.91 MiB，转入[一次性进程](../../../evidence/opt020-1226c/preliminary/measurements.json)后约 17.06 秒与 803.54 MiB，旧根重开只需 6.96 秒。宿主机不同，无法用这三组中位数直接推断子进程消耗了 6.9 秒。

[微软的 ARM 转译说明](https://learn.microsoft.com/en-us/windows/arm/apps-on-arm-x86-emulation)说明 x64 指令块在 ARM64 上经动态翻译并有模块缓存。保留同一个 x64 安装包、Windows 11 ARM Enterprise 真机型虚拟机以及原生 x64 对照。根据 [Electron 性能指南](https://www.electronjs.org/docs/latest/tutorial/performance)先按阶段测量。应用入口在普通工作线程确认目录之前不会打开主界面。新目录额外涉及种子检查、IPC、PGlite 加载、迁移、作者与模板、列表读取和数据库关闭。现有空库种子必须保持纯净，不能嵌入业务库、把未迁移的目录标为完成或提前触发计时终点。

使用[独立的只读权限工作流](../../../evidence/opt020-1226d/win-time.yml)在 Windows 11 ARM 虚拟机取原 SHA 的 NSIS，静默安装后对原始程序、带时间戳的临时安装副本和恢复原始文件后分别运行。每次使用空测试目录，另重开同一目录。记录的仅为阶段编号、相对时间与工作集，探针只在临时工作目录生效，验收使用原始安装包。

再次检查时本机签名身份有效，公证历史可查。优先完成第三轮已编译应用的签名、公证和装订以便运行先前缺失的回归。若发布源文件变化，重新冻结源码，完成第四轮全部平台构建和验收。旧样本按原哈希找回，禁止以自动生成的替代品通过历史测试。

[Windows 11 ARM 分段实测](../../../evidence/opt020-1226d/timing-trace.json)来自 [51970129000](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51970129000)。原始首轮 22.225 秒，带记录三轮 19.009、14.848、15.074 秒，重开 6.586 秒，恢复后 14.792 秒。第三个插桩样本从创建子进程到入口 191 ms、加载子入口模块 941 ms、验证种子 190 ms、PGlite 打开 2420 ms、迁移 4386 ms、作者与登记约 769 ms、模板 1020 ms、发起关闭至进程结束 218 ms。窗口出现到目标控件可见 1836 ms。第二个插桩样本打开 2403 ms，迁移 4229 ms。重开只需 901 和 91 ms，仍需 1110 ms 初始化模板。多处都受转译或磁盘成本影响，不能把差值归给某一条语句。

主入口第 3 号标记有重复匹配，未插入，不据此单独估计该段。已核对入口无严格模式指令前缀，实际插入的调用均位于语句块内。诊断同步记录有扰动，恢复时未单独比对还原的两份 JS 摘要。这些数据不参与正式判断。

## 原生 NSIS 首轮异常

前两次干净安装均未生成可启动程序路径。[第二次诊断](https://github.com/mySingleLive/shakeink-desktop/actions/runs/51973473892)显示安装器退出码为 0，安装目录下只有卸载器一个 EXE。上游 [electron-builder #9983](https://github.com/electron-userland/electron-builder/issues/9983) 记录特定 7-Zip ARM64 分支过滤器与安装器内 Nsis7z 解码器不兼容时可能漏掉 PE。本项目锁定 26.15.3，本地 archive.js 允许以 ELECTRON_BUILDER_7Z_FILTER 显式选择 BCJ。需验证归档、压缩参数及实装结果，单看退出码会漏报。
