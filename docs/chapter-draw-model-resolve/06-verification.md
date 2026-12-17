# 验证：正文抽卡模型探测修复

日期：2026-12-17

## 1. 环境

| 项 | 值 |
| --- | --- |
| 平台 | macOS darwin 27.0.1 arm64 |
| Node | v24.18.0（仓库 `engines: >=24 <25`） |
| 数据库 | 真实 Workspaces + PGlite 迁移（隔离临时数据根） |
| 模型服务 | 真实 `ModelRepository` + `ModelService` + `ModelGateway`（主进程权威判定与 model-required 通知逻辑同款） |
| 集成用例供应商 | **夹具 HTTP 响应**（非真实模型） |
| E2E 模型 | **真实 ollama** `qwen2.5:0.5b` |

> 说明：作者本机默认 ollama 实例（`127.0.0.1:11434`，ollama 0.40.21）当前**无法运行模型**——最小请求即返回
> `llama-server process has terminated: failed to initialize the Metal library / failed to allocate context / MTL0 backend`，
> 与本次改动无关。因此真实模型验证改用**隔离的纯 CPU 实例**（`127.0.0.1:11500`，不改动作者正在运行的服务），
> 通过 `E2E_ENDPOINT` 指向。验证结束后该隔离实例已关闭。

## 2. 修复前（红）

### 2.1 集成用例

`node --import tsx --test tests/integration/chapter-draw-model-resolution.test.ts` → **EXIT=1**，6 条子用例全部失败，栈顶一致指向 `src/lib/services/chapter.ts:115`：

```
ContentError: 请先选择用于此任务的模型
    at resolveLocalModel (desktop/service/models.ts:46)
    at async prepareChapterGeneration (src/lib/services/chapter.ts:115)
```

### 2.2 真实 E2E

```json
{
  "status": "failed",
  "tool": { "ok": false,
    "message": "本组 3 份候选全部生成失败：沉浸氛围（请先选择用于此任务的模型）；情节推进（请先选择用于此任务的模型）；人物张力（请先选择用于此任务的模型）" },
  "notices": [ { "type": "model-required", "role": "text", "code": "MODEL_NOT_SELECTED" } ×3 ],
  "resolves": [ { "intent": "invoke", "id": "<所选模型>", "ok": true }, { "intent": "invoke", "id": null, "ok": false } ×3 ]
}
```

与用户截图完全一致：工具回给参谋的「系统原话」+ 3 条要求配置模型的弹窗引导。

## 3. 修复后（绿）

### 3.1 集成用例 7/7

```
▶ CD-I01..I06: 正文抽卡/正文生成的模型探测不得要求再次配置模型
  ✔ CD-I01: 已配置并选中模型时抽卡成功，零引导、无 id=null 解析
  ✔ CD-I02: 回合已解析模型时探测不得向主进程要模型（函数级守卫）
  ✔ CD-I03: 回合外未选择模型时只留一次真实引导，探测零解析
  ✔ CD-I04: 回合外（面板直连生成）已配置模型时成功且零引导
  ✔ CD-I05: 本地小窗口收缩仍生效（收缩后仍超限即明确报错）
  ✔ CD-I06: 预设供应商模型不触发任何本地端点探测
ℹ pass 7 / fail 0
```

### 3.2 类型检查

`npm run typecheck` → 通过（exit 0）。

### 3.3 真实 E2E（真实 ollama）

```json
{
  "status": "passed",
  "runtime": { "kind": "ollama", "native": true, "contextWindow": 32768 },
  "tool": { "ok": true, "committed": false,
    "message": "第 2 章《第二章 矿洞异响》已抽出 3 份候选稿。候选未落正文：请作者在候选卡片中查看全文并选择…" },
  "draw": { "candidates": [
    { "label": "沉浸氛围", "wordCount": 700, "status": "ready" },
    { "label": "情节推进", "wordCount": 476, "status": "ready" },
    { "label": "人物张力", "wordCount": 88, "status": "needs_review" } ],
    "failures": [] },
  "notices": [],
  "resolves": [ { "role": "text", "intent": "invoke", "id": "<所选模型>", "ok": true } ],
  "evidence": { "candidates": 3, "subAgentRun": "done", "toolAudit": "succeeded", "chapterContentUntouched": true }
}
```

