import { readFileSync, readdirSync } from "node:fs"
import path from "node:path"

/*
 * CLAUDE.md's logging rules, checked by reading the source. oxlint has no `no-restricted-syntax`,
 * so a test is the only gate that can see inside a logger call's arguments. A line carrying
 * `logging-convention-exempt: <reason>`, or the line under one, is skipped.
 */

const SRC = path.resolve(__dirname, "../..")
const IGNORED_DIRS = new Set(["generated", "node_modules"])
const EXEMPT = "logging-convention-exempt"

/**
 * Keys the log pipeline already sets on every record. Reusing one as a context key silently loses
 * one of the two values: a `timestamp` from the caller replaces the write time (the formatter only
 * fills it when missing), a caller's `status` is overwritten with the level, and `name` is consumed
 * when an error is hoisted. Namespace instead: `slackTs`, `httpStatus`, `reactionName`.
 */
const PIPELINE_KEYS = new Set([
  "timestamp",
  "message",
  "level",
  "status",
  "service",
  "env",
  "version",
  "host",
  "hostname",
  "name",
])

type Rule = "error-passed-through" | "no-pipeline-keys" | "object-literal-context"
const RULES: Rule[] = ["error-passed-through", "no-pipeline-keys", "object-literal-context"]

interface Finding {
  rule: Rule
  line: number
  excerpt: string
}

// ---------------------------------------------------------------------------------------------
// Masking: comments and literal contents become spaces. Offsets and newlines stay put, so every
// later step works on bare code and still maps back to a source line.

function quoteEnd(src: string, at: number): number {
  const quote = src.charAt(at)
  for (let k = at + 1; k < src.length; k++) {
    const c = src.charAt(k)
    if (c === "\\") k++
    else if (c === quote || c === "\n") return k + 1
  }
  return src.length
}

function templateEnd(src: string, at: number): number {
  for (let k = at + 1; k < src.length; k++) {
    const c = src.charAt(k)
    if (c === "\\") k++
    else if (c === "`") return k + 1
    else if (c === "$" && src.charAt(k + 1) === "{") k = interpolationEnd(src, k + 2) - 1
  }
  return src.length
}

/** Past the `}` closing a `${`, stepping over any literal inside so its braces do not count. */
function interpolationEnd(src: string, from: number): number {
  let depth = 0
  for (let k = from; k < src.length; ) {
    const skip = literalEnd(src, k)
    if (skip !== null) {
      k = skip
      continue
    }
    const c = src.charAt(k)
    if (c === "{") depth++
    if (c === "}" && depth-- === 0) return k + 1
    k++
  }
  return src.length
}

/** A `/` begins a regex only where a value is expected; after a value it divides. */
function startsRegex(src: string, at: number): boolean {
  let k = at - 1
  while (k >= 0 && /\s/.test(src.charAt(k))) k--
  if (k < 0 || "(,=:[!&|?{};+-*%<>~^".includes(src.charAt(k))) return true
  return /\b(?:return|typeof|case|void|yield|await|throw|in|of|else|do)$/.test(src.slice(Math.max(0, k - 9), k + 1))
}

function regexEnd(src: string, at: number): number {
  let inClass = false
  for (let k = at + 1; k < src.length; k++) {
    const c = src.charAt(k)
    if (c === "\\") k++
    else if (c === "\n") return k
    else if (inClass) inClass = c !== "]"
    else if (c === "[") inClass = true
    else if (c === "/") return k + 1
  }
  return src.length
}

function isComment(src: string, at: number): boolean {
  return src.charAt(at) === "/" && "/*".includes(src.charAt(at + 1))
}

