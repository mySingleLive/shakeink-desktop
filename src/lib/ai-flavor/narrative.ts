import { GFM, parser } from "@lezer/markdown"
import { quotations } from "./core"

// A visible, editable preference in the existing single-item refinement field.
export const narrativePreference = "叙事深改"

export function requestsNarrativeEdit(instruction = "") {
  return instruction.split(/[\r\n\u0085\u2028\u2029]/u, 1)[0].trim() === narrativePreference
}

const markdown = parser.configure(GFM)
const lineBreak = /[\r\n\u0085\u2028\u2029]/u
export const hasWords = (text: string) => /\p{L}/u.test(text)

// Ignore protected syntax only when choosing an editing direction. Preserve
// line boundaries even if the protected code or speech runs across them.
export function narrative(text: string) {
  let prose = text
  if (/[\[<\x60]|https?:\/\/|www\.|^ {4}|^\t|^ *~~~/imu.test(text)) {
    let offset = 0
    prose = ""
    markdown.parse(text).iterate({
      enter({ name, from, to }) {
        if (!/^(?:Link|Image|LinkReference|Autolink|URL|InlineCode|FencedCode|CodeBlock)$/u.test(name)) return
        // GFM may include the next Chinese sentence in a bare URL.
        const fragment = text.slice(from, to)
        const stop = name === "URL" ? fragment.search(/[，。；！？：]/u) : -1
        prose += text.slice(offset, from) + (lineBreak.test(fragment) ? "\n" : " ")
        offset = stop < 0 ? to : from + stop
        return false
      },
    })
    prose += text.slice(offset)
  }
  const quotes = quotations(prose, [])
  const lines: string[][] = [[]]
  const append = (part: string) => {
    const [first, ...rest] = part.split(lineBreak)
    lines.at(-1)!.push(first)
    for (const next of rest) lines.push([next])
  }
  let cursor = 0
  for (const speech of quotes) {
    const start = prose.indexOf(speech, cursor)
    append(prose.slice(cursor, start))
    if (lineBreak.test(speech)) lines.push([])
    cursor = start + speech.length
  }
  append(prose.slice(cursor))
  return { lines, speech: quotes.length > 0, editable: lines.some(line => line.some(hasWords)) }
}

export function canRefineNarrative(original:string, current:string) {
  return !!current.trim() && narrative(original).editable && narrative(current).editable
}
