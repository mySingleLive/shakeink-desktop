"use client"
import {useEffect,useRef,type RefObject} from "react"
import {registerDesktopCommandTarget,visibleDesktopCommandTarget} from "./command-runtime"
import {floatingOwner} from "./floating-layers"
import type {CommandHandler} from "./command-targets"
export function useDesktopCommands(commands:Record<string,CommandHandler>,root?:RefObject<HTMLElement|null>){
 const latest=useRef(commands);latest.current=commands
 const keys=Object.keys(commands).sort().join("\n")
 useEffect(()=>{
  const owner={}
  // docs/641: a floating layer of the root (the selection toolbar) is part of it for command targets too.
  return registerDesktopCommandTarget({owner,accepts:target=>!root||!!(visibleDesktopCommandTarget(root.current)&&visibleDesktopCommandTarget(target)&&target&&root.current&&(root.current.contains(target)||floatingOwner(target)===root.current)),
   commands:Object.fromEntries(keys.split("\n").filter(Boolean).map(id=>[id,{
    enabled:()=>{const command=latest.current[id];return !!command&&(typeof command==="function"||command.enabled?.()!==false)},
    run:()=>{const command=latest.current[id];return typeof command==="function"?command():command.run()},
   }]))})
 },[keys,root])
}
