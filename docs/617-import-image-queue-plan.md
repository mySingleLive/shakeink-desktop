# 617 导入图片改为保存后后台生成 —— 技术方案

日期：2026-12-04。依据：[617 调研](617-import-image-queue-research.md)、用户需求原文。

## 0. 目标与范围

| 编号 | 要求 | 落实 |
| --- | --- | --- |
| R1 | 无论导入多少角色/场景/物品，都能勾选生成头像、立绘、外景图、内景图、物品图标 | 新会话去掉 200 MiB 预估上限（§2.2） |
| R2 | 导入时不同步生成图片 | 新会话不再创建图片任务（§2.3） |
| R3 | 导入完成后空闲时异步批量生成 | 保存作品时写入作品库待生成清单，后台队列逐张生成（§3、§5） |
| R4 | 大量生成不影响性能 | 一次一张；只在服务进程没有其他 AI 任务时开始；单张字节不经渲染进程；刷新面板节流（§4、§5） |

不在范围：面板手动生成流程、图片提示词内容、Prisma schema。已经在进行中的旧会话（无新字段）保持原"导入时生成"路径与上限，不做迁移，避免改动其已暂存的图片。

## 1. 总体流程

```
第 9/11/13 步勾选 → 确认清单时记录 deferredImages[kind]={images, model}（含授权）
第 10/12/14 步只导入资料，不生成图片
第 22 步保存 → 发布事务同时写 SystemConfig 'desktop:import-images'（待生成清单）
作品可用后 → 渲染进程后台调度器在空闲时 POST /api/novels/:id/import-images {action:'run'}
          → 服务进程：空闲检查 → 取一项 → 面板同一服务函数生成并写入作品 → 更新清单
```

## 2. 向导（主进程）

### 2.1 状态（`desktop/core/novel-import-wizard-state.ts`）

- 新增可选字段：
  - `imageQueueVersion?:1`：新会话标记。`emptyWizardState()` 写入 1。
  - `deferredImages?:Partial<Record<'character'|'scene'|'item',{images:WizardImageKind[];model:{id:string;name:string;authRevision:number}}>>`。
- schema 同步（`.strict()` 内加可选项；`images` 只允许属于该类的种类，去重，1–2 项）。旧会话没有这两个字段，照常通过校验。
- `ImportWizardView` 投影 `deferredImages` 为 `{images, model:{id,name}}`（与 `imageGrants` 一样不暴露 `authRevision`）。

### 2.2 勾选（`setImages`）

`imageQueueVersion===1` 时只保留"未配置图像模型"检查，不做容量预估。旧会话保持原检查。

### 2.3 确认清单（`confirmRoster`）与任务

- 新会话：`wanted.length&&selected` 时仍要求已配置图像模型且 `imageConsent`，写 `w.deferredImages[kind]={images:wanted,model}`；否则删除该类条目。不写 `imageGrants`。
- 新会话在 `novel-import.ts:1832` 不创建 `kind:'image'` 任务，因此第 10/12/14 步进度、暂停/恢复授权、校验页、保存都不再涉及图片，原有分支自然不触发。
- `deferredImages` 是"保存后生成"的意图与授权，不是在途发送许可：重启（`:587`）不清除。
- 返回修改选择（`revise`）：
  - `to==='work'`（只改名称/目录）保留。
  - 返回到 `detect-char/detect-scene/detect-item/detect-world` 或更早：删除所属识别步骤不早于 `to` 的类别条目（确认清单时会重新写）。
  - 应用补丁回到 `detect-char` 的路径同上。

### 2.4 界面文案（`NovelImportWizard.tsx`，仅新会话）

- 选项下说明改为：`作品保存后，在后台空闲时为每个导入成功的{角色}各生成一张，不占用导入时间。勾选并开始导入即允许把外观描述发送给图像模型 {名称}；之后可在面板重新生成。`
- 完成页（`NovelImportDialog.tsx` completed）在摘要下加一行：`将在后台空闲时生成 N 张图片，生成进度显示在通知中，可暂停。` N 由 `deferredImages` 与第 10/12/14 步成功的实体任务数算出（纯函数放 `src/lib/desktop/novel-import-wizard.ts`）。
- 不新增布局、不改按钮位置；旧会话文案不变。

## 3. 保存（`desktop/service/novel-import-publish.ts`）

