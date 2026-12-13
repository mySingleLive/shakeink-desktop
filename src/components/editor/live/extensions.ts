/**
 * docs/630 §4.2: CodeMirror extensions of the live preview. The language is `commonmarkLanguage` configured with the
 * live-preview syntax (`markdownExtensions`: GFM + ==, <u>, $, ~x~), not `markdownLanguage`: its Subscript /
 * Superscript / Emoji would parse `~x~` as subscript, unlike the existing preview.
 */
import { EditorView, drawSelection } from "@codemirror/view"
import type { Extension } from "@codemirror/state"
import { commonmarkLanguage, markdown } from "@codemirror/lang-markdown"
import { markdownExtensions } from "./markdown-syntax"
import { livePreview } from "./decorations"
import { liveKeymap } from "./keymap"

export function liveLanguage(): Extension {
  // Our own keymap replaces the bundled one; HTML tag completion and URL-paste-as-link stay off (paste is plain, §4.7).
  return markdown({ base: commonmarkLanguage, extensions: markdownExtensions, addKeymap: false, completeHTMLTags: false, pasteURLAsLink: false })
}

export function liveExtensions(options: { ariaLabel?: string } = {}): Extension[] {
  return [
    liveLanguage(),
    liveKeymap(),
    drawSelection(),
    livePreview(),
    EditorView.lineWrapping,
    EditorView.editorAttributes.of({ class: "cm-live" }),
    EditorView.contentAttributes.of({ "aria-label": options.ariaLabel ?? "Markdown 编辑器" }),
  ]
}
