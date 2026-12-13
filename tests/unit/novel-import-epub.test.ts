import assert from "node:assert/strict"
import { test } from "node:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import JSZip from "jszip"

import { extractNovelText, scanNovelSources } from "../../desktop/main/novel-import-files"
import { importStructureCandidateMetadata } from "../../desktop/core/novel-import-structure"

const containerXml = (fullPath = "OEBPS/content.opf") => `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="${fullPath}" media-type="application/oebps-package+xml"/></rootfiles>
</container>`

const opfXml = (items: { id: string; href: string }[], spine: string[]) => `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>测试书</dc:title></metadata>
  <manifest>${items.map(item => `<item id="${item.id}" href="${item.href}" media-type="application/xhtml+xml"/>`).join("")}</manifest>
  <spine>${spine.map(id => `<itemref idref="${id}"/>`).join("")}</spine>
</package>`

const chapterXml = (title: string, body: string) => `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title></head><body><h1>${title}</h1><p>${body}</p></body></html>`

async function buildZip(entries: Record<string, string | Buffer>): Promise<Buffer> {
  const zip = new JSZip()
  for (const [name, content] of Object.entries(entries)) zip.file(name, content)
  return await zip.generateAsync({ type: "nodebuffer" })
}

async function book(options: { container?: string; opf?: string; files?: Record<string, string | Buffer> } = {}) {
  return await buildZip({
    "META-INF/container.xml": options.container ?? containerXml(),
    "OEBPS/content.opf": options.opf ?? opfXml([{ id: "c1", href: "chapter1.xhtml" }, { id: "c2", href: "chapter2.xhtml" }], ["c1", "c2"]),
    ...(options.files ?? {
      "OEBPS/chapter1.xhtml": chapterXml("第一章", "沈砚十七岁，背着断剑下山。"),
      "OEBPS/chapter2.xhtml": chapterXml("第二章", "雾港的灯一夜未灭。"),
    }),
  })
}

function eocd(bytes: Buffer): number {
  for (let index = bytes.length - 22; index >= 0; index--) {
    if (bytes.readUInt32LE(index) === 0x06054b50 && index + 22 + bytes.readUInt16LE(index + 20) === bytes.length) return index
  }
  throw new Error("no end of central directory")
}

function patchCentralDirectory(bytes: Buffer, patch: (copy: Buffer, cursor: number) => void): Buffer {
  const copy = Buffer.from(bytes)
  const end = eocd(copy)
  const count = copy.readUInt16LE(end + 10)
  let cursor = copy.readUInt32LE(end + 16)
  for (let index = 0; index < count; index++) {
    if (copy.readUInt32LE(cursor) !== 0x02014b50) throw new Error("bad central directory")
    patch(copy, cursor)
    cursor += 46 + copy.readUInt16LE(cursor + 28) + copy.readUInt16LE(cursor + 30) + copy.readUInt16LE(cursor + 32)
  }
  return copy
}

const encrypted = (bytes: Buffer) => patchCentralDirectory(bytes, (copy, cursor) => copy.writeUInt16LE(copy.readUInt16LE(cursor + 8) | 1, cursor + 8))
const oversized = (bytes: Buffer) => patchCentralDirectory(bytes, (copy, cursor) => copy.writeUInt32LE(0x0fffffff, cursor + 24))
const zip64 = (bytes: Buffer) => { const copy = Buffer.from(bytes); copy.writeUInt32LE(0xffffffff, eocd(copy) + 12); return copy }

test("WD-30 a normal package is read in spine order and records every part", async () => {
  const result = await extractNovelText(await book(), "epub")
  assert.ok(result.text.includes("沈砚十七岁"), result.text)
  assert.ok(result.text.includes("雾港的灯"), result.text)
  assert.ok(result.text.indexOf("沈砚十七岁") < result.text.indexOf("雾港的灯"), "spine order")
  assert.equal(result.parts?.length, 2)
  assert.equal(result.parts?.[0].start, 0)
  assert.ok((result.parts?.[1].start ?? 0) > 0)
  assert.equal(result.parts?.[1].end, result.text.length)
})

test("WD-31 a package without container, package document or spine has no readable body", async () => {
  const withoutContainer = await buildZip({ "OEBPS/content.opf": opfXml([], []), "OEBPS/chapter1.xhtml": chapterXml("第一章", "正文") })
  await assert.rejects(extractNovelText(withoutContainer, "epub"), /EPUB 缺少正文目录/)
  const withoutOpf = await buildZip({ "META-INF/container.xml": containerXml() })
  await assert.rejects(extractNovelText(withoutOpf, "epub"), /EPUB 缺少正文目录/)
  const withoutSpine = await book({ opf: opfXml([{ id: "c1", href: "chapter1.xhtml" }], []) })
  await assert.rejects(extractNovelText(withoutSpine, "epub"), /EPUB 缺少正文目录/)
})

test("WD-32 an encrypted, ZIP64 or oversized package is refused as an EPUB ZIP", async () => {
  for (const broken of [encrypted(await book()), zip64(await book()), oversized(await book())]) {
    await assert.rejects(extractNovelText(broken, "epub"), /EPUB ZIP /)
    await assert.rejects(extractNovelText(broken, "epub"), (error: Error) => !error.message.includes("DOCX"))
  }
})

