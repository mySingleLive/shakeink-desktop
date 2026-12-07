# 620 自定义文本模型接入本地部署 LLM —— 测试用例

方案：`docs/620-custom-local-llm-research.md`（独立审核 `docs/620-custom-local-llm-research-review.md`，有条件通过并已修订）。
本文件独立审核：`docs/620-custom-local-llm-test-cases-review.md`（有条件通过，2 项阻断、7 项中、5 项低，全部已在本版修订）。

## 0. 约定

- 用例 ID：`CLM-Uxx` 单元、`CLM-Ixx` 集成、`CLM-Bxx` 组件（真实对话框源码 + 受控 hook/IPC）、`CLM-Exx` 真实 E2E。
- 夹具纪律：密钥一律为虚构占位值；端点用 `*.invalid` / `*.test` 保留域、RFC 5737 文档地址（`192.0.2.0/24`、`198.51.100.0/24`、`203.0.113.0/24`）或本机回环；非回环地址**只作 stub，绝不真实拨号**；状态文件写 `mkdtemp` 隔离目录并在用例结束删除；任何断言与证据都不含密钥。
- 判定纪律：单元 / 集成用受控 `fetch` 或本机受控 HTTP 端点，只证明链路与边界；真实模型行为只由 `CLM-E*` 对真实 ollama 证明。受控端点与观测代理在报告中如实标注。
- 运行：Node 24（`~/.nvm/versions/node/v24.18.0`），`node --import tsx --test`。
- E2E 环境：ollama 0.40.21，模型 `qwen2.5:0.5b`（真实上下文 32768），监听 `127.0.0.1:11434`。对话用例需在「高级配置」声明上下文上限（默认 16K 预算会被 `CONTEXT_SAFETY_BUDGET` 拦下，见验证记录 §5.2）。
- 证据：截图留在仓库外（`~/shakeink-test-roots/…`），仓库内只留 `report.json` 与哈希（沿用 `scripts/verify-selection-ai.mjs` 惯例）。

## 1. 单元用例

### 1.1 端点校验与网关（`tests/unit/model-authorization.test.ts` 追加；共享夹具 `row` 补 `provider: "openai"`，不改变 NET-02 语义）

| ID | 场景 | 期望 |
| --- | --- | --- |
| CLM-U01 | `validateModelEndpoint("http://192.0.2.10:11434/v1", { allowHttp: true })` | 返回 URL，不抛 |
| CLM-U02 | `allowHttp` 下 `http://gpu-box.test:11434/v1`、`http://203.0.113.30/v1`、`http://[::1]:11434/v1` | 全部通过 |
| CLM-U03 | 同 U01/U02 但不传 `allowHttp`（或 `false`） | 非回环 http 抛 `ENDPOINT_NOT_AUTHORIZED`；回环 http 仍通过 |
| CLM-U04 | `allowHttp` 下 `ftp://host/v1`、`http://user:pw@host/v1`、`http://host/v1#frag`、`http://host/v1?api_key=x`、`?AccessToken=x`、`?%6bey=x` | 全部 `ENDPOINT_NOT_AUTHORIZED` |
| CLM-U05 | `isCustomTextModel` 真值表 | `custom+TEXT`=true；`custom+IMAGE`、`deepseek+TEXT`、`openai+TEXT`、缺 `provider` 均为 false |
| CLM-U06 | 网关 `replace({ provider:"custom", kind:"TEXT", endpoint:"http://192.0.2.10:11434/v1" })` 后 `fetch(lease, endpoint + "/chat/completions")` | 实际发送 1 次，URL 原样 |
| CLM-U07 | custom TEXT 端点 `http://lan.test/v1`，请求 `https://lan.test/v1/chat/completions`、`http://other.test/v1/x`、`http://lan.test/outside` | 全部 `ENDPOINT_NOT_AUTHORIZED`，0 次发送 |
| CLM-U08 | `replace({ provider:"custom", kind:"IMAGE", endpoint:"http://lan.test/v1" })` | `replace` 抛 `ENDPOINT_NOT_AUTHORIZED` |
| CLM-U09 | `replace({ provider:"deepseek", kind:"TEXT", endpoint:"http://lan.test/v1" })` | `replace` 抛 `ENDPOINT_NOT_AUTHORIZED` |
| CLM-U10 | 既有 NET-02：https 端点 + `http://model.test/v1` 请求 | 仍 `ENDPOINT_NOT_AUTHORIZED`（不回归） |
| CLM-U11 | custom TEXT + `keyFor` 返回 `""`：`fetch` 成功 | 请求头无 `authorization` / `x-api-key` / `x-goog-api-key` / `cookie`；anthropic 协议仍带 `anthropic-version` |
| CLM-U12 | custom TEXT + 非空 Key | openai 协议 `Authorization: Bearer k`；anthropic 协议 `x-api-key: k` 且无 `authorization`（不回归） |
| CLM-U13 | 非 custom（`deepseek` / `openai`）+ 空 Key | `MODEL_KEY_MISSING`，0 次发送 |
| CLM-U14 | custom IMAGE + 空 Key | `MODEL_KEY_MISSING`，0 次发送 |
| CLM-U15 | custom TEXT keyless：`replace` 新 revision 或 `remove` 后再 `fetch` | `AUTHORIZATION_REVOKED`，0 次发送 |
| CLM-U16 | custom TEXT keyless：307 重定向到**跨源** `http://other.test/steal` | `ENDPOINT_NOT_AUTHORIZED`（`requestUrl` 拒绝，与既有 `model-authorization.test.ts:68` 一致），0 次发往他处 |
| CLM-U17 | custom TEXT keyless：307 **无 `Location`**，或 302 带 `Location` | `MODEL_REDIRECT_REJECTED` |

