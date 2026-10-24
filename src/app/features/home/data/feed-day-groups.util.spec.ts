import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { klDateKey } from "../../../core/time/kl-date";
import { mytInstant, naiveMyt, SPEC_ZONES } from "../../../../testing/naive-myt";
import { groupFeedLinksByDay } from "./feed-day-groups.util";
import { FeedLink } from "./home-feed-items";

function makeLink(id: string, occurredAt: string): FeedLink {
  return {
    id,
    url: `https://example.com/${id}`,
    normalizedUrl: `https://example.com/${id}`,
    title: `Link ${id}`,
    created: "2026-09-30T23:50:00",
    // Day grouping keys on the DISPLAYED instant (occurredAt ?? created); this fixture sets
    // `created` to a deliberately DISAGREEING value so any case that regresses to created-keying
    // fails loudly instead of passing by coincidence. Overrides below set both explicitly.
    occurredAt,
    parentId: null,
    isThreadRoot: true,
    sublinkCount: 0,
    sublinks: [],
    status: "LIVE",
    completed: false,
    isAutomated: false,
    voteScore: 0,
    userVote: 0,
    voteBreakdown: { upvotes: 0, downvotes: 0 },
    lines: [],
    user: null,
    // The three EDIT ROUND-TRIP relations `FEED_QUERY` selects at every level. This util never
    // reads them; they are here so the fixture stays a row the backend can actually return.
    vehicles: [],
    stations: [],
    categories: [],
  };
}

/** One link that did NOT select `occurredAt` — the `occurredAt ?? created` fallback.
 *
 *  `FeedLink.occurredAt` is a REQUIRED `string` (the backend column is NOT NULL), so "a host that
 *  never selected it" is only expressible as a fixture through a cast. The cast is the point of
 *  the case: it pins the runtime shape a partially-selecting host hands the util, which must still
 *  bucket by `created` instead of producing an `Invalid Date` group. */
function withoutOccurredAt(link: FeedLink): FeedLink {
  return { ...link, occurredAt: undefined } as unknown as FeedLink;
}

// The timestamps are naive Asia/Kuala_Lumpur wall times, as the backend sends them, and "today" is
// the Kuala Lumpur day key the caller passes, so no case below depends on the clock or the zone.
const TODAY = "2026-09-30";

describe("groupFeedLinksByDay", () => {
  it("returns no groups for an empty list", () => {
    expect(groupFeedLinksByDay([], TODAY)).toEqual([]);
  });

  it("labels the current day Today and the day before Yesterday", () => {
    const groups = groupFeedLinksByDay(
      [makeLink("a", "2026-09-30T09:00:00"), makeLink("b", "2026-09-29T22:00:00")],
      TODAY,
    );

    expect(groups.map((g) => g.key)).toEqual(["2026-09-30", "2026-09-29"]);
    expect(groups.map((g) => g.label)).toEqual(["Today", "Yesterday"]);
  });

  it("formats older days as 'EEE, d MMM'", () => {
    const groups = groupFeedLinksByDay([makeLink("a", "2026-09-25T09:00:00")], TODAY);

    expect(groups[0].label).toBe("Fri, 25 Sep");
  });

  it("merges non-adjacent same-day links into one group, preserving first-encounter order", () => {
    const groups = groupFeedLinksByDay(
      [
        makeLink("a", "2026-09-30T09:00:00"),
        makeLink("b", "2026-09-29T09:00:00"),
        makeLink("c", "2026-09-30T08:00:00"),
      ],
      TODAY,
    );

    expect(groups.map((g) => g.key)).toEqual(["2026-09-30", "2026-09-29"]);
    expect(groups[0].links.map((l) => l.id)).toEqual(["a", "c"]);
    expect(groups[1].links.map((l) => l.id)).toEqual(["b"]);
  });

  it("is deterministic for a pinned today", () => {
    const links = [makeLink("a", "2026-09-30T09:00:00")];
    expect(groupFeedLinksByDay(links, TODAY)).toEqual(groupFeedLinksByDay(links, TODAY));
    expect(groupFeedLinksByDay(links, TODAY)[0].label).toBe("Today");
  });

  it("buckets by occurredAt even when created disagrees and says another day", () => {
    // Every fixture's `created` is 2026-09-30T23:50 (see makeLink), so a regression to
    // created-keying collapses all three links into one "Today" group and fails these keys.
    const groups = groupFeedLinksByDay(
      [
        makeLink("a", "2026-09-29T09:00:00"), // yesterday's disruption, reported this morning
        makeLink("b", "2026-09-30T08:00:00"),
        makeLink("c", "2026-09-25T20:00:00"),
      ],
      TODAY,
    );

    expect(groups.map((g) => g.key)).toEqual(["2026-09-29", "2026-09-30", "2026-09-25"]);
    expect(groups.map((g) => g.label)).toEqual(["Yesterday", "Today", "Fri, 25 Sep"]);
  });

  it("keeps the label tied to the occurredAt day, not the created day", () => {
    // One link, two `created` values, one `occurredAt`: neither the key nor the label may move.
    const early = groupFeedLinksByDay([makeLink("a", "2026-09-29T09:00:00")], TODAY)[0];
    const late = groupFeedLinksByDay(
      [{ ...makeLink("a", "2026-09-29T09:00:00"), created: "2026-09-30T23:50:00" }],
      TODAY,
    )[0];

    expect(early.key).toBe("2026-09-29");
    expect(late).toEqual(early);
  });

  it("falls back to created when a link carries no occurredAt", () => {
    const groups = groupFeedLinksByDay(
      [
        withoutOccurredAt({
          ...makeLink("a", "2026-09-30T09:00:00"),
          created: "2026-09-30T09:00:00",
        }),
        withoutOccurredAt({
          ...makeLink("b", "2026-09-30T09:00:00"),
          created: "2026-09-28T09:00:00",
        }),
      ],
      TODAY,
    );

    expect(groups.map((g) => g.key)).toEqual(["2026-09-30", "2026-09-28"]);
    expect(groups[0].label).toBe("Today");
  });

  it("merges a fallback link into a present one when both say the same day", () => {
    // A mixed page (documents migrating one query at a time) must still collapse into one group,
    // which only holds if the fallback and the primary key resolve to the same calendar day.
    const groups = groupFeedLinksByDay(
      [
        makeLink("a", "2026-09-30T07:00:00"),
        withoutOccurredAt({
          ...makeLink("b", "2026-09-30T07:00:00"),
          created: "2026-09-30T08:00:00",
        }),
      ],
      TODAY,
    );

    expect(groups).toHaveLength(1);
    expect(groups[0].links.map((l) => l.id)).toEqual(["a", "b"]);
  });
});

