# 705 · 第 4 步识别核心代码独立审查

2026-12-27 · 审查范围为[控制器的本轮变更](../desktop/main/novel-import.ts)、[识别任务](../desktop/main/novel-import-recognition.ts)、[共享协议](../desktop/shared/novel-import.ts)和[专项单测](../tests/unit/novel-import-recognition.test.ts)。依据为[技术方案](705-import-recognition-plan.md)和[用例](705-import-recognition-test-cases.md)。本次只做源码审查，未访问真实书稿，未运行 Electron 或单测。

**复核通过。** 首轮六项发现均已有对应修正，未发现仍阻断第 4 步实现的核心问题。动态验收结果另行记录。

## 修正复核

1. [暂停捕获与释放](../desktop/main/novel-import.ts#L4342)只在本次成功取得暂停状态时释放写保护。重复暂停提前返回，过期任务标识被拒。[并发暂停用例](../tests/unit/novel-import-recognition.test.ts#L218)检查中途不播报失败。
2. [卷章提交](../desktop/main/novel-import.ts#L3819)在同一串行任务内复验会话与 epoch、提交候选、完成分类并保存，外层不再重复提交。暂停先取得队列则旧 epoch 失效，提交先完成则暂停观察到已结束。建议另以受控提交等待点验证两种交叉顺序。
3. [当前状态查询](../desktop/main/novel-import.ts#L842)在没有作业且不处于暂停收尾时，将孤立的 recognizing 转成失败并保留恢复阶段。[任务丢失用例](../tests/unit/novel-import-recognition.test.ts#L202)覆盖查询与重新授权。
4. [返回文件](../desktop/main/novel-import.ts#L893)仅对中断识别按最初的类别集合合并新增项，完整结束后的手动选择不会被这条分支覆盖。并发暂停用例同时核对返回时的默认正文。
5. 未确认退出期间，查询跳过 PDF 检查，[预览入口](../desktop/main/novel-import.ts#L3401)与[预览失败报告](../desktop/main/novel-import.ts#L3454)各自在串行区拒绝改写。
6. [带任务标识的暂停](../desktop/main/novel-import.ts#L824)直接进入专用校验，不触发通用 PDF 或图片取消。控制器在捕获前校验会话、步骤与任务标识。

## 首轮发现

| 关联用例 | 证据与风险 | 通过条件 |
| --- | --- | --- |
| R05、R06 | `stopAction` 的 `finally` 无条件清除 `stopping`。第一次暂停正在等待原请求退出，第二次暂停提前返回或校验失败，也会解除第一次暂停的写保护。`launchRecognition` 可能将正常取消播报成失败。 | 只有持有暂停状态的调用能释放它。并发重复暂停和旧任务暂停均不得造成中间失败、提前写入或重复派发。 |
| R06 | `recognizeStructure` 在最后一次批次检查点后直接 `commitCandidate`，候选提交会改写 epoch。暂停和结构提交交错时，暂停捕获的 epoch 可能失效，也可能替换已暂停会话。 | 第 4 步的候选提交与暂停在同一串行队列内，以任务身份和 epoch 验证顺序。确认提交后不再倒退到暂停。 |
| R04 | `current` 只查询会话。若第 4 步仍为 recognizing 却已无活跃作业，状态会长期停在处理中。 | 查询能恢复为可操作的失败状态，且不将正常暂停收尾误判为丢失。 |
| R02、R08 | `recognize` 在全部分类完成后才合并新类别。`wizard-review-sources` 清除恢复标记后，下一次 `classify` 会把中途识别出的正文算作已有类别，造成漏选。 | 中断后返回文件保留新出现的正文，继续尊重用户取消的类别。 |
| R05 | `read-pdf-page`、`report-pdf-preview-failure` 早于统一的 uncertain 检查。`readPdfPage` 处理来源变化时能通过 `invalidate(s,true)` 清除识别任务，导致过早解除发送限制。 | 旧请求未退出期间，预览、预览失败报告与查询触发的 PDF 检查不能改写来源或清除任务。 |
| R07 | `act` 及 `stopAction` 在核对会话及 recognitionRunId 前已取消图片或 PDF 操作。迟到的暂停可能影响其他步骤或新会话。 | 识别专用暂停先验证任务身份，旧请求零副作用。 |

## 权限与回执

- `wholeBodyFile` 配合 `wizard-use-body` 的严格确认、会话版本、阶段约束和来源复验，限制为纳入的一份已确认编码、无错误且全部未知的 TXT。只修改导入副本并关闭推断。
- 带 modelKey 的首次派发和继续均核对文本模型快照，`ai` 在调用前后再次比对授权。兼容的内部调用可省略 modelKey，仍须校验当前模型与会话记录是否一致。
- `RecognitionRun.wait` 以原始请求的回执判断退出。取消请求未完成不会阻塞业务退出，超过宽限期仍未结束的原始请求保持未确认。迟到值不会写回分类结果，通知前另查会话和任务身份。专项单测分别覆盖超时、主动暂停、运行时写失败、仅取消无回执及删除后迟到。

### 审核后补测

主代理在[控制器用例 R06](../tests/unit/novel-import-recognition.test.ts)增加两项交叉验证。暂停先到时不采用迟到的卷章结果，继续后再核对。提交先到时暂停观察到已完成，不覆盖已保存的结果。两项均已执行通过，见[验证记录](705-import-recognition-verification.md)。
