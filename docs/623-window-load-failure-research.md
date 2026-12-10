# 623 AI 对话处理中切换侧栏导致窗口变成 Chromium 错误页 · 调研

> 状态：调研进行中。已定性「是什么」，触发点**尚未确证**（应用当前没有该类失败的诊断与日志）。
> 诉求来源：2026-12-08 用户验收截图（AI 对话处理中来回点击左侧导航项后，窗口整页变成 "This page couldn't load / Reload to try again, or go back."）。
> 流程：调研文档 → 修复方案（含独立审核）→ 代码修复 → 测试（含 E2E）。

## 1. 现象与现场证据

| 观察 | 结果 |
| --- | --- |
| 截图内容 | Chromium 错误页：警告三角 + "This page couldn't load" + "Reload to try again, or go back." + Reload / Back 按钮；深色背景 |
| 截图尺寸 | 1888×1432（宽高比 ≈ 1.32） |
| 应用主窗口尺寸 | 3008×1595（宽高比 ≈ 1.89）——**与截图不符** |
| 应用辅助窗口尺寸 | 根迁移窗口 680×540（1.26）、根维护窗口 680×510（1.33）——**接近截图比例** |
| 当前窗口标题 | 空（正常应为「玄印写作」） |
| 渲染进程 | 存活，RSS 77–90 MB（非内存膨胀） |
| 系统崩溃报告 | `~/Library/Logs/DiagnosticReports` 今日**无任何 Electron 报告**（只有早前 node 测试进程的报告） |
| 系统内存压力 | 近 90 分钟无针对本应用的 jetsam 记录 |
| 构建产物 | `out/index.html`、`out/_next/static` 完好（03:22 构建） |

## 2. 判定：这是主框架「网络级加载失败」页

用独立 Electron 44.6.0 探针（`/tmp/electron-page-probe`）逐项验证，结论明确：

| # | 机制 | 探针结果 | 是否产生截图那页 |
| --- | --- | --- | --- |
| A | 渲染层 `location.assign()` 被 `will-navigate` 拦截 | `will-navigate` 触发并取消；文档与标题保持不变 | **否** |
| B | 渲染层 `location.reload()` 被 `will-navigate` 拦截 | 同上，文档保持 | **否** |
| C | **协议处理器抛错**（主框架请求） | `did-fail-load` = `ERR_UNEXPECTED (-9)`，`isMainFrame: true`；文档变为 `chrome-error://chromewebdata/`、标题为空 | **是（与截图一致）** |
| D | 加载进行中渲染进程被杀 | `render-process-gone`（reason `killed`）；`isCrashed=true`，URL 为空，**无错误页** | **否** |
| E | `webRequest.onBeforeRequest` 取消主框架请求 | 探针中未触发（请求协议在白名单内）；机制上会得到 `ERR_BLOCKED_BY_CLIENT` 并落到同一错误页 | 可能（未实测） |

结论：**截图是 Chromium 的 `chrome-error://chromewebdata/` 页面**，只有在主框架请求发生网络级失败（处理器抛错、协议未注册、请求被取消、导航被中止等）时出现；渲染进程崩溃、内存被杀、被 `will-navigate` 拦截的导航或重载都**不会**产生它。现场证据（无崩溃报告、渲染进程存活且内存正常）与该判定一致。

## 3. 应用侧现状与缺口

### 3.1 三处 `shakeink` 协议处理器注册

| 位置 | 会话 | 是否整段 try/catch |
| --- | --- | --- |
| `desktop/main/index.ts:420`（主窗口） | 默认会话 | **否**：`new URL(request.url)`（:421）与 `localImageRequest(...)`（:433）在 try 之外；其余分支各自 try/catch |
| `desktop/main/root-relocation-window.ts:45` | 隔离会话 | **否**：直接 `staticUiResponse(...)` |
| `desktop/main/root-maintenance-window.ts:32` | 隔离会话 | **否**：同上 |

`staticUiResponse`（`desktop/main/static-ui.ts`）内部整体 try/catch，异常时返回 404 `Response`（404 只会渲染空白文档，**不会**产生错误页）；真正会产生错误页的是**处理器本身抛出**或**协议未在该会话注册**。

### 3.2 失败不可诊断、不可恢复

- 全仓 `desktop/` **没有任何 `did-fail-load` 处理**。
- 应用**没有应用级日志文件**（只有 PDF/模型等子系统的受限诊断码）。
- `render-process-gone` 仅主窗口（`index.ts:973` → `releaseOwner`）与迁移窗口（`root-relocation-window.ts:114`）有处理；**维护窗口没有**。
- 失败后窗口停在 Chromium 的死胡同页面：Reload/Back 由 Chromium 提供，应用既不知道发生了什么，也无法给出中文说明或自动恢复。

