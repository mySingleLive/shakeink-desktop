# 628 · 创作向导自定义标签 验证记录

日期：2026-12-10。实现依据 `docs/628-custom-wizard-tags-plan.md`（第 2 版）与 `docs/628-custom-wizard-tags-test-cases.md`（第 2 版）。

## 1. 单元

命令：

```
node --import tsx --test tests/unit/custom-wizard-tags.test.ts tests/unit/custom-wizard-tags-settings.test.ts \
  tests/unit/custom-wizard-tags-filter.test.ts tests/unit/creation-tags-store.test.ts tests/unit/creation-tags-ipc.test.ts \
  tests/unit/creation-position-freeform.test.ts tests/unit/configuration-transfer.test.ts tests/unit/settings-linux-namespace.test.ts \
  tests/unit/settings-close-flush.test.ts tests/unit/profile-ipc.test.ts tests/unit/versioned-store.test.ts
```

结果：**124 项通过、0 失败**（其中本次新增 56 项）。

| 文件 | 覆盖 |
| --- | --- |
| `custom-wizard-tags.test.ts` | CT-01..19 纯函数与 schema |
| `custom-wizard-tags-settings.test.ts` | CT-SET-01..06、CT-CFG-01..04 |
| `custom-wizard-tags-filter.test.ts` | CT-FLT-01..09、CT-POS-01..05、CT-REG-01..02 |
| `creation-tags-store.test.ts` | CT-STORE-01..07、CT-IPC-01 |
| `creation-tags-ipc.test.ts` | CT-IPC-02..04（主进程分支） |

## 2. 浏览器

命令：`node --import tsx --test tests/browser/custom-wizard-tags.test.ts`

结果：**20 项通过、0 失败**（CTB-01..20）。夹具为真实 `CreateNovelDialog` + 真实 Tailwind 样式表，桌面桥与模板接口为桩；本层不证明持久化。

## 3. 类型检查

`npx tsc --noEmit --incremental false` → 0 错误。

## 4. 真实 Electron

驱动：`scripts/verify-custom-tags-628.mjs`；前置 `npm run build`；隔离数据根 `~/shakeink-test-roots/custom-tags-628`；只有 `dialog.showOpenDialog` / `showSaveDialog` 在主进程被替换，渲染层、IPC、服务与磁盘写入均为真实。

| 轮次 | 结果 | 说明 |
| --- | --- | --- |
| r1 | 10/11 | CTE-06c 判据误写成等待应用退出（macOS 关窗不等于退出应用） |
| r2 | 9/11 | 模板基线读取过早；关窗轮询在页面关闭后抛错（窗口其实已关闭） |
| r3 | 11/11 | 修正驱动后全部通过 |
| r4 | 11/11 | 修复「添加自定义题材后已选模板被裁剪」后重跑 |
| r5 | 11/11 | 代码审核 10 项修复完成后重新构建并重跑 |

证据：`docs/628-custom-wizard-tags-evidence/r5/result.json` 与同目录截图（`01-added.png`、`02-reopened.png`）。

覆盖：五类自定义标签落盘 `state.json`、重开应用后仍在、删除后重开不再出现、自定义子类归属、模板列表不受自定义值影响、建书后 `authorPosition.genre` 为自定义题材且无题材待确认、真实写入失败（隔离根只读）时界面提示并回滚、失败后配置导出仍成功且不含该分组、失败后窗口仍能真正关闭、全程无页面脚本错误。

## 5. 代码审核与自查发现并修复的缺陷

添加自定义题材成功后，界面用添加前的 `filters`（其 `custom` 尚不含新题材）重建筛选，导致 `isTemplateVisible` 重新按内置规则过滤题材、`pruneInvisiblePicks` 把已选模板清回空白。修复：落盘后用 store 中的最新自定义标签重建筛选。回归用例 `CTB-19`；已验证还原修复后该用例失败、恢复后通过。
独立代码审核（`docs/628-custom-wizard-tags-code-review.md`）提出 10 项，已全部修复并补回归用例：

- F1 重名校验改用全频道并集（CT-18、CTB-20）；
- F2 写入串行化与失败回滚一致（CT-STORE-07）；
- F3 标签名禁止分隔符与换行，避免定位段回读时被拆散（CT-16）；
- F4 落盘后用最新筛选重建（`latestFiltersRef`）；
- F5 写入失败后重读主进程快照；
- F6 `customTags` 各字段默认值（CT-SET-06、CT-19）；
- F7 `addCustomTag` 接受内置词表（CT-18）；
- F8 拒绝原型链键名并改用 `Object.hasOwn`（CT-17）；
- F9 订阅按来源引用判断，避免无谓重建；
- F10 打开时读 store 当前值、ref 同步改 `useEffect`。

## 6. 全量单元与集成用例

命令（并行，默认并发）：

```
node --import tsx --test tests/unit/*.test.ts
node --import tsx --test tests/integration/*.test.ts
```

| 套件 | 结果 | 耗时 |
| --- | --- | --- |
| 单元 | 5344 项：通过 5285，失败 59 | 约 30 分钟 |
| 集成 | 329 项：通过 326，失败 3 | 约 11 分钟 |

**失败归因（已逐文件复验）**：

- 59 项单元失败分布在 19 个文件（`lotm-import-audit`、`lotm-local-import-audit`、`novel-import-*`、`root-relocation-*`、`root-maintenance-*`、`startup-recovery-window`、`renderer-prompts`、`release-optimization`、`model-configuration` 等），与本次改动无交集。
- 把这 19 个文件用 `--test-concurrency=1` 串行重跑：**当前工作区 0 失败**；在干净 HEAD 工作树（`git worktree`，未含本次改动）上同样 0 失败。
- 3 项集成失败（`chat-detached-heartbeat`、`database-seed-recovery`、`inbox-lease-startup`）串行重跑：**当前工作区 6/6 通过**；干净 HEAD 工作树反而 4 项失败（该工作树缺少未跟踪的本地夹具）。
- 结论：这些失败来自整套并行运行时的资源争用与环境差异，**没有一项可归因于本次改动**。未做整套串行重跑（预计数小时）。

## 7. 未执行与已知限制

- Windows 未执行（仅 macOS 真实 Electron）。
- 主题面板改频道时仍会把自定义题材重置为「全部」（方案已列为已知限制，未改代码）。
- `positionError` 不认识自定义题材：无 `authorPosition` 的作品走 AI 提交主题或导入时会被拒（已知限制）。
- 浏览器层使用桩，不证明持久化；持久化由 §4 的真实 Electron 证明。