/**
 * GitHub and GitLab markdown turned into Slack mrkdwn. Everything here except
 * `stripHtmlComments` works on text `escapeMrkdwn` has already escaped, so an HTML tag arrives as
 * `&lt;b&gt;` and every `<` this emits is one of its own links. Fenced code never reaches it: the
 * caller keeps code verbatim.
 */

import { EVENT_EMOJI } from "@/constants"

/**
 * Drop HTML comments, outside fenced code. PR templates are full of them, and they go before
 * truncation so a template's instructions cannot spend the whole length budget. An unclosed fence
 * runs to the end, as on the host; without that alternative every fence line rescans the rest of
 * the body, which is quadratic.
 */
export function stripHtmlComments(body: string): string {
  return body.replace(/^(`{3,})[^\n]*\n[\s\S]*?(?:^\1[ \t]*$|(?![\s\S]))|<!--[\s\S]*?(?:-->|(?![\s\S]))/gm, (match) =>
    match.startsWith("<!--") ? "" : match
  )
}

/** A link only to a web or mail address, so `[x](!channel)` cannot become `<!channel|x>`. */
function link(url: string, text: string): string | null {
  if (!/^(https?:\/\/|mailto:)/i.test(url)) return null
  return `<${url.replace(/\|/g, "%7C")}|${text}>`
}

/** `**bold**`, `*italic*` and `~~struck~~` in Slack's single-character markers. */
function emphasis(text: string): string {
  // \uE001 holds a bold marker while the single-star italics are rewritten.
  return text
    .replace(/\*\*\*(?=\S)(.+?)(?<=\S)\*\*\*/g, "\uE001_$1_\uE001")
    .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, "\uE001$2\uE001")
    .replace(/(?<![\w*])\*(?=\S)(.+?)(?<=\S)\*(?![\w*])/g, "_$1_")
    .replace(/~~(?=\S)(.+?)(?<=\S)~~/g, "~$1~")
    .replace(/\uE001/g, "*")
}

/** One attribute's value out of an escaped tag's attribute string. */
function attr(attrs: string, name: string): string | undefined {
  return new RegExp(`\\b${name}=["']([^"']*)["']`, "i").exec(attrs)?.[1]
}

/**
 * Who a comment's @-mentions tag in Slack: lowercased host username → `<@U…>`. Only names the
 * adapter found mentioned by the host's own rules and the bot matched to a linked account are here.
 */
export type MentionTags = ReadonlyMap<string, string>

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/**
 * `@name` for each tagged name, whole: not after a word character, and not running on into a
 * longer name, a path (`@org/team`) or a dotted name. Longest first, so `@alice.bob` is not read
 * as `@alice`.
 */
function mentionPattern(tags: MentionTags): RegExp {
  const names = [...tags.keys()].sort((a, b) => b.length - a.length).map(escapeRegExp)
  return new RegExp(`(?<![A-Za-z0-9_\`])@(${names.join("|")})(?![A-Za-z0-9_/-]|\\.[A-Za-z0-9_])`, "gi")
}

/** Inline markdown and the HTML GitHub writes (pasted images, `<details>`), within one line. */
function inline(line: string, tags?: MentionTags): string {
  // Finished pieces wait behind \uE000n\uE000 so later rules cannot reach into them.
  const kept: string[] = []
  const keep = (piece: string) => `\uE000${kept.push(piece) - 1}\uE000`
  const asLink = (url: string, text: string) => {
    const made = link(url, emphasis(text))
    return made ? keep(made) : text
  }

  let out = line
    .replace(/`[^`]+`/g, keep)
    .replace(/\\([\\`*_{}[\]()#+\-.!|~])/g, (_, char: string) => keep(char))
    .replace(/&lt;code&gt;(.*?)&lt;\/code&gt;/gi, (_, code: string) => keep(`\`${code}\``))
    .replace(/&lt;br\s*\/?&gt;/gi, "\n")
    .replace(/&lt;img\b((?:(?!&gt;).)*)&gt;/gi, (_, attrs: string) => {
      const src = attr(attrs, "src")
      return src ? `![${attr(attrs, "alt") ?? ""}](${src})` : ""
    })
    .replace(/&lt;a\b((?:(?!&gt;).)*)&gt;(.*?)&lt;\/a&gt;/gi, (_, attrs: string, text: string) => {
      const href = attr(attrs, "href")
      return href ? `[${text}](${href})` : text
    })
    .replace(/&lt;summary&gt;(.*?)&lt;\/summary&gt;/gi, "▸ **$1**")
    .replace(/&lt;(b|strong)&gt;(.*?)&lt;\/\1&gt;/gi, "**$2**")
    .replace(/&lt;(i|em)&gt;(.*?)&lt;\/\1&gt;/gi, "*$2*")
    .replace(/&lt;(s|del|strike)&gt;(.*?)&lt;\/\1&gt;/gi, "~~$2~~")
    .replace(/&lt;\/?(details|summary|p|div|span|sub|sup|kbd|ins|u|center|picture|source)\b(?:(?!&gt;).)*&gt;/gi, "")
    // A badge: an image inside a link goes to the link, named by the image.
    .replace(/\[!\[([^\]]*)\]\([^)]*\)\]\(([^)\s]+)\)/g, (_, alt: string, url: string) => asLink(url, alt || "image"))
    // An image shows as a link, so the emoji says what is behind it.
    .replace(
      /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g,
      (_, alt: string, url: string) => `${EVENT_EMOJI.IMAGE} ${asLink(url, alt || "image")}`
    )
    .replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_, text: string, url: string) => asLink(url, text))
    .replace(/&lt;((?:https?:\/\/|mailto:)[^\s]*?)&gt;/gi, (_, url: string) => keep(`<${url.replace(/\|/g, "%7C")}>`))

  // After links, so a name inside link text stays text, as it does on the host; kept, so a
  // GitLab `@a_b` is never read as italics.
  if (tags?.size) {
    out = out.replace(mentionPattern(tags), (whole, name: string) => {
      const tag = tags.get(name.toLowerCase())
      return tag ? keep(tag) : whole
    })
  }

  out = emphasis(out)
  // A kept link can hold a kept code span, so unwrap until none is left.
  while (out.includes("\uE000")) out = out.replace(/\uE000(\d+)\uE000/g, (_, i: string) => kept[Number(i)] ?? "")
  return out
}

