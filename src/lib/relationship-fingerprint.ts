// Keep the work text out of the storage keys, even for free targets.
export function fingerprint(value: string) {
  let a = 0x811c9dc5,
    b = 0x9e3779b9
  for (let i = 0; i < value.length; i++) {
    a = Math.imul(a ^ value.charCodeAt(i), 16777619)
    b = Math.imul(b ^ value.charCodeAt(i), 0x85ebca6b)
  }
  return (a >>> 0).toString(36) + "." + (b >>> 0).toString(36)
}

// Both publishing and UI lookup must count unnamed duplicates in the same order.
export function relationshipKeys(items: readonly { target: string; description: string; characterId?: string | null }[]) {
  const seen = new Map<string, number>()
  return items.map(item => {
    const hash = fingerprint(JSON.stringify([item.characterId || null, item.characterId ? "" : item.target, item.description]))
    const count = seen.get(hash) ?? 0
    seen.set(hash, count + 1)
    return hash + "." + count
  })
}
