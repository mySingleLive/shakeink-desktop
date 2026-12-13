# 633 · 作品被锁住 / 被破坏 调研（作品锁残留）

需求：用户 2026-12-12（截图：侧栏多个作品显示「作品锁未释放」，菜单只有「修复作品锁 / 重新加载作品 / 删除」）。
目标：① 找出此类问题的根因；② 调研最有效的解决方案；③ 找到「再也不出现」或「用户无感知」的方案；④ 调研同类知名产品（Codex、MiniMax Code、WorkBuddy 等）如何处理。
本文只做调研与取证，不改代码。解决方案见 `docs/634-work-lease-stale-plan.md`（待用户审核）。

## 1. 现状：锁机制是怎么工作的（代码事实）

| 环节 | 实现 | 位置 |
| --- | --- | --- |
| 锁载体 | 作品目录下的隐藏目录 `.shakeink-lock/`（旧品牌 `.xuanxiang-lock/`），内含 `owner.json` = `{token, pid, host}`；用 `mkdir` 的原子性做互斥 | `desktop/service/workspaces.ts:137-167`、`desktop/shared/brand-names.ts:8-9` |
| 获取 | `Workspaces.connect()` → `lockDirectory()`，先 `mkdir`，再写 `owner.json` | `workspaces.ts:602-638` |
| 释放 | `disconnect()` → `db.$disconnect()` → `engine.close()` → `unlock()`（校验归属后 unlink owner.json + rmdir） | `workspaces.ts:732-735`、`158-166` |
| 残留判定 | 锁已存在时读 `owner.json`：host 不是本机 → 「其他进程或设备」；`process.kill(pid,0)` 成功 → 「其他进程」；ESRCH → `ContentError('WORK_LEASE_STALE')` | `workspaces.ts:141-152` |
| 分类 | 只有 `WORK_LEASE_STALE` 归为 `stale-lease`；另有结构化标记的 `in-use / missing / changed / damaged`；**其余（含所有锁相关异常）一律 `unavailable`** | `desktop/service/work-unavailability.ts:14-21` |
| 菜单 | 只有 `stale-lease` 才显示「修复作品锁」；其他 reason 只有「重新加载作品 / 删除」 | `src/components/desktop/UnavailableWorks.tsx` |
| 修复 | `WorkLeaseRecovery`：先写审计文件 `.shakeink-lease-recovery.json`（phase=observed）→ 删 owner.json → 删锁目录 → 写审计（phase=recovered）；每一步都重新校验目录身份、锁 revision、owner 字节与进程存活 | `desktop/core/work-lease-recovery.ts` |
| 修复的宿主流程 | `WorkLeaseHandoff`：**先关闭整个应用** → 在 afterClose 屏障内恢复 → 弹结果框 → `app.relaunch()`；一次只处理一个 workId | `desktop/main/work-lease-handoff.ts`、`desktop/main/index.ts:631-659` |
| 冷启动自动修复 | **只有收件箱（inbox）有**：`inboxLeaseRecoveryRequired` + `recoverInboxLeaseAutomatically`（默认 3 次重试，失败才降级到对话框）；作品没有 | `desktop/main/index.ts:1196-1198`、`desktop/main/inbox-lease-recovery.ts` |

## 2. 本机取证（只读，未修改任何文件）

方法：读数据根的 `catalog.json` 拿到已登记作品目录，逐个检查锁目录、`owner.json` 与 owner 进程是否存活。以下只写聚合结论，不含作品名、路径与进程号。

| 观察 | 结果 |
| --- | --- |
| 已登记作品 | 13 个 |
| 带残留锁、owner 进程已退出、host 与本机一致 | 3 个（与截图一致） |
| 当前运行中的应用在**同一秒**给 3 个作品加了锁 | 是（列表/会话查询批量加锁的直接证据） |
| 不在索引中、却带着 11 月残留锁的作品目录 | 3 个（UI 无任何修复入口） |
| 作品目录里遗留的历史审计文件 | 多个 |

补充：已登记作品中带锁的 3 个，锁目录内只有 `owner.json`，属于「正常残留」——修复流程可以处理，但需要用户逐个点、且每次都要关闭并重启应用。

## 3. 根因

### R1 锁的暴露面远大于「用户正在编辑的作品」（最主要根因）

