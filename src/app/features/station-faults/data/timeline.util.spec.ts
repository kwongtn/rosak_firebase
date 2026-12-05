import { describe, expect, it } from "vitest";

import {
  faultAsset,
  noteEntry,
  phase,
  timelineIssue,
  unitPageStatus,
} from "../../../../testing/fault-fixtures";
import { mytInstant } from "../../../../testing/naive-myt";
import type {
  IssueResolution,
  IssueState,
  TimelineIssue,
  UnitPageStatus,
  UnitStatusCode,
} from "./fault.queries";
import {
  beyondFirstPage,
  closedHow,
  durationText,
  earlierIssueLine,
  earlierIssues,
  headline,
  noteClaimText,
  olderEntriesHidden,
  outOfUseMs,
  phaseCountsText,
  phaseLabels,
  phaseTimeText,
  reportCountLine,
  timelineRows,
  topIssue,
} from "./timeline.util";

/** Fri 4 Dec 2026 12:10 in Kuala Lumpur: the moment of product spec 9.2's unit page mock-up. */
const NOW = mytInstant("2026-12-04", "12:10:00").getTime();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const RULES = { quietCloseHours: 72 };

/** The mock-up's issue, closed by riders on Thu 3 Dec at 20:00. */
const closedIssue = (over: Partial<TimelineIssue> = {}): TimelineIssue =>
  timelineIssue({
    state: "RESOLVED",
    resolution: "RIDERS",
    firstWorkingAt: "2026-12-03T10:10:00",
    closedAt: "2026-12-03T20:00:00",
    phases: [
      phase("REPORTED", "2026-12-02T08:10:00", "2026-12-02T08:50:00", 1, 0),
      phase("CONFIRMED", "2026-12-02T08:50:00", "2026-12-03T10:10:00", 4, 0),
      phase("FIX_REPORTED", "2026-12-03T10:10:00", "2026-12-03T20:00:00", 0, 2),
    ],
    ...over,
  });

describe("durationText: durations written out, never rounded up", () => {
  it.each<[number, string]>([
    [0, "less than a minute"],
    [59_999, "less than a minute"],
    [-5 * MIN, "less than a minute"],
    [Number.NaN, "less than a minute"],
    [MIN, "1 minute"],
    [40 * MIN + 59_000, "40 minutes"],
    [HOUR, "1 hour"],
    [HOUR + MIN, "1 hour 1 minute"],
    [5 * HOUR + 20 * MIN, "5 hours 20 minutes"],
    [18 * HOUR, "18 hours"],
    [DAY, "1 day"],
    [DAY + 5 * MIN, "1 day"],
    [33 * HOUR, "1 day 9 hours"],
    [2 * DAY + 4 * HOUR + 59 * MIN, "2 days 4 hours"],
    [12 * DAY + HOUR, "12 days 1 hour"],
  ])("%d ms reads %s", (ms, text) => {
    expect(durationText(ms)).toBe(text);
  });
});

describe("phaseLabels: phases named in words", () => {
  it.each<[IssueState[], string[]]>([
    [["REPORTED"], ["Reported"]],
    [["CONFIRMED"], ["Confirmed"]],
    [
      ["REPORTED", "CONFIRMED", "FIX_REPORTED", "CONFIRMED"],
      ["Reported", "Confirmed", "May still be broken", "Confirmed again"],
    ],
    [
      ["REPORTED", "FIX_REPORTED", "REPORTED"],
      ["Reported", "May still be broken", "Reported again"],
    ],
    [
      ["CONFIRMED", "FIX_REPORTED", "CONFIRMED", "FIX_REPORTED", "CONFIRMED"],
      [
        "Confirmed",
        "May still be broken",
        "Confirmed again",
        "May still be broken",
        "Confirmed again",
      ],
    ],
  ])("%j", (states, labels) => {
    expect(phaseLabels(states)).toEqual(labels);
  });
});

describe("phaseCountsText: how many said broken or working", () => {
  it.each<[number, number, string | null]>([
    [1, 0, "1 said broken"],
    [3, 0, "3 said broken"],
    [0, 1, "1 said it works"],
    [3, 2, "3 said broken · 2 said it works"],
    [0, 0, null],
  ])("%d broken, %d works", (broken, works, text) => {
    expect(phaseCountsText(phase("CONFIRMED", "2026-12-02T08:10:00", null, broken, works))).toBe(
      text,
    );
  });
});

