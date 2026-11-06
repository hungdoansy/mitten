/**
 * Checks a mitten setup from the outside and prints one line per check: the `.env` values the bot
 * would boot with, the Slack token, the GitHub App and GitLab token, and whether the bot answers
 * locally and through its public URL. It prints names, hosts and verdicts, never a secret, so its
 * output is safe to paste into an issue or hand to an AI agent.
 *
 * Usage (from the repo root):
 *   pnpm diagnose                    # every check
 *   pnpm diagnose --offline          # only the .env checks: no network
 *   pnpm diagnose --json             # one JSON array, for scripts and agents
 *   pnpm diagnose --env .env.other   # another env file, relative to the repo root
 *
 * Exits 1 when any check fails; warnings alone exit 0.
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"

import dotenv from "dotenv"

import { readEnv } from "@/config/env"
import { resolveProviders } from "@/config/providers"
import type { ProviderKind } from "@/providers/types"

type Verdict = "pass" | "warn" | "fail" | "skip"
interface Check {
  verdict: Verdict
  name: string
  detail: string
}

const args = process.argv.slice(2)
const flag = (name: string) => args.includes(name)
const envIndex = args.indexOf("--env")
const envFile = (envIndex === -1 ? undefined : args[envIndex + 1]) ?? ".env"
// Relative to the workspace root, not the cwd: `pnpm diagnose` runs from apps/bot.
const envPath = path.resolve(__dirname, "../../..", envFile)

const TIMEOUT_MS = 8000
const results: Check[] = []
const record = (verdict: Verdict, name: string, detail: string) => results.push({ verdict, name, detail })

async function request(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
}

const reason = (error: unknown) => {
  const { cause, message } = error as { cause?: { code?: string }; message?: string }
  return cause?.code ?? message ?? String(error)
}

/** The same repair the bot makes (`providers/github/api.ts`): `\n` escapes, or a key on one line. */
function normalizeKey(raw: string): string {
  const key = raw.replace(/\\n/g, "\n")
  return key.includes("\n")
    ? key
    : key
        .replace(/-----BEGIN (.*?)-----\s*/, "-----BEGIN $1-----\n")
        .replace(/\s*-----END (.*?)-----/, "\n-----END $1-----\n")
        .replace(/(.{64})\s/g, "$1\n")
}

function githubAppJwt(appId: string, privateKey: string): string {
  const now = Math.floor(Date.now() / 1000)
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url")
  const payload = Buffer.from(JSON.stringify({ iat: now - 60, exp: now + 540, iss: appId })).toString("base64url")
  const signature = crypto
    .sign("sha256", Buffer.from(`${header}.${payload}`), {
      key: privateKey,
      padding: crypto.constants.RSA_PKCS1_PADDING,
    })
    .toString("base64url")
  return `${header}.${payload}.${signature}`
}

async function checkSlack(token: string): Promise<void> {
  try {
    const res = await request("https://slack.com/api/auth.test", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    })
    const body = (await res.json()) as { ok: boolean; error?: string; team?: string; user?: string }
    if (body.ok) record("pass", "Slack token", `workspace ${body.team}, bot @${body.user}`)
    else record("fail", "Slack token", `Slack says ${body.error}: copy the Bot User OAuth Token (xoxb-…) again`)
  } catch (error) {
    record("fail", "Slack token", `could not reach slack.com: ${reason(error)}`)
  }
}

