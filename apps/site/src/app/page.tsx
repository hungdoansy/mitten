import Image from "next/image"
import Link from "next/link"
import type { ReactNode } from "react"

import mitten from "@assets/emoji/mitten.png"
import prMerged from "@assets/emoji/pr-merged.png"
import { CopyCommand } from "@/components/copy-command"
import { GitHubLink } from "@/components/github-link"
import { LogoMark } from "@/components/logo-mark"
import { PlayWhenVisible } from "@/components/play-when-visible"
import { ThemeToggle } from "@/components/theme-toggle"
import { ThreadDemo } from "@/components/thread-demo"
import { REPO, doc } from "@/links"

function Logo() {
  return (
    <a href="#top" className="flex items-center gap-2.5" aria-label="mitten, back to top">
      <LogoMark id="nav-mark" size={28} />
      <span className="display text-[19px] font-semibold">mitten</span>
    </a>
  )
}

function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="mono mb-4 text-[11px] tracking-wide text-red-ink uppercase">{children}</p>
}

function ButtonLink({ href, children, primary }: { href: string; children: ReactNode; primary?: boolean }) {
  return (
    <Link
      href={href}
      className={
        primary
          ? "inline-flex h-11 items-center gap-2 rounded-lg bg-red px-5 text-[15px] font-semibold text-white transition-[filter] hover:brightness-110"
          : "inline-flex h-11 items-center gap-2 rounded-lg border border-line-strong px-5 text-[15px] font-medium text-fg transition-colors hover:border-faint hover:bg-raised"
      }
    >
      {children}
    </Link>
  )
}

function GitHubMark() {
  return (
    <svg width="17" height="17" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  )
}

/* ── Start tracking: three ways, each shown as the thing you'd actually see ───── */

function WayToTrack({ title, demo, children }: { title: string; demo: ReactNode; children: ReactNode }) {
  return (
    <div>
      <div className="grid h-36 place-items-center rounded-xl border border-line bg-raised px-5" aria-hidden="true">
        {demo}
      </div>
      <h3 className="mt-5 text-[16px] font-semibold">{title}</h3>
      <p className="mt-1.5 text-[15px] leading-relaxed text-muted">{children}</p>
    </div>
  )
}

const WAYS = [
  {
    title: "Ask for a review",
    demo: (
      <p className="max-w-[260px] rounded-lg bg-sunken px-3.5 py-2.5 text-[13px] leading-snug">
        <span className="rounded-[3px] bg-red-soft px-0.5 font-semibold text-red-ink underline decoration-red decoration-2 underline-offset-4">
          review
        </span>{" "}
        <span className="text-muted">github.com/acme/api/pull/482</span>
      </p>
    ),
    text: "Post “review” and the PR link. A link shared in passing is left alone.",
  },
  {
    title: "React with :mitten:",
    demo: (
      <span className="inline-flex items-center gap-2 rounded-full border border-red/60 bg-red-soft px-3.5 py-1.5 text-[14px] text-red-ink">
        <Image src={mitten} alt="" width={20} height={20} /> 1
      </span>
    ),
    text: "Add the reaction to any top-level message that has a link, even one posted last week.",
  },
  {
    title: "Use the shortcut",
    demo: (
      <div className="w-48 rounded-lg border border-line bg-sunken p-1.5 text-[13px]">
        <p className="px-2.5 py-1.5 text-faint">Copy link</p>
        <p className="px-2.5 py-1.5 text-faint">Remind me about this</p>
        <p className="rounded-md bg-red px-2.5 py-1.5 font-medium text-white">Track PRs</p>
      </div>
    ),
    text: "More actions → Track PRs works on any message, thread replies included.",
  },
]

/* ── Details ──────────────────────────────────────────────────────────────────── */

const DETAILS: { title: string; text: ReactNode }[] = [
  {
    title: "Posts as the person",
    text: "Link your GitHub or GitLab account from mitten’s Home tab, and your comments, reviews and merges post under your own Slack name and photo.",
  },
  {
    title: "Whoever posted it hears about it",
    text: "Every update is a reply in the thread they started, so Slack notifies them like any other reply.",
  },
  {
    title: "The channel sees what’s done",
    text: (
      <>
        The message that asked for review gets{" "}
        <Image src={prMerged} alt=":pr-merged:" width={16} height={16} className="inline align-[-3px]" /> when the PR
        merges and ❌ when it closes.
      </>
    ),
  },
  {
    title: "Code comes through intact",
    text: "Code blocks keep their shape and are labeled with their language. Review suggestions are marked as suggestions.",
  },
  {
    title: "A stack in one thread",
    text: "One message can track several PRs. When a thread follows more than one, each post names the PR it’s about.",
  },
  {
    title: "Bots stay quiet",
    text: "Comments and pushes from Dependabot, Renovate and other bots are skipped. Their merges still post, so automerge shows up.",
  },
  {
    title: "GitHub and GitLab, together",
    text: "One deployment serves both, including GitHub Enterprise Server and self-managed GitLab.",
  },
  {
    title: "Posted once, in order",
    text: "Webhooks are signature-checked and queued. A redelivered one never posts twice, and posts are paced per channel.",
  },
]

