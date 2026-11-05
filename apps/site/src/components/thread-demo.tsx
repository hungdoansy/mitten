import Image from "next/image"
import type { CSSProperties, ReactNode } from "react"

import prMerged from "@assets/emoji/pr-merged.png"
import { LogoMark } from "@/components/logo-mark"

/*
 * A Slack thread that fills in the way a real one does: each reply arrives as its webhook does, and
 * a red running stitch sews it to the one before. The wording is what the bot posts (see
 * apps/bot/src/utils/formatters.ts), and the colors are Slack's. Pure CSS: every element's resting
 * style is its final state, so with reduced motion the finished thread simply shows.
 */

interface Person {
  name: string
  backdrop?: string
  portrait?: ReactNode
}

const MITTEN: Person = { name: "mitten" }

const EMMA: Person = {
  name: "Emma Clarke",
  backdrop: "linear-gradient(160deg, #e4d3bd, #b49f86)",
  portrait: (
    <>
      <path d="M8 30c-1-6-2-9-2-14C6 9 10 5 16 5s10 4 10 11c0 5-1 8-2 14z" fill="#7d4325" />
      <path d="M4 32c0-6 5-9 12-9s12 3 12 9z" fill="#2f7f79" />
      <rect x="13.5" y="18" width="5" height="7" rx="2.5" fill="#dfab8c" />
      <ellipse cx="16" cy="14.5" rx="6" ry="7" fill="#f2c7a9" />
      <path
        d="M9.6 14c.4-5 3-7.6 6.6-7.6 3.4 0 6 2.4 6.2 7.4-2.6-.6-5-2.2-6.4-4.4-1 2-3.4 3.8-6.4 4.6z"
        fill="#94512d"
      />
      <circle cx="13.6" cy="15" r=".75" fill="#33241c" />
      <circle cx="18.4" cy="15" r=".75" fill="#33241c" />
      <path d="M13.8 18.3c1.3 1 3.1 1 4.4 0" fill="none" stroke="#b5654f" strokeWidth=".8" strokeLinecap="round" />
    </>
  ),
}

const BEN: Person = {
  name: "Ben Turner",
  backdrop: "linear-gradient(160deg, #9dbccd, #5f8297)",
  portrait: (
    <>
      <path d="M4 32c0-6 5-9 12-9s12 3 12 9z" fill="#26324a" />
      <rect x="13.5" y="18" width="5" height="7" rx="2.5" fill="#b37c58" />
      <ellipse cx="16" cy="14.5" rx="6" ry="7" fill="#cb9370" />
      <path
        d="M9.8 13c-.4-5 2.6-8 6.4-8 3.8 0 6.6 2.8 6 8-1-2.2-2.4-3.6-3.6-4-2.4 1-5.4 1-6.8.4-1 .8-1.6 2-2 3.6z"
        fill="#2b211c"
      />
      <path d="M10 15.5c0 5 2.6 7 6 7s6-2 6-7c-.8 1.6-2 2.2-3 2.2-1.6-.8-4.4-.8-6 0-1 0-2.2-.6-3-2.2z" fill="#2b211c" />
      <circle cx="13.6" cy="14.4" r=".75" fill="#1f1713" />
      <circle cx="18.4" cy="14.4" r=".75" fill="#1f1713" />
      <path d="M14.4 18.9c1 .5 2.2.5 3.2 0" fill="none" stroke="#e0b49a" strokeWidth=".8" strokeLinecap="round" />
    </>
  ),
}

interface Reply {
  who: Person
  time: string
  /** Slack folds a message into the one above when the same sender posts again right away. */
  grouped?: boolean
  body: ReactNode
}

/** Keeps an emoji off the word after it: Lato's space is narrow, and some emoji fonts fill theirs. */
const Emoji = ({ children }: { children: string }) => <span className="mr-0.5">{children}</span>

const Mention = ({ children }: { children: ReactNode }) => (
  <span className="rounded-[3px] bg-sl-mention px-0.5 text-sl-link">@{children}</span>
)

/** A message attachment: the colored bar the bot puts beside someone's own words. */
const Bar = ({ color, children }: { color: string; children: ReactNode }) => (
  <div className="mt-1 flex gap-3">
    <span aria-hidden="true" className="w-1 shrink-0 rounded-full" style={{ background: color }} />
    <div className="min-w-0 py-0.5">{children}</div>
  </div>
)

const REPLIES: Reply[] = [
  {
    who: MITTEN,
    time: "10:02 AM",
    body: (
      <p>
        <Emoji>✅</Emoji> Now tracking:
        <br />• <span className="text-sl-link">acme/api#482</span>: Add a retry budget to the webhook worker
      </p>
    ),
  },
  {
    who: MITTEN,
    time: "10:14 AM",
    body: (
      <p className="text-[12px] text-sl-muted">
        <Emoji>👋</Emoji> <Mention>Emma Clarke</Mention> joined the thread
      </p>
    ),
  },
  {
    who: EMMA,
    time: "10:14 AM",
    body: (
      <Bar color="var(--bar-gray)">
        <p>Should this cap come from config instead?</p>
        <pre className="mt-1.5 overflow-x-auto rounded border border-sl-line bg-sl-code px-2.5 py-2 text-[12px] leading-relaxed">
          {"> ts\nconst MAX_RETRIES = 5"}
        </pre>
        <p className="mt-1.5 text-[12px] text-sl-link">View</p>
      </Bar>
    ),
  },
  {
    who: EMMA,
    time: "10:15 AM",
    grouped: true,
    body: (
      <p>
        <Emoji>✏️</Emoji> Requested changes
      </p>
    ),
  },
  {
    who: MITTEN,
    time: "10:41 AM",
    body: (
      <Bar color="var(--bar-blue)">
        <p>
          <Mention>Ben Turner</Mention> pushed changes
        </p>
      </Bar>
    ),
  },
  {
    who: EMMA,
    time: "10:52 AM",
    body: (
      <>
        <p>
          <Emoji>✅</Emoji> Approved
        </p>
        <Bar color="var(--bar-gray)">
          <p>Reads much better now, thanks.</p>
        </Bar>
      </>
    ),
  },
  {
    who: BEN,
    time: "10:53 AM",
    body: (
      <p>
        <Emoji>🎉</Emoji> Merged
      </p>
    ),
  },
]

