import { eventKey, joinedKey, reactionKey, trackedKey, untrackedKey } from "@/services/outbox/keys"
import { trackingIdFromMessageKey } from "@/services/deliveries"

describe("outbox keys", () => {
  it("keeps the event key format the timeline reads its tracking id back from", () => {
    const key = eventKey("github", "d-1", "C1", 42)
    expect(key).toBe("github:d-1:C1:42")
    expect(trackingIdFromMessageKey(key)).toBe(42)
  })

  it("gives a join notice and a reaction their own marks, apart from the event's", () => {
    const key = eventKey("gitlab", "d-1", "C1", 7)
    expect(new Set([key, joinedKey(key), reactionKey(key)]).size).toBe(3)
  })

  it("names the same tracked set the same however its refs are ordered", () => {
    expect(trackedKey("C1", "1.1", ["a", "b"], 5)).toBe(trackedKey("C1", "1.1", ["b", "a"], 5))
    expect(untrackedKey("C1", "1.1", [2, 1], 5)).toBe(untrackedKey("C1", "1.1", [1, 2], 5))
  })

  it("makes a later re-track or re-untrack of the same PRs a new post, not one already marked", () => {
    expect(trackedKey("C1", "1.1", ["a"], 5)).not.toBe(trackedKey("C1", "1.1", ["a"], 6))
    expect(untrackedKey("C1", "1.1", [1], 5)).not.toBe(untrackedKey("C1", "1.1", [1], 6))
  })

  it("keeps an untrack of 500 trackings to a short key", () => {
    const ids = Array.from({ length: 500 }, (_, i) => i + 1)
    expect(untrackedKey("C1", "1.1", ids, 5).length).toBeLessThan(80)
  })
})
