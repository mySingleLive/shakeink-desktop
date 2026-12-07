# 620 自定义文本模型接入本地部署 LLM（HTTP Base URL、可留空 Key）—— 调研与技术方案

需求来源：用户 2026-12-07 指令——自定义 LLM 模型支持本地部署的模型接口；支持 HTTP（非 HTTPS）协议的 baseURL；可在本地电脑安装 ollama + 小参数开源 LLM 做 E2E。输出顺序：调研文档 → 测试用例文档 → 代码实现 → 测试（含 E2E）。

独立审核：`docs/620-custom-local-llm-research-review.md`（结论「有条件通过」，1 项阻断、3 项中、3 项低，全部已在本版修订）。

## 0. 用户决策（2026-12-07）与范围

| 决策 | 结论 |
| --- | --- |
| HTTP 放行范围 | 任意 `http:` 主机（含局域网 IP、内网主机名、公网明文）；对话框在 `http://` 时提示明文传输 |
| API Key | 自定义文本模型可留空；保存后仍以占位符形式展示（实际为空） |

范围与已定结论：

- 仅「自定义供应商 + TEXT」，两种协议（OpenAI / Anthropic）都适用。预设供应商与文生图（IMAGE）自定义模型维持现行规则：HTTPS 或本机回环 HTTP、Key 必填。这是永久行为，不新增设置开关。
- 「允许留空 Key / 允许任意 http」是唯一判定来源：`isCustomTextModel({ provider, kind }) = provider === "custom" && kind === "TEXT"`。
- 不新增公开字段区分有无 Key：`keyMask` 仍为 `••••••••`，空 Key 模型在公开状态与已保存模型完全一致（用户决策）。
- 不改：目录发现与刷新、思考档位、工具协议、用量计费、导入导出、离线启动；不新增任何 HTTP 监听。
- 流程：本文档 → 独立子代理审核 → 用例文档及独立审核 → TDD 实现及 code review → 全量用例 + 真实 ollama E2E → 总结。
- 用例与独立审核：`docs/620-custom-local-llm-test-cases.md`、`docs/620-custom-local-llm-test-cases-review.md`（有条件通过并已修订）。

## 1. 现状（已核实）

### 1.1 自定义供应商链路已贯通，只差三处约束

- 预设与入口：`desktop/shared/model-catalog.ts:85`（`custom` 预设）、`:87-89`（`presetsFor` 对 TEXT 保留 custom）。
- 配置对话框：`src/components/desktop/ModelConfigurationDialog.tsx:233`（自定义字段：供应商名称、协议、展示名称、Base URL、模型 ID）、`:234`（API Key）、`:235`（高级配置：上下文上限）。
- 保存：`desktop/main/model-repository.ts:79-95`（`prepareModel`）。
- 调用：`src/lib/ai/provider.ts:73-90`——`custom` + `openai` 协议走 `createOpenAI(options).chat(modelId)`（`:87`），`anthropic` 协议走 `createAnthropic`（`:84`）。注意 `custom` + `openai` 会按 `modelId` 回落查询 OpenAI 官方能力表（`:75`）：官方表当前 167 个型号中有 32 个 `wire: "responses"`（`provider-capabilities.ts:30` 的判定为 `responses && (!chat || !chatTools)`），实测 `codex-mini-latest` → `openai.responses`、未知 id → `openai.chat`。本地模型通常用自有命名（如 ollama 的 `qwen2.5:0.5b`）不会撞名；本轮不改该行为，用用例固定并在 §6 记录限制。
- 主进程出口：`desktop/core/model-authorization.ts`——`ModelGateway.fetch` 注入凭据、同源同前缀校验（`requestUrl`，对请求 URL 与基准端点各调一次 `validateModelEndpoint`）、307/308 限次重定向、`ModelGateway.replace` 发布授权。
- 连接测试：`desktop/main/model-configuration.ts` 的 `testConnection`——自定义 TEXT 用草稿端点建临时网关（`useGateway`），POST `/chat/completions`，`stream:false`，`max_tokens = testOutputBudget(custom, modelId)`；当 `modelId` 不在 OpenAI 官方表时为 1024（`desktop/shared/provider-capabilities.ts` 的 `testOutputBudget`），提示词 `Reply only with OK.`。
- 工具兼容：`src/lib/ai/tool-compatible-model.ts`——模型明确拒绝 tools 时自动降级为文本工具协议，本地小模型可用。
- 自定义供应商不触发目录发现（对话框 `discover()` 对 `custom` 直接返回），模型 ID 手填，本地模型无需目录。

