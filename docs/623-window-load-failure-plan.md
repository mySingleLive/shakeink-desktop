# 623 窗口主框架加载失败 · 修复方案（v2）

> 依据：`docs/623-window-load-failure-research.md`（调研）、`docs/623-window-load-failure-plan-review.md`（v1 独立审核，结论「不通过」，11 项意见全部吸收）。
> 范围：只补「失败不落到 Chromium 死胡同页 / 空白页」这一类不变量，并让失败可诊断。**不**改启动分类、作品锁与收件箱锁恢复、迁移/维护流程与任何界面业务。
> 触发点（辅助窗口 / 窗口重建 / 处理器抛出 / 协议未注册 / 请求被取消）**尚未确证**；本方案消除「处理器抛出」这一类，并让任何主框架失败都可诊断、可由用户决策恢复。

## 0. v1 → v2 的关键修正（审核实测证伪的假设）

| v1 假设 | 实测 | v2 处理 |
| --- | --- | --- |
| `did-finish-load` 可作为「加载成功」信号用于复位 | **失败时同样触发**；按 v1 状态机会无限重载（实测 7825 次/6 秒、对话框 0 次） | **取消自动重载**；不做成功复位；改为「每次主文档导航最多提示一次」去重 |
| 守卫 catch → 空 500 可接受 | 会**消灭 `did-fail-load`**，主文档变成空白页，诊断与恢复全失效 | 守卫对**文档请求**返回 **500 + 中文说明页（HTML 正文）**（实测可正常渲染） |
| `did-fail-load` 是唯一失败入口 | **协议未注册时完全不产生 `did-fail-load`**，只有 `loadURL` 拒绝 | 显式捕获 `loadURL` 拒绝；`void createWindow()` 补 `.catch` |
| 主窗口自动重载安全 | 重载会经 `did-start-navigation → releaseOwner()` **取消作品锁交接、释放并重建草稿会话、中断 AI 响应** | **不自动重载**；只记录 + 原生对话框，由用户决定 |
| `render-process-gone` 也自动重载 | 崩溃不产生该错误页；且会二次 `releaseOwner` | 崩溃**只记录诊断** |
| 日志写 `app.getPath("logs")` | 该路径**不受 `SHAKEINK_TEST_ROOT` 约束**，E2E 会污染真实用户日志 | 隔离根下 `app.setAppLogsPath(join(isolatedRoot,"logs"))` |
| 记录 `origin + pathname` | `shakeink:` 的 origin 恒为 `"null"`；pathname 含小说/场景 ID 与文件名 | 只记录 **路径形状分类**（doc/image/font/asset/other），不记录原始 pathname |

## 1. 已批准的问题陈述

- 截图是 Chromium `chrome-error://chromewebdata/` 页面 = **主框架网络级加载失败**（已证实）。
- 应用当前对该失败**无防护、无诊断、无恢复**：三处 `shakeink` 协议处理器存在未受 try/catch 保护的抛出路径；全仓无 `did-fail-load` 处理；无应用级日志；`loadURL` 拒绝在 `void createWindow()` 处被吞；失败后停在 Chromium 死胡同页。

## 2. 改动清单

### 2.1 新增 `desktop/main/protocol-guard.ts`（纯模块）

```ts
export type ProtocolHandler = (request: Request) => Response | Promise<Response>
export function isDocumentRequest(url: URL): boolean           // 仅 pathname === "/" 视为应用主文档
export function documentFailurePage(status: number): Response  // 中文说明页：严格 CSP script-src 'none'、nosniff、no-store、无 <script>
export function guardProtocolHandler(handler: ProtocolHandler, onError: (error: unknown, url: string) => void): ProtocolHandler
```

- `guardProtocolHandler` 整段 `try/catch`：**永不抛出**。
- 捕获后：文档请求 → `documentFailurePage(500)`；其它请求 → `new Response(null, { status: 500 })`。
- `onError` 只收到**脱敏后的 URL**（协议 + 主机 + 路径形状分类），不含原始 pathname、query、hash。

