# 第一卷首轮成功率复测审核

见[技术方案](655-import-first-pass-plan.md)和[用例](655-import-first-pass-cases.md)。独立审核仅看代码和合成用例。模型和业务库的验收由主会话在私有目录中进行。

## 方案及用例

- 将世界设定编号引文与角色目录过滤分开。保留父级和整个授权批次，引用片段须含当前设定名称或别名，并在本次输入中唯一定位。无合适选项时允许自行摘引。
- 角色简介只处理新推断的最终资料。分段、原作和已有排版受保护。以服务返回的标题和加粗计数区分模型输出与程序补排版。首轮失败率按实体任务去重，另计分段、汇总、自动重试及手动项次。
- 对照上次复核断点的材料、原值、对象、字段、版本、证据范围与授权。保留等值和错误迁章建议的排除依据。旧争议只读复核，未再次报告不能证明原值正确。

## 红测与修正

| 场景 | 首次失败及改动 | 验证入口 |
| --- | --- | --- |
| 文本字段返回数组、简介缺排版 | 保留单行文本条目的顺序和重复项，拒绝嵌套、截断、未知键与不合规的业务字段。纯文本补排版遵循长度和转义约束。 | [角色转换](../desktop/service/novel-import-character-recovery.ts)、[正文格式](../desktop/core/novel-import-biography.ts)、[测试](../tests/unit/novel-import-character-recovery.test.ts) |
| 世界观格式或引文错误 | 下级设定直接传原生对象，严格解码和引用。原生内容仍按原有格式落库。编号只在当前有选项的请求内有效。保持单元原文和上下级目录。 | [目标提示](../desktop/core/novel-import-ai-payload.ts)、[响应校验](../desktop/service/novel-import-ai.ts)、[原生测试](../tests/unit/novel-import-world-recovery.test.ts)、[批次与预算](../tests/unit/novel-import-world-quote-retry.test.ts) |
| 短建议缺少可选说明 | 仅当建议与证据有文字交集才允许无说明的建议请求完整更正。继续要求精确、唯一、受引文约束的局部修改和独立二审。无证据、竞争建议和结构字段仍保留。 | [主控制器](../desktop/main/novel-import.ts)、[复核测试](../tests/unit/novel-import-verify-session.test.ts) |
| 单条复测和过期回执 | 12 项与 1 项模式共用身份和授权校验，单项复测也必须来自同一份完整清单。只读核验，无回写。 | [旧争议复核](../scripts/verify-import-disputes.ts)、[测试](../tests/unit/novel-import-dispute-audit.test.ts) |

代码复核发现原字段纠错仍要求整体转义，且世界设定非引文错误的重试提示可能突破预算。补充测试在旧逻辑中复现 3 个角色和 2 个世界观失败。已统一首轮及纠错的字段契约，预算不足先缩短提示，保留原始请求范围。26 项相关测试通过后再次独立复核。单项复测新增的重放和篡改断言也已限定到当前请求实例。

## 整卷运行期间的补充复核

世界观的正文格式指引仍沿用双层转义要求，与单个下级设定的对象结构冲突。真实失败项复测中有 5 项格式错误、1 项引文错误。按下级类型限定可排版字段，明确只在字符串内转义，并区分正文和证据的层级。保留非单项请求和原有存储结构。更新单角色提示摘要，并保留其他目标的旧摘要断言。见[提示契约](../desktop/core/novel-import-ai-payload.ts)和[结构诊断测试](../tests/unit/novel-import-probe-shape.test.ts)。

第一轮改动后 6 项中仍有 2 项引文定位失败。新增多个有效片段位于同一单元的测试。仅用同批、唯一、连续且与当前设定有关的原文补足空余选项，最多 8 条。模型可以选用有根据的编号。自行摘引时仍须逐字命中。独立复核指出预算不足时短提示可能仍偏向自行摘引，已先复现再修正，短提示也明确编号优先。引文重试与性能两组共 32 项通过。用同一批材料复验 6 项均通过，各轮结果单列于[验收记录](655-import-first-pass-verification.md)。

## 保存后检查

四项新增或调整的用例先失败后通过。普通等值输出仅限有完整当前值和依据、无关联候选的单个推断目标。只在入口识别受保护的两个现有结构字段路径，不将其他点路径映射为可写字段。原型链属性不作为字段值和标签，旧决定与哈希保持不变，保留未知项不写入非法锁。另补从资料来源的实际显示、保留到再复核的集成用例。独立审核和 72 项定向回归通过。见[复核字段](../desktop/core/novel-import-conflict-choices.ts)、[过滤边界](../tests/unit/novel-import-review-evidence.test.ts)、[保留决定](../tests/unit/novel-import-conflict-choices.test.ts)。

新增的三组图表用例在修复前均能复现。对不成功的解析做有限重试，检查整个简单图的语法，保持节点去重、方向、线型、消息和源码一致。拒绝指令、冲突标识以及无法判断的输入。通过 [图表单元测试](../tests/unit/novel-import-diagram-labels.test.ts)与[实际浏览器用例](../tests/browser/novel-import-volume-audit.test.ts)。图表与冲突决定 41 项复测全部通过。断网的真实数据副本在修改前稳定复现 14 张绘制失败。修改后 326 张均有 SVG，13 条保留决定均未丢失。核对[显示辅助逻辑](../src/components/editor/live/diagram-text.ts)和[绘制入口](../src/components/editor/live/diagram.ts)，仅在初次解析抛出语法错误时尝试，原始数据不改写。
