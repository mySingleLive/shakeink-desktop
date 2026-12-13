# 631 技术方案独立审核

日期：2026-12-11。审核人：独立子代理（verifier，只读）。对象：`docs/631-work-entry-drag-drop-plan.md` 修订 1。结论：**不通过**，2 项阻断、6 项重要、6 项次要；修订 2 已逐条处理，待复核。

## 阻断

| # | 问题 | 处理（修订 2） |
| --- | --- | --- |
| 1 | 文件判定为打开作品后，confirm 阶段没有可执行的作品文件夹身份（Entry 只有文件身份，openWork 需要目录身份） | §3.2 第 2 步与 §4.2 改为：全部文件解析到同一作品文件夹时**在 choose 阶段归一化为该文件夹路径**，走文件夹来源；文件来源不返回 work / empty，§4.3 写明 empty 与 openWork 只服务文件夹来源 |
| 2 | §3.2 受保护检查与作品判定冲突（protected-directories 就是作品目录），会让「文件在作品文件夹内 → 打开作品」不可达 | §3.2 第 3 步改为：文件来源的受保护判定只用应用数据根；作品根只作作品判定依据；位于作品内但未归一化为同一作品 → protected + inWork（新增文案） |

## 重要

| # | 问题 | 处理（修订 2） |
| --- | --- | --- |
| 3 | 现有三个测试文件会因 EPUB 支持失效，未列入更新清单 | §7 逐个列出 work-entry-probe.test.ts:64-72、work-entry-dialog.test.ts:55,161、work-entry-rules.test.ts:32-36 |
| 4 | workEntryMode「保留」与「不能使用不切换模式」矛盾 | §3.3 改为 workEntryModeFromProbe(probe, current)，并同步改规则测试 |
| 5 | EPUB 的 XML 解析器与 DTD/ENTITY 检查落点未指定 | §4.5 写明 htmlparser2 xmlMode + onattribute 取 rootfile@full-path、item@id/@href/@media-type、itemref@idref；DTD/ENTITY 覆盖 container、OPF 与每篇 spine 文档；错误文案不含路径 |
| 6 | 符号链接检查与 realpath 顺序矛盾 | §3.2 第 1 步与 §4.2 改为先 lstat 原始路径、再 realpath，与 captureNovelSourceGrant 一致 |
| 7 | 复用 zipParts 会让 EPUB 报「DOCX ZIP …」 | §4.5 写明 ZIP 错误文案前缀参数化 |
| 8 | EPUB 走 decode() 会把编码问题变成不可恢复的失败 | §4.5 改为 EPUB 正文按 UTF-8（含 BOM / UTF-16 嗅探）单独解码，失败报「EPUB 正文编码无法识别」，不进可选编码流程 |
| 9 | 「来源选择器的暂不支持文案」在源码中不存在 | §4.5 文案范围收敛到 WorkEntryDialog.tsx:28,30，保留两处图标映射 |

## 次要

| # | 问题 | 处理（修订 2） |
| --- | --- | --- |
| 10 | 标题菜单定位与 .we-menu（right: 0）不一致 | §5.2 写明新增左对齐变体 |
| 11 | 已选态「更换」按钮的 kind 未定义 | §5.2 写明沿用当前来源类型对应的 kind |
| 12 | choose 去重键未随输入变化 | §4.2 写明去重键并入输入 |
| 13 | 未列台账更新 | 新增 §8 requirements-traceability.json |
| 14 | showDialog 新签名未写 | §4.2 写明返回 string[] 或 null，且对话框结果与拖入路径走同一个 normalizeSelection |

## 第二轮复核（修订 2）

结论：**不通过**。两项阻断已真正解决，但 #3 仍未闭合，另有 3 项重要新问题与 4 项次要新问题；修订 3 已逐条处理。

