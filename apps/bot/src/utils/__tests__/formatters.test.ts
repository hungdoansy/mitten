import { ATTACHMENT_COLOR, MAX_TRUNCATION_LENGTH, EVENT_EMOJI } from "@/constants"
import {
  formatEvent,
  indefiniteArticle,
  noun,
  formatBodyForSlack,
  refLabel,
  truncateMarkdownContent,
} from "@/utils/formatters"
import { stripHtmlComments } from "@/utils/markdown"
import { escapeMrkdwn } from "@/utils/slack"

describe("indefiniteArticle", () => {
  // The OOO/BTR statuses this exists for, both spellings.
  it.each([
    ["pending", "a"],
    ["active", "an"],
    ["approved", "an"],
    ["rejected", "a"],
    ["cancelled", "a"],
    ["completed", "a"],
  ])("picks %s -> '%s'", (word, expected) => {
    expect(indefiniteArticle(word)).toBe(expected)
  })

  it("is case-insensitive on the first letter", () => {
    expect(indefiniteArticle("ACTIVE")).toBe("an")
    expect(indefiniteArticle("Pending")).toBe("a")
  })

  it("ignores leading whitespace", () => {
    expect(indefiniteArticle("  active")).toBe("an")
  })

  it("falls back to 'a' for an empty string", () => {
    expect(indefiniteArticle("")).toBe("a")
  })
})

describe("truncateMarkdownContent", () => {
  it("returns short content unchanged", () => {
    expect(truncateMarkdownContent("hello", 500)).toBe("hello")
  })

  it("returns empty string unchanged", () => {
    expect(truncateMarkdownContent("", 500)).toBe("")
  })

  it("truncates long content and appends an ellipsis", () => {
    const long = "a".repeat(600)
    const result = truncateMarkdownContent(long, 100)
    expect(result.endsWith("...")).toBe(true)
    expect(result.length).toBeLessThanOrEqual(103)
  })

  it("prefers a sentence break point over cutting mid-word", () => {
    const content = `${"word ".repeat(18)}. ${"x".repeat(50)}`
    const result = truncateMarkdownContent(content, 100)
    expect(result).toContain(".")
    expect(result.endsWith("...")).toBe(true)
  })

  it("closes an unclosed bold marker left by truncation", () => {
    const content = `${"x".repeat(80)}**bold text that runs past the limit${"y".repeat(80)}`
    const result = truncateMarkdownContent(content, 100)
    const boldCount = (result.match(/\*\*/g) || []).length
    expect(boldCount % 2).toBe(0)
  })
})

describe("formatBodyForSlack", () => {
  it("passes ordinary lines and blank lines through unquoted", () => {
    expect(formatBodyForSlack("line one\n\nline two")).toBe("line one\n\nline two")
  })

  it("turns the comment's own > line, escaped to &gt;, back into a Slack quote", () => {
    expect(formatBodyForSlack("hello\n\n&gt; quoted\n  &gt;tight")).toBe("hello\n\n> quoted\n> tight")
  })

  it("restores only the first marker of a nested quote, since Slack has one level", () => {
    expect(formatBodyForSlack("&gt; &gt; deep")).toBe("> &gt; deep")
  })

  it("leaves a &gt; that is not at the start of a line escaped", () => {
    expect(formatBodyForSlack("a &gt; b")).toBe("a &gt; b")
  })

  it("keeps code verbatim, including a > inside it", () => {
    const result = formatBodyForSlack("before\n```\n&gt; not a quote\n\nmore\n```\nafter")
    expect(result.split("\n")).toEqual(["before", "```", "&gt; not a quote", "", "more", "```", "after"])
  })

  it('moves a fence\'s language tag into the block as a "> ts" first line', () => {
    const result = formatBodyForSlack("intro\n```ts\nconst x = 1\n```\noutro")
    expect(result.split("\n")).toEqual(["intro", "```", "&gt; ts", "const x = 1", "```", "outro"])
  })

  it("labels a GitHub suggestion block", () => {
    const result = formatBodyForSlack("hello\n\n```suggestion\nconst y = 2\n```\n\n`hello`")
    expect(result.split("\n")).toEqual(["hello", "", "```", "&gt; suggestion", "const y = 2", "```", "", "`hello`"])
  })

  it("labels a GitLab suggestion block, whose fence carries a line range", () => {
    expect(formatBodyForSlack("```suggestion:-0+1\nfix\n```")).toBe("```\n&gt; suggestion\nfix\n```")
  })

  it("adds no label for a fence without an info string", () => {
    expect(formatBodyForSlack("```\nx\n```")).toBe("```\nx\n```")
  })

  it("drops blank lines at either end", () => {
    expect(formatBodyForSlack("\n  \na\n\nb\n\n")).toBe("a\n\nb")
  })

  it("keeps the first line's indentation when trimming leading blank lines", () => {
    expect(formatBodyForSlack("\n```\n  indented\n```")).toBe("```\n  indented\n```")
  })

  it("closes a code block that truncation cut open", () => {
    expect(formatBodyForSlack("see\n```\nconst x")).toBe("see\n```\nconst x\n```")
  })

  it("leaves a one-line ``` span as ordinary text", () => {
    expect(formatBodyForSlack("```npm i```\nafter")).toBe("```npm i```\nafter")
  })
})

