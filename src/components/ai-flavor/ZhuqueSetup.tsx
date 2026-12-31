"use client"

import { useEffect, useRef, useState } from "react"
import { ChevronRight, CircleCheck, Info, ShieldCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { zhuqueChanged, zhuqueRequest } from "@/lib/ai-flavor/zhuque"
import { MAKERS_GATEWAY, needsZhuqueConfirmation, normalizeZhuqueGateway,
  type ActiveZhuqueGateway, type ZhuqueStatus } from "@desktop/shared/zhuque"

const labels = {
  missing: "尚未配置朱雀",
  pending: "朱雀网关已配置，待验证",
  available: "朱雀网关可用",
  invalid: "凭证失效，请更新密钥",
  disabled: "朱雀检测已停用"
}

function GatewayDialog({ initial, close }: { initial: ZhuqueStatus; close: () => void }) {
  const savedCustom = initial.gateway === MAKERS_GATEWAY ? "" : initial.gateway
  const [custom, setCustom] = useState(Boolean(savedCustom))
  const [customHost, setCustomHost] = useState(savedCustom)
  const gateway = custom ? customHost : MAKERS_GATEWAY
  const [confirmGateway, setConfirmGateway] = useState("")
  const [enabled, setEnabled] = useState(initial.state !== "disabled")
  const [removing, setRemoving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const key = useRef<HTMLInputElement>(null)
  const receiver = normalizeZhuqueGateway(gateway)
  const confirm = needsZhuqueConfirmation(gateway, initial.gateway)
  const reusable = Boolean(initial.revision && initial.gateway === receiver && initial.state !== "invalid")
  const lock = useRef(false)
  async function save() {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError("")
    try {
      await zhuqueRequest(removing && initial.revision
        ? { type: "remove", revision: initial.revision }
        : { type: "save", revision: initial.revision, gateway, confirmGateway, apiKey: key.current?.value ?? "", enabled })
      close()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "无法保存朱雀配置。")
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return <Dialog open onOpenChange={open => { if (!open && !lock.current) close() }}>
    <DialogContent data-desktop-settings-surface className="max-h-[90vh] overflow-auto sm:max-w-md"
      initialFocus={custom || removing ? undefined : key}>
      <DialogHeader>
        <DialogTitle>{removing ? "移除朱雀配置" : "腾讯朱雀检测"}</DialogTitle>
        <DialogDescription>{removing
          ? "移除后将停止正在进行的朱雀检测，并删除本机保存的网关密钥。再次启用需要重新输入密钥。"
          : custom ? "使用腾讯云 EdgeOne Makers Model Pro 分配的企业域名和密钥。"
          : "已填入腾讯云 EdgeOne Makers 官方网关。只需填写 Makers Models 的 API Key，仅供技术验证。"}</DialogDescription>
      </DialogHeader>
      {!removing && <>
        <div className="grid gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span>网关域名</span>
            <Button variant="link" size="xs" className="px-0" disabled={busy} onClick={() => {
              setCustom(!custom)
              setConfirmGateway("")
              setError("")
            }}>{custom ? "使用默认网关" : "使用企业网关"}</Button>
          </div>
          <Input aria-label="网关域名" spellCheck={false} autoComplete="off" value={gateway} maxLength={300}
            readOnly={!custom} disabled={busy} className="read-only:bg-muted/60"
            placeholder="填写腾讯云控制台分配的域名" onChange={event => { setCustomHost(event.target.value); setConfirmGateway(""); setError("") }} />
        </div>
        {confirm && <label className="grid gap-1.5">
          确认接收方
          <span className="text-xs text-muted-foreground">应用无法核验该域名的归属，请对照腾讯云控制台再次输入完整域名。</span>
          <Input spellCheck={false} autoComplete="off" value={confirmGateway} maxLength={300} disabled={busy}
            onChange={event => setConfirmGateway(event.target.value)} />
        </label>}
        <label className="grid gap-1.5">
          API Key
          <Input key={custom ? "custom:" + receiver : "makers"} ref={key} type="password" autoComplete="new-password" spellCheck={false} maxLength={4096} disabled={busy}
            placeholder={reusable ? "已保存，留空保留原密钥" : "填写当前网关对应的密钥"} />
        </label>
        <div className="flex items-center justify-between">
          启用朱雀检测
          <Switch aria-label="启用朱雀检测" checked={enabled} disabled={busy} onCheckedChange={setEnabled} />
        </div>
        <div className="flex gap-2 rounded-lg bg-muted/60 p-3 text-xs leading-5 text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" />
          <p className="break-all">密钥由系统加密保存在本机。保存不会联网。开始检测后，密钥和所选文字将通过 HTTPS 发送到
            <strong className="text-foreground"> {receiver || "所填网关"}</strong>。
            {receiver === MAKERS_GATEWAY ? "检测消耗 Makers 额度。" : "企业网关按用量计费。"}</p>
        </div>
      </>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <DialogFooter>
        {initial.revision && !removing && <Button variant="ghost" className="mr-auto text-destructive" disabled={busy}
          onClick={() => { setRemoving(true); setError("") }}>移除配置</Button>}
        <Button variant="outline" disabled={busy} onClick={() => removing ? setRemoving(false) : close()}>取消</Button>
        <Button variant={removing ? "destructive" : "default"} disabled={busy || (!removing && !receiver)}
          onClick={() => void save()}>{removing ? "确认移除" : "保存配置"}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

/** Read local status on mount. Only the host and configuration revision
 * are passed to the detector, never a credential. */
export function ZhuqueSetup({ onStatus }: { onStatus?: (value: ActiveZhuqueGateway | null) => void }) {
  const [status, setStatus] = useState<ZhuqueStatus>()
  const [editing, setEditing] = useState<ZhuqueStatus>()
  const [error, setError] = useState("")
  const notify = useRef(onStatus)
  useEffect(() => { notify.current = onStatus }, [onStatus])
  useEffect(() => {
    let latest = 0
    async function refresh() {
      const request = ++latest
      try {
        const { status } = await zhuqueRequest({ type: "status" })
        if (request !== latest) return
        setStatus(status)
        setError("")
        notify.current?.(status.revision && (status.state === "pending" || status.state === "available")
          ? { gateway: status.gateway, revision: status.revision } : null)
      } catch (cause) {
        if (request !== latest) return
        setStatus(undefined)
        setError(cause instanceof Error ? cause.message : "读取朱雀配置失败。")
        notify.current?.(null)
      }
    }
    void refresh()
    window.addEventListener(zhuqueChanged, refresh)
    return () => { latest++; window.removeEventListener(zhuqueChanged, refresh) }
  }, [])
  const Icon = status?.state === "available" ? CircleCheck : Info
  return <div className="grid min-w-0 gap-1 text-xs leading-5">
    <div className="flex items-center justify-between gap-2">
      <span className="flex min-w-0 items-center gap-1.5">
        <Icon className="size-3.5 shrink-0" />
        {error || (status ? labels[status.state] : "正在读取网关配置…")}
      </span>
      {status
        ? <Button variant="link" size="xs" className="pr-0" onClick={() => setEditing(status)}>
            {status.revision ? "查看配置" : "去配置"}<ChevronRight />
          </Button>
        : error && <Button variant="link" size="xs" onClick={() => window.dispatchEvent(new Event(zhuqueChanged))}>重试</Button>}
    </div>
    {status && <p className="break-all text-muted-foreground">{status.gateway
      ? <>仅将所选文字发送至 <strong className="font-medium text-foreground">{status.gateway}</strong>。</>
      : "默认使用腾讯云 Makers 验证网关，也可切换企业网关。"}</p>}
    {editing && <GatewayDialog initial={editing} close={() => setEditing(undefined)} />}
  </div>
}