### 2.2 三处处理器接入守卫

| 位置 | 改动 |
| --- | --- |
| `desktop/main/index.ts:420` | `protocol.handle("shakeink", guardProtocolHandler(handler, recordProtocolError))` |
| `desktop/main/root-relocation-window.ts:45` | 同上 |
| `desktop/main/root-maintenance-window.ts:32` | 同上 |

各分支既有的 try/catch 与 403/404/405 语义不变。

### 2.3 `desktop/main/static-ui.ts` 主文档兜底

- **仅**当 `url.pathname === "/"`（应用主文档）且读取失败时，返回 `documentFailurePage(404)`（状态码保持失败语义，正文为中文说明页）。
- 其余请求（`.html`、JS/CSS/图片等）仍返回空 404；403 分支（越界路径、非法方法、用户名密码）**完全不动**。
- 正常文档响应头不变。

### 2.4 新增 `desktop/main/window-load-recovery.ts`（纯状态机 + 接线）

```ts
export interface LoadFailure { role: "main" | "relocation" | "maintenance"; kind: "did-fail-load" | "did-fail-provisional-load" | "load-url-rejected" | "render-process-gone"; code?: number; description?: string; pathShape?: string; reason?: string; exitCode?: number }
export function createLoadRecovery(input: {
  role: LoadFailure["role"]
  ask: () => Promise<"reopen" | "quit">     // 原生对话框；测试态由钩子替代
  reopen: () => void                       // 用户选择后重载
  quit: () => void
  record: (failure: LoadFailure) => void
  shouldSkip?: () => boolean               // 关闭/迁移/作品锁交接进行中：只记录
}): { fail(failure: LoadFailure): Promise<void>; arm(): void }
```

- **不自动重载**。`fail`：先 `record`；`shouldSkip()` 为真时到此为止；否则弹一次原生对话框（「重新打开工作台」/「退出」）。
- **去重（v2.1 修订）**：**每个窗口最多提示一次**——窗口创建时武装，提示后不再重新武装（实测：按导航重新武装会被自身 `reopen()` 击穿，一次失败出现 3 次对话框）。后续失败（含过期事件）只记录诊断；`note()` 提供「只记录」入口。
- 崩溃（`render-process-gone`）**只记录**，不弹窗、不重载。
- `loadURL` 拒绝走同一入口（`kind: "load-url-rejected"`）。

### 2.5 接入点

| 窗口 | 事件 | 行为 |
| --- | --- | --- |
| 主窗口 `createWindow` | `did-start-navigation`（主框架、非同文档）→ `arm()`；`did-fail-load`/`did-fail-provisional-load`（主框架）→ `fail`；`render-process-gone` → 只 `record`；`loadURL` 拒绝 → `fail` | 记录 + 对话框 |
| `app.on("activate")` 的 `void createWindow()` | 补 `.catch` → 记录并保持应用存活 | 不再静默吞掉拒绝 |
| 迁移窗口 / 维护窗口 | 同上事件 | 记录 + 对话框（其控制器拥有生命周期，不自动重载） |

主窗口既有的 `render-process-gone → releaseOwner`、`did-start-navigation → releaseOwner + 新 draftSession` **保持不变**。

### 2.6 新增 `desktop/main/window-diagnostics.ts`

- 路径：`SHAKEINK_TEST_ROOT` 存在时 `app.setAppLogsPath(join(isolatedRoot, "logs"))`；否则用 Electron 默认日志目录。**不写数据根**。
- JSON Lines，字段：`{ at, role, kind, code, description, pathShape, reason, exitCode, appVersion, platform }`；**不记录原始 pathname、query、请求体、用户内容、凭据**。
- 轮转：单文件 256 KB 上限 + `.1` 备份；写入串行化（单条 Promise 链）。

### 2.7 测试钩子（仅 `SHAKEINK_TEST_ROOT` 下生效）

