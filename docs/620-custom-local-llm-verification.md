# 620 自定义文本模型接入本地部署 LLM —— 验证记录

日期：2026-12-07。方案：`docs/620-custom-local-llm-research.md`；用例：`docs/620-custom-local-llm-test-cases.md`；独立审核：`docs/620-custom-local-llm-research-review.md`、`docs/620-custom-local-llm-test-cases-review.md`、`docs/620-custom-local-llm-code-review.md`（有条件通过，无阻断项，处置见该记录）。

## 0. 结论

- 自定义文本模型可用任意 `http://` baseURL、可用空 API Key（不发任何凭据头）、保存后以占位符展示——**单元 / 集成 / 组件 / 真实 ollama 服务层 / 真实 Electron 全部验证通过**。
- 全量核心用例与改动前基线逐名比对：**无本轮引入的失败**，唯一例外是待用户决策的 `CLM-I08`（见 §5.1）。
- 未验证 / 限制见 §5。

## 1. 环境

| 项 | 值 |
| --- | --- |
| 主机 | macOS 27.0.1（arm64），Node 24.18.0，Electron 44.6.0 |
| ollama | 0.40.21（brew），`ollama serve` 监听 `127.0.0.1:11434` |
| 模型 | `qwen2.5:0.5b`（397 MB，真实上下文 32768）；`/v1/chat/completions` 非流式与流式均返回 usage |
| 构建 | `npm run build`（prisma generate + next build + build-desktop）成功 |

## 2. 实现

| 文件 | 改动 |
| --- | --- |
| `desktop/core/model-authorization.ts` | `isCustomTextModel` 唯一判定源；`validateModelEndpoint(value, { allowHttp })`（默认行为不变）；`AuthorizedModel.provider` 必填；custom TEXT 空 Key 不发 `Authorization` / `x-api-key` |
| `desktop/core/settings.ts` | `encryptedKey` 允许空串（只放宽下限，不新增必填字段） |
| `desktop/main/model-repository.ts` | custom TEXT 允许空 Key；**换范围且无新 Key 时新授权无 Key**；空密文不触碰 safeStorage；端点错误改可读中文；发布记录带 `provider` |
| `desktop/main/model-service.ts` | 解析时 custom TEXT 允许空 Key |
| `desktop/main/model-configuration.ts` | 连接测试允许 custom TEXT 空 Key 草稿；范围已变的 keyless 草稿按新无 Key 范围测试（code review 低 1）；空 Key 不入 `op.secrets`；临时授权带 `provider` |
| `src/components/desktop/ModelConfigurationDialog.tsx` | custom TEXT 免 Key 校验；三态占位符；`http://` 明文提示；Base URL 占位符；高级配置补充安全预算提示（code review 中 1） |

## 3. 自动化测试

### 3.1 定向（模型相关文件）

`node --import tsx --test` 运行 `model-authorization`、`model-repository`、`model-service`、`model-configuration`、`model-defaults`、`onboarding-repository`、`model-provider-alias`、`onboarding-editors`、`image-generation`、`image-resource`、`custom-local-text-model`：**全部通过**，仅 `CLM-I08` 为红（待决，见 §5.1）。`npx tsc --noEmit` 通过。

### 3.2 全量核心（unit + integration）

- 命令：`node --import tsx --test --test-reporter=tap tests/unit/*.test.ts tests/integration/*.test.ts`，排除两个在本环境卡死的文件：`tests/unit/work-lease-main-review.test.ts`（改动前单独复跑即卡死，预存在）、`tests/integration/reader-font-store.test.ts`（首次全量通过；第二次全量在本环境卡住，单独复跑 10/10 通过）。两者均与本轮无关。
- 改动前基线：`docs/evidence/620-custom-local-llm-evidence/baseline-core.tap` + `baseline-core-summary.json`——5156 通过行 / 29 失败行。
- 改动后（最终状态，含 code review 修订）：`after-core.tap` + `after-core-summary.json`——**5411 通过 / 28 失败**（TAP 汇总 5439 项）。
- 逐名比对：
  - 新增失败 1 项：`CLM-I08`（待用户决策的既有缺口）。
  - 基线失败、本次通过 2 项：`ROOT11-07`、`LP-29`（负载抖动）。
  - 其余 27 项失败行与基线逐名一致（导入 / 审计 / 打包域）。
- 中间一次全量（code review 修订前）为 5420 通过行 / 29 失败行，新增 `CLM-I08` 与 `NI-LB07`；`NI-LB07` 单独复跑两次通过，最终全量也通过。
- 浏览器与打包套件不在本轮改动面内，未运行。

## 4. 真实目标系统验证（真实 ollama）

### 4.1 服务层（`scripts/verify-custom-local-llm-service.ts` → `service-ollama.json`，5/5 通过）

