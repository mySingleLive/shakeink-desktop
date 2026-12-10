# 628 · 创作向导自定义标签 技术方案（第 2 版）

日期：2026-12-10。状态：已按第 1 版独立审核修订（见 `docs/628-custom-wizard-tags-plan-review.md`）。
来源：`docs/628-custom-wizard-tags-research.md`、`design/custom-wizard-tags/index.html`、`docs/implementation-boundaries.md` 的 USER-2026-12-10-CUSTOM-WIZARD-TAGS。

## 1. 范围

在创作向导（`src/components/layout/CreateNovelDialog.tsx`）的定位条件区，为题材、题材子类、背景、风格、情节五类标签提供添加、删除、持久化；自定义值不参与模板筛选。频道、篇幅不加自定义。

## 2. 现状落点

| 位置 | 现状 |
| --- | --- |
| `src/lib/creation-wizard/taxonomy.ts` | 五类词表为编译期常量 |
| `src/lib/creation-wizard/filter.ts` | `WizardFilters`、`isTemplateVisible`、`onChannelChange`、`onGenreChange`、`tagHitScore`、`pruneInvisiblePicks`、`visibleTemplates` |
| `src/lib/creation-wizard/presets.ts` | `freshWizardFilters(preset?)` 返回 `{...DEFAULT_FILTERS}`，**会丢掉新增字段** |
| `src/lib/creation-wizard/position.ts` | `positionFromFilters`、`composePositionBlock`、`positionFromDraft`、`positionForCreation`、`positionError`、`changePosition` |
| `src/components/layout/CreateNovelDialog.tsx` | 六行常驻筛选 + 条件渲染的子类行（`:380`）、`Chip`、`toggleTag`、`handleDialogOpenChange` 的 Esc 分层（`:311`） |
| `src/components/layout/ChatPanel.tsx:1303` | 发送时 `positionForCreation(text, fromWizard)`；已持有 `useDesktopStore` bootstrap（`:949`） |
| `desktop/core/settings.ts` | `settingsSchema`（strict）、`defaultState`（全仓唯一构造完整 `Settings` 字面量处） |
| `desktop/core/configuration-transfer.ts` | `portableSettingsSchema`（`:46`）、`exportConfiguration`（`:138`）、`excluded`（`:74`，纯声明、src 内无消费者） |
| `desktop/shared/ipc.ts` | `SettingsAction` 联合类型 |
| `desktop/main/index.ts:820-840` | `desktop:settings` 处理：CAS、user 一致性校验 |
| `src/stores/desktop.ts` | `useDesktopStore`、`updateDesktopSettings`（CAS；失败会写**全局** `error`，进而阻断 `flushDesktopSettings` 的关窗与配置导入导出） |

## 3. 数据模型与持久化

### 3.1 共享纯函数模块 `src/lib/creation-wizard/custom-tags.ts`（新增）

- `CUSTOM_TAG_LIMITS = { genre: 50, tag: 30, perGroup: 100 }`
- `customTagsSchema`（zod）：`{ genres: string[]; sub: Record<string, string[]>; bg: string[]; style: string[]; flow: string[] }`，`.strict()`；数组项 `trim().min(1)`，题材 ≤50 字、标签 ≤30 字；每个数组 ≤100；`sub` 键 ≤100 个、键名 1–50 字。
- `emptyCustomTags()`；`normalizeCustomTags(value)`（去重、去空、裁剪到上限，非法值丢弃而不抛错，供读取旧数据用）。
- `customTagsFor(custom, group, genre)`；`customTagError({ group, name, custom, builtins })`（空值 / 超长 / 题材保留名「全部」「不限」/ 与内置或已有自定义重名 / 超过每类上限）；`addCustomTag`、`removeCustomTag`（删除题材时连带删除其 `sub` 归属），均返回新对象。

### 3.2 主进程设置扩展 `desktop/core/settings.ts`

