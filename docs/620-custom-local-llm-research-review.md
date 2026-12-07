# 620 调研与技术方案 —— 独立审核记录

- 被审文档：`docs/620-custom-local-llm-research.md`（初版）
- 审核者：独立子代理（verifier，只读，未修改任何文件）
- 日期：2026-12-07
- 结论：**有条件通过（PARTIAL）**——事实调研准确、行号引用基本无误、E2E 口径诚实；存在 1 项阻断级安全缺陷与 1 项回归面漏项，须先修订再进入用例阶段。

## 1. 阻断项

**【阻断】换端点留空 Key 会把旧密钥沿用到新端点（明文外发）**

- 证据：初版方案 `encryptedKey: key ? this.encrypt(key) : (prior?.encryptedKey ?? "")` 配合「custom TEXT 换范围允许留空」→ 已保存带真实 Key 的 custom TEXT 模型改 Base URL 为 `http://192.168.1.50:11434/v1` 且 Key 留空保存后，`publish()` 挂载的仍是旧密文，网关会以明文 `Authorization: Bearer sk-xxx` 发往新主机；`authRevision` 递增只撤销旧授权，不阻止旧 Key 发往新端点。
- 冲突的已批准设计：`docs/02-product-design.md:115`「更换草稿供应商/协议/端点清空草稿 Key，禁止跨端点沿用」、`docs/provider-ui-presets.md:21`「草稿改地址/协议须重新输入 Key」。
- 修法：范围已变更且未输入新 Key 时 `encryptedKey` 必须置 `""`；仅范围未变时沿用 `prior.encryptedKey`。
- 处置：**已采纳**（方案 §2.2 风险表、§3.2）。

## 2. 中等问题

**【中】既有测试破坏面未列全（初版只提了 NET-02）**

- `tests/unit/model-repository.test.ts`（DESK-A02/M13、DESK-M13）：custom TEXT 换协议 / 端点且留空 Key 的两例原断言为拒绝，新规则下必然失败。
- `tests/unit/model-configuration.test.ts`（invalid draft 用例）：`{ ...draft("custom"), endpoint: "http://evil.invalid" }` 原期望 `INVALID_DRAFT`，放行后成为有效草稿。
- `tests/unit/model-defaults.test.ts`（DEFAULT-05）：custom TEXT 夹具空 Key 原期望 `MODEL_KEY_MISSING`，新规则下不再报错。
- 处置：**已采纳**，方案 §5.2 给出逐条改后期望。

**【中】空 Key 判定散落四处，缺统一判定源**

- `model-service.ts:59`、`model-authorization.ts:125`、`model-configuration.ts:196`、`model-authorization.ts:90`（IMAGE）四处真值判断语义一致，但条件分别依赖不同对象上的 `provider`/`kind`；某处漏传 provider 会出现「保存成功但调用报 MODEL_KEY_MISSING」。
- 建议：单一判定源；`AuthorizedModel.provider` 在主进程内必填；新增「保存成功 → resolve → fetch 全链贯通」断言。
- 处置：**已采纳**（`isCustomTextModel`、`provider` 必填、全链用例）。

**【中】`useGateway` 行号未覆盖真正要改的行**

- 初版写 `model-configuration.ts:229-238`；真正需要加 `provider` 的是 `:240` 的 `op.gateway.replace({...})`。
- 处置：**已采纳**。

## 3. 低等问题

**【低】「custom 恒为 chat/completions」绝对化**

- `provider-capabilities.ts:74-75` 与 `src/lib/ai/provider.ts:75` 对 custom + openai 会按 `modelId` 回落查询 OpenAI 官方表；当前表中 responses-only 为 0，今天成立，快照新增同名 responses-only 型号即失效。`testOutputBudget = 1024` 同样只在 `modelId` 不在官方表时成立。
- 建议：改为条件表述，并加「modelId 与官方型号同名」用例。
- 处置：**已采纳**（§1.1、§5.1）。

**【低】占位符文案不实**

- 无 Key 模型重开编辑框时占位符是「已配置，留空保留原密钥」，与「实际为空」矛盾；新建 custom TEXT 时是「请输入 API Key」，与「可留空」矛盾。建议三态文案，不新增状态标签。
- 处置：**部分采纳**——新建 custom TEXT 改为「可留空，本地部署的模型通常无需密钥」；已保存模型（含空 Key）占位符按用户明确决策保持一致，不区分。

**【低】端点错误文案未按供应商区分**

- 同一函数对预设供应商也带「仅自定义文本模型可使用任意 http 地址」。
- 处置：**已采纳**，按范围给两条文案。

## 4. 审核者已核实正确的关键点

- 三处约束定位准确：`model-authorization.ts:11-23`、`model-repository.ts:88`、`model-service.ts:59-66`、`model-configuration.ts:194-218`、`model-authorization.ts:123-132`、`settings.ts:14`、对话框 `:53,156`。
- 四个 `validateModelEndpoint` 调用点完整：`model-configuration.ts:147`、`model-repository.ts:81`、`model-authorization.ts:25,43`。
- 放宽 http 后凭据仍只发往同源同前缀端点：origin + 路径前缀 + `%2f`/`\\` 拒绝、重定向复检、删除渲染端带来的 authorization 头。
- `encryptedKey` 只放宽 `min(1)`、不新增必填字段 → 旧 `state.json` 不会被 `quarantineInvalidStore` 隔离。
- 空串进 `op.secrets` 会使 `checkText` 与结果自检恒真；方案已识别。
- `keyFor` / `revealKey` 对空密文不调用 `safeStorage` 的选择正确。
- 引导、导入导出确实不阻断空 Key；公开状态无泄露。
- E2E 口径诚实：回环 ollama 真实覆盖，非回环 http 主机明示由单元 / 集成覆盖，不宣称安装包与 Windows。

## 5. 审核遗留问题与主代理裁定

| 问题 | 裁定 |
| --- | --- |
| 换范围且留空 Key：清空旧 Key 还是拒绝保存？ | 清空旧 Key（新授权无 Key），与已批准设计一致 |
| 「仅自定义 + TEXT 放行」是永久行为还是设置开关？ | 永久行为，不加开关 |
| custom + anthropic 协议是否也允许留空 Key？ | 允许（仍属自定义文本模型） |
| 无 Key 模型的 `keyMask` 是合成值，列表是否新增字段？ | 不新增（用户决策：占位符展示） |
