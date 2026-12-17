# 验证：选了「正文抽卡」就立刻抽卡

日期：2026-12-18

## 1. 环境

| 项 | 值 |
| --- | --- |
| 平台 / Node | macOS darwin arm64 / **v24.18.0**（仓库 `engines: >=24 <25`；默认 shell 的 Node v20 不满足，会因 `Promise.withResolvers` 失败） |
| 数据库 | 真实 Workspaces + PGlite 迁移（隔离临时数据根） |
| 模型服务 | 真实 `ModelRepository` + `ModelService` + `ModelGateway` |
| 供应商响应 | **夹具 HTTP 响应**（集成用例与 E2E 均为夹具；不代表真实模型） |
| 路由 | E2E 进程内驱动真实 `POST /api/chat`（**无 HTTP 监听**） |

## 2. 修复前（用户截图证据）

作者选择「正文抽卡」后，同一回合里参谋读取若干内容 → 调用**「生成章节正文」**（直写）产出 **1 份**候选（3005 字，超上限 5 字）→ 弹问答面板反问「选怎么走」。

## 3. 修复后（绿）

### 3.1 单元 WD-U01..U06：6/6

### 3.2 集成 WD-I01..I12：9/9（含父用例）

覆盖：抽卡前闸门（REVIEWED / OUTLINE 两种章状态）、叙事卡未就绪放行、非写作动作放行、已开抽未产出放行、缺正式认可给 `requestStoryApproval` 指令、执行层兜底（`WRITING_DRAW_REQUIRED` 且无审计行）、`approveOutline` 后参数刷新、抽卡后进入选稿阶段、同回合更早 attempt 已抽卡不重新锁死。

### 3.3 类型检查与提示词预算

- `npx tsc --noEmit` 通过；
- `tests/unit/ai-markdown-rich-prompts.test.ts` 6/6（精简档 ≤2200 token 预算断言仍通过）。

### 3.4 真实路由 E2E（`scripts/verify-writing-draw-flow.ts`）

```json
{
  "status": "passed",
  "turn": { "status": "waiting_user", "chatRequests": 2,
    "tools": [ ["drawChapterCandidates"],
               ["getStoryWorkflow","getStoryArtifact","getNovelPlanning","getNarrativeChapter","askUserQuestion","getOutline","checkChapterNarrative","getChapterCandidates"] ] },
  "audits": [ { "tool": "drawChapterCandidates", "status": "succeeded" }, { "tool": "askUserQuestion", "status": "succeeded" } ],
  "candidates": 3,
  "interaction": { "drawRedraw": { "drawId": "…", "chapterId": "…", "chapterTitle": "第二章 矿洞异响" } }
}
```

要点：

- **首轮只下发 `drawChapterCandidates`**（`deepEqual` 断言），抽卡前的问答/收尾/直写工具全部不在工具集里；
- 闸门指令带**精确参数**（模型脚本直接从指令里取 `chapterId` / `expectedVersion`）；
- 立刻抽卡产出 3 份有正文的候选；抽卡后进入选稿阶段并弹出**带 `drawRedraw` 的选稿问答**（不是「下一步怎么走」）；
- 章节正文未被写入。

### 3.5 全量 `npm test`（单元 + 集成）

| 项 | 改动前基线 | 本次 |
| --- | --- | --- |
| 通过（顶层 ✔） | 4875 | **4882**（+7 = 新增 6 个单元 + 1 个集成父用例） |
| 失败行 / 唯一失败 | 82 / 44 | 82 / 44 |
| 新增失败 | — | **0** |
| 消失失败 | — | **0** |

失败集合与改动前**逐条一致**（导入审计、PDF、打包依赖闭包、窗口关闭、根目录迁移等领域），含 1 个文件级超时 `tests/unit/work-lease-main-review.test.ts`；这些既有问题不在本次范围，也未声称通过。

## 4. 断言口径与局限

- 集成与 E2E 使用**夹具供应商响应**，不代表真实模型；E2E 证明的是「服务端不让先问、给出唯一动作与精确参数、抽卡后要求选稿」，模型是否照做由闸门（服务端强制）与提示共同保证；
- 执行层兜底（`WRITING_DRAW_REQUIRED`）由 WD-I07 覆盖；E2E 中模型按指令直接抽卡，未触发该分支；
- E2E 过程中修正过 4 处**脚本自身**问题（本地模型静默截断保护、工具调用 SSE 分块、参数匹配需用消息原文、参数缺失不应抛错触发重试），均非产品缺陷。

## 5. 未验证

- 安装包与 Windows；
- 真实模型端到端（本机默认 ollama 因 Metal 初始化失败不可用；且避免真实密钥进入证据）。
