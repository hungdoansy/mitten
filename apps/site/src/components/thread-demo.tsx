import Image from "next/image"
import type { CSSProperties, ReactNode } from "react"

import prMerged from "@assets/emoji/pr-merged.png"
import { LogoMark } from "@/components/logo-mark"

/*
 * A Slack-style thread that fills in the way a real one does: each reply arrives as its webhook
 * does, and a red running stitch sews it to the one before. Pure CSS: every element's resting
 * style is its final state, so with reduced motion the finished thread simply shows.
 */

interface Person {
  name: string
  initials?: string
  tone?: string
  app?: boolean
}

const MITTEN: Person = { name: "mitten", app: true }
const LINH: Person = { name: "Linh Pham", initials: "LP", tone: "#6d597a" }
const DUC: Person = { name: "Duc Nguyen", initials: "DN", tone: "#2a6f6a" }

interface Reply {
  who: Person
  time: string
  via: string
  body: ReactNode
}

const Mention = ({ children }: { children: ReactNode }) => (
  <span className="rounded-[4px] bg-red-soft px-1 text-red-ink">@{children}</span>
)

const Bar = ({ color, children }: { color: string; children: ReactNode }) => (
  <div className="mt-1 flex gap-3">
    <span aria-hidden="true" className="w-1 shrink-0 rounded-full" style={{ background: color }} />
    <div className="min-w-0 py-0.5">{children}</div>
  </div>
)

const REPLIES: Reply[] = [
  {
    who: MITTEN,
    time: "10:02",
    via: "“review” + link",
    body: (
      <p>
        ✅ Now tracking: <span className="text-red-ink">acme/api#482</span> Add a retry budget to the webhook worker
      </p>
    ),
  },
  {
    who: MITTEN,
    time: "10:14",
    via: "first post in thread",
    body: (
      <p className="text-[12px] text-muted">
        👋 <Mention>Linh Pham</Mention> joined the thread
      </p>
    ),
  },
  {
    who: LINH,
    time: "10:14",
    via: "pull_request_review_comment",
    body: (
      <Bar color="var(--bar-gray)">
        <p>Should this cap come from config instead?</p>
        <pre className="mono mt-2 overflow-x-auto rounded-md border border-line bg-sunken px-3 py-2 text-[11.5px] leading-relaxed text-muted">
          {"> ts\n"}
          <span className="text-fg">const MAX_RETRIES = 5</span>
        </pre>
        <p className="mt-1.5 text-[12px] text-red-ink">View</p>
      </Bar>
    ),
  },
  {
    who: LINH,
    time: "10:15",
    via: "pull_request_review",
    body: (
      <p>
        ✏️ Requested changes <span className="text-faint">·</span> cc <Mention>Duc Nguyen</Mention>
      </p>
    ),
  },
  {
    who: MITTEN,
    time: "10:41",
    via: "pull_request.synchronize",
    body: (
      <Bar color="var(--bar-blue)">
        <p>
          <Mention>Duc Nguyen</Mention> pushed changes
        </p>
      </Bar>
    ),
  },
  {
    who: LINH,
    time: "10:52",
    via: "pull_request_review",
    body: (
      <>
        <p>
          ✅ Approved <span className="text-faint">·</span> cc <Mention>Duc Nguyen</Mention>
        </p>
        <Bar color="var(--bar-gray)">
          <p>Reads much better now, thanks.</p>
        </Bar>
      </>
    ),
  },
  {
    who: DUC,
    time: "10:53",
    via: "pull_request.closed",
    body: <p>🎉 Merged</p>,
  },
]

function Avatar({ who, id }: { who: Person; id: string }) {
  if (who.app) {
    return (
      <span className="relative z-10 size-8 shrink-0 rounded-lg ring-4 ring-raised">
        <LogoMark id={`demo-mark-${id}`} size={32} />
      </span>
    )
  }
  return (
    <span
      className="relative z-10 grid size-8 shrink-0 place-items-center rounded-lg text-[11px] font-semibold text-white ring-4 ring-raised"
      style={{ background: who.tone }}
    >
      {who.initials}
    </span>
  )
}

function Name({ who, time, via, i }: { who: Person; time: string; via?: string; i?: number }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <span className="font-semibold text-fg">{who.name}</span>
      {who.app && (
        <span className="rounded-[3px] bg-line px-1 py-px text-[9px] font-semibold tracking-wide text-muted">APP</span>
      )}
      <span className="text-[11px] text-faint">{time}</span>
      {via && (
        <span
          className="via mono ml-auto inline-flex items-center gap-1.5 text-[10px] text-faint"
          style={{ "--i": i } as CSSProperties}
        >
          <span aria-hidden="true" className="size-1 rounded-full bg-red" />
          {via}
        </span>
      )}
    </div>
  )
}

/** The stitch from one row's avatar down to the next row's, drawn just before that row arrives. */
function Stitch({ to }: { to: number }) {
  return (
    <span
      aria-hidden="true"
      className="stitch absolute top-9 left-[15px] w-0.5"
      style={{ "--to": to, bottom: "calc(var(--gap) * -1)" } as CSSProperties}
    />
  )
}

export function ThreadDemo() {
  return (
    <figure
      className="demo relative"
      style={{ "--count": REPLIES.length, "--gap": "18px" } as CSSProperties}
      aria-label="An example Slack thread: a pull request link, then a reviewer joining, a review comment, requested changes, a push, an approval and the merge, each posted as a reply."
    >
      <div
        aria-hidden="true"
        className="overflow-hidden rounded-2xl border border-line bg-raised text-[13.5px] leading-snug text-fg/90 shadow-[0_40px_120px_-40px_rgb(0_0_0/0.55)]"
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <p className="font-semibold">
            Thread <span className="ml-1 font-normal text-faint"># eng-reviews</span>
          </p>
          <span className="text-faint">✕</span>
        </div>

        <div className="px-5 pt-4 pb-5">
          {/* The original message */}
          <div className="relative flex gap-3 pb-[var(--gap)]">
            <Stitch to={0} />
            <Avatar who={DUC} id="root" />
            <div className="min-w-0 flex-1">
              <Name who={DUC} time="10:02" />
              <p>
                review <span className="text-red-ink">github.com/acme/api/pull/482</span>
              </p>
              <div className="mt-2 flex gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-full border border-line bg-sunken px-2 py-0.5 text-[11px] text-muted">
                  👀 2
                </span>
                <span className="badge-in inline-flex items-center gap-1 rounded-full border border-red/50 bg-red-soft px-2 py-0.5 text-[11px] text-red-ink">
                  <Image src={prMerged} alt="" width={13} height={13} /> 1
                </span>
              </div>
              <div className="mt-3 flex items-center gap-3 text-[11px] text-faint">
                <span>{REPLIES.length} replies</span>
                <span className="h-px flex-1 bg-line" />
              </div>
            </div>
          </div>

          <ol className="space-y-[var(--gap)]">
            {REPLIES.map((reply, i) => (
              <li key={i} className="relative flex gap-3">
                {i < REPLIES.length - 1 && <Stitch to={i + 1} />}
                <div className="reply flex min-w-0 flex-1 gap-3" style={{ "--i": i } as CSSProperties}>
                  <Avatar who={reply.who} id={String(i)} />
                  <div className="min-w-0 flex-1">
                    <Name who={reply.who} time={reply.time} via={reply.via} i={i} />
                    <div className="mt-0.5">{reply.body}</div>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </figure>
  )
}