function Avatar({ who, id }: { who: Person; id: string }) {
  if (!who.portrait) {
    return (
      <span className="relative z-10 size-8 shrink-0 rounded-lg ring-4 ring-sl-bg">
        <LogoMark id={`demo-mark-${id}`} size={32} />
      </span>
    )
  }
  return (
    <span
      className="relative z-10 size-8 shrink-0 overflow-hidden rounded-lg ring-4 ring-sl-bg"
      style={{ background: who.backdrop }}
    >
      <svg viewBox="0 0 32 32" className="size-full">
        {who.portrait}
      </svg>
    </span>
  )
}

/** `app` is every post the bot makes, even under someone's own name: Slack badges those too. */
function Name({ who, time, app }: { who: Person; time: string; app?: boolean }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-1.5">
      <span className="font-bold text-sl-strong">{who.name}</span>
      {app && (
        <span className="rounded-[3px] bg-sl-pill px-1 py-px text-[10px] font-bold tracking-wide text-sl-muted">
          APP
        </span>
      )}
      <span className="text-[12px] text-sl-muted">{time}</span>
    </div>
  )
}

/** The stitch from one row's avatar down to the next row's, drawn just before that row arrives. */
function Stitch({ to, fromTop }: { to: number; fromTop?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`stitch absolute left-[15px] w-0.5 ${fromTop ? "top-0" : "top-9"}`}
      style={{ "--to": to, bottom: "calc(var(--gap) * -1)" } as CSSProperties}
    />
  )
}

export function ThreadDemo() {
  return (
    <figure
      className="demo relative"
      style={{ "--count": REPLIES.length, "--gap": "16px" } as CSSProperties}
      aria-label="An example Slack thread: a pull request link, then a reviewer joining, a review comment, requested changes, a push, an approval and the merge, each posted as a reply."
    >
      <div
        aria-hidden="true"
        className="overflow-hidden rounded-xl border border-sl-line bg-sl-bg text-[14px] leading-[1.4] text-sl-text shadow-[0_40px_120px_-40px_rgb(0_0_0/0.55)]"
      >
        <div className="flex items-center justify-between border-b border-sl-line px-5 py-3">
          <p className="text-[15px] font-bold text-sl-strong">
            Thread <span className="ml-1 text-[13px] font-normal text-sl-muted"># eng-reviews</span>
          </p>
          <span className="text-sl-muted">✕</span>
        </div>

        <div className="px-5 pt-4 pb-4">
          {/* The original message, the one post here that a person wrote in Slack */}
          <div className="relative flex gap-3 pb-[var(--gap)]">
            <Stitch to={0} />
            <Avatar who={BEN} id="root" />
            <div className="min-w-0 flex-1">
              <Name who={BEN} time="10:02 AM" />
              <p>
                review <span className="text-sl-link">https://github.com/acme/api/pull/482</span>
              </p>
              <div className="mt-1.5 flex gap-1">
                <span className="inline-flex items-center gap-1 rounded-full border border-transparent bg-sl-pill px-2 py-0.5 text-[12px] text-sl-muted">
                  <span>👀</span> 2
                </span>
                <span className="badge-in inline-flex items-center gap-1 rounded-full border border-transparent bg-sl-pill px-2 py-0.5 text-[12px] text-sl-muted">
                  <Image src={prMerged} alt="" width={14} height={14} /> 1
                </span>
              </div>
              <div className="mt-3 flex items-center gap-3 text-[12px] text-sl-muted">
                <span>{REPLIES.length} replies</span>
                <span className="h-px flex-1 bg-sl-line" />
              </div>
            </div>
          </div>

          <ol>
            {REPLIES.map((reply, i) => (
              <li
                key={i}
                className="relative mb-[var(--gap)] flex gap-3 last:mb-0"
                style={REPLIES[i + 1]?.grouped ? ({ "--gap": "6px" } as CSSProperties) : undefined}
              >
                {i < REPLIES.length - 1 && <Stitch to={i + 1} fromTop={reply.grouped} />}
                <div className="reply flex min-w-0 flex-1 gap-3" style={{ "--i": i } as CSSProperties}>
                  {reply.grouped ? <span className="w-8 shrink-0" /> : <Avatar who={reply.who} id={String(i)} />}
                  <div className="min-w-0 flex-1">
                    {!reply.grouped && <Name who={reply.who} time={reply.time} app />}
                    <div className={reply.grouped ? undefined : "mt-0.5"}>{reply.body}</div>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <div className="px-5 pb-5">
          <div className="rounded-lg border border-sl-line px-3 pt-2.5 pb-2 text-sl-muted">
            <p>Reply…</p>
            <div className="mt-2.5 flex items-center justify-between text-[12px]">
              <span className="flex items-center gap-1.5">
                <span className="size-3 rounded-[3px] border border-sl-muted" />
                Also send to # eng-reviews
              </span>
              <span>➤</span>
            </div>
          </div>
        </div>
      </div>
    </figure>
  )
}
