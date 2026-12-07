/**
 * 小窗口精简档剧情流程提示（docs/621 C6.2）。目标 ≤ 500 估算 token。
 * 完整版（STORY_WORKFLOW_PROMPT）仅在 taskMode 或 W ≥ 49152 时注入。
 */
export const STORY_WORKFLOW_COMPACT_PROMPT = `
## 对话创作：按作者所选子任务推进
从灵感、世界、角色或剧情均可开始；整书创作先 getStoryWorkflow，未启动则 updateStoryWorkflow(expectedVersion=0) 保存简报与规模。
创作资料按本轮主目标准备：作者要正文，就补齐目标章依赖的文风、世界介绍、出场角色、金手指/规则、物品、场景与伏笔；先读已有资料复用，缺什么补什么，不覆盖手工内容。
普通资料一次生成并用原工具保存，不逐字段提问；任务结束用 completeStoryTask 收尾。
已有清楚要求直接执行；只有影响方向的实质歧义才用 askUserQuestion。
所有写入、评分、接受以真实服务端回执为准；回复用作者可读名称。
`