### 1.2 仓库保存、取 Key、状态兼容（`tests/unit/model-repository.test.ts` 追加；改 DESK-M13 末尾与 DESK-A02/M13 末尾循环）

| ID | 场景 | 期望 |
| --- | --- | --- |
| CLM-U20 | 新建 custom TEXT、`apiKey: ""`、`endpoint: "http://192.0.2.10:11434/v1"` | 保存成功；磁盘 `encryptedKey === ""`；公开 `keyMask === "••••••••"`；公开状态无 `encryptedKey` 字段 |
| CLM-U21 | 新建 custom TEXT、`apiKey: ""`、`endpoint: "https://llm.test/v1"` | 保存成功（keyless 不限协议） |
| CLM-U22 | 新建 custom IMAGE、`apiKey: ""`、`endpoint: "https://image.test/v1"` | 拒绝（`/Key/`），状态文件字节不变 |
| CLM-U23 | 新建预设供应商（`deepseek` / `openai` 官方 https 端点）、`apiKey: ""` | 拒绝（`/Key/`） |
| CLM-U24 | custom TEXT **keyless** 换端点（`https://a.test/v1` → `http://192.0.2.10:8080/v1`）、`apiKey: ""` | 保存成功；`authRevision` 递增；`keyFor(id, 新 revision) === ""` |
| CLM-U25 | custom TEXT **有 Key** 换端点、`apiKey: ""` | 保存成功；磁盘 `encryptedKey === ""`（旧 Key 不沿用、不出现在磁盘）；`authRevision` 递增；`keyFor` 返回 `""` |
| CLM-U26 | custom TEXT 有 Key、范围未变、`apiKey: ""`（只改展示名） | `encryptedKey` 与 `authRevision` 不变；`keyFor` 仍返回原 Key（不回归） |
| CLM-U27 | custom TEXT 有 Key 换协议（openai→anthropic）、`apiKey: ""` | 保存成功且 `encryptedKey === ""`、`authRevision` 递增 |
| CLM-U28 | `keyFor` / `revealKey` 对 keyless 模型，且 `isEncryptionAvailable()` 返回 false | 均返回 `""`，不抛（不触碰 safeStorage） |
| CLM-U29 | keyless 模型的边界：`keyFor` 旧 revision / 已删除 / 已停用；`revealKey` 未知 id | `keyFor` 抛 `模型授权已失效`；`revealKey` 抛 `模型不存在`（边界不放松） |
| CLM-U30 | keyless 模型落盘后用新 `ModelRepository` `initialize()` | 不隔离文件；`read()` 返回该模型；`keyFor` 返回 `""` |
| CLM-U31 | 旧格式 `state.json`（含非空 `encryptedKey`）在放宽 schema 后 `initialize()` | 不隔离、可读、`keyFor` 仍返回原 Key |
| CLM-U32 | custom TEXT 保存 `ftp://x/v1` | 错误信息含 `http(s)://` 与 `账号密码`，**不含** `ENDPOINT_NOT_AUTHORIZED` |
| CLM-U33 | custom IMAGE 保存 `http://192.0.2.10/v1` | 错误信息含 `HTTPS` 与 `本机回环`，不含内部码 |
| CLM-U34 | `publish()` 传给网关的授权记录 | 含 `provider`（spy 断言） |
| CLM-U35 | 系统密钥保护不可用时保存 keyless 模型 | 仍拒绝（`/保护|加密/`），保持现状 |

