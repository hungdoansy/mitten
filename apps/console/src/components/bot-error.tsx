import { InlineError } from "./states"

/** A page whose data the bot did not hand over: why, in the words `bot-api.ts` chose. */
export function BotError({ error }: { error: string }) {
  return <InlineError title="The bot did not answer">{error}</InlineError>
}
