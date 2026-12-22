# 667　角色面板 v15 验收记录

2026-12-21，macOS arm64。依据[已批准交互稿](../design/character-panel/README.md)、[调研](667-character-panel-research.md)、[方案](667-character-panel-plan.md)和[用例](667-character-panel-tests.md)。角色专项 22 项单元和集成测试、18 项浏览器测试全部通过。桌面构建、前端生产构建和本机 Electron 验证通过。仓库全量单元与集成回归仍有其他模块的失败和超时，详见下文。

## 实机界面

以下截图由[隔离验收脚本](../scripts/verify-character-panel.mjs)在正式工作台中截取。使用临时作者和虚构作品，通过本机应用接口创建中心人物及 64 位相关人物。未提供图片的测试人物使用姓名占位。

| 场景 | 观察结果 |
| --- | --- |
| [长简介与人物描述](667-character-panel-evidence/profile.png) | 展开后保留段落。工具栏避开正文首行，人物描述与上方文字对齐，可见标题、强调、引用、表格。头像预览可点外关闭。 |
| [弧线](667-character-panel-evidence/arc.png) | 同一页展开两张阶段卡，保留首次出场、章节与阶段变化入口。 |
| [窄栏全景](667-character-panel-evidence/overview.png) · [展开画布](667-character-panel-evidence/expanded.png) | 默认显示图谱。64 个外围人物、64 组连线和 64 个标签均存在。窄栏会缩小全景，可展开画布、缩放、复位或分组细看。 |
| [宣纸分组](667-character-panel-evidence/group.png) · [玄墨分组](667-character-panel-evidence/ink.png) | 通过设置切换主题。方向用淡色和标签内箭头表示。连线没有箭头。 |
| [异名双向](667-character-panel-evidence/dual.png) · [同名双向](667-character-panel-evidence/same.png) | 从单向切到双向，分别录入两个名称与介绍。改成同名时合并为一个标签，再改回异名时恢复两行。两份介绍均保留。 |
| [图谱上的师徒关系](667-character-panel-evidence/paired.png) · [对应列表](667-character-panel-evidence/list.png) | 暂存双方修改，点击「师父」标签进入详情并定位列表，标签顺序一致。撤销后重启，确认之前单独改的本机名称还在，数据库中的原介绍和条数均未改变。 |

## 专项验证与审查

- 方案和测试先行独立审核。交叉检查表单、弧线、图谱与关系暂存后，补上了异常草稿、裁剪比例、重名阶段标识、折叠错误定位、外部变更、方向和对象切换时的草稿保护。实机复查后调整窄栏工具栏与字数位置。
- 单元测试 21 项。覆盖 Markdown 草稿解析与字段上限、阶段资料、图谱布局与分页、同名反查、方向切换、重复记录、双方上限、待提交批次与名称恢复。图谱布局检查包括 320×400、708×583、1600×800 三种尺寸，每种覆盖 1 到 64 人的十组人数。
- [数据库集成测试](../tests/integration/character-relations.test.ts) 1 项。临时 PGlite 作品通过既有暂存校验和提交服务写入，两次关闭和重开。先检查双方记录与此前修改，再制造一方版本冲突，逐侧核对实际正文与配对名称。绕过聊天传输，未向模型发消息。
- Chromium 18 项。使用真实 React 面板和公用编辑器，测试数据、网络响应和桌面桥接为隔离夹具。包含资料 6 项、弧线 5 项、章节选择 2 项、关系 5 项。检查中文编辑、自适应高度、撤销、模式切换、长表格、内层围栏、只读、外链和脚本不执行、图片裁剪与跳转、悬停移入、逐层点外取消、拖动缩放、反向记录切到双向、单侧删除与恢复。列表原位输入 501 字保留原文并提示，修正为 500 字后正常暂存。
- 生产构建包含 TypeScript 和静态导出。实机脚本从 `shakeink://app/` 启动，校验临时数据根目录，使用真实桌面界面与设置，重启后检查本地显示设置及数据库内容，未捕获页面异常。未执行 Windows、Linux、安装包签名发布、真实模型生成或整书导入。

### 复跑命令

在桌面仓库根目录使用 Node.js 24，浏览器与 Electron 需要本机图形环境。

```sh
node --disable-wasm-trap-handler --import tsx --test --test-concurrency=1 tests/unit/character-*.test.ts tests/integration/character-relations.test.ts
node --import tsx --test --test-concurrency=1 tests/browser/character*.test.ts tests/browser/arc-stage-chapter-picker.test.ts
node scripts/build-desktop.mjs
env NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next build
node scripts/verify-character-panel.mjs
```

## 数据与兼容范围

角色结构、生成提示、导入逻辑和数据库没有因本次 UI 变更而修改。介绍属于各自角色，继续按原有暂存与提交规则写入，每方每条上限 500 字。双方版本独立检查，提交可能部分成功。未建档对象只能记录本方发出的关系。

现有关系结构没有独立名称和配对字段。名称及配对按账户、作品、记录人和记录特征保存在本机。每个名称最多 6 字。纯改名本机生效，和介绍一起修改时跟随暂存结果。清除本地设置、换设备或外部改写关系后可能需要重新命名。名称和配对不随作品导出，不向正文中添加隐藏标记。

## 全量回归与对照

执行 `node --import tsx --test --test-concurrency=4 tests/unit/*.test.ts tests/integration/*.test.ts`。Node 共报告 6,373 项，6,346 项通过、27 项失败。统计含按文件报告的中止项。新增及后续修正的角色用例以上述专项末轮为准。

1. 其中 6 个失败项单独复跑通过。旧版兼容测试关闭 Wasm 陷阱处理器后 14 项通过。允许本机回环、原生签名检查或用户目录临时文件后，本地模型 9 项、图片资源 12 项、macOS 发布 18 项、文件选择探测 27 项均通过。
2. 另有 20 项稳定失败。在独立临时副本中保留工作区其他逻辑，将 `src/components/content`、`src/app/globals.css` 和 `src/components/ui/dialog.tsx` 换回 `08fff07` 的版本。复跑涉及的 9 个测试文件，69 项中 49 项通过，其余 20 项的失败名称与改版后完全一致。未更改这些测试或业务实现。
3. 作品锁测试 `work-lease-main-review.test.ts` 在 WL90-M01 后停滞，全量运行和限时复跑均停止了对应测试子进程。上述旧面板副本也在首项后停滞。按用例独立复跑，M01 和 M06 通过，M02 至 M05 分别超过 8 秒，未判定通过。

| 稳定失败的范围 | 数量 | 观察到的差异 |
| --- | ---: | --- |
| RA-07、SI-01、491-G2 | 3 | 世界观目录的设定提取结果与两处提示词快照不符。 |
| OPT-P01/P02、OPT-P03 及其回归 | 4 | 临时打包夹具缺少 desktop 路径或运行时清单不完整。 |
| RPM-12 | 1 | 原生窗口提示框清单多出 window-load-wiring.ts。 |
| M71-02、M71-10 | 2 | 主进程片段夹具缺少 testFailureHooks 或 createLoadRecovery。 |
| WCO-F03、W71、RL100、SR-U 系列 | 10 | 维护、迁移、恢复窗口夹具传入的诊断路径为 undefined。 |
