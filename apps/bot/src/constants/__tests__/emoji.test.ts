import { readdirSync } from "node:fs"
import path from "node:path"

import { EMOJI } from "@/constants"

// A workspace uploads the custom emoji from `assets/emoji/`, named after the file. Renaming one side
// alone would leave mitten reacting with, or listening for, an emoji no workspace has.

const ASSETS = path.resolve(__dirname, "../../../../../assets/emoji")
/** Slack's own emoji: nothing to upload. */
const BUILT_IN = new Set<string>([EMOJI.CLOSED])

describe("EMOJI", () => {
  const uploaded = readdirSync(ASSETS)
    .filter((file) => file.endsWith(".png"))
    .map((file) => path.basename(file, ".png"))
    .sort()

  it("has an image in assets/emoji for every custom emoji, and no image it does not use", () => {
    const custom = Object.values(EMOJI)
      .filter((name) => !BUILT_IN.has(name))
      .sort()
    expect(uploaded).toEqual(custom)
  })
})
