# 677　人物关系保存与发送验收

2026-12-22，macOS arm64、Node.js 24。依据[批准稿](../design/relationship-save-flow/README.md)、[方案](677-relationship-save-plan.md)及[用例](677-relationship-save-tests.md)。方案、测试用例、实现及断流恢复经过独立审核。使用临时桌面数据目录及合成人物，未对日常作品或账户进行写入。

## 在桌面端验证的操作

| 操作 | 结果 |
| --- | --- |
| [首次缺名](677-relationship-save-evidence/confirm.png) · [选择模型](677-relationship-save-evidence/picker.png) · [同步中](677-relationship-save-evidence/syncing.png) | 本机 Ollama 的 qwen2.5:0.5b 实测补名。确认前无需模型调用，点击暂不同步后[关窗重开](677-relationship-save-evidence/declined-reopen.png)不重复询问，可从图内主动同步。 |
| [无变化](677-relationship-save-evidence/unchanged.png) · [已命名关系的介绍变化](677-relationship-save-evidence/changed.png) | 无变化直接进入图谱。人物已有「对手」标签，改动双方关系介绍后再进入，提示核对相关人物。 |
| [同步完成](677-relationship-save-evidence/saved.png) · [重启后](677-relationship-save-evidence/saved-reopen.png) | 核对 11 位人物，把原有关系更新为「盟友」，新发现「师父」连线，直接写入对应角色。图中显示已同步并保存 2 处，没有新增顶部修改栏。[查看变更](677-relationship-save-evidence/changes.png)、单项及全部撤销恢复、重新读取角色及移除模型后离线重开均检查。 |
| [只改名称](677-relationship-save-evidence/ollama-manual.png) · [点击修改](677-relationship-save-evidence/ollama-ready.png) · [发送](677-relationship-save-evidence/ollama-sending.png) | 展开画布，把「旧友」改为「青梅竹马」，出现顶部待发送栏。点击「修改」恢复工作台，进入当前作品对话。这时数据库未变。无需另输文字，点「发送」只发一次，载荷包含新名称。 |
| [AI 完成](677-relationship-save-evidence/ollama-sent.png) · [重启](677-relationship-save-evidence/ollama-manual-reopen.png) | 实际工具依次为 `analyzeStagedImpact` 和 `commitStagedChanges`。核对角色版本只增加一次、介绍未改、没有额外世界或创作进度变更。图谱保持打开，已提交的修改栏和对话输入框气泡清除。重新打开仍显示新名称。 |
| [受控回复](677-relationship-save-evidence/fixture-sent.png) · [重启](677-relationship-save-evidence/fixture-manual-reopen.png) | 另用本机回环服务给出固定的工具选择，通过真实 Electron、聊天处理器、提交工具和临时数据库验证确定性的发送路径。此组模型输出为模拟。 |
| [收到回执即强制关窗](677-relationship-save-evidence/fixture-interrupted-reopen.png) | 用受控回复测试。让待发修改先进入恢复日志，提交后在修改栏消失时立即销毁窗口。重启后没有残留气泡或同步弹窗，新关系名称仍在，版本只增加一次。应用仍可显示其他待核对草稿的通用恢复通知。 |
| [涉及五章的提示](677-relationship-save-evidence/risk-continue-question.png) · [取消](677-relationship-save-evidence/risk-cancel-retained.png) · [继续](677-relationship-save-evidence/risk-continue-sent.png) | 在隔离作品预置 5 章合成引用。本机模型分析后先等待确认，取消保留修改且角色版本不变。明确继续才会重新分析、提交一次，重启后[核对结果](677-relationship-save-evidence/risk-continue-manual-reopen.png)。 |

## 修复过程

- 旧行为下首组 5 项浏览器回归全部失败，涉及同步后仍有暂存、重复询问、纯改名、部分失败和版本冲突。将同步与手工编辑分开，按每批版本和作品归属校验，事务保存关系并写角色历史。名称及配对沿用现有本地设置。同步跳过手动修改，更新无冲突记录，失败可以单独重试。
- 询问记录按账户、作品及当前角色隔离，只存双方关系内容摘要。首次遇到缺名可提示，已命名且没有历史对照时建立基线。改动头像、切换页签、相同资料重开、暂不同步或已完成不会反复询问。清除本机设置后会重新建立基线。
- [早期面板重置](677-relationship-save-evidence/fixture-red-tab.png)及[小模型误触发创作](677-relationship-save-evidence/ollama-red-unrelated.png)均在隔离库复现。关系提交限制工具和执行顺序，避免同一请求触发无关创作。高影响修改需确认原批次。已提交和待确认的内容分别处理，级联候选不自动执行。AI 按序执行影响分析和提交。完成后直接按工具回执生成中文结果，避免小模型在汇报中误读状态，省去一次模型调用。若重启时原风险确认批次已无法核对，需要取消原问题后重新提交。
- 补测提交与断流。仅匹配已提交的版本、目标及原始修改，部分回执只清除成功项。晚到回执可以确认纯改名，未确认的一方仍可重试。快速强制关窗曾恢复过期暂存，原因是默认恢复日志延迟 800 毫秒写入。收到回执移除草稿后立即请求更新恢复日志，保留其他编辑器的待处理内容。
- 若强制结束进程发生在恢复日志更新前，重启还可能[恢复旧气泡](677-relationship-save-evidence/manual-red-reopen.png)。按账户保存最近 256 个已提交变更的摘要，包含作品、目标、版本、时间、请求内容与具体差异。恢复时只排除摘要一致的修改，重新计算部分提交后的条目和数量。读取本地设置失败时优先保留草稿。