/* ── Setup: a real sequence, so it's numbered ─────────────────────────────────── */

const STEPS: { title: string; text: ReactNode; command?: string }[] = [
  {
    title: "Create the Slack app",
    text: (
      <>
        From the manifest in the repo, then install it to your workspace.{" "}
        <a className="text-red-ink hover:underline" href={doc("docs/slack-app-setup.md")}>
          Slack app setup
        </a>
      </>
    ),
  },
  {
    title: "Connect GitHub, GitLab or both",
    text: (
      <>
        A GitHub App, or a GitLab webhook and access token.{" "}
        <a className="text-red-ink hover:underline" href={doc("docs/github-app-setup.md")}>
          GitHub
        </a>{" "}
        ·{" "}
        <a className="text-red-ink hover:underline" href={doc("docs/gitlab-setup.md")}>
          GitLab
        </a>
      </>
    ),
  },
  {
    title: "Configure",
    text: (
      <>
        Fill in Slack, your providers and your public URL.{" "}
        <a className="text-red-ink hover:underline" href={`${REPO}#environment-variables`}>
          Every variable
        </a>
      </>
    ),
    command: "cp .env.example .env",
  },
  {
    title: "Start it",
    text: "mitten, Postgres and Redis come up together. Migrations run first, on their own.",
    command: "docker compose up -d",
  },
]

const COMMANDS = [
  ["/mitten status", "What’s tracked here, and your linked accounts"],
  ["/mitten link github", "Post under your own Slack name and photo"],
  ["@mitten untrack", "In a tracked thread: stop following its PRs"],
]

function Section({ id, children, className = "" }: { id: string; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={`scroll-mt-20 border-t border-line ${className}`}>
      <div className="mx-auto max-w-6xl px-4 py-24 sm:px-6 md:py-32">{children}</div>
    </section>
  )
}