### 1.3 解析与发起（`tests/unit/model-service.test.ts` 追加；`tests/unit/model-defaults.test.ts` 改 DEFAULT-05）

| ID | 场景 | 期望 |
| --- | --- | --- |
| CLM-U40 | custom TEXT keyless：`resolve({ role:"text", id })` → `start()` → `read()` | `resolve` 成功；`start` 返回 200；实际请求头无 `authorization`；响应体可读 |
| CLM-U41 | 预设供应商空 Key：`resolve` | `MODEL_KEY_MISSING`，0 次发送（DEFAULT-05 改为预设夹具） |
| CLM-U42 | custom TEXT keyless：`resolve({ role:"image", id })` | `MODEL_KIND_MISMATCH` |
| CLM-U43 | custom TEXT keyless：停用 / 删除 / 旧 revision | `MODEL_DISABLED` / `MODEL_NOT_FOUND` / `AUTHORIZATION_REVOKED` |
| CLM-U44 | custom TEXT keyless：`keyFor` 抛异常（模拟撤销） | `AUTHORIZATION_REVOKED`（异常分支不因 keyless 放松） |
| CLM-U45 | custom TEXT keyless：`resolve` 返回的公开模型 | JSON 不含任何密钥字段 |

### 1.4 连接测试（`tests/unit/model-configuration.test.ts` 追加；改 invalid draft 用例）

| ID | 场景 | 期望 |
| --- | --- | --- |
| CLM-U50 | custom TEXT 草稿、`apiKey: ""`、`modelId: "local-text"`（不在官方表）、回环端点 `http://127.0.0.1:4321/v1`：`test()` | `ok: true`；请求头无 `authorization`；`body.model === "local-text"`；`body.max_tokens === 1024`；`body.stream === false`；路径 `/v1/chat/completions` |
| CLM-U51 | custom TEXT 草稿、`apiKey: ""`、`http://192.0.2.10:8080/v1`：`discover()` | 草稿校验通过；stub fetch 被调用 ≥1 次；跨源重定向后返回 `NETWORK_ERROR`（不再是 `INVALID_DRAFT`） |
| CLM-U52 | custom IMAGE 草稿、`http://192.0.2.10:8080/v1` | `INVALID_DRAFT`，0 次请求 |
| CLM-U53 | 预设草稿、`apiKey: ""` | `KEY_REQUIRED`，0 次请求 |
| CLM-U54 | 已保存 custom TEXT、编辑草稿 `apiKey: ""` 且范围未变：`test()` | 有 Key 的模型用保存的 Key（`Authorization: Bearer …`）；keyless 模型无 `authorization`；`ok: true` |
| CLM-U55 | 已保存 custom TEXT、编辑草稿换端点、`apiKey: ""` | custom TEXT 按新的无 Key 范围测试（`ok: true`、无 `authorization`）；非 custom 仍 `SAVED_SCOPE_MISMATCH` |
| CLM-U56 | keyless 测试：服务端返回普通文本 `{ choices:[{ message:{ content:"OK" } }] }` | 成功（验证 `op.secrets` 未含空串，未误判 `INVALID_RESPONSE`） |
| CLM-U57 | keyless 测试：服务端返回 `{ error:{ message:"…" } }` | `HTTP_ERROR`；结果对象不含任何凭据 |
| CLM-U58 | custom TEXT + anthropic 协议 keyless、端点 `http://127.0.0.1:4321`、`modelId: "local-text"`：`test()` | 路径 `/v1/messages`；无 `x-api-key`；有 `anthropic-version`；`body.max_tokens === 1024` |
| CLM-U59 | custom TEXT keyless：`discover()` | 仍按 `/models` 读取并正常返回（keyless 不影响目录发现）；结果不含凭据 |

