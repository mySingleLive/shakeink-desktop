# 628 · 创作向导自定义标签 测试用例（第 2 版）

日期：2026-12-10。状态：已按第 1 版独立审核修订（见 `docs/628-custom-wizard-tags-test-cases-review.md`）。
依据：`docs/628-custom-wizard-tags-plan.md`（第 2 版）、`docs/implementation-boundaries.md` 的 USER-2026-12-10-CUSTOM-WIZARD-TAGS。

## 0. 分层、运行命令与夹具

| 层 | 入口 | 运行命令 | 能证明什么 | 不能证明什么 |
| --- | --- | --- | --- | --- |
| 单元 | `tests/unit/custom-wizard-tags.test.ts` 等 | `node --import tsx --test tests/unit/custom-wizard-tags.test.ts`（`npm test` 只跑 unit+integration，不含 browser） | 纯函数、设置 schema、配置导入导出、过滤与定位、store 与写入通道 | 界面行为、真实落盘 |
| 浏览器 | `tests/browser/custom-wizard-tags.test.ts` | `node --import tsx --test tests/browser/custom-wizard-tags.test.ts` | 真实组件的会话内行为、写入调用与失败回滚 | **持久化**、真实磁盘失败 |
| 真实 Electron | `scripts/verify-custom-tags-628.mjs` | 先 `npm run build`，再 `node scripts/verify-custom-tags-628.mjs <label>` | 落盘、重开仍在、真实写入失败后仍可关窗与导出配置 | — |

可复用夹具：`tests/unit/settings-linux-namespace.test.ts`（造旧 `state.json`）、`tests/unit/versioned-store.test.ts`（`fixture` 与 quarantine）、`tests/unit/configuration-transfer.test.ts`（`current()/portable()/catalog`）、`tests/unit/creation-position-freeform.test.ts`（`DEFAULT_FILTERS`、`block()`）、`tests/unit/settings-close-flush.test.ts`（`window.desktop` 桩）、`tests/unit/profile-ipc.test.ts`（主进程 IPC 分支抽取）。

**浏览器夹具硬性要求**：

1. 桩 `window.fetch` 返回 `{ templates: [...], revision: 1 }`（否则 `templatesError` 会禁用「确定」并让模板网格为空）。
2. 复位 `useChatStore`。
3. bootstrap 判据是 **`useDesktopStore.getState().bootstrap`**（不是 `window.desktop.bootstrap()`）：需要写入的用例显式 `setState({ bootstrap })`；「仅会话内」的用例保持 `bootstrap === null`，即使 `window.desktop` 存在也不得写盘。
4. 自带 bundle，不复用既有 `mountWizard`；暴露 `useDesktopStore` 与 `flushDesktopSettings` 供断言；沿用「无 pageerror」断言。

## 1. 单元 · 自定义标签纯函数（CT）

| ID | 用例 | 预期 |
| --- | --- | --- |
| CT-01 | `emptyCustomTags()` | 五组均为空；`customTagsFor` 对任意组返回空数组 |
| CT-02 | 依次添加题材、背景、风格、情节各一个 | 四组各含 1 项，顺序为添加顺序 |
| CT-03 | 同一自定义题材下添加两个子类；另一自定义题材下添加同名子类 | 两组互不冲突 |
| CT-14 | 以**内置**题材名（`WIZARD_SUBGENRES` 的键，如「仙侠」）为 `sub` 键添加自定义子类 | 写入成功；`customTagsFor(custom, "sub", "仙侠")` 只返回该内置题材下的自定义子类，其他题材为空 |
| CT-04 | 添加空字符串与纯空白 | 返回「请输入标签名称」，集合不变 |
| CT-05 | 题材 50 字成功、51 字被拒；标签 30 字成功、31 字被拒 | 边界精确，错误文案含上限 |
| CT-06 | 添加与该组内置词表重名的标签 | 返回「已存在同名标签」 |
| CT-07 | 添加与已有自定义重名的标签 | 同上 |
| CT-08 | 题材添加「全部」「不限」 | 返回保留名错误 |
| CT-09 | 连续添加至 100 个，再加第 101 个 | 第 100 个成功，第 101 个返回上限错误 |
| CT-10 | 删除自定义题材 | 其 `sub` 归属一并删除；其他题材的子类不受影响 |
| CT-11 | 删除不存在的标签 | 返回等价集合，不抛错 |
| CT-12 | `normalizeCustomTags` 输入含重复、空串、超长、未知键、错误类型 | 去重、去空、丢弃非法项，不抛错 |
| CT-13 | `customTagsSchema`：合法值与边界长度通过；未知键、超长、第 101 个 `sub` 键、51 字键名、空键名被拒 | 边界精确 |
| CT-15 | `addCustomTag` / `removeCustomTag` 的不可变性 | 返回新引用；调用前后原对象快照 `deepEqual` 不变 |
| CT-16 | 名称含 `、 , ， / ／` 或换行 | 返回「标签名称不能包含 、 ， / 或换行」；`addCustomTag` 不新增 |
| CT-17 | 名称为 `__proto__` / `constructor` / `prototype`（含子类归属题材） | 返回「该名称不可用」；`normalizeCustomTags` 丢弃该键 |
| CT-18 | `addCustomTag` 传入内置词表 | 与内置重名时不新增；不重名时正常新增 |
| CT-19 | `customTagsSchema` 各字段默认值 | `{}` 可解析并补出空集合；只给部分字段时其余补默认 |

