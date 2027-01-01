// Offline only. See docs/753-ai-flavor-plan.md and docs/754-ai-flavor-plan.md for the fixed split and estimators.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { measureProse, profileBasis, proseFocus, pairCenters, pairDiversity } from "../desktop/service/ai-flavor-profile"

function manifest() {
  // This particular manifest has no quoted or multiline fields. Fail closed if it changes.
  const csv = readFileSync("docs/735-ai-flavor-sources.csv", "utf8").replace(/^\uFEFF/, "")
  assert(!csv.includes('"'))
  const [header, ...rows] = csv.trimEnd().split(/\r?\n/)
  const columns = header.split(",")
  assert.deepEqual([columns[0], columns[1], columns[8], columns[10]], ["编号", "组别", "正文摘要", "用途"])
  const expected = new Set(["A", "H"].flatMap(k => Array.from({length:k === "A" ? 24 : 40}, (_, i) => k + (i+1))))
  const samples = rows.map(row => {
    const fields = row.split(",")
    const [id, group] = fields
    const digest = fields[8], split = fields[10]
    assert(fields.length === columns.length && expected.delete(id) && /^[a-f0-9]{12}$/.test(digest))
    const generated = id.startsWith("A")
    const training = Number(id.slice(1)) <= (generated ? 8 : 24)
    assert(generated ? group === "生成" : ["原人工", "当代文学", "报刊小小说", "当代人工"].includes(group))
    assert.equal(split, training ? "开发折外" : "独立验证")
    return { id, digest, generated, training }
  })
  assert.equal(expected.size, 0)
  return samples
}

const mean = (xs:number[]) => xs.reduce((a,b) => a+b, 0) / xs.length

function main() {
  const args = process.argv.slice(2)
  const fitOnly = args.includes("--fit-only")
  const pairs = args.includes("--pairs")
  assert(!pairs || fitOnly)
  const [dir] = args.filter(arg => !arg.startsWith("--"))
  assert(dir && args.length === 1 + Number(fitOnly) + Number(pairs))
  const samples = manifest()
  function texts(generated:boolean, training:boolean) {
    return samples.filter(s => s.generated === generated && s.training === training).map(({id,digest}) => {
      const bytes = readFileSync(join(dir, id + ".txt"))
      assert.equal(createHash("sha256").update(bytes).digest("hex").slice(0,12), digest)
      return bytes.toString("utf8")
    })
  }
  const training = [true,false].map(label => texts(label,true))
  const centers = training.map(group=>Number(mean(group.map(text=>{
    const diversity = pairDiversity(text)
    assert(diversity !== null)
    return diversity
  })).toFixed(6)))
  const [generated, signed] = training.map(group => group.map(text => {
    const { values } = measureProse(text)
    assert(values.length === 7 && values.every(Number.isFinite))
    return values
  }))
  const basis = generated[0].map((_, i) => {
    const [a,b] = [generated,signed].map(rows => {
      const xs = rows.map(x => x[i]), center = mean(xs)
      return {center, variance:mean(xs.map(x => (x-center)**2))}
    })
    return [a.center,b.center,Math.sqrt((a.variance+b.variance)/2)].map(n => Number(n.toFixed(6)))
  })
  if (fitOnly) return console.log(JSON.stringify(pairs ? centers : basis))

  assert.deepEqual(centers, pairCenters)

  assert.deepEqual(basis, profileBasis.map(row => row.map(n => Number(n.toFixed(6)))))
  const validation = [true,false].map(label => {
    const counts = {复现:0, 语境:0, 平衡:0}
    let insufficient = 0
    const rows = texts(label,false)
    for (const text of rows) {
      if (!measureProse(text).eligible) insufficient++
      counts[proseFocus(text)]++
    }
    const percentages = Object.fromEntries(Object.entries(counts).map(([k,n]) => [k,100*n/rows.length]))
    return {group:label ? "生成" : "署名", total:rows.length, counts, percentages, insufficient}
  })
  console.log(JSON.stringify({ verified:true, validation }))
}

try {
  main()
} catch {
  console.error("复算失败，请检查参数、清单、样本完整性及冻结参数。")
  process.exitCode = 1
}
