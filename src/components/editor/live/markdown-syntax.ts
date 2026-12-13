/**
 * docs/630 §4.2: Markdown syntax for the live preview and its format tools.
 * CommonMark + GFM (tables, task lists, strikethrough, autolinks) plus the inline syntax the format toolbar writes:
 * `==highlight==`, `<u>underline</u>`, `$math$`, and `~x~` as strikethrough (marked GFM renders it so).
 * Subscript / Superscript / Emoji (bundled in lang-markdown's `markdownLanguage`) are deliberately not enabled:
 * `~x~` would otherwise parse as subscript, unlike the existing preview.
 */
import { GFM, parser as commonmarkParser, type DelimiterType, type InlineContext, type MarkdownConfig } from "@lezer/markdown"
import type { Tree } from "@lezer/common"

const HighlightDelim: DelimiterType = { resolve: "Highlight", mark: "HighlightMark" }
const SingleTildeDelim: DelimiterType = { resolve: "Strikethrough", mark: "StrikethroughMark" }
/**
 * Paired inline HTML tags render as the same nodes as their Markdown forms, so the format tools can fall back to
 * them where CommonMark flanking rules would break `**`/`*`/`~~` next to CJK text and punctuation (e.g. `前**~~叠~~**后`
 * is not bold). Each tag has its own delimiter type, so `<strong>` never pairs with `**`.
 */
const TAGS: Record<string, DelimiterType> = {}
for (const [tags, resolve, mark] of [
  [["u"], "Underline", "UnderlineMark"], [["strong", "b"], "StrongEmphasis", "EmphasisMark"], [["em", "i"], "Emphasis", "EmphasisMark"],
  [["del", "s"], "Strikethrough", "StrikethroughMark"], [["mark"], "Highlight", "HighlightMark"],
] as const) for (const tag of tags) TAGS[tag] = { resolve, mark }

const space = (s: string) => s === "" || /\s/.test(s)
const punct = (s: string) => /[\p{P}\p{S}]/u.test(s)

export const inlineFormats: MarkdownConfig = {
  defineNodes: ["Highlight", "HighlightMark", "Underline", "UnderlineMark", "InlineMath", "InlineMathMark"],
  parseInline: [
    {
      name: "Highlight",
      parse(cx: InlineContext, next: number, pos: number) {
        if (next !== 61 /* = */ || cx.char(pos + 1) !== 61 || cx.char(pos + 2) === 61 || cx.char(pos - 1) === 61) return -1
        const before = cx.slice(pos - 1, pos), after = cx.slice(pos + 2, pos + 3)
        return cx.addDelimiter(HighlightDelim, pos, pos + 2, !space(after), !space(before))
      },
    },
    {
      name: "FormatTag",
      before: "HTMLTag",
      parse(cx: InlineContext, next: number, pos: number) {
        if (next !== 60 /* < */) return -1
        const m = /^<(\/?)([a-z]+)>/.exec(cx.slice(pos, Math.min(cx.end, pos + 10)))
        const type = m && TAGS[m[2]]
        if (!m || !type) return -1
        return cx.addDelimiter(type, pos, pos + m[0].length, !m[1], !!m[1])
      },
    },
    {
      name: "InlineMath",
      parse(cx: InlineContext, next: number, pos: number) {
        // `$x$`: no space just inside either `$`, not across lines, `$$` is not math. `\$` never reaches here (the
        // Escape parser consumes it), so `\\$x$` (escaped backslash) is math.
        if (next !== 36 /* $ */ || cx.char(pos + 1) === 36 || cx.char(pos + 1) === 32 || cx.char(pos - 1) === 36) return -1
        for (let i = pos + 1; i < cx.end; i++) {
          const c = cx.char(i)
          if (c === 10) return -1
          if (c === 92) { i++; continue }
          if (c === 36) {
            if (i === pos + 1 || cx.char(i - 1) === 32 || cx.char(i + 1) === 36) return -1
            return cx.addElement(cx.elt("InlineMath", pos, i + 1, [cx.elt("InlineMathMark", pos, pos + 1), cx.elt("InlineMathMark", i, i + 1)]))
          }
        }
        return -1
      },
    },
    {
      name: "SingleTildeStrike",
      before: "Strikethrough",
      parse(cx: InlineContext, next: number, pos: number) {
        if (next !== 126 /* ~ */ || cx.char(pos + 1) === 126 || cx.char(pos - 1) === 126) return -1
        const before = cx.slice(pos - 1, pos), after = cx.slice(pos + 1, pos + 2)
        const sBefore = space(before), sAfter = space(after), pBefore = punct(before), pAfter = punct(after)
        return cx.addDelimiter(SingleTildeDelim, pos, pos + 1,
          !sAfter && (!pAfter || sBefore || pBefore), !sBefore && (!pBefore || sAfter || pAfter))
      },
    },
  ],
}

/** Extensions shared by the CodeMirror language and the standalone parser (identical node names). */
export const markdownExtensions = [GFM, inlineFormats]

const standalone = commonmarkParser.configure(markdownExtensions)

/** Parses Markdown text (LF line breaks) with the live-preview syntax; used by the Monaco-side format tools and tests. */
export function parseMarkdown(text: string): Tree {
  return standalone.parse(text)
}

/** Inline formatting node names that the format tools and 清除格式 understand. */
export const INLINE_NODES = ["StrongEmphasis", "Emphasis", "Underline", "Strikethrough", "InlineCode", "Highlight", "InlineMath", "Link"] as const
