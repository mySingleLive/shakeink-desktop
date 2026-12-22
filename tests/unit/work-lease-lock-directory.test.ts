import assert from 'node:assert/strict'
import { test } from 'node:test'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { hostname, tmpdir } from 'node:os'
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { mkdtemp, mkdir, readFile, writeFile, rm, realpath, readdir, lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { lockDirectory } from '../../desktop/service/workspaces'
import { CURRENT_NAMES } from '../../desktop/shared/brand-names'

const deadPid = (async () => {
  const child = spawn(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' })
  await once(child, 'exit')
  assert.ok(child.pid)
  assert.throws(() => process.kill(child.pid!, 0), { code: 'ESRCH' })
  return child.pid!
})()

const temporaryName = /^\.[0-9a-f-]{36}\.tmp$/u

async function work() {
  const path = await realpath(await mkdtemp(join(tmpdir(), 'shakeink-lock-directory-')))
  return { path, lock: join(path, CURRENT_NAMES.lock), ownerPath: join(path, CURRENT_NAMES.lock, 'owner.json'), cleanup: () => rm(path, { recursive: true, force: true }) }
}

test('WLP-60/65: acquisition publishes a complete owner record and leaves no temporary behind', async () => {
  const w = await work()
  try {
    const release = await lockDirectory(w.path, CURRENT_NAMES)
    assert.deepEqual(await readdir(w.lock), ['owner.json'])
    const owner = JSON.parse(await readFile(w.ownerPath, 'utf8'))
    assert.equal(owner.pid, process.pid); assert.equal(owner.host, hostname()); assert.match(owner.token, /^[0-9a-f-]{36}$/u)
    assert.deepEqual((await readdir(w.path)).filter(name => temporaryName.test(name)), [])
    await release.assertHeld()
    await release()
    await assert.rejects(lstat(w.lock), { code: 'ENOENT' })
  } finally { await w.cleanup() }
})

test('WLP-61/63: a failed atomic move reclaims our own empty lock and its temporary, and reports the failure', async () => {
  const w = await work(), original = fs.renameSync
  try {
    fs.renameSync = ((from: fs.PathLike, to: fs.PathLike) => {
      if (String(to).endsWith('owner.json')) throw Object.assign(Error('private kernel IO'), { code: 'EIO' })
      return Reflect.apply(original, fs, [from, to])
    }) as typeof fs.renameSync; syncBuiltinESMExports()
    await assert.rejects(lockDirectory(w.path, CURRENT_NAMES), { code: 'EIO' })
    assert.deepEqual(await readdir(w.path), [])
  } finally { fs.renameSync = original; syncBuiltinESMExports(); await w.cleanup() }
})

test('WLP-64: an existing stale or live lease keeps its bytes and the attempt leaves no temporary', async () => {
  for (const scenario of ['stale', 'live'] as const) {
    const w = await work()
    try {
      await mkdir(w.lock)
      const owner = JSON.stringify({ token: randomUUID(), pid: scenario === 'live' ? process.pid : await deadPid, host: hostname() })
      await writeFile(w.ownerPath, owner)
      const error = await lockDirectory(w.path, CURRENT_NAMES).then(() => null, (reason: unknown) => reason)
      assert.ok(error instanceof Error)
      if (scenario === 'stale') assert.equal((error as { code?: string }).code, 'WORK_LEASE_STALE')
      else assert.match((error as Error).message, /其他进程/)
      assert.equal(await readFile(w.ownerPath, 'utf8'), owner)
      assert.deepEqual((await readdir(w.path)).filter(name => temporaryName.test(name)), [])
    } finally { await w.cleanup() }
  }
})

test('WLP-65b: a lease whose owner record changed is refused and kept', async () => {
  const w = await work()
  try {
    const release = await lockDirectory(w.path, CURRENT_NAMES)
    await writeFile(w.ownerPath, JSON.stringify({ token: randomUUID(), pid: process.pid, host: hostname() }))
    await assert.rejects(release.assertHeld(), /归属发生变化/)
    assert.deepEqual(await readdir(w.lock), ['owner.json'])
  } finally { await w.cleanup() }
})

test('671 one ctime-only transition retries once, persistent drift and other metadata changes fail closed', async () => {
  const w=await work(), original=fs.fstatSync
  try {
    const lease=await lockDirectory(w.path,CURRENT_NAMES)
    for(const scenario of ['once','always','uid','gid','mode','mtimeNs','size','ino','dev','nlink'] as const){
      let calls=0
      fs.fstatSync=((...args:Parameters<typeof original>)=>{
        const info=original(...args) as fs.BigIntStats
        calls++
        if(scenario==='once'&&calls!==2)return info
        const key=scenario==='once'||scenario==='always'?'ctimeNs':scenario
        return Object.assign(info,{[key]:info[key]+BigInt(calls)})
      }) as typeof fs.fstatSync
      syncBuiltinESMExports()
      if(scenario==='once'){await lease.assertHeld();assert.equal(calls,4)}
      else {await assert.rejects(lease.assertHeld(),/归属发生变化/);assert.ok(calls<=4)}
      if(scenario==='always') {assert.equal(calls,4);await assert.rejects(lease(),/归属发生变化/)}
      assert.ok((await lstat(w.ownerPath)).isFile())
    }
    fs.fstatSync=original;syncBuiltinESMExports()
    await lease();await lease()
    await assert.rejects(lstat(w.lock),{code:'ENOENT'})
  } finally {fs.fstatSync=original;syncBuiltinESMExports();await w.cleanup()}
})

type Fixture=Awaited<ReturnType<typeof work>>
const changes=['replacement','same token','permissions','mtime','symlink','hardlink','directory','extra'] as const
function change(w:Fixture,scenario:typeof changes[number]){
  const path=w.ownerPath, saved=join(w.path,'saved'), bytes=fs.readFileSync(path)
  switch(scenario){
    case 'replacement':fs.renameSync(path,saved);fs.writeFileSync(path,bytes,{mode:0o600});break
    case 'same token':fs.writeFileSync(path,JSON.stringify({...JSON.parse(bytes.toString()),host:'foreign'}));break
    case 'permissions':fs.chmodSync(path,0o644);break
    case 'mtime':fs.utimesSync(path,10,10);break
    case 'symlink':fs.renameSync(path,saved);fs.symlinkSync(saved,path);break
    case 'hardlink':fs.linkSync(path,saved);break
    case 'directory':fs.renameSync(w.lock,saved);fs.mkdirSync(w.lock);fs.renameSync(join(saved,'owner.json'),path);break
    case 'extra':fs.writeFileSync(join(w.lock,'extra'),'preserve');break
  }
  return fs.readFileSync(path)
}

test('671 release checks the original directory, owner identity, metadata and contents before unlink', async () => {
  for(const scenario of changes){
    const w=await work()
    try {
      const lease=await lockDirectory(w.path,CURRENT_NAMES), bytes=change(w,scenario)
      await assert.rejects(lease(),scenario)
      assert.deepEqual(await readFile(w.ownerPath),bytes)
      if(scenario==='extra') {await rm(join(w.lock,'extra'));await lease();await lease()}
    }finally{await w.cleanup()}
  }
})

test('671 failed acquisition rolls back only an unchanged published owner and empty surroundings',async()=>{
  for(const scenario of ['unchanged',...changes] as const){
    const w=await work(), original=fs.promises.open
    let retained:Buffer|undefined
    try{
      fs.promises.open=async (...args:Parameters<typeof original>)=>{
        if(args[0]===w.lock){
          if(scenario!=='unchanged')retained=change(w,scenario)
          throw Object.assign(Error('directory sync failed'),{code:'EIO'})
        }
        return original(...args)
      }
      syncBuiltinESMExports()
      await assert.rejects(lockDirectory(w.path,CURRENT_NAMES),{code:'EIO'})
      if(scenario==='unchanged')assert.deepEqual(await readdir(w.path),[])
      else assert.deepEqual(await readFile(w.ownerPath),retained,scenario)
    }finally{fs.promises.open=original;syncBuiltinESMExports();await w.cleanup()}
  }
})

test('671 a byte mismatch during the read cannot pass on token or matching file stats',async()=>{
  const w=await work(), original=fs.readSync
  try {
    const lease=await lockDirectory(w.path,CURRENT_NAMES)
    fs.readSync=((...args:Parameters<typeof original>)=>{
      const count=original(...args)
      if(count&&Buffer.isBuffer(args[1]))args[1][0]^=1
      return count
    }) as typeof fs.readSync
    syncBuiltinESMExports()
    await assert.rejects(lease.assertHeld(),/归属发生变化/)
    await assert.rejects(lease(),/归属发生变化/)
    assert.ok((await lstat(w.ownerPath)).isFile())
  }finally{fs.readSync=original;syncBuiltinESMExports();await w.cleanup()}
})

test('671 acquisition keeps the temporary handle identity across publication, with no repeated rollback read on an unstable lease',async()=>{
  for (const scenario of ['swapped','unstable'] as const) {
    const w=await work(), rename=fs.renameSync, stat=fs.fstatSync
    let published=false, reads=0
    try{
      fs.renameSync=((from:fs.PathLike,to:fs.PathLike)=>{
        rename(from,to)
        if(to===w.ownerPath){
          published=true
          if(scenario==='swapped'){
            const bytes=fs.readFileSync(to)
            rename(to,join(w.path,'original'))
            fs.writeFileSync(to,bytes,{mode:0o600})
          }
        }
      }) as typeof fs.renameSync
      fs.fstatSync=((...args:Parameters<typeof stat>)=>{
        const info=stat(...args) as fs.BigIntStats
        if(published&&scenario==='unstable'&&++reads<=4)info.ctimeNs+=BigInt(reads)
        return info
      }) as typeof fs.fstatSync
      syncBuiltinESMExports()
      await assert.rejects(lockDirectory(w.path,CURRENT_NAMES),/归属发生变化/)
      if(scenario==='unstable')assert.equal(reads,4)
      assert.ok((await lstat(w.ownerPath)).isFile())
    }finally{fs.renameSync=rename;fs.fstatSync=stat;syncBuiltinESMExports();await w.cleanup()}
  }
})

test('671 retrying a failed directory removal does not delete later contents or another lease',async()=>{
  const w=await work(), original=fs.rmdirSync
  try {
    const lease=await lockDirectory(w.path,CURRENT_NAMES)
    fs.rmdirSync=()=>{throw Object.assign(Error('busy'),{code:'EBUSY'})}
    syncBuiltinESMExports()
    await assert.rejects(lease(),{code:'EBUSY'})
    fs.rmdirSync=original;syncBuiltinESMExports()
    await writeFile(w.ownerPath,'keep')
    await assert.rejects(lease(),/未知文件/)
    assert.equal(await readFile(w.ownerPath,'utf8'),'keep')
    await rm(w.ownerPath)
    await lease()
    const next=await lockDirectory(w.path,CURRENT_NAMES)
    await lease();await next.assertHeld();await next()
  }finally{fs.rmdirSync=original;syncBuiltinESMExports();await w.cleanup()}
})
