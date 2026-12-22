# 668　角色简介与人物描述验收记录

2026-12-21，macOS arm64。依据[方案](668-character-writing-plan.md)与[用例](668-character-writing-tests.md)。创作和导入共用简介、描述长度及 Markdown 解析规则。只为新生成的字段应用这些规则，手工编辑、旧作品和占位角色保持原状。

## 生成规则

- 角色简介用一句话概括身份、处境和目标，建议 30–60 字，最多 80 个 Unicode 码点。导入遇到长文时优先取完整句或分句，原文留在导入记录。
- 人物描述重点写人物的言行、动机、选择、代价、关系及变化，材料充足时建议 600–1200 字，含格式最多 2000 个 UTF-16 单元。创作工具校验至少两个有内容的分节、至少 120 个正文文字或数字、加粗及列表、表格或引用中的一种。只校验更新时提交的字段。
- 导入保留已有描述。原文证据少时按已有资料补充习惯、愿望、关系等，缺少其他补充时可使用原有的时间背景。材料不足时允许简短描述，避免虚构事例和对白。原件、证据和作者确认值独立保留。分段草稿保留到合并完成再整理，人物描述的复核容量与编辑器一致。

## 创作实测

[创作脚本](../scripts/verify-character-creation.mjs)使用隔离的本机 Electron 作品和已配置的 DeepSeek 文本模型。发送三份虚构创作简报，不在简报内指定 Markdown 或答案。三人均通过聊天工具写入，关闭应用再启动，逐人核对 ID、简介和描述。长度按 Unicode 码点统计，人物描述含 Markdown 标记。

| 角色 | 简介 | 描述 | 标题 | 加粗 | 列表 | 表格 | 引用 | 重开一致 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 主角 | 45 | 807 | 4 | 6 | 2 | 1 | 1 | 是 |
| 配角 | 50 | 951 | 3 | 6 | 1 | 1 | 1 | 是 |
| 反派 | 52 | 880 | 4 | 6 | 1 | 1 | 1 | 是 |

主角的首次工具输入未通过校验，纠正后成功。实际走的是直接创建和更新工具。剧作家新建、同名重写、辅助草稿纠正和局部更新另用[脚本化模型响应与真实本地数据库](../tests/integration/character-writing.test.ts)验证。未把这些用例计作真实模型调用。

## 第一卷导入实测

按作者授权，使用指定 TXT 中第一部起至第二部前的 213 章。原文件按 GB18030 解码，第一部共 741,482 个 UTF-16 单元。使用 [Electron 整卷脚本](../scripts/verify-import-volume.ts)的 `--character-ai` 模式，隔离作品库，只选正文和角色，关闭图片。仅执行一次整卷联网提取与复核，按服务实际用量计费。临时书稿和角色复测副本已清理。

- 角色清单和复核覆盖 760 个文本单元。两条无法定位的候选未进入正式清单。最终选中 150 人，其中主角 1 人、配角 133 人、反派 16 人。首次完成 117 人，分别重试 1、2、3 次后完成 25、5、3 人。全部完成，无跳过。707 条证据均能逐字定位。
- 一致性检查发现 3 项冲突，年龄冲突自动解决。两人的外貌和人物描述各有 1 项未决冲突，向导 8 项检查通过 7 项。为验证保存，使用向导的保留导入结果选项，仅写入隔离库。两处待核实信息仍有不确定性，格式通过不代表事实冲突已经消除。
- 关闭并重开后 213 章逐章相符。已选清单、任务、审核稿、保存版本及实际角色表逐项匹配 150 人，无丢失、重复或孤立记录。

### 整卷模型结果与最后一轮离线复测

表中长度依次列出最短值、中位数和最长值。偶数样本取中间两值平均。格式列按满足条件的人数统计。组合格式要求有分节标题、加粗，且有列表、表格或引用中的至少一种。

| 阶段 | 简介长度 | 描述长度 | 单行纯文本简介 | 标题 | 加粗 | 列表 | 表格 | 引用 | 组合格式 |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 联网导入并重开 | 32 / 51 / 76 | 172 / 895 / 1907 | 150 | 150 | 126 | 129 | 5 | 13 | 110 |
| 最终规则离线复测 | 32 / 51 / 76 | 245 / 943.5 / 1992 | 150 | 150 | 150 | 148 | 5 | 13 | 150 |

联网实测后，针对 40 人的描述补充已有事实。用与编辑器一致的 Markdown 解析器处理中文标点旁未生效的强调。复测使用同一次提取的全部 150 份角色资料，逐人执行最终整理、语义校验、清理知识标记及再次整理。简介不变，原描述完整保留，重复处理结果一致。取两个字段写入新隔离库并重开，150 份全部相符。[存储检查](../scripts/verify-import-volume-storage.ts)使用应用渲染器计数，已补上组合格式检查和偶数样本中位数测试。此次离线复测未重新运行模型、整卷向导和冲突复核。

## 自动化和审核

方案、测试用例和代码均经独立审核。先验证用例能够发现旧行为，再实施规则。按复审意见修正局部更新、长材料、空标题、同一资料重复添加侧写、复核后的字段稳定性和原文保存边界。最终复审通过。

- 角色、导入、发布与记录核验专项 397/397 通过。之后补充整卷格式统计的独立用例，该文件重跑 5/5 通过，其中 4 项与前述专项重叠。
- 隔离 Chromium 18/18 通过，包括真实 React 角色面板、Markdown 编辑器、章节选择、弧线和关系。使用测试夹具。桌面构建、TypeScript 检查和 Next.js 静态生产构建均通过。
- 全量单元与集成在修改过程中启动，Node 报告 6394 项，6355 项通过、39 项失败，包含父子用例及按文件报告的中止项。13 项角色、提示与历史导入夹具相关失败在后续专项重跑通过。另 5 项涉及本机回环、签名和用户目录权限，相关文件在本机重跑 46/46 和 27/27 通过。
- 其余 20 项单独重跑仍失败。涉及世界资料与提示指纹 3 项、打包依赖夹具 4 项、原生提示框 1 项、维护及恢复窗口 12 项。作品锁测试文件 `work-lease-main-review.test.ts` 在 WL90-M01 后超过 120 秒，停止该测试子进程。独立复跑 M01、M06 均通过，M02 至 M05 未判定通过。上述其他模块问题在[上一轮验收](667-character-panel-verification.md)已有记录。没有修改这些用例或将全仓标为通过。

### 本地复跑

以下命令使用 Node.js 24，不发起付费整卷导入。实机模型脚本另需明确授权、已配置的模型、隔离目录和桌面图形环境。

```sh
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=3 tests/unit/novel-import-character*.test.ts tests/unit/novel-import-{ai,classification,world-live-audit,item-profile,resilience-generation,verify-session,conflict-choices,volume-audit,volume-entities,wizard-session}.test.ts tests/unit/character-*.test.ts tests/integration/character-*.test.ts tests/integration/novel-import-{semantic,verify,result-quality,wizard}-publish.test.ts tests/unit/lotm-import-audit.test.ts
node --import tsx --test --test-concurrency=1 tests/browser/character*.test.ts tests/browser/arc-stage-chapter-picker.test.ts
node --disable-wasm-trap-handler scripts/build-desktop.mjs
node node_modules/typescript/bin/tsc --noEmit
env NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next build
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=3 --test-timeout=120000 tests/unit/*.test.ts tests/integration/*.test.ts
```