/** Where the comment or literal starting at `at` ends, or null when none starts there. */
function literalEnd(src: string, at: number): number | null {
  const c = src.charAt(at)
  if (isComment(src, at)) {
    const close = c + src.charAt(at + 1) === "//" ? src.indexOf("\n", at) : src.indexOf("*/", at + 2) + 2
    return close < at + 2 ? src.length : close
  }
  if (c === '"' || c === "'") return quoteEnd(src, at)
  if (c === "`") return templateEnd(src, at)
  if (c === "/" && startsRegex(src, at)) return regexEnd(src, at)
  return null
}

function maskSource(src: string): string {
  const out = src.split("")
  for (let at = 0; at < src.length; ) {
    const end = literalEnd(src, at)
    if (end === null) {
      at++
      continue
    }
    // A literal keeps its delimiters so it still reads as a value; a comment vanishes whole.
    const [from, to] = isComment(src, at) ? [at, end] : [at + 1, end - 1]
    for (let k = from; k < to; k++) if (out[k] !== "\n") out[k] = " "
    at = end
  }
  return out.join("")
}

// ---------------------------------------------------------------------------------------------
// Structure: logger calls, their arguments, and the properties of an object literal.

interface Span {
  text: string
  at: number
}

const OPENERS = "([{"
const CLOSERS = ")]}"

function closerOf(code: string, open: number): number {
  let depth = 0
  for (let k = open; k < code.length; k++) {
    const c = code.charAt(k)
    if (OPENERS.includes(c)) depth++
    else if (CLOSERS.includes(c) && --depth === 0) return k
  }
  return code.length
}

/** Pieces of `code[from, to)` between commas at nesting depth zero, trimmed. */
function splitTopLevel(code: string, from: number, to: number): Span[] {
  const pieces: Span[] = []
  let depth = 0
  let start = from
  for (let k = from; k <= to; k++) {
    const c = code.charAt(k)
    if (k === to || (c === "," && depth === 0)) {
      const raw = code.slice(start, k)
      if (raw.trim()) pieces.push({ text: raw.trim(), at: start + raw.length - raw.trimStart().length })
      start = k + 1
    } else if (OPENERS.includes(c)) depth++
    else if (CLOSERS.includes(c)) depth--
  }
  return pieces
}