- `settingsSchema` 增加 `creationWizard: z.object({ customTags: customTagsSchema }).strict().default({ customTags: emptyCustomTags() })`；`defaultState` 同步补上（`Settings` 类型因此多一个必填字段，全仓唯一完整字面量构造点就是 `defaultState`，基线 `tsc --noEmit` 0 错误）。
- **必须带默认值**：旧 `state.json` 缺该键时 `stateSchema.parse` 仍通过并补出空默认，不会被 `quarantineInvalidStore` 改名移走（`desktop/main/model-repository.ts:41`）。

### 3.3 配置导入导出 `desktop/core/configuration-transfer.ts`

自定义标签是本机偏好，不随配置迁移。**必须同时改两处**，否则会坏：

1. `portableSettingsSchema` 在 `settingsSchema.extend({...})` 之后 `.omit({ creationWizard: true })`；
2. `exportConfiguration` 写出的 payload 剔除 `creationWizard` 键。

只做 1 会因 `.default()` 让导出 JSON 仍带该键、导入时被 `unrecognized_keys` 拒绝，导致 `exportConfiguration` 抛 `INVALID_SCHEMA`、**配置导出整体不可用**；只做 2 则 schema 默认值会把键补回，等于没做。
导入侧不变：`prepareConfigurationImport` 只比对 `general/user/agent/appearance` 与快捷键，本机值保留。`excluded` 可加一条 `creationWizard.customTags` 作为声明，但它是纯声明列表、src 内无消费者，**不产生功能效果**。

### 3.4 专用写入通道与渲染层状态

**不复用 `updateDesktopSettings`**：它在失败时写全局 store `error`，而 `flushDesktopSettings` 在 error 存在时抛错，会连带阻断关窗（`DesktopApp.tsx:126`）与配置导入导出（`ConfigurationTransfer.tsx`）。一次自定义标签写入失败就会让用户无法关窗。

- `desktop/shared/ipc.ts` 的 `SettingsAction` 增加 `{ type: "save-creation-tags"; revision: number; customTags: CustomTags }`；`desktop/main/index.ts` 的 `desktop:settings` 分支按 `customTagsSchema` 校验后，用主进程读到的 `before.settings` 合并 `creationWizard` 再 `repository.updateSettings`（主进程侧合并，避免渲染层整份覆盖）。
- `src/stores/desktop.ts` 新增 `saveDesktopCreationTags(customTags)`：共用 `writes` 串行链与 CAS，**成功**时 `receiveDesktopState`，**失败不写全局 `error`**，把错误交给调用方。
- 新增 `src/stores/creation-tags.ts`（zustand）作为渲染层唯一真源：`{ custom, persisted, pending }`。
  - 订阅 `useDesktopStore` 的 bootstrap：`pending === 0` 时用 `normalizeCustomTags(settings.creationWizard?.customTags)` 同步 `custom` 与 `persisted`（回滚后以 store 的 bootstrap 为准，避免本地 state 与 store 双源）。
  - 写入：乐观更新 `custom`，`pending++`；成功按返回快照更新 `persisted`，失败 `pending--` 并把 `custom` 回滚为 `persisted`，错误返回给界面。
  - 向导与 `ChatPanel` 都读这个 store，因此**在途添加**也能被发送时的定位解析看到。
- 守卫以 `bootstrap == null` 为唯一判据（不是 `!window.desktop`）：无 bootstrap 时不做持久化，仅本次会话有效，界面行为一致。

## 4. 向导界面

### 4.1 行与 [+] 按钮

- 题材、子类、背景、风格、情节五行末尾各渲染一个 `[+]`：与标签同形的胶囊（`border-radius: 999px`、高度与标签一致）、`1px dashed` 边框、颜色为 `muted-foreground` 的 60% 不透明度、宽度约 51px、加号水平垂直居中；`aria-label` 为「添加自定义{类型}」。频道、篇幅行不变。

### 4.2 自定义标签