describe("formatBodyForSlack: GitHub markdown", () => {
  // Bodies reach the converter escaped, as they do in production.
  const md = (body: string) => formatBodyForSlack(escapeMrkdwn(body))

  it("rewrites bold, italic and strikethrough in Slack's markers", () => {
    expect(md("**bold** __also__ *it* _it_ ~~gone~~ ***both***")).toBe("*bold* *also* _it_ _it_ ~gone~ *_both_*")
  })

  it("leaves stars and underscores inside words alone", () => {
    expect(md("snake_case and 2*3*4")).toBe("snake_case and 2*3*4")
  })

  it("keeps inline code verbatim", () => {
    expect(md("run `**x** [a](https://b)` now")).toBe("run `**x** [a](https://b)` now")
  })

  it("turns a markdown link into a Slack link", () => {
    expect(md("see [the docs](https://x.dev/a_b?c=1&d=2)")).toBe("see <https://x.dev/a_b?c=1&amp;d=2|the docs>")
  })

  it("links only web and mail addresses, so a link cannot become a broadcast", () => {
    expect(md("[hi](!channel) [rel](../README.md)")).toBe("hi rel")
  })

  it("links an image behind an emoji, and the <img> tag GitHub writes for a pasted one", () => {
    expect(md("![](https://i/a.png)")).toBe(`${EVENT_EMOJI.IMAGE} <https://i/a.png|image>`)
    expect(md('<img width="300" alt="screenshot" src="https://i/b.png">')).toBe(
      `${EVENT_EMOJI.IMAGE} <https://i/b.png|screenshot>`
    )
  })

  it("sends a badge to its link, named by its image", () => {
    expect(md("[![CI](https://img/badge.svg)](https://ci/run)")).toBe("<https://ci/run|CI>")
  })

  it("links an autolink and keeps an escaped broadcast escaped", () => {
    expect(md("<https://a.dev/x> <!channel>")).toBe("<https://a.dev/x> &lt;!channel&gt;")
  })

  it("makes a heading a bold line", () => {
    expect(md("## **Summary** ##")).toBe("*Summary*")
  })

  it("draws bullets, nested bullets and task boxes", () => {
    expect(md("- one\n  - two\n* three\n- [ ] todo\n- [x] done").split("\n")).toEqual([
      "• one",
      "    ◦ two",
      "• three",
      "☐ todo",
      "☑ done",
    ])
  })

  it("converts inside a quote, and names a GitHub alert", () => {
    expect(md("> [!WARNING]\n> **careful**\n> - item")).toBe("> *Warning*\n> *careful*\n> • item")
  })

  it("leaves an alert name it does not know as text, even one on Object's prototype", () => {
    expect(md("> [!constructor]")).toBe("> [!constructor]")
    expect(md("> [!toString]")).toBe("> [!toString]")
  })

  it("draws a rule", () => {
    expect(md("a\n\n---\n\nb")).toBe("a\n\n──────────\n\nb")
  })

  it("shows <details> as its summary, then its content", () => {
    expect(md("<details><summary>Logs</summary>\n\nall good\n</details>")).toBe("▸ *Logs*\n\nall good")
  })

  it("breaks a line at <br>", () => {
    expect(md("one<br>two")).toBe("one\ntwo")
  })

  it("keeps one blank line where markup-only lines leave several", () => {
    expect(md("a\n\n<p>\n\n</p>\n\nb")).toBe("a\n\nb")
  })

  it("lines a table up in a code block", () => {
    const table = "| Name | Value |\n|------|------:|\n| **a** | 1 & 2 |\n| `bb` | <x> |\nafter"
    expect(md(table).split("\n")).toEqual([
      "```",
      "Name | Value",
      "-----+------",
      "a    | 1 &amp; 2",
      "bb   | &lt;x&gt;",
      "```",
      "after",
    ])
  })

  it("leaves a line with a pipe but no rule under it as prose", () => {
    expect(md("a | b\nc")).toBe("a | b\nc")
  })
})

