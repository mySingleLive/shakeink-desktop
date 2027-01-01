// Aggregate statistics from the development split in docs/735. Reproduce with
// scripts/calibrate-flavor-context.ts. No manuscripts are needed at runtime.
type Basis = readonly (readonly [generated: number, attributed: number, scale: number])[]
export const profileBasis: Basis = [
  [0.460471, 0.517750, 0.058327],
  [21.938662, 28.275565, 4.865588],
  [4.759418, 3.190311, 1.002674],
  [1.391613, 0.637981, 0.518784],
  [4.934499, 3.806888, 1.099337],
  [3.294197, 5.161708, 1.462706],
  [0.125300, 1.011035, 0.654731],
]

export function measureProse(text: string) {
  const runs = text.match(/\p{Script=Han}+/gu) ?? []
  const lengths = runs.map(run => Array.from(run).length)
  const total = lengths.reduce((sum, n) => sum + n, 0)
  const mean = total / (runs.length || 1)
  const variance = lengths.reduce((sum, n) => sum + (n - mean) ** 2, 0) / (runs.length || 1)
  const sentences = text.split(/[。！？!?…\r\n]+/u).filter(s => /\p{Script=Han}/u.test(s)).length
  // These are character frequencies, not part-of-speech annotations. Match
  // against the original input so a phrase cannot bridge whitespace or punctuation.
  const frequency = (pattern: RegExp) => (text.match(pattern)?.length ?? 0) * 100 / (total || 1)
  const values = [
    mean ? Math.sqrt(variance) / mean : 0,
    total / (sentences || 1),
    frequency(/[了着过]/gu),
    frequency(/[把被将让给]/gu),
    frequency(/[上下前后里外边中旁左右内]/gu),
    frequency(/[的地得]/gu),
    frequency(/可是|但是|然而|因为|由于|于是|所以|如果|虽然|不过|仍然|依然|[而但却便则或且]/gu),
  ]
  const eligible = total >= 200 && runs.length >= 20 && sentences >= 5
    && total * 2 > (text.match(/\p{L}/gu)?.length ?? 0) && new Set(runs.join("")).size >= 32
  return { values, eligible }
}

// A direction for reading only. No finding, confidence or coverage is derived
// from the profile, and weak or conflicting evidence leaves the prompt neutral.
export function classifyProse(values: number[], basis: Basis) {
  let sum = 0, positive = 0, negative = 0
  for (const [i, [generated, attributed, scale]] of basis.entries()) {
    if (!scale || generated === attributed) continue
    const delta = (values[i] - (generated + attributed) / 2) * Math.sign(generated - attributed) / scale
    sum += Math.max(-2, Math.min(2, delta))
    if (delta > 0) positive++
    if (delta < 0) negative++
  }
  if (positive >= 4 && sum >= basis.length / 4) return "复现"
  if (negative >= 4 && sum <= -basis.length / 4) return "语境"
  return "平衡"
}

export function proseFocus(text: string) {
  const { values, eligible } = measureProse(text)
  return eligible ? classifyProse(values, profileBasis) : "平衡"
}

// Mean moving-window type/token ratios in the two development groups.
// Keep the observation size fixed so a longer story does not automatically
// look more repetitive. Count overlapping pairs, never across a word break.
export const pairCenters = [0.961201, 0.937719] as const

export function pairDiversity(text: string) {
  const width = 128
  const pairs: string[] = []
  for (const [run] of text.matchAll(/\p{Script=Han}{2,}/gu)) {
    const chars = Array.from(run)
    for (let i=1; i<chars.length; i++) pairs.push(chars[i-1]+chars[i])
  }
  if (pairs.length < width) return null
  const counts = new Map<string, number>()
  let sum = 0
  for (const [i,pair] of pairs.entries()) {
    if (i >= width) {
      const prev = pairs[i-width]
      const n = counts.get(prev)!
      if (n === 1) counts.delete(prev)
      else counts.set(prev,n-1)
    }
    counts.set(pair,(counts.get(pair) ?? 0)+1)
    if (i+1 >= width) sum += counts.size
  }
  return sum / (pairs.length-width+1) / width
}

export function shortFocus(focus: ReturnType<typeof proseFocus>, diversity: number) {
  const lexical = diversity >= pairCenters[0] ? 1 : diversity <= pairCenters[1] ? -1 : 0
  const direction = lexical + ({复现:1, 平衡:0, 语境:-1})[focus]
  return direction > 0 ? "复现" : direction < 0 ? "语境" : "平衡"
}
