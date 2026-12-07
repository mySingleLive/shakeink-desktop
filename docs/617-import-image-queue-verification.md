# 617 导入图片改为保存后后台生成 —— 验证报告

日期：2026-12-04。依据：[调研](617-import-image-queue-research.md)、[技术方案](617-import-image-queue-plan.md)（含 §9 审核后修订）、[测试用例](617-import-image-queue-test-cases.md)、[代码审核](617-import-image-queue-code-review.md)、[用例审核](617-import-image-queue-test-cases-review.md)、[方案审核](617-import-image-queue-plan-review.md)。证据：`docs/617-import-image-queue-evidence/`。

## 结论

- 根因：新会话勾选图片时，主进程按"选中数 × 选项数 × 2.5 MiB ≤ 200 MiB"预估容量，超出即拒绝。头像加立绘时上限为 40 个角色，《诡秘之主》第一卷有 133–139 个角色，因此无法勾选。
- 修复后新会话不再做容量预估。导入过程中不生成图片；保存作品时把待生成清单写入作品库；保存后由后台队列在空闲时逐张生成。图片走面板同一条生成链路，同一时刻只生成一张，前台 AI 任务需要名额时后台立即让出。
- 真实 Electron 在最终构建上验证通过（iiq-r3 + bg-r3，全部断言通过）；此前 iiq-r2 + bg-r2 同样通过，bg-r1 发现的通知按钮残留问题已修复。图像端点是驱动进程内的**受控本机 OpenAI 兼容端点**（自定义提供方，`http://127.0.0.1:19617`，返回约 3 MB PNG，延迟 1.5 s），**不是真实图像模型**。真实图像模型下的生成质量、耗时和费用未验证。文本识别和导入使用真实 DeepSeek 模型。

## 自动化测试

| 范围 | 结果 |
| --- | --- |
| `tests/unit/import-image-queue.test.ts`（IIQ-U01、U02、U04–U15、U20–U24、U30–U32；U24 改为驱动 `BusinessGate` 行为） | 10/10 通过 |
| `tests/integration/import-image-queue.test.ts`（IIQ-U07、I01–I05、I10–I28 中已实现项） | 11/11 通过 |
| `tests/browser/novel-import-wizard.test.ts` IIQ-B01/B02/B03 | 通过 |
| `tests/unit/novel-import-scene-deferred.test.ts` IIQ-U07s 及旧路径 A2/A3f/A6 | 通过 |
| 旧"导入时生成"路径用例（NIW-C69/C70/C72/C73/C75–C77/C80–C82/C16b，改为显式旧会话） | 通过 |
| 全量（unit + integration + browser，6687 项） | 第二轮 6582 通过、105 失败 |

全量失败的判定方法：在干净的 HEAD worktree（`e2b7ebf`）上，用同样命令重跑全量中失败的 36 个文件。

- 第一轮新增 10 项失败，全部来自已有的 `closeData` 源码求值测试：改动在 `closeData` 中直接引用了 `modelService`。修复方式是把后台停止移到 `BusinessGate` 的 `beforeDrain` 钩子，并给 `desktop-backup-removal-ui` 测试注入 `ImportImageQueue` 桩。修复后这 10 个文件全部通过。
- 第二轮的 105 项中，102 项所在文件在 HEAD 上失败数相同或更多（monaco/text-context-menu/root-relocation/work-lease/lotm-import-audit 等，与 `chapter-reader-611` 记录的既有失败一致）。
- 剩余的 `content-drawer CD-03` 单独重跑时在两棵树上都是 20/20 通过，属于全量负载下的时序抖动。

IIQ-I03 验证的是清单写入与调用方同一事务（清单无效时同事务的其他写入一起回滚）；发布函数把清单写在其事务内（`publishWizardLinks` 的 `tx`）。未实现的用例：I06（旧会话发布）、调度器组件测试。I10 只检查提示词非空，没有比对面板拼装；I14 只测了 authRevision 变化，没有测删除或停用。