要点：

- **0 条 model-required 通知**、**0 次 `id: null` 解析** —— 不再要求作者配置模型；
- 3 份候选均有实际正文，候选未自动采用、章节正文未被写入；
- `needs_review` 是 0.5b 小模型只写出 88 字、低于本章 300 字下限的**既有字数闸**结果，与本缺陷无关。

## 4. E2E 断言收紧（防止假绿）

首轮真实 E2E 因作者默认 ollama 故障（HTTP 500）得到「3 份候选、字数全 0」却仍通过断言——已判定为**假绿**并收紧：

- 必须恰好 3 份候选；
- 每份候选 `wordCount > 0`（空候选不算正常抽卡）；
- `failures` 必须为空；
- 报告新增 `runtime`（探测到的本地运行时事实）作为证据。

## 5. 全量用例（`npm test`：单元 + 集成）

**执行结果：通过 4875 条，失败 41 条唯一用例 + 1 个文件级超时（`npm test` 退出码 1）。**

### 5.1 与本次改动的关系

本次产品改动只在 `src/lib/services/chapter.ts` 的 `prepareChapterGeneration` 模型探测内。`chapter.ts` 的导入方只有三个：
`chapter-draw.ts`、`src/lib/ai/tools.ts`、面板 SSE 生成路由。全仓导入这三者（或 `chapter.ts` 本身）的测试文件仅 5 个，**全部通过**：

| 测试文件 | 结果 |
| --- | --- |
| `tests/integration/chapter-draw-model-resolution.test.ts`（本次新增 CD-I01..I06） | ✔ 7/7 |
| `tests/integration/defer-title.test.ts` | ✔ |
| `tests/unit/ai-markdown-rich-prompts.test.ts` | ✔ |
| `tests/unit/creation-context.test.ts` | ✔ |
| `tests/unit/creation-position-freeform.test.ts` | ✔ |

### 5.2 失败项分布（均不导入本次改动模块）

| 领域 | 代表失败用例 |
| --- | --- |
| 数据库种子/恢复 | `OPT-M06` |
| 导入审计（LOTM / 卷章哈希） | `LOTM-AUD01..08`、`volume-first chapter title prefix …` |
| 小说导入（分类 / PDF / 场景名单 / 角色并发 / 选择器） | `NI-C02`、`NI-PDF17`、`SI-01/03/05`、`EC-budget`、`CP-13a/CP-01`、`UP-05` |
| 打包依赖闭包裁剪 | `OPT-P01/P02`、`OPT-P03` 及其 review 回归 |
| 原生弹窗 / 窗口关闭 / 维护窗口 | `RPM-12`、`M71-02`、`M71-10`、`WCO-F03`、`W71-01/02/03` |
| 根目录迁移与启动恢复 | `RL100-08/09`、`SR-U-100..103` |
| 文件级超时 | `tests/unit/work-lease-main-review.test.ts`（约 19.5 分钟后超时） |

### 5.3 限制（如实说明）

- 本机 `git` 不可用（`/usr/local/bin/git: Bad CPU type in executable`），**无法做改动前后的全量基线对比**；
- 上述失败与本次改动的独立性依据是：失败用例所在文件均不导入 `chapter.ts` / `chapter-draw.ts` / `ai/tools` / 面板生成路由，
  因此不会加载被改动的代码路径；同时所有会加载该路径的测试文件全部通过；
- 这些失败未逐一修复（不在本次范围），也未声称它们是「已通过」。

## 6. 未验证与限制

- 未在**安装包**与 **Windows** 上验证；
- 未使用作者真实的 DeepSeek 密钥做验证（避免真实密钥与数据进入证据）；真实模型验证使用本地 ollama；
- 集成用例的供应商响应为**夹具**，不代表真实供应商通过；真实模型通过以 §3.3 的 ollama 证据为准。
