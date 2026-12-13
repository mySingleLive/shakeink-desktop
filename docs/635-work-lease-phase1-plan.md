# 635 · 作品锁第一阶段技术方案（S1 + S5 + S4）· 第四版

依据：`docs/633`、`docs/634`（用户 2026-12-12 审核通过）。
状态：**第四版**。第一版经独立审核 FAIL（B1–B5/I1–I7）→ 第二版经复审提出 N1–N7 → 第三版经第三轮复审提出 P1/I1–I4 → 本版已逐条修订，并按独立 code review 补齐 `ordinaryWorkerReady` 门、`bound()` 整批中止、rename 后失败自释放锁。

## 0. 修订摘要

| 轮次 | 关键修订 |
| --- | --- |
| v1 → v2 | B1 改用权威根；B2 判定交给 `prepare`；B3 透传 `probePid`；B4 `release()` 幂等 + 统一关闭助手；B5 **S4 改方案 B′**；I3 `readMetadata`；I5/I6 取消 pending 目录与品牌改动；I7 平台化 fsync；I2 自建超时 |
| v2 → v3 | N1 补 `namesForWork`；N2 锁路径改为**作品目录**并按作品家族取 `names`；N3 重试前 `cancel()`；N4 `bound()` 只放 `assertHost`、`assertWorkClosed` 只校验作品身份；N5 S5 落在 `failed()` **通用失败路径**；N6 更正空锁窗口表述并把最终两步改为同步调用；N7 明确 `cold()` 与命名 |
| v3 → v4 | P1 清单校验改为 `manifest.id===row.id && manifest.novelId===row.novelId && manifest.phase==='ready'`（索引行**没有** `phase` 字段，按 v3 字面实现会全量跳过）；I1 `mkdirSync` 后**同步**取锁目录身份并用 `assertDirectoryImmediately` 复核，再 `renameSync`；I2 目录 fsync 改用 `syncOwnedDirectory(leaseDirectory)`；I3 说明收件箱临时文件残留；I4 标注 S5 已实现、WLP-40 转为回归护栏；nit 区分 `directory-missing` 与 `identity-changed`、`cold()` 更名 `assertColdHost()` |

## 1. 范围与不变约束

做：S1 冷启动批量自动修复、S5 退出/启动失败兜底 + 释放幂等、S4 原子写入 `owner.json`。
不做：S3/S6/S7（第二阶段）、S2 缩小加锁范围（单独立项）、改 `WorkLeaseRecovery` 判定、改跨设备语义、改 UI、**改 `owner.json` 字段**（保持 `{token,pid,host}`，`ownerSchema` 为严格模式）。

不变约束：单写者保护不削弱；跨设备一律不碰；除锁目录与既有 `.<uuid>.tmp` 外不写作品目录；离线、无 HTTP 监听。

## 2. S1 · 冷启动批量自动修复

### 2.1 触发点

`desktop/main/index.ts` 的 `start()`：`rootRelocationPreflight` 为 `none` → `rootMaintenanceRequired` 为假 → **收件箱自动修复之后** → 作品扫描 → `launch()`。收件箱修复返回 false 时不执行作品扫描。

### 2.2 根来源与冷宿主（按 B1/N7）

```ts
const assertColdHost = () => {
  // 与 assertInboxColdHost 同源：worker/window/repository/modelService/BrowserWindow 任一存在即抛错；
  // 并复查 rootRelocationPreflight(bootstrapPath).mode === 'none' 与 !rootMaintenanceRequired(bootstrapPath)
}
const boot = await directoryIdentity(bootstrap); assertColdHost()
const authority = readRootAuthority(boot, assertColdHost)
if (authority.records.some(r => r.kind === 'application') || authority.unreadMigrationResultIds.length
    || authority.retainedMigration && !['complete','rolled-back'].includes(authority.retainedMigration.phase))
  return { recovered: [], skipped: [], reason: 'no-authority' }
const dataRoot = Object.freeze({ ...authority.pointer.root })
const marker = assertCurrentApplicationMarker(authority.pointer)
const bound = () => {
  assertColdHost(); assertRootAuthorityDirectory(boot); authority.assertCurrent()
  assertRootAuthorityDirectory(dataRoot)
  assertRootAuthorityFile(dataRoot, applicationNames(dataRoot).appMarker, marker)
}
```

