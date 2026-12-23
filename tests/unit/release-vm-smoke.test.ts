import assert from 'node:assert/strict'
import test from 'node:test'
import {checkRuntime, launchEnvironment, checkExit, themeToSelect} from '../../scripts/release-vm-smoke.mjs'

const linux = {
  platform:'linux', arch:'x64', version:'0.2.0', packaged:true, sandbox:true, sandboxDisabled:false,
  visible:true, servers:0, executable:'/tmp/.mount_A/ShakeInk', appPath:'/tmp/.mount_A/resources/app',
  image:'/home/test/release.AppImage', appDir:'/tmp/.mount_A',
}
const expected = {platform:'linux', arch:'x64', executable:linux.image}

test('R06 verifies the mounted AppImage, its resources and the exact file passed to Electron', () => {
  checkRuntime(linux, expected)
  for (const invalid of [
    {image:'/other.AppImage'}, {appDir:''}, {executable:'/tmp/.mount_AB/ShakeInk'},
    {appPath:'/tmp/source'}, {packaged:false}, {platform:'darwin'}, {arch:'arm64'},
    {sandbox:false}, {sandboxDisabled:true}, {version:'0.1.0'}, {visible:false}, {servers:1},
  ]) assert.throws(() => checkRuntime({...linux, ...invalid}, expected))
})
test('R06 rejects a separate source Electron or the wrong installed binary on Mac and Windows', () => {
  for (const [platform, executable, appPath] of [
    ['darwin','/VM/玄印写作.app/Contents/MacOS/玄印写作','/VM/玄印写作.app/Contents/Resources/app'],
    ['win32','D:\\VM\\玄印写作.exe','D:\\VM\\resources\\app'],
  ]) {
    const runtime = {...linux, platform, executable, appPath}
    const target = {...expected, platform, executable}
    checkRuntime(runtime, target)
    assert.throws(() => checkRuntime({...runtime, executable:executable + '.other'}, target))
    assert.throws(() => checkRuntime({...runtime, appPath:'/source'}, target))
  }
})
test('R06 strips debug, sandbox overrides, unrelated secrets and test hooks for fresh launches', () => {
  const env = launchEnvironment('/isolated/root', {
    NODE_ENV:'test', DISPLAY:':99', PATH:'/bin', SystemRoot:'C:\\Windows', NODE_OPTIONS:'invalid', NODE_PATH:'inherited',
    ELECTRON_DISABLE_SANDBOX:'1', ELECTRON_RUN_AS_NODE:'1', SHAKEINK_TEST_WINDOW_LOAD_FAILURE:'always',
    SHAKEINK_TEST_ROOT:'/existing', GITHUB_TOKEN:'sensitive', APPLE_ID:'account',
  })
  assert.deepEqual(env, {DISPLAY:':99', PATH:'/bin', SystemRoot:'C:\\Windows', SHAKEINK_TEST_ROOT:'/isolated/root'})
})
test('R06 requires normal exit and a real change away from the initial theme', () => {
  checkExit(0, null)
  for (const [code, signal] of [[null,'SIGTERM'], [0,'SIGKILL'], [null,null], [1,null]]) {
    assert.throws(() => checkExit(code,signal))
  }
  assert.equal(themeToSelect('ink'),'paper')
  assert.equal(themeToSelect('paper'),'ink')
  assert.equal(themeToSelect('system'),'ink')
  assert.throws(() => themeToSelect(''))
})
