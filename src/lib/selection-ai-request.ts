/** docs/630 §4.6: request body of `POST /api/novels/[id]/selection-ai` (the route parses with it; the front end's
 * `textRequestBody` is unit-tested against it). `kind` and `shape` stay plain strings so the service answers with
 * INVALID_KIND / INVALID_SHAPE. */
import { z } from "zod"
import { SELECTION_AI_ACTIONS } from "./selection-ai"

// docs/702: the diagram-only functions are accepted by the schema; the service refuses them for any other shape.
const actions = [...SELECTION_AI_ACTIONS.map(a => a.key as string), "ask", "fix", "retype", "totext", "describe"] as unknown as [string, ...string[]]
export const textSelectionRequestSchema = z.object({
  action: z.enum(actions), kind: z.string().max(40), shape: z.string().max(20), quote: z.string(),
  before: z.string(), after: z.string(), requirement: z.string().optional(), diagramType: z.string().max(20).optional(),
  modelId: z.string().min(1).max(200), thinkingEffort: z.string().max(40).nullable().optional(), continuation: z.string().optional(),
})
