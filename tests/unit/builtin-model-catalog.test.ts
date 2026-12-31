import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import seeds from '../../desktop/shared/verified-model-seeds.json'
import { builtinModels, modelChoices, excludedBuiltinModel, offlineCatalog } from '../../desktop/shared/builtin-model-catalog'
import { officialModel } from '../../desktop/shared/provider-capabilities'
import { thinkingEffortOptionsFor } from '../../src/lib/ai/thinking-effort'
import type { CatalogResult, CatalogEntry } from '../../desktop/shared/model-catalog'
const live = (provider: CatalogResult['provider'], kind: CatalogResult['kind'], models: CatalogEntry[]): CatalogResult => ({ ok:true,provider,kind,models,authoritative:true,complete:true,unknownCapabilityIds:[],permission:'listed-unverified',sources:[],checkedAt:'2026-10-15T00:00:00Z',warnings:[] })

test('MC-01: every offline seed stays unique and keeps public builtin metadata', () => {
  const unique = new Set<string>()
  for (const seed of seeds) {
    const key = [seed.provider,seed.kind,seed.id].join('/')
    assert.ok(!unique.has(key)); unique.add(key)
    // 种子 ↔ 研究记录的核对由 MM-11 在运行时枚举研究记录后完成（取代原静态 import 断言）
    const rows=builtinModels(seed.provider as CatalogResult['provider'],seed.kind as CatalogResult['kind'])
    const candidate=rows.find(row=>row.id===seed.id);assert.ok(candidate);assert.equal(candidate.permission,'unknown');assert.match(candidate.source,/^https:\/\//)
  }
  assert.deepEqual(builtinModels('zai','TEXT'),[]);assert.deepEqual(builtinModels('custom','TEXT'),[])
  assert.deepEqual(builtinModels('deepseek','TEXT').map(row=>row.id),['deepseek-flash','deepseek-v4-pro'])
  assert.ok(!builtinModels('tencent','TEXT').some(row=>['qwen3.5-flash','qwen3.5-plus'].includes(row.id)))
})
test('MC-02/05: exact live metadata wins and missing/denied IDs do not survive replacement', () => {
  const publicRow=builtinModels('deepseek','TEXT')[0],newRow={...publicRow,id:'new-live',name:'Live',permission:'listed-unverified' as const}
  const rows=modelChoices('deepseek','TEXT',live('deepseek','TEXT',[{...publicRow,contextWindow:99999},newRow]))
  assert.equal(rows[0].contextWindow,99999);assert.equal(rows.filter(row=>row.id===publicRow.id).length,1)
  assert.equal(rows.some(row=>row.id==='deepseek-v4-pro'),false)
  assert.deepEqual(modelChoices('deepseek','TEXT',live('deepseek','TEXT',[{...publicRow,available:false}])),[])
  assert.ok(!modelChoices('deepseek','TEXT',live('openai','TEXT',[newRow])).some(row=>row.id==='new-live'))
})
test('P2: ordinary Moonshot uses the platform K3.2 Flash id and yields to an authoritative catalog', () => {
  const id = 'kimi-k3.2-flash'
  const seeds = builtinModels('moonshot', 'TEXT')
  const entry = seeds.find(row => row.id === id)
  assert.ok(entry)
  assert.equal(entry.permission, 'unknown')
  assert.equal(entry.contextWindow, 1_048_576)
  assert.equal(entry.defaultThinking, 'max')
  assert.deepEqual(entry.thinkingLevels, ['low', 'high', 'max'])
  assert.deepEqual(thinkingEffortOptionsFor('moonshot', id).map(level => level.value), entry.thinkingLevels)
  assert.equal(officialModel('moonshot', id)?.testEffort, 'low')
  assert.equal(seeds.some(row => row.id === 'k3.2-flash'), false)
  assert.deepEqual(modelChoices('moonshot', 'TEXT', live('moonshot', 'TEXT', [])), [])
})
test('MC-07: subscription grants require current confirmation and are stripped from offline snapshots', () => {
  const restricted:CatalogEntry={id:'MiniMax-M3.1-Flash-Preview',name:'Restricted',kind:'TEXT',source:'https://fixture.invalid',permission:'listed-unverified'}
  assert.deepEqual(modelChoices('minimax','TEXT',live('minimax','TEXT',[restricted])),[])
  const online=live('minimax','TEXT',[{...restricted,available:true}]);assert.equal(modelChoices('minimax','TEXT',online).length,1)
  assert.deepEqual(modelChoices('minimax','TEXT',offlineCatalog(online)),[])
})
test('MC-05: live additions cannot reinstate retired, OTHER, edit-only or wrong-kind IDs', () => {
  for(const [provider,kind,ids] of [['openai','TEXT',['chatgpt-4o-latest','text-embedding-3-large','gpt-oss-20b']],['alibaba','IMAGE',['qwen-image-edit','wan2.5-i2i-preview']],['anthropic','TEXT',['claude-opus-4-1-20250805','claude-opus-4-20250514','claude-3-5-sonnet-20241022']],['tencent','TEXT',['qwen3.5-flash','qwen3.5-plus']]] as const){
    assert.deepEqual(modelChoices(provider,kind,live(provider,kind,ids.map(id=>({id,name:id,kind,source:'https://fixture.invalid',permission:'listed-unverified',available:true})))),[])
  }
  assert.equal(excludedBuiltinModel('anthropic','TEXT','claude-sonnet-4-5-20250929',Date.parse('2026-11-29')),false)
  assert.equal(excludedBuiltinModel('anthropic','TEXT','claude-sonnet-4-5-20250929',Date.parse('2026-11-30')),true)
})

const RETIRED: string[] = ['MiniMax-M2.7','MiniMax-M2.7-highspeed','MiniMax-M2.5','MiniMax-M2.5-highspeed','MiniMax-M2.1','MiniMax-M2.1-highspeed','MiniMax-M2']
const entryFor = (id: string): CatalogEntry => ({ id, name: id, kind: 'TEXT', permission: 'listed-unverified', source: 'https://fixture.invalid', available: true })

test('MM-01: retired MiniMax IDs are excluded by exact ID and nothing else changes', () => {
  for (const id of RETIRED) assert.equal(excludedBuiltinModel('minimax','TEXT',id), true, id)
  assert.equal(excludedBuiltinModel('minimax','IMAGE','MiniMax-M2.7'), true)
  for (const id of ['MiniMax-M3','MiniMax-M4','MiniMax-M3.1-Flash','MiniMax-M3.1-Flash-Preview','MiniMax-M2.7-preview','minimax-m2.7']) assert.equal(excludedBuiltinModel('minimax','TEXT',id), false, id)
  assert.equal(excludedBuiltinModel('minimax','IMAGE','image-01'), false)
  assert.equal(excludedBuiltinModel('minimax','TEXT','image-01'), true)
  assert.equal(excludedBuiltinModel('tencent','TEXT','minimax-m2.7'), false)
})

test('MM-03: offline MiniMax seeds are exactly the currently sold text models', () => {
  const rows = builtinModels('minimax','TEXT')
  assert.deepEqual(rows.map(row => row.id).sort(), ['MiniMax-M3','MiniMax-M3.1-Flash','MiniMax-M4'])
  for (const row of rows) { assert.equal(row.permission,'unknown'); assert.ok(row.source.startsWith('https://')) }
  const m4: CatalogEntry = rows.find(row => row.id === 'MiniMax-M4')!
  assert.equal(m4.contextWindow, 1_000_000); assert.deepEqual(m4.thinkingLevels, ['low','medium','high','xhigh','max']); assert.equal(m4.defaultThinking, 'max')
  assert.equal(rows.some(row => row.id === 'MiniMax-M3.1-Flash-Preview'), false)
})

test('MM-04: live and cached catalogs drop retired IDs; only an authoritative catalog drops seeds', () => {
  const entries = [entryFor('MiniMax-M4'), ...RETIRED.map(entryFor)]
  assert.deepEqual(modelChoices('minimax','TEXT',live('minimax','TEXT',entries)).map(row => row.id), ['MiniMax-M4'])
  const cached: CatalogResult = { ok:true, provider:'minimax', kind:'TEXT', models:entries, complete:false, unknownCapabilityIds:[], permission:'listed-unverified', sources:[], checkedAt:'2026-10-15T00:00:00Z', warnings:[] }
  assert.deepEqual(modelChoices('minimax','TEXT',cached).map(row => row.id).sort(), ['MiniMax-M3','MiniMax-M3.1-Flash','MiniMax-M4'])
})

test('MM-06: offlineCatalog itself does not filter, but every consumer drops retired IDs', () => {
  const snapshot = live('minimax','TEXT',[entryFor('MiniMax-M4'), ...RETIRED.map(entryFor)])
  assert.equal(offlineCatalog(snapshot).models.some(row => RETIRED.includes(row.id)), true)
  assert.deepEqual(modelChoices('minimax','TEXT',offlineCatalog(snapshot)).map(row => row.id), ['MiniMax-M4'])
})

test('MM-08: M4 and M3.1-Flash carry exact official capabilities and retired IDs leave the static table', () => {
  for (const id of ['MiniMax-M4','MiniMax-M3.1-Flash']) {
    const known = officialModel('minimax', id)
    assert.ok(known, id)
    assert.equal(known.kind, 'TEXT'); assert.equal(known.contextWindow, 1_000_000)
    assert.deepEqual(known.thinkingLevels, ['low','medium','high','xhigh','max']); assert.equal(known.defaultThinking, 'max'); assert.equal(known.testEffort, 'low')
    assert.equal(known.source, 'https://platform.minimax.cn/docs/api-reference/text-openai-api')
    assert.equal(known.subscriptionOnly, undefined); assert.equal(known.maxOutputTokens, undefined); assert.equal(known.shutdownDate, undefined); assert.equal(known.notes, undefined)
  }
  for (const id of RETIRED) assert.equal(officialModel('minimax', id), undefined, id)
})

type ResearchRecord = { checkedAt: string; timezone: string; purpose: string; providers: Array<{ provider: string; kind: string; ids: string[]; sources: string[]; evidence: string }>; retirements: Array<{ provider: string; id: string; shutdownDate: string; source: string; note?: string }> }
const DOCS = fileURLToPath(new URL('../../docs/', import.meta.url))
function researchRecords() {
  const found: string[] = []
  const walk = (dir: string) => { for (const item of readdirSync(dir, { withFileTypes: true })) { const full = join(dir, item.name); if (item.isDirectory()) walk(full); else if (item.name === 'official-seeds-research.json') found.push(full) } }
  walk(DOCS)
  return found.sort().map(path => ({ path: relative(DOCS, path).split('\\').join('/'), record: JSON.parse(readFileSync(path, 'utf8')) as ResearchRecord }))
}

test('MM-11: every seed matches exactly one independently checked research record', () => {
  const records = researchRecords()
  assert.deepEqual(records.map(row => row.path), ['kimi-k32-catalog/official-seeds-research.json','minimax-m4-catalog/official-seeds-research.json','model-catalog-fix/official-seeds-research.json'])
  const kimi = records.find(row => row.path.startsWith('kimi-k32-catalog'))!.record
  const newer = records.find(row => row.path.startsWith('minimax-m4-catalog'))!.record, older = records.find(row => row.path.startsWith('model-catalog-fix'))!.record
  assert.equal(kimi.checkedAt, '2026-12-31')
  assert.deepEqual(Object.keys(kimi).sort(), Object.keys(older).sort())
  assert.deepEqual(kimi.providers.map(row => [row.provider, row.kind, row.ids]), [['moonshot','TEXT',['kimi-k3.2-flash']]])
  assert.deepEqual(Object.keys(newer).sort(), Object.keys(older).sort())
  for (const seed of seeds) {
    const matched = records.filter(row => row.record.checkedAt === seed.checkedAt)
    assert.equal(matched.length, 1, [seed.provider, seed.kind, seed.id].join('/'))
    assert.equal(matched[0].path.startsWith('minimax-m4-catalog'), seed.provider === 'minimax', seed.id)
    const row = matched[0].record.providers.find(item => item.provider === seed.provider && item.kind === seed.kind)
    assert.ok(row?.ids.includes(seed.id), seed.id); assert.ok(row?.sources.includes(seed.source), seed.source)
  }
  assert.equal(newer.checkedAt, '2026-12-08'); assert.equal(older.checkedAt, '2026-10-15')
  assert.equal(newer.providers.length, 1)
  assert.deepEqual([newer.providers[0].provider, newer.providers[0].kind], ['minimax','TEXT'])
  assert.deepEqual([...newer.providers[0].ids].sort(), ['MiniMax-M3','MiniMax-M3.1-Flash','MiniMax-M4'])
  assert.ok(newer.providers[0].sources.includes('https://platform.minimax.cn/docs/api-reference/text-openai-api'))
  assert.deepEqual(newer.retirements.map(row => row.id).sort(), [...RETIRED].sort())
  for (const row of newer.retirements) { assert.equal(row.provider, 'minimax'); assert.equal(row.shutdownDate, '2026-11-18'); assert.equal(row.source, 'https://platform.minimaxi.com/docs/faq/models'); assert.ok(row.note?.includes('2026-10-19')) }
  // 已知审计链不一致：旧记录的 minimax 行仍列已下线的 MiniMax-M2.7，且不再被任何种子匹配。
  assert.ok(older.providers.find(item => item.provider === 'minimax' && item.kind === 'TEXT')?.ids.includes('MiniMax-M2.7'))
  assert.equal(seeds.some(seed => seed.provider === 'minimax' && seed.checkedAt === older.checkedAt), false)
})

test('MM-17: subscription-only MiniMax model keeps its exact semantics and never becomes an ordinary choice', () => {
  const preview = officialModel('minimax','MiniMax-M3.1-Flash-Preview')
  assert.ok(preview)
  assert.equal(preview.subscriptionOnly, true)
  assert.deepEqual(preview.notes, ['仅通过 M Plan 订阅或官方 Code 提供，普通 API Key 不支持'])
  assert.equal(preview.contextWindow, 1_000_000)
  assert.deepEqual(preview.thinkingLevels, ['low','medium','high','xhigh','max']); assert.equal(preview.defaultThinking, 'max'); assert.equal(preview.testEffort, 'low')
  assert.deepEqual(thinkingEffortOptionsFor('minimax','MiniMax-M3.1-Flash-Preview').map(option => option.value), ['low','medium','high','xhigh','max'])
  const restricted = live('minimax','TEXT',[{ id:'MiniMax-M3.1-Flash-Preview', name:'Preview', kind:'TEXT', permission:'listed-unverified', source:'https://fixture.invalid' }])
  assert.deepEqual(modelChoices('minimax','TEXT',restricted), [])
  assert.deepEqual(modelChoices('minimax','TEXT',offlineCatalog(restricted)), [])
})

test('MM-18: other providers and the Tencent namespace keep their existing exclusions', () => {
  assert.equal(excludedBuiltinModel('tencent','TEXT','qwen3.5-flash'), true)
  assert.equal(excludedBuiltinModel('tencent','TEXT','qwen3.5-plus'), true)
  assert.equal(excludedBuiltinModel('anthropic','TEXT','claude-3-5-sonnet-20241022'), true)
  assert.equal(excludedBuiltinModel('tencent','TEXT','minimax-m2.7'), false)
  assert.equal(excludedBuiltinModel('tencent','TEXT','minimax-m3'), false)
  assert.deepEqual(builtinModels('deepseek','TEXT').map(row => row.id), ['deepseek-flash','deepseek-v4-pro'])
  assert.deepEqual(builtinModels('zai','TEXT'), [])
})

