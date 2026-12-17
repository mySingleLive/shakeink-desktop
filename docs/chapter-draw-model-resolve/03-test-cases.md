# 测试用例：正文抽卡模型探测

日期：2026-12-17
对应方案：`02-technical-plan.md`（已按独立审核意见修订）

## 1. 夹具

`tests/helpers/chapter-draw-fixture.ts`：构造一本「可抽卡」的作品——

- 世界（含 description）、文风设定（STYLE，小说级）;
- 一卷两章，目标章为**第二章**（避开首章首次抽卡的伏笔前置）;
- 规划文档：世界线 + 主叙事线 + 2 个世界事件 + 2 张事件型阅读卡（各 2 拍、含 intent 与事件引用），章字数 300～800，卡片预算合计 800（`expectedBeats(800)=3 ≤ 4 拍`）;
- 创作流程行：章纲检查点 passed（`reviewPolicy: "ai"`）+ 作者认可记录，指纹取 `getStoryWorkflow` 实时 `evidenceHash`。

夹具自检：写入后立即回读 `checkpoints[key].hash` 与 `approvals[key].hash` 必须等于 `evidenceHash`。

## 2. 用例

| 编号 | 层级 | 场景 | 断言 |
| --- | --- | --- | --- |
| CD-I01 | 集成 | 回合内（真实对话回合 + 真实工具）：模型已配置并选中（全局默认 + 会话选中），真实主进程模型服务 + 夹具供应商 | 抽卡工具 `ok=true`；恰好 3 份候选、每份 `wordCount > 0`、`failures` 为空；三份候选真实落库（同一 `drawId`）；`committed=false`、章节正文仍为空；子代理运行 `done`、工具审计 `succeeded`；**model-required 通知 0 条**；**`model.resolve` 不得出现 `id: null`** |
| CD-I02 | 集成（函数级守卫） | 手工构造执行作用域：任务冻结快照 `textModelId = null`，但作用域已带 `resolvedModel`（真实聊天路由在进入工具前就会阻断，此场景只验证探测的守卫语义） | 抽卡成功并使用回合模型；**通知 0 条**；**`model.resolve` 调用 0 次**（探测不得向主进程要模型） |
| CD-I03 | 集成 | 回合外（面板直连生成路径 `generateChapterContent`），模型记录存在但未选择默认（`settings.agent.textModelId = null`） | 失败且错误码 `MODEL_NOT_SELECTED`；**通知恰好 1 条**（来自真实生成链路）；**探测产生的 `model.resolve` 0 次**（无可用 id 不得发起解析）；不得发起正文请求 |
| CD-I04 | 集成 | 回合外（面板直连生成路径）且模型已配置并选中 | 生成成功并落候选；**通知 0 条**；探测解析 `intent="selection"` 且 id 为具体模型；真实生成只有 1 次 `intent="invoke"` 解析 |
| CD-I05 | 集成（C7 回归） | custom 本地小模型（探测返回 ollama，小窗口）+ 超大文风设定 | 抛 `MODEL_CONTEXT_OVERFLOW` **且错误文案含「收缩后仍超过」**（钉住 `chapter.ts` 的收缩分支，区别于 `generate.ts` 的通用超限），且**在任何供应商正文请求之前**抛出；通知 0 条 —— 证明 docs/621 C7 收缩仍在探测成功后生效，而不是被静默关闭 |
| CD-I06 | 集成（零探测回归） | 预设供应商模型（`provider ≠ custom`） | 抽卡成功；**没有任何 `/api/show` 探测请求**；正文请求恰好 1 次/候选；通知 0 条 |
| CD-E01 | E2E（真实目标系统） | `scripts/verify-chapter-draw-model.ts`：真实 PGlite + 真实模型服务/网关 + **真实 ollama** + 真实对话回合 + 真实抽卡工具 | 修复前红（工具 `ok=false`、3 条 `MODEL_NOT_SELECTED` 通知、3 次 `id: null` 解析）；修复后绿（`ok=true`、候选产出、通知 0 条、`id: null` 解析 0 次、正文未被写入） |

## 3. 执行口径

- 集成用例随 `npm test` 运行：`tests/integration/chapter-draw-model-resolution.test.ts`；
- E2E 脚本（需本机 ollama，可用 `E2E_MODEL` / `E2E_ENDPOINT` 覆盖）：

  ```
  node --import tsx scripts/verify-chapter-draw-model.ts
  ```

  证据写入 `docs/chapter-draw-model-resolve/06-verification.md`；
- 集成用例使用**夹具供应商响应**，E2E 使用**真实 ollama 模型**；两者必须分别标注，不得把夹具供应商结果写成真实模型通过。
