import type { Logform } from "winston"

import { structuredFormat } from "@/utils/logger"

type Fields = Record<string, unknown>

/** Pushes an error-level record carrying `fields` through the format and returns what comes out. */
function format(fields: Fields = {}): Fields {
  const input = { level: "error", message: "something failed", ...fields } as Logform.TransformableInfo
  const output = structuredFormat().transform(input)
  if (output === false || output === true) throw new Error("the format filtered the record out")
  return output as Fields
}

const errorOf = (fields: Fields) => format(fields).error

describe("structuredFormat: status", () => {
  it.each(["error", "warn", "info", "debug"])("copies level %s into status", (level) => {
    expect(format({ level }).status).toBe(level)
  })

  it("adds status and nothing else to a record with no error", () => {
    expect(format({ level: "info", message: "hello", channelId: "C123" })).toEqual({
      level: "info",
      message: "hello",
      channelId: "C123",
      status: "info",
    })
  })
})

describe("structuredFormat: an Error instance", () => {
  it("becomes error.kind, error.message and error.stack", () => {
    const thrown = new Error("boom")
    expect(errorOf({ error: thrown })).toEqual({ kind: "Error", message: "boom", stack: thrown.stack })
  })

  it("reports a subclass by its own name", () => {
    class TimeoutError extends Error {
      override name = "TimeoutError"
    }
    expect(errorOf({ error: new TimeoutError("too slow") })).toMatchObject({ kind: "TimeoutError" })
  })

  it.each([
    ["a missing stack", "boom", { kind: "Error", message: "boom" }],
    ["an empty message and no stack", "", { kind: "Error" }],
  ])("leaves out the key for %s", (_case, text, expected) => {
    const thrown = new Error(text)
    thrown.stack = undefined
    const folded = errorOf({ error: thrown })
    expect(folded).toEqual(expected)
    expect(folded).not.toHaveProperty("stack")
  })

  it("wins over a hoisted stack and name on the same record", () => {
    const thrown = new Error("boom")
    expect(errorOf({ error: thrown, stack: "hoisted", name: "Hoisted" })).toEqual({
      kind: "Error",
      message: "boom",
      stack: thrown.stack,
    })
  })
})

describe("structuredFormat: a string error", () => {
  it.each([
    ["with a string stack", { stack: "Error: boom\n  at foo" }, { message: "boom", stack: "Error: boom\n  at foo" }],
    ["with no stack", {}, { message: "boom" }],
    ["with a non-string stack", { stack: { frames: [] } }, { message: "boom" }],
  ])("folds into error.message %s, and no top-level stack survives", (_case, extra, expected) => {
    const out = format({ error: "boom", ...extra })
    expect(out.error).toEqual(expected)
    expect(out).not.toHaveProperty("stack")
  })

  it("yields an empty error object for an empty string", () => {
    expect(errorOf({ error: "" })).toEqual({})
  })
})

describe("structuredFormat: a caller-built error object", () => {
  it("is passed through as the same object", () => {
    const shaped = { kind: "HttpError", message: "429", statusCode: 429 }
    const out = format({ error: shaped })
    expect(out.error).toBe(shaped)
    expect(shaped).toEqual({ kind: "HttpError", message: "429", statusCode: 429 })
  })

  it("is not replaced by a hoisted stack, even when empty", () => {
    const out = format({ error: {}, stack: "hoisted" })
    expect(out.error).toEqual({})
    expect(out.stack).toBe("hoisted")
  })
})

describe("structuredFormat: a stack winston hoisted from a positional Error", () => {
  const stack = "Error: boom\n  at foo"

  it.each([
    ["a string name becomes the kind", { name: "TypeError" }, { kind: "TypeError", stack }],
    ["no name leaves the kind out", {}, { stack }],
    ["a non-string name leaves the kind out", { name: 42 }, { stack }],
  ])("is rebuilt into error: %s", (_case, extra, expected) => {
    const out = format({ stack, ...extra })
    expect(out.error).toEqual(expected)
    expect(out).not.toHaveProperty("stack")
    expect(out).not.toHaveProperty("name")
  })

  it("never invents an error.message", () => {
    expect(errorOf({ stack: "Error: boom" })).not.toHaveProperty("message")
  })

  it("is used when error is null", () => {
    expect(errorOf({ error: null, stack: "Error: boom" })).toEqual({ stack: "Error: boom" })
  })
})

describe("structuredFormat: other error values with nothing hoisted", () => {
  it.each([
    ["null", null],
    ["undefined", undefined],
    ["a number", 42],
  ])("leaves %s as it was", (_case, value) => {
    expect(errorOf({ error: value })).toBe(value)
  })
})
