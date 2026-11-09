import type { Metadata } from "next"
import Link from "next/link"
import type { ReactNode } from "react"

import { CodeBlock } from "@/components/code-block"
import { CopyCommand } from "@/components/copy-command"
import { LogoMark } from "@/components/logo-mark"
import { ThemeToggle } from "@/components/theme-toggle"
import { REPO, doc } from "@/links"

// The people copy of docs/setup.md: same steps, same words. Change both together; see
// .claude/rules/docs.md.

export const metadata: Metadata = {
  title: "Set up mitten",
  description:
    "Every step from nothing to mitten posting in a Slack thread, on your own computer with Docker and ngrok, and where each .env value comes from.",
}

const HOST = "calm-otter-quickly.ngrok-free.app"

/* ── Small pieces ─────────────────────────────────────────────────────────────── */

/** Inline code: a file, a variable, a value. */
function C({ children }: { children: ReactNode }) {
  return (
    <code className="mono rounded bg-sunken px-1.5 py-0.5 text-[0.84em] [overflow-wrap:anywhere] text-fg">
      {children}
    </code>
  )
}

/** A label on someone else's screen: a menu, a button, a field. */
function U({ children }: { children: ReactNode }) {
  return <strong className="font-semibold text-fg">{children}</strong>
}

function A({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} className="text-red-ink underline decoration-red/40 underline-offset-2 hover:decoration-red">
      {children}
    </a>
  )
}

function Note({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border border-line border-l-2 border-l-red bg-raised px-4 py-3.5 text-fg">
      {children}
    </div>
  )
}

