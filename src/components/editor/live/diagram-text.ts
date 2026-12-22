/**
 * docs/630 WYS-15 (design v17): text-only helpers for Markdown (Mermaid) diagrams — kind names, error text and the
 * 插入图表 templates. Kept apart from `diagram.ts` so nothing here loads Mermaid. Template texts are generic
 * placeholders for the author to replace.
 */
export const DIAGRAM_KINDS: readonly { key: string; name: string; head: RegExp }[] = [
  { key: "flowchart", name: "流程图", head: /^(flowchart|graph)\b/ }, { key: "sequence", name: "时序图", head: /^sequenceDiagram\b/ },
  { key: "block", name: "线框图", head: /^block(-beta)?\b/ }, { key: "mindmap", name: "思维导图", head: /^mindmap\b/ },
  { key: "timeline", name: "时间线", head: /^timeline\b/ }, { key: "state", name: "状态图", head: /^stateDiagram/ },
  { key: "class", name: "类图", head: /^classDiagram\b/ }, { key: "er", name: "关系图", head: /^erDiagram\b/ },
  { key: "gantt", name: "甘特图", head: /^gantt\b/ }, { key: "pie", name: "饼图", head: /^pie\b/ },
]

/** Chinese name of a diagram from its first line after the YAML frontmatter (`---` … `---`) and comments; 「图表」 when unknown. */
export function kindName(source: string): string {
  let lines = source.replace(/\r\n?/g, "\n").split("\n").map(l => l.trim())
  const open = lines.findIndex(l => l)
  if (lines[open] === "---") {
    const close = lines.indexOf("---", open + 1)
    lines = close < 0 ? [] : lines.slice(close + 1)
  }
  const head = lines.find(l => l && !l.startsWith("%%")) ?? ""
  if (/^textmate\s+flowchart\s+(?:LR|RL|TD|TB|BT)$/u.test(head) && repairFlowchartLabels(source)) return "流程图"
  return DIAGRAM_KINDS.find(k => k.head.test(head))?.name ?? "图表"
}

/** Error text shown under a diagram whose source does not parse. */
export function diagramErrorText(error: unknown): string {
  const lines = String((error as { message?: unknown })?.message ?? error ?? "").split("\n").filter(Boolean)
  const at = /line (\d+)/i.exec(lines.find(l => /line \d+/i.test(l)) ?? "")?.[1]
  if (at) return `图表源码第 ${at} 行有语法错误`
  return "图表语法有误" + (lines[0] && !/^Parse error/i.test(lines[0]) ? `：${lines[0].slice(0, 80)}` : "")
}

export interface DiagramTemplate { key: string; name: string; desc: string; source: string }

export const DIAGRAM_TEMPLATES: readonly DiagramTemplate[] = [
  { key: "flowchart", name: "流程图", desc: "步骤、判断与分支",
    source: "flowchart LR\n  A[开始] --> B{条件成立？}\n  B -->|是| C[执行步骤]\n  B -->|否| D[另一条路]\n  C --> E[结束]\n  D --> E" },
  { key: "sequence", name: "时序图", desc: "角色之间的往来",
    source: "sequenceDiagram\n  participant 甲\n  participant 乙\n  甲->>乙: 提出请求\n  乙-->>甲: 给出答复\n  Note over 甲,乙: 补充说明" },
  { key: "block", name: "线框图", desc: "界面或版面的分区布局",
    source: "block\n  columns 3\n  header[\"顶栏：标题 · 搜索\"]:3\n  side[\"侧栏\"] main[\"主要内容\"]:2\n  footer[\"底栏\"]:3" },
  { key: "mindmap", name: "思维导图", desc: "从一个中心向外展开",
    source: "mindmap\n  root((中心主题))\n    分支一\n      细节\n    分支二\n    分支三" },
  { key: "timeline", name: "时间线", desc: "按时间排列的事件",
    source: "timeline\n  title 时间线标题\n  第一阶段 : 事件一\n  第二阶段 : 事件二 : 事件三\n  第三阶段 : 事件四" },
]

