import { originFromHeaders, publicOrigin } from "../origin"

const request = (headers: Record<string, string>, url = "http://localhost:7061/api/auth/slack/start") =>
  new Request(url, { headers })

describe("publicOrigin", () => {
  it("uses the Host header over Next's listening host", () => {
    expect(publicOrigin(request({ host: "abc.ngrok-free.app", "x-forwarded-proto": "https" }))).toBe(
      "https://abc.ngrok-free.app"
    )
  })

  it("prefers X-Forwarded-Host, taking the first of a proxy chain", () => {
    expect(
      publicOrigin(
        request({
          host: "console:7061",
          "x-forwarded-host": "console.example.com, internal-lb",
          "x-forwarded-proto": "https, http",
        })
      )
    ).toBe("https://console.example.com")
  })

  it("falls back to the request URL with no forwarding headers", () => {
    expect(publicOrigin(request({ host: "localhost:7061" }))).toBe("http://localhost:7061")
    expect(publicOrigin(request({}))).toBe("http://localhost:7061")
  })
})

describe("originFromHeaders", () => {
  it("reads a server component's headers the same way", () => {
    const headers = new Headers({
      host: "console:7061",
      "x-forwarded-host": "admin.example.com",
      "x-forwarded-proto": "https",
    })
    expect(originFromHeaders(headers)).toBe("https://admin.example.com")
  })
})
