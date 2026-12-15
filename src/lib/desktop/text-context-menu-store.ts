import type {TextContextCommand,TextContextRequest,TextContextResult} from '@desktop/shared/text-context-menu'

/**
 * 文本右键菜单的渲染层会话（docs/644 §4.2）。
 * 同一时刻只存在一个请求；迟到的旧请求不会关闭或覆盖新请求。
 */
type Listener = () => void
interface Session { request: TextContextRequest; resolve(result: TextContextResult): void }

let current: Session | null = null
const listeners = new Set<Listener>()
/** 已挂载的菜单宿主数量；没有宿主时不得建立会话（否则键盘会被看不见的会话吞掉）。 */
let hostCount = 0
const emit = () => { for (const listener of [...listeners]) listener() }

export function subscribeTextContextMenu(listener: Listener) {
  listeners.add(listener)
  hostCount++
  return () => { listeners.delete(listener); hostCount-- }
}
export function getTextContextMenuRequest(): TextContextRequest | null {
  return current?.request ?? null
}
/** 菜单会话是否打开（DesktopCommandController 据此让出键盘）。 */
export function textContextMenuSessionActive() {
  return current !== null
}

export function openTextContextMenu(request: TextContextRequest): Promise<TextContextResult> {
  // 没有宿主可渲染菜单时立即按取消返回，绝不留下会吞掉键盘快捷键的隐形会话。
  if (hostCount === 0) return Promise.resolve({ requestId: request.requestId, command: null, action: null })
  const previous = current
  current = null
  previous?.resolve({ requestId: previous.request.requestId, command: null, action: null })
  return new Promise<TextContextResult>(resolve => {
    current = { request, resolve }
    emit()
  })
}

export function chooseTextContextMenu(requestId: string, choice: { command: TextContextCommand | null; action?: string | null }) {
  const session = current
  if (!session || session.request.requestId !== requestId) return false
  current = null
  emit()
  session.resolve({ requestId, command: choice.command, action: choice.action ?? null })
  return true
}

export function cancelTextContextMenu(requestId?: string) {
  const session = current
  if (!session || (requestId && session.request.requestId !== requestId)) return false
  current = null
  emit()
  session.resolve({ requestId: session.request.requestId, command: null, action: null })
  return true
}
