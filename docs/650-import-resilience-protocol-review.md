# 650 导入向导 v4 步骤、持久化与界面交叉审查

本次按 [实施方案](650-import-resilience-plan.md) 和 [验收用例](650-import-resilience-test-cases.md) 检查 27 步协议、旧会话恢复、设定调度、来源选择和只读预览。以下记录独立复现、修复及复核范围。

## 已修复并复核

1. **同名情节丢失和跨批覆盖。** 在 [合并逻辑](../desktop/core/novel-import.ts) 中把同名“重逢”分别作为爽点与泪点传入，修复前只保留一条并产生类别冲突。[设定批次提交](../desktop/main/novel-import.ts) 还会按模型返回的 ID 移除已有条目。修复后同名不同类别独立保存，同名同类别合并证据，重复 ID 只重分配给新设定。回归中故意沿用角色和世界 ID，两项原实体保持不变。
2. **无模型时无法按原文导入。** 在未配置模型的合成会话中直接沿用界面默认项，推断复选框已禁用，主进程仍按全选处理。多卷正文在识别卷章前要求配置文本模型，单章正文在确认时要求文本及审核模型。修复后可走本地结构确认并继续。默认未点选推断项的 [控制器回归](../tests/integration/novel-import-v4-resilience.test.ts) 已通过。
3. **完成任务与实际产物混淆。** 共享情节请求只返回一种类型时，两步可均已处理。此前无结果的步骤也标为已导入且开放空白预览。[主进程投影](../desktop/core/novel-import.ts) 和预览读取现在共用 `wizardSettingResults`，按类别输出 `resultCount`。[结果列表](../src/components/desktop/NovelImportWizard.tsx) 使用计数区分未发现、跳过和已导入，已导入目录仅包括可预览条目，并用 ID 索引取代逐行全表查找。此项复核了代码路径。
4. **筛选下的世界观父子勾选。** 搜索仅命中父节点时，旧行为可能修改不可见子项。修复后匹配世界名称会展示受影响子项，批次过滤只展示匹配任务。树搜索、层级和原折叠状态的 [单元回归](../tests/unit/novel-import-resilience-ui.test.ts) 已通过。
5. **来源及预览的迟到回执。** [来源面板](../src/components/desktop/NovelImportSources.tsx) 在原生选择及确认后检查窗口、会话和当前步骤。[桥接层](../src/lib/desktop/novel-import.ts) 在选择冲突或未消费授权时释放来源。[阅读器](../src/components/desktop/NovelImportPreview.tsx) 在版本更新且同一会话、同一步骤时只允许重新读取一次。逐页内容按偏移拼接，正文直接显示，设定复用聊天图表渲染及源码回退。此项以静态走查和控制器预览越界用例为依据。

## 旧会话恢复

[旧步骤迁移](../desktop/core/novel-import-wizard-state.ts) 按任务 ID 把旧世界观阶段的主题、文风、金手指、爽点、泪点拆开，已完成和跳过项保持终态，失败项可重试。检查了仅资料、单独选择爽点或泪点、共享请求、跳过失败、重选和过期任务操作。

另发现并修复旧保存恢复边界。假设旧版 `g-trope` 任务已跳过，数据库已写入但保存收尾中断。用合成会话分别在迁移前后执行 `importPlanHash` 和 `importHash(buildPublicationRecordForTest(s))`，前者一致，后者因跳过记录改名和拆分而变化。[发布器](../desktop/service/novel-import-publish.ts) 严格核对原快照，会拒绝这次恢复。修复后已有发布记录的旧会话仅迁移向导进度，保留原跳过记录。[两次连续恢复的回归](../tests/unit/novel-import-wizard-settings.test.ts) 确认两种摘要均保持一致，两个新步骤均为已跳过。

## 执行证据

Node 24.24.0 下执行以下组合回归，最后一轮 37 项通过，失败、跳过、取消均为 0。覆盖四类实体重试、在途取消后迟到结果、跳过、无模型、EPUB 分节、设定任务、引用隔离和树状态。复跑也覆盖了 [另一份交叉审查](650-import-resilience-code-review.md) 发现的无归属设定清理，新增测试先复现候选侧残留，再确认两侧关联冲突、失效决定及暂缓记录同步清理且保留无关决定。

中间一轮，场景重试用例轮询未读到测试环境中仅持续 50 毫秒的退避状态。单独复跑和随后整组复跑均通过。已建议用控制器实际发出的状态事件验证这一瞬间，降低轮询受机器负载影响的风险。

```sh
node --import tsx --test --test-reporter=tap \
  tests/unit/novel-import-wizard-settings.test.ts \
  tests/unit/novel-import-resilience-ui.test.ts \
  tests/unit/novel-import-resilience-references.test.ts \
  tests/integration/novel-import-v4-resilience.test.ts
```

本报告只计入合成测试和代码审查。原生窗口实操、真实图书、真实模型和全量验收由主验收记录单独列出。