### 1.5 引导（`tests/unit/onboarding-repository.test.ts` 追加 + 改 ONB-04）

| ID | 场景 | 期望 |
| --- | --- | --- |
| CLM-U60 | 引导 `model` 动作、custom TEXT、`apiKey: ""`、回环 http 端点 | 保存成功；`settings.agent.textModelId` / `reviewModelId` 指向该模型；`onboarding.textModelId` 正确；公开状态无密钥 |
| CLM-U61 | 引导 custom IMAGE、`apiKey: ""` | 拒绝，错误码 `SAVE_FAILED`；状态文件字节不变 |
| CLM-U62 | 引导：已保存 **有 Key** 的 custom TEXT 换端点 + `apiKey: ""` | 保存成功；新授权无 Key（磁盘 `encryptedKey === ""`）；旧 Key 不出现在磁盘 |
| CLM-U63 | 引导：预设供应商 / IMAGE 换范围 + `apiKey: ""` | 仍拒绝（ONB-04 保留的拒绝语义） |

### 1.6 官方型号同名（`tests/unit/model-provider-alias.test.ts` 追加）

| ID | 场景 | 期望 |
| --- | --- | --- |
| CLM-U70 | custom + openai 协议 + `modelId: "codex-mini-latest"`（官方表 `wire: "responses"`） | `instantiateModel` 不抛错；`(model as { provider: string }).provider === "openai.responses"`（固定当前行为：自定义同名型号走 `/responses`，见 §6 限制） |
| CLM-U71 | custom + openai 协议 + `modelId: "local-text"`（不在官方表） | `provider === "openai.chat"`；`providerOptions` 不含官方专属字段 |

### 1.7 组件（`tests/unit/onboarding-editors.test.ts` 追加；真实 `ModelConfigurationDialog` 源码 + 受控 hook/IPC）

| ID | 场景 | 期望 |
| --- | --- | --- |
| CLM-B01 | 新建 custom TEXT：供应商=自定义，填供应商名称 / 协议 / 展示名称 / Base URL（http）/ 模型 ID，API Key 留空，点「保存模型」 | `saves.length === 1`；`saves[0].apiKey === ""`；`endpoint` 为 http；无 `role="alert"` |
| CLM-B02 | 同 B01 但供应商为预设（deepseek）、API Key 留空 | 不保存；出现 alert「请输入 API Key」 |
| CLM-B03 | IMAGE 入口（供应商只有火山引擎 / OpenAI）+ API Key 留空 | 不保存；alert「请输入 API Key」（对话框 IMAGE 下选不到自定义，custom IMAGE 的 Key 必填由 U22/U52 在服务层证明） |
| CLM-B04 | Base URL = `http://192.0.2.10:11434/v1` | 出现明文提示（含「明文传输」） |
| CLM-B05 | Base URL = `https://llm.test/v1` | 不出现明文提示 |
| CLM-B06 | 新建 custom TEXT 的 API Key 占位符 | `可留空，本地部署的模型通常无需密钥` |
| CLM-B07 | 预设供应商与 IMAGE 的 API Key 占位符 | `请输入 API Key` |
| CLM-B08 | 编辑已保存 keyless custom TEXT（范围未变），不改任何字段直接保存 | API Key 值为 `""`；占位符 `已配置，留空保留原密钥`；`saves[0].apiKey === ""` |
| CLM-B09 | Base URL 占位符 | `https://… 或 http://…` |
| CLM-B10 | custom TEXT + API Key 留空，点「测试连接」 | 发起一次 `testModel`；**夹具需把 `testModel` mock 改为记录 `(id, draft)`**，断言传入草稿 `apiKey === ""` |
| CLM-B11 | custom TEXT：先填 Key 再清空，点「保存模型」 | `saves.length === 1` 且 `saves[0].apiKey === ""` |

