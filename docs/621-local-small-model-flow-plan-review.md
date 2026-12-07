# 621 技术方案独立审核记录（v1）

- 审核者：独立子代理（verifier 角色），**只读**，未修改仓库任何文件
- 日期：2026-12-07
- 审核对象：`docs/621-local-small-model-flow-plan.md`（v1）
- 审核方式：通读方案 + 对照源码核实（`model-authorization.ts`、`model-service.ts`、`models.ts`、`context-budget.ts`、`prompt-budget.ts`、`context-compression.ts`、`context-protection.ts`、`compact-tools.ts`、`tool-compatible-model.ts`、`chat/route.ts`、`generate.ts`、`chapter.ts`、`template-library.ts`、`ModelConfigurationDialog.tsx`、既有测试），并在本机对真实 ollama 补测了方案未覆盖的行为。

## 审核结论

**不通过**（修正 7 项阻断项后可通过）——C1/C2 的核心方向经本机实测证实成立（原生 `/api/chat` 接受 OpenAI 风格 tools、`num_ctx` 生效、`/api/show` 解析规则正确），但方案存在 7 项会导致「实现后仍静默截断 / 仍不降级 / 小窗口反而变大」的阻断缺陷，其中 C5 按现文落地**修不好仓库自己当前就是红的 CLM-I08**。

## 阻断项（必须修）

1. **未纳入 ollama「提示只保留一半」截断悬崖**（方案 C3/C4 + §1 E2–E5）。审核者实测原生 `/api/chat`：`num_ctx=16384` 时 24000 字保留 15140、25500 字保留 16083（完整），26200 字与 80000 字**一律保留 8194**；`num_ctx=32768` 时 60000 字保留 **16386**（= num_ctx/2）；4096/8192 超窗保留 2050/4098。即 **prompt_tokens > num_ctx 时静默裁到 num_ctx/2、只留结尾、HTTP 200、`done_reason=stop`、无错误**。方案 C3 直接下发 `num_ctx = contextWindow`，而应用预算假设提示可用 75%；一旦估算/真实比值 < 0.67 就会掉进悬崖。必须写明 num_ctx 与应用预算的换算关系，且 C4 不得用「相对估算 0.5 倍」作判据（悬崖恰在 0.5 边界）。
2. **C5 的错误码识别路径写错**。实测 Node 24.18.0 跑 `tests/integration/custom-local-text-model.test.ts`：9 例 8 过 1 挂，挂的正是 CLM-I08；错误为 `AI_APICallError: 模型接口请求失败（HTTP 400）`，`statusCode: 400`，`responseBody` 为脱敏体。**AI SDK v5 的 `APICallError` 没有顶层 `code` 字段**，码在 `error.data.error.code`。方案写「`isUnsupportedTools` 增加对 `code === "TOOLS_UNSUPPORTED"` 的识别」取不到值。
3. **主进程特征码正则比现有 worker 正则更窄**。方案用 `/(tool|function)[_ -]?call/i` + 动词表；现有 worker（`tool-compatible-model.ts:11`）是 `/tool|function[_ -]?call/i`（bare `tool`）+ `/not support|unsupported|not available|not allowed|invalid parameter|不支持/i`。CLM-I08 的服务端措辞是 `this model does not support tools`——**没有 `call`**，方案的窄正则不命中。必须至少与 `isUnsupportedTools` 同宽，最好抽共享模块。
4. **「精简档下活跃工具描述截断至 200 字符」在小窗口下是反效果**（`compact-tools.ts:8-21`）。第三参只控制 `loadCreationTools` 目录文本（97 个工具 × 描述长度），是紧凑档最大单项成本。实测 budget 6400：`descriptionLength=48`（现状）活跃集 9008（目录 4427，占 49%）；`=16` 活跃集 6624（目录 2043）；`=200` 活跃集 **13567**（目录 8986，占 66%）。且现状活跃集 9008 已超 `toolBudget=6400`，说明 core 裁剪必须**连目录一起裁**。
5. **摘要/压缩链路完全未纳入方案**。`context-compression.ts:241` 自行调用 `streamText`；`DIGEST_CHUNK_TOKENS = 20000` 固定值（`context-budget.ts:22`），`chunkCap = max(2000, floor(20000/k))`，而 `chunks.some(chunk => estimateTokens(chunk) * k > safetyBudget)` 直接 `return unchanged()` → `unchanged()` 抛 `ContextBudgetError`（`:219`）。16K 窗口 safetyBudget≈12000 < 20000 → **压缩路径实质不可用**，G3 无法达成。
6. **native 白名单会削弱「跨前缀」隔离，且方案自称「跨前缀仍拒」与实现矛盾**（`model-authorization.ts:32-38`）。现网关要求路径前缀与端点一致；白名单对 `/api/*` 直接绕过前缀约束 → 端点 `https://host/tenant-A/v1` 也能打到 `https://host/api/chat`。必须仅当 `nativeBase(endpoint)` 等于 origin 根时开放，并保留 `%(?:2f|5c|00)` 与反斜杠路径卫生检查。（撤销/重定向防护本身不受影响：`current(lease)` 每次发送前校验、redirect 逐跳重校验，见 `:118-148`。）
7. **保护段归档的预算单位未定义；新增 `getConversationEvidence` 缺会话/作者范围边界**。`loadContextProtection(conversationId, maxBytes)` 现为**字节**上限（`route.ts:263` 传 `contextWindow * 4`）；方案写「预算 = `effectiveBudget * 0.25`」未说明单位。新工具未规定按当前 `userId + conversationId` 限定，存在按 ID 读到他会话作者原话的风险（`tools.ts:316-344` 的工具一律闭包绑定 userId/novelId/conversationId）。

