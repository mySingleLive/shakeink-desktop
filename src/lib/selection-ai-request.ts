/** docs/630 §4.6: request body of `POST /api/novels/[id]/selection-ai` (the route parses with it; the front end's
 * `textRequestBody` is unit-tested against it). `kind` and `shape` stay plain strings so the service answers with
 * INVALID_KIND / INVALID_SHAPE. */
import { z } from "zod"
import { SELECTION_AI_ACTIONS } from "./selection-ai"

const actions = SELECTION_AI_ACTIONS.map(a => a.key) as [string, ...string[]]
export const textSelectionRequestSchema = z.object({
  action: z.enum(actions), kind: z.string().max(40), shape: z.string().max(20), quote: z.string(),
  before: z.string(), after: z.string(), requirement: z.string().optional(),
  modelId: z.string().min(1).max(200), thinkingEffort: z.string().max(40).nullable().optional(), continuation: z.string().optional(),
})