- `GET /api/novels` 对索引里**每一个**作品执行 `works.run(id, …)`，而 `run()` 会连接数据库并加锁：`desktop/service/dispatcher.ts:91-101`。
- `GET /api/chat/conversations` 同样对每个作品 `run()`：`dispatcher.ts:102-122`。
- 渲染端的 `['novels']` 查询被 10 个以上的面板在**编辑内容时** invalidate（主题、设定、世界、角色、级联、正文、封面、套路、导入完成等），即每次编辑都可能重新扫一遍全部作品并重新加锁。
- 连接按 LRU 保留（`slots.size > 4` 时淘汰一个空闲槽），锁随连接存活：`workspaces.ts:705-711`。

结论：**一次异常退出锁住的是「用户根本没打开过的作品」**，数量取决于崩溃瞬间的连接数，而不是用户正在写的那一个。这解释了截图里为什么一次出现多个被锁作品。

### R2 锁的载体不随进程死亡释放

目录 + JSON 文件是刻意选择（跨设备/网络盘可见、不依赖本机内核），代价是**进程一死锁必然残留**，必须靠「判定 + 回收」补救。PGlite 的连接关闭（`engine.close()`）与锁释放是两件事，数据库层由 PGlite 自行恢复（`scripts/smoke-work-lease.mjs` 验证过修复后正文完好），但锁目录不会自动消失。

### R3 判定依据脆弱，产生「永久不可修」的死结

判定只用了两样东西：`hostname()` 字符串与 `process.kill(pid, 0)`。以下情况**当前修复流程必然失败**，且没有替代路径：

| 情况 | 结果 |
| --- | --- |
| pid 被其它进程复用 | `OWNER_ALIVE`（视为仍在使用） |
| 进程属于其它用户（kill 返回 EPERM） | `OWNER_UNCERTAIN` |
| 本机 hostname 变了（改名、网络变化、换机） | `OWNER_FOREIGN` |
| 锁目录里出现未知文件（如 `.DS_Store`、同步工具临时文件） | `LOCK_CONTENTS_UNKNOWN` |
| 锁目录是空的（`mkdir` 与写 `owner.json` 之间被杀） | `OWNER_INVALID`（无审计文件）/ `LOCK_CHANGED`（有审计文件） |
| `owner.json` 截断或不可解析（非原子写，掉电/崩溃可致） | `OWNER_INVALID` / 原始 `SyntaxError` |
| 历史审计文件损坏或被改动 | `AUDIT_INVALID` / `AUDIT_CHANGED` |

其中「空锁目录」和「owner.json 不可解析」**连修复入口都不会出现**：分类落到 `unavailable`，菜单只对 `stale-lease` 显示「修复作品锁」。用户只能「删除」（从列表移除，不动文件）或手工去删隐藏目录。

### R4 没有冷启动自动修复

收件箱有（`main/index.ts:1196-1198`），作品没有。用户必须逐个点「修复作品锁」。

### R5 修复代价高、一次只修一个

`WorkLeaseHandoff` 要求先关闭整个应用、在 afterClose 屏障里恢复、再 `app.relaunch()`。N 个被锁作品 = N 轮完整的「确认 → 关闭 → 修复 → 重启」。截图里 3 个作品就是 3 轮。

### R6 「从列表移除」与「修复」互为死锁

- 异常作品删除的语义是「只从索引移除，不读写目录文件」（`docs/551` §2.4）。
- 移除后锁目录仍在；再次「打开作品目录」会被锁拒绝（`open()` → `connect()` → `lockDirectory()`）。
- 而修复要求作品**在索引里**：`desktop/service/closed-work-lease-target.ts` 找不到行即 `WORK_LEASE_NOT_REGISTERED`。

本机那 3 个不在索引却带残留锁的目录，就是这条死路的实物。`docs/551` 已承认该后果，但只给了对话框提示，没有出路。

### R7 正常退出路径也可能留下锁

- `disconnect()` 是 `db.$disconnect()` → `engine.close()` → `unlock()` 的顺序调用；**前两步任一抛错，`unlock()` 不会被调用**（`workspaces.ts:734`）。
- LRU 淘汰失败会进 `failedRetirements` 并继续持锁，同时让当次请求失败（`workspaces.ts:705-711`）。
- `unlock()` 遇到锁目录里有未知文件会抛错并**保留**锁（`workspaces.ts:158-166`）。
- 启动失败路径是 `worker.terminate()` + `app.exit(1)`，**不跑 `works.close()`**，worker 已打开的库锁全部残留（`main/index.ts:1201-1220`）。

### R8 并发打开 N 个 PGlite 放大崩溃概率

列表/会话查询并发打开全部作品数据库，内存与耗时都被放大；崩溃概率上升，又通过 R1 放大残留锁的数量。

