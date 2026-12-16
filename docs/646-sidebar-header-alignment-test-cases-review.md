# 左上角左边界对齐与图标规格统一 · 测试用例独立审核（646）

- 审核对象：`docs/646-sidebar-header-alignment-test-cases.md` v1
- 审核者：独立子代理（verifier），只读，未修改任何项目文件；另用无头 Chromium 复核 `color-mix` 计算值与 SVG `stroke-width` 序列化
- 结论：**不通过（7 项阻塞）** → 已按意见修订为 v2

## 阻塞项与处置

| # | 审核意见 | 处置（v2） |
| --- | --- | --- |
| 1 | HA-12「头部总高 202px」在 darwin 非默认字号下必错（窗控行 `h-11` 为 rem，仅 win32 规则固定 44px） | 改为按平台/字号给期望：win32 恒 202；darwin = 202 − 44 + 44×(uiFontSize/14)（11 → 192.57、14 → 202、24 → 233.43） |
| 2 | 真机矩阵自相矛盾（HA-01/02 仅 macOS，而 `verify-sidebar-navigation.mjs` 断言 win32） | 拆分为 macOS 真机 = HA-01/02；Windows 真机 = HA-21 + 窗控行真机项 |
| 3 | HA-01/02 期望值只在默认档成立，与 §3 的 zoom/字号矩阵不一致；未说明 DIP / CSS px | 补四组期望表并写明换算口径（截图像素 ÷ devicePixelRatio；zoom 1.5 时左缘仍 16 CSS px = 24 DIP） |
| 4 | HA-18 虚报既有覆盖（SN-09/10/15 未覆盖 ArrowLeft 首尾循环、Home/End、tabIndex、aria-controls） | 改为新增显式断言（ArrowLeft/Right 循环、Home/End、tabIndex 仅选中项为 0、aria-controls、焦点与 aria-selected） |
| 5 | HA-21 过于笼统，遗漏 3 个脚本与 6 个主进程单测桩；`verify-sidebar-navigation.mjs:177` 的 `actions.length===2` 与当前 DOM（1 个 `.create-action`）不一致 | 逐个列名并增加「全量 `npm test` 通过」；把 `actions.length` 差异列为先核对项 |
| 6 | HA-17 只测 darwin 调用，未测非 darwin 不调用、构造参数不含该键、窗口为 null/已销毁 | 补 win32/linux 零调用与构造参数无该键、null/已销毁边界 |
| 7 | `.nav-tab` padding 0 3px→0 2px 无可区分用例 | HA-07 增加 `.nav-tab` 计算 padding-left/right = 2px 断言 |

## 非阻塞建议与处置

| # | 建议 | 处置 |
| --- | --- | --- |
| 1 | `stroke-width` 计算值为 `"2px"` | 改为 `parseFloat(...) === 2` |
| 2 | HA-13 断言对象不明确 | 改为断言 `sidebarFixture.state().chat.newConversationRequested === true` |
| 3 | HA-09 未写明测哪个元素的 `scrollWidth` | 明确 `.nav-tabs` 与各 `.nav-tab .nav-label`，并断言无 `data-overflow` |
| 4 | HA-11 的量法需说明（`nav-group-heading` 盒左缘为 10px） | 写明量「盒左缘 + paddingLeft」 |
| 5 | HA-20「玄墨无投影」无可执行断言 | 增加 `boxShadow === 'none'` 断言 |
| 6 | HA-16 只列 3 个值、HA-17 用被测函数自证 | 给出完整期望表（15 组），HA-17 至少断言一组具体数值 |

## 复审结论

v2 已逐条处置 7 项阻塞与 6 项非阻塞建议。**本记录不代表实现或验收已完成。**