test("WD-33 a spine entry may not leave the package", async () => {
  const escaping = await book({ opf: opfXml([{ id: "c1", href: "../../etc/passwd" }], ["c1"]) })
  await assert.rejects(extractNovelText(escaping, "epub"), /EPUB 正文路径无效/)
  const absolute = await book({ opf: opfXml([{ id: "c1", href: "/etc/passwd" }], ["c1"]) })
  await assert.rejects(extractNovelText(absolute, "epub"), /EPUB 正文路径无效/)
  const missing = await book({ opf: opfXml([{ id: "c1", href: "missing.xhtml" }], ["c1"]) })
  await assert.rejects(extractNovelText(missing, "epub"), /EPUB 正文缺失/)
})

test("WD-34 an entity declaration is refused in the container, the package document and every chapter; a plain DOCTYPE is not", async () => {
  const plain = await book({ files: { "OEBPS/chapter1.xhtml": '<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN" "http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd">' + chapterXml("第一章", "正文"), "OEBPS/chapter2.xhtml": chapterXml("第二章", "正文") } })
  assert.match((await extractNovelText(plain, "epub")).text, /第一章/)
  const container = await book({ container: containerXml().replace("<rootfiles>", '<!DOCTYPE container [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><rootfiles>') })
  await assert.rejects(extractNovelText(container, "epub"), /EPUB 不支持外部实体或 DTD/)
  const opf = await book({ opf: '<!DOCTYPE package [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>' + opfXml([{ id: "c1", href: "chapter1.xhtml" }], ["c1"]) })
  await assert.rejects(extractNovelText(opf, "epub"), /EPUB 不支持外部实体或 DTD/)
  const chapter = await book({ files: { "OEBPS/chapter1.xhtml": '<!DOCTYPE html [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>' + chapterXml("第一章", "正文"), "OEBPS/chapter2.xhtml": chapterXml("第二章", "正文") } })
  await assert.rejects(extractNovelText(chapter, "epub"), /EPUB 不支持外部实体或 DTD/)
})

test("WD-35 the body must be readable as UTF-8, UTF-8 with a mark or UTF-16", async () => {
  const latin = await book({ files: { "OEBPS/chapter1.xhtml": Buffer.from([0xe9, 0x20, 0xe8, 0x20]), "OEBPS/chapter2.xhtml": chapterXml("第二章", "正文") } })
  await assert.rejects(extractNovelText(latin, "epub"), /EPUB 正文编码无法识别/)
  const withMark = await book({ files: { "OEBPS/chapter1.xhtml": Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(chapterXml("第一章", "正文"), "utf8")]), "OEBPS/chapter2.xhtml": chapterXml("第二章", "正文") } })
  const marked = await extractNovelText(withMark, "epub")
  assert.ok(marked.text.includes("正文"), marked.text)
  const utf16 = await book({ files: { "OEBPS/chapter1.xhtml": Buffer.from([0xff, 0xfe, 0x4e, 0x2d, 0x00, 0x41]), "OEBPS/chapter2.xhtml": chapterXml("第二章", "正文") } })
  const decoded = await extractNovelText(utf16, "epub")
  assert.ok(decoded.text.length > 0)
})

test("WD-36 a package without readable text has nothing to import", async () => {
  const blank = await book({ files: { "OEBPS/chapter1.xhtml": "<html><body></body></html>", "OEBPS/chapter2.xhtml": "<html><body></body></html>" } })
  await assert.rejects(extractNovelText(blank, "epub"), /文本中没有可导入的文字/)
})

test("WD-37 no EPUB message holds a path or a slash", async () => {
  const broken = await buildZip({ "META-INF/container.xml": containerXml(), "OEBPS/content.opf": opfXml([{ id: "c1", href: "../x.xhtml" }], ["c1"]) })
  await assert.rejects(extractNovelText(broken, "epub"), (error: Error) => {
    assert.ok(!error.message.includes("/"), error.message)
    assert.ok(!error.message.includes("\\"), error.message)
    return true
  })
  const dir = await mkdtemp(join(tmpdir(), "we-epub-"))
  try {
    const path = join(dir, "broken.epub")
    await writeFile(path, broken)
    const files = await scanNovelSources([path], {})
    assert.equal(files.length, 1)
    assert.equal(files[0].error, "EPUB 正文路径无效")
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test("WD-38 the chapter candidate metadata accepts epub", () => {
  const unit = {
    id: "u1", fileId: "f1", start: 0, end: 10, text: "第一章", kind: "body" as const,
    part: JSON.stringify({ version: 1, title: "第一章", headingTitle: "第一章", relativePath: "正文.epub", format: "epub", source: "heading", fileStart: 0, fileEnd: 10, fileOffset: 0, blankBefore: true, blankAfter: false, forced: true }),
  }
  assert.equal(importStructureCandidateMetadata(unit).format, "epub")
})

test("WD-47 a chapter title appears once: <head><title> is metadata, not body text", async () => {
  const { text } = await extractNovelText(await book(), "epub")
  assert.equal(text.split("第一章").length - 1, 1, "第一章 只出现一次")
  assert.equal(text.split("第二章").length - 1, 1, "第二章 只出现一次")
  assert.match(text, /沈砚十七岁/)
})

test("WD-48 a spine href with a bare % resolves to the literal entry", async () => {
  const bytes = await buildZip({
    "META-INF/container.xml": containerXml(),
    "OEBPS/content.opf": opfXml([{ id: "c1", href: "100%.xhtml" }], ["c1"]),
    "OEBPS/100%.xhtml": chapterXml("第一章", "正文仍然可读。"),
  })
  assert.match((await extractNovelText(bytes, "epub")).text, /正文仍然可读/)
})
