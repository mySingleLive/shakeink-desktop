import test from "node:test"
import assert from "node:assert/strict"

// docs/613 §1 (RFU). Reader font catalogue: no commercial fonts, downloadable OFL entries, visibility rules, legacy ids.
import {
  READER_FONT_GROUPS, LEGACY_FONTS, DOWNLOADABLE_READER_FONTS, fontState, visibleFontGroups, readerFontFamily,
  downloadedFamily, fontErrorMessage, FONT_ERROR_CODES,
} from "../../src/components/content/reader-fonts"
import { ownedRootDirectory, ownedRootFile } from "../../desktop/core/root-inventory-paths"
import { allowedManagedDirectory, allowedManagedFile } from "../../desktop/core/root-ownership"

const all = () => READER_FONT_GROUPS.flatMap(g => g.fonts)
const COMMERCIAL = /方正|汉仪|FZ|HY|华文隶书|华文新魏|华文彩云|华文琥珀|华文行楷|MiSans|PuHuiTi|HarmonyOS/

test("RFU-01: the catalogue lists no commercial fonts and no 书法 / 古风 group", () => {
  for (const f of all()) {
    assert.doesNotMatch(f.label, COMMERCIAL, f.id); assert.doesNotMatch(f.id, /^(fz-|hanyi-)/, f.id)
    for (const family of f.families) assert.doesNotMatch(family, COMMERCIAL, `${f.id} ${family}`)
  }
  assert.equal(READER_FONT_GROUPS.some(g => g.label === "书法 / 古风"), false)
  assert.equal(new Set(all().map(f => f.id)).size, all().length, "ids are unique")
})

test("RFU-02: downloadable entries are fixed official single files", () => {
  assert.deepEqual(DOWNLOADABLE_READER_FONTS.map(f => f.id).sort(), ["lxgw-wenkai-screen", "lxgw-zhenkai", "source-han-sans", "source-han-serif"])
  const expected: Record<string, [number, string]> = {
    "source-han-serif": [11626108, "3754ea669c530e2473354f8f6d9f79680a44d7e26ec7d00eeabee4a7e0753c5d"],
    "source-han-sans": [8429224, "e2bc8a2e7f37474b774fff8db758681ece40bb6947a90d571bce9dd60671a8e4"],
    "lxgw-wenkai-screen": [26095590, "abd13364163e3cd84372b333f2fdcee9efb848634668f1c0ce5788dcd059ee61"],
    "lxgw-zhenkai": [17453376, "bf4ea8c39b51784469020120125715d3075137233fe337b5d0a7327f9dfc03bd"],
  }
  for (const f of DOWNLOADABLE_READER_FONTS) {
    const d = f.download!
    const url = new URL(d.url)
    assert.equal(url.protocol, "https:"); assert.equal(url.hostname, "github.com")
    assert.match(url.pathname, /\/(raw\/release\/|releases\/download\/v[\d.]+\/)/, `${f.id} pins a release`)
    assert.match(d.sha256, /^[0-9a-f]{64}$/); assert.match(d.file, /^[A-Za-z0-9._-]+$/)
    assert.deepEqual([d.bytes, d.sha256], expected[f.id], f.id)
    assert.ok(["opentype", "truetype"].includes(d.format))
  }
  assert.equal(all().some(f => /Medium/.test(f.label)), false)
})

test("RFU-03: fontState covers every branch", () => {
  const byId = (id: string) => all().find(f => f.id === id)!
  assert.equal(fontState(byId("smiley-sans"), new Set(), new Set()), "bundled")
  assert.equal(fontState(byId("pingfang"), new Set(["PingFang SC"]), new Set()), "installed")
  assert.equal(fontState(byId("pingfang"), new Set(), new Set()), "hidden")
  assert.equal(fontState(byId("source-han-sans"), new Set(), new Set()), "downloadable")
  assert.equal(fontState(byId("source-han-sans"), new Set(), new Set(["source-han-sans"])), "downloaded")
  assert.equal(fontState(byId("source-han-sans"), new Set(["Source Han Sans SC"]), new Set()), "installed", "a local install wins over downloading")
})

test("RFU-04/09/10: visible groups, unknown local list, empty groups, id reuse", () => {
  const ids = (local: Set<string> | null) => visibleFontGroups(local, new Set()).flatMap(g => g.fonts.map(f => f.id))
  assert.deepEqual(ids(new Set()).sort(), ["lxgw-wenkai", "lxgw-wenkai-screen", "lxgw-zhenkai", "smiley-sans", "song", "source-han-sans", "source-han-serif", "zhuque-fangsong"].sort(), "宋体 is always listed (generic serif fallback)")
  assert.ok(ids(new Set(["PingFang SC"])).includes("pingfang"))
  assert.deepEqual(ids(null).sort(), ids(new Set()).sort(), "unknown local list hides system fonts")
  const groups = visibleFontGroups(new Set(["Microsoft YaHei"]), new Set()).map(g => g.label)
  assert.equal(groups.includes("其他"), false); for (const g of visibleFontGroups(new Set(), new Set())) assert.ok(g.fonts.length > 0, g.label)
  assert.equal(all().find(f => f.id === "lxgw-wenkai")!.families.includes("LXGW WenKai Screen"), false)
})

test("RFU-05: removed ids still resolve", () => {
  assert.match(readerFontFamily("fz-kaiti"), /^"FZKai-Z03"/)
  for (const id of ["fz-shusong", "fz-xiaobiaosong", "fz-fangsong", "hanyi-kaiti", "stliti"]) { assert.ok(LEGACY_FONTS[id], id); assert.match(readerFontFamily(id), new RegExp(`^"${LEGACY_FONTS[id][0]}"`)) }
  assert.match(readerFontFamily("no-such-id"), /^"Noto Serif SC"/)
})

test("RFU-06: downloaded fonts use an app-owned registration name first", () => {
  assert.equal(downloadedFamily("source-han-sans"), "ShakeInk Reader source-han-sans")
  assert.match(readerFontFamily("source-han-sans", new Set(["source-han-sans"])), /^"ShakeInk Reader source-han-sans"/)
  assert.doesNotMatch(readerFontFamily("source-han-sans", new Set()), /ShakeInk Reader/)
})

test("RFU-07: every error code has a Chinese reason", () => {
  for (const code of FONT_ERROR_CODES) assert.match(fontErrorMessage(code), /[一-鿿]/, code)
  assert.match(fontErrorMessage("FONT_NETWORK"), /网络连接失败/); assert.match(fontErrorMessage("FONT_CHECKSUM"), /校验失败/)
  assert.match(fontErrorMessage("FONT_HTTP_404"), /404/); assert.match(fontErrorMessage("UNKNOWN_X"), /安装失败/)
})

test("RFU-08: both data-root classifiers own the reader font cache exactly", () => {
  for (const check of [ownedRootDirectory, allowedManagedDirectory]) assert.equal(check("reader-fonts"), true)
  for (const check of [ownedRootFile, allowedManagedFile]) {
    assert.equal(check("reader-fonts/index.json"), true)
    for (const f of DOWNLOADABLE_READER_FONTS) assert.equal(check(`reader-fonts/${f.download!.file}`), true, f.id)
    for (const bad of ["reader-fonts/evil.ttf", "reader-fonts/../x", "reader-fonts/.abc.tmp", "reader-fonts/sub/index.json"]) assert.equal(check(bad), false, bad)
  }
})