describe("phaseTimeText: the first phase in full, later ones by weekday within its week", () => {
  const FIRST = "2026-12-02T08:10:00";
  it.each<[string, string, string]>([
    ["the first phase", FIRST, "Wed 2 Dec 08:10"],
    ["the same day", "2026-12-02T08:50:00", "Wed 08:50"],
    ["the next day", "2026-12-03T17:50:00.5", "Thu 17:50"],
    ["six days on", "2026-12-08T09:00:00", "Tue 09:00"],
    [
      "a week on, when a weekday alone would be ambiguous",
      "2026-12-09T08:10:00",
      "Wed 9 Dec 08:10",
    ],
    ["an unreadable time", "yesterday", ""],
  ])("%s", (_label, value, text) => {
    expect(phaseTimeText(value, FIRST, NOW)).toBe(text);
  });

  it("names the year of an issue from another year", () => {
    expect(phaseTimeText("2025-11-03T10:00:00", "2025-11-03T10:00:00", NOW)).toBe(
      "Mon 3 Nov 2025 10:00",
    );
  });

  it("reads the Kuala Lumpur clock, not UTC's: 01:00 KL on Thursday is Wednesday in UTC", () => {
    expect(phaseTimeText("2026-12-03T01:00:00", "2026-12-03T01:00:00", NOW)).toBe(
      "Thu 3 Dec 01:00",
    );
    expect(phaseTimeText("2026-12-03T01:00:00", "2026-12-02T23:30:00", NOW)).toBe("Thu 01:00");
  });
});

describe("timelineRows: What happened", () => {
  it("lists the mock-up's phases in order, the current one 'so far'", () => {
    expect(timelineRows(timelineIssue(), NOW, RULES)).toEqual([
      {
        title: "Reported · Wed 2 Dec 08:10",
        detail: "40 minutes · 1 said broken",
        current: false,
        closed: false,
        checked: false,
        notes: [],
      },
      {
        title: "Confirmed · Wed 08:50",
        detail: "1 day 9 hours · 3 said broken",
        current: false,
        closed: false,
        checked: false,
        notes: [],
      },
      {
        title: "May still be broken · Thu 17:50",
        detail: "20 minutes · 1 said it works",
        current: false,
        closed: false,
        checked: false,
        notes: [],
      },
      {
        title: "Confirmed again · Thu 18:10",
        detail: "18 hours so far · 1 said broken",
        current: true,
        closed: false,
        checked: false,
        notes: [],
      },
    ]);
  });

  it("ends a closed issue with a Closed line that says when and how, with no duration", () => {
    const rows = timelineRows(closedIssue(), NOW, RULES);
    expect(rows.map((row) => row.title)).toEqual([
      "Reported · Wed 2 Dec 08:10",
      "Confirmed · Wed 08:50",
      "May still be broken · Thu 10:10",
      "Closed · Thu 20:00",
    ]);
    expect(rows[2].detail).toBe("9 hours 50 minutes · 2 said it works");
    expect(rows[3]).toEqual({
      title: "Closed · Thu 20:00",
      detail: "Riders said it works",
      current: false,
      closed: true,
      checked: false,
      notes: [],
    });
    expect(rows.some((row) => row.current)).toBe(false);
  });

  it("ends a closed issue's unfinished phase at the close, never 'so far'", () => {
    const issue = closedIssue({
      phases: [phase("REPORTED", "2026-12-02T08:10:00", null, 1, 0)],
      resolution: "REPORTER",
      closedAt: "2026-12-02T09:10:00",
    });
    expect(timelineRows(issue, NOW, RULES)[0].detail).toBe("1 hour · 1 said broken");
  });

  it("draws only open states, whatever else arrives", () => {
    const issue = closedIssue({
      phases: [
        phase("REPORTED", "2026-12-02T08:10:00", "2026-12-02T09:10:00", 1, 0),
        phase("RESOLVED", "2026-12-02T09:10:00", null, 0, 1),
      ],
      closedAt: "2026-12-02T09:10:00",
    });
    expect(timelineRows(issue, NOW, RULES).map((row) => row.title)).toEqual([
      "Reported · Wed 2 Dec 08:10",
      "Closed · Wed 09:10",
    ]);
  });

  it.each<[IssueResolution | null, boolean]>([
    ["STAFF", true],
    ["REPORTER", false],
    ["RIDERS", false],
    ["ONE_RIDER", false],
    ["NO_OBJECTION", false],
    ["EXPIRED", false],
    ["INVALID", false],
    ["DUPLICATE", false],
    ["WITHDRAWN", false],
    [null, false],
  ])(
    "marks the Closed line checked (green) only for a moderator's close: %s",
    (resolution, checked) => {
      const rows = timelineRows(closedIssue({ resolution }), NOW, RULES);
      expect(rows.at(-1)?.checked).toBe(checked);
      expect(rows.slice(0, -1).every((row) => !row.checked)).toBe(true);
    },
  );

  it("writes the time a phase has lasted from the minute tick it is given", () => {
    const later = NOW + 2 * HOUR;
    expect(timelineRows(timelineIssue(), later, RULES)[3].detail).toBe(
      "20 hours so far · 1 said broken",
    );
  });
});