结论：ollama / llama.cpp / LM Studio / vLLM 这类 OpenAI 兼容端点，在现行代码下只被下面三处拦住。

### 1.2 约束一：HTTP 仅本机回环

`desktop/core/model-authorization.ts:11-23`（回环判定 `:14-16`，凭据类查询参数 `:18-21`）：

```ts
const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
if ((url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) || url.username || url.password || url.hash) {
  throw new ModelAuthorizationError("ENDPOINT_NOT_AUTHORIZED")
}
```

- 这是已批准产品设计：`docs/02-product-design.md:119`「HTTP 仅允许作者显式配置的本机回环地址，其他端点要求 HTTPS」、`docs/provider-ui-presets.md:21`「HTTPS 或本机回环 HTTP」。
- 影响：`http://192.168.1.50:11434/v1`、`http://gpu-box.local:11434/v1`、`http://example.com/v1` 一律被拒（Node 24 探测：三者 `hostname` 分别为 `192.168.1.50` / `gpu-box.local` / `example.com`，均不在回环集合；`http://[::1]:11434` 的 `hostname` 为 `[::1]`，在集合内）。
- 四个调用点：`ModelConfigurationService.validateDraft`（草稿校验）、`ModelRepository.prepareModel`（保存）、`requestUrl`（请求 URL 与基准端点）、`ModelGateway.replace`（发布授权）。

### 1.3 约束二：API Key 全链路强制

| 环节 | 位置 | 现状 |
| --- | --- | --- |
| 状态 schema | `desktop/core/settings.ts` 的 `modelSchema` | `encryptedKey: z.string().min(1).max(32000)` |
| 保存 | `ModelRepository.prepareModel` | 无 Key 且（新建或换供应商/协议/端点/类别）→ `请为此供应商和端点输入API Key` |
| 取 Key | `ModelRepository.keyFor` / `revealKey` | 一律 `assertProtection()` 后 `decryptString` |
| 解析 | `ModelService.resolve` | `keyFor` 返回空 → `MODEL_KEY_MISSING` |
| HTTP 边界 | `ModelGateway.fetch` | `if (!key) throw MODEL_KEY_MISSING`；随后无条件设置 `Authorization: Bearer key` 或 `x-api-key` |
| 连接测试 | `ModelConfigurationService.prepareAuthorization` | 草稿无 Key 且无 `id` → `KEY_REQUIRED` |
| 对话框 | `ModelConfigurationDialog.tsx:53,156` | `hasKey = 有输入 || scopeMatches`；否则 `请输入 API Key` |

ollama 等本地端点不校验 `Authorization`，但用户必须先编一个占位 Key 才能保存。

### 1.4 约束三：端点被拒时直接抛内部码

`ModelRepository.prepareModel` 直接抛出 `ModelAuthorizationError("ENDPOINT_NOT_AUTHORIZED")`；对话框 `save()` 的 catch 显示 `cause.message`，用户看到的是内部码而非可读原因。

### 1.5 兼容点（已核实）

