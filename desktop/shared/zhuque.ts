export type ZhuqueStatus = {
  revision: string | null
  gateway: string
  state: "missing" | "pending" | "available" | "invalid" | "disabled"
}

// Tencent's shared Makers verification endpoint. Model Pro hosts are project-specific.
// https://cloud.tencent.com/document/product/1552/137539
export const MAKERS_GATEWAY = "ai-gateway.edgeone.link"
export type ActiveZhuqueGateway = { gateway: string; revision: string }

export type ZhuqueSegment = {
  start: number
  end: number
  label: 0 | 1 | 2
  confidence: number | null
}

export type ZhuqueAction =
  | { type: "status" }
  | { type: "save"; revision: string | null; gateway: string; confirmGateway?: string; apiKey: string; enabled: boolean }
  | { type: "remove"; revision: string }
  | { type: "detect"; revision: string; id: string; text: string }

export type ZhuqueReply =
  | { ok: true; status: ZhuqueStatus; segments?: ZhuqueSegment[] }
  | { ok: false; error: string }

export function normalizeZhuqueGateway(value: string) {
  return value.trim().toLowerCase().replace(/^https:\/\//, "").replace(/\/$/, "")
}

// Only the exact preset can be used without retyping a new recipient.
export function needsZhuqueConfirmation(value: string, saved: string) {
  const gateway = normalizeZhuqueGateway(value)
  return Boolean(gateway && gateway !== MAKERS_GATEWAY && gateway !== saved)
}