describe("timelineRows: riders' notes sit under the phase of their claim", () => {
  const ids = (rows: ReturnType<typeof timelineRows>) =>
    rows.map((row) => row.notes.map((entry) => entry.id));
  const at = (id: string, when: string, over = {}) => noteEntry({ id, at: when, ...over });

  it("puts each note under the phase that was running at its claim's time, oldest first", () => {
    const issue = timelineIssue({
      entries: [
        at("a", "2026-12-02T08:10:00"),
        at("b", "2026-12-02T08:30:00"),
        // The instant a phase starts belongs to it.
        at("c", "2026-12-02T08:50:00"),
        at("d", "2026-12-03T17:50:00"),
        at("e", "2026-12-04T09:00:00"),
      ],
    });
    expect(ids(timelineRows(issue, NOW, RULES))).toEqual([["a", "b"], ["c"], ["d"], ["e"]]);
  });

  it("shows hidden and removed notes in place, and nothing for a claim without one", () => {
    const issue = timelineIssue({
      entries: [
        at("hidden", "2026-12-02T08:10:00", { noteState: "HIDDEN", note: null }),
        at("none", "2026-12-02T08:20:00", { noteState: "NONE", note: null }),
        at("removed", "2026-12-02T08:30:00", { noteState: "REMOVED", note: null }),
      ],
    });
    expect(ids(timelineRows(issue, NOW, RULES))[0]).toEqual(["hidden", "removed"]);
  });

  it("puts the claim that closed the issue, and any after it, under Closed", () => {
    const issue = closedIssue({
      entries: [
        at("works", "2026-12-03T10:10:00", { kind: "WORKS" }),
        at("closing", "2026-12-03T20:00:00", { kind: "WORKS" }),
        at("late", "2026-12-03T20:00:01", { kind: "WORKS" }),
      ],
    });
    expect(ids(timelineRows(issue, NOW, RULES))).toEqual([[], [], ["works"], ["closing", "late"]]);
  });

  it("keeps a note from before the first phase on the first, and drops none", () => {
    const issue = timelineIssue({ entries: [at("early", "2026-12-02T07:00:00")] });
    expect(ids(timelineRows(issue, NOW, RULES))[0]).toEqual(["early"]);
  });
});

describe("noteClaimText: what the writer claimed and how long ago", () => {
  it.each<[string, Parameters<typeof noteClaimText>[0], string]>([
    [
      "a rider's broken",
      noteEntry({ at: "2026-12-04T10:10:00" }),
      "A rider says it's broken, 2 h ago",
    ],
    [
      "a rider's works",
      noteEntry({ kind: "WORKS", at: "2026-12-04T11:50:00" }),
      "A rider says it works, 20 min ago",
    ],
    [
      "a moderator's",
      noteEntry({ byModerator: true, at: "2026-12-04T12:09:30" }),
      "A moderator says it's broken, just now",
    ],
  ])("%s", (_label, entry, text) => {
    expect(noteClaimText(entry, NOW)).toBe(text);
  });
});

describe("olderEntriesHidden: the newest 200 claims only", () => {
  const e = (id: string) => noteEntry({ id });

  it("is true when the oldest claim is not among those read", () => {
    expect(
      olderEntriesHidden(timelineIssue({ oldest: [{ id: "a" }], entries: [e("b"), e("c")] })),
    ).toBe(true);
  });

  it("is false when it is, and for an issue with no claims", () => {
    expect(
      olderEntriesHidden(timelineIssue({ oldest: [{ id: "a" }], entries: [e("a"), e("c")] })),
    ).toBe(false);
    expect(olderEntriesHidden(timelineIssue({ oldest: [], entries: [] }))).toBe(false);
  });
});

describe("closedHow: how an issue closed", () => {
  it.each<[IssueResolution | null, string]>([
    ["REPORTER", "The reporter said it works"],
    ["RIDERS", "Riders said it works"],
    ["ONE_RIDER", "A rider said it works"],
    ["STAFF", "A moderator checked it works"],
    ["NO_OBJECTION", "A rider said it works, and nobody said otherwise for 72 hours"],
    ["EXPIRED", "Closed with no news"],
    ["INVALID", "Removed by a moderator"],
    ["DUPLICATE", "Merged with another report"],
    ["WITHDRAWN", "Every report was undone"],
    [null, ""],
  ])("%s", (resolution, text) => {
    expect(closedHow(resolution, RULES)).toBe(text);
  });

  it("takes the quiet hours from the backend's rules, and leaves them out without them", () => {
    expect(closedHow("NO_OBJECTION", { quietCloseHours: 48 })).toBe(
      "A rider said it works, and nobody said otherwise for 48 hours",
    );
    expect(closedHow("NO_OBJECTION", null)).toBe(
      "A rider said it works, and nobody said otherwise",
    );
  });
});

