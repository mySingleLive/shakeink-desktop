# 637 · 作品锁第一阶段验证

范围：`docs/635-work-lease-phase1-plan.md`（第四版）的 S1 冷启动批量自动修复 + S5 退出路径兜底 + S4 原子写入 owner.json。
用户 2026-12-12 审核通过 `docs/634`，并指定先做 S1+S5+S4，验证通过后再做 S3+S6+S7。

## 1. 结果

| 项 | 结论 |
| --- | --- |
| S1 冷启动自动修复 | 已实现；真实目标系统验证通过 |
| S5 退出路径兜底 + 释放幂等 | 已实现；集成与单元通过 |
| S4 原子写入 owner.json | 已实现；单元通过 |
| 独立 code review | 首轮「需修改后合并」，3 个阻断项（B1/B2/B3）与重要项 I4 已修复并复测 |

## 2. 验证矩阵

| 范围 | 文件 | 结果 |
| --- | --- | --- |
| S1 单元 | `tests/unit/work-lease-startup-recovery.test.ts` | 4/4 |
| S1 集成（真实 PGlite + 真实恢复协议） | `tests/integration/work-lease-startup.test.ts` | 1/1 |
| S4 单元 | `tests/unit/work-lease-lock-directory.test.ts` | 4/4 |
| S5 集成 | `tests/integration/work-lease-release.test.ts` | 3/3（WLP-40 修复前失败，实现后转绿） |
| 主进程失败路径 | `tests/unit/work-lease-startup-failure.test.ts` | 3/3 |
| 回归 · workspaces 集成 | `tests/integration/workspaces.test.ts` | 9/9 |
| 回归 · 收件箱启动集成 | `tests/integration/inbox-lease-startup.test.ts` | 3/3（需串行；并行时 25s 启动等待会超时） |
| 回归 · 锁相关单元 | `work-lease-recovery*`、`work-lease-handoff*`、`work-lease-main*`、`closed-work-lease-*`、`inbox-lease-*`、`brand-names` | 85/85 |
| 回归 · 启动分支单元 | `startup-recovery-main`、`inbox-lease-startup-116-review`、`root-relocation-main`、`backup-removal-root-independent-review` 等 | 38/38（补绑定后） |
| 类型检查 | `tsc --noEmit` | 本次范围无错误；仅剩 `src/lib/sop/runner.ts` 的 2 个既有错误（其他在途改动） |

## 3. 真实目标系统（macOS arm64，隔离数据根，开发构建）

脚本：`scripts/verify-work-lease-startup.mjs`；证据：`docs/evidence/work-lease-startup/`。

| 检查 | 结果 |
| --- | --- |
| 首次启动建立数据根并干净退出，作品目录无残留锁 | 通过 |
| 植入本机已死 owner 的残留锁后再次启动：审计 `phase=recovered`、植入的锁被替换为应用自己的新锁、作品可打开、界面无「作品锁未释放」 | 通过 |
| 活进程持有的锁未被自动恢复：`owner.json` 字节不变，作品按「正在别处使用」呈现 | 通过 |

截图：`native-01-first-launch.png`、`native-02-auto-recovered.png`、`native-03-live-owner-preserved.png`。

过程说明：前两次运行失败，原因分别是（a）用 Playwright 的 `app.close()` 强杀而非走应用自身退出流程；（b）验证启动的是 `dist/` 旧构建，不含本次改动——重新 `npm run build:desktop` 后通过。

## 4. 未执行与限制

- 全量 `npm test`（单元 + 集成）未跑完；本阶段以定向回归 + 真实目标系统为准。
- Windows 原生验收未执行（台账标待验收）。
- 验证对象为开发构建（`npm run build:desktop` + `electron .`），非签名安装包。
- 空锁目录（进程恰好在 `mkdir` 与 `rename` 两次系统调用之间被杀）仍无修复路径，按方案留给第二阶段 S7。
- 收件箱临时文件残留会被数据根清单记为 preserved，沿用 `atomicWrite` 既有约定，本阶段不新增清理路径。

## 5. 第二阶段待办（S3 + S6 + S7）

- S3 owner 身份加固：pid + 进程启动令牌，消除 pid 复用、EPERM、主机名变化三类永久死结。
- S6 解除「移除 ↔ 修复」死锁：从列表移除后再打开被锁拒绝、修复又要求作品在索引里。
- S7 把空锁目录、截断 owner.json、锁目录含未知文件降级为可修状态。
- 顺带：缩小列表加锁范围（S2）单独立项；`scripts/verify-works-loading.mjs` 与 `scripts/smoke-work-lease.mjs` 的期望需按 S1 行为更新。
