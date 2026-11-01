import type { ProviderKind } from "@/providers/types"

/**
 * A verified delivery, exactly as it arrived. Parsing happens in the worker, through the
 * adapter for `provider`, so the route stays provider-agnostic and fast.
 */
export interface WebhookProcessingJob {
  type: "process_webhook"
  data: {
    provider: ProviderKind
    headers: Record<string, string | undefined>
    /** base64 — Bull stores job data as JSON, which would mangle a Buffer */
    rawBody: string
    timestamp: number
  }
}