describe("outOfUseMs: first report to now, else to the first counted 'works', else the close", () => {
  it("runs to now while open", () => {
    expect(outOfUseMs(timelineIssue(), NOW)).toBe(2 * DAY + 4 * HOUR);
  });

  it("runs to the first counted 'works' once closed", () => {
    expect(outOfUseMs(closedIssue(), NOW)).toBe(DAY + 2 * HOUR);
  });

  it("runs to the close when no 'works' counted", () => {
    expect(outOfUseMs(closedIssue({ firstWorkingAt: null }), NOW)).toBe(DAY + 11 * HOUR + 50 * MIN);
  });

  it("is never negative", () => {
    expect(outOfUseMs(timelineIssue({ openedAt: "2026-12-05T08:00:00" }), NOW)).toBe(0);
  });
});

describe("topIssue: the issue the page leads with", () => {
  it("is the open issue", () => {
    const open = timelineIssue();
    const unit = unitPageStatus({ code: "BROKEN_CONFIRMED", openIssues: [open] });
    expect(topIssue(unit)).toBe(open);
  });

  it.each<UnitStatusCode>([
    "CHECKED_WORKING",
    "RIDERS_SAY_WORKS",
    "REPORTER_SAYS_WORKS",
    "ONE_RIDER_SAYS_WORKS",
  ])("is the last closed issue while the unit shows it (%s)", (code) => {
    const closed = closedIssue();
    expect(topIssue(unitPageStatus({ code, lastClosed: closed }))).toBe(closed);
  });

  it.each<UnitStatusCode>(["NO_CURRENT_REPORTS", "TEAM_MAINTENANCE"])(
    "is none once a close no longer shows (%s)",
    (code) => {
      expect(topIssue(unitPageStatus({ code, lastClosed: closedIssue() }))).toBeNull();
    },
  );
});

describe("headline: one line per state (spec 9.2)", () => {
  const escalator = faultAsset({
    assetType: "ESCALATOR",
    shortDescription: "Street to ticket level",
  });
  const cases: Array<[string, Partial<UnitPageStatus>, string | null]> = [
    [
      "confirmed",
      { code: "BROKEN_CONFIRMED", openIssues: [timelineIssue()] },
      "Out of use for about 2 days 4 hours",
    ],
    [
      "a team mark over a confirmed issue",
      { code: "TEAM_MAINTENANCE", openIssues: [timelineIssue()] },
      "Out of use for about 2 days 4 hours",
    ],
    [
      "a stopped escalator",
      {
        asset: escalator,
        code: "STOPPED_WALKABLE",
        openIssues: [timelineIssue({ problem: "STOPPED" })],
      },
      "Stopped for about 2 days 4 hours",
    ],
    [
      "a closed-off escalator",
      {
        asset: escalator,
        code: "BROKEN_CONFIRMED",
        openIssues: [timelineIssue({ problem: "CLOSED_OFF" })],
      },
      "Out of use for about 2 days 4 hours",
    ],
    [
      "one report",
      {
        code: "REPORTED_BROKEN",
        openIssues: [timelineIssue({ state: "REPORTED", openedAt: "2026-12-04T07:10:00" })],
      },
      "First reported 5 hours ago",
    ],
    [
      "one report, just now",
      {
        code: "REPORTED_BROKEN",
        openIssues: [timelineIssue({ state: "REPORTED", openedAt: "2026-12-04T12:09:30" })],
      },
      "First reported just now",
    ],
    [
      "one report, days ago",
      {
        code: "REPORTED_BROKEN",
        openIssues: [timelineIssue({ state: "REPORTED", openedAt: "2026-12-02T08:10:00" })],
      },
      "First reported 2 days 4 hours ago",
    ],
    [
      "a fix claimed",
      {
        code: "MAYBE_BROKEN",
        openIssues: [
          timelineIssue({ state: "FIX_REPORTED", firstWorkingAt: "2026-12-04T10:10:00" }),
        ],
      },
      "A rider says it works, 2 h ago",
    ],
    [
      "nothing heard for weeks",
      {
        code: "STATUS_UNKNOWN",
        openIssues: [timelineIssue({ lastBrokenAt: "2026-11-03T10:00:00" })],
      },
      "Last reported broken 3 Nov. No news since.",
    ],
    [
      "closed",
      { code: "RIDERS_SAY_WORKS", lastClosed: closedIssue() },
      "Was out of use for about 1 day 2 hours",
    ],
    [
      "a stopped escalator, closed",
      {
        asset: escalator,
        code: "REPORTER_SAYS_WORKS",
        lastClosed: closedIssue({ problem: "STOPPED" }),
      },
      "Was stopped for about 1 day 2 hours",
    ],
    ["a team mark and nothing open", { code: "TEAM_MAINTENANCE" }, null],
    [
      "a lift with no reports",
      { code: "NO_CURRENT_REPORTS" },
      "A lift with no reports may still be broken.",
    ],
    [
      "an escalator with no reports",
      { asset: escalator, code: "NO_CURRENT_REPORTS" },
      "An escalator with no reports may still be broken.",
    ],
  ];

  it.each(cases)("%s", (_label, over, text) => {
    expect(headline(unitPageStatus(over), NOW)).toBe(text);
  });
});

