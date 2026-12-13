# 636 · 作品锁第一阶段测试用例 · 第二版

依据：`docs/635-work-lease-phase1-plan.md`（第三版）。已按独立用例审核意见修订（期望纠错、不可执行项替换、补遗漏用例、补回归清单）。
原则：先写失败用例再实现；每条必须能证明「不修则失败」。

## 1. S1 冷启动批量自动修复

### 1.1 单元 · `tests/unit/work-lease-startup-recovery.test.ts`（新增）

夹具：临时目录造 bootstrap + 数据根（`data-root.json`、应用标记、`catalog.json`）与若干作品目录；用真实已退出子进程 pid 造锁（沿用 `work-lease-recovery.test.ts` 的 `deadPid` 写法）。

| ID | 场景 | 期望 |
| --- | --- | --- |
| WLP-01 | 本机 + owner 已退出 + 锁完整 | 锁目录消失；审计 `phase='recovered'`；报告 `recovered=[workId]`；**允许写入项仅限锁目录与审计文件**，作品其余字节不变 |
| WLP-02 | 无锁目录 | `no-lock`；不写任何文件 |
| WLP-03 | `owner.pid` 为当前进程 | `owner-alive`；锁字节不变 |
| WLP-04 | 探针抛 `EPERM`/`EACCES`/`EIO`/未知 | `owner-uncertain`；锁保留（只有 `ESRCH` 算已死） |
| WLP-05 | `owner.host` 非本机 | `owner-foreign`；锁保留；不写审计 |
| WLP-06a | 锁目录含未知文件 | `lock-unreadable`；锁保留 |
| WLP-06b | 空锁目录 + 审计 `phase='observed'` 且锁身份匹配 | **可恢复**（`empty-lock` 续做），不得判死 |
| WLP-06c | 空锁目录无审计 / owner.json 截断或非 JSON | `owner-unreadable`；锁保留 |
| WLP-07 | 目录缺失、device/inode 不符、realpath 不符、清单不符 | `directory-missing` / `identity-changed` / `manifest-mismatch` |
| WLP-08 | `catalog.json` 缺失或不可解析 | 整批 `no-catalog`；不抛错 |
| WLP-09 | 根权威三条件任一不成立（application 记录 / `unreadMigrationResultIds` / 未完成 `retainedMigration`） | 整批 `no-authority`；不触碰任何作品目录 |
| WLP-10 | 冷宿主断言失败 | 整批不执行；所有锁保留 |
| WLP-11 | 某作品 `prepare` 抛错或 `recover` 返回 `cleanup-pending` | 该作品 `recovery-failed`；其余作品继续 |
| WLP-12 | `options.now()` 注入使预算到期 | 剩余作品 `budget-exhausted`；已完成的不回滚 |
| WLP-13 | `HOST_NOT_OWNED` | **整批中止**，报告 `reason='host-lost'`（与 WLP-10 合并：宿主证明丢失后不再处理后续作品） |
| WLP-14 | 报告内容 | 只含 workId 与枚举，不含路径、标题、进程号 |
| WLP-15 | 自动审批 | `assertConfirmed` 收到的 requestId/work/owner 与 preview 逐字段一致；未确认不得恢复 |
| WLP-16 | `probePid` 透传 | 注入探针被 `WorkLeaseRecovery` 实际调用（不落到真实 `process.kill`） |
| WLP-17 | `namesForWork` | 当前家族作品按 `.shakeink-lock` 判定、legacy 按 `.xuanxiang-lock`；不得因默认 `LEGACY_NAMES` 误判 `BRAND_CONTROL_CONFLICT` |
| WLP-18 | 锁路径取作品目录 | 判定使用 `join(row.path, names.lock)`，**不是**数据根 |
| WLP-19 | 重试 | 第二次尝试前已 `cancel()`，不命中 `RECOVERY_BUSY`；两次之间等待 250ms |
| WLP-20 | 重复扫描 | 第二次 `no-lock`；不重复写审计 |
| WLP-21 | 错误码映射完整性 | 逐个错误码（`OWNER_*` / `LOCK_*` / `AUDIT_*` / `WORK_CHANGED` / `WORK_NOT_CLOSED` / `HOST_NOT_OWNED`）映射到预期原因，无遗漏、无落空 |
| WLP-22 | 启动顺序门控 | 收件箱修复返回 false 时**不执行**作品扫描（用注入的调用计数断言） |

