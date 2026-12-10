# 623 窗口主框架加载失败 · 测试用例（v2）

> 依据：`docs/623-window-load-failure-plan.md`（v2）、`docs/623-window-load-failure-research.md`。
> v2 修订：按 v1 方案独立审核的实测结论改写——**不自动重载**、守卫对文档请求返回中文说明页、覆盖 `loadURL` 拒绝与协议未注册、崩溃只记录、日志脱敏为路径形状、隔离根下日志独立目录。

## 0. 环境前置

- Node 24（`export PATH="/Users/dt_flys/.nvm/versions/node/v24.18.0/bin:$PATH"`）；git 用 `/usr/bin/git`。
- Electron E2E 用 `playwright-core` 的 `_electron.launch` 启动仓库自身 Electron；**必须**设置 `SHAKEINK_TEST_ROOT=<临时目录>`（隔离数据根、`userData` 与单实例锁），日志目录随隔离根（`app.setAppLogsPath`）。

## 1. 单元用例

### 1.1 `tests/unit/protocol-guard.test.ts`

| ID | 输入 | 期望 |
| --- | --- | --- |
| G-01 | 处理器正常返回 `Response(200)` | 原样返回；`onError` 未调用 |
| G-02 | 处理器同步抛出 + 文档请求（`pathname === "/"`） | `status 500` + 中文 HTML 正文（含「工作台页面未能读取」）；`Content-Type: text/html; charset=utf-8`；CSP 含 `script-src 'none'`；`X-Content-Type-Options: nosniff`；`Cache-Control: no-store`；正文**无** `<script>` |
| G-03 | 处理器同步抛出 + 非文档请求 | `status 500` 空响应 |
| G-04 | 处理器返回 rejected Promise | 文档/非文档分别同 G-02/G-03 |
| G-05 | 处理器返回非 `Response` 值 | 500；不向外抛出 |
| G-06 | `onError` 自身抛出 | 仍返回响应；不向外抛出 |
| G-07 | 请求 URL 为 `shakeink://app/api/novels/n1/scenes/s1/images/<uuid>/asset?x=1#y` | `onError` 只收到路径形状分类（如 `image`），**不含**原始 pathname、query、hash、小说/场景 ID |
| G-08 | `isDocumentRequest` | `/` → true；`/index.html`、`/login.html`、`/_next/x.js` → false |

### 1.2 `tests/unit/window-load-recovery.test.ts`

| ID | 场景 | 期望 |
| --- | --- | --- |
| R-01 | 主窗口首次 `did-fail-load` | `record` 1 次；`ask` 1 次；**`reopen`/`quit` 均未调用**（等待用户选择）；无自动重载 |
| R-02 | `ask` 返回 `reopen` / `quit` | 分别调用 `reopen` / `quit` 各 1 次 |
| R-03 | 同一窗口内再次失败（已提示过） | 只 `record`；**不重复 `ask`**（每窗口最多提示一次） |
| R-04 | `arm()` 之后再次失败 | 再次 `ask`（仅窗口生命周期显式重新武装时） |
| R-11 | `note()` | 只 `record`，不 `ask` |
| R-05 | `shouldSkip()` 为真时失败 | 只 `record`；不 `ask`、不 `reopen`、不 `quit` |
| R-06 | `render-process-gone` | 只 `record`；不 `ask`、不 `reopen` |
| R-07 | `load-url-rejected` | `record` 的 `kind` 为 `load-url-rejected`；`ask` 1 次 |
| R-08 | 失败对象字段 | `record` 收到 `role`/`kind`/`code`/`description`/`pathShape`/`reason`/`exitCode` 中对应字段 |

### 1.3 `tests/unit/static-ui-document-fallback.test.ts`

| ID | 输入 | 期望 |
| --- | --- | --- |
| S-01 | 主文档 `/` 且 `index.html` 缺失 | `status 404` + 中文 HTML（无 `<script>`、严格 CSP、`nosniff`） |
| S-02 | `/login.html` 缺失 | 空 404（**不是**说明页） |
| S-03 | `.js` / `.css` / 图片缺失 | 空 404 |
| S-04 | 路径含 `..` 或反斜杠 | 403（不变） |
| S-05 | 非 GET/HEAD | 403（不变） |
| S-06 | 正常文档 | 内容与既有响应头不变 |

## 2. Electron E2E（`tests/electron/window-load-recovery.test.ts` + npm 脚本 `test:electron`）

| ID | 场景 | 期望 |
| --- | --- | --- |
| E-01 | 正常启动（隔离根） | 文档加载成功且非 Chromium 错误页；日志中无 `did-fail-load`/`load-url-rejected`/`handler-error`；无 `dialog-asked` |
| E-02 | `SHAKEINK_TEST_WINDOW_LOAD_FAILURE=once` + `SHAKEINK_TEST_LOAD_FAILURE_CHOICE=reopen` | 日志 1 条 `did-fail-load` + 1 条 `dialog-asked` + 1 条 `reopen`；导航次数有界（≤3）；最终文档为应用页面（非错误页） |
| E-03 | `SHAKEINK_TEST_WINDOW_LOAD_FAILURE=guarded` | 主文档 `document.body.innerText` 含「工作台页面未能读取」；无 Chromium 错误页；日志有 `handler-error`，**无** `did-fail-load` |
| E-04 | `SHAKEINK_TEST_WINDOW_LOAD_FAILURE=always` + `reopen` | 持续失败下 `dialog-asked` **仅 1 条**（去重生效）；导航次数有界，无循环 |
| E-05 | 任一失败场景 | 日志条目不含原始 pathname / query / 用户内容；含 `role`/`kind`/`at`/`pathShape` |

## 3. 回归

| ID | 项 | 期望 |
| --- | --- | --- |
| B-01 | 正常启动路径 | 无额外重载、无对话框、无日志写入 |
| B-02 | 资源/资产响应 | 403/404/405 语义不变（含既有 `IMG60-03`：提取被守卫的处理器体，断言不变） |
| B-03 | 关闭流程 | `shouldSkip` 覆盖 `closingFlow`/`quitting`/`migrationHandoff?.pending`/`workLease?.pending`；关闭态不弹窗 |
| B-04 | 类型检查 | `npm run typecheck` 通过 |
| B-05 | npm 脚本 | `package.json` 新增 `test:electron` 且可执行 |
| B-06 | 全量核心用例 | `npm test` 不新增失败（既有基线对照） |

## 4. 不作为通过依据

- 模拟主进程事件（不经真实 Electron）的"通过"；未执行的 E2E 不得计为通过。

## 5. 待验收（据实）

- 触发点本身未确证：E2E 覆盖「主框架失败 → 可诊断 + 可由用户决策恢复」，不覆盖用户会话中的真实触发原因。
- 真实 Electron + 真实模型回合下「流式对话 + 高频切换侧栏」的原生复现：需真实模型回合，本轮保留待验收。
