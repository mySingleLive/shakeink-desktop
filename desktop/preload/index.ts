import { contextBridge, ipcRenderer, webUtils } from "electron"
import type { DesktopBridge, DesktopEvent } from "../shared/ipc"
const bridge: DesktopBridge = {
  zhuque: action => ipcRenderer.invoke("desktop:zhuque", action),
  cancelZhuque: id => ipcRenderer.invoke("desktop:zhuque-cancel", id),
  novelImport: action=>ipcRenderer.invoke('desktop:novel-import',action),
  novelImportSources: action=>ipcRenderer.invoke('desktop:novel-import-sources',action),
  workEntry: ((action: unknown)=>ipcRenderer.invoke('desktop:work-entry',action)) as DesktopBridge['workEntry'],
  bootstrap: () => ipcRenderer.invoke("desktop:bootstrap"),
  // docs/631: a dropped File never leaves the renderer as an object; only its path crosses the bridge.
  pathForFile: (file: File) => webUtils.getPathForFile(file),
  persistDraft: (sessionId,snapshot) => ipcRenderer.invoke("desktop:draft-persist",sessionId,snapshot),
  readDraft: sessionId => ipcRenderer.invoke("desktop:draft-read",sessionId),
  markDraftReady: sessionId => ipcRenderer.invoke("desktop:draft-ready",sessionId),
  replyClose: (sessionId,id,reply) => ipcRenderer.invoke("desktop:close-reply",sessionId,id,reply),
  prompts: () => ipcRenderer.invoke("desktop:prompts"),
  replyPrompt: (id,value) => ipcRenderer.invoke("desktop:prompt-reply",{id,value}),
  exportFile: request=>ipcRenderer.invoke("desktop:file-export",request),
  cancelFileExport: id=>ipcRenderer.invoke("desktop:file-export-cancel",id),
  exportDraft: (sessionId,snapshot) => ipcRenderer.invoke("desktop:draft-export",sessionId,snapshot),
  request: request => ipcRenderer.invoke("desktop:request", request),
  cancelRequest: id => ipcRenderer.invoke("desktop:cancel", id),
  settings: action => ipcRenderer.invoke("desktop:settings", action),
  onboarding: action => ipcRenderer.invoke("desktop:onboarding", action),
  discoverModels: (id, draft) => ipcRenderer.invoke("desktop:model-discover", id, draft),
  readModelCatalog: scope => ipcRenderer.invoke("desktop:model-catalog-read", scope),
  testModel: (id, draft) => ipcRenderer.invoke("desktop:model-test", id, draft),
  revealModelKey: id => ipcRenderer.invoke("desktop:model-reveal-key", id),
  cancelModelConfiguration: id => ipcRenderer.invoke("desktop:model-cancel", id),
  chooseAvatar: (id, acceptedDraftId) => ipcRenderer.invoke("desktop:avatar-choose", id, acceptedDraftId),
  cancelAvatar: id => ipcRenderer.invoke("desktop:avatar-cancel", id),
  cancelAvatarSelection: input => ipcRenderer.invoke("desktop:avatar-selection-cancel", input),
  configuration: action=>ipcRenderer.invoke("desktop:configuration",action),
  migrateRoot: action=>ipcRenderer.invoke("desktop:migrate-root",action),
  repairWorkLease: action=>ipcRenderer.invoke("desktop:work-lease",action),
  chooseDirectory: purpose => ipcRenderer.invoke("desktop:directory", purpose),
  command: id => ipcRenderer.invoke("desktop:command", id),
  openProjectRepository: () => ipcRenderer.invoke("desktop:open-project-repository"),
  readClipboardText: () => ipcRenderer.invoke("desktop:clipboard-read"),
  writeClipboardText: text => ipcRenderer.invoke("desktop:clipboard-write", text),
  writeClipboardContent: content => ipcRenderer.invoke("desktop:clipboard-write-content", content),
  previewImageAction: input => ipcRenderer.invoke("desktop:preview-image", input),
  matchesPreviewClipboard: copyId => ipcRenderer.invoke("desktop:preview-clipboard-matches", copyId),
  readChatClipboard: (copyId, existing) => ipcRenderer.invoke("desktop:chat-clipboard", {copyId, existing}),
  importChatImage: bytes => ipcRenderer.invoke("desktop:chat-image-import", bytes),
  readerFonts: {
    list: () => ipcRenderer.invoke("desktop:reader-font-list"),
    install: id => ipcRenderer.invoke("desktop:reader-font-install", id),
    cancel: id => ipcRenderer.invoke("desktop:reader-font-cancel", id),
    onProgress(listener) {
      const receive = (_event: unknown, data: { id: string; percent: number }) => listener(data)
      ipcRenderer.on("desktop:reader-font-progress", receive)
      return () => { ipcRenderer.removeListener("desktop:reader-font-progress", receive) }
    },
  },
  subscribe(listener) {
    const receive = (_event: unknown, event: DesktopEvent) => listener(event)
    ipcRenderer.on("desktop:event", receive)
    return () => { ipcRenderer.removeListener("desktop:event", receive) }
  },
}
ipcRenderer.on("desktop:response-port", (event, data: { id: string }) => {
  if (event.ports.length === 1) window.postMessage({ type: "shakeink-response-port", id: data.id }, window.location.origin, event.ports)
})
contextBridge.exposeInMainWorld("desktop", bridge)