### 1.2 集成 · `tests/integration/work-lease-startup.test.ts`（新增，真实 PGlite、隔离临时目录）

| ID | 场景 | 期望 |
| --- | --- | --- |
| WLP-30 | 真实 `Workspaces` 建两个作品 → `close()` → 给其中一个造本机已死锁 → 冷启动扫描 → 重新 `new Workspaces` + `initialize()` → 用 `LocalDispatcher` 取 `/api/novels`（复用 `works-loading.test.ts` 的 `list` 助手） | 两作品均可用，`unavailableWorks` 为空；`catalog.json` 与作品清单字节不变；数据库可读 |
| WLP-31 | 收件箱同时带残留锁 | 作品扫描结果不受影响；收件箱仍走既有 `recoverInboxLeaseAutomatically` |
| WLP-32 | 扫描后再跑一次 | 幂等：无锁、无新增审计 |

## 2. S5 退出路径兜底

### 2.1 集成 · `tests/integration/work-lease-release.test.ts`（新增）

注入方式：复用 `workspaces.test.ts` 取 `slot.connection` 的做法，替换真实连接上的 `db.$disconnect` / `engine.close` / `unlock`（单元层无注入点，`workspaces.ts:625-633` 直接 `new PGlite` / `PrismaClient`）。

| ID | 场景 | 期望 |
| --- | --- | --- |
| WLP-40 | `db.$disconnect()` 抛错、引擎可正常关闭 | **仍然解锁**：锁目录消失；错误被抛出（修复前：锁残留） |
| WLP-41 | 引擎关闭抛错且 `engine.closed === false` | 不解锁；锁保留；错误抛出（**回归项**：现状已满足，无证伪力） |
| WLP-42 | 引擎已关、`unlock()` 抛错（锁目录含未知文件） | 锁保留；错误抛出（回归项） |
| WLP-43 | 全部成功 | 锁目录消失（回归） |
| WLP-44 | **释放幂等**：首次「解锁成功但仍抛错」后再次关闭同一连接 | 第二次不再对已删除目录 `assertDirectory` 抛错；`close()` 可重复调用直至成功（修复 B4） |
| WLP-45 | `close()` 多槽中一个失败 | 其它槽仍完成解锁；整体抛出首个失败（回归） |
| WLP-46 | `connect()` 失败路径与收件箱失败路径 | 引擎关闭后才解锁；引擎未关则保留锁 |

### 2.2 主进程失败路径 · `tests/unit/work-lease-startup-failure.test.ts`（新增）

做法：沿用 `tests/unit/startup-recovery-main.test.ts` 与 `inbox-lease-startup-116-review.test.ts` 的「抽取分支 + `new Function(with(bindings))`」方式注入 `ordinaryWorkerReady` / `service` / `worker` / `app`。

| ID | 场景 | 期望 |
| --- | --- | --- |
| WLP-47 | 通用失败路径、worker ready | 先 `service.call('close')`（3s 超时）再 `worker.terminate()`；关闭失败不阻塞 `app.exit` |
| WLP-48 | 通用失败路径、worker 未 ready | 直接 `terminate()`，不等待 |
| WLP-49 | 通用失败路径、worker 已退出 | 不再 terminate，不抛错 |
| WLP-50 | `failedRootCode` 分支 | 行为不变（该分支 `ordinaryWorkerReady` 必为 false） |

## 3. S4 原子写入 owner.json（方案 B′）

### 3.1 单元 · `tests/unit/work-lease-lock-directory.test.ts`（新增）

