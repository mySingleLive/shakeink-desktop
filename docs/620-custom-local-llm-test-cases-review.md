# 620 测试用例 —— 独立审核记录

- 被审文档：`docs/620-custom-local-llm-test-cases.md`（初版）
- 审核者：独立子代理（verifier，只读，未修改任何文件）
- 日期：2026-12-07
- 结论：**有条件通过（PARTIAL）**——结构完整、覆盖面接近方案 §3、多数用例可直接落在既有夹具上；存在 2 项阻断（断言与现状矛盾、验收门禁失效）与 7 项中等问题，须修订后再进入实现。

## 1. 阻断项

**【阻断 B1】CLM-U16 / CLM-I04 的重定向错误码与现状、方案均矛盾**

- 证据：实测跨源 307 抛 `ENDPOINT_NOT_AUTHORIZED`（`desktop/core/model-authorization.ts:146` → `requestUrl` → `:28`），不是 `MODEL_REDIRECT_REJECTED`；既有 `tests/unit/model-authorization.test.ts:68` 同一情形即断言 `ENDPOINT_NOT_AUTHORIZED`；方案 §3.4 明确「重定向规则不变」。
- 处置：**已采纳**。U16 / I04 期望改为 `ENDPOINT_NOT_AUTHORIZED`；新增 U17（307 无 `Location` 或 302）覆盖 `MODEL_REDIRECT_REJECTED`。

**【阻断 B2】§4 的失败集合基线不可用**

- 证据：审核时 `docs/evidence/620-custom-local-llm-evidence/baseline-core.tap` 只有 2757 字节（一次被中断的采集），无汇总行、不含 model / onboarding 用例；以此为基线「新增失败为 0」会恒真。
- 处置：**已采纳**。改码前已完成完整基线：4078 通过 / 26 失败，并落盘 `baseline-core-summary.json`；§4 写明比对方法（失败集合逐名一致、新增失败为 0）与卡死文件的处理。

## 2. 中等问题

| # | 问题 | 证据 | 处置 |
| --- | --- | --- | --- |
| M1 | 既有测试改动清单漏项 | `tests/unit/onboarding-repository.test.ts:118-119`（ONB-04）用 custom + TEXT + 换端点 + 空 Key 断言拒绝，新规则下必然失败 | 已采纳：§1.5 改为「追加 + 改 ONB-04」，新增 CLM-U62 / U63；§5 清单补该行 |
| M2 | `AuthorizedModel.provider` 必填的夹具补齐清单不完整 | 还需 `image-generation.test.ts:67`、`image-provider-generation.test.ts:126`、`image-resource.test.ts:77,169`、`byok-catalog.test.ts:53`、`integration/byok-sdk.test.ts:125-126`；且须写明取值，否则共享 `row` 设成 custom 会改变 NET-02 语义 | 已采纳：§5 逐文件列出，并要求取值保持非 custom |
| M3 | CLM-U70 前提事实错误、断言不可判定 | 实测官方表 167 个型号中 32 个 `wire:"responses"`；`instantiateModel(custom+openai+"codex-mini-latest")` 返回 `openai.responses`，未知 id 返回 `openai.chat`。方案 §1.1「当前表中没有 responses 型号」不成立 | 已采纳：U70 钉死 `codex-mini-latest` → `openai.responses`、U71 未知 id → `openai.chat`；方案 §1.1 已改写；§8 记录限制 |
| M4 | CLM-E01「ollama 侧请求头无 authorization」本机不可观测 | ollama 不回显请求头；仓库惯例标注脚本端点为夹具（`scripts/verify-selection-ai.mjs:1-3`） | 已采纳：E01 去掉请求头断言并指向 U11 / I01；新增 E01b 用**标注为本机观测代理**的转发端点记录请求头，模型响应仍来自真实 ollama |
| M5 | CLM-B03 在对话框不可达 | `presetsFor("IMAGE")` 仅 `["bytedance","openai"]`，IMAGE 下选不到 custom | 已采纳：B03 改为「IMAGE + 预设 + 留空 Key」；custom IMAGE 的 Key 必填由 U22 / U52 在服务层证明 |
| M6 | CLM-B10 需扩展受控 IPC 夹具但未说明 | `onboarding-editors.test.ts:25` 的 mock `testModel: async (id) => { tests.push(id) }` 丢弃草稿 | 已采纳：B10 注明把 mock 改为记录 `(id, draft)` |
| M7 | 断言不精确 | U51 应写 `NETWORK_ERROR` 且 stub fetch 被调 ≥1；U61 只能是 `SAVE_FAILED`；E04 二选一写死；U50 / U58 须指定 `modelId` 与端点；U22 / U23 须指定 https 端点；U29 须区分 `keyFor` 与 `revealKey` 文案；B11 只断言 `saves[0].apiKey === ""` | 已采纳：逐条改写 |

## 3. 低等问题

| # | 问题 | 处置 |
| --- | --- | --- |
| L1 | 矩阵与用例不对齐（U12、U26、B01、B10、B11、I02、U51 未进矩阵；混用范围与裸编号） | 已采纳：§6 重写 |
| L2 | 缺「导入导出不变」锚点 | 已采纳：§5 末段指向既有 `tests/unit/configuration-transfer.test.ts` |
| L3 | §0 夹具纪律与用例冲突（`192.168.1.x` 非保留段） | 已采纳：改用 RFC 5737 文档地址，并注明非回环地址只作 stub |
| L4 | 证据落盘惯例 | 已采纳：截图留仓库外，仓库只留 `report.json` 与哈希 |
| L5 | 未要求回填 `docs/requirements-traceability.json`；§3.1 未钉 ollama 版本 | 已采纳：新增 §7；§0 钉 ollama 0.40.21 并在 E02 注明 usage 依赖 |

## 4. 审核者已核实可执行且必要的用例

U01–U05（`validateModelEndpoint` 选项语义与 `[::1]` 回环已实测）、U11 / U12（凭据头）、U13 / U14、U20–U23、U26–U31（状态兼容 / 不触碰 safeStorage）、U32 / U33、U34 / U35、U40–U45、U50、U52–U59（`test(owner, uuid, draft, { authorizeCharge: true })` 签名、`max_tokens === 1024` 由 `provider-capabilities.ts:84` 与 `model-configuration.test.ts:294` 佐证）、U60、U70 / U71（修正后）、B01 / B02 / B04–B09（`editor()` 夹具能力逐控件核对）、I01–I03、I06–I09（400 降级路径见 `tool-compatible-model.ts:76-89`）、E01–E03（修正后）、E10–E18（仓库已有 `playwright-core` `_electron` 先例）。

## 5. 审核遗留问题与主代理裁定

| 问题 | 裁定 |
| --- | --- |
| U16 / I04 的最终错误码归属 | 跨源 307 = `ENDPOINT_NOT_AUTHORIZED`；`MODEL_REDIRECT_REJECTED` 只用于无 `Location` / 非 307·308 / 超限 |
| 基线重跑责任人 | 主代理在改码前产出完整基线（已完成：4078 / 26，卡死文件已单独确认） |
| ONB-04 改为「保存成功」还是保留拒绝语义 | 引导与设置共用 `prepareModel`，同规则：custom TEXT 换范围 + 留空 Key → 保存为无 Key；预设 / IMAGE 仍拒绝 |
| 本地模型 id 与 OpenAI 官方型号同名的 `/responses` 风险是否本轮处置 | 本轮不改（避免破坏「自定义端点代理官方 responses 型号」的既有能力），用 U70 固定并在 §8 记录限制 |
