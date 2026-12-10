# 628 · 创作向导自定义标签 技术方案审核

日期：2026-12-10。审核对象：`docs/628-custom-wizard-tags-plan.md` 第 1 版。审核方式：独立子代理只读核对（逐条对照源码行号，并用仓库自带 tsx 对真实模块实测；基线 `tsc --noEmit` 0 错误）。

## 总体结论

**需修改后实施**：方案主体正确、可落地，UI 数值与已批准设计稿逐项吻合；但有 6 处缺口会在实现阶段直接导致返工。已全部并入第 2 版。

## 必须修改项与处理

| # | 问题 | 证据 | 第 2 版处理 |
| --- | --- | --- | --- |
| 1 | 导出剔除 `creationWizard` 必须是双半改法：只从 payload 删键会被 `.default()` 补回（空操作）；只在 `portableSettingsSchema` 里 `omit` 会让 `fileSchema` 以 `unrecognized_keys` 失败，`exportConfiguration` 抛 `INVALID_SCHEMA`、配置导出整体不可用 | `configuration-transfer.ts:46,138` | §3.3 写明两处同时改，并要求验证「导出仍成功且不含该分组」 |
| 2 | 删除当前选中的自定义题材必须复位 `genre` 与 `tags.sub`，否则题材过滤重新生效、模板网格塌缩、已选模板被 `pruneInvisiblePicks` 清空 | `filter.ts:50-62,107-119` | §4.2 明确复位规则 |
| 3 | 写入失败会写全局 store `error`，`flushDesktopSettings` 因此抛错，阻断关窗与配置导入导出 | `stores/desktop.ts:41,48`；`DesktopApp.tsx:126`；`ConfigurationTransfer.tsx:34,49,78` | §3.4 改用专用 `save-creation-tags` 通道，失败不写全局 `error` |
| 4 | `presets.ts` 的 `freshWizardFilters` 返回 `{...DEFAULT_FILTERS}`，会丢掉 `filters.custom`，导致「自定义不参与筛选」在每次打开向导时静默失效 | `presets.ts:9-16`；`CreateNovelDialog.tsx:208,296` | §2 补该文件，§5.1 要求透传 `custom` |
| 5 | 浮框渲染与 Esc 拦截：筛选区 `overflow-y-auto` + `DialogContent` `overflow-hidden` 会裁切行内绝对定位浮框；Esc 拦截条件是 `&& detail`，浮框开着时 Esc 会关掉整个向导；点背板会连带关向导 | `CreateNovelDialog.tsx:311,347,356`；`ui/dialog.tsx:56-62` | §4.3 改为 portal 到 popup 内绝对定位，拦截条件扩展为 `detail || 浮框`，覆盖 `escape-key` 与 `outside-press` |
| 6 | 浏览器层不能声称验证持久化（夹具无桥） | `tests/browser/local-wizard-templates.test.ts:15,30` | §8 改为「会话内行为 + 写入调用与回滚」，持久化只由真实 Electron 证明 |

## 建议补充项与处理

| # | 建议 | 第 2 版处理 |
| --- | --- | --- |
| 1 | `isTemplateVisible` 判定自定义题材的依据写成 `f.custom?.genres.includes(f.genre)`，并说明 `pruneInvisiblePicks` 继承 | §5.2 |
| 2 | `positionError` 拒绝自定义题材的后果（`theme.ts:77`、`novel-import-semantics.ts:234`）作为已知限制写回 | §6 已知限制 1 |
| 3 | 在途添加也要能被发送解析看到 | §3.4 引入 `creation-tags` store 作为唯一真源 |
| 4 | 回滚后以 store 的 bootstrap 为准，避免双源 | §3.4 同步规则 |
| 5 | 更正 `excluded` 的措辞（纯声明、无功能效果） | §3.3 |
| 6 | `changePosition` 重置自定义题材后自定义子类变孤儿 | §6 已知限制 2 |
| 7 | 点背板时只关浮框 | §4.3 |
| 8 | `KNOWN_GENRES` 是模块级常量，`known` 必须每次调用新建 | §5.3 |
| 9 | 守卫以 `bootstrap == null` 为唯一判据 | §3.4 |

## 审核方的实测佐证

- 旧 `state.json` 缺新键时，带 `.default()` 的分组可正常解析并补出空默认，不会被隔离移走。
- 现状只选 1 个自定义背景标签，可见模板从 471 降到 272；自定义题材下 `pruneInvisiblePicks` 会把 4 个已选模板全部清成空白——证明「不参与筛选」与「删除时复位」都必须实现。
- `onChannelChange` 现状会把自定义题材重置为「全部」、自定义风格标签被裁掉。
- 全仓唯一构造完整 `Settings` 字面量的位置是 `defaultState`。

## 未验证项

- 审核窗口内未跑完 `npm test` 全量基线（审核未改动源码，不影响结论）；实施阶段需重新确认。