| 编号 | 问题 | 处理（修订 3） |
| --- | --- | --- |
| #3（未闭合） | 还会失败的三处未列入：tests/browser/work-entry-dialog.test.ts:141、scripts/verify-work-entry-625.mjs:128 与 :149-150、docs/requirements-traceability.json:371（WE-R5） | §7 补入组件测试与既有真实驱动脚本两处，§8 补「更新被 631 取代的 625 条目」 |
| N1（重要） | 符号链接在 §3.2「排除并计入不支持」与 §4.2「整单 NOT_FILE」口径矛盾；且只 lstat 末段，captureNovelSourceGrant 拒绝任一祖先链接 | §3.2 第 1 步与 §4.2 统一为整单 NOT_FILE；授权捕获用 realpath 后的路径，祖先链接由 captureNovelSourceGrant 拒绝并映射为 NOT_FILE |
| N2（重要） | probeWorkFiles 无依赖也无接线；「同一作品文件夹」判定没有载体 | §3.2 定义 resolveWorkFolder 与 probeWorkFiles(options)；§4.2 使用；§4.6 新增接线清单（index.ts 依赖、IPC 转发、桥接类型、渲染层调用点） |
| N3（重要） | 作品祖先判定规则未定义（是否必须在 protected-directories 登记） | §3.2 写明：祖先目录存在作品清单即视为作品文件夹，不要求登记（workspaces.ts:422-437 直接读清单） |
| N4（次要） | 混选时落到 protected+inWork，与批准原文「文件是作品清单或位于作品文件夹内 → 打开作品」不一致 | §3.2 第 3 步改为：任一文件解析到作品但非全部同一作品 → protected + inWork，文案「所选文件属于不同的作品，请一次只选择一个作品的文件。」 |
| N5（次要） | 原生对话框扩展名过滤清单未给出 | §4.2 写明过滤与 IMPORT_FORMATS 一致；MOBI / AZW 只能拖入 |
| N6（次要） | 类型与接线遗漏（WorkEntryBridge 入参、渲染层调用点、IPC 转发） | §3.1 与 §4.6 接线清单 |
| N7（次要） | 5000 项串行 captureGrant 的开销无说明 | §4.2 写明串行、每步 assertCurrent、上限由 schema 保证；§10.6 记录最坏耗时与「正在识别…」表现 |

## 第三轮复核（修订 3）

结论：**不通过**。N1、N2 仍未闭合，新增 1 项阻断与 4 项重要问题；修订 4 已逐条处理。

| 编号 | 问题 | 处理（修订 4） |
| --- | --- | --- |
| N1（未闭合） | 用 realpath 后的路径 captureGrant 会让祖先链符号链接检查不可达 | §4.2 改为四步：lstat 原始路径末段 → realpath → 差异只允许 macOS 系统别名（/var、/tmp、/etc），其余祖先链接 → NOT_FILE → 之后一律用 canonical 路径 captureGrant |
| N2（未闭合） | resolveWorkFolder 只返回「全同一作品或 null」，无法区分部分归属；新文案无字段承载 | §3.2 改为 resolveWorkFolders(paths) 返回逐文件归属数组；probeWorkFiles 第 3 步按数组判定，并新增可选字段 inWorkFiles 承载文案 |
| #3（残留） | 漏 WE-R4（requirements-traceability.json:355-367）；probe 测试只写「更新」未给目标断言 | §7 给出 work-entry-probe.test.ts:64-72 的目标断言；§8 补 WE-R4 |
| N5（残留） | 导入入口 macOS 原生过滤器（index.ts:236）未同步 | §4.5 与 §4.6 写明加 epub，两条入口等价 |
| 新阻断 | EPUB 漏改结构元数据枚举（desktop/core/novel-import-structure.ts:11，:149-150 强转、:21 safeParse 抛错） | §4.5 波及面第 1 条 + §4.6 接线清单 + §7 新增用例 |
| 新重要 | EPUB 无法「重新选择文件」（novel-import.ts:2265、NovelImportDialog.tsx:39） | §4.5 写明 EPUB 与 PDF 一致，不支持重新选择文件与编码，白名单保持不含 epub |
| 新重要 | EPUB 图标资产不存在（public/import-file-icons/ 五个 svg + provenance.json） | §4.5 写明不新增图标资产，映射返回 null，不触碰 provenance |
| 新重要 | 新错误码缺抛出点；schema .max(5000) 先于主进程判定会让 TOO_MANY 不可达 | §3.1 写明 MIXED / NOT_FILE 由 WorkEntryError 抛出并透传；条数由渲染层发送前检查，schema 只作兜底；ZIP 错误文案参数化覆盖 9 处 |
| 新次要 | WorkFolderProbe 新增必填 source 会打断既有夹具（create-mode-menu.test.ts:35,64 等） | §3.1 改为可选字段；§7 写明夹具影响 |

