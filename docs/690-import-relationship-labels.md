# 690　导入作品保留人物关系名称

## 技术方案

1. 主角、配角、汇总和重试采用同一关系说明。关系项的 relation 是记录方相对目标的中文短名，1 至 6 字，缺少依据时留空。旧格式允许缺省。主角分段保留原有笔记格式，在人物笔记中保留称谓和方向。不增加模型请求。
2. 严格校验、草稿和合并保留名称。不以角色姓名、占位词或编造关系填空。不同的有效名称沿用冲突处理。保留介绍、引用和原始证据。
3. 发布时分离名称和业务字段，按清洗后的说明、正式角色 ID 与同序重复次数生成既有标签键，在同一事务写入角色 extra 中的初始标签表。图谱、列表、编辑框和同步检测读取同一来源。手工或同步保存的名称优先，包含主动清空。
4. 旧导入没有初始标签表时，仅从明确的关系介绍中提取可确定的名称，保留有效的 Markdown 短名。此兼容读取不改书稿、不自动调用模型。未导入角色不变。

独立方案审核要求保留分段契约、已有 extra 与全部记录的顺序。遇到否定、转述、方向不明、第三人或依据不足时不推断。

## 验收用例

- 主角分段与汇总、普通角色、重试内容一致。实跑构造的结构化回复，覆盖唯一姓名绑定与别名不误绑、旧格式、缺名、不合法字段及名称、短名方向、分段压缩和冲突。
- 临时数据库发布后重开，核对 ID 替换、说明清洗、双向异名、自由目标、重复项、无名项、原始资料、手动编辑及重放。图谱和缺名统计应一致。
- 已导入作品的旧条目，覆盖直接陈述、否定与歧义、手动清空、Markdown 显名及非导入角色隔离。真实 Electron 临时作品验证展示和未授权零调用。

## 原因与修复

原有导入提示只要求目标、介绍和可选角色引用。校验和合并会拒绝独立的名称字段。关系图依赖本地名称记录或介绍开头的 Markdown 短名，缺名就显示“本方记录”与“对方记录”。

发布阶段按记录方将名称保存到 `extra.importRelationshipLabels`，沿用图谱的关系键。关系正文、人物引用、其他导入元数据和原始证据分别保留。旧条目未提供该字段时仍能读取。生成时如果仅称谓为占位词、姓名、空值或超长文本，清空称谓，保留介绍和引用。未知字段和错误结构仍须通过原有校验。独立审查发现的显式空值丢失和占位词漏判均先复现再修复，补充校验后复核通过。

## 验证范围

- 角色导入、关系和发布专项 342/342 通过。另加同规模样本后，发布专项 2/2 通过，含一次重跑。使用 93 位合成人物写入临时数据库，主角有 92 位相关人物。移除初始名称表的内存对照缺少 111 个名称。真实发布数据的 92 条入向“学生”和 19 条出向“老师”全部可读，缺名 0，未跳过人员。样本预先提供关系名，用来检验保存、图谱分组和跨页统计。
- Chromium 角色与关系相关用例 84/84 通过，修正空名和占位词后复跑其中 38 项全部通过。Next 生产构建、桌面构建和类型检查通过。
- macOS Electron 使用临时目录从构造的导入产物开始，调用实际发布服务。首开学生角色时，师徒双向称谓正确，仅与旅人擦肩而过的记录缺名。重启隔离实例后从老师一侧查看，图谱、列表和缺名统计一致。两次模型目录均为空，模型请求为零。未操作用户作品或运行付费模型，未测真实小说的关系提取准确率。
- 导入 AI、修订、发布及向导扩展回归 157/158 通过。NI-A11 先断言新增的关系提示存在，再还原该段对照旧版提示，原始快照和数据校验保留。唯一失败是 [687 已记录](687-protagonist-import.md)的 491-G2 世界观清单提示词快照。角色与场景清单的原始断言均通过，世界观提示和预期未改动。按导入作品实施边界仅执行专项与相关回归。

## 复测命令

```sh
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=2 --test-timeout=180000 tests/unit/novel-import-{character-*,protagonist-*,merge-reconcile,semantic*,entity-first-pass,entity-retry-hints,result-quality,resilience-references}.test.ts tests/unit/{character*,relationship*}.test.ts tests/integration/{novel-import-semantic-publish,novel-import-result-quality-publish,novel-import-wizard-publish,character*,relationship*}.test.ts
node --disable-wasm-trap-handler --import tsx --test --test-name-pattern=690 tests/unit/novel-import-{merge-reconcile,protagonist-recovery,character-recovery}.test.ts tests/integration/novel-import-semantic-publish.test.ts
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=4 --test-timeout=180000 tests/unit/novel-import-{ai,fact-edit,fact-protocol,fact-review,verify-review,verify-session,wizard-prompt}.test.ts tests/integration/novel-import-{publish,verify-publish}.test.ts
node --import tsx --test --test-concurrency=2 --test-timeout=180000 --test-force-exit tests/browser/{character-*,relationship-*,novel-import-semantic-native}.test.ts
node --import tsx --test --test-concurrency=1 --test-timeout=180000 --test-force-exit tests/browser/{character-relations,relationship-labels}.test.ts
node node_modules/typescript/bin/tsc --noEmit
node scripts/build-desktop.mjs
env NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next build
node scripts/verify-character-panel.mjs --import-labels --temporary-evidence
```