- 状态文件：`VersionedStore`（`desktop/core/versioned-store.ts:72-88`）用 `stateSchema.parse` 校验磁盘；启动时 `quarantineInvalidStore()` 会把校验失败的文件改名隔离。因此**只能放宽、不能新增必填字段**：`encryptedKey` 由 `min(1)` 放宽为允许空串，对既有 `state.json`（全部非空）完全兼容。
- 公开状态：`publicModel()`（`settings.ts:61`）固定 `keyMask: "••••••••"`；渲染端模型列表不单独展示密钥状态（`src/components/desktop` 内仅对话框解构 `keyMask`）。因此空 Key 记录天然以占位符形式展示，符合用户要求，无需新增「未配置」状态或字段。
- 引导：`desktop/shared/onboarding.ts:7` 草稿 schema `apiKey: z.string().max(8192)` 已允许空串；引导保存与设置保存共用 `prepareModel`。
- 导入导出：`desktop/core/configuration-transfer.ts:67,74` 导出只含 `id/name/provider/providerName/protocol/modelId/kind`，明确排除 `endpoint/keyMask/encryptedKey/authRevision/enabled`；Key 是否为空不影响导入导出。
- 既有测试 `tests/unit/model-authorization.test.ts:64`（NET-02）断言：对 `https://model.test/v1` 端点，`http://model.test/v1` 请求被拒——这是**同源**校验（协议不同即不同源），放宽 http 放行后仍应被拒，无需改测试。

## 2. 需求与风险

### 2.1 需求

1. 自定义文本模型可保存并调用任意 `http://` baseURL（含局域网 IP、内网主机名、公网明文）。
2. 自定义文本模型可留空 API Key；留空时不发送任何凭据头；保存后界面仍以占位符展示。
3. 预设供应商与文生图模型行为不变。
4. 端点被拒时给出可读原因；`http://` 时提示明文传输。
5. 用本机 ollama + 小参数开源模型完成真实 E2E。

### 2.2 风险与处置

| 风险 | 处置 |
| --- | --- |
| 明文传输：HTTP 下 Key 与正文不加密 | 用户已确认接受任意 http 主机；对话框在 `http://` 时显示明文提示，不静默降级 |
| 空 Key 误用于需要凭据的端点 | 仅「自定义供应商 + TEXT」允许空 Key；预设供应商与 IMAGE 仍 `KEY_REQUIRED` / `MODEL_KEY_MISSING` |
| **换端点后旧 Key 被带到新端点**（审核阻断项） | 范围（供应商/协议/端点/类别）变更且未输入新 Key 时，新授权一律**无 Key**（`encryptedKey: ""`），绝不沿用 `prior.encryptedKey`；范围未变时留空才保留原 Key。与已批准设计 `02-product-design.md:115`「禁止跨端点沿用」一致 |
| 渲染端可保存任意端点（SSRF 面） | 现行 https 已可指向内网，http 不新增类型；凭据只发往作者配置的同源同前缀端点，重定向规则不变 |
| 空串进入 `op.secrets` 会让 `checkText` 的 `value.includes("")` 恒真 | 连接测试读到的空 Key 不得加入 `secrets`（`model-configuration.ts:226`） |
| 对空密文调用 safeStorage 解密 | `keyFor` / `revealKey` 对 `encryptedKey === ""` 直接返回 `""`，不触碰 safeStorage |
| 状态文件兼容 | 只放宽 `encryptedKey` 下限，不新增必填字段 |
| 某处漏传 provider 导致判定不一致 | `AuthorizedModel.provider` 改为主进程内必填（类型层强制），判定统一走 `isCustomTextModel`；运行期缺失时按「非自定义」拒绝（fail-closed） |

## 3. 技术方案

### 3.1 端点放行

`desktop/core/model-authorization.ts`：

- 新增唯一判定源：

  ```ts
  /** 自定义文本模型是唯一允许明文 HTTP 与留空 Key 的范围。 */
  export function isCustomTextModel(model: { provider: string; kind: ModelKind }) { return model.provider === "custom" && model.kind === "TEXT" }
  ```

