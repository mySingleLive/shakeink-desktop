import { CHARACTER_BIO_LIMIT, CHARACTER_DESCRIPTION_LIMIT, characterProse } from '../../src/lib/ai/character-writing'

const heading = /^#{1,6}[ \t]+/mu
const hasProse = (text: string) => /[\p{L}\p{N}]/u.test(text.replace(/^#{1,6}[ \t]+.*$/gmu, ''))
const plainText = (text: string) => text
  .replace(/!?\[([^\]\n]*)\]\([^)]*\)/gu, '$1')
  .replace(/<[^<>\n]*>/gu, '')
  .replace(/[#*`~_|<>[\]\\]/gu, '')
  .trim()

/** Older copies may start with a heading, a name on its own or a list.
 * Prefer a complete sentence, then a clause. Keep Unicode characters whole. */
function synopsis(text: string): string {
  const lines = text.split(/\r\n?|[\n\u2028\u2029]/u).map(line => line.trim())
  const prose = lines.filter(line => line && !/^(?:#{1,6}\s|[|`~])/u.test(line))
  const label = /^(?:角色简介|人物简介|简介)\s*[：:]\s*/u
  const line = prose.find(line => label.test(line)) ?? prose.find(line => /[。！？]/u.test(line)) ?? prose[0] ?? ''
  const plain = plainText(line).replace(label, '').replace(/^(?:(?:[-+]|\d+[.)])\s+)+/u, '').trim()
  const sentence = plain.match(/^.*?(?:[。！？!?]+[”’」』]?|\.(?=\s|$))/u)?.[0] ?? plain
  const chars = Array.from(sentence)
  if (chars.length <= CHARACTER_BIO_LIMIT) return sentence
  const head = chars.slice(0, CHARACTER_BIO_LIMIT - 1).join('')
  const clause = head.replace(/[,，；;、][^,，；;、]*$/u, '')
  return clause && clause !== head ? clause + '。' : head.trimEnd() + '…'
}

/** Only needed for older or source-only material. Shorten a paragraph as
 * plain text rather than cutting through a table, fence or inline markup.
 * The complete source document remains in the import record. */
function excerpt(text: string, limit: number): string {
  if (text.length <= limit) return text
  const first = text.slice(0, limit)
  const whole = first.slice(0, Math.max(0, first.lastIndexOf('\n\n'))).trimEnd()
  if (whole.length >= limit * 0.75 && hasProse(whole) && !/^(?:```|~~~)/mu.test(whole) &&
    !/^#{1,6}\s[^\n]*$/u.test(whole.split('\n').at(-1)!)) return whole
  const title = first.match(/^#{1,6}[ \t]+[^\n]{1,60}\n+/u)?.[0] ?? ''
  const prose = plainText(first.slice(title.length).replace(/^#{1,6}[ \t]+.*$/gmu, ''))
  const end = Math.max(prose.lastIndexOf('。'), prose.lastIndexOf('！'), prose.lastIndexOf('？'))
  if (end >= 0) return title + prose.slice(0, end + 1)
  return title + prose.slice(0, limit - title.length - 1).replace(/[\uD800-\uDBFF]$/u, '') + '…'
}

const sideDetails = [
  ['habits', '习惯'], ['dialogueStyle', '言谈'], ['catchphrase', '口头禅'],
  ['desires', '愿望'], ['fears', '顾虑'], ['backstory', '过往'], ['growthArc', '变化'],
  ['abilities', '能力'], ['occupation', '身份'], ['appearance', '外貌'],
] as const

/** Project only the two editable fields. Never change raw documents, quotes,
 * author decisions, intermediate drafts or the other native fields. */
export function importCharacterWriting(name: string, text: string, facts: Record<string, string>) {
  const bio = synopsis(text) || synopsis(facts.occupation ?? '') || synopsis(name) || Array.from(plainText(name)).slice(0, CHARACTER_BIO_LIMIT).join('')
  const supplied = facts.personality?.trim() ?? ''
  const original = hasProse(supplied) ? supplied : ''
  const detail = text.trim()
  const labeled = detail.match(/^(?:人物描述|角色描述)[ \t]*[：:]\s*([\s\S]+)$/mu)?.[1]?.trim()
  let personality = ''
  function add(body: string, title: string) {
    if (!hasProse(body)) return
    const separator = personality ? '\n\n' : ''
    const room = CHARACTER_DESCRIPTION_LIMIT - personality.length - separator.length
    if (room < 32) return
    const prefix = heading.test(body) ? '' : '## ' + title + '\n\n'
    const section = body.length <= room && prefix.length + body.length > room
      ? body : prefix + excerpt(body, room - prefix.length)
    if (hasProse(section)) personality += separator + section
  }
  if (original) add(original, '性格与行事')
  if (labeled && hasProse(labeled)) {
    if (!original.includes(labeled)) add(labeled, '人物描述')
  } else if (!original || (plainText(detail) !== bio && !original.includes(detail))) {
    add(detail, '身份与经历')
  }

  // Reuse short, distinct facts only when the model gave little prose or
  // missed the requested emphasis and structure. Do not manufacture quotes.
  const hasDetails = /^## 人物侧写[ \t]*$/mu.test(personality)
  if (!hasDetails && (original.length < 160 || !characterProse(personality).rich)) {
    const rows: string[] = []
    const used = new Set<string>()
    const addFact = (label: string, raw?: string) => {
      const value = raw?.trim()
      if (!value || value.length > 300 || /[\r\n]/u.test(value) || used.has(value) ||
          bio.includes(value) || personality.includes(value)) return
      const row = '- **' + label + '**　' + value
      if (rows.length < 4 && personality.length + rows.join('\n').length + row.length + 16 <= CHARACTER_DESCRIPTION_LIMIT) {
        rows.push(row)
        used.add(value)
      }
    }
    for (const [key, label] of sideDetails) addFact(label, facts[key])
    if (facts.relationships) {
      try {
        const links: unknown = JSON.parse(facts.relationships)
        if (Array.isArray(links)) for (const link of links) {
          if (typeof link?.target === 'string' && typeof link?.description === 'string' &&
              !personality.includes(link.description) && !/[\r\n]/u.test(link.target)) {
            addFact('关系', plainText(link.target) + '　' + link.description)
          }
        }
      } catch { /* Unmapped source text stays in the original import record. */ }
    }
    if (!rows.length) addFact('时间背景', facts.temporalScope)
    if (rows.length) add(rows.join('\n'), '人物侧写')
    else if (/^[\p{L}\p{N}·]{2,32}$/u.test(name) && personality.length + 4 <= CHARACTER_DESCRIPTION_LIMIT) {
      // When all details already occur in the description, emphasize a name
      // in plain narration. Leave Markdown, quoted speech and code untouched.
      const parsed = characterProse(personality)
      if (!parsed.rich && parsed.blocks.some(b => b.type === 'list')) {
        const closers:Record<string,string> = {'“':'”','‘':'’','「':'」','『':'』'}
        const stack:string[] = [], quoted = new Set<number>()
        for (let i=0;i<personality.length;i++) {
          const char=personality[i]
          if (closers[char]) stack.push(closers[char])
          else if (stack.at(-1)===char) stack.pop()
          if (stack.length) quoted.add(i)
        }
        paragraphs: for (const block of parsed.blocks) {
          if (block.type !== 'paragraph' || !block.tokens?.every(t => t.type === 'text')) continue
          const offset = personality.indexOf(block.raw)
          if (offset < 0 || offset !== personality.lastIndexOf(block.raw)) continue
          if (/["']/u.test(block.raw)) continue
          for (let i=block.raw.indexOf(name);i>=0;i=block.raw.indexOf(name,i+name.length)) {
            const at=offset+i
            if (quoted.has(at) || /[A-Za-z0-9·]/u.test((block.raw[i-1]??'')+(block.raw[i+name.length]??''))) continue
            // Bare Han characters can also be the continuation of a longer
            // name. Prefer a sentence boundary or an explicit predicate.
            const rest=block.raw.slice(i+name.length)
            if (/^\p{Script=Han}/u.test(rest) && !/^(?:仍在|多以|正在|已经|曾经|总是|没有|开始|决定|选择|拒绝|是|的)/u.test(rest)) continue
            const next = personality.slice(0,at) + '**' + name + '**' + personality.slice(at + name.length)
            if (characterProse(next).rich) { personality = next; break paragraphs }
          }
        }
      }
    }
  }
  return { bio, personality }
}