function Table({ head, rows }: { head: ReactNode[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line">
      <table className="w-full text-left text-[14px]">
        <thead className="bg-sunken">
          <tr>
            {head.map((cell, i) => (
              <th
                key={i}
                className="mono px-3.5 py-2.5 align-top text-[10.5px] font-normal tracking-wide text-faint uppercase"
              >
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line bg-raised">
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j} className="px-3.5 py-2.5 align-top text-muted">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** A numbered list whose items can hold commands, tables and nested lists. */
function Steps({ children }: { children: ReactNode }) {
  return (
    <ol className="list-decimal space-y-4 pl-6 marker:font-mono marker:text-[13px] marker:text-faint">{children}</ol>
  )
}

function Bullets({ children }: { children: ReactNode }) {
  return <ul className="list-disc space-y-2 pl-6 marker:text-faint">{children}</ul>
}

/** The blocks inside one list item, spaced apart. */
function Item({ children }: { children: ReactNode }) {
  return <li className="pl-1.5 [&>*+*]:mt-3">{children}</li>
}

function Section({
  id,
  step,
  eyebrow,
  title,
  children,
}: {
  id: string
  step?: number
  eyebrow?: string
  title: ReactNode
  children: ReactNode
}) {
  return (
    <section id={id} className="scroll-mt-24 border-t border-line pt-10 [&>*+*]:mt-4">
      {(step || eyebrow) && (
        <p className="mono text-[11px] tracking-wide text-faint uppercase">
          {step && <span className="text-red-ink">Step {step}</span>}
          {step && eyebrow && " · "}
          {eyebrow}
        </p>
      )}
      <h2 className="display !mt-2 text-[clamp(1.6rem,3vw,2.1rem)] leading-[1.1] font-semibold">{title}</h2>
      {children}
    </section>
  )
}

const TOC: { id: string; label: string; n?: number }[] = [
  { id: "what-you-need", label: "What you need" },
  { id: "with-an-agent", label: "With an AI agent" },
  { id: "step-1", n: 1, label: "Download, start .env" },
  { id: "step-2", n: 2, label: "Public address" },
  { id: "step-3", n: 3, label: "Slack app" },
  { id: "step-4", n: 4, label: "GitHub" },
  { id: "step-5", n: 5, label: "GitLab" },
  { id: "step-6", n: 6, label: "Account linking" },
  { id: "step-7", n: 7, label: "Rest of .env" },
  { id: "step-8", n: 8, label: "Start mitten" },
  { id: "step-9", n: 9, label: "Connect the hosts" },
  { id: "step-10", n: 10, label: "Try it" },
  { id: "stopping", label: "Stop and start" },
  { id: "without-console", label: "Without the console" },
  { id: "console", label: "Add the console" },
  { id: "next", label: "Next" },
]

/* ── The page ─────────────────────────────────────────────────────────────────── */

export default function SetupPage() {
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
          <Link href="/" className="flex items-center gap-2.5" aria-label="mitten home">
            <LogoMark id="setup-mark" size={28} />
            <span className="display text-[19px] font-semibold">mitten</span>
          </Link>
          <div className="flex items-center gap-1 sm:gap-2">
            <a href={REPO} className="rounded-md px-3 py-2 text-[14px] text-muted hover:text-fg">
              GitHub
            </a>
            <ThemeToggle />
          </div>
        </nav>
      </header>

      <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] gap-12 px-4 py-14 sm:px-6 md:py-20 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-16">
        <nav aria-label="Steps" className="hidden text-[14px] lg:sticky lg:top-28 lg:block lg:self-start">
          <p className="mono mb-3 text-[11px] tracking-wide text-faint uppercase">On this page</p>
          <ol className="border-l border-line">
            {TOC.map((entry) => (
              <li key={entry.id}>
                <a
                  href={`#${entry.id}`}
                  className="-ml-px flex gap-2.5 border-l border-transparent py-1 pl-3.5 text-muted hover:border-line-strong hover:text-fg"
                >
                  <span className="mono w-4 shrink-0 pt-px text-[11px] text-faint">{entry.n ?? "·"}</span>
                  {entry.label}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <main id="main" className="max-w-[44rem] text-[15.5px] leading-relaxed text-fg [&>*+*]:mt-12">
          <header className="[&>*+*]:mt-4">
            <p className="mono text-[11px] tracking-wide text-red-ink uppercase">Setup guide</p>
            <h1 className="display text-[clamp(2.3rem,5vw,3.6rem)] leading-[1] font-bold">
              Setting up mitten from scratch
            </h1>
            <p className="text-[17px] text-muted">
              This guide takes you from nothing to mitten posting in a Slack thread, step by step, on your own computer.
              mitten runs in Docker, and <A href="https://ngrok.com">ngrok</A> gives it the public HTTPS address that
              Slack, GitHub and GitLab need to reach it. Plan on about an hour the first time, most of it clicking
              through Slack and GitHub or GitLab.
            </p>
            <p>
              Each step says where every value comes from and which line of <C>.env</C> it goes in, so by the end{" "}
              <C>.env</C> is complete. Follow the steps in order: later steps use what earlier ones produce.
            </p>
            <Note>
              <U>You do not need the admin console.</U> mitten runs on its own with sensible defaults; see{" "}
              <A href="#without-console">Running without the admin console</A>. The console is an optional web UI you
              can add at any time, in the last step.
            </Note>
          </header>

          <Section id="what-you-need" title="What you need">
            <Bullets>
              <Item>
                <U>Docker Desktop</U> (<A href="https://www.docker.com/products/docker-desktop/">download</A>), running.
              </Item>
              <Item>
                <U>git</U>, to download mitten.
              </Item>
              <Item>
                <U>An ngrok account</U>, free (<A href="https://dashboard.ngrok.com/signup">sign up</A>), and the ngrok
                program (<A href="https://ngrok.com/download">download</A>).
              </Item>
              <Item>
                <U>Slack</U>: permission to create and install apps in your workspace. A test workspace is best for a
                first try.
              </Item>
              <Item>
                <U>GitHub</U>: owner of the organization (or your own account) whose repositories mitten should follow.{" "}
                <U>Or GitLab</U>: Owner or Maintainer of the group, or of each project on the Free tier. Or both.
              </Item>
              <Item>
                <p>
                  A terminal. <C>openssl</C>, which macOS and Linux already have, generates the secrets you make up:
                </p>
                <CopyCommand command="openssl rand -hex 32" />
                <p>Every “new secret” below means running this and copying what it prints.</p>
              </Item>
            </Bullets>
            <p>
              Keep your computer awake while mitten runs: when it sleeps, the tunnel closes and Slack, GitHub and GitLab
              cannot reach mitten.
            </p>
          </Section>

          <Section id="with-an-agent" eyebrow="optional" title="Set it up with an AI agent">
            <p>
              An AI coding agent (Claude Code, Codex, Cursor) opened in the <C>mitten</C> folder can run the terminal
              parts of this guide while you do the browser parts. Ask it: <em>Follow docs/setup.md with me.</em> Who
              does what:
            </p>
            <Table
              head={["Step", "You, in a browser or editor", "The agent, in the terminal"]}
              rows={[
                [
                  "What you need",
                  "Install Docker Desktop and ngrok; have the accounts",
                  "Check that Docker, git, ngrok and openssl are installed",
                ],
                [
                  "1",
                  <>
                    Open <C>.env</C> in an editor
                  </>,
                  <>
                    Clone mitten; <C>cp .env.example .env</C>
                  </>,
                ],
                [
                  "2",
                  <>
                    Run ngrok’s authtoken command (2.1); claim the domain (2.2); set <C>BASE_URL</C> (2.4)
                  </>,
                  "Start the tunnel and keep it running (2.3)",
                ],
                [
                  "3",
                  "Create and install the app; copy its token and secret (3.3 to 3.8)",
                  <>
                    Put <C>YOUR_HOST</C> in the manifest; remove <C>redirect_urls</C> (3.1, 3.2)
                  </>,
                ],
                ["4, 5, 6", "Everything: the forms, the secrets, the tokens", "Nothing"],
                ["7", "Check the lines it lists", "Nothing"],
                [
                  "8",
                  "Nothing",
                  <>
                    Everything, ending with <C>pnpm diagnose</C> (8.6)
                  </>,
                ],
                [
                  "9, 10",
                  "Everything: Retry, Redeliver, Test, then try it in Slack",
                  <>
                    <C>pnpm diagnose</C> after each fix
                  </>,
                ],
                [
                  "Admin console",
                  <>
                    The redirect URL (2); the console’s <C>.env</C> lines (3)
                  </>,
                  "The second tunnel (1); building (4); starting it (5)",
                ],
              ]}
            />
            <Note>
              <U>Secrets stay out of the chat.</U> Paste tokens and keys into <C>.env</C> yourself, never into the
              conversation: what you type to an agent goes to its provider. The agent does not read <C>.env</C> either;
              mitten’s agent instructions forbid it. <C>pnpm diagnose</C> tells it which values are set and whether they
              work, without printing them.
            </Note>
          </Section>

          <Section
            id="step-1"
            step={1}
            title={
              <>
                Download mitten and start <C>.env</C>
              </>
            }
          >
            <Steps>
              <Item>
                <p>Download the code and go into it:</p>
                <CopyCommand command="git clone https://github.com/hungdoansy/mitten.git" />
                <CopyCommand command="cd mitten" />
              </Item>
              <Item>
                <p>
                  Make your own <C>.env</C> from the example. Every later step fills in part of it:
                </p>
                <CopyCommand command="cp .env.example .env" />
                <p>
                  Open <C>.env</C> in an editor and keep it open. Lines starting with <C>#</C> are comments; to
                  “uncomment” a line, delete its leading <C>#&nbsp;</C>.
                </p>
              </Item>
            </Steps>
          </Section>

          <Section id="step-2" step={2} title="Get a public address with ngrok">
            <p>
              Slack, GitHub and GitLab only call HTTPS addresses on the internet. ngrok forwards one to your computer.
            </p>
            <Steps>
              <Item>
                <p>
                  <U>Connect ngrok to your account.</U> In the ngrok dashboard, <U>Getting Started</U> →{" "}
                  <U>Your Authtoken</U>, copy the command shown and run it. It looks like:
                </p>
                <CodeBlock code="ngrok config add-authtoken 2abc…" />
              </Item>
              <Item>
                <U>Claim your free static domain.</U> In the dashboard, <U>Domains</U> (or <U>Universal Gateway</U> →{" "}
                <U>Domains</U>) → <U>New Domain</U> (the free plan gives one). You get a name like <C>{HOST}</C>. This
                guide calls it <C>YOUR_HOST</C>. It never changes, so what you register with Slack and GitHub keeps
                working after a restart.
              </Item>
              <Item>
                <p>
                  <U>Start the tunnel</U> in its own terminal window, and leave it running for as long as you use
                  mitten:
                </p>
                <CopyCommand command={`ngrok http 7060 --url https://${HOST}`} />
                <p>
                  It shows <U>Session Status: online</U> and forwards your domain to port 7060, where mitten will
                  listen. Until mitten starts, visiting the address shows an ngrok error; that is expected.
                </p>
              </Item>
              <Item>
                <p>
                  <U>
                    In <C>.env</C>
                  </U>
                  , set mitten’s public address, with <C>https://</C> and no trailing slash:
                </p>
                <CodeBlock code={`BASE_URL=https://${HOST}`} />
              </Item>
            </Steps>
          </Section>

          <Section id="step-3" step={3} title="Create the Slack app">
            <Steps>
              <Item>
                <U>Edit the manifest.</U> Open <C>slack-app-manifest.yml</C> and replace each <C>YOUR_HOST</C> with your
                ngrok domain, without <C>https://</C>, for example <C>{HOST}</C>. It appears in three URLs: the slash
                command, event subscriptions and interactivity.
              </Item>
              <Item>
                <p>
                  <U>Remove the console’s sign-in URL.</U> Delete these two lines; the console step adds it back if you
                  want it:
                </p>
                <CodeBlock code={"  redirect_urls:\n    - https://YOUR_CONSOLE_HOST/api/auth/slack/callback"} />
              </Item>
              <Item>
                <U>Create the app.</U> Open <A href="https://api.slack.com/apps">api.slack.com/apps</A> →{" "}
                <U>Create New App</U> → <U>From a manifest</U> → pick your workspace → <U>Next</U> → the <U>YAML</U> tab
                → replace what is there with the whole edited manifest → <U>Next</U> → <U>Create</U>.
              </Item>
              <Item>
                <U>Install it.</U> In the left menu, <U>Install App</U> → <U>Install to Workspace</U> → <U>Allow</U>.
              </Item>
              <Item>
                <p>
                  <U>
                    <C>SLACK_BOT_TOKEN</C>
                  </U>
                  : still on <U>Install App</U>, copy the <U>Bot User OAuth Token</U>, which starts with <C>xoxb-</C>.
                  In <C>.env</C>:
                </p>
                <CodeBlock code="SLACK_BOT_TOKEN=xoxb-…" />
              </Item>
              <Item>
                <p>
                  <U>
                    <C>SLACK_SIGNING_SECRET</C>
                  </U>
                  : in the left menu, <U>Basic Information</U> → <U>App Credentials</U> → <U>Signing Secret</U> →{" "}
                  <U>Show</U>, and copy it. In <C>.env</C>:
                </p>
                <CodeBlock code="SLACK_SIGNING_SECRET=…" />
                <p>Ignore the Client ID and Client Secret on the same page; only the console uses them.</p>
              </Item>
              <Item>
                <U>Optional: the icon.</U> Still on <U>Basic Information</U>, under <U>Display Information</U>, upload{" "}
                <C>assets/logo/app-icon.png</C> as the <U>App icon</U>, set <U>Background color</U> to <C>#d4372d</C>,
                and <U>Save Changes</U>.
              </Item>
              <Item>
                <U>Optional: the two custom emoji.</U> In Slack itself, click your workspace name →{" "}
                <U>Tools &amp; settings</U> → <U>Customize workspace</U> → <U>Emoji</U> → <U>Add Custom Emoji</U>.
                Upload <C>assets/emoji/mitten.png</C> with the name <C>mitten</C>, then{" "}
                <C>assets/emoji/pr-merged.png</C> with the name <C>pr-merged</C>. The first lets people track a PR by
                reacting <C>:mitten:</C>; the second is the badge mitten adds to a message when its PR merges.
              </Item>
            </Steps>
            <Note>
              Under <U>Event Subscriptions</U>, Slack says the request URL is not verified. That is expected until
              mitten is running; <A href="#step-9">step 9</A> fixes it.
            </Note>
          </Section>

          <Section id="step-4" step={4} eyebrow="skip if you only use GitLab" title="GitHub">
            <p>mitten reads GitHub through a GitHub App you create.</p>
            <Steps>
              <Item>
                <U>Open the form.</U> For an organization: its <U>Settings</U> → <U>Developer settings</U> →{" "}
                <U>GitHub Apps</U> → <U>New GitHub App</U>. For your own account: your profile picture → <U>Settings</U>{" "}
                → <U>Developer settings</U> → <U>GitHub Apps</U> → <U>New GitHub App</U>.
              </Item>
              <Item>
                <p>
                  <U>
                    <C>GITHUB_WEBHOOK_SECRET</C>
                  </U>
                  : make a new secret now. Put it in <C>.env</C>, uncommenting the line:
                </p>
                <CodeBlock code="GITHUB_WEBHOOK_SECRET=…" />
              </Item>
              <Item>
                <p>
                  <U>Fill in the form:</U>
                </p>
                <Table
                  head={["Field", "Value"]}
                  rows={[
                    [
                      "GitHub App name",
                      <>
                        anything unique, e.g. <C>mitten-yourname</C>
                      </>,
                    ],
                    ["Homepage URL", <C key="v">https://YOUR_HOST</C>],
                    ["Callback URL", "leave empty (step 6 sets it, if you want linking)"],
                    ["Webhook → Active", "checked"],
                    ["Webhook URL", <C key="v">https://YOUR_HOST/webhooks/github</C>],
                    [
                      "Webhook secret",
                      <>
                        the same secret as <C>GITHUB_WEBHOOK_SECRET</C>
                      </>,
                    ],
                    ["Repository permissions → Pull requests", "Read-only"],
                    ["Repository permissions → Issues", "Read-only"],
                    ["Repository permissions → Metadata", "Read-only (set for you)"],
                    [
                      "Subscribe to events",
                      <>
                        <U>Pull request</U>, <U>Pull request review</U>, <U>Pull request review comment</U>,{" "}
                        <U>Issue comment</U>
                      </>,
                    ],
                    ["Where can this GitHub App be installed?", "Only on this account"],
                  ]}
                />
                <p>
                  Leave every other permission at <U>No access</U>: mitten never writes to GitHub.
                </p>
              </Item>
              <Item>
                Press <U>Create GitHub App</U>.
              </Item>
              <Item>
                <p>
                  <U>
                    <C>GITHUB_APP_ID</C>
                  </U>
                  : the <U>App ID</U> is the number at the top of the page that opens. In <C>.env</C>:
                </p>
                <CodeBlock code="GITHUB_APP_ID=123456" />
              </Item>
              <Item>
                <p>
                  <U>
                    <C>GITHUB_PRIVATE_KEY</C>
                  </U>
                  : scroll to the bottom, <U>Private keys</U> → <U>Generate a private key</U>. A <C>.pem</C> file
                  downloads. <C>.env</C> needs it on one line, with <C>\n</C> where each line break was. This prints it
                  that way (use your file’s name):
                </p>
                <CopyCommand
                  command={`awk 'NF { printf "%s\\\\n", $0 }' ~/Downloads/mitten-yourname.2026-11-03.private-key.pem`}
                />
                <p>
                  Copy the output and paste it between double quotes in <C>.env</C>:
                </p>
                <CodeBlock
                  code={
                    'GITHUB_PRIVATE_KEY="-----BEGIN RSA PRIVATE KEY-----\\nMIIE…\\n-----END RSA PRIVATE KEY-----\\n"'
                  }
                />
              </Item>
              <Item>
                <U>Install the App.</U> In the App’s left menu, <U>Install App</U> → <U>Install</U> next to your
                organization or account → <U>All repositories</U>, or <U>Only select repositories</U> and pick them →{" "}
                <U>Install</U>. mitten can only follow PRs in the repositories chosen here.
              </Item>
            </Steps>
            <p>
              <C>GITHUB_APP_ID</C>, <C>GITHUB_PRIVATE_KEY</C> and <C>GITHUB_WEBHOOK_SECRET</C> together turn GitHub on
              in mitten. Leave <C>GITHUB_BASE_URL</C> commented out unless you use GitHub Enterprise Server; then set it
              to your server’s address, e.g. <C>https://github.acme.io</C>, and create the App there.
            </p>
          </Section>

          <Section id="step-5" step={5} eyebrow="skip if you only use GitHub" title="GitLab">
            <p>
              mitten reads GitLab through a webhook, which brings events in, and an access token, which reads merge
              requests.
            </p>
            <Steps>
              <Item>
                <p>
                  <U>
                    <C>GITLAB_WEBHOOK_SECRET</C>
                  </U>
                  : make a new secret. In <C>.env</C>, uncommenting the line:
                </p>
                <CodeBlock code="GITLAB_WEBHOOK_SECRET=…" />
              </Item>
              <Item>
                <p>
                  <U>Add the webhook.</U> In the group: <U>Settings</U> → <U>Webhooks</U> → <U>Add new webhook</U>:
                </p>
                <Table
                  head={["Field", "Value"]}
                  rows={[
                    ["URL", <C key="v">https://YOUR_HOST/webhooks/gitlab</C>],
                    [
                      "Secret token",
                      <>
                        the same secret as <C>GITLAB_WEBHOOK_SECRET</C>
                      </>,
                    ],
                    [
                      "Trigger",
                      <>
                        <U>Merge request events</U> and <U>Comments</U>
                      </>,
                    ],
                    ["Enable SSL verification", "checked"],
                  ]}
                />
                <p>
                  Then <U>Add webhook</U>. Group webhooks need GitLab Premium or Ultimate. On the Free tier, add the
                  same webhook to each project instead, under the project’s <U>Settings</U> → <U>Webhooks</U>.
                </p>
              </Item>
              <Item>
                <p>
                  <U>
                    <C>GITLAB_TOKEN</C>
                  </U>
                  : create the access token.
                </p>
                <Bullets>
                  <Item>
                    Premium, Ultimate or self-managed: in the group, <U>Settings</U> → <U>Access tokens</U> →{" "}
                    <U>Add new token</U>. Any name, an expiry date, role <U>Reporter</U>, scope{" "}
                    <U>
                      <C>read_api</C>
                    </U>{" "}
                    → <U>Create group access token</U>.
                  </Item>
                  <Item>
                    gitlab.com Free: create a separate GitLab user for mitten, add it as <U>Reporter</U> to each
                    project, then as that user, <U>Edit profile</U> → <U>Access</U> → <U>Personal access tokens</U> →{" "}
                    <U>Generate token</U> → <U>Legacy token</U>, with scope{" "}
                    <U>
                      <C>read_api</C>
                    </U>
                    .
                  </Item>
                </Bullets>
                <p>
                  Copy the token (it starts <C>glpat-</C>; GitLab shows it once). In <C>.env</C>:
                </p>
                <CodeBlock code="GITLAB_TOKEN=glpat-…" />
                <p>When it expires, MR titles stop showing and events post unchecked until you replace it.</p>
              </Item>
            </Steps>
            <p>
              <C>GITLAB_TOKEN</C> and <C>GITLAB_WEBHOOK_SECRET</C> together turn GitLab on. Leave <C>GITLAB_BASE_URL</C>{" "}
              commented out unless you use self-managed GitLab; then set it to its address, e.g.{" "}
              <C>https://gitlab.acme.io</C>.
            </p>
          </Section>

          <Section id="step-6" step={6} eyebrow="optional" title="Account linking">
            <p>
              Linking lets each person connect their GitHub or GitLab account to Slack, so their comments and reviews
              post under their own Slack name and avatar. mitten works without it, and you can add it later. Skip to{" "}
              <A href="#step-7">step 7</A> to leave it off.
            </p>
            <Steps>
              <Item>
                <p>
                  <U>
                    <C>ENCRYPTION_KEY</C>
                  </U>
                  : make a new secret. It encrypts the tokens linking stores. In <C>.env</C>:
                </p>
                <CodeBlock code="ENCRYPTION_KEY=…" />
                <p>Keep a copy somewhere safe. If it is lost or changed, everyone has to link again.</p>
              </Item>
              <Item>
                <p>
                  <U>
                    GitHub, <C>GITHUB_CLIENT_ID</C> and <C>GITHUB_CLIENT_SECRET</C>
                  </U>
                  : on the GitHub App’s page (<U>General</U>):
                </p>
                <Steps>
                  <Item>
                    Set <U>Callback URL</U> to <C>https://YOUR_HOST/auth/github/callback</C> and <U>Save changes</U> at
                    the bottom. Leave “Request user authorization (OAuth) during installation” unchecked.
                  </Item>
                  <Item>
                    Copy the <U>Client ID</U>, which starts with <C>Iv</C> (not the App ID).
                  </Item>
                  <Item>
                    Under <U>Client secrets</U>, <U>Generate a new client secret</U> and copy it right away; GitHub
                    shows it once.
                  </Item>
                </Steps>
                <p>
                  In <C>.env</C>:
                </p>
                <CodeBlock code={"GITHUB_CLIENT_ID=Iv…\nGITHUB_CLIENT_SECRET=…"} />
              </Item>
              <Item>
                <p>
                  <U>
                    GitLab, <C>GITLAB_CLIENT_ID</C> and <C>GITLAB_CLIENT_SECRET</C>
                  </U>
                  : in the group, <U>Settings</U> → <U>Applications</U> (or, with no group, your user settings →{" "}
                  <U>Access</U> → <U>Applications</U>) → <U>Add new application</U>. Any name, <U>Redirect URI</U>{" "}
                  <C>https://YOUR_HOST/auth/gitlab/callback</C>, <U>Confidential</U> checked, scope{" "}
                  <U>
                    <C>read_user</C>
                  </U>{" "}
                  only → <U>Save application</U>. Copy the <U>Application ID</U> and the <U>Secret</U>. In <C>.env</C>:
                </p>
                <CodeBlock code={"GITLAB_CLIENT_ID=…\nGITLAB_CLIENT_SECRET=…"} />
              </Item>
            </Steps>
            <p>
              When someone links, their browser opens your ngrok address. ngrok’s free plan first shows a warning page
              there; they press <U>Visit Site</U> to go on.
            </p>
          </Section>

          <Section
            id="step-7"
            step={7}
            title={
              <>
                Check the rest of <C>.env</C>
              </>
            }
          >
            <p>
              Everything else can stay as <C>.env.example</C> has it. What each remaining line is:
            </p>
            <Table
              head={["Line", "Leave it as", "What it is"]}
              rows={[
                [
                  <>
                    <C>POSTGRES_USER</C>, <C>POSTGRES_PASSWORD</C>, <C>POSTGRES_DB</C>
                  </>,
                  <C key="v">mitten</C>,
                  "The database Docker creates. It is only reachable inside Docker. To use another password, change it before the first start: the database keeps the one it was created with",
                ],
                [<C key="l">DATABASE_URL</C>, "as is", "Used by tools run outside Docker; Docker sets its own"],
                [<C key="l">REDIS_URL</C>, "as is", "Same: Docker sets its own"],
                [<C key="l">PORT</C>, <C key="v">7060</C>, "The port mitten listens on, which ngrok forwards to"],
                [
                  <C key="l">NODE_ENV</C>,
                  <C key="v">development</C>,
                  <>
                    Docker sets <C>production</C> inside the container
                  </>,
                ],
                [<C key="l">APP_ENV</C>, <C key="v">development</C>, "A label shown in the logs"],
                [
                  <C key="l">LOG_LEVEL</C>,
                  <C key="v">info</C>,
                  <>
                    <C>debug</C> logs much more
                  </>,
                ],
                ["The console block", "commented out", "Only for the console; see the last step"],
              ]}
            />
            <p>
              Check you filled in: <C>SLACK_BOT_TOKEN</C>, <C>SLACK_SIGNING_SECRET</C>, <C>BASE_URL</C>, and the GitHub
              lines, the GitLab lines, or both. If something is missing or half filled in, mitten refuses to start and
              names it, so you will know.
            </p>
          </Section>

          <Section id="step-8" step={8} title="Start mitten">
            <p>mitten’s image is not published yet, so Docker builds it from your download.</p>
            <Steps>
              <Item>
                <p>
                  <U>Turn on building.</U> Open <C>docker-compose.yml</C>. Near the top, under <C>x-mitten</C>,
                  uncomment the three <C>build:</C> lines so they read:
                </p>
                <CodeBlock code={"  build:\n    context: .\n    dockerfile: apps/bot/Dockerfile"} />
              </Item>
              <Item>
                <p>
                  <U>Build and start</U> the database, Redis, the one-off database setup and the bot. The first build
                  takes a few minutes:
                </p>
                <CopyCommand command="docker compose up -d --build" />
              </Item>
              <Item>
                <p>
                  <U>Check what runs.</U> <C>migration</C> sets up the database and stops with <C>Exited (0)</C>;{" "}
                  <C>app</C>, <C>postgres</C> and <C>redis</C> keep running:
                </p>
                <CopyCommand command="docker compose ps -a" />
              </Item>
              <Item>
                <p>
                  <U>Read mitten’s log.</U> It ends with <C>HTTP server listening</C> and no error. Press Ctrl+C to stop
                  reading; mitten keeps running.
                </p>
                <CopyCommand command="docker compose logs -f app" />
                <p>
                  If a variable is missing or wrong, the log names it. Fix <C>.env</C> and run{" "}
                  <C>docker compose up -d</C> again. If <C>migration</C> failed, <C>docker compose logs migration</C>{" "}
                  says why.
                </p>
              </Item>
              <Item>
                <p>
                  <U>Check it answers</U>, first directly, then through ngrok:
                </p>
                <CopyCommand command="curl -fsS localhost:7060/health" />
                <CopyCommand command={`curl -fsS https://${HOST}/health`} />
                <p>
                  Both print Postgres and Redis as up. If only the second fails, check that the ngrok window still says{" "}
                  <U>online</U>.
                </p>
              </Item>
              <Item>
                <p>
                  <U>Optional: check everything at once.</U> With <A href="https://nodejs.org">Node.js 24</A> and{" "}
                  <A href="https://pnpm.io/installation">pnpm</A> installed:
                </p>
                <CopyCommand command="pnpm install" />
                <CopyCommand command="pnpm diagnose" />
                <p>
                  It checks every <C>.env</C> value, the Slack token, the GitHub App or GitLab token, and that mitten
                  answers both directly and through ngrok: one line per check, naming what to fix. It never prints a
                  secret.
                </p>
              </Item>
            </Steps>
          </Section>

          <Section id="step-9" step={9} title="Connect Slack, GitHub and GitLab to mitten">
            <Steps>
              <Item>
                <U>Slack</U>: in the app’s settings, <U>Event Subscriptions</U> → next to <U>Request URL</U>,{" "}
                <U>Retry</U>. It turns to <U>Verified</U>.
              </Item>
              <Item>
                <p>
                  <U>GitHub</U>: on the App’s page, <U>Advanced</U> → <U>Recent Deliveries</U>. GitHub sent a{" "}
                  <C>ping</C> when you created the App, which failed because mitten was not running yet. Open it →{" "}
                  <U>Redeliver</U> → <U>Yes, redeliver this payload</U>. The new delivery shows <U>200</U>.
                </p>
                <Bullets>
                  <Item>
                    <U>401</U>: the App’s webhook secret and <C>GITHUB_WEBHOOK_SECRET</C> differ.
                  </Item>
                  <Item>
                    <U>404</U>: GitHub is not on in mitten: one of <C>GITHUB_APP_ID</C>, <C>GITHUB_PRIVATE_KEY</C>,{" "}
                    <C>GITHUB_WEBHOOK_SECRET</C> is still commented out.
                  </Item>
                </Bullets>
              </Item>
              <Item>
                <U>GitLab</U>: <U>Settings</U> → <U>Webhooks</U> → <U>Test</U> next to your webhook →{" "}
                <U>Merge request events</U>. GitLab shows <U>Hook executed successfully: HTTP 200</U>. 401 and 404 mean
                the same as for GitHub.
              </Item>
            </Steps>
            <p>
              After changing <C>.env</C>, run <C>docker compose up -d</C> so mitten picks it up.
            </p>
          </Section>

          <Section id="step-10" step={10} title="Try it">
            <Steps>
              <Item>
                <p>In a Slack channel, invite mitten:</p>
                <CodeBlock code="/invite @mitten" />
              </Item>
              <Item>
                <p>Ask what it sees:</p>
                <CodeBlock code="/mitten status" />
                <p>It answers, only to you, that it is in the channel and which of GitHub and GitLab are on.</p>
              </Item>
              <Item>
                <p>
                  Post a top-level message with the word <U>review</U> and a link to an open PR in a repository the App
                  was installed on:
                </p>
                <CodeBlock code="review https://github.com/acme/api/pull/42" />
                <p>
                  mitten replies in the thread with <U>✅ Now tracking:</U> and the PR’s title.
                </p>
              </Item>
              <Item>On that PR, leave a comment. Within a few seconds it appears in the thread.</Item>
            </Steps>
            <Note>
              mitten is running. <A href={doc("docs/pr-tracking.md")}>Using mitten</A> is the guide to share with your
              team.
            </Note>
            <p>If nothing happens:</p>
            <Bullets>
              <Item>
                <C>/mitten</C> fails with <C>dispatch_failed</C>: Slack cannot reach mitten. Check the ngrok window and
                step 8.5.
              </Item>
              <Item>
                No reply in a private channel only: the app is missing the <C>message.groups</C> event; recreate it from
                the manifest.
              </Item>
              <Item>
                The confirmation says mitten <U>can’t read</U> the PR: the GitHub App is not installed on that
                repository (step 4.7), or the GitLab token cannot see that project.
              </Item>
              <Item>
                Anything else: <C>pnpm diagnose</C> (step 8.6) names what is wrong.
              </Item>
              <Item>
                More: <A href={doc("docs/slack-app-setup.md#troubleshooting")}>Slack troubleshooting</A>.
              </Item>
            </Bullets>
          </Section>

          <Section id="stopping" title="Stopping and starting again">
            <Bullets>
              <Item>
                Stop mitten: <C>docker compose stop</C>. Your trackings stay in the database.
              </Item>
              <Item>
                Start it again: start ngrok (step 2.3), then <C>docker compose up -d</C>. Nothing needs registering
                again, because the ngrok domain stays the same.
              </Item>
              <Item>
                Remove everything, data included: <C>docker compose down -v</C>.
              </Item>
            </Bullets>
          </Section>

          <Section id="without-console" title="Running without the admin console">
            <p>Everything above works with no console. Without it, mitten uses these defaults:</p>
            <Table
              head={["", "Without the console"]}
              rows={[
                ["A channel mitten is invited to", "on"],
                ["A channel shared with another organization (Slack Connect)", "off"],
                ["Full members of the workspace", "can track"],
                ["Guests (single- and multi-channel)", "cannot track"],
                ["People from other organizations", "cannot track"],
              ]}
            />
            <p>
              Someone who cannot track, or who tries in a channel mitten is off in, gets one private note saying so.
              Anyone can stop tracking a PR they started.
            </p>
            <p>What only the console can do:</p>
            <Bullets>
              <Item>change those defaults, or turn mitten on or off in one channel or for one person;</Item>
              <Item>
                pause mitten for everyone (without it, <C>docker compose stop app</C>);
              </Item>
              <Item>
                show failed jobs and retry them (without it, <C>docker compose logs app</C>);
              </Item>
              <Item>stop trackings in bulk, and show usage and the audit log;</Item>
              <Item>send admins a Slack DM when a channel or a person waits for approval.</Item>
            </Bullets>
            <p>If those defaults suit you, you never need the console.</p>
          </Section>

          <Section id="console" eyebrow="optional" title="Add the admin console">
            <p>
              The console is a second container, at a second ngrok address. Details:{" "}
              <A href={doc("docs/console.md")}>console.md</A>.
            </p>
            <Steps>
              <Item>
                <p>
                  <U>A second tunnel.</U> One ngrok tunnel forwards one port, and the console listens on 7061. Stop the
                  ngrok window from step 2 (Ctrl+C), save this as <C>ngrok-mitten.yml</C> with your domain, and start
                  both tunnels from it:
                </p>
                <CodeBlock
                  code={`version: 3\nendpoints:\n  - name: mitten\n    url: https://${HOST}\n    upstream:\n      url: 7060\n  - name: console\n    upstream:\n      url: 7061`}
                />
                <CopyCommand
                  command={`ngrok start mitten console --config "$(ngrok config check | sed 's/.* at //')" --config ngrok-mitten.yml`}
                />
                <p>
                  The console gets a random address such as <C>https://1a2b-3c4d.ngrok-free.app</C>, shown in the ngrok
                  window. The free plan has one static domain, so this address changes each time ngrok restarts, and the
                  next step must be repeated with the new one.
                </p>
              </Item>
              <Item>
                <U>Slack</U>: in the app’s settings, <U>OAuth &amp; Permissions</U> → <U>Redirect URLs</U> →{" "}
                <U>Add New Redirect URL</U> → <C>https://CONSOLE_ADDRESS/api/auth/slack/callback</C> → <U>Add</U> →{" "}
                <U>Save URLs</U>. Add no user scopes.
              </Item>
              <Item>
                <p>
                  <U>
                    <C>.env</C>
                  </U>
                  : uncomment the console block and fill it in:
                </p>
                <Table
                  head={["Line", "Where it comes from"]}
                  rows={[
                    [<C key="l">CONSOLE_API_SECRET</C>, "a new secret"],
                    [<C key="l">CONSOLE_SESSION_SECRET</C>, "another new secret"],
                    [
                      <>
                        <C>SLACK_CLIENT_ID</C>, <C>SLACK_CLIENT_SECRET</C>
                      </>,
                      <>
                        the Slack app’s <U>Basic Information</U> → <U>App Credentials</U>
                      </>,
                    ],
                    [
                      <C key="l">SLACK_TEAM_ID</C>,
                      <>
                        your workspace id: open Slack in a browser, it is the <C>T…</C> in{" "}
                        <C>app.slack.com/client/T…/…</C>
                      </>,
                    ],
                    [<C key="l">CONSOLE_ADMIN_EMAILS</C>, "the Slack email addresses allowed in, comma-separated"],
                    [<C key="l">CONSOLE_URL</C>, "the console’s ngrok address, so mitten’s approval DMs link to it"],
                    [<C key="l">BOT_URL</C>, "leave commented out: Docker sets it"],
                  ]}
                />
              </Item>
              <Item>
                <U>Turn on building</U> for the console too: in <C>docker-compose.yml</C>, under <C>console:</C>,
                uncomment its three <C>build:</C> lines.
              </Item>
              <Item>
                <p>
                  <U>Start it.</U> This also restarts mitten with the new lines:
                </p>
                <CopyCommand command="docker compose --profile console up -d --build" />
              </Item>
              <Item>
                Open the console’s ngrok address and <U>Sign in with Slack</U>.
              </Item>
            </Steps>
            <p>
              To remove it again: <C>docker compose stop console</C>, then comment out <C>CONSOLE_API_SECRET</C> and run{" "}
              <C>docker compose up -d</C>. Settings you changed in the console stay in effect.
            </p>
          </Section>

          <Section id="next" title="Next">
            <Bullets>
              <Item>
                <A href={doc("docs/deployment.md#who-sees-what")}>Who sees what</A>: a tracked private PR is visible to
                the whole channel.
              </Item>
              <Item>
                <A href={doc("docs/deployment.md")}>Deployment</A>: running mitten on a server, with upgrades and
                backups.
              </Item>
              <Item>
                To work on mitten’s code rather than run it: <A href={doc("CONTRIBUTING.md")}>CONTRIBUTING.md</A>.
              </Item>
            </Bullets>
          </Section>
        </main>
      </div>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-[13px] text-faint sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>mitten · MIT licensed</p>
          <nav className="flex flex-wrap gap-x-5 gap-y-2" aria-label="Footer">
            <Link className="hover:text-fg" href="/">
              Home
            </Link>
            <a className="hover:text-fg" href={doc("docs/setup.md")}>
              This guide in Markdown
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
