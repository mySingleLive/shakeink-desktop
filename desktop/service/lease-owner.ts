import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, type BigIntStats } from 'node:fs'

function changed(): never { throw Error('作品目录锁归属发生变化') }

/** Only for bytes this worker wrote and a stat taken from its original handle.
 * A rename can change ctime. Require one stable read after any ctime transition;
 * never retry a change in the underlying file, permissions or payload. */
export function assertLeaseOwner(path:string, original:BigIntStats, bytes:Buffer, guard:()=>void) {
  function check(s:BigIntStats) {
    if (!s.isFile() || s.isSymbolicLink() || s.nlink!==1n || s.dev!==original.dev || s.ino!==original.ino ||
        s.size!==original.size || s.mtimeNs!==original.mtimeNs || s.mode!==original.mode ||
        s.uid!==original.uid || s.gid!==original.gid) changed()
    return s.ctimeNs
  }
  check(original)
  if (bytes.length>4096 || BigInt(bytes.length)!==original.size) changed()
  for (let attempt=0;attempt<2;attempt++) {
    guard()
    const start=check(lstatSync(path,{bigint:true}))
    const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
    let stable:boolean
    try {
      const opened=check(fstatSync(fd,{bigint:true}))
      const data=Buffer.alloc(bytes.length+1)
      let offset=0
      while(offset<data.length) {
        const count=readSync(fd,data,offset,data.length-offset,null)
        if(!count)break
        offset+=count
      }
      if(!data.subarray(0,offset).equals(bytes))changed()
      const end=check(fstatSync(fd,{bigint:true}))
      stable=start===opened&&opened===end
    } finally { closeSync(fd) }
    guard()
    const current=check(lstatSync(path,{bigint:true}))
    if(stable&&current===start)return
  }
  changed()
}
