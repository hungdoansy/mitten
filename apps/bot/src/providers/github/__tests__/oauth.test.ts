import { createGithubOAuth } from "@/providers/github/oauth"

const oauth = createGithubOAuth({
  baseUrl: "https://github.com",
  apiUrl: "https://api.github.com",
  clientId: "cid",
  clientSecret: "csecret",
  appBaseUrl: "https://mitten.example.com",
})
const reply = (status: number, body: unknown = {}) => ({ ok: status < 300, status, json: async () => body })

describe("GitHub OAuth", () => {
  let fetchMock: jest.Mock

  beforeEach(() => {
    fetchMock = jest.fn()
    global.fetch = fetchMock as unknown as typeof fetch
  })

  it("builds the authorize URL with the GitHub callback and the state", () => {
    const url = new URL(oauth.authorizeUrl("nonce-1"))
    expect(`${url.origin}${url.pathname}`).toBe("https://github.com/login/oauth/authorize")
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: "cid",
      redirect_uri: "https://mitten.example.com/auth/github/callback",
      state: "nonce-1",
    })
  })

  it("exchanges the code, then reads the user from the API host", async () => {
    fetchMock
      .mockResolvedValueOnce(reply(200, { access_token: "gho_tok" }))
      .mockResolvedValueOnce(reply(200, { id: 7, login: "octocat", avatar_url: "https://a" }))

    await expect(oauth.exchange("code-1")).resolves.toEqual({
      providerUserId: "7",
      username: "octocat",
      accessToken: "gho_tok",
      avatarUrl: "https://a",
    })
    expect(fetchMock.mock.calls[0][0]).toBe("https://github.com/login/oauth/access_token")
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      client_id: "cid",
      client_secret: "csecret",
      code: "code-1",
    })
    expect(fetchMock.mock.calls[1][0]).toBe("https://api.github.com/user")
  })

  it("fails the exchange when GitHub returns an error instead of a token", async () => {
    // GitHub answers a bad code with 200 and an `error` body.
    fetchMock.mockResolvedValueOnce(reply(200, { error: "bad_verification_code" }))
    await expect(oauth.exchange("bad")).rejects.toThrow("bad_verification_code")
  })

  it("revokes the token at GitHub with the app's basic auth", async () => {
    fetchMock.mockResolvedValue(reply(204))
    await oauth.revoke("gho_secret")

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe("https://api.github.com/applications/cid/token")
    expect(init.method).toBe("DELETE")
    expect(init.headers.Authorization).toBe(`Basic ${Buffer.from("cid:csecret").toString("base64")}`)
    expect(JSON.parse(init.body)).toEqual({ access_token: "gho_secret" })
  })

  it("reports a rejected revocation", async () => {
    fetchMock.mockResolvedValue(reply(401))
    await expect(oauth.revoke("gho_secret")).rejects.toThrow("401")
  })
})
