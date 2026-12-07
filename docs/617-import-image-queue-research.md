# 617 导入作品：条目多时无法开启生成图片 —— 调研

日期：2026-12-04。依据：用户需求原文（导入角色/场景/物品条目过多时无法勾选生成图片；无论多少条目都允许勾选；不在导入时同步生成，导入完成后空闲时异步批量生成，不能影响性能）。

## 1. 现象与根因

识别清单页（第 9/11/13 步）"导入后自动生成"区的复选框 `onChange` 发送 `wizard-set-images`（`src/components/desktop/NovelImportWizard.tsx:127`）。主进程 `setImages`（`desktop/main/novel-import.ts:2047-2053`）在写入选项后做容量预估：

```
existing + 选中数 × 勾选项数 × 2.5 MiB > 200 MiB → throw '图片预计超过 200 MiB 上限，请减少勾选'
```

常量见 `desktop/shared/novel-import-wizard.ts:29`（`sessionImageBytes:200 MiB`、`estimatedImageBytes:2.5 MiB`）。抛错后状态不提交，界面只弹错误，复选框保持未勾选，表现为"点不开"。阈值：

| 勾选 | 可勾选的最多条目 |
| --- | --- |
| 头像 | 80 个角色 |
| 头像 + 立绘 | 40 个角色 |
| 外景 + 内景 | 40 个场景 |
| 物品图标 | 80 个物品 |

《诡秘之主》第一卷识别出 133 个角色、128 个物品（docs/615、docs/496 实测），都超过阈值，因此连单个选项也无法勾选。

## 2. 为什么有这个上限

现有设计（`docs/novel-import-wizard/05-technical-design.md` §11）在导入过程中生成图片：

1. 第 10/12/14 步每个实体导入成功后排队图片任务（`novel-import.ts:1832`），图片池并发 2，与实体池同时运行，进度和"下一步"要等全部图片完成或跳过。
2. 图片暂存在导入会话目录 `novel-imports/<id>/images/`。
3. 保存作品时 `stagedImageBytes`（`desktop/main/novel-import-images.ts:57`）把**全部**图片读入主进程内存，经 IPC 一次性交给服务进程，在同一个发布事务里写资产和 `CharacterImage/ItemImage/SceneImage`（`desktop/service/novel-import-publish.ts:96-102, 244-247`）。

200 MiB 上限保护的是第 3 步：一次 IPC 消息与发布事务的内存峰值。它与导入条目数量成正比，所以只能靠限制勾选来保证。

这套设计还有两个与用户约束相悖的地方：

- 图片在导入过程中同步生成，第 10/12/14 步要等图片全部完成才能进入下一步；条目多时导入时间主要耗在图片上（单张图 10–60 s，并发 2；266 张约 20–130 分钟）。
- 图片模型调用与后续步骤的文本模型调用同时进行，抢占网络与内存。

## 3. 作品内现有的单张生成链路

作品保存后，面板"生成头像/立绘/外景图/内景图/物品图标"走服务进程里的服务函数：

| 类型 | 服务函数 | 说明 |
| --- | --- | --- |
| 角色头像/立绘 | `generateCharacterImage`（`src/lib/services/character-image.ts`） | 不传 prompt 时按角色资料自动拼装，画风语境取作品主题；写 `CharacterImage` 并设为当前图片 |
| 物品图标 | `generateItemImage`（`src/lib/services/item-image.ts`） | 同上，写 `ItemImage` 与 `iconUrl` |
| 场景外景/内景 | `generateSceneImage`（`src/lib/services/scene-image.ts:62`） | 需要 prompt（`sceneImagePrompt` 可按场景资料拼装）与幂等 `operationId`；按 revision 判断是否设为当前图片 |

