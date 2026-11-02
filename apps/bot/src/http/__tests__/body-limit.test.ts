import type express from "express"

import { requireBodyUnder } from "@/http/body-limit"

function run(method: string, headers: Record<string, string>) {
  const res = { status: jest.fn(), end: jest.fn() }
  res.status.mockReturnValue(res)
  const next = jest.fn()
  requireBodyUnder(100)({ method, headers } as unknown as express.Request, res as unknown as express.Response, next)
  return { status: res.status.mock.calls[0]?.[0], next: next.mock.calls.length > 0 }
}

describe("requireBodyUnder", () => {
  it("lets a declared body within the limit through", () => {
    expect(run("POST", { "content-length": "100" })).toEqual({ status: undefined, next: true })
  })

  it("turns away a larger body before anything reads it", () => {
    expect(run("POST", { "content-length": "101" })).toEqual({ status: 413, next: false })
    expect(run("POST", { "content-length": "1e9" })).toEqual({ status: 413, next: false })
  })

  it("turns away a body with no declared length, which nothing would bound", () => {
    expect(run("POST", { "transfer-encoding": "chunked" })).toEqual({ status: 411, next: false })
  })

  it("leaves bodiless requests alone", () => {
    expect(run("GET", {})).toEqual({ status: undefined, next: true })
  })
})
