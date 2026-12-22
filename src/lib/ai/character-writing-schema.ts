import { Lexer } from "marked"
import { z } from "zod"
import {
  CHARACTER_BIO_GUIDE, CHARACTER_BIO_LIMIT, CHARACTER_DESCRIPTION_GUIDE, CHARACTER_DESCRIPTION_LIMIT, characterProse,
} from "./character-writing"

// Only AI-written fields pass through these checks. Manual edits keep their existing limits.
function isBrief(value: string) {
  if (!value.isWellFormed() || !/[\p{L}\p{N}]/u.test(value) || Array.from(value).length > CHARACTER_BIO_LIMIT) return false
  if (/[\r\n\u2028\u2029]|(?:[。！？!?]+|\.\s+)\s*[“‘「『"]?[\p{L}\p{N}]/u.test(value)) return false
  const blocks = Lexer.lex(value)
  return blocks.length === 1 && blocks[0].type === "paragraph" && blocks[0].tokens?.every(t => t.type === "text")
}

function isDetailed(value: string) {
  if (value.length > CHARACTER_DESCRIPTION_LIMIT || !value.isWellFormed()) return false
  const { blocks, rich, letters } = characterProse(value)
  const sections = blocks.filter(t => t.type !== "space")
  const headings = sections.filter(t => t.type === "heading" && t.text.trim())
  if (headings.length < 2) return false
  for (const [i, block] of sections.entries()) {
    if (block.type !== "heading") continue
    const next = sections[i + 1]
    if (!block.text.trim() || !next || (next.type === "heading" && next.depth <= block.depth)) return false
  }
  return rich && letters >= 120
}

export const generatedCharacterFields = {
  bio: z.string({ error: CHARACTER_BIO_GUIDE }).trim().refine(isBrief, CHARACTER_BIO_GUIDE).describe(CHARACTER_BIO_GUIDE),
  personality: z.string({ error: CHARACTER_DESCRIPTION_GUIDE })
    .refine(isDetailed, CHARACTER_DESCRIPTION_GUIDE + "正文至少写出 120 字实质内容。")
    .describe(CHARACTER_DESCRIPTION_GUIDE),
}

// The preview accepts other draft fields as before and leaves their interpretation to the form.
export const characterDraftSchema = z.looseObject(generatedCharacterFields)