三者都经 `generateImageBuffer`（`src/lib/ai/image.ts`）→ `withLongTask` 进入服务进程的长任务队列 `longTaskQueue`（`src/lib/long-task.ts`，FIFO，默认并发 2，对话与文本生成也用它）→ `generateLocalImage` 通过 RPC 请主进程 `ModelService.startImage` 调用图像模型。单张图片字节只在这一条请求里存在，写入作品资产目录后即释放，不会累计。

因此"保存后逐张生成"天然没有会话级容量问题：每张图走与面板相同的路径，内存峰值是一张图（≤10 MiB）。

## 4. 与后台运行相关的现有机制

- **空闲判断**：`longTaskQueue.active/waiting` 能反映服务进程里正在跑或排队的对话、文本生成与图片任务。
- **关闭流程**（`desktop/main/index.ts:443-470`）：`busy()` 只要 `modelService.activeCount>0` 就弹"仍有创作任务运行"；`closeData` 中 `businessGate.close()` 等待渲染进程在途请求。后台图片若当作普通模型调用，关闭窗口时会弹出用户并未主动发起的任务提示，或等待最长 180 s 的图片超时。需要把后台图片调用与前台任务区分：不计入 `busy()`，关闭时直接中止，下次打开继续。
- **作品数据库连接**：`Workspaces.run` 按需连接，LRU 保留 4 个；侧栏对默认展开的作品会查询其数据，本身就会打开连接。
- **持久化位置**：作品库 `SystemConfig`（key/JSON）已有桌面专用键先例 `desktop:conversation-copy:*`（`desktop/service/conversation-bundle.ts:94`），无需改 Prisma schema 或迁移。
- **桌面新增路由先例**：`/api/novels/[id]/import-record`，在 `docs/migration-map.json` 以 `origin:"desktop-only"` 登记，由 `scripts/generate-routes.mjs` 生成到 `routes.generated.ts`，属作品作用域，不开 HTTP 监听。
- **授权**：向导在第 9/11/13 步确认清单时记录 `imageGrants[kind]={hash, model:{id,name,authRevision}}`；重启（`novel-import.ts:587`）和每次"返回修改选择"（`:2022-2023`）都会清空授权，若还有待生成图片则要求重新允许。
- **面板查询键**：`["characters",novelId]`、`["character-images",novelId,id,kind]`、`["items",novelId]`、`["item-images",novelId,id]`、`["scenes",novelId]`、`["scene-images",novelId,id,kind]`。

## 5. 兼容与测试现状

- 会话日志严格校验（`desktop/core/novel-import-wizard-state.ts` `importWizardStateSchema` 为 `.strict()`），新字段必须进 schema 且为可选，旧会话才能继续读取。
- 已有用例 NIW-C69/C70/C73/C75/C76/C77/C80/C81/C82/C16b/C52 覆盖"导入时生成"路径；浏览器用例 `tests/browser/novel-import-wizard.test.ts` 覆盖图片选项与任务卡。
- 所有隔离测试根（`~/shakeink-test-roots/*`）只配置了 DeepSeek 文本模型，没有图像模型。`tests/integration/local-image-generation.test.ts` 证明 `custom` 提供方 + `http://127.0.0.1` 端点的 IMAGE 模型可走完整主进程链路，可用作真实 Electron E2E 的本地受控图像端点（须标注为受控端点，不等同于真实图像模型验证）。

## 6. 结论

1. 根因是导入会话的 200 MiB 图片预估上限；它来自"导入时生成 + 保存时一次性提交全部图片"的设计，并非图片生成本身的限制。
2. 满足用户约束的方向：勾选只记录"保存后生成"的意图与对图像模型的授权，不做容量限制；导入步骤不再生成图片；保存作品时把待生成清单写入作品库；作品在应用中可用时，由后台队列在空闲时逐张走面板同一条生成链路写入作品。
3. 需要一并处理：后台调用不阻塞关闭、让位给前台 AI 任务、模型配置变化时暂停、进度反馈与暂停/继续、重启后续跑、已在导入中的旧会话保持原行为。