任一步失败 → **整批跳过**，不抛错、不阻塞启动。

### 2.3 索引读取

```ts
const envelope = z.object({ schemaVersion: z.literal(1), revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER), value: catalogSchema }).strict()
const rows = envelope.parse(await readMetadata(join(dataRoot.path, 'catalog.json'), 4 * 1024 * 1024)).value
```

`catalogSchema` 是**数组**（`workspaces.ts:29`），信封为 `{schemaVersion,revision,value}`。缺失或不可解析 → `no-catalog`，整批跳过。

### 2.4 每个作品（按 B2/B3/N1/N2/N3/N4）

命名：`dataRoot` = 应用数据根；`work` = 作品目录（`row.path`）；`names` = **该作品自己的品牌家族**。

1. `const work = await directoryIdentity(row.path)` 失败：errno 为 `ENOENT`/`ENOTDIR` → `directory-missing`；其它（含 realpath 不符）→ `identity-changed`。
2. `work.device/inode` 与 `row.identity` 不符 → `identity-changed`。
3. `const brand = await readWorkBrand(work)`；失败 → `brand-unreadable`；`names = brand.names`；**清单校验**：`manifest.id === row.id && manifest.novelId === row.novelId && manifest.phase === 'ready'`，否则 `manifest-mismatch`（索引行 `recordSchema` 没有 `phase` 字段，只能与作品清单的 `phase` 比 `ready`）。
4. `lstat(join(work.path, names.lock))` 为 ENOENT → `no-lock`（唯一保留的自研预检）。
5. 其余交给 `WorkLeaseRecovery`：

```ts
const recovery = new WorkLeaseRecovery({
  namesForWork: () => names,                    // N1：不传则默认 LEGACY_NAMES，当前家族作品会被判 BRAND_CONTROL_CONFLICT
  assertHost: bound,                            // N4：宿主证明只放这里
  // 冷启动下没有任何引擎打开；宿主证明已在 assertHost 里。
  // 不在这里再校验作品身份：恢复模块自己会 assertDirectory(work) 并报 WORK_CHANGED，
  // 若在此重复校验，作品身份变化会被掩盖成 WORK_NOT_CLOSED。
  assertWorkClosed: () => undefined,
  assertConfirmed: (id, w, owner) => {
    bound()
    if (!approved || approved.requestId !== id
      || JSON.stringify(w) !== JSON.stringify(approved.work)
      || JSON.stringify(owner) !== JSON.stringify(approved.owner)) throw Error('CONFIRMATION_REQUIRED')
  },
  probePid: options.probePid,
})
const preview = await recovery.prepare(work); approved = preview
const result = await recovery.recover(preview.requestId)
// N3：必须 cancel，否则下次 prepare 命中 RECOVERY_BUSY
await recovery.flush(); recovery.cancel(preview.requestId)
```

`recover` 必须返回 `recovered`；`cleanup-pending` → `recovery-failed`（锁与审计保持现状，下次启动重试）。

错误码映射：

| `WorkLeaseRecoveryError.code` | 跳过原因 |
| --- | --- |
| `OWNER_FOREIGN` | owner-foreign |
| `OWNER_ALIVE` | owner-alive |
| `OWNER_UNCERTAIN` | owner-uncertain |
| `OWNER_INVALID` / `OWNER_CHANGED` | owner-unreadable |
| `LOCK_CONTENTS_UNKNOWN` / `LOCK_CHANGED` | lock-unreadable |
| `WORK_CHANGED` | identity-changed |
| `WORK_NOT_CLOSED` | recovery-failed（冷启动下不应出现） |
| `AUDIT_*` | audit-unreadable |
| `HOST_NOT_OWNED` | **整批中止**（`host-lost`） |
| 其它 | recovery-failed |

