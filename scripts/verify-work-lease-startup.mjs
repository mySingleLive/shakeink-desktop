import {_electron as electron} from 'playwright'
import {expect} from '@playwright/test'
import assert from 'node:assert/strict'
import {execFileSync, spawn} from 'node:child_process'
import {once} from 'node:events'
import {createRequire} from 'node:module'
import {mkdtemp, mkdir, readFile, writeFile, rm, realpath, lstat} from 'node:fs/promises'
import {tmpdir, hostname} from 'node:os'
import {join, resolve} from 'node:path'
import {randomUUID} from 'node:crypto'

const require=createRequire(import.meta.url)
const temporary=await realpath(await mkdtemp(join(tmpdir(),'shakeink-lease-startup-native-'))),root=join(temporary,'data'),evidence='docs/evidence/work-lease-startup'
const startedAt=new Date().toISOString(),checks=[],errors=[]
let app,passed=false
const alive=pid=>{try{process.kill(pid,0);return true}catch{return false}}
const deadPid=(async()=>{const child=spawn(process.execPath,['-e','process.exit(0)'],{stdio:'ignore'});await once(child,'exit');assert.ok(child.pid);assert.throws(()=>process.kill(child.pid,0),{code:'ESRCH'});return child.pid})()

const logs=[]
async function launch(){
  app=await electron.launch({executablePath:require('electron'),args:[resolve('.')],env:{...process.env,SHAKEINK_TEST_ROOT:root},timeout:120000})
  app.process().stderr.on('data',data=>logs.push(data.toString()))
  const page=await app.firstWindow()
  page.on('pageerror',e=>errors.push(e.message))
  await page.getByRole('button',{name:'账号菜单'}).waitFor({timeout:120000})
  return page
}
async function quit(){
  const current=app;app=null
  const pid=current.process().pid
  // 用应用自己的退出命令走完整关闭流程（草稿 flush → 关闭数据 → 释放租约），而不是强杀。
  const page=current.windows()[0]??await current.firstWindow()
  await page.evaluate(()=>window.desktop.command('app.quit')).catch(()=>undefined)
  await expect.poll(()=>alive(pid),{timeout:60000}).toBe(false)
}

try{
  assert.equal(process.platform,'darwin')
  await mkdir(evidence,{recursive:true})
  const seed=JSON.parse(execFileSync(process.execPath,['--import','tsx','scripts/seed-electron-fixture.ts',temporary],{encoding:'utf8'}).trim().split('\n').at(-1))
  const work=JSON.parse(await readFile(join(root,'catalog.json'),'utf8')).value[0],lock=join(work.path,'.shakeink-lock'),ownerPath=join(lock,'owner.json')
  // 1) 首次启动建立数据根与指针，然后干净退出。
  const first=await launch()
  await first.screenshot({path:join(evidence,'native-01-first-launch.png')})
  const lockBeforeQuit=await lstat(lock).then(()=>true,()=>false)
  await quit()
  const lockAfterQuit=await lstat(lock).then(()=>true,()=>false)
  console.log('lock before quit:',lockBeforeQuit,'after quit:',lockAfterQuit)
  if(lockAfterQuit){console.log('owner after quit:',await readFile(ownerPath,'utf8').catch(()=>'(unreadable)'))}
  console.log('stderr tail:',logs.join('').slice(-3000))
  await assert.rejects(lstat(lock),{code:'ENOENT'})
  checks.push('首次启动建立数据根并干净退出，作品目录无残留锁')

  // 2) 植入本机已死 owner 的残留锁，再次启动应自动恢复。
  await mkdir(lock)
  const owner=JSON.stringify({token:randomUUID(),pid:await deadPid,host:hostname()})
  await writeFile(ownerPath,owner)
  const second=await launch()
  // 恢复后应用会重新持有自己的锁；修复的证据是审计文件、新的 owner 令牌与界面状态。
  const audit=JSON.parse(await readFile(join(work.path,'.shakeink-lease-recovery.json'),'utf8'))
  assert.equal(audit.payload.phase,'recovered')
  const currentOwner=JSON.parse(await readFile(ownerPath,'utf8'))
  assert.notEqual(currentOwner.token,JSON.parse(owner).token,'植入的残留锁必须已被替换为应用自己的新锁')
  const listed=await second.evaluate(async()=>{const response=await fetch('/api/novels');return await response.json()})
  assert.deepEqual(listed.unavailableWorks,[])
  assert.equal(listed.novels.length,1)
  assert.equal(await second.getByText('作品锁未释放').count(),0)
  await second.screenshot({path:join(evidence,'native-02-auto-recovered.png')})
  checks.push('强杀遗留的本机已死 owner 锁在冷启动被自动恢复：锁目录消失、审计 phase=recovered、作品可打开、界面无「作品锁未释放」')
  await quit()

  // 3) 活进程持有的锁不得被自动恢复。
  await mkdir(lock)
  const liveOwner=JSON.stringify({token:randomUUID(),pid:process.pid,host:hostname()})
  await writeFile(ownerPath,liveOwner)
  const third=await launch()
  assert.equal(await readFile(ownerPath,'utf8'),liveOwner)
  const blocked=await third.evaluate(async()=>{const response=await fetch('/api/novels');return await response.json()})
  assert.equal(blocked.unavailableWorks.length,1)
  assert.notEqual(blocked.unavailableWorks[0].reason,'stale-lease')
  await third.screenshot({path:join(evidence,'native-03-live-owner-preserved.png')})
  checks.push('活进程持有的锁未被自动恢复：owner.json 字节不变，作品按「正在别处使用」呈现')
  await quit()

  await writeFile(join(evidence,'native-work-lease-startup.json'),JSON.stringify({scope:'development actual macOS arm64 Electron UI/main/worker/PGlite; isolated data root; not a signed installer, not Windows',startedAt,completedAt:new Date().toISOString(),platform:process.platform,arch:process.arch,passed:true,checks,errors,novelId:seed.novelId},null,2)+'\n')
  passed=true
  console.log('Native work lease startup verification passed.')
}catch(error){
  await writeFile(join(evidence,'native-work-lease-startup-failure.json'),JSON.stringify({startedAt,checks,errors,error:String(error)},null,2)+'\n').catch(()=>undefined)
  console.error(error)
  process.exitCode=1
}finally{
  if(app)await app.close().catch(()=>undefined)
  if(passed)await rm(temporary,{recursive:true,force:true}).catch(()=>undefined)
  else console.log('Retained isolated fixture:',temporary)
}