- 发布事务中，对 `s.wizard.imageQueueVersion===1` 且有 `deferredImages` 的会话：按 `character → scene → item`、同类内按候选顺序、每个实体按 `images` 顺序生成任务；实体 ID 取事务里已有的 `characterIds/sceneIds/itemIds`（键为候选 ID）；映射不到的（未导入、待确认场景）不入队。
- 写 `tx.systemConfig.create({key:'desktop:import-images',value})`，与作品资料同一事务提交或回滚。没有任务时不写。
- 导入记录 `wizard` 增加 `queuedImages:{avatar?:n,…}`，便于"查看导入记录"核对。

## 4. 后台队列（服务进程，新文件 `desktop/service/import-image-queue.ts`）

### 4.1 存储

`SystemConfig['desktop:import-images'].value`（zod strict 校验，失败时报"后台图片清单无效"且不改动）：

```ts
{version:1; createdAt:string; total:number; done:number; skipped:number;
 paused?:'user'|'model';
 models:Partial<Record<'character'|'scene'|'item',{id:string;name:string;authRevision:number}>>;
 jobs:{id:string;owner:'character'|'scene'|'item';entityId:string;kind:WizardImageKind;
       state:'pending'|'failed';attempts:number;error?:string}[]}
```

完成或跳过的任务从 `jobs` 删除、只累计计数，清单随进度变小（最多 5000×2 条，初始约 1 MB）。全部完成且无失败时删除该键。

### 4.2 `runNextImportImage(signal)`

1. 同一作品同时只跑一项（模块内 `Map<workspaceId,AbortController>`），已在跑返回 `{state:'busy'}`。
2. 读清单；无清单/暂停/无 pending 返回当前状态。
3. 空闲检查：`longTaskQueue.active>0||longTaskQueue.waiting>0` 返回 `{state:'busy'}`（前台对话、文本生成、面板生图优先）。
4. 取第一个 pending。读取当前图像模型 `resolveLocalModel(LOCAL_AUTHOR_ID,'image',model.id,'selection')`；不存在、已停用或 `authRevision` 不同 → 写 `paused:'model'`，返回。
5. 实体检查：实体已删除，或该种类已有当前图片（`avatarUrl/portraitUrl/iconUrl/exteriorImageUrl/interiorImageUrl`，作者已手动生成或上传）→ 跳过（`skipped++`）。缺少外观描述（与向导 `imagePrompt` 同一规则：角色 appearance 与 clothing 都空；物品 appearance 与 description 都空；场景对应外景/内景描述为空）→ 跳过。
6. 生成：在后台作用域（§4.4）内调用面板同一服务函数，`modelId=model.id`：
   - 头像/立绘：`generateCharacterImage({novelId,characterId,kind,modelId})`（不传 prompt，按资料拼装，画风语境与面板一致）。
   - 物品图标：`generateItemImage({novelId,itemId,modelId})`。
   - 外景/内景：`generateSceneImage({...scope,sceneId,kind,prompt:await sceneImagePrompt(...),modelId,operationId:'import-image-'+job.id+'-'+attempts})`。
7. 结果在短事务中按 job id 重新读取并合并写回（不覆盖期间发生的暂停/停止）：
   - 成功：删除该 job，`done++`。
   - 被中止（暂停、关闭）：保持 pending，不计次数。
   - 模型授权类错误（`AUTHORIZATION_REVOKED`、`MODEL_*`、`NoModelAvailableError`）：`paused:'model'`。
   - 其他错误：`attempts++`；`attempts>=2` 置 `failed` 并保存中文原因（≤200 字），否则留在 pending 下次重试。
8. 返回 `{state:'done'|'skipped'|'failed'|'busy'|'paused'|'idle', status}`。

### 4.3 控制动作

- `pause`：写 `paused:'user'`，中止本作品在途一项。
- `resume`：清除 `paused`；若原因为 `model` 则须带 `useCurrentModel:true`，把 `models` 全部换成当前图像模型（新的授权，界面写明模型名）。
- `retry`：所有 failed 改回 pending、`attempts=0`。
- `dismiss`：删除清单（剩余不再生成；已生成的保留）。
- `status`：`{total,done,skipped,failed,pending,paused,modelName,failures:[{name,kind,error}] (≤20)}`，名称查实体当前名。