async function checkGithub(apiUrl: string, appId: string, rawKey: string): Promise<void> {
  const key = normalizeKey(rawKey)
  let jwt: string
  try {
    jwt = githubAppJwt(appId, key)
  } catch {
    record(
      "fail",
      "GitHub App",
      "GITHUB_PRIVATE_KEY is not a readable private key (expected a -----BEGIN … KEY----- block)"
    )
    return
  }
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${jwt}`,
    "User-Agent": "mitten-diagnose",
  }
  try {
    const app = await request(`${apiUrl}/app`, { headers })
    if (!app.ok) {
      record(
        "fail",
        "GitHub App",
        `${apiUrl}/app answered ${app.status}: GITHUB_APP_ID and GITHUB_PRIVATE_KEY don't match one App`
      )
      return
    }
    const { slug } = (await app.json()) as { slug?: string }
    const installs = await request(`${apiUrl}/app/installations`, { headers })
    const count = installs.ok ? ((await installs.json()) as unknown[]).length : 0
    if (count === 0)
      record("warn", "GitHub App", `app ${slug} has no installation: install it on your account or organization`)
    else record("pass", "GitHub App", `app ${slug}, ${count} installation${count === 1 ? "" : "s"}`)
  } catch (error) {
    record("fail", "GitHub App", `could not reach ${apiUrl}: ${reason(error)}`)
  }
}

async function checkGitlab(baseUrl: string, token: string): Promise<void> {
  try {
    const res = await request(`${baseUrl}/api/v4/personal_access_tokens/self`, { headers: { "PRIVATE-TOKEN": token } })
    if (!res.ok) {
      record("fail", "GitLab token", `${baseUrl} answered ${res.status}: the token is wrong, revoked or expired`)
      return
    }
    const body = (await res.json()) as { scopes?: string[]; expires_at?: string | null; active?: boolean }
    const scopes = body.scopes ?? []
    const expires = body.expires_at ? `, expires ${body.expires_at}` : ""
    if (!scopes.includes("api") && !scopes.includes("read_api")) {
      record("fail", "GitLab token", `scopes ${scopes.join(", ") || "none"}: mitten needs read_api`)
    } else {
      record("pass", "GitLab token", `scopes ${scopes.join(", ")}${expires}`)
    }
  } catch (error) {
    record("fail", "GitLab token", `could not reach ${baseUrl}: ${reason(error)}`)
  }
}

async function checkHealth(name: string, url: string): Promise<boolean> {
  try {
    // ngrok's free domains show a browser warning page unless this header is present.
    const res = await request(url, { headers: { "ngrok-skip-browser-warning": "1" } })
    const body = (await res.json().catch(() => null)) as { services?: Record<string, string> } | null
    const services = body?.services
      ? Object.entries(body.services)
          .map(([service, state]) => `${service} ${state}`)
          .join(", ")
      : `answered ${res.status}`
    record(res.ok ? "pass" : "fail", name, `${url}: ${services}`)
    return res.ok
  } catch (error) {
    record("fail", name, `${url}: ${reason(error)}`)
    return false
  }
}

/**
 * Sent as text/plain, so the route rejects it as unsigned before the signature check: a probe
 * never records a "rejected" webhook on the console's health page. 401 means the route is on.
 */
async function checkWebhookRoute(baseUrl: string, kind: ProviderKind, label: string): Promise<void> {
  const url = `${baseUrl}/webhooks/${kind}`
  try {
    const res = await request(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain", "ngrok-skip-browser-warning": "1" },
      body: "mitten diagnose",
    })
    if (res.status === 401) record("pass", `${label} webhook`, `${url} is on (401 to an unsigned request)`)
    else if (res.status === 404)
      record("fail", `${label} webhook`, `${url} answered 404: ${label} is not enabled in the running bot`)
    else record("fail", `${label} webhook`, `${url} answered ${res.status}`)
  } catch (error) {
    record("fail", `${label} webhook`, `${url}: ${reason(error)}`)
  }
}

