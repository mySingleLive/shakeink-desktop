import { Lexer, walkTokens } from "marked"

export const CHARACTER_BIO_LIMIT = 80
export const CHARACTER_DESCRIPTION_LIMIT = 2000

export const CHARACTER_BIO_GUIDE =
  `角色简介用一句话点出身份、处境与目标，建议 30–60 字，最多 ${CHARACTER_BIO_LIMIT} 字。单行纯文本，不写标题、列表或 Markdown。`
export const CHARACTER_DESCRIPTION_GUIDE =
  `人物描述写成详尽的 Markdown，建议 600–1200 字，含格式最多 ${CHARACTER_DESCRIPTION_LIMIT} 字。用具体言行、关键选择和代价写出性格反差、动机、关系与变化，避免复述简介或堆砌标签。` +
  "至少用两个独立成行的 ## 小标题分节，用 **加粗** 突出关键细节。用列表梳理行动、用表格对照转折，或用引用块呈现代表性对白，三者至少选一种。"

// Keep existing and customized templates intact while applying the same rules on every generation.
export const CHARACTER_WRITING_GUIDE =
  `每位主角、配角和反派均须填写两个字符串字段。\nbio 的${CHARACTER_BIO_GUIDE}\npersonality 的${CHARACTER_DESCRIPTION_GUIDE}\n在 JSON 字符串中正确转义换行和双引号。`

export function withCharacterWritingGuide(prompt: string) {
  return prompt.includes(CHARACTER_WRITING_GUIDE) ? prompt : prompt + "\n\n" + CHARACTER_WRITING_GUIDE
}

// Punctuation can leave literal ** in Chinese prose. Match the editor's Markdown
// parser and count visible prose once, excluding headings, markup and code.
export function characterProse(value: string) {
  const blocks = Lexer.lex(value)
  let emphasized = false, structured = false, letters = 0
  walkTokens(blocks.filter(t => t.type !== "heading"), token => {
    if (token.type === "strong") emphasized = true
    if (token.type === "list" || token.type === "table" || token.type === "blockquote") structured = true
    if (token.type === "text" && !token.tokens) letters += token.text.match(/[\p{L}\p{N}]/gu)?.length ?? 0
  })
  return { blocks, rich: emphasized && structured, letters }
}
