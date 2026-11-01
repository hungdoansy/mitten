import { createGitlabOAuth } from "@/providers/gitlab/oauth"

const oauth = createGitlabOAuth({
  baseUrl: "https://gitlab.acme.io",
  clientId: "cid",
  clientSecret: "csecret",
  appBaseUrl: "https://mitten.example.com",
})
const reply = (status: number, body: unknown = {}) => ({ ok: status < 300, status, json: async () => body })

describe("GitLab OAuth", () => {
  let fetchMock: jest.Mock

  beforeEach(() => {
    fetchMock = jest.fn()
    global.fetch = fetchMock as unknown as typeof fetch
  })

  it("builds the authorize URL with the callback, the state and read_user", () => {
    const url = new URL(oauth.authorizeUrl("nonce-1"))
    expect(`${url.origin}${url.pathname}`).toBe("https://gitlab.acme.io/oauth/authorize")
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: "cid",
      redirect_uri: "https://mitten.example.com/auth/gitlab/callback",
      response_type: "code",
      state: "nonce-1",
      scope: "read_user",
    })
  })

  it("exchanges the code, then reads the user with the new token", async () => {
    fetchMock
      .mockResolvedValueOnce(reply(200, { access_token: "tok" }))
      .mockResolvedValueOnce(reply(200, { id: 42, username: "bea", avatar_url: "https://a" }))

    await expect(oauth.exchange("code-1")).resolves.toEqual({
      providerUserId: "42",
      username: "bea",
      accessToken: "tok",
      avatarUrl: "https://a",
    })
    const [tokenUrl, tokenInit] = fetchMock.mock.calls[0]
    expect(tokenUrl).toBe("https://gitlab.acme.io/oauth/token")
    expect(Object.fromEntries(new URLSearchParams(tokenInit.body))).toEqual(
      expect.objectContaining({ code: "code-1", grant_type: "authorization_code", client_secret: "csecret" })
    )
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe("Bearer tok")
  })

  it("fails the exchange when GitLab returns no token", async () => {
    fetchMock.mockResolvedValueOnce(reply(400, { error: "invalid_grant" }))
    await expect(oauth.exchange("bad")).rejects.toThrow("invalid_grant")
  })

  it("revokes the token", async () => {
    fetchMock.mockResolvedValue(reply(200))
    await oauth.revoke("tok")
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe("https://gitlab.acme.io/oauth/revoke")
    expect(Object.fromEntries(new URLSearchParams(init.body))).toEqual(expect.objectContaining({ token: "tok" }))
  })

  it("reports a failed revocation", async () => {
    fetchMock.mockResolvedValue(reply(401))
    await expect(oauth.revoke("tok")).rejects.toThrow("401")
  })
})