- `validateModelEndpoint(value, options?: { allowHttp?: boolean })`：默认行为与今天完全一致（https 或回环 http）；`allowHttp` 为真时接受任意 `http:`。**其余拒绝条件一律不变**：非 http(s) 协议、URL 内账号密码、`#`、凭据类查询参数（key/token/secret/signature 等）。
- `requestUrl(value, base, allowHttp)`、`ModelGateway.replace`（用 `isCustomTextModel(model)`）、`ModelGateway.fetch`（用当前授权记录）传入该选项。`AuthorizedModel` 增加必填 `provider: string`（主进程内部字段，不进公开状态）。
- 仓库 `ModelRepository.prepareModel` 与连接测试 `ModelConfigurationService.validateDraft` 按草稿的 `provider` / `kind` 传 `allowHttp`。
- 仓库侧端点校验失败改为抛出可读中文错误，按范围区分：
  - 自定义文本模型：`Base URL 需为 http(s):// 地址，且不能包含账号密码、# 或凭据参数`
  - 其它（预设供应商、文生图）：`Base URL 需为 HTTPS 或本机回环地址（http://localhost、127.0.0.1、[::1]），且不能包含账号密码、# 或凭据参数`
  - 连接测试侧仍用既有 `INVALID_DRAFT` 文案。

### 3.2 可留空 Key

规则：**仅「自定义供应商 + TEXT」**（`isCustomTextModel`）。

| 位置 | 改动 |
| --- | --- |
| 位置（函数锚点） | 改动 |
| --- | --- |
| `desktop/core/settings.ts` 的 `modelSchema` | `encryptedKey: z.string().max(32000)`（允许空串；`keyMask` 不变） |
| `ModelRepository.prepareModel` | 无 Key 且（新建或换范围）时：custom TEXT 允许，否则保留原错误；`encryptedKey: key ? this.encrypt(key) : (prior && !changedScope ? prior.encryptedKey : "")`——**换范围时新授权无 Key** |
| `ModelRepository.keyFor` / `revealKey` | `encryptedKey === ""` → 直接返回 `""`（不调用 safeStorage）；其余分支不变 |
| `ModelRepository.publish` | 传给网关的记录带上 `provider` |
| `ModelService.resolve` | `keyFor` 返回空时：custom TEXT 视为可用，否则 `MODEL_KEY_MISSING`（其余异常分支不变） |
| `ModelGateway.fetch` | `key` 为空且非 custom TEXT → `MODEL_KEY_MISSING`；为空且 custom TEXT → **不设置** `Authorization` / `x-api-key`（anthropic 协议仍带 `anthropic-version`）；非空时行为不变 |
| `ModelConfigurationService.prepareAuthorization` | 草稿无 Key：无 `id` 且非 custom TEXT → `KEY_REQUIRED`；有 `id` 且范围未变 → 读保存的 Key（可能为空）；**custom TEXT 且范围已变 → 按新的无 Key 范围测试**（没有旧凭据可沿用）；其余范围变更仍 `SAVED_SCOPE_MISMATCH` |
| `ModelConfigurationService.authorizedKey` | 仅非空 Key 加入 `op.secrets` |
| `ModelConfigurationService.useGateway` | 临时授权记录带 `provider` |
| `ModelConfigurationDialog` 的 `hasKey` / `savedDraft` | custom TEXT 不再要求 `hasKey`；其余供应商仍 `请输入 API Key` |

不变项：`assertProtection()` 仍在保存时要求系统密钥保护可用（本次不扩展到「无保护也允许保存无 Key 模型」）；`revoked` 与授权撤销、`authRevision` 递增、公开状态掩码、导入导出、IMAGE 路径（`authorizeImageResource` 的 `if (!key)`）全部不动。

### 3.3 界面

