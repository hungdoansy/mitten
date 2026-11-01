import { escapeHtml, renderOAuthResultPage } from "@/utils/oauth-result-page"

describe("escapeHtml", () => {
  it("encodes every character that can open a tag or close an attribute", () => {
    expect(escapeHtml(`<b class="x" id='y'>Tom & Jerry</b>`)).toBe(
      "&lt;b class=&quot;x&quot; id=&#39;y&#39;&gt;Tom &amp; Jerry&lt;/b&gt;"
    )
  })

  it("encodes an existing entity rather than passing it through", () => {
    expect(escapeHtml("&quot;")).toBe("&amp;quot;")
  })

  it.each(["Please try again from Slack.", ""])("returns %p unchanged", (text) => {
    expect(escapeHtml(text)).toBe(text)
  })
})

describe("renderOAuthResultPage", () => {
  const page = (overrides: Partial<Parameters<typeof renderOAuthResultPage>[0]> = {}) =>
    renderOAuthResultPage({ title: "t", ok: true, heading: "h", lines: [], ...overrides })

  it("escapes provider error text quoted in a body line", () => {
    const html = page({ ok: false, lines: [`Error: <img src=x onerror="alert(1)">`] })

    expect(html).not.toContain("<img")
    expect(html).toContain("<p>Error: &lt;img src=x onerror=&quot;alert(1)&quot;&gt;</p>")
  })

  it("escapes the tab title and the heading", () => {
    const html = page({ title: "<script>1</script>", heading: "<script>2</script>" })

    expect(html).not.toContain("<script>")
    expect(html).toContain("<title>&lt;script&gt;1&lt;/script&gt;</title>")
    expect(html).toContain("&lt;script&gt;2&lt;/script&gt;</h1>")
  })

  it.each([
    [true, "success"],
    [false, "error"],
  ])("marks the heading for ok=%p with the %s class", (ok, className) => {
    expect(page({ ok, heading: "Done" })).toContain(`<h1 class="${className}">Done</h1>`)
  })

  it("renders each line as its own paragraph, keeping their order", () => {
    const paragraphs = page({ lines: ["one", "two", "three"] }).match(/<p>[^<]*<\/p>/g)

    expect(paragraphs).toEqual(["<p>one</p>", "<p>two</p>", "<p>three</p>"])
  })

  it("renders no paragraph when there are no lines", () => {
    expect(page()).not.toContain("<p>")
  })
})
