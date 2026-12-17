# 独立审核记录

日期：2026-12-17
审核者：独立 verifier 子代理（只读，不修改项目文件）

## 1. 方案与用例审核（实现前）

**结论：有条件通过。**

### 1.1 阻塞问题与处理

| 编号 | 问题 | 处理 |
| --- | --- | --- |
| B1 | 方案回退分支仍会在 `textModelId = null` 时把显式 `null` 传给主进程，与「绝不传显式 null」自相矛盾 | 已改：`const modelId = modelIdForRole(defaults, "text"); if (!modelId) return undefined`——无可用 id 时**零 RPC**（`chapter.ts:106-107`） |
| B2 | 缺少回合外（面板直连生成）成功路径用例；CD-I03 的断言与入口错配 | 已补 CD-I04（回合外成功、零通知、探测 `intent=selection` 且带具体 id、真实生成只解析一次）；CD-I03 改为「模型记录存在但未选择默认」，并去掉与面板入口无关的 DRAW_FAILED 文案断言 |
| B3 | 缺少 C7 收缩、非 custom 零探测、`MODEL_CONTEXT_OVERFLOW` 回归用例 | 已补 CD-I05（C7 收缩仍生效）与 CD-I06（预设供应商零 `/api/show` 探测） |

### 1.2 事实修正（已写入文档）

- `01-research.md` §5 增加 `improveChapterContent` 一行（不经 `prepareChapterGeneration`，不在本范围）；
- `01-research.md` §6 修正「只有 `chapter.ts:115` 传显式 null」的不准确表述（其余调用点传的是 `modelIdForRole(...)` 的真实值，属既有正确语义）；
- `02-technical-plan.md` §2.1/§2.2/§2.3 补充：回合内仍会按授权快照做一次**带缓存**的端点探测（`route.ts:263` 的 `resolvedModel` 不含 `runtime`）；`selection` 仍会 reject，必须 `try/catch`；`selection` 关闭失效 id 自愈的边界；非本地模型精确为 `provider ≠ custom`。

## 2. 代码评审（实现后）

**结论：有条件可合并**——产品代码改动正确、无产品逻辑阻塞；合并条件为下列测试/文档问题。

### 2.1 阻塞问题与处理

| 编号 | 问题 | 处理 |
| --- | --- | --- |
| R1 | CD-I05 假绿：`generate.ts:29` 的通用超限与 `chapter.ts:142` 的「收缩后仍超限」同码，探测被关闭时测试仍会通过 | 已改：断言错误文案必须含「收缩后仍超过」，钉住 `chapter.ts` 的收缩分支 |
| R2 | CD-I01 断言偏松且与文档不符（文档声称断言子代理运行/工具审计，实际未断言；也未断言候选数、字数、`failures`） | 已补齐：恰好 3 份候选、每份 `wordCount > 0`、`failures` 为空、落库 3 条、子代理 `done`、工具审计 `succeeded`；`03-test-cases.md` 同步 |
| R3 | 引用了尚不存在的 `06-verification.md` | 已补齐该文件（含修复前红 / 修复后绿证据） |

### 2.2 非阻塞意见（已确认，保留现状）

- `selection` 不自愈导致「回合外失效 id 只损失收缩精度、不弹窗不失败」——`02-technical-plan.md` §2.3 已声明为已知边界；
- 模型流失败时 `consumeChapterGeneration` 仍会落库空候选并让抽卡工具返回 `ok=true`（既有行为，非本次引入）；E2E 已用 `wordCount > 0` 断言识别，不会假绿；
- 全仓 `resolveLocalModel(` 调用点复查：未发现其它「显式 null / 尽力而为探测」同类缺陷；未发现平台后备、HTTP 监听、真实数据/密钥入库。

### 2.3 评审复核的事实

- Node v24.18.0 下集成用例 7/7、typecheck 通过（评审独立复跑一致）；
- 评审复跑真实 E2E 时，作者默认 ollama 因 Metal 初始化失败返回 HTTP 500，脚本按设计判红（fail-closed），并确认该次运行 `notices=[]`、无 `id: null` 解析——即**模型不可用时脚本不会误报通过**；
- 本次真实通过证据由隔离的纯 CPU ollama 实例产出（见 `06-verification.md` §1、§3.3）。