## 中等问题

8. 「通用安全网」在云端模型上会误报并终止正常轮次（判定挂在 `route.ts:311-315` 首步 `onStepEnd`，对所有供应商生效；不同厂商 `input_tokens` 口径差异可跌破 0.5 倍）。
9. 流式链路的「不落库、不当成功」没有落点：`streamGeneration` 返回活流，真正决定是否保存的是 `consumeChapterGeneration`（`chapter.ts:176+`）；影响文件表未列 `content-improvement.ts:109` 与 `selection-ai.ts:129`。
10. C6.3 与 C6.1 自相矛盾：core 优先级把 `getNovelPlanning` / `getNarrativeChapter` 排进「其余」，而 C6.1 要求精简提示保留「世界线 → 叙事线 → 卷章大纲 → 正文抽卡」入口。
11. 「测试连接」只对新增/编辑态可用（`ModelConfigurationDialog.tsx:246` 在 `!useExisting` 时才渲染）；存量模型无法复测。
12. 数值口径错误：`effectiveBudget(16000)` 实测为 **12000**（12288 是 16384 的值）；`toolBudget@16K` 实际 `floor(16000*.4)=6400`。审核者用仓库自身实现复算：`estimateTokens(CHAT_SYSTEM_CURRENT)=10593`、`STORY_WORKFLOW_PROMPT=2493`、合计 13086。
13. 多轮 tool 回放的原生协议细节未实测（ollama 原生 tool 消息通常还需 `tool_name`）。
14. 未记录「既有基线就是红的」：CLM-I08 现红；CC01–CC05（`tests/unit/creation-context.test.ts` 5/5 绿）、`tests/unit/model-authorization.test.ts`（15/15 绿）、`tests/unit/model-context-budget.test.ts`（1/1 绿）目前绿。

## 低优先级

15. 归档引用注入「ID + 前 60 字」是否计入预算需明确（应计入）。
16. `MIN_RECENT_MESSAGES` 从 4 降到 2 会改变 `planSplit`（`context-budget.ts:104-114`）语义，属对既有保证的放宽，应显式声明并同步文档/用例。
17. 探测必须走已授权出口（`models.ts:83-85` 的 `localModelFetch` 要求 `authorization` 作用域），否则破坏「模型请求必须通过已授权的主进程出口」。
18. `num_ctx` 拉到 32768 会显著增加 ollama KV 缓存内存占用，未提资源风险与回退路径。
19. 阶段划分：C1→C2→C3→C4 强耦合应同阶段；C5 与 C2 无耦合，建议提前到阶段 A 并以 CLM-I08 为验收；C8 可并入阶段 C。

## 核实过但无问题的点