关键：`empty-lock`（上次恢复做到一半）由 `prepare` 原生支持，不被判死；无审计的空锁目录是 `OWNER_INVALID`，留给 S7。

### 2.5 预算

每作品最多 2 次尝试、间隔 250ms，**每次重试前 `cancel()`**；整体 `deadlineMs` 默认 5000ms；超时后剩余作品记 `budget-exhausted`，已完成的不回滚。

### 2.6 报告

`{ recovered: string[]; skipped: { workId; reason }[]; reason?: 'no-authority' | 'no-catalog' | 'host-lost' }`，只含 workId 与枚举，**不含路径、标题、进程号**。

## 3. S5 · 退出路径兜底

### 3.1 统一关闭助手

```ts
private async closeConnection(connection: Connection) {
  let failure: unknown
  try { await connection.db.$disconnect() } catch (error) { failure = error }
  try { if (!connection.engine.closed) await connection.engine.close() } catch (error) { failure ??= error }
  // 只有引擎确认关闭才释放锁：否则别的进程会在我们仍可写时打开同一个库。
  if (connection.engine.closed) { try { await connection.unlock() } catch (error) { failure ??= error } }
  if (failure) throw failure
}
```

替换 `disconnect()`（:732-735）、`connect()` 的 catch（:637）、收件箱 catch（:673）。`create()`/`open()` 的 `finally`（:363、:457）与 `retireStaleWorks`（:494-495）保持既有语义，靠幂等 `release()` 兜底。

### 3.2 `release()` 幂等

增加 `released` 标记：完整释放（`rmdir` 成功）后置位，再次调用直接返回。修复「首次解锁成功但调用方仍抛错 → 槽位留在 `slots` → 下次 `closeConnections` 二次解锁对已删除目录 `assertDirectory` 必抛错 → `close()` 永久失败」。

### 3.3 主进程失败路径（按 N5）

现状：`failed()` 的**通用失败路径**（`index.ts:1217-1219`）直接 `app.exit(1)`，**既不关闭也不终止 worker**，已打开的库锁全部残留。

改为（放在通用失败路径，`failedRootCode` 分支保持原样）：

```ts
if (worker && !ordinaryWorkerExited) {
  if (ordinaryWorkerReady) {
    // RpcPeer.call 无超时；worker 的 close 会 await ready，PGlite 初始化中必然超时，由 terminate 兜底。
    await Promise.race([service.call('close').catch(() => undefined), new Promise(resolve => setTimeout(resolve, 3000))])
  }
  await worker.terminate()
}
dialog.showErrorBox(...); app.exit(1)
```

`ordinaryWorkerReady` 在 `launch()` 的 `rootStartup.status === 'ready'` 时置位。

## 4. S4 · 原子写入 owner.json（方案 B′，按 B5/N6）

### 4.1 为什么不用方案 A

方案 A（先建 pending 目录再 `rename` 就位）把互斥原语从原子 `mkdir` 换成 check-then-rename：对方 `mkdir(lock)` 后我方 `lstat` ENOENT 再 `rename` 覆盖空目录成功，对方 `writeFile('wx')` 失败并走 `assertDirectory(leaseDirectory); rmdir(lock)`，若其 `leaseDirectory` 已是我方目录就会 **rmdir 掉我方锁**——我方仍持有数据库却无锁，可能出现第二写者。

### 4.2 方案 B′