- 外观与内置标签完全一致（单层边框、实线、同样内边距与字号），不画虚线；结构为外层 `span`（`position: relative`，无边框无内边距）+ 内层 `button`（与 `Chip` 同样式）+ 右上角 `button`（×）。
- × 默认 `opacity: 0`，悬停或键盘聚焦时可见；`aria-label` 为「删除自定义标签「名称」」。
- 点击本体切换选中；点击 × 删除并从已选中移除。**删除当前选中的自定义题材时，必须把 `filters.genre` 复位为「全部」并清空 `filters.tags.sub`**（否则该题材不再算自定义，题材过滤重新生效，模板网格塌缩、已选模板被 `pruneInvisiblePicks` 清空）。

### 4.3 浮框

- 内容：标题「添加自定义{类型}」、名称输入框、字数计数、错误提示、取消/添加。
- **渲染**：用 `createPortal` 挂到 `DialogContent` 的 popup 元素内（通过筛选区 ref 的 `closest('[data-slot="dialog-content"]')` 取得），`position: absolute` 相对 popup 定位。挂在外层 body 会被 Base UI 判为 outside-press 而关掉向导；挂在筛选区内部会被 `overflow-y-auto` 与 `overflow-hidden` 裁切。筛选区滚动或窗口缩放时重新定位。
- ↩ 提交、Esc 只关浮框、点击浮框外关闭：`handleDialogOpenChange` 的拦截条件由 `detail` 扩展为 `detail || 浮框打开`，并覆盖 `escape-key` 与 `outside-press` 两种 reason（`details.cancel()` 后只关浮框）；浮框外的点击另用捕获阶段监听关闭浮框。
- 提交成功后自动选中该标签（题材会同时切换并清空已选子类）。

### 4.4 子类行

- 渲染条件由「选中内置题材且有内置子类」放宽为「`filters.genre !== "全部"`」；内容为该题材的内置子类 + 自定义子类 + [+] 按钮。自定义题材的子类行初始为空。

### 4.5 校验与上限

- 浮框内校验：空值、与该组内置或已有自定义重名、超长（题材 50 字、标签 30 字）、每类超过 100 个；题材保留名「全部」「不限」不可添加。错误提示在浮框内，不新增标签。
- 已选标签总量仍受 `POSITION_TAG_LIMIT = 20` 约束，自定义标签计入。

### 4.6 联动

- 切换题材：清空已选子类（含自定义子类），沿用现状。
- 切换频道：自定义题材对所有频道有效，不回退为「全部」；自定义风格标签不被新频道词表裁剪；内置题材与内置风格标签沿用现状。

## 5. 过滤与定位

### 5.1 `WizardFilters` 扩展

- 增加可选字段 `custom?: CustomTags`（缺省视为空）。`DEFAULT_FILTERS` 不带该字段。
- **`presets.ts` 的 `freshWizardFilters(preset?, custom?)` 必须透传 `custom`**：它返回 `{...DEFAULT_FILTERS}`，否则每次打开或重置向导 `custom` 归空，「自定义不参与筛选」静默失效。

### 5.2 过滤规则

- `isTemplateVisible`：题材为自定义时（判定依据 `f.custom?.genres.includes(f.genre)`）跳过题材过滤；每个标签组先把已选中的自定义标签剔除，再用剩余内置标签做「组内 OR、组间 AND」。
- `onChannelChange`：题材在内置词表或 `custom.genres` 中即保留；子类在题材失效时整体清空；风格只裁剪内置风格标签。
- `onGenreChange`：清空子类，行为不变。`tagHitScore`：自定义标签不在词表内，天然不命中。
- `visibleTemplates` / `pruneInvisiblePicks`：透传 `filters`，经 `isTemplateVisible` 继承「跳过自定义题材过滤」，从而保住作者已选模板。

### 5.3 发送时的定位解析