describe("formatBodyForSlack: tagging mentioned people", () => {
  const tags = new Map([
    ["alice", "<@UALICE>"],
    ["jane.doe", "<@UJANE>"],
    ["a_b", "<@UAB>"],
  ])
  const md = (body: string) => formatBodyForSlack(escapeMrkdwn(body), tags)

  it("swaps a linked @username for their Slack mention, in place and in any case", () => {
    expect(md("@Alice, please check")).toBe("<@UALICE>, please check")
  })

  it("leaves an unlinked name as plain text", () => {
    expect(md("@bob please check")).toBe("@bob please check")
  })

  it("tags inside lists, quotes, headings and emphasis", () => {
    expect(md("- ask @alice\n> @alice said\n## For @alice\n**@alice**")).toBe(
      "• ask <@UALICE>\n> <@UALICE> said\n*For <@UALICE>*\n*<@UALICE>*"
    )
  })

  it("never tags in code, inline code or link text", () => {
    expect(md("`@alice` [@alice](https://x.io)\n```\n@alice\n```")).toBe(
      "`@alice` <https://x.io|@alice>\n```\n@alice\n```"
    )
  })

  it("matches whole names only: not an email, a longer name, a team or a dotted name", () => {
    expect(md("me@alice.io @alicex @alice/team @alice.bob")).toBe("me@alice.io @alicex @alice/team @alice.bob")
  })

  it("prefers the longest name, and keeps an underscore name from turning italic", () => {
    expect(md("@jane.doe and @a_b.")).toBe("<@UJANE> and <@UAB>.")
  })
})

describe("stripHtmlComments", () => {
  it("drops comments, over several lines and unclosed at the end", () => {
    expect(stripHtmlComments("a<!-- x -->b\n<!--\nhow to test\n-->\nc <!-- cut")).toBe("ab\n\nc ")
  })

  it("keeps a comment inside fenced code", () => {
    const code = "```html\n<!-- keep -->\n```"
    expect(stripHtmlComments(code)).toBe(code)
  })

  it("keeps an unclosed fence to the end", () => {
    const code = "a<!-- x -->\n```\n<!-- keep -->"
    expect(stripHtmlComments(code)).toBe("a\n```\n<!-- keep -->")
  })

  // Regression: unclosed fences were quadratic; 80k characters took over a second.
  it("stays linear on many unclosed fences", () => {
    const body = "```a\n".repeat(50_000)
    const start = performance.now()
    stripHtmlComments(body)
    expect(performance.now() - start).toBeLessThan(200)
  })
})

const github = {
  kind: "github" as const,
  host: "github.com",
  repoPath: "acme/api",
  number: 42,
  url: "https://github.com/acme/api/pull/42",
}
const gitlab = {
  kind: "gitlab" as const,
  host: "gitlab.com",
  repoPath: "platform/backend/api",
  number: 7,
  url: "https://gitlab.com/platform/backend/api/-/merge_requests/7",
}
const octocat = { providerUserId: "1", username: "octocat" }
const linked = { actor: "<@U1>" }
const unlinked = { actor: "@octocat" }

describe("refLabel and noun", () => {
  it("writes each host's own shorthand", () => {
    expect(refLabel(github)).toBe("acme/api#42")
    expect(refLabel(gitlab)).toBe("platform/backend/api!7")
  })

  it("calls a GitHub change a PR and a GitLab one an MR", () => {
    expect(noun("github")).toBe("PR")
    expect(noun("gitlab")).toBe("MR")
  })
})