const unsafeFallback = /[<%;#&\x60\p{Cf}]|(?:javascript|data|vbscript)\s*:|^\s*(?:click|linkStyle|style|classDef|class|callback)\b/imu

/** A simple rectangular grid, without subgraphs, edges or directives. */
export function repairBlockLabels(source: string): string | undefined {
  if (source.length > 12000 || unsafeFallback.test(source)) return
  const [head, columns, ...rows] = source.trim().split(/\r?\n/u)
  if (head !== "block-beta" || !/^columns [1-9]$/u.test(columns) || rows.length < 2 || rows.length > 32) return
  const grid = rows.map(row => row.trim().split(/[ \t]+(?=[A-Z]\d{0,3}\[)/u))
  const width = grid[0].length
  if (width === 1 ? rows.length < Number(columns.at(-1)) : width !== Number(columns.at(-1))) return
  if (grid.some(row => row.length !== width)) return
  const names = new Set<string>()
  for (const row of grid.flat()) {
    const cell = /^[ \t]*([A-Z]\d{0,3})\[([\p{Script=Han}\d· 、，（）-]{1,160})\][ \t]*$/u.exec(row)
    if (!cell || !/\p{Script=Han}/u.test(cell[2]) || names.has(cell[1])) return
    names.add(cell[1])
  }
  return source.replace(/\[([^\]\r\n]+)\]/gu, '["$1"]')
}

/** A declaration's colon is not a message delimiter. Leave every message
 * verbatim, including implicit recipients named only by an arrow. */
function repairColonDeclarations(source: string, lines: string[]) {
  const names = new Set<string>()
  let messages = 0
  for (const line of lines) {
    const decl = /^[ \t]*参与者:[ \t]+([A-Za-z]?\p{Script=Han}{1,32})[ \t]*$/u.exec(line)
    if (decl) {
      if (messages || names.has(decl[1])) return
      names.add(decl[1])
    } else {
      if (names.size < 2 || !/^[ \t]*[A-Za-z]?\p{Script=Han}{1,32}--?>>[A-Za-z]?\p{Script=Han}{1,32}:[ \t]*[\p{Script=Han}\d·、，：。！？“”（）][\p{Script=Han}\d·、，：。！？“”（） ]{0,511}[ \t]*$/u.test(line)) return
      messages++
    }
  }
  if (messages) return source.replace(/^([ \t]*)参与者:(?=[ \t])/gmu, "$1participant")
}

// A translated prefix is only unambiguous when the next plain message
// reverses the exact endpoints. Preserve punctuation inside the message.
function repairPrefixedMessage(source: string, lines: string[]) {
  if (lines.length < 2) return
  const first = /^([ \t]*)参与者：(\p{Script=Han}{1,32})(--?>>)(\p{Script=Han}{1,32})：/u.exec(lines[0])
  if (!first || first[2] === first[4]) return
  const prefix = first[1] + first[2] + first[3] + first[4] + ":"
  for (const [i, raw] of lines.entries()) {
    if (raw.length > 1024) return
    const line = i ? raw : prefix + raw.slice(first[0].length)
    const match = /^[ \t]*(\p{Script=Han}{1,32})--?>>(\p{Script=Han}{1,32}):/u.exec(line)
    if (!match || match[1] === "参与者" || match[2] === "参与者") return
    if (!/^[\p{Script=Han}\d·、，：。！？“”（） ]{1,512}$/u.test(line.slice(match[0].length).trim())) return
    if (i === 1 && (match[1] !== first[4] || match[2] !== first[2])) return
  }
  return source.replace(first[0], prefix)
}

/** Render an isolated narrative sentence as a note, without attributing
 * speech or direction to either party. Never rewrite a message body. */
export function repairSequenceParticipants(source: string): string | undefined {
  if (source.length > 24000 || unsafeFallback.test(source)) return
  const [head, ...lines] = source.trim().split(/\r?\n/u)
  if (head.trim() !== "sequenceDiagram") return
  if (/^[ \t]*参与者：/u.test(lines[0])) return repairPrefixedMessage(source, lines)
  if (/^[ \t]*参与者:/u.test(lines[0])) return repairColonDeclarations(source, lines)
  if (lines.length === 3 && /^\p{Script=Han}[\p{Script=Han}，、]{1,255}。$/u.test(lines[2])) {
    const alias = /^participant[ \t]+(\p{Script=Han}{1,32})[ \t]+as[ \t]+\p{Script=Han}{1,64}$/u
    const left = alias.exec(lines[0])?.[1], right = alias.exec(lines[1])?.[1]
    if (left && right && left !== right) return source.replace(lines[2], "Note over " + left + "," + right + ": " + lines[2])
    return
  }
  const participants = new Set<string>()
  let messages = 0, changed = false
  for (const raw of lines) {
    const line = raw.trim()
    if (!line) continue
    if (line.length > 1024) return
    const decl = /^(参与者|participant)[ \t]+([\p{L}\p{N}_·]+)(?:[ \t]+as[ \t]+[\p{L}\p{N}_· （）()]+)?$/u.exec(line)
    if (decl) {
      if (messages || participants.has(decl[2])) return
      participants.add(decl[2])
      if (decl[1] === "参与者") changed = true
    } else {
      if (!/^[\p{L}\p{N}_·]+[ \t]*--?>>[ \t]*[\p{L}\p{N}_·]+[ \t]*:[^>{}\r\n]+$/u.test(line)) return
      messages++
    }
  }
  if (changed && messages) return source.replace(/^([ \t]*)参与者(?=[ \t])/gmu, "$1participant")
}

/** Only replace the closing delimiter of a quoted edge or rectangle.
 * Check the whole chain grammar, preserving all indentation and IDs. */
function repairEdgeClose(source: string, fullWidth = false): string | undefined {
  const repaired = fullWidth
    ? source.replace(/(\["[^"\\|\[\]［］\r\n]+")］(?=[ \t]*(?:-->|$))/gmu, "$1]")
    : source.replace(/((?:-->|---|-\.->|==>)\|"[^"\\|\[\]\r\n]+")\](?=[ \t]+[A-Za-z_])/gu, "$1|")
  if (repaired === source) return
  const labels = new Map<string, string>()
  for (const raw of repaired.trim().split(/\r?\n/u).slice(1)) {
    const line = raw.trim()
    if (!line) continue
    if (line.length > 1024) return
    const nodes = fullWidth ? line.split(/[ \t]*-->[ \t]*/u)
      : line.split(/[ \t]+(?:-->|---|-\.->|==>)(?:\|(?:"[^"\\|\[\]]+"|[^"\\|\[\]]+)\|)?[ \t]+/u)
    if (nodes.length < 2) return
    for (const token of nodes) {
      const node = /^([A-Za-z_]\w*)(?:\["([^"\\|\[\]]+)"\])?$/u.exec(token)
      if (!node) return
      if (node[2]) {
        if (labels.has(node[1]) && labels.get(node[1]) !== node[2]) return
        labels.set(node[1], node[2])
      }
    }
  }
  return repaired
}

/** A split pair of arrowheads is recoverable only between complete
 * rectangles. Keep the normal ban on all other less-than signs. */
function repairSplitArrow(source: string): string | undefined {
  const mark = /\]<--[ \t]+-->(?=[ \t]+[A-Za-z_]\w*\[)/gu
  const plain = source.replace(mark, "] -->")
  if (plain === source || unsafeFallback.test(plain)) return
  const labels = new Map<string, string>()
  for (const row of plain.trim().split(/\r?\n/u).slice(1)) {
    if (!row.trim()) continue
    if (row.length > 1024) return
    const chain = row.trim().split(/[ \t]+-->[ \t]+/u)
    if (chain.length < 2) return
    for (const token of chain) {
      const node = /^([A-Za-z_]\w*)(?:\[([\p{L}\p{N} ·、，。-]{1,160})\])?$/u.exec(token)
      if (!node) return
      if (node[2]) {
        if (labels.has(node[1]) && labels.get(node[1]) !== node[2]) return
        labels.set(node[1], node[2])
      }
    }
  }
  return source.replace(mark, "] <-->")
}

// Plain rectangles only. The fixed break between the two halves of a
// label is converted to text, never passed to the renderer as markup.
function repairPlainRectangles(source: string): string | undefined {
  if (unsafeFallback.test(source.replaceAll("<br>", ""))) return
  const localized = source.includes("】")
  if (localized && (source.includes("<br>") || source.includes("]]"))) return
  const labels = new Map<string, string>()
  const lines = source.split(/\r?\n/u)
  const branches = new Map<string, Set<string>>()
  let extraClose: { from: string; to: string; line: number } | undefined
  let changed = false
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]
    if (!line.trim()) continue
    if (line.length > 1024) return
    const sides = line.trim().split(/[ \t]+-->[ \t]+/u)
    if (sides.length !== 2) return
    for (const [index, token] of sides.entries()) {
      const extra = /^([A-Za-z_]\w*)\]$/u.exec(token)
      if (extra) {
        if (localized || !index || !labels.has(extra[1])) return
        lines[i] = lines[i].replace(/\](?=[ \t]*$)/u, "")
        changed = true
        continue
      }
      const doubleClose = index === 1 && token.endsWith("]]")
      const rectangle = doubleClose ? token.slice(0, -1) : token.replace(/】$/u, "]")
      const node = /^([A-Za-z_]\w*)(?:\[([\p{L}\p{N} ：、，。/-]{1,160})\](?:<br>([\p{L}\p{N} ：、，。/-]{1,160})\])?)?$/u.exec(rectangle)
      if (!node) return
      if (token.endsWith("】")) {
        lines[i] = lines[i].replace(token, rectangle)
        changed = true
      }
      const [, id, first, second] = node
      if (!first) continue
      // A slash on a rectangle boundary changes the Mermaid node shape.
      if (!first.trim() || first.trim().startsWith("/") || first.trim().endsWith("/") ||
          second !== undefined && !second.trim()) return
      const label = second ? first + "\n" + second : first
      if (labels.has(id) && labels.get(id) !== label) return
      labels.set(id, label)
      if (index === 1 && !second) {
        const from = sides[0].split("[", 1)[0]
        if (doubleClose) {
          if (extraClose) return
          extraClose = { from, to: id, line: i }
        } else {
          if (!branches.has(from)) branches.set(from, new Set())
          branches.get(from)!.add(id)
        }
      }
      if (second) {
        lines[i] = lines[i].replace(token, id + '["' + label + '"]')
        changed = true
      }
    }
  }
  if (extraClose) {
    const { from, to, line } = extraClose
    const siblings = branches.get(from)
    if (changed || !siblings || ![...siblings].some(id => id !== to)) return
    lines[line] = lines[line].replace(/\](?=[ \t]*$)/u, "")
    changed = true
  }
  const repaired = lines.join("\n")
  if (changed && !unsafeFallback.test(repaired)) return repaired
}

