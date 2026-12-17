# 总结：正文抽卡不再要求再次配置模型

日期：2026-12-17

## 1. 结论

「作品创作 → 正文抽卡」在模型已配置并被选中的情况下被要求再次配置模型，**根因是抽卡链路自己的模型探测写错了**：

`src/lib/services/chapter.ts`（docs/621 C7 新增的本地小窗口探测）用 `resolveLocalModel(userId, "text", null)` 发起**正式调用语义**的模型解析，
显式 `null` 在主进程等于「作者明确未选模型」→ 必抛 `MODEL_NOT_SELECTED` → 主进程连发 `model-required` 弹窗引导；
同时 `await` 位于参数位使 `.catch` 失效，异常冒出 → 3 个抽卡角度全部失败 → 工具回给参谋「请先选择用于此任务的模型」。

**修复后**：正文抽卡（以及所有经 `prepareChapterGeneration` 的正文生成入口）正常产出候选，全程不再弹出任何「去配置模型」引导。

## 2. 改动

| 文件 | 说明 |
| --- | --- |
| `src/lib/services/chapter.ts` | 唯一产品改动：新增 `chapterGenerationRuntime(userId)`——回合内复用本轮已解析模型的授权快照（不再向主进程要模型）；回合外按任务默认 id 用 `selection` 意图解析（失败不发引导）；无可用 id 时零 RPC；任何失败降级为「不收缩上下文」 |
| `tests/helpers/chapter-draw-fixture.ts` | 抽卡就绪夹具（集成用例与 E2E 共用） |
| `tests/integration/chapter-draw-model-resolution.test.ts` | CD-I01..I06 回归用例 |
| `scripts/verify-chapter-draw-model.ts` | 真实目标系统 E2E（真实 ollama） |

未改动主进程模型服务/引导/弹窗、聊天路由、抽卡服务与工具实现。

## 3. 验证

- **TDD**：修复前集成用例 6 条全红、真实 E2E 红（3 条 `MODEL_NOT_SELECTED` 通知 + 3 次 `id: null` 解析，与用户截图一致）；修复后集成 7/7 绿；
- `npm run typecheck` 通过；
- **真实 ollama E2E 通过**：3 份候选均有实际正文、0 条 model-required 通知、0 次 `id: null` 解析、候选未自动采用、章节正文未被写入；
- 全量 `npm test`：通过 4875 条；41 条唯一失败 + 1 个文件级超时全部位于不导入本次改动模块的领域（导入审计、PDF、打包依赖闭包、窗口关闭、根目录迁移等），未做改动前基线对比（本机 git 不可用）。

## 4. 已知边界

- 回合外「任务默认 id 已失效」时，探测用 `selection` 不自愈 → 降级为不收缩上下文（不弹窗、不失败），真实生成仍按 `invoke` 自愈成功；
- 回合内仍会按授权快照做一次带缓存的端点探测（聊天路由的 `resolvedModel` 不含 `runtime`）；把 `runtime` 纳入作用域会连带改变 `generate.ts` 的本地预算与截断判定，未纳入本次改动；
- 模型流失败时 `consumeChapterGeneration` 仍会落库空候选并让抽卡工具返回 `ok=true`（既有行为）；本次 E2E 已用「每份候选 `wordCount > 0`」断言识别，不会假绿。

## 5. 未验证

- 安装包与 Windows；
- 作者真实的 DeepSeek 密钥（避免真实密钥与数据进入证据）；真实模型验证使用本地 ollama；
- 作者本机默认 ollama 实例当前因 Metal 初始化失败无法运行模型（与本次改动无关），真实 E2E 使用隔离的纯 CPU 实例完成。