## 第四轮复核（修订 4）

结论：**不通过**。2 项严重（接线遗漏与 §9 冲突）、2 项中、1 项低；修订 5 已逐条处理。

| 编号 | 问题 | 处理（修订 5） |
| --- | --- | --- |
| 严重 1 | §4.6 接线清单漏掉 `desktop/shared/novel-import.ts`（IMPORT_FORMATS 与 ImportFormat），EPUB 会静默不生效 | §4.6 新增该行，并写明 ImportFileView.format 与 shared/novel-import-source-picker.ts:10 随之放宽 |
| 严重 2 | §9「侧栏导入作品不改」与加 epub 冲突（来源选择器用 IMPORT_FORMATS） | §4.5 写明侧栏来源选择器随之支持 epub 及其后果；§9 改为「流程不变，但来源选择器随 IMPORT_FORMATS 支持 epub」 |
| 中 3 | `protected` 语义重载但渲染层落点未定（现有 case 只按 inWork 二分） | §3.1 写明 inWork 只用于文件夹来源；§5.2 写明 protected 文案顺序（inWorkFiles → inWork → 应用数据） |
| 中 4 | §3.2 第 3 步与 §4.2 对「全部同一作品」的裁决者不一致；confirm 复用未定义 | §3.2 改为该分支只由 normalizeSelection 裁决、探针永不产出；§4.3 写明确认复用同一裁决、inWorkFiles → UNUSABLE |
| 低 5 | 「部分为 null」与「分属不同作品」共用一句文案不准确 | 改为「所选文件位于作品内部，不能导入。请一次只选择一个作品的文件。」覆盖两种情形 |

## 第五轮复核（修订 5）

结论：**通过**。第四轮的 2 项严重、2 项中、1 项低全部确认解决；反向核对全库 7 处导入格式枚举点（`shared/novel-import.ts:15`、`core/novel-import-structure.ts:11`、`main/novel-import.ts:2265`、`main/index.ts:236`、`NovelImportDialog.tsx:33,39`、`NovelImportSourcePickerDialog.tsx:12`）均已落在方案内，未发现新的遗漏点。附带实证：`safeError` 为前缀正则，加 `EPUB ` 前缀可行；ZIP 的 9 处 `DOCX ` 前缀行号与源码逐行吻合；`webUtils.getPathForFile` 经 contextBridge 传 `File` 符合 Electron 44.6.0 官方文档用法。

## 审核人已核对无误

批准覆盖（十个推荐项、三种文案、高亮规格、按钮形态）、现状断言逐条对上源码、与 625/626/627 的关系、安全面（schema、授权链、owner / 过期、不回显路径）、测试策略的诚实性（目录拖入待实证，未把未执行写成通过）。

## 审核人无法判断

- getPathForFile 对拖入目录是否返回路径（只能真实拖拽验证）——§10.1 已补备选方案与空目录边界。
- EPUB XML 解析是否需要新依赖——§4.5 写明不新增依赖（htmlparser2 已在依赖中）。
