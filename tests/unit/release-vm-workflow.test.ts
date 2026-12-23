import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'

const require = createRequire(import.meta.url)
const read = (path: string) => readFileSync(path, 'utf8')

test('R03 the AppImage desktop entry does not turn off the sandbox', () => {
  const config = require('../../electron-builder.config.cjs')
  assert.deepEqual(config.linux.executableArgs, [])
})

test('R03 only the dedicated branch can dispatch the standard VM workflow', () => {
  const yaml = require('js-yaml')
  const dispatch = yaml.load(read('.github/workflows/release-020.yml'))
  assert.deepEqual(dispatch.on, {push:{branches:['build/0.2.0-vm']}})
  assert.deepEqual(dispatch.permissions, {contents:'read'})
  assert.deepEqual(dispatch.jobs.packages.strategy.matrix.include, [
    {target:'win-x64', vm:'windows-2025'}, {target:'linux-x64', vm:'ubuntu-22.04'},
  ])
  assert.deepEqual(dispatch.jobs.signed.strategy.matrix.include, [
    {target:'mac-arm64', vm:'macos-15'}, {target:'mac-x64', vm:'macos-15-intel'},
  ])
  assert.match(dispatch.jobs.signed.if, /signed-mac/)
  assert.equal(dispatch.jobs.packages.uses, dispatch.jobs.signed.uses)
  const jobText = read(dispatch.jobs.packages.uses)
  const worker = yaml.load(jobText)
  assert.deepEqual(worker.permissions, {contents:'read'})
  assert.deepEqual(Object.keys(worker.on), ['workflow_call'])
  assert.equal(worker.jobs.check.needs, 'package')
  assert.equal(worker.jobs.check['runs-on'], worker.jobs.package['runs-on'])
  assert.match(jobText,/needs\.package\.outputs\.sha256/)
  assert.match(jobText,/node node_modules\/electron\/install.js/)
  assert.match(jobText,/npm run package\b/)
  assert.match(jobText,/release-vm-artifact.mjs verify/)
  assert.match(jobText,/release-vm-smoke.mjs/)
  assert.doesNotMatch(jobText, /secrets\.|--no-sandbox|contents: write|\bgh release\b|continue-on-error/)
  for (const job of Object.values(worker.jobs) as any[]) {
    for (const step of job.steps) if (step.uses) assert.match(step.uses,/^actions\/[\w-]+@[\da-f]{40}$/)
  }
})