export default function Home() {
  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-red focus:px-3 focus:py-2 focus:text-white"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-40 border-b border-line/60 bg-bg/80 backdrop-blur-md">
        <nav className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6" aria-label="Main">
          <Logo />
          <div className="flex items-center gap-1 sm:gap-2">
            <a href="#tracking" className="hidden rounded-md px-3 py-2 text-[14px] text-muted hover:text-fg sm:block">
              Tracking
            </a>
            <a href="#details" className="hidden rounded-md px-3 py-2 text-[14px] text-muted hover:text-fg sm:block">
              Details
            </a>
            <a href="#setup" className="hidden rounded-md px-3 py-2 text-[14px] text-muted hover:text-fg sm:block">
              Setup
            </a>
            <GitHubLink repo={REPO}>
              <GitHubMark />
            </GitHubLink>
            <ThemeToggle />
          </div>
        </nav>
      </header>

      <main id="main">
        {/* ── Hero ─────────────────────────────────────────────────────────── */}
        <section id="top" className="relative overflow-hidden">
          <div aria-hidden="true" className="knit absolute inset-0" />
          <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-4 pt-16 pb-24 sm:px-6 md:pt-24 lg:grid-cols-[1fr_minmax(0,540px)] lg:gap-16 lg:pb-32">
            <div>
              <Eyebrow>Open-source Slack bot · GitHub &amp; GitLab</Eyebrow>
              <h1 className="display text-[clamp(2.9rem,7vw,5.4rem)] leading-[0.95] font-bold">
                Code review,
                <br />
                <span className="text-red">threaded.</span>
              </h1>
              <p className="mt-7 max-w-[30rem] text-[18px] leading-relaxed text-muted">
                Post a pull request link in Slack. Every push, review, comment and merge lands as a reply in that
                message’s thread, from the person who did it.
              </p>
              <div className="mt-9 flex flex-wrap gap-3">
                <ButtonLink href="/setup" primary>
                  Set up mitten
                </ButtonLink>
                <ButtonLink href={REPO}>
                  <GitHubMark /> View on GitHub
                </ButtonLink>
              </div>
              <p className="mono mt-8 text-[11px] text-faint">MIT licensed · self-hosted · Docker Compose</p>
            </div>
            <PlayWhenVisible>
              <ThreadDemo />
            </PlayWhenVisible>
          </div>
        </section>

        {/* ── Tracking ─────────────────────────────────────────────────────── */}
        <Section id="tracking">
          <Eyebrow>Tracking</Eyebrow>
          <h2 className="display max-w-2xl text-[clamp(1.9rem,3.6vw,2.75rem)] leading-[1.05] font-semibold">
            Start from the message that asked for a review.
          </h2>
          <p className="mt-5 max-w-xl text-[17px] leading-relaxed text-muted">
            Invite mitten to the channel, then use whichever is handy. Every PR link in the message is tracked, GitHub
            and GitLab alike.
          </p>
          <div className="mt-14 grid gap-10 md:grid-cols-3 md:gap-8">
            {WAYS.map((way) => (
              <WayToTrack key={way.title} title={way.title} demo={way.demo}>
                {way.text}
              </WayToTrack>
            ))}
          </div>
        </Section>

        {/* ── Details ──────────────────────────────────────────────────────── */}
        <Section id="details">
          <div className="grid gap-12 lg:grid-cols-[minmax(0,22rem)_1fr] lg:gap-20">
            <div>
              <Eyebrow>Details</Eyebrow>
              <h2 className="display text-[clamp(1.9rem,3.6vw,2.75rem)] leading-[1.05] font-semibold lg:sticky lg:top-28">
                Built for the people in the thread.
              </h2>
            </div>
            <dl className="grid gap-x-10 sm:grid-cols-2">
              {DETAILS.map((detail) => (
                <div key={detail.title} className="border-t border-line py-6">
                  <dt className="font-semibold">{detail.title}</dt>
                  <dd className="mt-2 text-[15px] leading-relaxed text-muted">{detail.text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Section>

        {/* ── Setup ────────────────────────────────────────────────────────── */}
        <Section id="setup">
          <div className="grid gap-12 lg:grid-cols-[minmax(0,22rem)_1fr] lg:gap-20">
            <div>
              <Eyebrow>Setup</Eyebrow>
              <h2 className="display text-[clamp(1.9rem,3.6vw,2.75rem)] leading-[1.05] font-semibold">
                Runs on your own servers.
              </h2>
              <p className="mt-5 text-[17px] leading-relaxed text-muted">
                You need Docker, a host that Slack and your git host can reach over HTTPS, and admin rights on the Slack
                workspace.
              </p>
            </div>
            <div>
              <ol className="relative space-y-10 before:step-stitch before:absolute before:top-2 before:bottom-2 before:left-[13px] before:w-px">
                {STEPS.map((step, i) => (
                  <li key={step.title} className="relative flex gap-5">
                    <span className="mono relative z-10 grid size-7 shrink-0 place-items-center rounded-full border border-line-strong bg-bg text-[11px] text-muted">
                      {i + 1}
                    </span>
                    <div className="min-w-0 flex-1 pt-0.5">
                      <h3 className="font-semibold">{step.title}</h3>
                      <p className="mt-1.5 text-[15px] leading-relaxed text-muted">{step.text}</p>
                      {step.command && (
                        <div className="mt-4 max-w-md">
                          <CopyCommand command={step.command} />
                        </div>
                      )}
                    </div>
                  </li>
                ))}
              </ol>

              <p className="mt-10 text-[15px] text-muted">
                First time?{" "}
                <Link className="text-red-ink hover:underline" href="/setup">
                  The setup guide
                </Link>{" "}
                walks through every step on your own machine, and where each value in{" "}
                <code className="mono text-[13px] text-fg">.env</code> comes from.
              </p>

              <div className="mt-14 rounded-xl border border-line bg-raised p-6">
                <p className="font-semibold">Then, in Slack</p>
                <p className="mt-1.5 text-[15px] text-muted">
                  <code className="mono text-[13px] text-fg">/invite @mitten</code> in a channel, and post “please
                  review” with a PR link.
                </p>
                <dl className="mt-5 divide-y divide-line border-t border-line">
                  {COMMANDS.map(([command, does]) => (
                    <div key={command} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:gap-6">
                      <dt className="mono w-48 shrink-0 text-[12.5px] text-red-ink">{command}</dt>
                      <dd className="text-[14.5px] text-muted">{does}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          </div>
        </Section>

        {/* ── Closing ──────────────────────────────────────────────────────── */}
        <section className="border-t border-line">
          <div className="mx-auto flex max-w-6xl flex-col items-start gap-8 px-4 py-24 sm:px-6 md:flex-row md:items-end md:justify-between md:py-28">
            <h2 className="display max-w-2xl text-[clamp(2rem,4.4vw,3.4rem)] leading-[1] font-bold">
              Keep the review where it was <span className="text-red">asked for.</span>
            </h2>
            <div className="flex flex-wrap gap-3">
              <ButtonLink href="/setup" primary>
                Set up mitten
              </ButtonLink>
              <ButtonLink href={REPO}>
                <GitHubMark /> Star on GitHub
              </ButtonLink>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-[13px] text-faint sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>mitten · MIT licensed</p>
          <nav className="flex flex-wrap gap-x-5 gap-y-2" aria-label="Footer">
            <Link className="hover:text-fg" href="/setup">
              Setup guide
            </Link>
            <a className="hover:text-fg" href={doc("docs/pr-tracking.md")}>
              Using mitten
            </a>
            <a className="hover:text-fg" href={doc("docs/deployment.md")}>
              Deployment
            </a>
            <a className="hover:text-fg" href={doc("CONTRIBUTING.md")}>
              Contributing
            </a>
            <a className="hover:text-fg" href={REPO}>
              GitHub
            </a>
          </nav>
        </div>
      </footer>
    </>
  )
}