function* loggerCalls(code: string): Generator<{ at: number; args: Span[] }> {
  for (const match of code.matchAll(/logger\.(?:debug|info|warn|error|verbose)\s*\(/g)) {
    const open = match.index + match[0].length - 1
    yield { at: match.index, args: splitTopLevel(code, open + 1, closerOf(code, open)) }
  }
}

/** A property value from `from` to the comma or bracket ending it, leading space kept for offsets. */
function valueAt(code: string, from: number): string {
  let depth = 0
  for (let k = from; k < code.length; k++) {
    const c = code.charAt(k)
    if (OPENERS.includes(c)) depth++
    else if ((CLOSERS.includes(c) && depth-- === 0) || (c === "," && depth === 0)) return code.slice(from, k).trimEnd()
  }
  return code.slice(from).trimEnd()
}

// ---------------------------------------------------------------------------------------------
// The rules.

/**
 * The formatter turns a real Error into `error.{kind,message,stack}`; a value already reduced to a
 * string arrives without the kind and stack. Rather than ban the reducing shapes, which kept
 * missing the next new spelling, an `error` or `stack` value must be a bare name or member path.
 * A call, a ternary, `?.`, a cast, an index or a template all fail that without being listed.
 */
function handsOverUntouched(value: string): boolean {
  return /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(value) && !/\.(?:message|stack|name)$/.test(value)
}

function* findingsIn(code: string): Generator<{ rule: Rule; at: number; length: number }> {
  for (const call of loggerCalls(code)) {
    // A non-literal context hides its keys from the checks below, and a bare Error there is
    // splatted into the message string, so the record loses `error.message` and `error.kind`.
    const context = call.args[1]
    if (context && !context.text.startsWith("{")) {
      yield { rule: "object-literal-context", at: call.at, length: context.at + context.text.length - call.at }
    }

    for (const arg of call.args) {
      for (const key of arg.text.matchAll(/[{,]\s*\b(error|stack)\s*:/g)) {
        const keyAt = arg.at + key.index + key[0].indexOf(key[1] ?? "")
        const valueFrom = arg.at + key.index + key[0].length
        const value = valueAt(code, valueFrom)
        if (!handsOverUntouched(value.trim()))
          yield { rule: "error-passed-through", at: keyAt, length: valueFrom - keyAt + value.length }
      }

      // Only the record's own top-level keys collide; a nested object is a different field.
      if (!arg.text.startsWith("{")) continue
      for (const prop of splitTopLevel(code, arg.at + 1, closerOf(code, arg.at))) {
        const name = /^([A-Za-z_$][\w$]*)\s*(?::|$)/.exec(prop.text)?.[1]
        if (name && PIPELINE_KEYS.has(name)) yield { rule: "no-pipeline-keys", at: prop.at, length: prop.text.length }
      }
    }
  }
}

function check(source: string): Finding[] {
  const code = maskSource(source)
  const lines = source.split("\n")
  const findings: Finding[] = []
  for (const { rule, at, length } of findingsIn(code)) {
    const line = code.slice(0, at).split("\n").length
    if (lines[line - 1]?.includes(EXEMPT) || lines[line - 2]?.includes(EXEMPT)) continue
    findings.push({ rule, line, excerpt: source.slice(at, at + length).replace(/\s+/g, " ") })
  }
  return findings
}

function botSources(): string[] {
  return readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter(
    (file) =>
      file.endsWith(".ts") && !file.endsWith(".test.ts") && !file.split(path.sep).some((dir) => IGNORED_DIRS.has(dir))
  )
}

// ---------------------------------------------------------------------------------------------

describe("logging convention", () => {
  let tree: (Finding & { file: string })[]

  beforeAll(() => {
    tree = botSources().flatMap((file) =>
      check(readFileSync(path.join(SRC, file), "utf8")).map((finding) => ({ ...finding, file }))
    )
  })

  it.each(RULES)("every bot source file keeps %s", (rule) => {
    const broken = tree.filter((f) => f.rule === rule).map((f) => `${f.file}:${f.line}  ${f.excerpt}`)
    expect(broken).toEqual([])
  })
})

describe("the scanner", () => {
  const broken = (source: string): Rule[] => check(source).map((f) => f.rule)
  /** A logger call whose context object holds `props`, one per line. */
  const logged = (...props: string[]) => `logger.error("boom", {\n${props.map((p) => `  ${p},`).join("\n")}\n})`

  describe("error and stack values", () => {
    it.each([
      ["shorthand", logged("error")],
      ["a renamed binding", logged("error: err")],
      ["a member path", logged("error: result.reason")],
      ["other keys around it", logged("error", "channelId", "hint")],
      ["a spread beside it", logged("error: failure", "...(code ? { slackErrorCode: code } : {})")],
    ])("accepts %s", (_label, source) => {
      expect(broken(source)).toEqual([])
    })

    it.each([
      "error: error instanceof Error ? error.message : String(error)",
      "stack: err instanceof Error ? err.stack : undefined",
      "error: error.message",
      "stack: err.stack",
      "error: errMsg(error)",
      "error: String(error)",
      "error: error?.message ?? String(error)",
      "error: (error as Error).message",
      'error: error["message"]',
      "error: `${error}`",
      "error: error.message || 'unknown'",
      "error:\n    someUnusuallyLongCaughtValue instanceof Error\n      ? someUnusuallyLongCaughtValue.message\n      : String(someUnusuallyLongCaughtValue)",
    ])("rejects %s", (prop) => {
      expect(broken(logged(prop))).toEqual(["error-passed-through"])
    })

    it("looks into nested objects and spreads too", () => {
      expect(broken(logged("...(failed ? { error: e.message } : {})"))).toEqual(["error-passed-through"])
    })

    it.each([
      'res.status(404).json({ error: "Not found" })',
      "stats[name] = { error: error instanceof Error ? error.message : 'Unknown error' }",
      "return { success: false, error: (error as Error).message }",
      "const message = error instanceof Error ? error.message : String(error)",
    ])("ignores code outside a logger call: %s", (source) => {
      expect(broken(source)).toEqual([])
    })
  })

  describe("pipeline-owned keys", () => {
    it.each([...PIPELINE_KEYS])("rejects %s as a context key", (key) => {
      expect(broken(logged(`${key}: value`))).toEqual(["no-pipeline-keys"])
    })

    it.each([
      logged("timestamp: message.ts"),
      logged("status"),
      logged("error", "timestamp"),
      logged("alertStatus: status", "timestamp"),
      'logger.info("hit", { status })',
      'logger.info("hit", { error, level })',
      'logger.info("hit", { status: res.status })',
      'logger.info("x", { alertStatus: status, level })',
    ])("rejects %s", (source) => {
      expect(broken(source)).toEqual(["no-pipeline-keys"])
    })

    it.each([
      logged("alertStatus: status"),
      logged("queueName: name"),
      logged("httpStatus: response.status"),
      logged("slackTs: message.ts"),
      logged("reactionName: desired"),
      logged("statusText: response.statusText"),
      logged("stats: { status: 'healthy' }"),
      logged("payload: {\n    name: taskName,\n  }"),
      'logger.warn("x", { owner, repo, httpStatus: response.status, page })',
      'logger.info("status: ok", { channelId })',
      "logger.info(`timestamp: ${ts}`, { channelId })",
      'res.status(200).json({ status: "healthy", timestamp: iso })',
      "await client.reactions.add({ channel, timestamp: messageTs, name: desired })",
      "const status = response.status",
    ])("accepts %s", (source) => {
      expect(broken(source)).toEqual([])
    })
  })

  describe("context argument", () => {
    it.each([
      'logger.error("Redis connection error:", error)',
      "logger.error(`Redis GET error for key ${key}:`, error)",
      'logger.warn("failed", err)',
      'logger.error("failed", result.reason)',
    ])("rejects a positional context: %s", (source) => {
      expect(broken(source)).toEqual(["object-literal-context"])
    })

    it.each([
      'logger.error("Redis GET error", { error, key })',
      'logger.error("boom", {\n  error,\n  channelId,\n})',
      'logger.info("boom", { ...ctx })',
      'logger.info("Cron started")',
      "error: (msg) => logger.error(msg),",
      'logger.info("a, b, c", { error })',
      'logger.info("x", { headers: { a: 1, b: 2 }, error })',
      "logger.info(`${a}, ${b}`, { error })",
      "logger.info(`a ${b ? `c` : '}'} status: e`, { channelId })",
    ])("accepts %s", (source) => {
      expect(broken(source)).toEqual([])
    })
  })

  describe("what it skips", () => {
    it.each([
      logged("// error: error.message"),
      logged("// timestamp: message.ts"),
      '// logger.error("msg", error)',
      '/* logger.error("msg", error) */',
      '/**\n * Folded into error.*:\n *   logger.error("m", error)\n */\nlogger.info("ok")',
    ])("a rule broken only in a comment: %s", (source) => {
      expect(broken(source)).toEqual([])
    })

    it.each([
      logged(`// ${EXEMPT}: reason`, "error: errMsg(error)"),
      logged(`// ${EXEMPT}: reason`, "status: x"),
      `// ${EXEMPT}: typed meta builder\nlogger.debug("query", formatQuery(event))`,
    ])("a line under the exemption marker: %s", (source) => {
      expect(broken(source)).toEqual([])
    })

    it("nothing after a quote inside a regex literal", () => {
      expect(broken(`const quotes = /["']/g\nlogger.info("hit", { status })`)).toEqual(["no-pipeline-keys"])
    })
  })
})