/** A Map, not an object literal: `[!constructor]` must not find `Object.prototype.constructor`. */
const ALERTS: ReadonlyMap<string, string> = new Map([
  ["note", "Note"],
  ["tip", "Tip"],
  ["important", "Important"],
  ["warning", "Warning"],
  ["caution", "Caution"],
])

/** A line's block markup (headings, list items, rules, alert labels), then its inline markup. */
function block(line: string, tags?: MentionTags): string {
  if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) return "──────────"

  const heading = /^\s{0,3}#{1,6}\s+(.*?)(?:\s+#+)?\s*$/.exec(line)
  // Slack has one size of text, so a heading is a bold line; its own bold would close that early.
  if (heading) return heading[1] ? `*${inline(heading[1].replace(/\*\*|__/g, ""), tags)}*` : ""

  const item = /^(\s*)[-*+]\s+(?:\[([ xX])\]\s+)?(.*)$/.exec(line)
  if (item) {
    const [, indent = "", task, rest = ""] = item
    const depth = Math.floor(indent.replace(/\t/g, "  ").length / 2)
    const mark = task === undefined ? (depth ? "◦" : "•") : task === " " ? "☐" : "☑"
    return `${"    ".repeat(depth)}${mark} ${inline(rest, tags)}`
  }

  const alert = ALERTS.get(/^\[!(\w+)\]\s*$/.exec(line.trim())?.[1]?.toLowerCase() ?? "")
  if (alert) return `*${alert}*`

  return inline(line, tags)
}

/**
 * One prose line in mrkdwn. Escaping turned the comment's own quote marker into `&gt;`; it is
 * restored at the start of a line only, where it cannot ping anyone or form a link. Slack has one
 * level of quote, so a nested marker stays escaped.
 */
export function proseLineToMrkdwn(line: string, tags?: MentionTags): string {
  const quote = /^\s*&gt; ?/.exec(line)
  return quote ? `> ${block(line.slice(quote[0].length), tags)}` : block(line, tags)
}

const isTableRule = (line: string | undefined) =>
  line !== undefined && line.includes("|") && line.includes("-") && /^[\s|:-]+$/.test(line)

/** How many lines of a table start at `start`: a row, a `|---|` rule, then rows. 0 when none does. */
export function tableLength(lines: string[], start: number): number {
  const isRow = (line: string | undefined) => line !== undefined && line.includes("|") && line.trim() !== ""
  if (!isRow(lines[start]) || !isTableRule(lines[start + 1])) return 0
  let end = start + 2
  while (isRow(lines[end])) end++
  return end - start
}

/** The cells of one table row, stripped of markup a code block would show raw. */
function cells(row: string): string[] {
  return row
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "")
    .split(/(?<!\\)\|/)
    .map((cell) =>
      cell
        .trim()
        .replace(/\\\|/g, "|")
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/\*\*|__|`/g, "")
    )
}

/** Width as shown: an escaped `&lt;` is one character on screen. */
const shownWidth = (cell: string) => cell.replace(/&(amp|lt|gt);/g, "x").length

/** Slack has no tables, so a table becomes a code block with its columns lined up. */
export function tableToMrkdwn(lines: string[]): string[] {
  const [head = "", , ...rest] = lines
  const rows = [head, ...rest].map(cells)
  const [header = [], ...body] = rows
  const widths = header.map((_, col) => Math.max(...rows.map((row) => shownWidth(row[col] ?? ""))))
  const render = (row: string[]) =>
    widths
      .map((width, col) => (row[col] ?? "") + " ".repeat(width - shownWidth(row[col] ?? "")))
      .join(" | ")
      .trimEnd()
  return ["```", render(header), widths.map((width) => "-".repeat(width)).join("-+-"), ...body.map(render), "```"]
}