- `desktop/core/model-authorization.ts`：`validateModelEndpoint`（userinfo/hash/凭据型 query/非 http）、`requestUrl`（同源 + 前缀）、`ModelGateway.fetch`（`redirect:"manual"` + 逐跳重校验、每次发送前 `current(lease)` 撤销检查、流式撤销主动终止）如方案所述；**放宽只需在 `requestUrl` 内加分支**；`isCustomTextModel` 已存在（`:10`）。
- `desktop/main/model-service.ts:92-94`：确实整段替换错误体；注意当前是**先 `body.cancel()`**，实现 C5 必须在此处**先读后取消**（≤4KB）。
- `desktop/service/models.ts:52` 与方案引述一致；CC04（custom → 16000）在加可选第二参 `runtime` 后仍绿。
- `prompt-budget.ts:25-28` `assertPromptFits` 的 fail-closed 逻辑成立，CC05 依赖它；`route.ts:308` 每步复检、`:276` 发送前复检、`:314` 首步 usage 写校准字段（C4 落点存在且改动很小）。
- `compact-tools.ts`：CORE 实际生效 **13** 件，全量 97 件、活跃 9008 token、全量 32654 token，与方案 E11 一致。
- **C1 探测端点与解析规则成立（实测）**：`/api/show` 返回 `model_info.qwen2.context_length=32768`、`capabilities=["completion","tools"]`、`template` 为字符串。
- **C2 关键假设成立（实测）**：原生 `/api/chat` **接受 OpenAI 风格 `tools`**；`tool_calls[].function.arguments` 在非流式与流式**都是对象**；流式 NDJSON 中 tool_calls 在单块内给出、末行 `done:true` 带 `prompt_eval_count/eval_count`。
- **原生路径 `num_ctx` 生效（实测）**：4096/8192/16384/32768 → 保留提示 2050/4098/8194/16386。
- **模板播种可行**：`desktop/service/index.ts:60` 每次启动调用 `localTemplateLibrary.initialize()`，`template-library.ts:53` 对缺失 key 执行 create → 新增 `chat.system.compact` 会在存量安装下次启动落库，不会因缺模板抛 `PromptNotFoundError`（`render.ts:27`）。
- **C8 文案落点存在**：`ModelConfigurationDialog.tsx:235` 现有文案与本方案冲突，必须更新；「测试连接」按钮存在（`:246`）。
- **台账可沿用**：`docs/requirements-traceability.json` 已有 `CLM-620` 条目。
- **与已批准约束无冲突**：不新增 HTTP 监听、不下载模型、不引入示例数据/调试工具条、复用真实组件与真实状态文案，与 `AGENTS.md`、`docs/implementation-boundaries.md` 一致。

## 无法核实的项

1. ollama 原生多轮 `role:"tool"` 回放（含 `tool_name`）行为——v1 审核时仅实测了单轮 tools（**主代理已在 v2 阶段补测：三种形态均可用，见方案 E11**）。
2. E10/E13 的「真实 token」数值需真实 tokenizer，审核者只能用应用估算复算得 13086（**主代理已用真实 ollama 实测，见方案 E13**）。
3. 真实 Electron 端到端（面板章节生成/评审、关重开）不在只读审核范围。

## 处置

全部 19 条意见已在 `docs/621-local-small-model-flow-plan.md` v2 的 §10 逐项处置；v2 另提交同一审核者做聚焦复审。

---

# 621 技术方案独立审核记录（v2 聚焦复审）

- 审核者：同一独立子代理（verifier），**只读**，未修改仓库任何文件
- 日期：2026-12-07
- 审核对象：`docs/621-local-small-model-flow-plan.md`（v2）
- 结论：**仍需修订**，但修订面已收敛——7 项 v1 阻断中 3 项已解决（2/3/6）、4 项部分解决（1/4/5/7）；v2 自身引入/未闭合 4 个阻断级问题（N1–N4）。

## 阻断项复核

1. **E6 半窗悬崖 / 安全系数 → 部分解决**。数值核对正确（`effectiveBudget(16000)=12000`、`(32768)=24576`；`floor(12000/1.35)=8888`、`floor(24576/1.35)=18204`）。但**有校准分支退化为 1.0**：`calibrationFactor` = actual/estimate，中文典型 ≈ 0.763，`max(1, 0.878) = 1.0`，**常态下安全余量被完全取消**；叠加校准过期（实测极值 0.86/0.616 = 1.4）时 32K 下 `real ≤ 1.4×24576 = 34406 > num_ctx 32768`，悬崖仍可达。
2. **`data.error.code` → 已解决**（与实测 AI SDK 错误结构一致）。
3. **共享匹配模块宽度 → 已解决**（覆盖夹具措辞 `this model does not support tools`，无 `call`）。
4. **工具目录方向 → 部分解决**。`toolBudget` 复算一致（16K → 3999；32K → 8191）。实测活跃集（`descriptionLength=16`，目录本身 2043 token）：前缀累计 `+askUserQuestion` 736、`+loadCreationTools` 2874、`+getStoryWorkflow` 3070、`+updateStoryWorkflow` 3389、`+getStoryArtifact` 3631、`+getNovelPlanning` 3893、`+getNarrativeChapter` **4033**（>3999）、全部 13 件 6624。结论：**16K 下只能保住前 6 件**，`getNarrativeChapter`（141 token，最便宜之一）与 `proposeNovelPlanning / applyNovelPlanningProposal / completeStoryTask / requestStoryApproval / reviewStoryCheckpoint / proposePlan` 全部被裁，与 C6.1 保留流程入口冲突。
5. **压缩链路 → 已解决**。按 v2 公式：`chunkCap` 32K ≈ 3806、16K = 2000，均 ≤ safetyBudget，越界守卫不再必然触发。
6. **native 白名单 → 已解决**。端点 `https://host/tenant-A/v1` → nativeBase 非根 → 拒绝；撤销与重定向防护未动；§8 表述已一致。残留（不阻断）：C2 改写目标在子路径端点下不会命中白名单，方案需写明「原生传输层仅在端点位于 origin 根时挂载」。
7. **保护段 → 部分解决**。单位与范围已明确；但「已归档条目白名单」的存储机制未定义（`loadContextProtection` 每轮从 DB 重扫），且**回读内容本身也要计入预算**。

