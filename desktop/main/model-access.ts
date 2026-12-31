import { PROVIDER_PRESETS, type ConfigurationProviderId } from "../shared/model-catalog"
import { textPlanFor, isPlanEndpoint, isExclusivePlanId, textPlans } from "../shared/model-plans"
import { LEGACY_OFFICIAL_ENDPOINTS } from "../shared/provider-capabilities"

type Access = { provider: string; kind: string; protocol: string; endpoint: string; modelId?: string }

/** A subscription scope may not borrow a paid model ID or vice versa. */
export function validPresetAccess(scope: Access): boolean {
  if (scope.provider === "custom") return true
  const plan = textPlanFor(scope)
  if (plan) return !scope.modelId || plan.models.some(m => m.id === scope.modelId)
  if (isPlanEndpoint(scope.endpoint) || isExclusivePlanId(scope.provider, scope.modelId ?? "")) return false
  const preset = PROVIDER_PRESETS.find(p => p.id === scope.provider)
  const expected = scope.kind === "TEXT" ? preset?.textEndpoint : preset?.imageEndpoint
  const legacy = LEGACY_OFFICIAL_ENDPOINTS[scope.provider as ConfigurationProviderId] ?? []
  return !!expected && preset?.protocol === scope.protocol && [expected, ...legacy].includes(scope.endpoint.replace(/\/+$/, ""))
}

/** Preserve pre-existing non-plan and custom provider contracts. */
export function validStoredAccess(scope: Access) {
  const hasPlan = scope.kind === "TEXT" && textPlans(scope.provider).length > 0
  return (!hasPlan && !isPlanEndpoint(scope.endpoint)) || validPresetAccess(scope)
}
