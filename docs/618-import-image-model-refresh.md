# 618 导入向导：已配置文生图模型仍提示"尚未配置图像模型"

日期：2026-12-05。需求（用户）：在【导入作品】的角色导入界面，已配置好文生图模型时仍提示没有配置，并且不能勾选生成头像和立绘。约束：配置好文生图模型时，角色头像、立绘、物品图片、场景图等选项都应可勾选，不应有数量等其他限制。

## 根因

- 向导的图片选项取 `view.models.image`。主进程 `NovelImportController` 只在收到向导操作时（`act` → `refreshImageModel`）读取默认文生图模型，并缓存进推送给界面的视图。
- 向导打开期间，作者在设置里添加模型或选择默认文生图模型后，没有任何路径刷新这个缓存，也不会向界面推送新视图。复选框此时是禁用的，作者没有办法触发向导操作，于是界面一直显示"尚未配置图像模型。"。
- 现场佐证：作者数据根的导入会话最后写入是 03:57:29，`state.json` 在 03:58:16 才变化，之后会话再无写入。`state.json` 当前的默认文生图模型是一个已启用的 IMAGE 模型。
- 另一个相关问题：已添加 IMAGE 模型但没有选择默认文生图模型，或默认模型已停用时，界面同样显示"尚未配置图像模型"。这违反 `docs/02-product-design.md` 的模型门控规则（已有但停用或未选择时要准确说明原因，不能伪称没有配置）。

数量限制：docs/617 之后，新会话（`imageQueueVersion===1`）已不做 200 MiB 预估，任意条目数都可以勾选。本次没有改动这部分，现有用例 IIQ-U01/U02 继续覆盖。旧会话（docs/617 之前开始、已进入保存的会话）的预估保持不变。

## 修改

| 文件 | 内容 |
| --- | --- |
| `desktop/main/novel-import.ts` | 新增 `imageModelChanged()`：在串行队列里先 `assert()`，再刷新模型，然后无条件向打开的向导推送 `publicView`，不写会话、不升修订号。新增选项 `imageModelIssue` 和视图字段 `models.imageIssue`。`wizard-set-images`、确认清单、恢复授权、旧路径生成这几处报错改用准确原因。 |
| `desktop/main/index.ts` | 新增 `novelImportImageModelIssue()`：有 IMAGE 模型但没有选默认时返回 `unselected`，默认模型已停用时返回 `disabled`，没有任何 IMAGE 模型时返回 undefined。设置、引导、配置导入这三处广播 `state` 之后调用 `importModelsChanged()`。 |
| `desktop/shared/novel-import.ts` | `ImportImageModelIssue` 类型和 `ImportView.models.imageIssue` 字段。 |
| `src/lib/desktop/novel-import-wizard.ts` | `wizardImageOptionNote` 按原因显示"已添加图像模型，但尚未选择默认文生图模型。"或"默认文生图模型已停用。"。 |
| `src/components/desktop/NovelImportWizard.tsx` | 未选择默认模型时，按钮显示"选择默认模型"，并打开设置的智能体页。没有可用模型时，已勾选的选项仍可取消勾选：`disabled={busy\|\|!imageModel&&!w.images[k]}`。 |

不做的事：不在默认模型缺失时自动改用其他模型。`docs/03-ui-design.md` 规定删除模型不自动选择其他模型，面板的 `imageModelSelection` 也只认默认模型。

## 测试

- `NIW-C69c`（`tests/unit/novel-import-wizard-session.test.ts`）覆盖以下行为：
  - 未选择默认模型时视图带 `imageIssue:'unselected'`；
  - 选择默认模型后不经任何向导操作就推送新视图，且修订号不变，之后可以勾选；
  - 先执行一次读取操作（read-source，刷新了缓存，界面丢弃它返回的视图），模型改成停用后仍会推送；
  - 下一步时报"默认文生图模型已停用"，勾选时报"尚未选择默认文生图模型"；
  - 没有可用模型时可以取消已勾选的选项。
- `IIQ-U15/B03-text`（`tests/unit/import-image-queue.test.ts`）覆盖两种原因的说明文字。
- `profile-ipc`、`onboarding-ipc` 的源码求值测试注入 `importModelsChanged`，并断言它在 `state` 广播之后调用。

## 代码审核

独立子代理审核了第一版，发现的问题与处理如下：

1. 只在缓存变化时推送：如果读取操作先刷新了缓存，推送会被跳过。已改为无条件推送，C69c 覆盖。
2. 模型不可用时，已勾选的复选框无法取消。已修复。
3. 多处报错仍是"尚未配置图像模型"。已改用准确原因。
4. `imageModelChanged` 缺少 `assert()`。已补上。
5. `refreshImageModel` 分两次读取设置，提交恰好落在两次之间时可能短暂不一致。这个问题保留：每次提交后都会再广播一次 `state`，下一次推送就会纠正。

第一版把钩子放在 `send()` 里，导致 `window-native-theme-source` 和 `window-appearance` 的源码求值测试报 `novelImport is not defined`，所以改到三处广播点。

## 验证

- `npm run typecheck`：通过。
- 全量 `npm test`：当前树 5410 项，5382 通过，28 失败。对照组是复制出的同一工作树、只撤回本次改动，它的全量有 132 项失败。当前树的 28 项失败全部也出现在对照组中，本次没有新增失败。对照组多出的失败，一部分是本次的新用例（C69c、IIQ-U15），其余是复制目录缺少 `dist`、路径不同造成的。
- `tests/browser/novel-import-wizard.test.ts`：55/55 通过。
- `npm run build`：通过。
- 真实 Electron：见下节。

## 真实 Electron

隔离根 `~/shakeink-test-roots/iiq-617`：DeepSeek 文本模型，加一个受控本机图像端点，不是真实图像模型。本次没有调用图像端点。运行的是最终构建，`LotmVerification.app` 运行时。驱动 `run-import-618.mjs` 由 docs/617 的驱动增加 `LOTM_618` 分支而来，副本见 `618-import-image-model-refresh-evidence/`。

运行 iiq-618-r2（2026-12-05）通过。流程是用《诡秘之主》第一卷进入"识别角色"（135 个角色），之后不轮询导入视图，只读界面，依次检查：

1. 有默认模型时，两个选项都可用，说明文字点名"受控图像端点（本机）"。
2. 通过设置 IPC（与智能体页下拉框调用的是同一个接口）把默认文生图模型清空。界面自动变为"已添加图像模型，但尚未选择默认文生图模型。"，两个选项禁用，按钮显示"选择默认模型"。
3. 点该按钮，设置打开在智能体页，可以看到"默认文生图模型"。
4. 重新选回默认模型，关闭设置。向导两个选项恢复可用，说明文字恢复。
5. 结束时导入会话修订号仍是 45，与开始时相同，说明全程没有发生向导操作。页面没有报错。

r1 在第 4 步超时。原因是设置打开期间导入窗口处于挂起状态（`NovelImportDialog suspended`），驱动没有先关闭设置。r2 在驱动里补上关闭设置后通过，产品代码没有改动。

真实图像模型下的生成仍需作者自己的图像 Key，本次没有覆盖。