describe.each(SPEC_ZONES)(
  "groupFeedLinksByDay on the real clock across 00:00-08:00 Kuala Lumpur, in %s",
  (tz) => {
    beforeEach(() => {
      vi.stubEnv("TZ", tz);
      vi.useFakeTimers({ toFake: ["Date"] });
      // 01:30 MYT on Saturday 24 October, which is still Friday 23 October (17:30) in UTC.
      vi.setSystemTime(mytInstant("2026-10-24", "01:30:00"));
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllEnvs();
    });

    // The API's own shapes: Friday evening with microseconds, Thursday, and the Tuesday before.
    const links = [
      makeLink("fri", naiveMyt("2026-10-23", "22:15:00", 833490)),
      makeLink("thu", naiveMyt("2026-10-22", "09:00:00")),
      makeLink("tue", naiveMyt("2026-10-20", "09:00:00")),
    ];
    const labelsOf = (groups: ReturnType<typeof groupFeedLinksByDay>) =>
      groups.map((group) => group.label);

    it("runs in the zone it names", () => {
      // Guards the matrix itself: a stubbed TZ that never reached Date would test one zone twice.
      expect(new Date(Date.UTC(2026, 9, 1)).getTimezoneOffset()).toBe(tz === "UTC" ? 0 : -480);
    });

    it("labels the Kuala Lumpur day before as Yesterday, not Today (F377)", () => {
      // The UTC date still says the 23rd, which would make Friday "Today" and move every label up.
      expect(klDateKey()).toBe("2026-10-24");
      expect(new Date().toISOString().slice(0, 10)).toBe("2026-10-23");

      const groups = groupFeedLinksByDay(links);

      expect(groups.map((group) => group.key)).toEqual(["2026-10-23", "2026-10-22", "2026-10-20"]);
      expect(labelsOf(groups)).toEqual(["Yesterday", "Thu, 22 Oct", "Tue, 20 Oct"]);
    });

    it("turns Today over at 00:00 Kuala Lumpur, not at 08:00 (F377)", () => {
      vi.setSystemTime(mytInstant("2026-10-23", "23:59:59"));
      expect(labelsOf(groupFeedLinksByDay(links))).toEqual(["Today", "Yesterday", "Tue, 20 Oct"]);

      vi.setSystemTime(mytInstant("2026-10-24", "00:00:00"));
      expect(labelsOf(groupFeedLinksByDay(links))).toEqual([
        "Yesterday",
        "Thu, 22 Oct",
        "Tue, 20 Oct",
      ]);
    });

    it("measures from the Kuala Lumpur day it is handed, not from the clock", () => {
      expect(labelsOf(groupFeedLinksByDay(links, "2026-10-23"))).toEqual([
        "Today",
        "Yesterday",
        "Tue, 20 Oct",
      ]);
    });

    it("keys a time that carries an offset by its Kuala Lumpur day", () => {
      // 17:00 UTC on the 23rd is 01:00 MYT on the 24th.
      const [group] = groupFeedLinksByDay([makeLink("z", "2026-10-23T17:00:00Z")]);

      expect([group.key, group.label]).toEqual(["2026-10-24", "Today"]);
    });
  },
);