/** A display-only fallback after a Mermaid syntax error. */
export function repairFlowchartLabels(source: string): string | undefined {
  if (source.length > 24000) return
  const [first, ...lines] = source.trim().split(/\r?\n/u)
  const header = first.replace(/^textmate[ \t]+(?=flowchart\s)/u, "")
  if (!/^(?:graph|flowchart)\s+(?:LR|RL|TD|TB|BT)$/u.test(header.trim())) return
  const localized = /\[[\p{L}\p{N} ：、，。/-]{1,160}】(?=[ \t]*(?:-->|$))/mu.test(source)
  if (header === first && (source.includes("]<br>") || localized || /-->[ \t]+[A-Za-z_]\w*(?:\[[^\[\]\r\n]+\])?\][ \t]*$/mu.test(source))) {
    return repairPlainRectangles(source.trim())
  }
  if (unsafeFallback.test(source)) return header === first ? repairSplitArrow(source) : undefined
  if (source.includes('"］')) return header === first ? repairEdgeClose(source, true) : undefined
  if (/\|"[^"\\|\[\]\r\n]+"\]/u.test(source)) return repairEdgeClose(source)
  const names = new Map<string, string>()
  const people = new Map<string, string>()
  const labels = new Map<string, string>()
  function label(id: string, text: string) {
    if (labels.has(id) && labels.get(id) !== text) return
    labels.set(id, text)
    return id + "[" + text + "]"
  }
  const used = new Set(source.match(/[A-Za-z_]\w*/gu))
  let seq = 0, changed = header !== first

  function node(token: string) {
    // Keep one synthetic ID per original identifier, never per display
    // name. Even a Latin prefix (e.g. B同学) can be part of the identifier.
    if (source.includes("·")) {
      const person = /^([\p{Script=Han}A-Za-z0-9_]+(?:·[\p{Script=Han}A-Za-z0-9_]+)*)(?:\[(?:"([^"\[\]\\|]+)"|([^"\[\]\\|]+))\])?$/u.exec(token)
      if (person && /\p{Script=Han}/u.test(person[1])) {
        const key = person[1]
        if (!people.has(key)) {
          do { seq++ } while (used.has("person" + seq))
          people.set(key, "person" + seq)
        }
        changed = true
        return label(people.get(key)!, '"' + (person[2] ?? person[3] ?? key) + '"')
      }
    }
    // Two plain pieces of a single rectangular label, separated by a comma.
    const pair = /^([A-Za-z_]\w*)\["([\p{L}\p{N} ·、，。-]{1,160})"(,[ \t]*)"([\p{L}\p{N} ·、，。-]{1,160})"\]$/u.exec(token)
    if (pair) {
      changed = true
      return label(pair[1], '"' + pair[2] + pair[3] + pair[4] + '"')
    }
    // A fully quoted rectangular label has an unambiguous opening bracket.
    if (/^[A-Za-z_]\w*\["[^"\\|\[\]{}]+"\}$/u.test(token)) {
      token = token.slice(0, -1) + "]"
      changed = true
    }
    const anonymous = /^"([^"]+)"$/u.exec(token)
    if (anonymous) {
      const name = anonymous[1]
      if (!names.has(name)) {
        do { seq++ } while (used.has("quoted" + seq))
        names.set(name, "quoted" + seq)
      }
      changed = true
      return names.get(name) + "[" + token + "]"
    }
    if (/^[A-Za-z_]\w*\["[^"\\]+"\]\)$/u.test(token)) {
      token = token.slice(0, -1)
      changed = true
    }
    const named = /^([A-Za-z_]\w*)\s*("[^"]+")$/u.exec(token)
    if (named) {
      changed = true
      return label(named[1], named[2])
    }
    if (/^[A-Za-z_]\w*(?:\["(?:[^"\\]|\\")+"\])?$/u.test(token)) {
      if (token.includes('\\"')) changed = true
      const at = token.indexOf("[")
      if (at < 0) return token
      return label(token.slice(0, at), token.slice(at + 1, -1).replaceAll('\\"', "#quot;"))
    }
  }

  const result = [header]
  for (let i = 0; i < lines.length; i++) {
    const indent = /^[ \t]*/u.exec(lines[i])![0]
    let line = lines[i].trim()
    if (!line) continue
    // A dangling edge label can only be completed by one plain destination.
    // Never join a second edge, a directive or a blank line.
    if (/\s(?:-->|---|-\.->|==>)\|[^|]+\|$/u.test(line)) {
      const next = lines[++i]?.trim()
      if (!next || !/^[A-Za-z_]\w*(?:\["[^"\\]+"\])?$/u.test(next)) return
      line += " " + next
      changed = true
    }
    if (line.length > 1024) return
    // Keep directions and link styles verbatim, including dotted links.
    // In a labelled edge the final pipe already separates a quoted node.
    // Only split a compact link between two complete, plain identifiers.
    // Never take a trailing hyphen from an identifier or infer an arrow.
    const compact = /^([\p{Script=Han}A-Za-z0-9_·]+)(-->\|[\p{Script=Han}、，A-Za-z0-9_·]+\|)([\p{Script=Han}A-Za-z0-9_·]+)$/u.exec(line)
    if (compact) line = compact.slice(1).join(" ")
    const spaced = line.replace(/\|(?="[^"]+"$)/u, "| ")
    const edge = /^(.+?)\s+((?:-->|---|-\.->|==>)(?:\|[^|]+\|)?|--\s+(?:"[^"]+"|[\p{Script=Han}、，]+)\s+-->|-\.\s*"[^"]+"\s*\.->)\s+(.+)$/u.exec(spaced)
    if (!edge) return
    const from = node(edge[1]), to = node(edge[3])
    if (!from || !to) return
    const link = edge[2].replace(/\|([^|]+)\|/u, (part, label: string) => {
      if (!label.includes('"') || /^"[^"]+"$/u.test(label)) return part
      changed = true
      // Keep paired quotes around words. Only discard a single orphan
      // delimiter at the end of an otherwise unquoted label.
      if (/^[^"\\]+"$/u.test(label)) return "|" + label.slice(0, -1) + "|"
      const inner = /^"(?:[^"\\]|\\")+"$/u.test(label) ? label.slice(1, -1) : label
      return '|"' + inner.replace(/\\?"/gu, "#quot;") + '"|'
    })
    result.push(indent + from + " " + link + " " + to)
  }
  return changed && result.length > 1 ? result.join("\n") : undefined
}