## 2. 单元 · 设置与配置（CT-SET / CT-CFG）

| ID | 用例 | 预期 |
| --- | --- | --- |
| CT-SET-01 | 旧 `state.json`（无 `creationWizard`）经 `stateSchema.parse` | 通过，并补出空的 `customTags` |
| CT-SET-02 | `defaultState` | 含该分组且通过 `stateSchema` |
| CT-SET-03 | 写入自定义标签后序列化再解析 | 值完整保留 |
| CT-SET-04 | 写入未知键或超长标签 | `settingsSchema` 拒绝 |
| CT-SET-05 | 用**真实** `new VersionedStore(path, defaultState, stateSchema.parse)` 读取缺该键的旧 `state.json` | `read()` 成功；`quarantineInvalidStore()` 返回 `false`；目录内无 `*.corrupt-*.json`（必须用 `stateSchema`，手写 schema 的版本证明不了） |
| CT-SET-06 | `creationWizard` 存在但 `customTags` 缺字段 | 仍可解析并补出空默认，不得导致整份配置被隔离 |
| CT-CFG-01 | `exportConfiguration`，样本 `customTags` **非空** | 导出成功（不抛 `INVALID_SCHEMA`），且 `data.settings` **不含** `creationWizard` 键 |
| CT-CFG-02 | 导入旧版本导出文件 | 解析成功 |
| CT-CFG-03 | 导入后本机自定义标签 | 保持不变 |
| CT-CFG-04 | `prepareConfigurationImport(exportConfiguration(current), current).excluded` | 含 `creationWizard.customTags`；注明它是纯声明、无功能效果 |

## 3. 单元 · 过滤与定位（CT-FLT / CT-POS / CT-REG）