describe("reportCountLine: Reported broken N times by M riders", () => {
  it.each<[number, number, string | null]>([
    [5, 4, "Reported broken 5 times by 4 riders"],
    [1, 1, "Reported broken once by 1 rider"],
    [2, 1, "Reported broken 2 times by 1 rider"],
    [0, 0, null],
    [3, 0, null],
  ])("%d reports, %d riders", (reports, riders, text) => {
    expect(reportCountLine(timelineIssue({ brokenReportCount: reports, riderCount: riders }))).toBe(
      text,
    );
  });
});

describe("earlierIssueLine: one line per earlier issue", () => {
  const earlier = (over: Partial<TimelineIssue> = {}): TimelineIssue =>
    closedIssue({
      openedAt: "2026-11-12T09:00:00",
      firstWorkingAt: "2026-11-15T09:30:00",
      closedAt: "2026-11-16T09:00:00",
      brokenReportCount: 6,
      ...over,
    });

  it.each<[string, Partial<TimelineIssue>, string]>([
    ["the spec's example", {}, "12 Nov: out of use 3 days, 6 reports"],
    ["one report", { brokenReportCount: 1 }, "12 Nov: out of use 3 days, 1 report"],
    [
      "only a moderator",
      { brokenReportCount: 0 },
      "12 Nov: out of use 3 days, marked by a moderator",
    ],
    ["a stopped escalator", { problem: "STOPPED" }, "12 Nov: stopped 3 days, 6 reports"],
    [
      "another year",
      {
        openedAt: "2025-11-12T09:00:00",
        firstWorkingAt: "2025-11-12T14:00:00",
        closedAt: "2025-11-12T15:00:00",
      },
      "12 Nov 2025: out of use 5 hours, 6 reports",
    ],
  ])("%s", (_label, over, text) => {
    expect(earlierIssueLine(earlier(over), NOW)).toBe(text);
  });
});

describe("earlierIssues: every listed issue but the one the page leads with", () => {
  it("drops the top issue and keeps the backend's order (newest first)", () => {
    const top = timelineIssue({ id: "i3" });
    const history = [top, closedIssue({ id: "i2" }), closedIssue({ id: "i1" })];
    expect(earlierIssues(history, top).map((issue) => issue.id)).toEqual(["i2", "i1"]);
    expect(earlierIssues(history, null).map((issue) => issue.id)).toEqual(["i3", "i2", "i1"]);
  });
});

describe("beyondFirstPage: older issues kept beside a fresh first page (newest first)", () => {
  const issue = (id: string, openedAt: string) => ({ id, openedAt });
  const page = [issue("c", "2026-12-04T09:00:00"), issue("b", "2026-12-02T09:00:00")];
  const older = [
    // Between the page's two, but not on it: withdrawn, dismissed or merged since.
    issue("gone", "2026-12-03T09:00:00"),
    issue("c", "2026-12-04T09:00:00"),
    // Opened the same instant as the page's last: it may be on the next page.
    issue("tie", "2026-12-02T09:00:00"),
    issue("a", "2026-12-01T09:00:00.500000"),
  ];

  it.each([
    ["keeps those the first page cannot speak for", page, true, ["tie", "a"]],
    ["keeps nothing once the first page is the whole list", page, false, []],
    ["keeps nothing beside an empty page", [], false, []],
  ])("%s", (_label, first, hasNextPage, kept) => {
    expect(beyondFirstPage(older, first, hasNextPage).map((i) => i.id)).toEqual(kept);
  });
});