## 2. 集成用例（`tests/integration/custom-local-text-model.test.ts` 新增，已先行落盘）

真实 `ModelRepository` + `ModelGateway`（真实 `fetch`）+ `ModelService` + `configureModelTransport` + `instantiateModel`（AI SDK），对本机 `node:http` 受控 OpenAI 兼容端点（`127.0.0.1`，SSE）。受控端点只证明链路与边界，不代表真实模型。

| ID | 场景 | 期望 |
| --- | --- | --- |
| CLM-I01 | keyless custom TEXT 全链：保存 → `resolve` → `instantiateModel` → `doStream` | 收到真实 SSE 文本；服务端记录请求头无 `authorization` / `x-api-key` / `cookie`；磁盘 `encryptedKey === ""`；`service.activeCount === 0` |
| CLM-I02 | 同 I01 但有 Key | 服务端收到 `Authorization: Bearer <key>` |
| CLM-I03 | keyless custom TEXT 请求跨前缀（`/other`）、跨源（另一端口）、同主机换协议（https） | 全部 `ENDPOINT_NOT_AUTHORIZED`；两个受控端点均 0 次请求 |
| CLM-I04 | 服务端 307 重定向到另一端口 | `ENDPOINT_NOT_AUTHORIZED`；目标端点 0 次请求 |
| CLM-I05 | 流式响应中途撤销授权（`saveModel` 换 Key） | 读取中止，`AUTHORIZATION_REVOKED`，不等服务端 |
| CLM-I06 | 预设供应商（deepseek 官方端点）留空 Key | 仓库拒绝保存；状态为空；0 次请求 |
| CLM-I07 | 有 Key 的 custom TEXT 换端点到另一端口 | 旧授权撤销（`AUTHORIZATION_REVOKED`）；新端点收到请求且无 `authorization`；磁盘 `encryptedKey === ""` |
| CLM-I08 | 服务端对带 `tools` 的请求返回 400 `does not support tools` | `toolCompatibleModel` 降级为文本协议并成功返回文本；第二次请求无 `tools`；未执行任何工具 |
| CLM-I09 | keyless custom TEXT + anthropic 协议（受控 `/v1/messages`） | 成功；无 `x-api-key` / `authorization`；有 `anthropic-version` |

## 3. 真实 E2E

### 3.1 服务层对真实 ollama（`scripts/verify-custom-local-llm-service.ts`）

前置：`ollama serve` 监听 `127.0.0.1:11434`；`ollama list` 含 `qwen2.5:0.5b`；仅回环网络。保护实现为夹具（标注「非真实 safeStorage」），真实 safeStorage 由 3.2 覆盖。

| ID | 场景 | 期望 |
| --- | --- | --- |
| CLM-E01 | custom TEXT、`http://127.0.0.1:11434/v1`、Key 留空、`modelId=qwen2.5:0.5b`，真实 `ModelGateway.fetch` + `ModelService` + `instantiateModel`，发送「请只回复 OK」 | 收到真实流式文本；报告记录耗时；不含 Key（ollama 不回显请求头，本条**不**断言请求头） |
| CLM-E01b | 同 E01，但端点指向**脚本内的本机回环观测代理**（`node:http`，仅记录请求头并原样转发到 ollama；标注为测试仪器，非产品监听） | 代理记录到请求头无 `authorization`；ollama 返回真实文本（证明真实模型收到了无凭据请求） |
| CLM-E02 | 同一链路用真实 `ModelConfigurationService.test()`（端点 `http://127.0.0.1:11434/v1`） | `ok: true`；若响应含 `usage` 则各计数为非负整数（ollama 0.40.21 的 `/v1` 返回 usage） |
| CLM-E03 | 端点改 `http://localhost:11434/v1` | 同样成功 |
| CLM-E04 | 端点改 `http://127.0.0.1:11435/v1`（无服务） | 服务层链路抛 `MODEL_NETWORK_ERROR`；连接测试返回 `NETWORK_ERROR`；不产生假成功 |

