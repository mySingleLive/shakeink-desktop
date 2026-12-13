import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { createHash } from "node:crypto"
import { tmpdir } from "node:os"
import { join } from "node:path"

// docs/630 test cases §1.5 (WU-80–WU-82): renderer licence inventory.
import { RENDERER_ROOTS, rendererClosure, collectRendererLicenses, lockCopies } from "../../scripts/renderer-licenses.mjs"

const project = process.cwd()
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex")

test("WU-80: closure covers the roots; every package has a licence file and an allowed licence", async () => {
  const lock = JSON.parse(await readFile(join(project, "package-lock.json"), "utf8"))
  const closure = rendererClosure(lock, RENDERER_ROOTS)
  for (const root of RENDERER_ROOTS) assert.ok([...closure.values()].some(p => p.name === root), `closure misses root ${root}`)
  assert.ok(closure.size > 100, `closure has only ${closure.size} packages`)
  const out = await mkdtemp(join(tmpdir(), "renderer-licenses-"))
  try {
    await mkdir(join(out, "stale@0.0.1"), { recursive: true }); await writeFile(join(out, "stale@0.0.1/LICENSE"), "old")
    const { inventory, resources } = await collectRendererLicenses(project, { outDir: out })
    const ids = new Set([...closure.values()].map(p => `${p.name}@${p.version}`))
    assert.equal(inventory.packages.length, ids.size, "one entry per name@version")
    assert.equal(new Set(inventory.packages.map(p => `${p.name}@${p.version}`)).size, inventory.packages.length)
    await assert.rejects(readFile(join(out, "stale@0.0.1/LICENSE")), "the output folder is emptied first")
    const mermaid = inventory.packages.find(p => p.name === "mermaid")
    assert.ok(mermaid?.files.some(f => f.source.endsWith("/THIRD_PARTY_NOTICES")), "mermaid's bundled third-party notices are copied")
    for (const entry of inventory.packages) {
      assert.ok(entry.files.length > 0, `${entry.name} has no licence file`)
      assert.ok(entry.license, `${entry.name} has no elected licence`)
      for (const file of entry.files) {
        const copied = await readFile(join(out, file.packagedPath.replace(/^runtime-licenses\/renderer\//, "")))
        const source = await readFile(join(project, file.source))
        assert.equal(file.sha256, sha(source))
        assert.equal(sha(copied), sha(source))
      }
    }
    assert.equal(resources.length, inventory.packages.reduce((n, p) => n + p.files.length, 0) + 1)
    const elkjs = inventory.packages.find(p => p.name === "elkjs")
    assert.equal(elkjs?.license, "GPL-3.0-or-later", "elkjs is used under its GPL option")
    const dompurify = inventory.packages.find(p => p.name === "dompurify")
    assert.equal(dompurify?.license, "Apache-2.0")
    const khroma = inventory.packages.find(p => p.name === "khroma")
    assert.equal(khroma?.license, "MIT", "khroma has no license field; MIT comes from its licence file")
  } finally { await rm(out, { recursive: true, force: true }) }
})

async function fakeProject(pkg: { license?: string; licenseFile?: string | null }) {
  const dir = await mkdtemp(join(tmpdir(), "renderer-fake-"))
  const lock = { packages: { "": { dependencies: { fake: "1.0.0" } }, "node_modules/fake": { version: "1.0.0", license: pkg.license } } }
  await writeFile(join(dir, "package-lock.json"), JSON.stringify(lock))
  await mkdir(join(dir, "node_modules/fake"), { recursive: true })
  await writeFile(join(dir, "node_modules/fake/package.json"), JSON.stringify({ name: "fake", version: "1.0.0", license: pkg.license }))
  if (pkg.licenseFile !== null) await writeFile(join(dir, "node_modules/fake/LICENSE"), pkg.licenseFile ?? "MIT License\n")
  return dir
}

test("WU-81: an unknown licence or a missing licence file fails and names the package", async () => {
  for (const [spec, pattern] of [[{ license: "SSPL-1.0" }, /fake@1\.0\.0.*SSPL-1\.0/], [{ license: "MIT", licenseFile: null }, /fake@1\.0\.0.*licence file/]] as const) {
    const dir = await fakeProject(spec)
    try {
      await assert.rejects(collectRendererLicenses(dir, { roots: ["fake"], outDir: join(dir, "out") }), pattern)
    } finally { await rm(dir, { recursive: true, force: true }) }
  }
})

type FakePkg = { path: string; name: string; version?: string; license?: string; deps?: Record<string, string>; peers?: Record<string, string>; optionalPeers?: string[]; optional?: boolean; installed?: boolean }
/** A project whose lock lists `pkgs`; installed ones get a package.json and an MIT LICENSE. */
async function fakeTree(rootDeps: string[], pkgs: FakePkg[]) {
  const dir = await mkdtemp(join(tmpdir(), "renderer-tree-"))
  const packages: Record<string, unknown> = { "": { dependencies: Object.fromEntries(rootDeps.map(d => [d, "*"])) } }
  for (const p of pkgs) {
    packages[p.path] = { version: p.version ?? "1.0.0", license: p.license ?? "MIT", dependencies: p.deps, peerDependencies: p.peers,
      peerDependenciesMeta: p.optionalPeers && Object.fromEntries(p.optionalPeers.map(n => [n, { optional: true }])), optional: p.optional }
    if (p.installed === false) continue
    await mkdir(join(dir, p.path), { recursive: true })
    await writeFile(join(dir, p.path, "package.json"), JSON.stringify({ name: p.name, version: p.version ?? "1.0.0", license: "MIT" }))
    await writeFile(join(dir, p.path, "LICENSE"), "MIT License\n")
  }
  await writeFile(join(dir, "package-lock.json"), JSON.stringify({ packages }))
  return dir
}
const names = (inv: { packages: { name: string; version: string }[] }) => inv.packages.map(p => `${p.name}@${p.version}`)

test("WU-80: closure boundaries — peers, duplicate copies, optional packages that are not installed", async () => {
  const dirs: string[] = []
  try {
    // A required peer is part of the closure; an optional peer that is not in the lock is skipped.
    let dir = await fakeTree(["a"], [{ path: "node_modules/a", name: "a", peers: { p: "*", q: "*" }, optionalPeers: ["q"] }, { path: "node_modules/p", name: "p" }])
    dirs.push(dir)
    assert.deepEqual(names((await collectRendererLicenses(dir, { roots: ["a"], outDir: join(dir, "out") })).inventory), ["a@1.0.0", "p@1.0.0"])
    // A required peer missing from the lock fails and names the package.
    dir = await fakeTree(["a"], [{ path: "node_modules/a", name: "a", peers: { p: "*" } }]); dirs.push(dir)
    await assert.rejects(collectRendererLicenses(dir, { roots: ["a"], outDir: join(dir, "out") }), /a.*p/)
    // The same name@version installed at two paths is listed (and copied) once.
    dir = await fakeTree(["a", "b"], [
      { path: "node_modules/a", name: "a", deps: { c: "1" } }, { path: "node_modules/a/node_modules/c", name: "c" },
      { path: "node_modules/b", name: "b", deps: { c: "1" } }, { path: "node_modules/b/node_modules/c", name: "c" },
    ]); dirs.push(dir)
    assert.deepEqual(names((await collectRendererLicenses(dir, { roots: ["a", "b"], outDir: join(dir, "out") })).inventory), ["a@1.0.0", "b@1.0.0", "c@1.0.0"])
    // An optional package in the lock but not installed on this machine is skipped; a required one fails with its name.
    dir = await fakeTree(["a"], [{ path: "node_modules/a", name: "a", deps: { o: "1" } }, { path: "node_modules/o", name: "o", optional: true, installed: false }]); dirs.push(dir)
    assert.deepEqual(names((await collectRendererLicenses(dir, { roots: ["a"], outDir: join(dir, "out") })).inventory), ["a@1.0.0"])
    dir = await fakeTree(["a"], [{ path: "node_modules/a", name: "a", deps: { r: "1" } }, { path: "node_modules/r", name: "r", installed: false }]); dirs.push(dir)
    await assert.rejects(collectRendererLicenses(dir, { roots: ["a"], outDir: join(dir, "out") }), /r@1\.0\.0/)
  } finally { for (const d of dirs) await rm(d, { recursive: true, force: true }) }
})

test("WU-82: one copy each of @codemirror/state, @codemirror/view, @codemirror/language and @lezer/common", async () => {
  const lock = JSON.parse(await readFile(join(project, "package-lock.json"), "utf8"))
  for (const name of ["@codemirror/state", "@codemirror/view", "@codemirror/language", "@lezer/common"]) assert.equal(lockCopies(lock, name), 1, name)
})

// Static wiring check only. WU-83 itself (provenance.json of a real prepare-package-resources run, checked by
// tests/packaging/packaged-resources.test.ts) is not covered here and must not be recorded as passed from this test.
test("WU-83 (wiring only): prepare-package-resources calls the renderer licence inventory", async () => {
  const source = await readFile(join(project, "scripts/prepare-package-resources.mjs"), "utf8")
  assert.match(source, /collectRendererLicenses\(project, \{outDir: join\(licenses, 'renderer'\)\}\)/)
  assert.match(source, /resources\.push\(\.\.\.\(await collectRendererLicenses/)
  // Full packaging (sha256 of every provenance resource, packaged copy included) runs in tests/packaging/packaged-resources.test.ts.
})

// docs/630 WU-86 (plan §4.11 离线): KaTeX ships woff2 / woff / ttf; the static UI protocol serves each with its font type.
test("WU-86: static-ui serves KaTeX font files with font MIME types (woff → font/woff)", async () => {
  const { staticUiResponse } = await import("../../desktop/main/static-ui")
  const dir = await mkdtemp(join(tmpdir(), "static-ui-fonts-"))
  try {
    await mkdir(join(dir, "_next/static/media"), { recursive: true })
    const types: Record<string, string> = { woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf" }
    for (const ext of Object.keys(types)) await writeFile(join(dir, `_next/static/media/KaTeX_Main-Regular.${ext}`), "font")
    for (const [ext, type] of Object.entries(types)) {
      const response = await staticUiResponse(new Request(`shakeink://app/_next/static/media/KaTeX_Main-Regular.${ext}`), dir)
      assert.equal(response.status, 200, ext)
      assert.equal(response.headers.get("content-type"), type, ext)
      assert.match(response.headers.get("content-security-policy") ?? "", /font-src 'self' data:/)
    }
  } finally { await rm(dir, { recursive: true, force: true }) }
})