async function main(): Promise<void> {
  if (!fs.existsSync(envPath)) {
    record("fail", ".env", `${envPath} not found: cp .env.example .env`)
    return
  }
  record("pass", ".env", envPath)
  const env = dotenv.parse(fs.readFileSync(envPath))

  const parsed = readEnv(env)
  if (parsed.env) record("pass", "env values", "every required value is set and well formed")
  else for (const problem of parsed.problems) record("fail", "env values", problem)

  const { providers, errors } = resolveProviders(env)
  for (const error of errors) record("fail", "providers", error)
  const on = [providers.github && "GitHub", providers.gitlab && "GitLab"].filter(Boolean)
  if (on.length > 0) {
    const linking = [providers.github?.oauth && "GitHub", providers.gitlab?.oauth && "GitLab"].filter(Boolean)
    record(
      "pass",
      "providers",
      `${on.join(" and ")} on; account linking ${linking.length ? `on for ${linking.join(", ")}` : "off"}`
    )
  }

  const baseUrl = (parsed.env?.BASE_URL ?? "").replace(/\/+$/, "")
  const isPublic = baseUrl.startsWith("https://") && !/\/\/(localhost|127\.0\.0\.1)\b/.test(baseUrl)
  if (baseUrl && !isPublic) {
    record("warn", "BASE_URL", `${baseUrl}: Slack and the git hosts can't reach it; set your public https:// URL`)
  } else if (baseUrl) {
    record("pass", "BASE_URL", baseUrl)
  }

  const consoleOn = Boolean(env.CONSOLE_API_SECRET)
  if (!consoleOn) record("skip", "console", "CONSOLE_API_SECRET not set: running without the console")
  else {
    const missing = ["SLACK_CLIENT_ID", "SLACK_CLIENT_SECRET", "CONSOLE_SESSION_SECRET", "CONSOLE_ADMIN_EMAILS"].filter(
      (name) => !env[name]
    )
    if (missing.length > 0) record("fail", "console", `CONSOLE_API_SECRET is set, but ${missing.join(", ")} not`)
    else if ((env.CONSOLE_SESSION_SECRET ?? "").length < 32)
      record("fail", "console", "CONSOLE_SESSION_SECRET must be at least 32 characters")
    else record("pass", "console", "its values are set")
  }

  if (flag("--offline")) return

  await Promise.all([
    env.SLACK_BOT_TOKEN ? checkSlack(env.SLACK_BOT_TOKEN) : Promise.resolve(),
    providers.github
      ? checkGithub(providers.github.apiUrl, providers.github.appId, providers.github.privateKey)
      : Promise.resolve(),
    providers.gitlab ? checkGitlab(providers.gitlab.baseUrl, providers.gitlab.token) : Promise.resolve(),
  ])

  const port = parsed.env?.PORT ?? 7060
  const localUp = await checkHealth("bot (local)", `http://localhost:${port}/health`)
  if (!localUp) {
    record("skip", "bot (public)", "the bot is not up locally: docker compose up -d, then docker compose logs app")
    return
  }
  if (!isPublic) {
    record("skip", "bot (public)", "BASE_URL is not a public https:// URL")
    return
  }
  const publicUp = await checkHealth("bot (public)", `${baseUrl}/health`)
  if (!publicUp) return
  if (providers.github) await checkWebhookRoute(baseUrl, "github", "GitHub")
  if (providers.gitlab) await checkWebhookRoute(baseUrl, "gitlab", "GitLab")
}

const ORDER: Verdict[] = ["fail", "warn", "pass", "skip"]

main()
  .catch((error) => record("fail", "diagnose", reason(error)))
  .finally(() => {
    if (flag("--json")) {
      console.log(JSON.stringify(results, null, 2))
    } else {
      const width = Math.max(...results.map((check) => check.name.length))
      console.log("\nmitten diagnose\n")
      for (const check of results) {
        console.log(`  ${check.verdict.toUpperCase().padEnd(4)}  ${check.name.padEnd(width)}  ${check.detail}`)
      }
      const counts = ORDER.map(
        (verdict) => [verdict, results.filter((check) => check.verdict === verdict).length] as const
      )
        .filter(([, count]) => count > 0)
        .map(([verdict, count]) => `${count} ${verdict}`)
      console.log(`\n${counts.join(", ")}\n`)
    }
    process.exitCode = results.some((check) => check.verdict === "fail") ? 1 : 0
  })
