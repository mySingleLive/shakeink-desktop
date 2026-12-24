import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'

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
  assert.deepEqual(dispatch.permissions, {contents:'read', actions:'read'})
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
  assert.deepEqual(worker.permissions, {contents:'read', actions:'read'})
  assert.deepEqual(Object.keys(worker.on), ['workflow_call'])
  assert.equal(worker.jobs.check.needs, 'package')
  assert.equal(worker.jobs.check['runs-on'], '${{ inputs.vm }}')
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

const worker = require('js-yaml').load(read('.github/workflows/release-020-target.yml'))
test('R03 reassembly uses Linux for byte transfer only and never consumes a second Mac runner', () => {
  const mac = "startsWith(inputs.target, 'mac-')"
  const {package:transfer, check} = worker.jobs
  assert.equal(transfer['runs-on'], "${{ " + mac + " && 'ubuntu-22.04' || inputs.vm }}")
  const build = transfer.steps.find((s:any) => s.run?.includes('npm run package'))
  const restore = transfer.steps.find((s:any) => s.id === 'restore')
  const assemble = transfer.steps.find((s:any) => s.name?.startsWith('Reassemble'))
  assert.equal(assemble.if, mac)
  for (const step of [build,restore]) assert.ok(step.if.startsWith('${{ !' + mac + ' && '))
  assert.doesNotMatch(JSON.stringify(transfer),/hdiutil|stapler|release-vm-smoke/)
  assert.equal(check['runs-on'], '${{ inputs.vm }}')
  const launch = check.steps.find((s:any) => s.run?.includes('hdiutil attach'))
  assert.equal(launch.if, "runner.os == 'macOS'")
  assert.match(launch.run,/node driver\/release-vm-smoke/)
})

test('R03 an ARM-only retry retains the signed Mac workflow and leaves other targets idle', () => {
  const {jobs} = require('js-yaml').load(read('.github/workflows/release-020.yml'))
  const signed = "contains(github.event.head_commit.message, '[signed-mac]')"
  const arm = "contains(github.event.head_commit.message, '[arm26]')"
  assert.deepEqual(Object.keys(jobs),['packages','signed','arm26'])
  assert.deepEqual(jobs.arm26.with, {target:'mac-arm64',vm:'macos-26'})
  assert.equal(jobs.arm26.uses, jobs.signed.uses)
  assert.equal(jobs.arm26.strategy, undefined)
  assert.equal(jobs.packages.if, '${{ !' + arm + ' }}')
  assert.equal(jobs.signed.if, signed + ' && !' + arm)
  assert.equal(jobs.arm26.if, signed + ' && ' + arm)
})

test('R04 one exact DMG hash line and native executable are required before launch', {skip:process.platform !== 'darwin'}, t => {
  const assemble = worker.jobs.package.steps.find((s:any) => s.name?.startsWith('Reassemble')).run
  const cwd = mkdtempSync(join(tmpdir(),'shakeink-reassembly-'))
  t.after(() => rmSync(cwd, {recursive:true,force:true}))
  for (const target of ['mac-arm64','mac-x64']) {
    const dir = join(cwd,'.vm-input',target)
    mkdirSync(dir,{recursive:true})
    writeFileSync(join(dir,'part-000'),target)
    const digest = createHash('sha256').update(target).digest('hex')
    const line = digest + '  ShakeInk-0.2.0-' + target + '.dmg\n'
    const run = (data:string) => {
      writeFileSync(join(dir,'SHA256SUMS.txt'),data)
      return spawnSync('/bin/bash',['--noprofile','--norc','-c',assemble], {cwd,env:{...process.env,TARGET:target}}).status
    }
    assert.equal(run(line),0)
    for (const invalid of ['',line+line,line.replace(digest,'0'.repeat(64)),line.replace(target,'mac-other')]) {
      assert.notEqual(run(invalid),0)
    }
  }
  const check = worker.jobs.check.steps.find((s:any) => s.name?.startsWith('Verify, mount')).run
  assert.match(check,/lipo .* -verify_arch .*\n[\s\S]*node driver\/release-vm-smoke/)
})
test('R03 final run downloads the pinned original Windows and Linux artifacts without rebuilding', () => {
  const steps = worker.jobs.package.steps
  const build = steps.find((s:any) => s.run?.includes('npm run package'))
  const restore = steps.find((s:any) => s.uses?.startsWith('actions/download-artifact@'))
  assert.match(build.if, /!contains\(github.event.head_commit.message, '\[signed-mac\]'\)/)
  assert.equal(restore.if, build.if.replace('!contains', 'contains'))
  assert.equal(restore.with['run-id'], '51210669631')
  assert.equal(restore.with['github-token'], '${{ github.token }}')
  assert.equal(restore.with.name, 'package-${{ inputs.target }}')
  assert.match(worker.env.BUILD_COMMIT, /55489f8058afb1209a91f38b4a5376c9fb39c588/)
  const collect = steps.find((s:any) => s.id === 'collect').run
  assert.match(collect,/a057b7be7d185afa324977594fb978233f576df7dc6cd47030b7a481d370a535/)
  assert.match(collect,/a0e0405f9fd216276be3d1e7b8f1747a64023552960eb1c8b5df3bb2f7d3bd9e/)
  assert.match(collect,/release-vm-artifact.mjs verify/)
})

test('R07 Mac VM hardware evidence rejects translation, unexpected readings and command failures', {skip:process.platform === 'win32'}, () => {
  const probe = worker.jobs.check.steps.find((s:any) => s.name === 'Record and verify native Mac hardware')
  assert.equal(probe.if, "runner.os == 'macOS'")
  const simulate = (target:string, machine:string, translated:string, vendor='GenuineIntel', status=0, arm='1') => {
    const script = `
      sw_vers() { echo macOS; }
      uname() { echo "$MACHINE"; }
      sysctl() {
        case "$2" in
          sysctl.proc_translated) echo "$TRANSLATED"; return "$STATUS";;
          hw.optional.arm64) echo "$ARM";;
          machdep.cpu.vendor) echo "$VENDOR";;
          *) return 2;;
        esac
      }
      ${probe.run.replace('> evidence/os.txt','')}`
    return spawnSync('/bin/bash',['--noprofile','--norc','-c',script],{encoding:'utf8',env:{
      NODE_ENV:'test', TARGET:target, MACHINE:machine, TRANSLATED:translated, VENDOR:vendor, STATUS:String(status), ARM:arm,
    }})
  }
  const arm = simulate('mac-arm64','arm64','0')
  assert.equal(arm.status,0,arm.stderr)
  assert.match(arm.stdout,/proc_translated=0/)
  for (const value of ['', '0']) {
    const intel = simulate('mac-x64','x86_64',value)
    assert.equal(intel.status,0,intel.stderr)
    assert.match(intel.stdout,/GenuineIntel/)
  }
  for (const value of ['1', '2', 'error']) assert.notEqual(simulate('mac-x64','x86_64',value).status,0)
  assert.notEqual(simulate('mac-x64','x86_64','','GenuineIntel',1).status,0)
  assert.notEqual(simulate('mac-x64','x86_64','0','other').status,0)
  assert.notEqual(simulate('mac-arm64','arm64','').status,0)
  assert.notEqual(simulate('mac-arm64','x86_64','0').status,0)
  assert.notEqual(simulate('mac-arm64','arm64','0','',0,'0').status,0)
})
