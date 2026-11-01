import { config } from "@/config"
import { enabledAdapters } from "@/providers/registry"

/** What this process says about itself on `/admin/health` and `/admin/setup`. */
export interface BotSnapshot {
  version: string
  startedAt: number
  baseUrl: string
  providers: { kind: string; host: string; webhookUrl: string; oauthCallbackUrl: string | null }[]
}

/**
 * The bot's version, start time, and the URLs a host must be configured with. Read per request:
 * the console asks the bot directly, so answering at all is what says it runs.
 */
export class BotStatusService {
  private static instance: BotStatusService
  private readonly startedAt = Date.now()

  private constructor() {}

  public static getInstance(): BotStatusService {
    BotStatusService.instance ??= new BotStatusService()
    return BotStatusService.instance
  }

  snapshot(): BotSnapshot {
    const baseUrl = config.app.baseUrl.replace(/\/+$/, "")
    return {
      version: config.app.version,
      startedAt: this.startedAt,
      baseUrl,
      providers: enabledAdapters().map((adapter) => ({
        kind: adapter.kind,
        host: adapter.host,
        webhookUrl: `${baseUrl}/webhooks/${adapter.kind}`,
        oauthCallbackUrl: adapter.oauth ? `${baseUrl}/auth/${adapter.kind}/callback` : null,
      })),
    }
  }
}

export const botStatusService = BotStatusService.getInstance()
