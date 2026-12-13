// docs/630 design prototype: format tool definitions shared by the selection toolbar (main.js) and table cells (table.js).
/* v7 (user 2026-12-11): text format row above the AI row. Each button wraps the selection in its Markdown markup or,
 * when the selection already has that format, removes it (toggle). */
export const FORMATS = [
  { key: "bold", name: "粗体", node: "StrongEmphasis", mark: "EmphasisMark", open: "**", close: "**", icon: '<path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"/>' },
  { key: "italic", name: "斜体", node: "Emphasis", mark: "EmphasisMark", open: "*", close: "*", icon: '<path d="M19 4h-9M14 20H5M15 4 9 20"/>' },
  { key: "underline", name: "下划线", node: "Underline", mark: "UnderlineMark", open: "<u>", close: "</u>", icon: '<path d="M6 4v6a6 6 0 0 0 12 0V4M4 20h16"/>' },
  { key: "strike", name: "删除线", node: "Strikethrough", mark: "StrikethroughMark", open: "~~", close: "~~", icon: '<path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6M4 12h16"/>' },
  { key: "code", name: "行内代码", node: "InlineCode", mark: "CodeMark", open: "`", close: "`", icon: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>' },
  { key: "highlight", name: "高亮", node: "Highlight", mark: "HighlightMark", open: "==", close: "==", icon: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>' },
  "sep",
  { key: "heading", name: "标题", block: true, icon: '<path d="M6 12h12M6 20V4M18 20V4"/>' },
  { key: "quote", name: "引用", block: true, icon: '<path d="M17 6H3M21 12H8M21 18H8M3 12v6"/>' },
  { key: "bullet", name: "无序列表", block: true, icon: '<path d="M3 12h.01M3 18h.01M3 6h.01M8 12h13M8 18h13M8 6h13"/>' },
  { key: "ordered", name: "有序列表", block: true, icon: '<path d="M10 12h11M10 18h11M10 6h11M4 10h2M4 6h1v4M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>' },
  { key: "task", name: "待办事项", block: true, icon: '<rect x="3" y="5" width="6" height="6" rx="1"/><path d="m3 17 2 2 4-4M13 6h8M13 12h8M13 18h8"/>' },
  "sep",
  { key: "link", name: "链接", node: "Link", icon: '<path d="M9 17H7A5 5 0 0 1 7 7h2M15 7h2a5 5 0 1 1 0 10h-2M8 12h8"/>' },
  { key: "math", name: "行内公式", node: "InlineMath", mark: "InlineMathMark", open: "$", close: "$", icon: '<path d="M18 7V5a1 1 0 0 0-1-1H6.5a.5.5 0 0 0-.4.8l4.5 6a2 2 0 0 1 0 2.4l-4.5 6a.5.5 0 0 0 .4.8H17a1 1 0 0 0 1-1v-2"/>' },
  { key: "clear", name: "清除格式", icon: '<path d="M21 21H8a2 2 0 0 1-1.42-.59l-4-4a2 2 0 0 1 0-2.82l10-10a2 2 0 0 1 2.83 0l6 6a2 2 0 0 1 0 2.82L12.83 21M5.08 11.09l8.83 8.83"/>' },
]
