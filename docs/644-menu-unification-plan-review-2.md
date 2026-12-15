# 644 菜单统一 · 技术方案独立复审（v2）

> 审核对象：`docs/644-menu-unification-plan.md`（v2）。审核方：独立只读子代理（verifier）。
> 结论：**需修改后重审**。v1 的 13 条发现多数已实质解决；新增 2 项阻断（N1、N2）与 5 项重要问题（N3–N7）、2 项建议（N8、N9）。
> 本文件由主代理落盘，记录处理结论与在 v3 中的位置。

## 一、v1 十三条复核

| # | 状态 | 处理 |
| --- | --- | --- |
| 1 菜单被监听取消 / 优先级 | 部分解决 | v3 §4.2 改为**菜单会话租约**（含 `nativePointer` 豁免、焦点模型、`window` 捕获键盘） |
| 2 辅助窗口范围 | 已解决 | v3 R3 + §7.3（补菜单树、白名单 IPC、测试迁移） |
| 3 直用 Base UI 与遗漏浮层 | 已解决 | v3 §6.2 / §6.3 |
| 4 图标识别与手工 Check | 部分解决 | v3 §2.3 扩展识别 `svg` / `img` / `.ui-menu-icon`，列出 `ProviderLogo` / `MentionItemVisual` 调用点 |
| 5 Monaco 协议与白名单 | 部分解决 | v3 §4.3 保留渲染层结果 schema（扩展 `action`）、双重校验、能力矩阵不变（R5） |
| 6 删除范围与两阶段 | 部分解决 | v3 §4.4 + §9.1 补齐遗漏测试与脚本 |
| 7 `installInputContextMenu` 死代码 | 部分解决 | v3 §4.4 删除清单 + §9.1 补 5 个 mock 该导出的单测 |
| 8 Windows 应用菜单路由 | 部分解决 | v3 §7.2 改为触发器本地状态 + 菜单项统一走 `desktop:command` 渲染层事件 + 平台门控 |
| 9 组件契约与 datalist | 已解决 | v3 §3.2 / §5 |
| 10 CSS 规格与属性 | 已解决 | v3 §2.4 / §2.5 / §3.1 |
| 11 所有权矩阵 | 部分解决 | v3 §8 按规则拆分 `desktop.css`、补 `work-entry-dialog.css`、测试与脚本归属、交接规则 |
| 12 测试策略 | 已解决（策略层） | v3 §9 + §9.1 补齐迁移表 |
| 13 层级 / 16px / SearchPalette / 旧样式 / 时序 | 已解决 | v3 §1.2 R1–R4、§5、§4.4 |

## 二、新发现

| # | 严重度 | 问题 | 处理 |
| --- | --- | --- | --- |
| N1 | 阻断 | 按事件目标豁免不可行：焦点留在来源时键盘事件 `target` 不是菜单宿主；`nativePointer` 会在点击菜单项时清空 `nativeSource`，使禁用原生控件来源的 `assertCurrent` 失败 | v3 §4.2 会话租约：`menuHost` + `menuSession`，宿主内 `pointerdown`/`mousedown`/`focusin`/`scroll` 忽略、宿主外取消；`keydown` 全部忽略并由宿主 `window` 捕获处理；`input`/`selectionchange`/IME/失焦/路由切换保持取消；`nativePointer` 宿主内直接返回；焦点留在来源 |
| N2 | 阻断 | Windows 应用菜单路由与主进程契约冲突：`app.menu` 不在 `nativeCommands`、由 `WindowControls` 直接调用且主进程特判；菜单项走 `window.desktop.command(id)` 会让 `text.*` 被主进程拒绝；`menu.*` 分支跨平台 | v3 §7.2：触发器改为本地状态并删除主进程 `app.menu` 特判与 `menu.*` 分支；`app.menu`/`menu.*` 从 `nativeCommands` 移除改为渲染层命令（仅 win32 生效，darwin/linux 无操作）；菜单项统一派发 `desktop:command` 渲染层事件；补 `caption-alignment` / `chat-caption-safe-area` 迁移 |
| N3 | 重要 | 重定位窗口自绘菜单缺菜单树、命令桥接与测试迁移 | v3 §7.3：共享受限菜单常量 + 白名单 `desktop:relocation-menu-action` IPC（固定 id 集合，主进程执行）+ 渲染层自绘；删除 `menu` 命令与 popup；补 3 个测试迁移 |
| N4 | 重要 | `textContextResultSchema` 是渲染层实际使用（非仅 IPC）；`action` 缺校验；只读编辑器隐藏子菜单属未登记偏离 | v3 §4.3：保留并扩展结果 schema（可选 `action`，与 `command` 互斥）、`executeAction` 双重校验、能力矩阵不变（R5，只读仅列非变更动作、空则禁用空态）；补 `monaco-text-context.test.ts` 迁移 |
| N5 | 重要 | 删除连带测试仍不全（5 个 mock `installInputContextMenu` 的单测、`clipboard-ipc` 的 import、Monaco 浏览器用例） | v3 §4.4 / §9.1 补齐 |
| N6 | 重要 | 所有权矩阵仍有未归属文件（`desktop.css` 各段、`work-entry-dialog.css`、测试与脚本）与跨阶段交接规则 | v3 §8 按规则拆分 CSS、标注测试与脚本归属、写明交接规则 |
| N7 | 重要 | 图标识别漏判 `<img>` / 自定义视觉组件（`ProviderLogo`、头像） | v3 §2.3 识别 `svg` / `img` / `.ui-menu-icon`，列出需显式包裹的调用点 |
| N8 | 建议 | §2.6 关闭源对 Base UI 包装不成立；§2.7 给所有触发器加 `data-desktop-menu-button` 会改变命令目标记忆 | v3 §2.6 分为两类关闭源（Base UI 沿用自身 dismiss）；§2.7 该标记只加在 Windows 应用菜单按钮与重定位菜单按钮 |
| N9 | 建议 | `CreateNovelDialog` 的 `TagPopup` 未登记；`ModelPicker` 两层交互未点名；设计稿 README 状态未同步 | v3 §11 登记 `TagPopup` 为范围外；§6.1 点名保留 `ModelPicker` 双层交互；设计稿 README 状态行同步更新 |

## 三、已核对无问题

Monaco 12 个动作 id 均存在；R1/R2/R4 已同步调研与设计稿；生产代码删除清单与源码一致；`<select>` 57 处 / 14 文件 + `<datalist>` 1 处；调研 §3.1–§3.7 均有对应处理；Base UI 指示器为 `<span>` 不会误判；跨层导入、`:has()`、Monaco API 均有先例。

## 四、未执行

审核方未运行构建或测试。