| ID | 用例 | 预期 |
| --- | --- | --- |
| CT-FLT-01 | 选中自定义题材 | 可见模板集合与未选题材时完全一致 |
| CT-FLT-02 | 各组选中自定义标签 | 可见模板集合不变 |
| CT-FLT-03 | 自定义题材 + 自定义子类 | 可见模板集合不变 |
| CT-FLT-04 | 内置题材与内置标签之上叠加自定义值 | 可见模板集合不变 |
| CT-FLT-05 | 频道从「男频」切到「女频」，已选内置题材「玄幻」、内置风格「热血」、自定义题材「赛博修仙」、自定义风格「冷幽默」、自定义子类 | 内置「玄幻」复位为「全部」；内置「热血」被裁掉；自定义题材与自定义风格保留；题材失效时 `sub` 整体清空（含自定义子类） |
| CT-FLT-06 | 切换题材 | 已选子类整体清空（含自定义子类） |
| CT-FLT-07 | 自定义题材下 `pruneInvisiblePicks` | 已选模板不被清成空白 |
| CT-FLT-08 | `freshWizardFilters(preset, custom)` | `custom` 被透传 |
| CT-FLT-09 | `freshWizardFilters()` 不传 `custom` | 返回值与改动前 `DEFAULT_FILTERS` 形状 `deepEqual`，且不含 `custom` 键 |
| CT-POS-01 | `positionFromDraft(draft, known)` 与 `positionForCreation(draft, true, known)` 两个入口，草稿题材为自定义题材 | `p.genre` 等于该自定义题材，且无 `pending.genre` |
| CT-POS-02 | 不传 `known`，草稿为内置题材 | `pending === undefined`（具体值，不写「与改动前一致」） |
| CT-POS-03 | 连续两次调用使用不同 `known` | 结果互不影响；模块级 `KNOWN_GENRES` 未被污染（第三次不传 `known` 仍按内置词表判定） |
| CT-POS-04 | 自定义标签出现在定位段 | 仍作为自由标签进入 `tags` |
| CT-POS-05 | `composePositionBlock` | 自定义题材写入「题材」，自定义子类写入「题材子类」 |
| CT-REG-01 | 向导确定仍拼出首行与「我的作品定位：」段，`pendingNovelPosition` 四列不变 | 对齐 `creation-position-freeform.test.ts` 的 CPF-01 |
| CT-REG-02 | 纯内置输入下 `onChannelChange` / `onGenreChange` / `isTemplateVisible` | 逐条与改动前行为一致（仓库内无现成回归套件，需自建） |
| CT-REG-03 | `settingsSchema` 仍拒未知键、`defaultState` 仍过 `stateSchema` | 对齐 `settings-linux-namespace.test.ts` |
| CT-REG-04 | 导出导入行为不变 | 对齐 `configuration-transfer.test.ts` |

## 4. 单元 · store 与写入通道（CT-STORE / CT-IPC）

| ID | 用例 | 预期 |
| --- | --- | --- |
| CT-STORE-01 | 乐观更新 | `apply` 后 `custom` 立即变化，`persisted` 不变，`pending` 增加 |
| CT-STORE-02 | 写入成功 | `persisted` 按返回快照更新，`pending` 归零 |
| CT-STORE-03 | 写入失败 | `custom` 回滚为 `persisted`，`pending` 归零，错误返回给调用方；`useDesktopStore.getState().error === null` |
| CT-STORE-04 | bootstrap 变化 | `pending === 0` 时用 `normalizeCustomTags` 同步 `custom` 与 `persisted`；`pending > 0` 时不覆盖在途值 |
| CT-STORE-05 | `bootstrap === null` | 不调用写入通道，不写任何存储 |
| CT-STORE-06 | 在途添加对读取方可见 | 写入未完成时，读取 `custom.genres` 已包含新题材（发送解析能看到） |
| CT-STORE-07 | 并发写入串行化 | 先失败后成功时，磁盘只含成功项，界面 `custom` 与 `persisted` 都不含失败项 |
| CT-IPC-01 | `saveDesktopCreationTags` 失败 | 不写全局 `error`；`flushDesktopSettings()` 仍 resolve（对照 `settings-close-flush.test.ts` 的反例） |
| CT-IPC-02 | 主进程分支只合并 `creationWizard` | 传入的其余 settings 字段不被整份覆盖 |
| CT-IPC-03 | 主进程分支收到非法 `customTags` | 被拒且不写盘 |
| CT-IPC-04 | revision 不符 | 抛 `RevisionConflict`，磁盘不变 |

## 5. 浏览器（CTB）