```
1. assertRegistration?.(); brandRootIdentity; assertBrandControls            （不变）
2. temporary = join(path, '.' + randomUUID() + '.tmp')                        ← 沿用 atomicWrite 既有临时名
   open(temporary,'wx',0o600) → writeFile(JSON) → handle.sync() → close      （异步，落位前已 fsync）
   失败 → 抛出（此时尚未创建锁目录）
3. assertRegistration?.()
   抛错 → unlink(temporary) → 抛出
4. mkdirSync(lock)                                                            ← 同步
   ├─ EEXIST → unlink(temporary) → 走现有「已存在锁」分支（stale / in-use 判定与锁字节不变）
   └─ 其它错误 → unlink(temporary) → 抛出
5. captured = { path: lock, device, inode }（**同步** lstatSync/realpathSync 取锁目录身份）
6. renameSync(temporary, join(lock,'owner.json'))                             ← 同步、原子；与第 4 步之间不让出事件循环
   失败 → assertDirectoryImmediately(captured)（同步复核）：
        复核失败（目录被替换）→ **全部保留**（锁目录 + 临时文件）并抛出；
        复核成功 → rmdirSync(lock) + unlink(temporary) → 抛出
7. leaseDirectory = await directoryIdentity(join(await realpath(path), names.lock))
8. await syncOwnedDirectory(leaseDirectory)                                   ← win32 由既有实现跳过
9. assertHeld / release 不变（release 见 §3.2）
```

效果与诚实边界：

- **截断/半截 `owner.json` 被根除**：内容经 `rename` 原子落位且落位前已 fsync。
- **空锁目录窗口**：最终两步改为同步调用后，进程内**不再有可观察的空锁状态**（无事件循环让出）；只有在这两次系统调用之间进程被 `kill -9` 才会留下空锁目录——该残留由第二阶段 S7 兜底。**本阶段不声称缩小了跨进程的空锁窗口**（N6）。
- 同步 fs 的用法沿用 `work-lease-recovery.ts` 的 `immediately()` 先例（关键区间不让出）。
- 临时文件名 `.<uuid>.tmp` 是既有约定：`discardImportCreation` 的 `temporary` 正则已识别并清理，`holdsWorkStorage` 的 `ATOMIC_TEMPORARY` 已识别，`assertBrandControls` 只禁另一品牌的 `leaseTemporaryPrefix`。**无需改 `brand-names.ts`，无需登记新清单。**
- **收件箱临时文件残留（I3）**：收件箱走同一 `lockDirectory`，临时文件落在 `<dataRoot>/inbox/.<uuid>.tmp`。`ownedRootFile` 不识别该名字，`collectClosedRootFiles` 会把它记为 **preserved**（既不报错也不清理）。这不是新类别——`atomicWrite` 今天就可能在数据根留下同样的文件；本阶段接受该残留，不新增清理路径（清理留作后续卫生项）。

### 4.3 不变

锁的最终形态仍是「目录 + 单个 `owner.json`」；`readLock`、`deleteWorkFolder`、`discardImportCreation`、收件箱启动判定、`WorkLeaseRecovery` 均不受影响。

## 5. 文件清单

| 文件 | 改动 |
| --- | --- |
| `desktop/main/work-lease-startup-recovery.ts` | 新增（S1） |
| `desktop/main/index.ts` | `start()` 增加一次调用；`launch()` 记录 `ordinaryWorkerReady`；`failed()` 通用路径先关闭再终止（S5） |
| `desktop/service/workspaces.ts` | `closeEngineAndRelease` 助手、`release()` 幂等（**S5 已实现并验证**）、`lockDirectory` 原子写入（S4，待实现） |

## 6. 测试计划

见 `docs/636-work-lease-phase1-test-cases.md`（第二版）。

## 7. 已决问题（不再开放）

1. **根来源**：只用 `readRootAuthority`；relocation/maintenance 复查并入冷启动 guard，权威读取失败即整批跳过。
2. **空锁窗口**：第一阶段不补兜底，留给 S7；但把最终两步改为同步调用，消除进程内可观察的空锁状态。
3. **关闭超时**：3s，落在 `failed()` 通用失败路径（`failedRootCode` 分支中 `ordinaryWorkerReady` 必为 false，放那里是死代码）。
4. **预算**：每作品 2 次 / 250ms / 整体 5s；每次重试前 `cancel()`。

## 8. 台账

`docs/requirements-traceability.json` 追加第一阶段条目；verificationKind 区分「单元」「集成·真实库」「界面·夹具」「真实目标系统（macOS）」；Windows 标待验收。