## v2 新引入的问题

- **N1（阻断）`promptSafetyFactor` 有校准分支退化为 1.0**——常态路径安全余量消失，校准过期时悬崖可达。
- **N2（阻断）C4 判据 2 恒不可达**——判据要求 `expected > window × 0.6`，而预检已保证 `expected ≤ (W−reserve)/1.35`；对任意 W 有 `(W−reserve)/1.35 ≤ 0.6W`（`reserveOutputTokens = max(2048, 0.25W)` ≥ 0.19W）→ **恒不成立，等于死代码**。
- **N3（阻断，影响目标可达性）小说上下文未被纳入预算**——`chat.ts:68` 注入全量 `buildNovelContext`（theme + scenes + worlds + settings + characters + tropes）；`buildTaskNovelContext` 无目标命中时回退全量。32K 下余量仅 ≈6913、16K 仅 ≈1789 估算 token；E2E 只覆盖「新书起步」，**没有覆盖「已有全书的中段对话」**——而后者才是「独自完成整部小说」的真实工况。
- **N4（回归）遗漏调用点/测试面**：`src/lib/services/story-material-review.ts:57` 仍按 `effectiveBudget` 打包素材；`tests/unit/conversation-chat-lifecycle.test.ts:66-70` 手写模块 mock 只给部分导出，v2 让 route.ts 取新导出会直接崩（且 `loadContextProtection` 返回形态变化需同步）；`maxSummaryTokens` 仍由 `effectiveBudget` 派生；`planSplit` 用模块常量 `MIN_RECENT_MESSAGES`（唯一调用点 `context-compression.ts:212`）需改签名；`calibrationFactor` 语义（actual/estimate）与 v2 把当「放大系数」的读法不一致。
- **N5（矛盾）** C7 收缩顺序列了 `previousSummary`，同句又要求「前一章结尾衔接段不截断」，而 `previousSummary` 正是前一章结尾原文。
- **N6（规格缺口）** C4 的 `local` 判定来源未定义（`generate.ts` / `context-compression.ts` 只能从 `modelRecord.provider` 推断，而「探测为 ollama」挂在 runtime 上）。
- **N7（低）** CC05 兼容性已核对为绿，前提是 `assertPromptFits` 保持「比较用新预算、返回值仍是原始估算」。

## §9 确认点判断（v2）

1. ratioGuard 现写法**不接受**（有校准分支退化）；建议分母恒定 ≥1.35。
2. 收紧后的 native 白名单**可接受**；需补「传输层挂载条件与白名单一致」。
3. 保护段归档与 `MIN_RECENT_MESSAGES` 放宽**有条件接受**（需补归档索引机制、回读计入预算、`planSplit` 签名）。
4. 章节生成上下文收缩**接受**（需修正 N5 矛盾）。
5. 以 CLM-I08 转绿为验收**作为最低门槛合格**，需补 422/404 变体、误报防护、以及 **E8 的原生 400 不得被判为 tools-unsupported**。

## 复审实测补充（审核者）

- 原生 `/api/chat` 接受 OpenAI 风格 `tools`；`tool_calls[].function.arguments` 在非流式与流式**都是对象**；流式 NDJSON 中 tool_calls 单块给出、末行 `done:true` 带 `prompt_eval_count/eval_count`。
- 原生路径超窗**静默**（HTTP 200 + `done_reason=stop` + 只留结尾），`prompt_eval_count` 反映裁剪后量。
- CLM-I08 复跑确认仍红（Node v24.18.0，9 例 8 过 1 挂）。

## v3 处置

见 `docs/621-local-small-model-flow-plan.md` §10.2（N1–N7 逐条处置）。