### 3.2 真实 Electron（`scripts/verify-custom-local-llm.mjs`）

前置：`npm run build` 真实构建；隔离数据根（`SHAKEINK_TEST_ROOT`）；ollama 运行。截图落仓库外，仓库内留 `report.json`（含哈希）。

| ID | 场景 | 期望 |
| --- | --- | --- |
| CLM-E10 | Playwright `_electron` 启动真实应用，进入设置 → 模型 → 添加文本模型 | 「配置模型」对话框出现 |
| CLM-E11 | 供应商=自定义，填供应商名称 / 协议 OpenAI / 展示名称 / Base URL `http://127.0.0.1:11434/v1` / 模型 ID `qwen2.5:0.5b`、上下文上限 `64K`，API Key 留空 | Base URL 下方出现明文提示；API Key 占位符为「可留空…」；截图 |
| CLM-E12 | 点「测试连接」 | 结果弹窗显示连接成功与用时；截图 |
| CLM-E13 | 点「保存模型」 | 模型出现在文本模型列表；`state.json` 中该模型 `encryptedKey` 为空字符串；截图 |
| CLM-E14 | 重新打开该模型编辑 | API Key 为空且占位符为「已配置，留空保留原密钥」；直接保存成功 |
| CLM-E15 | 在对话中发送「请只回复 OK」 | 轮次成功、出现助手消息（文本 / 工具调用 / 问答面板任一）；应用记录的首步输入 token 为正整数；截图 |
| CLM-E16 | 关闭并重开应用后再次发送 | 仍可调用（授权持久化、无 Key 仍可用） |
| CLM-E17 | 全程检查 | renderer 无 http(s) 请求（仅 `shakeink://`）；主进程无新增监听端口；无 pageerror |
| CLM-E18 | 预设供应商留空 Key | 对话框提示「请输入 API Key」，不保存 |

## 4. 全量与回归

- 改动前基线（已完成）：`docs/evidence/620-custom-local-llm-evidence/baseline-core.tap` + `baseline-core-summary.json`——**4078 通过 / 26 失败**；`tests/unit/work-lease-main-review.test.ts` 在本环境预存在卡死（改动前单独复跑已确认），全量时排除并单独记录。
- 改动后全量：同一命令（`node --import tsx --test --test-reporter=tap tests/unit/*.test.ts tests/integration/*.test.ts`，排除上述卡死文件）。要求：
  - 失败集合与基线**逐名一致**（26 项，均在导入 / 审计 / 打包域）；
  - 本轮新增失败为 0；
  - 通过数 = 基线通过数 + 本轮新增通过用例 − 因语义变更删除或改写的用例。
- `npm run typecheck` 通过（含 `AuthorizedModel.provider` 必填后的夹具补齐）。
- 浏览器与打包套件不在本轮改动面内，默认不跑；若跑则单独记录结果与原因。

## 5. 既有测试改动清单

| 测试 | 现状断言 | 改后期望 |
| --- | --- | --- |
| `tests/unit/model-repository.test.ts`（DESK-A02/M13 末尾循环、DESK-M13 末尾） | custom TEXT 换 provider / 协议 / 端点 / 类别且留空 Key 一律拒绝 | provider 变更、`kind: "IMAGE"` 仍拒绝；协议 / 端点变更保存成功且 `encryptedKey === ""`、`authRevision` 递增、`keyFor` 返回 `""` |
| `tests/unit/model-configuration.test.ts`（invalid draft 用例） | `{...draft("custom"), endpoint: "http://evil.invalid"}` → `INVALID_DRAFT` | 改为 custom IMAGE 仍 `INVALID_DRAFT`；custom TEXT 的 http 草稿通过校验（CLM-U51） |
| `tests/unit/model-defaults.test.ts`（DEFAULT-05） | custom TEXT 空 Key → `MODEL_KEY_MISSING` | 预设供应商空 Key 仍 `MODEL_KEY_MISSING`；custom TEXT 空 Key 可解析（CLM-U41） |
| `tests/unit/onboarding-repository.test.ts`（ONB-04） | custom TEXT 换端点 + 留空 Key → 拒绝 | custom TEXT 换端点 + 留空 Key → 保存成功且新授权无 Key；预设 / IMAGE 换范围留空仍拒绝（CLM-U62、CLM-U63） |
| 构造 `AuthorizedModel` 的夹具：`model-authorization`、`image-generation`、`image-provider-generation`、`image-resource`、`byok-catalog`、`model-configuration-review`、`integration/byok-sdk` | 不带 `provider` | 补 `provider`，取值保持原语义（**非 `custom`**，如 `"openai"` / `"bytedance"`），避免把既有断言变成 custom 语义 |

