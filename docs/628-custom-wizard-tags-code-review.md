# 628 · 创作向导自定义标签 代码审核

日期：2026-12-10。审核对象：实现代码（`src/lib/creation-wizard/custom-tags.ts`、`src/stores/creation-tags.ts`、向导组件、主进程与配置导入导出改动）。审核方式：独立子代理只读核对（按约束未跑全量测试与构建）。

## 总体结论

**需修改后合并**：无阻断级失效，但有 3 项必修缺陷与 3 项建议修复项。已全部修复并补回归用例。

## 缺陷与处理

| 编号 | 严重度 | 问题 | 处理 |
| --- | --- | --- | --- |
| F1 | 高 | 重名校验只用「当前频道」内置表：男频下可添加女频内置题材/风格，切频道后同行出现同名胶囊（React 重复 key），且题材筛选被整体跳过 | `builtinsForGroup` 的题材与风格改用全频道并集；新增 CT-18、CTB-20 |
| F2 | 高 | 并发写入不一致：成功分支只写 `persisted` 不回写 `custom`；失败回滚到失败时刻的全局 `persisted`；先失败后成功时磁盘会带上失败项 | store 改为串行队列 + 变更函数（每次基于上一次确认值重算），成功与失败都把 `custom` 归一到最新确认值；新增 CT-STORE-07 |
| F3 | 中（静默数据损坏） | 自定义标签名可含 `、 , ， / ／` 或换行，定位段回读时会被拆成多个标签 | `customTagError` 拒绝分隔符与换行；`normalizeCustomTags` 同步清洗；新增 CT-16 |
| F4 | 中 | `await` 落盘后用点击瞬间的 `filters` 闭包，会覆盖落盘期间的用户改动 | 改用 `latestFiltersRef` 读取最新筛选 |
| F5 | 中 | 写入失败后不重读 bootstrap，revision 永久陈旧，后续写入持续冲突 | `saveDesktopCreationTags` 失败后重读主进程快照并 `receiveDesktopState` |
| F6 | 中 | `customTags` 各字段必填：`creationWizard` 存在但缺字段时整份配置会被 quarantine | schema 各字段加默认值；新增 CT-SET-06、CT-19 |
| F7 | 低 | `addCustomTag` 自检不含内置词表 | 增加 `builtins` 参数；新增 CT-18 |
| F8 | 低 | `custom.sub` 以用户可控字符串为键，`__proto__` 等会命中原型链 | 拒绝 `__proto__`/`constructor`/`prototype`；读取改用 `Object.hasOwn`；新增 CT-17 |
| F9 | 低 | 订阅未做选择性判断，每次 desktop store 变化都重建 `custom` | 记录上次来源引用，值未变不 hydrate |
| F10 | 低 | 打开时重置用了闭包里的 `custom`；`tagPopupRef` 在渲染期赋值 | 改为读 store 当前值；ref 同步改 `useEffect` |

## 审核方已核对无问题的点

主进程只合并 `creationWizard`；非法标签拒写盘且不递增 revision；导出不含该分组且仍成功；导入不会写或清空该分组；全局 `error` 未被污染，关窗屏障不受影响；Base UI 的 `escape-key` / `outside-press` 分层成立；浮框定位正确且不被滚动容器裁切、监听器无泄漏；自定义值不参与筛选；删除自定义题材连带删除子类并复位选中态；20 标签上限两处均生效；旧 `state.json` 不会被 quarantine。

## 审核方未验证项

未运行全量测试与构建；未启动真实 Electron 复验渲染层观感。F2 的并发时序为代码推演（已用 CT-STORE-07 在单元层固化）。