## 4. 业界做法（外部调研）

### 4.1 通用项目

| 项目 | 锁形式 | 崩溃后自动释放 | 残留判定 | 恢复方式 | 关键缺陷 |
| --- | --- | --- | --- | --- | --- |
| Chromium / Chrome | `SingletonLock` 符号链接 → `hostname-pid` | 否（仅干净退出删除） | hostname+pid，并用 `IsChromeProcess(pid)` 校验 pid 确实属于本程序（防 pid 复用） | 自动：pid 已死或非本程序 → 直接删孤儿锁；跨主机 → 弹窗确认 | hostname 改名后永不匹配，只能手工删 |
| Firefox | Unix：`fcntl(F_SETLK)` 建议锁，失败退回 symlink 锁；Windows：独占 `CreateFileW` | **是**（fcntl / 独占句柄由内核释放） | symlink 兜底时同机 + 进程是否存活 | 自动：判定为 bogus 即接管；致命信号处理器删 pid 锁 | Unix 上 fcntl 不可用时退化为 symlink |
| PostgreSQL | `postmaster.pid`（pid、启动时间戳、共享内存键） | 否 | `kill(pid,0)`：ESRCH=残留；**EPERM 视为非竞争者**；pid 为自身/父/祖父=残留；查孤儿共享内存段 | 自动清理 + WAL 崩溃恢复；运行期每分钟复查 | pid 复用靠时间戳与启发式；孤儿共享内存段会要求人工处理 |
| SQLite | Unix `fcntl` 建议锁 / Windows `LockFileEx` | **是** | 没有「残留锁」概念 | 完全自动：hot journal 下次打开自动回放回滚 | 锁原语在 NFS/SMB 上常坏，官方建议别把库放网络盘 |
| git | `.git/index.lock` + `.lock.pid` | 否 | 读 pid：不在 → 提示「appears to be stale」 | **人工**：只提示，绝不偷锁，直接 die | 用户必须手删；文档明确承认 pid 会被复用 |
| proper-lockfile | `mkdir` 原子创建 + mtime 心跳 | 否 | mtime 距今超过 `stale`（默认 10s，最小 5s） | 自动过期后可再抢 | stale 窗口内若旧进程仍活着会双写；O_EXCL 在 NFS 有竞态（故用 mkdir） |
| Electron / VS Code | `app.requestSingleInstanceLock()`；VS Code 用 Unix socket / 命名管道 + SQLite `state.vscdb` | 是（OS 级） | 由 OS 锁本身判定 | 自动 | Electron 只管「应用单实例」，管不到作品目录；多实例同开 `state.vscdb` 会 `SQLITE_BUSY` |

来源：Chromium `chrome/browser/process_singleton_posix.cc`、`process_singleton_win.cc`；Firefox `toolkit/profile/nsProfileLock.cpp`；PostgreSQL `src/backend/utils/init/miscinit.c`、`src/backend/postmaster/postmaster.c`、pgpedia `postmaster-pid`；SQLite `lockingv3.html`、`atomiccommit.html`、`howtocorrupt.html`；git `lockfile.c`；proper-lockfile README；Electron `app` 文档；VS Code `ipc.net.ts`、issue 324612；POSIX `fcntl`/`flock` man page；Windows `LockFileEx` 文档。

### 4.2 AI 编程 / 写作类应用

