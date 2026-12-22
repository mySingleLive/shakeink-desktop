# 675　人物关系同步验收

2026-12-22，macOS arm64，Node.js 24。依据[用户通过的设计稿](../design/relationship-sync-v2/README.md)、[技术方案](675-relationship-sync-plan.md)和[测试用例](675-relationship-sync-tests.md)。测试均使用合成资料和隔离目录。

## 产品行为

- 普通或展开图谱都能点击「同步关系」。有缺名记录时先询问，提示消耗 Token。用户可以取消，或使用聊天输入框同款模型菜单选择本次模型和思考强度。两处共用模型目录、排序和菜单渲染逻辑，同步不改变聊天选择和默认设置。确认前不会调用生成接口。无有效配置时禁用开始，执行中授权失效则停止。
- 确认后按每批最多四人核对，先处理图谱中的双方记录，再检查作品中尚未连线的人物。搜索、分页不缩小范围。依据包括双方记录、已保存的人物资料和本作的相关正文片段。无证据时不新增连线。未建档对象可以根据本方介绍补名，不创建人物档案。
- 「查看变更」展示方向、修改前后、依据位置和失败原因。支持逐条和整批撤销、恢复。仅名称变化保存在本机。新增记录和介绍修改沿用角色面板的「修改」→「发送」暂存流程。手工编辑、保存或版本变化后阻止用旧快照覆盖新资料。
- 资料匹配采用保守规则。已建档人物资料每方最多三处，正文优先取较新章节中最多五句明确关联双方的证据。姓名重叠、重名、跨句指代、仅有别名或仅仅同场出现，可能无法识别。名称最长六字，每方五十条关系及每次暂存四十个对象的原有限制不变。作者应结合出处核对 AI 结果。

## 实机验证

在独立 Electron 进程使用本机 Ollama 的 qwen2.5:0.5b。只开放测试所需的临时回环端口，验证后停止服务并清理隔离目录。未连接用户作品库或远程模型。

| 操作 | 实际结果 |
|---|---|
| 打开、取消、展开后重开 | [询问框](675-relationship-sync-evidence/confirm.png)显示缺名数及 Token 提醒。取消后没有发出请求。[菜单](675-relationship-sync-evidence/picker.png)显示真实测试配置与管理入口，全局默认模型仍为空。 |
| 两批各四人 | [同步中](675-relationship-sync-evidence/syncing.png)仅当前批四人的标签显示旋转动效，批次切换后上一批恢复。[结果图](675-relationship-sync-evidence/expanded.png)展示完整姓名，补出「同班同学」「同事」，保留六个「旧邻」。 |
| 检查与离线重开 | [变更清单](675-relationship-sync-evidence/changes.png)可逐项撤销和恢复。移除模型后[离线重开](675-relationship-sync-evidence/reopened.png)，姓名及两条新标签仍可见，原始介绍均未改写。 |
| 名称齐全时手动同步 | [核对十一人](675-relationship-sync-evidence/discovery.png)，「林晚 → 沈青」由「对手」更新为「盟友」，新增「谢安 → 林晚」的「师父」。两条方向、介绍及整批撤销与恢复均断言通过。该场景在 Electron 内最终撤销，提交和持久化另用实库验证。 |

初测小模型能补名，复合回复中的方向、段号和逐字引文未通过校验。对只有一个明确事实且没有歧义的原生模型请求，改为让模型提取称谓，程序据原句核对完整称谓、方向和来源。复杂资料仍使用完整结构化核对。仅此类原生关系任务设置采样温度为零。修正后在 Electron 重复通过上述两组场景。未验证其他供应商的真实生成质量、Windows 或分发安装包。

## 专项回归

- 74/74 单元和集成测试通过。包含模型选择、授权、传输、跨作品边界、关系提取和原生响应校验。角色辅助集成使用模拟供应商。保存测试用固定提案，经正式暂存、提交服务、关闭并重开 PGlite，核对改名、配对、新连线、原有简介和职业。标签通过 JSON 序列化复读。
- 47/47 Chromium 测试通过。挂载正式 React 组件，使用受控模型目录及响应，比较聊天和同步的模型列表、思考强度、管理入口，并验证窄窗、低动态偏好、编辑冲突、撤销恢复、无连线和错误场景。
- 桌面构建、Next.js 生产静态构建及 TypeScript 检查通过。
- 独立审核覆盖方案、用例和实现。通过失败用例复现并修正等待中前序记录删除导致的错位、其他人物撤销连带清除已补名称、单人满额影响整批、师徒称谓与介绍反向和亲属身份冲突。
- 复查实机截图发现两字标签在切换同步状态后会裁掉图标。布局已为进度图标、三字状态和箭头同时预留宽度。320、708、1600 像素宽的布局回归及 Electron 图标边界断言均通过，重新构建后复跑 47 项浏览器用例也全部通过。

## 全仓回归

全量单元与集成在开发过程中执行，Node 报告 6,491 项，6,470 项通过，21 项失败，包含按文件计的中止项。最终构建的关系同步改动以上述专项末轮为准。

有 5 个失败项涉及本机回环、原生签名和主目录临时目录权限。在沙箱外复跑对应测试文件，本机模型 9 项、图片资源 12 项、macOS 发布 18 项、作品入口 27 项全部通过。

其余 8 个文件单独复跑 65 项，49 项通过，16 项仍失败。以下问题与[673 验收](673-relationship-labels-verification.md)和[角色面板验收](667-character-panel-verification.md)记录一致。没有修改这些模块或用例，全仓未全部通过。

| 范围 | 数量 | 复跑观察 |
|---|---:|---|
| RA-07、SI-01、491-G2 | 3 | 世界观目录提取结果与导入提示词快照存在差异。 |
| OPT-P01/P02、OPT-P03 及回归 | 4 | 打包夹具的目录或运行时清单不完整。 |
| RPM-12 | 1 | 原生提示框来源清单与预期不一致。 |
| M71-02、M71-10 | 2 | 主进程夹具缺少 `testFailureHooks`、`createLoadRecovery`。 |
| WCO-F03、W71-01 至 03、RL100-08 和 09 | 6 | 维护及迁移窗口夹具收到未定义的路径。 |

## 复跑命令

实机脚本需要已经运行的本机 Ollama 和已安装的 qwen2.5:0.5b。默认端口为 11434，可传入 `--endpoint=http://127.0.0.1:端口/v1`。使用 `--discovery` 还会验证既有关系更新和新连线。

```sh
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=1 tests/unit/character-*.test.ts tests/unit/relationship-*.test.ts tests/integration/character-{relations,writing}.test.ts tests/unit/model-defaults-review.test.ts tests/unit/chat-model-selection.test.ts tests/unit/ollama-transport.test.ts tests/integration/local-model-generation.test.ts
node --import tsx --test --test-concurrency=1 tests/browser/character*.test.ts tests/browser/arc-stage-chapter-picker.test.ts tests/browser/relationship-*.test.ts
node scripts/build-desktop.mjs
env NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next build
node node_modules/typescript/bin/tsc --noEmit
node scripts/verify-relationship-labels.mjs --discovery
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=4 --test-timeout=120000 tests/unit/*.test.ts tests/integration/*.test.ts
```