describe("formatEvent", () => {
  const asAlice = { actor: "<@U1>", sender: { username: "alice", iconUrl: "https://img/a.png" } }
  const commentOn = (ref: typeof github | typeof gitlab, body = "nice") =>
    ({ type: "commented", ref, actor: octocat, body, url: "https://c" }) as const
  const header = (msg: { blocks?: any[] }) => msg.blocks?.[0].text.text
  const viewLink = (msg: { attachments?: any[] }) =>
    msg.attachments?.[0].blocks.find((b: { type: string }) => b.type === "context").elements[0].text

  it("puts the commenter in a header above the comment's attachment", () => {
    const msg = formatEvent(commentOn(github), linked)
    expect(header(msg)).toBe(`${EVENT_EMOJI.COMMENTED} <@U1>`)
    expect(msg.text).toBe("octocat commented on acme/api#42")
    expect(msg.attachments?.[0].fallback).toBe("octocat commented on acme/api#42")
    expect(JSON.stringify(msg.attachments)).not.toContain("<@U1>")
  })

  it("names an unlinked commenter by plain username, with no link to a host profile", () => {
    const msg = formatEvent(commentOn(github), unlinked)
    expect(header(msg)).toBe(`${EVENT_EMOJI.COMMENTED} @octocat`)
    expect(JSON.stringify(msg)).not.toContain("github.com/octocat")
  })

  it("posts a linked commenter's comment as them, with no header and empty top-level text", () => {
    const msg = formatEvent(commentOn(github), asAlice)
    expect(msg.sender).toEqual(asAlice.sender)
    expect(msg.blocks).toBeUndefined()
    // Slack prints top-level text above an attachment when there are no blocks.
    expect(msg.text).toBe("")
    expect(msg.attachments?.[0].fallback).toBe("octocat commented on acme/api#42")
  })

  it("puts only the comment's own text and the View link in the gray attachment", () => {
    const msg = formatEvent(commentOn(github, "nit"), linked)
    expect(msg.attachments?.[0].color).toBe(ATTACHMENT_COLOR)
    expect(msg.attachments?.[0].blocks.map((b: { type: string }) => b.type)).toEqual(["section", "context"])
    expect(msg.attachments?.[0].blocks[0].text.text).toBe("nit")
  })

  it("links a comment with a bare View, without the file it is on", () => {
    const msg = formatEvent({ ...commentOn(github, "nit"), path: "src/a.ts" }, linked)
    expect(viewLink(msg)).toBe("<https://c|View>")
  })

  it("names the PR in the link when the thread tracks several", () => {
    expect(viewLink(formatEvent(commentOn(github), linked, { sharedThread: true }))).toBe(
      "<https://c|View acme/api#42>"
    )
    expect(viewLink(formatEvent(commentOn(gitlab), linked, { sharedThread: true }))).toBe(
      "<https://c|View platform/backend/api!7>"
    )
  })

  it("leaves out the body section when the comment has no text, since Slack rejects an empty one", () => {
    const msg = formatEvent(commentOn(github, "  "), linked)
    expect(msg.attachments?.[0].blocks.map((b: { type: string }) => b.type)).toEqual(["context"])
  })

  it("heads a review with its verdict and the reviewer, and builds the fallback", () => {
    const msg = formatEvent({ type: "reviewed", ref: github, actor: octocat, state: "approved" }, linked)
    expect(header(msg)).toBe(`${EVENT_EMOJI.APPROVED} <@U1> approved`)
    expect(msg.text).toBe("octocat approved acme/api#42")
  })

  it("drops the reviewer's name from the header when the review posts as them", () => {
    const msg = formatEvent({ type: "reviewed", ref: github, actor: octocat, state: "approved" }, asAlice)
    expect(header(msg)).toBe(`${EVENT_EMOJI.APPROVED} Approved`)
    expect(msg.sender).toEqual(asAlice.sender)
  })

  it("adds no attachment to a review with no text", () => {
    const msg = formatEvent({ type: "reviewed", ref: github, actor: octocat, state: "approved", body: "   " }, linked)
    expect(msg.attachments).toBeUndefined()
  })

  it("puts a review's text alone in a gray attachment, whatever the verdict", () => {
    const msg = formatEvent(
      { type: "reviewed", ref: github, actor: octocat, state: "approved", body: "line one" },
      linked
    )
    expect(msg.attachments?.[0].text).toBe("line one")
    expect(msg.attachments?.[0].color).toBe(ATTACHMENT_COLOR)
    expect(msg.attachments?.[0].fallback).toBe("octocat approved acme/api#42")
  })

  it("uses the changes-requested color and verdict", () => {
    const msg = formatEvent(
      { type: "reviewed", ref: github, actor: octocat, state: "changes_requested", body: "fix" },
      linked
    )
    expect(header(msg)).toBe(`${EVENT_EMOJI.CHANGES_REQUESTED} <@U1> requested changes`)
    expect(msg.attachments?.[0].color).toBe(ATTACHMENT_COLOR)
    expect(msg.text).toBe("octocat requested changes on acme/api#42")
  })

  it("uses the commented color and verdict for a commented review", () => {
    const msg = formatEvent({ type: "reviewed", ref: github, actor: octocat, state: "commented", body: "hm" }, linked)
    expect(header(msg)).toBe(`${EVENT_EMOJI.REVIEWED} <@U1> reviewed`)
    expect(msg.attachments?.[0].color).toBe(ATTACHMENT_COLOR)
  })

  it("reports a withdrawn GitLab approval", () => {
    const msg = formatEvent({ type: "reviewed", ref: gitlab, actor: octocat, state: "unapproved" }, linked)
    expect(header(msg)).toBe(`${EVENT_EMOJI.UNAPPROVED} <@U1> removed approval`)
    expect(msg.text).toBe("octocat removed approval from platform/backend/api!7")
  })

  it("never sets a sender on a push, which stays mitten's own post", () => {
    expect(formatEvent({ type: "pushed", ref: github, actor: octocat, headSha: "abc" }, asAlice).sender).toBeUndefined()
  })

  it("heads a merge, close or reopen with who did it, and keeps the summary as the notification text", () => {
    const merged = formatEvent({ type: "merged", ref: gitlab, actor: octocat }, linked)
    expect(header(merged)).toBe(`${EVENT_EMOJI.MERGED} <@U1> merged`)
    expect(merged.text).toBe("platform/backend/api!7 merged")
    expect(header(formatEvent({ type: "closed", ref: github, actor: octocat }, unlinked))).toBe(
      `${EVENT_EMOJI.CLOSED} @octocat closed`
    )
    expect(header(formatEvent({ type: "reopened", ref: github, actor: octocat }, unlinked))).toBe(
      `${EVENT_EMOJI.REOPENED} @octocat reopened`
    )
  })

  it("posts a linked user's merge as them, capitalized and unnamed", () => {
    const msg = formatEvent({ type: "merged", ref: github, actor: octocat }, asAlice)
    expect(header(msg)).toBe(`${EVENT_EMOJI.MERGED} Merged`)
    expect(msg.sender).toEqual(asAlice.sender)
  })

  it("names the PR, linked, in a thread that tracks several", () => {
    const msg = formatEvent({ type: "closed", ref: gitlab, actor: octocat }, unlinked, { sharedThread: true })
    expect(header(msg)).toBe(`${EVENT_EMOJI.CLOSED} @octocat closed <${gitlab.url}|platform/backend/api!7>`)
  })

  it("puts the pusher in a push", () => {
    const msg = formatEvent({ type: "pushed", ref: github, actor: octocat, headSha: "abc" }, linked)
    expect(msg.attachments?.[0].color).toBe(ATTACHMENT_COLOR)
    expect(msg.attachments?.[0].text).toBe("<@U1> pushed changes")
    expect(msg.attachments?.[0].fallback).toBe("octocat pushed changes to acme/api#42")
  })
})