- Base URL 占位符：`https://…` → `https://… 或 http://…`。
- `draft.endpoint` 以 `http://`（不区分大小写）开头时，在 Base URL 字段下显示说明：`HTTP 为明文传输，API Key 与对话内容不加密，请仅用于可信网络。`
- API Key 输入框占位符按三态区分（不新增状态标签）：
  - 非自定义供应商 / 文生图：`请输入 API Key`（必填，不变）。
  - 新建自定义文本模型：`可留空，本地部署的模型通常无需密钥`。
  - 已保存且范围未变：`已配置，留空保留原密钥`——有 Key 与无 Key **完全相同**（用户决策：空 Key 保存后也用占位符形式展示）。
- 不新增「未配置密钥」标签、示例模型或调试条。

### 3.4 不改动

目录发现与刷新、思考档位、工具协议、用量计费、导入导出、离线启动、图像链路、文生图端点规则，以及本文件之外的其它已批准行为。

## 4. 影响文件

| 文件 | 改动 |
| --- | --- |
| `desktop/core/model-authorization.ts` | `isCustomTextModel`、端点校验选项、空 Key 不发凭据头、`provider` 必填 |
| `desktop/core/settings.ts` | `encryptedKey` 允许空串 |
| `desktop/main/model-repository.ts` | 保存允许空 Key（custom TEXT）、换范围清空旧 Key、空密文短路、可读端点错误、发布带 provider |
| `desktop/main/model-service.ts` | 解析允许空 Key（custom TEXT） |
| `desktop/main/model-configuration.ts` | 连接测试允许空 Key 草稿（custom TEXT）、空 Key 不入 secrets、临时授权带 provider |
| `src/components/desktop/ModelConfigurationDialog.tsx` | custom TEXT 免 Key 校验、http 明文提示、三态占位符 |
| `docs/02-product-design.md`、`docs/provider-ui-presets.md`、`docs/implementation-boundaries.md` | 记录本次对「HTTP 仅回环」「Key 必填」的修订（以后者为准） |
| `docs/requirements-traceability.json` | 新增 620 条目 |

## 5. 测试策略（详见用例文档）

### 5.1 新增覆盖

- 单元：端点放行矩阵（回环 / 局域网 / 内网主机名 / 公网 / 非 http 协议 / URL 凭据 / 凭据参数 × 预设 / 自定义 × TEXT / IMAGE）；空 Key 矩阵（保存、解析、HTTP 边界、连接测试、引导）；换范围清空旧 Key；`secrets` 空串回归；状态文件兼容（旧 `state.json` 仍可读、keyless 记录可读、不被隔离）；既有 NET-02 不回归；custom `modelId` 与官方型号同名时的 wire 行为。
- 集成：真实 `ModelRepository` + `ModelGateway` + `ModelService` + SDK 对本机受控 OpenAI 兼容端点，断言无 `Authorization` 头、跨源 / 跨前缀仍拒、撤销仍生效、「保存 → 解析 → 发起请求」全链贯通。
- 浏览器：对话框 custom TEXT 留空 Key 可保存、占位符展示、http 提示、预设仍要求 Key。
- 真实 E2E：本机 ollama + 小参数开源模型（服务层真实链路 + 真实 Electron 对话框与对话）。
- 全量：核心 unit + integration 全量跑，改动前后失败集合对比。

### 5.2 既有测试改动清单

