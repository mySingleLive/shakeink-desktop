# 623 修复方案独立审核（v1 → v2）

> 审核对象：`docs/623-window-load-failure-plan.md` v1。
> 审核方式：独立子代理（verifier），只读核对源码 + **独立 Electron 44.6.0 探针实测**。
> 结论：**不通过**（3 项阻断级 + 8 项其它必须修正）。v2 已逐条吸收。

## 阻断级（实测证伪 v1 核心假设）

| # | v1 假设 | 审核实测 | v2 处理 |
| --- | --- | --- | --- |
| 1 | `did-finish-load` 可作为成功信号复位 | 失败时同样触发；按 v1 状态机 **7825 次自动重载 / 6 秒 / 对话框 0 次** | **取消自动重载**；不做成功复位；按主文档导航去重（§2.4） |
| 2 | 守卫 catch → 空 500 可接受 | 守卫会**消灭 `did-fail-load`**，主文档变空白页，诊断与恢复全失效；500 + HTML 正文实测可正常渲染 | 守卫对文档请求返回 **500 + 中文说明页**（§2.1/§2.2），与 `static-ui` 兜底共用同一构造器 |
| 3 | `did-fail-load` 是唯一失败入口 | **协议未注册时完全不产生 `did-fail-load`**，只有 `loadURL` 拒绝；`index.ts:504` 的 `void createWindow()` 无 `.catch`，拒绝被吞、窗口留在错误页而应用存活（与调研候选 #2 完全吻合） | 显式捕获 `loadURL` 拒绝并入同一恢复入口；补 `.catch`（§2.5） |

## 其它必须修正

| # | 意见 | v2 处理 |
| --- | --- | --- |
| 4 | 主窗口自动重载会经 `did-start-navigation → releaseOwner()` 取消作品锁交接、重建草稿会话、中断 AI 响应 | 不自动重载；对话框文案如实告知「重新打开」的后果（§3） |
| 5 | `app.getPath("logs")` 不受 `SHAKEINK_TEST_ROOT` 约束，E2E 会污染真实用户日志 | 隔离根下 `app.setAppLogsPath(join(isolatedRoot,"logs"))`（§2.6） |
| 6 | `origin` 对 `shakeink:` 恒为 `"null"`；pathname 含小说/场景 ID 与文件名 | 只记录路径形状分类，不记录原始 pathname（§2.1/§2.6） |
| 7 | 兜底页边界过宽（任何 `.html` 都会拿到说明页）；应保持 404 语义与更严 CSP | 仅主文档 `pathname === "/"`；状态码 404 + HTML 正文；`script-src 'none'`；403 分支不动（§2.3） |
| 8 | `tests/electron` 不被任何脚本执行；E2E 断言与守卫/钩子互相矛盾 | 新增 npm 脚本 `test:electron`；钩子区分「守卫外抛出（真实网络失败）」与「守卫内抛出（说明页）」；测试态用 `SHAKEINK_TEST_LOAD_FAILURE_CHOICE` 替代原生对话框（§2.7/§5） |
| 9 | `render-process-gone` 自动重载超出范围且会二次 `releaseOwner` | 崩溃只记录诊断（§2.4） |
| 10 | 原生对话框与仓库「React 提示宿主」约定冲突；缺按钮索引映射与窗口销毁兜底 | 登记例外依据、固定按钮映射、父窗口销毁回退（§4） |
| 11 | 未登记台账；`exiting` 在主窗口不存在（应为 `quitting`/`closingFlow`） | `shouldSkip` 覆盖 `closingFlow`/`quitting`/`migrationHandoff?.pending`/`workLease?.pending`；台账条目随验收登记 |

## 审核确认无误的部分

- Electron 44.6.0 API 名称与事件签名（`did-fail-load(event, errorCode, errorDescription, validatedURL, isMainFrame, …)`、`render-process-gone(event, details)`、`protocol.handle`、`dialog.showMessageBox`、`app.getPath/setAppLogsPath`、`webContents.reload()`）。
- 三处 `protocol.handle` 行号、全仓无 `did-fail-load`、`render-process-gone` 仅 2 处。
- 隔离根下 `app.setPath("userData", bootstrapPath)`（`index.ts:96`）早于单实例锁（`index.ts:992`），隔离启动不与用户实例争锁。
- 方向本身（处理器永不抛出 + 失败可诊断 + 用户可决策恢复）成立。

## 审核未验证项

- `_electron` E2E 的实际可运行性（仓库无先例）。
- 崩溃后 `reload()` 的确切恢复行为（探针超时）。
- 触发点本身（方案如实标注待确证）。