### 4.4 后台模型调用

- `src/lib/ai/image.ts` 增加 `AsyncLocalStorage` 作用域 `runBackgroundImage(signal,fn)`；`generateImageBuffer` 在作用域内把 `signal` 交给 `withLongTask` 与 `generateLocalImage`，并带 `background:true`。
- `desktop/service/models.ts` `generateLocalImage` 把 `background:true` 写入 `model.image.start`。
- `desktop/main/model-service.ts`：`imageSchema` 允许 `background: z.literal(true).optional()`；`Transfer.background`；`activeCount` 不计后台传输；新增 `cancelBackground()`（中止全部后台传输并拒绝新的后台请求，直到 `resume()`）。
- `desktop/main/index.ts` 关闭流程：`busy()` 因此不会因后台图片弹"仍有创作任务运行"；`closeData` 在 `businessGate.close()` 前调用 `modelService.cancelBackground()`，在途一项立即中止并保持 pending，下次打开继续。`stopTasks` 原有 `modelService.close()` 同样会中止它。

### 4.5 路由

`desktop/handlers/novels/[id]/import-images/route.ts`：`GET` 状态，`POST {action:'run'|'pause'|'resume'|'retry'|'dismiss', useCurrentModel?}`（zod strict）。在 `docs/migration-map.json` 以 `origin:"desktop-only"` 登记，`node scripts/generate-routes.mjs` 生成路由。作品作用域，不开 HTTP 监听。

## 5. 渲染进程调度（新文件 `src/components/desktop/ImportImageQueue.tsx` + 纯函数 `src/lib/desktop/import-image-queue.ts`）

挂在 `DesktopApp` 工作台分支（桌面专属，不改 Web 组件）。

- 发现：
  - 刚完成的导入：订阅 `useNovelImportStore`，`phase==='completed'` 且有 `publication.novelId` 时加入。
  - 重启后续跑：工作台就绪后在空闲时读取 `/api/novels` 列表，逐个 `GET status`（每次启动一遍，串行）。
- 调度：同一时刻只处理一个作品、一项任务。每项之前等待 `requestIdleCallback`（超时 2 s）且距上一项完成至少 1.5 s；导入向导正在运行（`running/recognizing/publishing`）时等待 10 s 再试；`busy` 时等待 5 s；请求失败时按 5→60 s 退避；`paused` 或无 pending 时停下。
- 刷新：每完成一项，最多每 8 s 失效一次该作品的 `characters/character-images/items/item-images/scenes/scene-images` 查询；队列结束时再失效一次。图片字节不进入渲染进程。
- 通知（现有 sonner toast，同一 id 原位更新）：
  - 进行中：`正在后台生成《书名》的导入图片 12 / 266`，说明`空闲时逐张生成，生成的图片显示在对应面板。`，按钮「暂停」。作者关闭通知后不再弹进度，直到暂停、完成或出错。
  - 作者暂停：`已暂停后台生成导入图片（12 / 266）`，按钮「继续」「不再生成」。
  - 模型变化：`图像模型配置已变化，后台生成导入图片已暂停`，说明含当前模型名，按钮「使用 {当前模型} 继续」。
  - 完成：`《书名》导入图片已生成 N 张`；有失败时补充`M 张未生成，可在对应面板重新生成`，按钮「重试失败项」；有跳过时补充`K 张因缺少外观描述或已有图片而跳过`。

## 6. 兼容、安全与性能

- 旧会话：无 `imageQueueVersion`，原路径、上限、用例不变；schema 只增可选字段。
- 授权：只有作者在识别清单页勾选并点击主按钮后才入队；发送前比较模型 ID 与 `authRevision`，变化即暂停并要求作者明确选择当前模型。
- 数据：生成结果与面板生成完全相同（版本历史、当前图片、裁剪重置）；不覆盖作者已有的当前图片。
- 日志与证据不写提示词全文和 Key。
- 性能：后台任务同时最多 1 张、只在长任务队列空闲时开始；前台任务开始后，后台下一张自然等待；内存峰值为单张图片（≤10 MiB）。

## 7. 改动文件