| 测试 | 现状断言 | 改后期望 |
| --- | --- | --- |
| `tests/unit/model-repository.test.ts`（DESK-A02/M13 末尾循环、DESK-M13 末尾） | custom TEXT 换 provider / 协议 / 端点 / 类别且留空 Key 一律拒绝 | provider 变更、`kind: "IMAGE"` 仍拒绝；协议 / 端点变更保存成功且 `encryptedKey === ""`、`authRevision` 递增、`keyFor` 返回 `""` |
| `tests/unit/model-configuration.test.ts`（invalid draft 用例） | `{...draft("custom"), endpoint: "http://evil.invalid"}` → `INVALID_DRAFT` | 改为 custom IMAGE 仍 `INVALID_DRAFT`；新增 custom TEXT 的 http 草稿通过校验 |
| `tests/unit/model-defaults.test.ts`（DEFAULT-05） | custom TEXT 空 Key → `MODEL_KEY_MISSING` | 预设供应商空 Key 仍 `MODEL_KEY_MISSING`；新增 custom TEXT 空 Key 可解析 |
| `tests/unit/onboarding-repository.test.ts`（ONB-04） | custom TEXT 换端点 + 留空 Key → 拒绝 | custom TEXT 换端点 + 留空 Key → 保存成功且新授权无 Key；预设 / IMAGE 换范围留空仍拒绝 |
| 构造 `AuthorizedModel` 的夹具：`model-authorization`、`image-generation`、`image-provider-generation`、`image-resource`、`byok-catalog`、`model-configuration-review`、`integration/byok-sdk` | 不带 `provider` | 补 `provider`，取值保持原语义（非 `custom`），仅满足必填类型 |

## 6. E2E 环境与口径

- 安装 ollama（brew 0.40.21），拉取小参数开源模型（`qwen2.5:0.5b`），监听 `127.0.0.1:11434`。
- 服务层 E2E：真实 `ModelRepository`（隔离状态文件 + 真实 safeStorage）+ `ModelGateway` + `ModelService` + `instantiateModel`，端点 `http://127.0.0.1:11434/v1`，Key 留空，真实流式对话。
- 真实 Electron E2E：隔离数据根（`SHAKEINK_TEST_ROOT`），Playwright 驱动真实构建：新增自定义文本模型（http、Key 留空）→ 测试连接成功 → 保存 → 发送消息得到真实回复；截图与 `report.json` 落 `docs/evidence/620-custom-local-llm-evidence/`。
- 口径：
  - ollama 是测试目标服务，不是产品监听；产品仍无 HTTP 监听。
  - 「任意 http 主机」中的非回环主机（局域网 IP、内网域名、公网）在本机无法真实提供 → 由单元 / 集成用例覆盖，E2E 只真实覆盖回环；报告如实标注。
  - 不做 Windows 验证；不宣称安装包验证。
  - 证据不含真实 Key（本特性 Key 为空）。
  - 已知限制：本地模型的 `modelId` 若与 OpenAI 官方仅支持 `/responses` 的型号同名（当前 32 个），应用会发 `/responses`，本地端点通常不支持 → 需改用自有模型 ID；本轮不改该行为。

## 7. 审核结论与已定事项

独立审核（`docs/620-custom-local-llm-research-review.md`）提出的问题与处置：

| # | 级别 | 问题 | 处置 |
| --- | --- | --- | --- |
| 1 | 阻断 | 换端点留空 Key 会把旧密钥带到新端点 | 已修：换范围且无新 Key → 新授权无 Key（§2.2、§3.2） |
| 2 | 中 | 既有测试破坏面未列全 | 已补：§5.2 清单 |
| 3 | 中 | 空 Key 判定散落、缺统一判定源 | 已定：`isCustomTextModel` 唯一判定源，`AuthorizedModel.provider` 必填，新增全链贯通用例 |
| 4 | 中 | `useGateway` 行号不准 | 已改为 `:240` |
| 5 | 低 | 「恒为 chat/completions」绝对化 | 已改为条件表述，并加同名型号用例 |
| 6 | 低 | 占位符文案与「可留空」矛盾 | 已定：三态占位符；已保存模型（含空 Key）占位符按用户决策保持一致 |
| 7 | 低 | 端点错误文案未按供应商区分 | 已定：按范围给两条文案 |

审核遗留的四个问题已定：

1. 换范围且留空 Key：**清空旧 Key**（新授权无 Key），不拒绝保存。
2. 「仅自定义 + TEXT」为永久行为，不加设置开关。
3. custom + anthropic 协议同样允许留空 Key 与 http。
4. 不新增公开字段区分有无 Key（用户决策：占位符展示）。