| ID | 场景 | 期望 |
| --- | --- | --- |
| WLP-60 | 正常获取 | 锁目录存在且**恰好**含一个 `owner.json`；可解析；`assertHeld()` 通过；token 一致；作品目录**无残留** `.<uuid>.tmp` |
| WLP-61 | 在 `renameSync` 之前注入故障（注入法：`syncBuiltinESMExports` + 替换 `node:fs` 的 `renameSync`，同 `work-lease-recovery.test.ts` 的做法） | 进程内**不出现可观察的空锁目录**（最终两步同步、其间不让出事件循环）；作品目录可能残留 `.<uuid>.tmp`，它不是锁 |
| WLP-62 | 真实 `kill -9`（子进程）落在两步之间 | 允许残留空锁目录 + `.<uuid>.tmp`；**不得出现截断/半截 `owner.json`**（由 S7 兜底） |
| WLP-63 | `renameSync` 失败 | 先同步复核 `assertDirectory(leaseDirectory)`：复核失败则**锁目录与临时文件都保留**并抛出；复核成功则回收空锁目录与临时文件 |
| WLP-64 | 已存在锁（EEXIST） | stale / in-use 判定与锁字节**完全不变**（回归）；**新增行为**：临时文件被清理 |
| WLP-65 | `release()` / `assertHeld()` | 行为不变：解锁后锁目录消失；归属变化时抛错并保留 |
| WLP-66 | 收件箱路径 | 同样适用；`inboxLeaseRecoveryRequired` 与收件箱恢复用例不回归 |
| WLP-67 | 临时文件名约定 | 形如 `.<uuid>.tmp`，可被 `discardImportCreation` 的 `temporary` 正则识别；不触发 `assertBrandControls` 跨品牌冲突 |

### 3.2 不变量

- 任何时刻「锁目录存在且含 `owner.json`」⇒「内容完整可解析」。
- 成功获取后锁目录只含 `owner.json`，作品目录不残留临时文件。

## 4. 回归清单

单元：`work-lease-recovery*.test.ts`、`work-lease-handoff*.test.ts`、`work-lease-main*.test.ts`、`closed-work-lease-*.test.ts`、`inbox-lease-*.test.ts`、`inbox-lease-startup-116-review.test.ts`、`startup-recovery-main.test.ts`、`brand-names.test.ts`、`root-authority`、`versioned-store`、`work-unavailability`、`work-storage*`、`work-delete-files`、`bootstrap-close*`、`close-coordinator*`、`root-maintenance-main-review`、`root-maintenance-window-review`

集成：`workspaces.test.ts`、`works-loading.test.ts`、`inbox-lease-startup.test.ts`、`brand-data-compatibility.test.ts`、`work-delete-files.test.ts`、`faulted-work-removal.test.ts`、`novel-import-discard.test.ts`

浏览器：`work-lease-ui.test.ts`、`work-lease-ui-review.test.ts`、`works-loading.test.ts`

脚本（**期望需更新**）：`scripts/verify-works-loading.mjs`（断言 stale-lease 出现）、`scripts/smoke-work-lease.mjs`（启动前造锁并走手动修复流程）——S1 生效后需改为「不会被自动修复的锁」（活进程或跨设备）或更新期望。

全量：`npm run typecheck`、`npm test`、浏览器全量

## 5. 真实目标系统（macOS 构建版、隔离数据根）

| ID | 场景 | 期望 |
| --- | --- | --- |
| WLP-70 | 打开应用 → 通过 `run()`/`connect()` 使多个作品持锁 → `kill -9` 主进程 → 重新启动 | **无任何人工操作**全部作品可打开；侧栏不出现「作品锁未释放」；截图留证 |
| WLP-71 | 启动失败路径（worker ready 后失败） | 退出前尝试关闭，锁不残留 |
| WLP-72 | 人为造空锁目录 / 截断 owner.json | **不自动修、不删数据**；作品显示为不可用并给出明确原因（当前无手动修复入口，第二阶段 S7 提供） |
| WLP-73 | 作品目录字节核对（记录除锁目录、审计文件、`.uuid.tmp` 外全部文件的 sha256） | 其余字节不变 |

## 6. 不覆盖（明确不做）

- pid 复用、主机名变化等判定加固 → 第二阶段 S3。
- 移除作品后再加入、空锁目录/截断 owner 的**手动**修复 → 第二阶段 S6/S7。
- 同步盘语义、Windows 原生验收 → 台账标「待验收」。