- `positionFromDraft(draft, known?)` 与 `positionForCreation(draft, fromWizard, known?)` 增加可选参数；命中自定义题材时按已知题材处理，不记 `pending.genre`。
- `known` 必须是**每次调用新建的集合**，不得改模块级常量 `KNOWN_GENRES`（`position.ts:196`）。
- `ChatPanel` 发送时从 `useCreationTagsStore` 读自定义题材（含在途添加），无 bootstrap 时传空。

## 6. 不改的范围与已知限制

- 不改：主题面板界面、导入流程、`positionError` / `tagAllowed` / `changePosition`、模板库、建书校验、AI 提示词结构、频道与篇幅。
- **已知限制 1**：`positionError` 不认识自定义题材，无 `authorPosition` 的作品走 AI 提交（`src/lib/services/theme.ts:77`）或导入（`desktop/core/novel-import-semantics.ts:234`）时会被判「题材不适用于当前频道，请重新选择」。向导建的书带 `authorPosition`，不受影响。
- **已知限制 2**：主题面板改频道时 `changePosition` 仍会把自定义题材重置为「全部」，且词表外的自定义子类会以自由标签留下成为孤儿。

## 7. 风险与回滚

1. 旧 `state.json` 兼容：靠 schema 默认值；用例须同时断言「旧文件可读」与「不被 quarantine 改名」。
2. 写入失败：走专用通道，不污染全局 `error`；界面回滚到 `persisted` 并提示。
3. 无 bootstrap：仅会话内有效，不写任何存储。
4. 数量上限：每类 100 个，`state.json` 体积有界。
5. 名称长度：浮框内校验，避免超长标签流到发送解析时被丢进 `pending.tags`。
6. 配置导出：双半改法（§3.3），改动后必须验证「导出仍成功且不含自定义标签」。

## 8. 测试策略（详见用例文档）

- **单元**：`custom-tags` 纯函数、设置 schema 向后兼容、配置导入导出（导出成功且不含该分组）、过滤规则（含 `presets` 透传）、定位解析。
- **浏览器**：向导真实组件的会话内行为（添加 / 删除 / 子类行 / 不参与筛选 / Esc 与浮框外关闭 / 浮框不被裁切），以及**写入调用与失败回滚**——夹具补 `window.desktop.bootstrap()` 与 `window.desktop.settings()` 桩。**浏览器层不证明持久化**。
- **真实 Electron**：隔离数据根目录，添加 → 关闭重开 → 仍在；删除后重开；自定义题材的子类；写入失败后仍能关窗与导出配置。

## 9. 实施步骤（TDD）

1. 新增 `custom-tags.ts` 与单元测试（先红后绿）。
2. 扩展 `settingsSchema` / `defaultState` / 配置导入导出，补向后兼容与导出测试。
3. 新增 `save-creation-tags` IPC 与 `creation-tags` store，补单元测试。
4. 扩展 `filter.ts`（含 `presets.ts`）与 `position.ts`，补过滤与解析测试。
5. 改造 `CreateNovelDialog.tsx`（行、[+]、浮框、自定义标签、删除、持久化），补浏览器测试。
6. `ChatPanel` 传入自定义题材。
7. 全量 `npm test` + 浏览器用例 + 真实 Electron 验证。
## 10. 代码审核后的补充（第 3 版修订）

- **重名校验**用全频道并集：题材取 `genresForChannel("不限")`，风格取 `stylesForChannel("不限")`，子类仍按当前题材。
- **名称限制**：拒绝 `、 , ， / ／` 与换行（定位段回读会按这些分隔符拆分），拒绝 `__proto__` / `constructor` / `prototype`（对象键安全）。
- **写入串行化**：`applyCreationTags(change)` 接受变更函数，每次基于上一次确认值重算；成功与失败都把 `custom` 归一到最新确认值；失败后重读主进程快照。
- **schema 字段默认值**：`customTags` 各字段带默认值，`creationWizard` 存在但缺字段时不会导致整份配置被隔离。
- **落盘后重建筛选**：用最新筛选（`latestFiltersRef`）与 store 中已确认的自定义标签重建，避免旧闭包覆盖用户改动。