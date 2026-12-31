# 705 · 选择内容识别界面独立代码审核

2026-12-27　**修复后审核通过。** 初审发现的两处时序问题均已复现并复测，专项浏览器用例 9 项全部通过。审核依据为[已批准的设计稿](../design/import-recognition/index.html)、[方案](705-import-recognition-plan.md)和[用例 R06、R09、R10](705-import-recognition-test-cases.md)。

## 初审发现

1. **高优先级，启动识别期间可能未经确认删除进度。** [识别操作](../src/components/desktop/NovelImportRecognition.tsx#L104)先进入按钮等待状态，首次识别回执到达前，[关闭处理](../src/components/desktop/NovelImportDialog.tsx#L243)仍按待授权视图决定是否直接取消。用 R09 夹具延迟 `classify` 回执，点击「允许识别」后立即按 Esc，确认弹窗数量为 0。释放回执后依次发出 `classify`、`cancel`。应让关闭图标和 Esc 在启动期间都经过确认，撤销关闭后不得排队取消。另需按[设计稿的确认框](../design/import-recognition/index.html#L591)在停止未确认时重申已发出的请求仍可能产生费用。
2. **高优先级，状态查询挂起后可能一直停在旧界面。** [自动查询与手动刷新](../src/components/desktop/NovelImportRecognition.tsx#L117)分别等 `refreshNovelRecognition` 返回才会解除等待。令手动查询和首次自动查询均无回执，桥接端第 6 秒更新为已暂停，故意不推送，后续查询可正常返回。虚拟时间推进至 60 秒后仍仅发出 2 次查询，「正在刷新…」未解除，「继续识别」未出现。状态查询应设等待上限，过期回执失效，继续自动刷新并允许手动重试。超时本身不能作为已停止的凭据。

## 设计和可用性

- [向导](../src/components/desktop/NovelImportWizard.tsx#L519)将待识别和运行中的第 4 步与可勾选表单分开，保留完成后的原有选择逻辑。[步骤概览](../src/components/desktop/NovelImportFrame.tsx#L40)区分分类、核对卷章、暂停中、停止未确认和已暂停。识别失败原因由内容区展示，独立操作错误保留在标题下方。
- [进度组件](../src/components/desktop/NovelImportRecognition.tsx#L68)使用主进程的计数与最近进展时间。首批和卷章阶段不报告百分比。计时位于播报区域之外。[翻页样式](../src/components/desktop/novel-import.css#L524)沿用稿件的 1.85 秒周期，停止时隐藏翻页，减少动态效果时由原有全局规则和本次局部规则共同关闭动画。
- [授权及本地确认](../src/components/desktop/NovelImportRecognition.tsx#L141)展示实际模型、范围和费用说明，停止未确认时不开放重试。本地归类需二次确认，说明附记、章节和默认关闭推断的影响。
- 30 秒无回执阈值已按[设计稿](../design/import-recognition/index.html#L506)增加独立状态文字，避免把变化的秒数放入播报区。页脚复用[首个按钮左对齐规则](../src/components/desktop/novel-import.css#L115)，单个返回操作也有对应的布局测试。

## 修复复核

- 启动时同步绑定提交会话，关闭入口在首次回执前也要求确认。停止未确认的关闭弹窗补充了潜在费用。执行 `node --import tsx --test --test-name-pattern='R09c|R09f' tests/browser/novel-import-recognition.test.ts`，两项均通过。覆盖 Esc 和关闭图标、取消确认、确认删除和计费提醒。
- [只读刷新](../src/lib/desktop/novel-import.ts#L126)设置 4.5 秒上限。用初审完全相同的桥接条件复测，Esc 后出现 1 个确认框，放开回执后仅有 `classify` 命令。挂起两次状态查询后，第 3 次查询恢复了正确的暂停状态，「正在刷新…」消失并出现「继续识别」。
- 执行 `node --import tsx --test tests/browser/novel-import-recognition.test.ts`，9 项通过，0 项失败。R09g 另覆盖无响应查询后丢失完成推送，R10 覆盖玄墨、宣纸、三种窗口和减少动态效果。读屏检查限定为 DOM 状态区域，未使用实际读屏软件试听。

## 证据边界

使用 Node 24、无头 Chrome 和[浏览器测试](../tests/browser/novel-import-recognition.test.ts#L19)中的实际 React 弹窗与合成桥接，在内存中增加上述两种延迟条件。未修改产品或测试源文件，未向外部服务发送数据。该审核只涉及前端，实际书稿、控制器和 Electron 验收单独记录。

## 联测后静态复核

通过。[对话框](../src/components/desktop/NovelImportDialog.tsx#L301)在停止未确认时抑制主进程的提前重试提示，仍保留独立操作错误。[R09c](../tests/browser/novel-import-recognition.test.ts#L125)覆盖失败阶段带重试文案的组合，检查没有错误条、重试或继续入口。[联测脚本](../scripts/verify-import-recognition-recovery.ts)的 `--ui` 路径通过本机桥接连接真实 React 弹窗和控制器，拦截页面网络请求，使用受控模型回执与缩短的超时。原件只读并复核字节一致性，临时目录在退出时清理，输出仅含阶段与统计诊断。该路径不验证外部模型、正式超时时长或作品发布。本次补充仅查阅代码，未读取书稿或重跑测试。
