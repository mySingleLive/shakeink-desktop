# 631 创建作品弹窗：标题下拉三种模式与拖入 验证记录

日期：2026-12-11。驱动：`scripts/verify-work-entry-631.mjs r4`；前置 `npm run build`（成功）；隔离数据根 `~/shakeink-test-roots/work-entry-631`；只替换 `dialog.showOpenDialog`（记录标题、属性、过滤器并返回准备好的路径），渲染层、IPC、探针、授权与磁盘写入均为真实。证据：`docs/evidence/631/r4/`（`report.json` 与 5 张截图；该目录被 .gitignore 忽略）。

## 结果

| 层级 | 结果 |
| --- | --- |
| 真实 Electron | 10 项通过、0 项失败（WD-80 ×3、WD-81、WD-82 ×2、WD-86 ×2、WD-83、WD-87） |
| 单元（631 范围：探针、控制器、导入入口、接线、EPUB、规则、错误码） | 89 项通过 |
| 浏览器组件 | `tests/browser/work-entry-dialog.test.ts` 52 项通过，**连跑 3 次均 52/52** |
| 类型检查 | `npm run typecheck` 无错误 |

## 真实 Electron 的关键取证

- **WD-81**：点「打开」记录到一次原生对话框——标题「选择文件夹或作品文件」，`properties: ["openFile","openDirectory","multiSelections"]`，`filters: [{ name: "作品文件", extensions: ["txt","md","doc","docx","pdf","html","htm","epub"] }]`。
- **WD-82**：把磁盘支持的 txt 放进 `DataTransfer` 触发 drop → 预加载取到真实路径 → 主进程识别 → 模式自动切到「导入作品」；确认后导入向导读到「单文件.txt · 20 字符 · UTF-8（自动识别）」。
- **WD-86**：拖入 EPUB → 导入向导读到「青崖剑录.epub · 42 字符」并纳入导入；42 字符来自两篇 spine 章节正文（去掉重复标题后由 58 变为 42，见单测 WD-47）。
- **WD-83**：拖入作品清单文件 → 模式切到「打开作品」，已选行显示作品文件夹「长夜灯」（归一化生效）。
- **WD-87**：全程控制台无页面错误。

## 独立 code review

结论为不通过（2 项必须修改 + 3 项建议），全部处理后复验通过，记录见 `docs/631-work-entry-drag-drop-code-review.md`：标题菜单键盘聚焦竞态（改为挂载后聚焦）、EPUB/HTML 章节标题重复（跳过 `<head>`、移除 `title` 块）、`href` 裸 `%` 回退字面量与 rootfile 独立文案、标题菜单主标签颜色、schema 拒绝不透传 ZodError 原文。

## 未执行（不以模拟代替）

- **WD-84 / WD-85 目录拖入**：需要真实系统拖拽。`webUtils.getPathForFile` 对拖入目录是否返回路径仍未实证，目录拖入视为未验证。
- **WD-88 关闭 / 切换时的 release**：只由单测与组件测试覆盖。
- **Windows / Linux 的原生对话框分支**：本机为 macOS。

## 全量测试（`npm test`）

全量运行没有跑出汇总：进程在 `tests/unit/work-lease-main-review.test.ts` 上耗时约 21 分钟后以 `test failed` 结束，尾部显示 3 个文件失败——`root-relocation-window.test.ts`（RW33-11）、`startup-recovery-window.test.ts`（SR-U-100…103）、`work-lease-main-review.test.ts`。

- 前两个文件已在**不包含本次改动的 HEAD 工作树**上复现同样的失败（`ERR_INVALID_ARG_TYPE: The "path" argument must be of type string`，发生在夹具的 `createWindowDiagnostics`），确认与 631 无关。
- `work-lease-main-review.test.ts` 未单独复验（单文件耗时约 21 分钟），按未验证处理。

## 与方案的偏离（实现期决定）

1. **EPUB 实体判定收窄**：方案写「container / OPF / spine 文档拒绝 DTD 或 ENTITY」，但真实 EPUB 章节普遍以 `<!DOCTYPE html PUBLIC …>` 开头，按原实现会被全部拒掉。实现改为只拒绝实体声明（`<!ENTITY`）；htmlparser2 既不抓取外部子集也不展开自定义实体，安全目标不变。测试用例 WD-34 已同步。
2. **ZIP 错误文案参数化覆盖 13 处**（方案列 9 处）：另有 4 条原本不带 `DOCX` 前缀的 ZIP 错误也统一了前缀。
3. **`WorkEntryError` 落在 `work-entry-probe.ts`** 并由 `work-entry.ts` 再导出，避免探针与控制器互相导入。
4. **`htmlText` 跳过 `<head>`、移除 `title` 块**（code review）：HTML 小说与 EPUB 章节标题不再重复。

## 已知既有问题

`tests/unit/novel-import-*.test.ts` 全量运行有 12 项失败；worker 与审核人分别在未包含本次改动的 HEAD 上复现同样失败（SI-01/03/05、NI-LB07 等），确认与 631 无关。