| 文件 | 改动 |
| --- | --- |
| `desktop/core/novel-import-wizard-state.ts` | 新字段与 schema |
| `desktop/shared/novel-import.ts`、`desktop/core/novel-import.ts` | 视图投影 |
| `desktop/main/novel-import.ts` | setImages、confirmRoster、任务创建、revise |
| `desktop/service/novel-import-publish.ts` | 写清单、导入记录 |
| `desktop/service/import-image-queue.ts`（新） | 队列存储、运行、控制 |
| `desktop/handlers/novels/[id]/import-images/route.ts`（新）、`docs/migration-map.json`、`desktop/service/routes.generated.ts` | 路由 |
| `src/lib/ai/image.ts`、`desktop/service/models.ts`、`desktop/main/model-service.ts`、`desktop/main/index.ts` | 后台调用标记、关闭 |
| `src/lib/desktop/import-image-queue.ts`（新）、`src/components/desktop/ImportImageQueue.tsx`（新）、`DesktopApp.tsx` | 调度与通知 |
| `src/components/desktop/NovelImportWizard.tsx`、`NovelImportDialog.tsx`、`src/lib/desktop/novel-import-wizard.ts` | 文案与完成页数量 |

## 8. 验证计划

- 单元/集成：§2 状态与动作（5000 个候选可勾选、无图片任务、revise/重启语义、旧会话不变）；发布写清单（PGlite，ID 映射、同事务回滚）；队列（空闲让位、模型变化暂停、已有图片/缺描述跳过、失败两次、中止保持 pending、暂停/继续/重试/不再生成、并发单项）；模型服务后台标记与 `cancelBackground`；调度纯函数与通知文案。
- 浏览器组件：200 个候选的清单页勾选头像与立绘均成功，说明文案正确。
- 真实 Electron E2E：隔离根 + 真实 DeepSeek 导入《诡秘之主》第一卷角色（133 个），勾选头像与立绘；导入步骤无图片任务；保存后后台生成；期间界面响应时间采样；中途关闭不弹任务提示，重开后续跑至完成；面板显示图片。图像端点使用驱动进程内的本地受控 OpenAI 兼容端点（自定义提供方 `http://127.0.0.1`），报告中如实标注为受控图像端点，非真实图像模型。

## 9. 审核后修订（2026-12-04）

依据 [代码审核](617-import-image-queue-code-review.md) 与 [用例审核](617-import-image-queue-test-cases-review.md)。下列条目取代正文中对应描述。

| 编号 | 问题 | 修订 |
| --- | --- | --- |
| V1 | `generateSceneImage` 把所有失败包装为 `IMAGE_GENERATION_FAILED`，关闭/授权撤销被当作普通失败 | 场景路径通过 provider 回调保留原始错误再分类 |
| V2 | 场景幂等号 `job.id-attempts` 在停止、重试后重复，已失败的认领直接失败、遗留 pending 被当作完成 | 每次尝试前持久化只增的 `seq`；幂等号含清单 `id` 前 8 位；`{pending:true}` 视为失败 |
| V3 | sonner 同 id 合并选项，完成通知残留"暂停" | 每类通知使用独立 id，切换时关闭旧通知 |
| V4 | 前台任务排队时后台图片仍占长任务名额（最长 180 s） | `LongTaskQueue` 记录后台持有者；前台需要等待时立即让后台中止，后台任务留在 pending、不计次数，返回 busy |
| V5 | 三类各 5000 个全选时 25000 项超过 20000 上限，发布失败 | 上限改为 `WIZARD_LIMITS.candidates × 5` |
| V6 | 200 s 总超时包含排队时间 | 去掉；单张由主进程 180 s 限时 |
| V7 | 只剩失败项的清单重启后不再提示 | 启动扫描对 paused/finished（含失败）显示通知 |
| V8 | 清单完成或"不再生成"后返回值构造成 finished | 清单不存在时一律返回 `none` |
| V10 | `closeData` 直接调用 `modelService` 破坏既有关闭顺序源码测试 | 后台停止改为 `BusinessGate` 构造参数 `beforeDrain`：网关关闭时先停后台图片再等在途请求；导入保存目录修复路径同样经 `businessGate.close()` |
| V9 | 导入记录 `queuedImages` 原写为计数 | 记录所选种类（`{avatar:true,…}`）；实际张数以作品库清单 `total` 为准 |

未改：启动扫描逐个读取作品（审核 #4）。本次每次启动只串行读取一遍；作品很多时的连接开销记为后续项（可在全局库维护"有清单的作品"索引）。