- `SHAKEINK_TEST_WINDOW_LOAD_FAILURE`：
  - `once` / `always`：在**守卫之外**抛出（模拟真实网络级失败 → 产生 `did-fail-load`）；
  - `guarded`：改用一条**独立的守卫包裹的失败处理器**（`guardedFailure`），使主处理器体保持自包含（既有测试 `IMG60-03` 依赖这一点），效果同「处理器内部抛出」→ 500 + 中文说明页。
- `SHAKEINK_TEST_LOAD_FAILURE_CHOICE`（`quit` 默认 / `reopen`）：测试态**不弹原生对话框**，记录 `dialog-asked` 并按选择执行。
- 生产路径不读取这些变量。

## 3. 明确不改

- 启动分类、迁移/维护/定位流程、作品锁与收件箱锁恢复、关闭流程。
- `will-navigate` 全拦截、`setWindowOpenHandler` deny、`onBeforeRequest` 白名单取消。
- 任何界面业务与文案（除 §2.1/§2.3 的失败说明页）。

**对话框必须写明的后果**：用户选择「重新打开工作台」会触发 `did-start-navigation → releaseOwner()`，即**取消进行中的作品锁恢复交接、释放并重建草稿会话、中断正在进行的 AI 响应**；文案需如实告知，由用户决定。

## 4. 风险与控制

| 风险 | 控制 |
| --- | --- |
| 重载循环 / 对话框风暴 | 不自动重载；按主文档导航去重；`shouldSkip` 覆盖 `closingFlow`/`quitting`/`migrationHandoff?.pending`/`workLease?.pending` |
| 守卫把错误页换成空白页 | 文档请求返回带中文正文的 500（实测可渲染） |
| 日志泄露内容 | 只记路径形状分类；隔离根下日志独立目录 |
| 辅助窗口控制器被重载破坏 | 不自动重载；仅用户显式选择才重载 |
| 原生对话框与仓库「React 提示宿主」约定冲突 | 渲染进程不可用时启用原生提示（例外），并在方案中登记；按钮索引映射固定；父窗口销毁时回退为无父窗口调用 |

## 5. 测试策略

- **单元**：`protocol-guard`（永不抛出、文档请求返回中文页、`onError` 脱敏）、`window-load-recovery`（不自动重载、每导航一次对话框、去重、`shouldSkip`、崩溃只记录、`loadURL` 拒绝入口）、`static-ui`（仅主文档兜底、403 分支不变、资源仍 404、正常文档不变）。
- **Electron E2E**（`tests/electron/window-load-recovery.test.ts` + npm 脚本 `test:electron`）：
  1. 正常启动：文档加载成功、无失败日志、无对话框记录；
  2. `once`：产生真实 `did-fail-load` → 记录 1 条 + `dialog-asked` 1 条；**不发生自动重载**（导航次数有界）；
  3. `guarded`：主文档显示中文说明页（`document.body.innerText` 含「工作台页面未能读取」），无 Chromium 错误页；
  4. `always`：持续失败下对话框只提示一次（去重生效），无循环；
  5. 日志脱敏：不含原始 pathname / query / 用户内容。
- **不作为通过依据**：模拟主进程事件；未执行的 E2E。

## 6. 验证方式

1. `npm run typecheck`（Node 24）。
2. `node --import tsx --test tests/unit/window-load-recovery.test.ts tests/unit/protocol-guard.test.ts tests/unit/static-ui-document-fallback.test.ts`。
3. `npm run test:electron`。
4. `npm test` 不新增失败（既有基线对照）。
5. 真实 Electron 手动验证：正常启动不受影响；失败时可诊断、可决策。

## 7. 未解决项（据实）

- **触发点未确证**：本方案不声称修复触发原因；它消除「处理器抛出」这一类，并保证任何主框架失败（含协议未注册、`loadURL` 拒绝）都可诊断且不再停在死胡同页。触发点需在诊断上线后由日志确证。
- 真实 Electron + 真实模型回合下的原生复现：本轮据实保留待验收。
