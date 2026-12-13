/**
 * docs/630 §4.2 (review round 2 N-M1): line endings. CodeMirror counts a line break as one character; the stored
 * Markdown may use CRLF. These helpers convert offsets between the source string and its LF form so comments, AI
 * selections, split-view mapping and Monaco edits stay on the same characters.
 */
export type EolKind = "lf" | "crlf" | "mixed"

export function detectEol(text: string): EolKind {
  let crlf = 0, lf = 0
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) {
    if (i > 0 && text[i - 1] === "\r") crlf++
    else lf++
  }
  return crlf && lf ? "mixed" : crlf ? "crlf" : "lf"
}

export const toLf = (text: string) => text.replace(/\r\n/g, "\n")

/** LF offset → source offset. */
export function toSource(source: string, lfPos: number): number {
  if (!source.includes("\r\n")) return Math.min(lfPos, source.length)
  let lf = 0, i = 0
  while (i < source.length && lf < lfPos) {
    i += source[i] === "\r" && source[i + 1] === "\n" ? 2 : 1
    lf++
  }
  return i
}

/** Source offset → LF offset (an offset between `\r` and `\n` maps to before the line break). */
export function fromSource(source: string, srcPos: number): number {
  if (!source.includes("\r\n")) return Math.min(srcPos, source.length)
  let pairs = 0
  for (let i = source.indexOf("\r\n"); i >= 0 && i < srcPos; i = source.indexOf("\r\n", i + 2)) pairs++
  return srcPos - pairs
}
