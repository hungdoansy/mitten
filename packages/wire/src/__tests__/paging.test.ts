import { DEFAULT_PAGE_SIZE, MAX_PAGE, pageWindow, parsePage, parsePageSize } from "@/paging"

describe("parsePageSize", () => {
  it("defaults to 10 rows", () => {
    expect(DEFAULT_PAGE_SIZE).toBe(10)
    expect(parsePageSize(undefined)).toBe(10)
  })

  it("accepts only the offered sizes, so ?size= cannot ask for a huge page", () => {
    expect(parsePageSize("25")).toBe(25)
    expect(parsePageSize("100")).toBe(100)
    expect(parsePageSize("1000")).toBe(10)
    expect(parsePageSize("abc")).toBe(10)
    expect(parsePageSize(["25"])).toBe(10)
  })
})

describe("pageWindow", () => {
  it("shows every page of a short list", () => {
    expect(pageWindow(1, 1)).toEqual([1])
    expect(pageWindow(2, 5)).toEqual([1, 2, 3, 4, 5])
  })

  it("keeps the first, the last and the neighbors of the current page, with gaps between", () => {
    expect(pageWindow(10, 20)).toEqual([1, "gap", 9, 10, 11, "gap", 20])
  })

  it("never hides a single page behind a gap", () => {
    expect(pageWindow(4, 20)).toEqual([1, 2, 3, 4, 5, "gap", 20])
    expect(pageWindow(17, 20)).toEqual([1, "gap", 16, 17, 18, 19, 20])
  })

  it("handles the ends", () => {
    expect(pageWindow(1, 20)).toEqual([1, 2, "gap", 20])
    expect(pageWindow(20, 20)).toEqual([1, "gap", 19, 20])
  })
})

describe("parsePage", () => {
  it("parses a positive page", () => {
    expect(parsePage("3")).toBe(3)
  })

  it.each([["10001"], ["99999999999999999999"]])("caps %p at MAX_PAGE", (raw) => {
    expect(parsePage(raw)).toBe(MAX_PAGE)
  })

  it.each([["0"], ["-2"], ["abc"], [""], [undefined], [["1", "2"] as string[]]])(
    "falls back to page 1 for %p",
    (raw) => {
      expect(parsePage(raw as string | string[] | undefined)).toBe(1)
    }
  )
})
