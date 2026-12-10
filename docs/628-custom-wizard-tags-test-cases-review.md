# 628 · 创作向导自定义标签 测试用例审核

日期：2026-12-10。审核对象：`docs/628-custom-wizard-tags-test-cases.md` 第 1 版。审核方式：独立子代理只读核对（通读用例、方案第 2 版、方案审核记录、调研与批准段，逐行对照源码与既有测试夹具）。

## 总体结论

**需修改后执行**：分层与「不把已知限制写成通过项」的处理正确，但有 12 项必须修改——3 个方案新增架构件零覆盖、1 条批准需求无覆盖、5 处照文档写会跑不通或空转、1 处判据依赖真实模型不可判定。已全部并入第 2 版。

## 必须修改项与处理

| # | 问题 | 第 2 版处理 |
| --- | --- | --- |
| 1 | `creation-tags` store 零覆盖（乐观更新 / 回滚 / pending / bootstrap 同步 / `bootstrap==null` 守卫 / 在途可见） | 新增 §4 CT-STORE-01..06 |
| 2 | `save-creation-tags` 通道零覆盖（渲染层失败不写全局 error；主进程只合并、非法拒写、revision 冲突） | 新增 §4 CT-IPC-01..04 |
| 3 | ChatPanel → `positionForCreation(known)` 链路无用例 | CT-POS-01 覆盖两个入口；CTE-05 改为读 `authorPosition` |
| 4 | 浏览器夹具的 bootstrap 判据写成 `window.desktop.bootstrap()` | §0 改为 `useDesktopStore.getState().bootstrap`，并写明两种用例的 seed 方式 |
| 5 | 缺 `window.fetch` 桩，多条浏览器用例会跑不成 | §0 夹具要求第 1 条 |
| 6 | CTE-06 未给出真实写入失败触发方式 | §6 写明 `chmod 500` 与「`state.json` 换成同名目录」两种真实磁盘失败，并禁止 IPC 替身 |
| 7 | CTE-05 依赖真实模型的 system prompt，不可判定 | 改为建书后读 `GET /api/novels/<id>/theme` 的 `authorPosition`，并写明需复制模型状态 |
| 8 | CTE 层缺前置条件 | §6 补 `npm run build`、隔离根准备、判据与 `notExecuted` 约定 |
| 9 | 多条预期不可判定或会空转 | CT-SET-05 改用真实 `stateSchema` + `VersionedStore`；CT-CFG-04 指明读取点；CT-FLT-05 钉具体值；CT-POS-01 指明函数并断言 `genre`；CT-POS-02 / CT-FLT-09 改为具体断言 |
| 10 | 内置题材下添加自定义子类无用例（批准需求 ④） | 新增 CT-14 与 CTB-17 |
| 11 | 缺回归组 | 新增 CT-REG-01..04（仓库内无现成的筛选联动回归套件，需自建） |
| 12 | [+] 与自定义标签的视觉断言缺失（批准配置 ①②） | 新增 CTB-15、CTB-16 |

## 建议补充项与处理

| # | 建议 | 第 2 版处理 |
| --- | --- | --- |
| 1 | CTE-06 的关窗/导出可观察判据 | §6 CTE-06 写明「窗口真正关闭」「替换 `showSaveDialog` 后导出成功且不含该分组」 |
| 2 | CT-CFG-01 用非空样本并断言键不存在 | 已改 |
| 3 | CTB-08/09 关闭通道与 CTB-10 几何口径 | CTB-08 写明按 `Escape`、点击浮框内部不关闭；CTB-09 写明点浮框外与背板；CTB-10 改为 boundingBox 数值比较 |
| 4 | CTB-11/12 断言口径 | CTB-11 断言 action 类型与 schema；CTB-12 断言全局 error 为 null、`flushDesktopSettings` resolve、无 pageerror，并标明失败由桩产生 |
| 5 | 三层运行命令 | §0 表格补齐 |
| 6 | 浮框内 100 上限与 20 已选上限 | 新增 CTB-18，CTB-14 增补浮框路径 |
| 7 | 删除不二次确认 | CTB-06 增补断言 |
| 8 | 返回新对象与 `sub` 键边界 | 新增 CT-15，CT-13 补具体边界 |
| 9 | 收紧各层证明边界措辞 | CTB-12 标明模拟失败；§7 写明已知限制的触发条件 |
| 10 | 单元层可复用夹具清单 | §0 列出 |

## 审核方补充的事实

- `npm test` 只跑 `tests/unit` 与 `tests/integration`，不含 `tests/browser`。
- `@base-ui/react` 的 dialog 关闭 reason 只有 `escape-key` 与 `outside-press` 两种。
- 只有 `DesktopApp` 启动流程才把 bootstrap 写进 store，装 transport 不写。
- 建书时 position 存为 `theme.authorPosition`；`GET /api/novels/<id>/theme` 返回整行 theme。