## 回归范围

- TypeScript 类型检查、桌面构建和 Next.js 静态生产构建通过。人物关系、聊天生命周期、草稿恢复与保存协调专项单元及集成 133/133 通过。
- Chromium 运行实际 React 组件，部分用例使用受控接口和流式回复。开发期间首次扩展回归 169/175，5 项模型菜单夹具缺少新增状态，1 项风险问答还未完成。修正后重跑关系图谱、发送、模型菜单和工作台专项 51/51 通过，包含新增的混合气泡用例。角色页、姓名、动效、抽屉、页签与工作台布局另有 125/125 通过。两组共 176 项。
- 加入旧日志核对后再次运行 51 项时，跨作品用例的测试页面在模块就绪前调用了挂载函数。改为等待模块显式就绪后，发送组 8/8 复跑通过，包括跨作品用例。未改变有关作品、请求数或保留草稿的断言。
- 在实际 macOS Electron 中验证。没有运行 Windows 实机、发布安装包或外部付费模型。未修改上游 Web 项目。

### 全仓单元及集成

开发期间并行执行 6,501 项，6,477 项通过，24 项失败，含按文件统计的失败。失败项分组复测，剩余 16 项与[676 验收记录](676-relationship-canvas-verification.md)一致。未将复跑结果折算为全仓一次通过。

| 复跑组 | 结果 |
| --- | --- |
| 本机模型、图片资源、原生签名、作品入口、字体取消、聊天生命周期 | 79/79 通过。前四组受沙箱限制，字体取消首轮超时。聊天生命周期的旧请求缺少动作时跳过关系动作解析，修正后单独与专项复跑通过。 |
| ROOT11-07 | 并行时数据库恢复超时，原阈值单独复跑通过。 |
| 其余 8 个文件 | 49/65 通过。失败项为导入快照 3 项、打包资源 4 项、原生提示框清单 1 项、主进程及迁移窗口测试夹具 8 项。 |

## 复跑

Electron 脚本使用新的隔离目录。除 `--fixture-chat` 外需要本机已有 Ollama 与 qwen2.5:0.5b。下列示例使用默认端口，可用 `--endpoint=http://127.0.0.1:端口/v1` 指定其他回环端口。浏览器、原生签名及本地回环测试需要相应的系统权限。

```sh
node scripts/build-desktop.mjs
env NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next build
node node_modules/typescript/bin/tsc --noEmit
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=1 tests/unit/conversation-chat-lifecycle.test.ts tests/unit/relationship-*.test.ts tests/unit/character-*.test.ts tests/integration/character-{relations,writing}.test.ts tests/integration/relationship-commit.test.ts tests/unit/desktop-draft*.test.ts tests/unit/*save-coordinator*.test.ts
node --import tsx --test --test-concurrency=1 tests/browser/relationship-*.test.ts tests/browser/character-relations.test.ts
node --import tsx --test --test-concurrency=1 tests/browser/relationship-manual-send.test.ts
node --import tsx --test --test-concurrency=2 tests/browser/character-{arc,graph-interaction,graph-names,profile}.test.ts tests/browser/arc-stage-chapter-picker.test.ts tests/browser/content-{drawer,tabs}*.test.ts tests/browser/sidebar-drawer*.test.ts tests/browser/desktop-modal-commands-review.test.ts tests/browser/workspace-surfaces.test.ts
node scripts/verify-relationship-labels.mjs --save-flow
node scripts/verify-relationship-labels.mjs --manual
node scripts/verify-relationship-labels.mjs --manual --fixture-chat
node scripts/verify-relationship-labels.mjs --manual --fixture-chat --interrupt-after-commit
node scripts/verify-relationship-labels.mjs --manual --risk=cancel
node scripts/verify-relationship-labels.mjs --manual --risk=continue
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=4 --test-timeout=120000 tests/unit/*.test.ts tests/integration/*.test.ts
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=1 tests/integration/custom-local-text-model.test.ts tests/unit/image-resource.test.ts tests/unit/macos-release.test.ts tests/unit/work-entry-probe.test.ts tests/integration/reader-font-store.test.ts tests/unit/conversation-chat-lifecycle.test.ts
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=1 --test-name-pattern=ROOT11-07 tests/integration/root-startup.test.ts
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=1 tests/unit/{novel-import-roster-ai,novel-import-scene,novel-import-wizard-prompt,release-optimization,renderer-prompts,root-maintenance-main-review,root-maintenance-window-review,root-relocation-navigation-100-review}.test.ts
```
