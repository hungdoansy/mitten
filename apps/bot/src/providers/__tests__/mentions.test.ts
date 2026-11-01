import { githubMentions, gitlabMentions } from "@/providers/mentions"

describe("githubMentions", () => {
  it("finds every @username GitHub would notify, once each, in first-seen spelling", () => {
    expect(githubMentions("@alice can you look? cc @bob-smith, @Alice")).toEqual(["alice", "bob-smith"])
  })

  it("reads a mention inside punctuation, emphasis, lists and quotes", () => {
    expect(githubMentions("(@a1) **@b2** - @c3: > @d4.")).toEqual(["a1", "b2", "c3", "d4"])
  })

  it("skips emails, teams and names GitHub would not allow", () => {
    expect(githubMentions("mail me@example.com, ping @acme/reviewers, @-x, @bad--name, @a_b")).toEqual([])
  })

  it("skips anything in code, inline code or an HTML comment", () => {
    const body = "```\n@inblock\n```\n`@inline` <!-- @hidden --> @real"
    expect(githubMentions(body)).toEqual(["real"])
  })

  it("stops at twenty names", () => {
    const many = Array.from({ length: 30 }, (_, i) => `@user${i}`).join(" ")
    expect(githubMentions(many)).toHaveLength(20)
  })
})

describe("gitlabMentions", () => {
  it("allows the dots and underscores GitLab usernames may hold", () => {
    expect(gitlabMentions("@jane.doe and @john_smith")).toEqual(["jane.doe", "john_smith"])
  })

  it("leaves a sentence's full stop off the name", () => {
    expect(gitlabMentions("thanks @alice.")).toEqual(["alice"])
  })

  it("skips a group path and an email", () => {
    expect(gitlabMentions("@group/sub and a@b.io")).toEqual([])
  })
})