| ID | 用例 | 预期 |
| --- | --- | --- |
| CTB-01 | 打开向导 | 题材、子类（选中具体题材时）、背景、风格、情节行末尾各有一个 [+]，频道与篇幅行没有 |
| CTB-15 | [+] 计算样式 | `border-style: dashed`、`border-width: 1px`、宽度 48–54px、加号 boundingBox 中心与按钮中心重合、颜色比内置标签更暗一档 |
| CTB-16 | 自定义标签外观 | 与内置 `Chip` 的 border-style、边框层数、padding、font-size 相同且为实线；× 默认 `opacity: 0`，hover / focus 后为 1 |
| CTB-02 | 点击 [+] → 浮框 → 输入名称 → ↩ | 浮框关闭，标签出现并自动选中 |
| CTB-03 | 空值 / 重名 / 超长提交 | 浮框内出现错误提示，标签未新增 |
| CTB-04 | 选中自定义题材 | 出现子类行；可为该题材添加自定义子类 |
| CTB-17 | 选中内置题材（如「玄幻」） | 子类行显示内置子类与一个 [+]；可添加自定义子类并与内置子类同排 |
| CTB-05 | 悬停自定义标签 | 右上角出现 ×；点击后标签删除且取消选中 |
| CTB-06 | 删除当前选中的自定义题材 | 其子类一并删除，题材复位为「全部」，模板列表不塌缩；**不出现任何确认层**（`.desktop-dialog-surface` 计数不增） |
| CTB-07 | 选中自定义题材与标签 | 模板列表与各环节计数不变 |
| CTB-08 | 浮框打开时按 `Escape` | 只关浮框，向导 dialog 仍可见；点击浮框内部不关闭浮框 |
| CTB-09 | 浮框打开时点击浮框外与背板 | 只关浮框，向导保持打开 |
| CTB-10 | 浮框打开时的几何 | 浮框 boundingBox 完全落在 `[data-slot="dialog-content"]` 的 box 内，且与筛选区可视区相交（top ≥ 容器 top、bottom ≤ 容器 bottom） |
| CTB-11 | 有 bootstrap 时添加与删除 | `window.desktop.settings` 收到 `type: "save-creation-tags"`，payload 通过 `customTagsSchema` |
| CTB-12 | 写入失败（由 `window.desktop.settings` 桩 reject 产生，属模拟失败） | 界面回滚并提示；`useDesktopStore.getState().error === null`；`flushDesktopSettings()` resolve；无 pageerror |
| CTB-13 | `bootstrap === null` | 不调用写入通道，行为仅在本次会话内有效 |
| CTB-14 | 已选标签达到 20 个 | 普通点击路径提示「最多选择 20 个标签」；从浮框添加自定义标签时同样在浮框内提示且不新增 |
| CTB-18 | 某组预置 100 个自定义标签后再从浮框添加 | 浮框内提示上限，标签未新增 |
| CTB-19 | 先选中一张模板卡，再添加自定义题材 | 已选模板不被裁剪回空白 |
| CTB-20 | 男频频道下添加女频内置题材/风格 | 浮框内提示「已存在同名标签」，不新增 |

## 6. 真实 Electron（CTE）

前置：先 `npm run build`；复用 `scripts/verify-create-mode-626.mjs` 的隔离根准备（复制 `position-616` 的 `state.json` / `model-catalogs.json` / `shakeink-app.json`、写 `catalog.json`、写 BOOT `data-root.json` 的 rootId/device/inode）与 `LotmVerification.app` runtime；判据用 `check(id, name, cond, data)`，未执行项写 `notExecuted`，不得把未执行标为通过。

| ID | 用例 | 预期 |
| --- | --- | --- |
| CTE-01 | 向导中添加自定义题材与四组标签 | `state.json` 的 `settings.creationWizard.customTags` 落盘 |
| CTE-02 | 关闭应用后重开，再次打开向导 | 之前添加的自定义标签全部仍在 |
| CTE-03 | 删除一个自定义标签后重开 | 该标签不再出现，其余保留 |
| CTE-04 | 自定义题材下添加子类后重开 | 子类仍在且归属该题材 |
| CTE-05 | 选中自定义题材 → 确定 → 发送首条消息（需复制模型状态，否则发送会被跳过） | 建书后 `GET /api/novels/<id>/theme` 的 `authorPosition.genre` 为自定义题材，且 `authorPosition.pending` 无 `genre` 项；随后停止生成 |
| CTE-06 | 真实写入失败：把隔离根 `chmod 500`（临时文件创建即 EACCES）后触发保存，再复原；或把 `state.json` 换成同名目录 | 界面提示失败且标签回滚；窗口仍能真正关闭（无 close-cancelled）；替换 `dialog.showSaveDialog` 后配置导出仍成功且导出 JSON 不含 `creationWizard`。**禁止用 IPC 替身伪造失败** |
| CTE-07 | 选中自定义题材与标签 | 模板列表与未选时一致 |

## 7. 不在本轮范围

- 主题面板改频道时自定义题材被重置（已知限制，不改代码、不写通过用例）。
- `positionError` 对自定义题材的拒绝：触发条件是**无 `authorPosition` 的作品**（导入或非向导建书）走 AI 提交主题时（`src/lib/services/theme.ts:77`）；仅记录，不写通过用例，避免日后被当成回归。