import {fork} from 'node:child_process'
import {isAbsolute} from 'node:path'
import {RpcPeer,type RpcPort} from './rpc'

type Channel=RpcPort & {close():void}

/** The only non-worker entry is a one-shot child of the owning service.
 * Losing its parent must stop it, even while opening a database. */
export function initializerChannel():Channel {
  if(!process.send || !process.connected || process.argv.length!==2)throw Error('初始化进程必须连接到本地服务')
  let finished=false
  const abort=()=>{if(!finished)process.exit(1)}
  process.once('disconnect',abort)
  process.once('error',abort)
  return {
    on:(_,listener)=>process.on('message',listener),
    removeListener:(_,listener)=>process.off('message',listener),
    postMessage(value){process.send!(value as object,error=>{if(error)abort()})},
    close(){finished=true;process.disconnect()},
  }
}

export async function initializeInChild<T>(
  entry:string, options:{root:string;migrations:string;databaseSeed:string;id:string},
  check:()=>Promise<void>,
):Promise<T>{
  if(!isAbsolute(entry)||!isAbsolute(process.execPath))throw Error('初始化入口无效')
  // Do not forward Node flags, the environment of the desktop session, or
  // credentials. The packaged executable itself is the runtime on every OS.
  const env:NodeJS.ProcessEnv={ELECTRON_RUN_AS_NODE:'1',NODE_ENV:'production'}
  for(const key of ['SystemRoot','WINDIR','TEMP','TMP','TMPDIR','LANG','LC_ALL']){
    if(process.env[key])env[key]=process.env[key]
  }
  const child=fork(entry,[],{execPath:process.execPath,execArgv:[],env,
    cwd:options.root,serialization:'advanced',windowsHide:true,stdio:['ignore','ignore','ignore','ipc']})
  let started=false
  let closed=false
  const peer=new RpcPeer({
    on:(_,listener)=>child.on('message',listener),
    removeListener:(_,listener)=>child.off('message',listener),
    postMessage(value){child.send(value as object,error=>{if(error)stop()})},
  },async method=>{
    if(method==='options' && !started){
      started=true
      await check()
      return options
    }
    if(method!=='verify-lease'||!started)throw Error('初始化操作无效')
    await check()
    return true
  })
  function stop(){
    peer.dispose()
    if(!closed && child.pid && child.exitCode===null && child.signalCode===null)child.kill('SIGKILL')
  }
  const exit=new Promise<boolean>(resolve=>child.once('close',(code,signal)=>{
    closed=true
    peer.dispose()
    resolve(code===0 && signal===null)
  }))
  child.once('error',stop)
  child.once('disconnect',()=>peer.dispose())
  const timer=setTimeout(stop,30000)
  try{
    const lists=await peer.call<T>('initial-lists')
    if(!started || await peer.call('close')!==true || !await exit)throw Error('收件箱初始化进程异常退出')
    return lists
  } finally {
    clearTimeout(timer)
    stop()
    await exit
  }
}