describe("mrkdwn escaping of user-controlled bodies", () => {
  it("neutralizes a <!channel> broadcast in a comment body", () => {
    const msg = formatEvent(
      { type: "commented", ref: github, actor: octocat, body: "hey <!channel> look", url: "https://c" },
      linked
    )
    const rendered = JSON.stringify(msg.attachments)
    expect(rendered).toContain("&lt;!channel&gt;")
    expect(rendered).not.toContain("<!channel>")
  })

  it("neutralizes a <!channel> broadcast in a review body", () => {
    const msg = formatEvent(
      { type: "reviewed", ref: github, actor: octocat, state: "approved", body: "lgtm <!channel>" },
      linked
    )
    const text = msg.attachments?.[0].text as string
    expect(text).toContain("&lt;!channel&gt;")
    expect(text).not.toContain("<!channel>")
  })

  it("drops a PR template's comments before truncating, so they cannot use up the length", () => {
    const body = `<!-- ${"Describe your change. ".repeat(40)}-->\nthe real text`
    const msg = formatEvent({ type: "commented", ref: github, actor: octocat, body, url: "https://c" }, linked)
    expect(msg.attachments?.[0].blocks[0].text.text).toBe("the real text")
  })

  it("sends no body section for a comment that is only a template's comments", () => {
    const msg = formatEvent(
      { type: "commented", ref: github, actor: octocat, body: "<!-- fill me in -->", url: "https://c" },
      linked
    )
    expect(msg.attachments?.[0].blocks.map((b: { type: string }) => b.type)).toEqual(["context"])
  })

  it("truncates on visible characters, not escaped entities, so no entity is cut mid-encode", () => {
    // A body of exactly MAX_TRUNCATION_LENGTH visible '<' chars. Escaping counts each as 4
    // chars, so escaping-before-truncating would clip it (and could sever an `&lt;`). Escaping
    // after truncation leaves all visible chars intact and every entity fully formed.
    const body = "<".repeat(MAX_TRUNCATION_LENGTH)
    const msg = formatEvent({ type: "commented", ref: github, actor: octocat, body, url: "https://c" }, linked)
    const rendered = JSON.stringify(msg.attachments)
    expect(rendered).not.toContain("...")
    expect((rendered.match(/&lt;/g) || []).length).toBe(MAX_TRUNCATION_LENGTH)
  })
})