| ID | 结果 |
| --- | --- |
| CLM-E01 | 真实 `ModelRepository` + `ModelGateway`（真实 fetch）+ `ModelService` + SDK，`http://127.0.0.1:11434/v1`、Key 留空、`qwen2.5:0.5b`：收到真实流式回复（95 ms） |
| CLM-E01b | 经**标注为本机观测代理**的转发端点：转发 1 次、路径 `/v1/chat/completions`、**凭据头 0 个**，ollama 返回真实文本 |
| CLM-E02 | 真实 `ModelConfigurationService.test()`：`ok`，usage 来自 ollama（34 / 2 / 36） |
| CLM-E03 | `http://localhost:11434/v1` 同样成功 |
| CLM-E04 | 无服务端口：服务层 `MODEL_NETWORK_ERROR`、连接测试 `NETWORK_ERROR` |

保护实现为夹具（已标注）；真实 safeStorage 由 4.2 覆盖。

### 4.2 真实 Electron（`scripts/verify-custom-local-llm.mjs` → `electron-ollama.json`，9/9 通过）

Playwright `_electron` 驱动真实构建，隔离数据根，渲染端离线。

| ID | 结果 |
| --- | --- |
| CLM-E10 | 设置 → 模型 → 添加文本模型，对话框打开（初始 0 个模型） |
| CLM-E11 | 自定义供应商、OpenAI 协议、`http://127.0.0.1:11434/v1`、`qwen2.5:0.5b`、**API Key 留空**；占位符「可留空，本地部署的模型通常无需密钥」；明文提示可见 |
| CLM-E12 | 「测试连接」对真实 ollama 成功（用时 0.1 秒） |
| CLM-E13 | 保存后 `state.json` 中 `encryptedKey` 为空字符串、`keyMask` 为 `••••••••` |
| CLM-E14 | 重开编辑：API Key 为空且占位符「已配置，留空保留原密钥」，直接保存成功 |
| CLM-E15 | 对话发送「请只回复 OK」：真实模型回复（2 字符，含 OK）；应用记录首步输入 2050 tokens、估算 32148 |
| CLM-E16 | 关闭重开应用后再次发送：仍成功 |
| CLM-E17 | 主进程监听端口 0、渲染端 http(s) 请求 0、页面错误 0 |
| CLM-E18 | 预设供应商留空 Key：提示「请输入 API Key」，不保存 |

截图 7 张留在仓库外（`~/shakeink-test-roots/custom-local-llm-620-evidence/`），仓库内只留报告与哈希。

## 5. 限制与未验证（如实标注）

1. **tools 降级缺口（待用户决策）**：本地模型拒绝 tools（HTTP 400）时，主进程把错误脱敏成通用文案，`isUnsupportedTools` 识别不到，文本协议降级失效、对话失败。这是改动前就存在的行为；集成用例 `CLM-I08` 固定了它。已向用户提出「本轮一并修复 / 仅记录」，尚未答复。
2. **上下文安全预算**：应用按 CJK 1 token/字保守估算（本次估算 32148，应用记录的首步输入 2050）。默认 16K 预算、或按模型真实 32K 声明时，首轮对话都会被 `CONTEXT_SAFETY_BUDGET` 拦下；E2E 声明 64K 后通过，主调用在真实 32768 容量内成功。小上下文本地模型需要用户在「高级配置」里声明更大的上限——这是产品既有行为，本轮只补了界面提示，未改默认策略（是否按模型目录回填真实窗口或启用实测校准，待用户决定）。
3. 非回环 http 主机（局域网 IP、内网域名、公网明文）无法在本机真实提供，由 CLM-U01–U09、CLM-I03、CLM-I04 覆盖。
4. 未做 Windows 与安装包验证；浏览器与打包套件未运行。
5. 本地模型 `modelId` 与 OpenAI 官方仅支持 `/responses` 的型号同名时（当前 32 个）会走 `/responses`，本地端点通常不支持；本轮不改，由 CLM-U70 固定。
6. 保存无 Key 模型仍要求系统密钥保护可用（保持现状）。
7. `llama3.2:1b` 拉取三次均因注册表 EOF 失败，未使用；E2E 全部使用 `qwen2.5:0.5b`。

## 6. 独立 code review

`docs/620-custom-local-llm-code-review.md`：有条件通过、无阻断项。已采纳：连接测试对 keyless 模型换范围的死路（低 1）、文档行号改函数锚点（中 2）、高级配置安全预算提示（中 1 部分）；保持现状并披露：保存无 Key 模型仍要求系统密钥保护、无 Key 保存的默认预算策略。

## 7. 证据

- `docs/evidence/620-custom-local-llm-evidence/baseline-core.tap`、`baseline-core-summary.json`、`after-core.tap`、`after-core-summary.json`
- `docs/evidence/620-custom-local-llm-evidence/service-ollama.json`、`electron-ollama.json`