| 产品 | 本地状态落盘 | 是否有显式锁 | 崩溃/残留处理 | 需用户介入 | 来源 |
| --- | --- | --- | --- | --- | --- |
| OpenAI Codex（CLI / IDE 扩展） | `~/.codex/sessions/…/rollout-*.jsonl`、`~/.codex/sqlite/*.db`（WAL） | 有：`~/.codex/thread-writer-locks/`、`auth.lock`、`.sqlite-maintenance.lock` 等 | 陈旧 writer 仍占位，报 `already has an active writer` / 「This chat is open in another application」；**无受支持的释放方式** | **是**（需手工结束残留进程） | GitHub issue [#37856](https://github.com/openai/codex/issues/37856)、[#37450](https://github.com/openai/codex/issues/37450)、[#37403](https://github.com/openai/codex/issues/37403)（均 open） |
| Claude Code | `~/.claude/` 明文会话 | 有：`~/.claude/sessions/<pid>.json`，含 `pid / sessionId / cwd / startedAt / procStart` | 正常退出即删；**下次启动清理崩溃残留** | 否 | [code.claude.com/docs/en/claude-directory](https://code.claude.com/docs/en/claude-directory) |
| MiniMax Code | 数据目录默认 `~/.minimax`，`v2/sqlite/*.sqlite` 为 WAL | 有：`v2/runtime-owner-leases/<uuid>.owner` = `{schemaVersion, pid, startToken}` + 原子 `.owner.lock/` 目录 | 残留 owner 文件仍留在磁盘，靠 **pid + 进程启动令牌**判活 | 未见公开说明 | [agent.minimaxi.com/docs/cli/configuration.md](https://agent.minimaxi.com/docs/cli/configuration.md)；本机只读核实 |
| Cursor / VS Code 系 | `globalStorage/state.vscdb` + 每工作区 `workspaceStorage/<hash>/` | 无作品级锁；SQLite WAL + `busy_timeout` + Electron 单实例锁 | WAL 由 SQLite 自动恢复 | 通常否 | 同 4.1 |
| WorkBuddy（腾讯） | 查不到公开资料 | 查不到 | 查不到 | 未知 | [workbuddy.ai/docs](https://www.workbuddy.ai/docs/workbuddy/Overview)（仅产品介绍） |

证据分级：Codex 的锁目录、Claude 的 `sessions/<pid>.json`、MiniMax 的 owner 租约为本机只读核实；Codex 的残留行为来自官方 issue；Cursor 的「库损坏需手删」仅见第三方博客（未核实）；WorkBuddy 的锁与恢复**查不到任何公开资料**。

### 4.3 可直接借鉴的结论

1. **只有 OS 级建议锁（fcntl / flock / LockFileEx）能做到「进程死、锁即消失」**（Firefox、SQLite）。前提是所在盘支持可靠建议锁——SQLite 与 man page 都明确警告 NFS/SMB 语义退化。
2. **判定层必须带「进程启动时间 / 启动令牌」**（Chromium `IsChromeProcess`、PostgreSQL 时间戳、Claude `procStart`、MiniMax `startToken`）。只存 pid 就会把 pid 复用误判成「仍在使用」——这正是「假锁未释放」的典型来源。
3. **崩溃残留的标准处置是「下次启动自动清理」**（Claude Code 明文；Chromium、PostgreSQL 自动接管），而不是让用户手删 + 重启。
4. **git 与 Codex 是反面样本**：坚持不偷锁 / 没有释放方式，代价是用户手工处理（Codex 用户在 issue 里明确要求「Take over here」）。
5. **本项目的强项**：用 `mkdir` 原子目录做互斥、用 dev/ino + revision 快照防 TOCTOU、带审计文件的恢复协议，比多数同类产品严谨。缺的是「启动令牌 + 启动自愈 + 缩小暴露面」这三块。

## 5. 为什么「再也不出现」不能只靠单一手段

| 目标 | 单靠一种手段为什么不够 |
| --- | --- |
| 不再残留 | 只要锁是文件/目录，崩溃就可能残留 → 必须有「判定 + 自动回收」层（R2） |
| 不误判 | 只靠 pid/hostname 就有 pid 复用、EPERM、hostname 变化三类死结 → 必须加启动令牌（R3） |
| 影响面小 | 只靠修复流程，崩溃瞬间仍会锁住一批无关作品 → 必须缩小加锁范围（R1） |
| 无死路 | 空锁、截断 owner、未知文件、移除后无法再加入 → 必须扩分类与恢复能力（R3、R6） |
| 退出干净 | 释放路径的异常分支会跳过解锁 → 必须有兜底（R7） |

## 6. 未核实与待确认

- 同步盘（iCloud / Dropbox / OneDrive）对锁目录与建议锁的具体语义**未找到权威来源核实**；作品若位于同步目录，锁目录可能被同步到其它设备并被误判为「其他设备占用」。
- Windows 侧「进程启动时间」探针方案需实机验证（本仓 Windows 原生验收本就待验收）。
- 本机 3 个不在索引却带残留锁的目录，其历史成因（曾被移除 / 从未登记）无法从现有文件判定。
- PGlite 在锁被清除后的数据库恢复行为，仅由 `scripts/smoke-work-lease.mjs` 间接验证（修复后正文完好），未单独做崩溃注入。

## 7. 下一步

`docs/634-work-lease-stale-plan.md`：候选方案、推荐组合与分期、需要用户决策的审核点。通过后按 AGENTS.md 顺序推进：技术方案独立子代理审核 → 测试用例及独立子代理审核 → TDD 实现及 code review → 全量用例与真实目标系统验证 → 总结。