## 真实 Electron（隔离根 `~/shakeink-test-roots/iiq-617`）

数据根从只含 DeepSeek 文本模型的隔离根复制而来，没有作品。受控图像模型通过应用自身的设置 IPC 保存并设为默认（`drivers/setup-617.mjs`）。导入驱动复用既有《诡秘之主》向导驱动：只导第一卷"小丑"，目标只选角色，执行校验与保存。另加 617 补丁：在识别角色页通过真实复选框勾选头像与立绘。

| ID | 结果 | 证据 |
| --- | --- | --- |
| IIQ-E01 | 受控图像模型保存成功，清单页图片选项可用 | setup 输出 |
| IIQ-E02 | r1：139/139 个角色、r2：133/133 个角色，头像与立绘均勾选成功，无错误提示；说明文案为新文案 | `iiq-r2/image-options.json`、`image-options-ticked.png` |
| IIQ-E03 | 保存前受控端点收到 **0** 次图片请求（r2 起为断言）；会话 `tasks` 中图片任务 0 个 | `iiq-r*/image-import-phase.json` |
| IIQ-E04 | 保存成功，作品库清单 total=266（133×2）；后台进度通知出现 | `bg-r2/01-progress-notice.png`、`events.jsonl` |
| IIQ-E05 | 后台生成时：点击角色打开面板 p95 **75 ms**（暂停态 406 ms，首次打开偏慢），主线程延迟 p95 2 ms（暂停态 2 ms），业务 IPC 往返 p95 48 ms（暂停态 53 ms）；断言"p95 ≤ 暂停态 + 100 ms"通过 | `bg-r2/events.jsonl` open-*/probe-* |
| IIQ-E06 | 端点有 1 个在途请求时关闭：无"仍有创作任务运行"提示，262 ms 正常退出；在途请求被中止（端点记录 aborted=1） | `bg-r2/close.json`、`image-requests.jsonl` |
| IIQ-E07 | 重启后从 20 张继续，约 12 分钟完成；同时最多 1 个请求 | `bg-r2/readback.json` |
| IIQ-E08 | 133 个角色中 113 个有外观描述，113 个都有头像和立绘；20 个无描述的都没有图（跳过 40 张）；抽样 10 人各有 1 条头像、1 条立绘版本记录；角色面板与侧栏显示头像 | `bg-r2/readback.json`、`04-character-panel.png` |
| IIQ-E09 | 通知"暂停"后 15 s 内端点没有新请求，"继续"后恢复 | `bg-r2/02-paused-notice.png`、`events.jsonl` |

第三轮（最终构建，含 `BusinessGate.beforeDrain` 关闭路径）：iiq-r3 131/131 个角色勾选头像与立绘，保存前图片请求 0 次；bg-r3 清单 262 张，生成 216、跳过 46（23 人无外观描述），同时最多 1 张；端点有在途请求时关闭无提示、308 ms 退出，重启后从 20 张续跑至完成；打开面板 p95 95 ms（暂停态 417 ms），主线程延迟 p95 2 ms（暂停态 2 ms）。证据 `iiq-r3/`、`bg-r3/`。

bg-r1（第一轮）发现完成通知残留"隐藏/暂停"按钮（sonner 同 id 合并选项），已改为每类通知独立 id，bg-r2 截图确认按钮不再残留。

## 已知问题与后续

- 启动扫描会逐个读取每部作品的清单状态，作品很多时会多次打开作品库（代码审核 #4）。后续可在全局库维护"有清单的作品"索引。
- 两轮导入都记录到页面错误 `Cannot read properties of undefined (reading 'kind')`，发生在保存后驱动打开世界线面板时，窗口显示"This page couldn't load"。docs/615 的 cd-r1 运行中有同样的错误，因此不是本次改动引入的。本次没有定位，记为既有问题。
- 真实图像模型未验证：所有隔离根都没有图像模型 Key。需要作者在隔离根添加一个真实图像模型后，重跑 `drivers/bg-617.mjs`。
