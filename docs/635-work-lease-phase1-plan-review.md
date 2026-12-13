# 635 · 第一阶段技术方案 独立审核记录

审核方：独立子代理（verifier），2026-12-12。审核对象：`docs/635-work-lease-phase1-plan.md` 第一版。
结论：**FAIL（需修改后实施）**。B1–B5 为阻断项，I1–I7 为重要项。方案第二版已逐条修订（见 `docs/635` §0）。

## 阻断项

| 编号 | 问题 | 证据 | 第二版处理 |
| --- | --- | --- | --- |
| B1 | S1 的根目录来源不权威且可能为 null | `root-relocation-preflight.ts:34-39` 在无 `data-root.json` 且无历史时返回 `{mode:'none',pointer:null}`；收件箱取的是 `readRootAuthority` + `assertCurrentApplicationMarker`（`inbox-lease-recovery.ts:60-63`），真正根由 worker `startOwnedRoot` 决定（`service/index.ts:57-62`、`main/index.ts:447`） | 改用 `readRootAuthority` + `assertCurrentApplicationMarker`；任一不成立整批跳过 |
| B2 | S1 自研预检会把 cleanup-pending 永久锁死 | `work-lease-recovery.ts:259-263` 先 unlink owner.json 再 rmdir，rmdir 失败即 `cleanup-pending`（锁目录为空、审计 `phase:'observed'`）；`prepare` 本身支持 `empty-lock`（:198-199），而第一版第 5 步会把它当 `lock-unreadable` 跳过 | 删除自研预检，只保留「无锁目录 → 跳过」，其余交给 `prepare` 并按错误码映射 |
| B3 | `probePid` 未透传 | `work-lease-recovery.ts:161-166` 用 `this.options.probePid ?? process.kill` | 显式透传 |
| B4 | S5 会让 `close()` 永久 reject | `workspaces.ts:158-166` 的 `release()` 在 `ownerRemoved` 分支对已 rmdir 的目录做 `assertDirectory` → 二次释放必抛错；首次「解锁成功但仍抛错」会让槽位留在 `slots`（:751-753）→ 下次 `closeConnections` 二次解锁抛错 → `close()` 永久失败 | `release()` 增加 `released` 幂等标记；解锁点统一走 `closeConnection` 助手 |
| B5 | S4 方案 A 违反「单写者保护不削弱」 | POSIX `rename` 可覆盖空目录；对方 `mkdir(lock)` 后我方 `lstat` ENOENT 再 `rename` 成功替换，对方 `writeFile('wx')` 失败走 `workspaces.ts:157-158` 的 `assertDirectory(leaseDirectory); rmdir(lock)`，若其 `leaseDirectory` 已是我方目录则 **rmdir 掉我方锁**，我方仍持有数据库却无锁 | 改用方案 B′（保留 `mkdir` 互斥 + 临时文件 `rename` 原子落位） |

## 重要项

| 编号 | 问题 | 第二版处理 |
| --- | --- | --- |
| I1 | S5 未覆盖其余解锁点（:637、:673、:363、:457、:494-495） | 统一 `closeConnection` 助手；`retireStaleWorks` 保留刻意语义，靠幂等 `release()` 兜底 |
| I2 | `RpcPeer.call` 无超时（`service/rpc.ts:24-31`）；`failedRootCode` 分支 worker 可能正在 PGlite 初始化 | 自建 `Promise.race` 3s；仅在 worker ready 时才先关闭 |
| I3 | `VersionedStore.read()` 是普通 `readFile`（无 `O_NOFOLLOW`/nlink），且文件缺失返回默认 `[]` 使 `no-catalog` 分支不可达 | 改用 `readMetadata` + 显式信封 schema；缺失/不可解析都记 `no-catalog` |
| I4 | 主进程 import `catalogSchema` 无新增打包风险（`legacy-recovery-preflight.ts:7` → `application-restore-layout.ts:13` 已如此；`build-desktop.mjs` 用 `packages:'external'`） | 确认成立；只取 schema，不在主进程 `new Workspaces` |
| I5 | 新增「禁止另一品牌 pending 前缀」会把残留目录变成永久 `unavailable` | 取消该改动（方案 B′ 不引入 pending 目录） |
| I6 | pending 名称会污染 `discardImportCreation`（:400-403 视 `.shakeink*` 为 foreign）、`holdsWorkStorage`（:37）、`owned-root-files.ts:51` | 临时文件名改用既有 `.<uuid>.tmp` 约定，三处清单均已识别，无需登记 |
| I7 | Windows 目录 fsync 不可用（`versioned-store.ts:18-23`、`root-ownership.ts:159-166` 均跳过） | 目录 fsync 走既有 `syncDirectory`；文件 fsync 用 `handle.sync()` |

## 可选/nit

- 第一版称 cleanup-pending 时「锁与审计保持原样」不准确：审计已被写成 `phase:'observed'`（`work-lease-recovery.ts:250-254`）——第二版措辞已改。
- 回归清单建议补 `tests/unit/release-startup-lifecycle.test.ts`（`failed()` 路径）——已补入 636。

## 审核方对第一版 §7 四点的推荐（第二版采纳）

1. 选方案 B（保留 `mkdir` 互斥）。
2. 本阶段不清理残留 pending。
3. 保持「先收件箱后作品」。
4. 每作品 2 次 / 250ms 保留；整体预算由 10s 降到 3–5s（第二版取 5s）。

## 审核方实际核对过的文件

`docs/635`、`docs/633`、`docs/634`；`desktop/service/workspaces.ts`、`desktop/core/work-lease-recovery.ts`、`desktop/main/inbox-lease-recovery.ts`、`desktop/main/index.ts`、`desktop/core/brand-names.ts`、`desktop/shared/brand-names.ts`、`desktop/core/root-ownership.ts`、`desktop/core/versioned-store.ts`、`desktop/service/closed-work-lease-target.ts`、`desktop/service/work-unavailability.ts`、`desktop/main/application-restore-layout.ts`、`desktop/main/legacy-recovery-preflight.ts`、`desktop/main/root-relocation-preflight.ts`、`desktop/core/root-authority.ts`、`desktop/service/rpc.ts`、`desktop/service/database/pglite-adapter.ts`、`desktop/service/index.ts`、`desktop/main/owned-root-files.ts`、`desktop/main/work-lease-handoff.ts`、`scripts/build-desktop.mjs`。
