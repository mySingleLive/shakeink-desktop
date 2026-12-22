# 670　Chromium 启动缓存验证

2026-12-21 在 macOS、Node 24.11.1、Electron 44.6.0、Chromium 152.0.7977.130 上验证。方案、用例和实现均完成独立审核。

## 复现与修复

出错路径为会话目录下的 `Shared Dictionary/cache`。[Chromium 共享字典说明](https://chromium.googlesource.com/chromium/src/+/main/services/network/shared_dictionary/README.md)介绍了这一 HTTP 功能的磁盘缓存。最小程序中，提前绑定会话路径时可正常建立索引，推迟到 ready 后绑定时可复现异常。完整项目即使在 ready 事件前设置路径也出现过错误。实测支持问题与共享字典初始化相关，无法据此断定具体的底层时序或权限原因。

macOS 同步启动入口合并 `CompressionDictionaryTransport` 到禁用列表，保留应用已有的目录验证、窗口沙箱和日志。未清理用户目录，未修改其他平台配置。桌面工作台阻止 HTTP(S) 网页请求，主进程模型请求仍由 Node 处理。

| 真实 Electron 场景 | 修改前 | 修改后 |
| --- | --- | --- |
| 隔离库初启，字典缓存目录不存在 | 目录创建失败两次，随后结构和缓存创建错误各一次 | 0 条缓存错误 |
| 同一隔离库再启，有空缓存目录 | 索引写入失败两次，随后结构和缓存创建错误各一次 | 0 条缓存错误 |
| 正常配置下运行 `npm start` | 曾出现索引写入失败和缓存创建错误 | 未观察到上述警告，主窗口可见，尺寸为 1440 × 940 |

## 执行记录

- `node --disable-wasm-trap-handler scripts/build-desktop.mjs` 和 `node node_modules/typescript/bin/tsc --noEmit` 通过。构建时 Node 仍提示 database-seed.ts 未声明模块类型。
- `node --disable-wasm-trap-handler --import tsx --test --test-concurrency=3 tests/unit/chromium-cache.test.ts tests/unit/*startup*.test.ts tests/integration/*startup*.test.ts` 最终 153/153 通过。初次运行 4 项因恢复窗口模拟的 Electron 缺少日志路径失败，补齐隔离日志目录后重跑。原有断言保持不变。
- `node --disable-wasm-trap-handler --import tsx --test --test-force-exit tests/electron/chromium-cache.test.ts` 最终通过。核对工作台文档和桥接、渲染进程的系统沙箱、既有禁用项、实际会话目录与跨重启的 localStorage 值。Playwright 在加载器中设置自己的禁用列表，测试直接读取主进程最终值。
- 加跑 `tests/electron/window-load-recovery.test.ts` 时，E-01、E-02 正常通过。模拟页面加载失败时 E-03 在退出清理环节超时，E-04 的隔离进程也需要外部结束。使用单独的测试副本在断言后退出临时进程，E-03、E-04 页面及日志断言均通过。未将它们计为正常退出通过，未修改这两项测试或产品退出行为。未重跑全仓用例。
- 正常启动后另有业务请求提示 `changed metadata` 和作品目录锁需要恢复。未手动改动作品锁。本次验证未涉及模型服务或作品导入。