### 3.3 导航面已被收紧（排除项）

- 主窗口：`will-navigate → preventDefault`（`index.ts:956`）、`setWindowOpenHandler → deny`（:955）。
- 主进程除创建窗口外**没有** `loadURL`/`reload` 调用（全仓仅 4 处 `loadURL`：主窗口创建、关于窗口、迁移窗口、维护窗口）。
- 渲染层仅有三处位置相关调用：`DesktopApp.tsx:196` 的「重新打开工作台」`location.reload()`（用户点击）、`use-agent-chat.ts:442` 的登出广播 `location.assign("/login")`、`ChatPanel.tsx:818` 的 `Link href="/#pricing"`（同文档 hash 导航）。侧栏没有任何 `<a href>`/`Link`。

## 4. 触发路径候选（**均未确证**）

1. **辅助窗口加载失败**：截图比例接近迁移/维护窗口。若属实，则触发点在启动期的 `launchRootRelocation` / `launchRootMaintenance` 路径，其隔离会话的处理器同样无保护、且失败后无恢复。
2. **主窗口在窗口重建后加载失败**：`app.on("activate")` 在 `window === null` 时 `createWindow()`（`index.ts:504`）→ `loadURL("shakeink://app/")` 失败。
3. **处理器抛出**：`new URL(request.url)` 或 `localImageRequest` 抛错 → `ERR_UNEXPECTED`。
4. **协议未在该会话注册**：`ERR_UNKNOWN_URL_SCHEME`。
5. **请求被 `onBeforeRequest` 取消**：`ERR_BLOCKED_BY_CLIENT`（主窗口与两个辅助窗口都注册了白名单取消）。

### 4.1 环境背景（可能相关，未证实因果）

- `~/Documents/小说/` 下多个作品目录存在陈旧 `.shakeink-lock`（`LOTM_1`、`iiii`、`test-ds1`、`test-minimax-1`、`test-ollama3`、`导入诡秘之主7`），并有多份 `.shakeink-lease-recovery.json` 审计文件。
- `~/.shakeink/` 存在 `state.corrupt-2026-12-07T02-46Z.json`、`state.corrupt-2026-12-08T06-08Z.json`、`state.empty-backup-20261208-164541.json`。
- 本次排查中，我自己的 `npm start` 因 `WORK_LEASE_STALE`（`desktop/service/workspaces.ts:151`：上次进程异常退出，作品目录锁需要恢复）启动失败并退出；随后 03:22:57 有实例启动并运行至今。

## 5. 为什么现在无法确证触发点

1. 应用对主框架加载失败**既不记录也不上报**（§3.2），事发时没有任何可回溯的证据。
2. 缺少能在受控环境复现「流式对话 + 高频切换侧栏」的 Electron 级 E2E（仓库现有 `tests/browser` 均为组件级 Chromium 夹具，无 `_electron` 先例）。
3. 用户问卷（崩溃前兆、Reload 结果、点击范围、对话状态、窗口类型）尚未答复。

## 6. 结论与下一步

- **定性结论（已证实）**：窗口变成 Chromium 错误页 = 主框架网络级加载失败；不是渲染进程崩溃、不是内存被杀、不是被拦截的导航或重载。
- **应用侧根因（已证实）**：应用对这类失败**没有任何防护、诊断与恢复**——协议处理器存在未受保护的抛出路径；全仓无 `did-fail-load` 处理；无应用级日志；失败后停在 Chromium 死胡同页。
- **触发点（待确证）**：需依赖新增诊断与 E2E 复现。

下一步（详见方案文档）：
1. 让三处协议处理器**永不抛出**（整段 try/catch），消除 `ERR_UNEXPECTED` 这一类。
2. 为所有应用窗口接入 `did-fail-load`（主框架）与 `render-process-gone` 诊断，写入**有界、脱敏**的应用日志；并做**有界自动恢复**（失败后重载一次；仍失败则用原生对话框给出中文说明与「重新打开/退出」，不再停在 Chromium 死胡同页）。
3. 补 Electron 级 E2E（隔离数据根 `SHAKEINK_TEST_ROOT`）：强制一次主框架加载失败 → 断言恢复/对话框与诊断落盘；并回归「流式对话 + 高频切换侧栏」不产生加载失败。
4. 用新增诊断确证触发点后，再做针对性修复（若触发点属于候选 1/2/4/5）。