导入导出不改：`desktop/core/configuration-transfer.ts:67,74` 不含 `encryptedKey`，由既有 `tests/unit/configuration-transfer.test.ts` 覆盖，本轮不新增用例。

## 6. 需求覆盖矩阵

| 需求 | 用例 |
| --- | --- |
| 自定义文本模型可用任意 http baseURL | CLM-U01–U10、CLM-U20、CLM-U21、CLM-U24、CLM-U32、CLM-U51，CLM-I01、CLM-I03、CLM-I04，CLM-E01、CLM-E03、CLM-E11 |
| 自定义文本模型可留空 Key 且不发凭据头 | CLM-U11–U14、CLM-U20、CLM-U21、CLM-U28、CLM-U40、CLM-U45、CLM-U50、CLM-U54、CLM-U56–U59，CLM-I01、CLM-I09，CLM-E01、CLM-E01b、CLM-E02 |
| 保存后空 Key 以占位符展示 | CLM-U20，CLM-B06–B08，CLM-E14 |
| 换端点 / 协议不沿用旧 Key | CLM-U24、CLM-U25、CLM-U27、CLM-U34、CLM-U62，CLM-I07 |
| 预设供应商与文生图行为不变 | CLM-U08、CLM-U09、CLM-U13、CLM-U14、CLM-U22、CLM-U23、CLM-U33、CLM-U35、CLM-U41、CLM-U42、CLM-U52、CLM-U53、CLM-U61、CLM-U63，CLM-B02、CLM-B03、CLM-B07，CLM-I06，CLM-E18 |
| 端点错误可读、明文提示 | CLM-U32、CLM-U33，CLM-B04、CLM-B05、CLM-B09 |
| 授权撤销 / 跨源 / 重定向边界不放松 | CLM-U07、CLM-U10、CLM-U15–U17、CLM-U29、CLM-U43、CLM-U44、CLM-U55，CLM-I03–I05 |
| 状态文件兼容 | CLM-U30、CLM-U31 |
| 组件交互（保存 / 测试连接 / 占位符） | CLM-B01、CLM-B10、CLM-B11 |
| 有 Key 行为不回归 | CLM-U12、CLM-U26，CLM-I02 |
| 本地小模型真实可用 | CLM-E01–E04、CLM-E10–E18 |

## 7. 台账

`docs/requirements-traceability.json` 新增 620 条目，`tests` 字段列 `CLM-U01–U71`、`CLM-B01–B11`、`CLM-I01–I09`、`CLM-E01–E18`，`evidence` 指向 `docs/620-custom-local-llm-verification.md` 与 `docs/evidence/620-custom-local-llm-evidence/`。

## 8. 不做的验证（如实标注）

- 非回环 http 主机（局域网 IP、内网域名、公网明文）的真实 E2E：本机无法提供，由 CLM-U01–U09、CLM-I03、CLM-I04 覆盖。
- Windows 与安装包验证。
- 本地模型的内容质量、工具调用质量与耗时上限（只验证链路可用与真实回复；ollama 上 `qwen2.5:0.5b` 对 tools 返回 200，文本协议降级由 CLM-I08 在受控端点上证明）。
- 真实 safeStorage 下的 keyless 保存由 CLM-E13 覆盖；服务层脚本用夹具保护实现。
- **已知限制**：本地模型的 `modelId` 若与 OpenAI 官方仅支持 `/responses` 的型号同名（当前 167 个型号中 32 个，如 `codex-mini-latest`），应用会发 `/responses`，本地端点通常不支持 → 需改用自有模型 ID。本轮不改该行为，由 CLM-U70 固定。
