import { fingerprint, type Group } from "./model"

// The same pair can appear in two panels. Keep only content digests, never
// descriptions, names, or profile versions. The prompt is per centre, while
// accepted saves are acknowledged on both sides.
type History = Record<string, string>
function key(scope: string, id: string) {
  return "shakeink:relationship-review:" + JSON.stringify([scope, id])
}
function read(scope: string, id: string): History | undefined {
  try {
    const raw = localStorage.getItem(key(scope, id))
    const value = raw && JSON.parse(raw)
    if (value && typeof value === "object" && !Array.isArray(value)) return value
  } catch {
    /* A corrupt preference must not block the graph. */
  }
}
function write(scope: string, id: string, value: History) {
  try {
    localStorage.setItem(key(scope, id), JSON.stringify(value))
  } catch {
    /* The current panel also remembers the last dismissed prompt. */
  }
}
export function digest(group: Group) {
  return fingerprint(
    JSON.stringify(
      group.sets
        .flatMap((s) => [s.out, s.in])
        .flatMap((e) => (e ? [JSON.stringify([e.owner.id, e.item.description, e.name])] : []))
        .sort()
    )
  )
}
export function pendingGroups(scope: string, self: string, groups: Group[]) {
  const old = read(scope, self)
  return groups.filter((g) => {
    const before = old?.[fingerprint(g.key)]
    return before !== undefined
      ? before !== digest(g)
      : !!old?.visited || g.sets.some((s) => [s.in, s.out].some((e) => e && !e.name.trim()))
  })
}
export function deferredGroups(scope: string, self: string, groups: Group[]) {
  const old = read(scope, self)
  return groups.filter((g) => old?.["skip:" + fingerprint(g.key)] === digest(g))
}

export function acknowledge(
  scope: string,
  self: string,
  groups: Group[],
  both = false,
  deferred: Group[] = []
) {
  const old = read(scope, self) ?? {}
  const next: History = both ? { ...old } : { ...old, visited: "1" }
  for (const g of groups) {
    const hash = digest(g)
    const id = fingerprint(g.key)
    next[id] = hash
    delete next["skip:" + id]
    if (both && g.person) {
      const peer = read(scope, g.person.id) ?? {}
      delete peer["skip:" + fingerprint(self)]
      write(scope, g.person.id, { ...peer, [fingerprint(self)]: hash })
    }
  }
  for (const g of deferred) next["skip:" + fingerprint(g.key)] = digest(g)
  if (JSON.stringify(old) !== JSON.stringify(next)) write(scope, self, next)
}
