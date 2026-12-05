import { describe, expect, it } from "vitest";

import { faultAsset, faultIssue, unitStatus } from "../../../../testing/fault-fixtures";
import { mytInstant } from "../../../../testing/naive-myt";
import type { UnitStatus, UnitStatusCode } from "./fault.queries";
import {
  addNoteErrorText,
  ageText,
  classedName,
  classWord,
  dayText,
  errorText,
  evidenceText,
  expectedBackLine,
  FAULT_TEXT,
  hasProblem,
  isBlankNote,
  isOut,
  mayNotWork,
  outcomeText,
  spokenUnit,
  statusLabel,
  stillBrokenDue,
  timeText,
  twinIds,
  uncheckedLine,
  unitName,
  updatedLine,
  voteName,
  voteText,
  worksNeededLine,
  worksNotCounted,
  worksQuestion,
  yourVoteLine,
  type StatusLabel,
} from "./status-labels.util";

const NOW = mytInstant("2026-12-05", "12:00:00").getTime();
const open = (overrides = {}): UnitStatus["openIssues"] => [faultIssue(overrides)];

describe("statusLabel: the wording table of spec 9.1", () => {
  const cases: Array<[UnitStatusCode, Partial<UnitStatus>, StatusLabel]> = [
    [
      "TEAM_MAINTENANCE",
      { teamMarkedAt: "2026-12-01T09:00:00" },
      { text: "Under maintenance, marked by the MLPTF team, 1 Dec", tone: "red", icon: "wrench" },
    ],
    [
      "STATUS_UNKNOWN",
      { openIssues: open({ lastBrokenAt: "2026-11-03T10:00:00" }) },
      { text: "Status unknown, last reported broken 3 Nov", tone: "amber", icon: "question" },
    ],
    [
      "MAYBE_BROKEN",
      { openIssues: open({ state: "FIX_REPORTED" }) },
      { text: "May still be broken. A rider says it works", tone: "amber", icon: "warning" },
    ],
    [
      "STOPPED_WALKABLE",
      { openIssues: open({ problem: "STOPPED" }) },
      { text: "Stopped, can be walked", tone: "amber", icon: "warning" },
    ],
    [
      "BROKEN_CONFIRMED",
      { openIssues: open() },
      { text: "Broken, confirmed", tone: "red", icon: "octagon" },
    ],
    [
      "REPORTED_BROKEN",
      { openIssues: open({ state: "REPORTED" }) },
      { text: "Reported broken", tone: "amber", icon: "warning" },
    ],
    [
      "CHECKED_WORKING",
      { lastClosed: { id: "i0", resolution: "STAFF", closedAt: "2026-12-05T09:15:00.5" } },
      { text: "Working, checked 09:15", tone: "green", icon: "tick" },
    ],
    ["RIDERS_SAY_WORKS", {}, { text: "Riders say it works again", tone: "grey", icon: "tick" }],
    [
      "REPORTER_SAYS_WORKS",
      {},
      { text: "The reporter says it works again", tone: "grey", icon: "tick" },
    ],
    [
      "ONE_RIDER_SAYS_WORKS",
      {},
      { text: "A rider says it works again, not confirmed", tone: "grey", icon: "dashed" },
    ],
    ["PROBLEM_REPORTED", {}, { text: "Has a problem", tone: "grey", icon: "info" }],
    ["NO_CURRENT_REPORTS", {}, { text: "No current reports", tone: "grey", icon: "dashed" }],
  ];

  it.each(cases)("%s", (code, overrides, expected) => {
    expect(statusLabel(unitStatus({ code, ...overrides }), NOW)).toEqual(expected);
  });

  it("covers every code, and green only for CHECKED_WORKING", () => {
    const green = cases.filter(([, , label]) => label.tone === "green").map(([code]) => code);
    expect(cases).toHaveLength(12);
    expect(green).toEqual(["CHECKED_WORKING"]);
  });

  it("names a usable problem (phase 2) and a check from an earlier day", () => {
    expect(statusLabel(unitStatus({ code: "PROBLEM_REPORTED" }), NOW, "Lights out").text).toBe(
      "Has a problem: lights out",
    );
    const yesterday = unitStatus({
      code: "CHECKED_WORKING",
      lastClosed: { id: "i0", resolution: "STAFF", closedAt: "2026-12-04T23:50:00" },
    });
    expect(statusLabel(yesterday, NOW).text).toBe("Working, checked 4 Dec 23:50");
  });

  it("leaves out a date it cannot read", () => {
    expect(statusLabel(unitStatus({ code: "TEAM_MAINTENANCE" }), NOW).text).toBe(
      "Under maintenance, marked by the MLPTF team",
    );
    expect(statusLabel(unitStatus({ code: "STATUS_UNKNOWN" }), NOW).text).toBe("Status unknown");
  });
});

describe("the banner and sorting groups", () => {
  const codes: UnitStatusCode[] = [
    "TEAM_MAINTENANCE",
    "STATUS_UNKNOWN",
    "MAYBE_BROKEN",
    "STOPPED_WALKABLE",
    "BROKEN_CONFIRMED",
    "REPORTED_BROKEN",
    "CHECKED_WORKING",
    "RIDERS_SAY_WORKS",
    "REPORTER_SAYS_WORKS",
    "ONE_RIDER_SAYS_WORKS",
    "PROBLEM_REPORTED",
    "NO_CURRENT_REPORTS",
  ];
  it.each([
    ["out of service", isOut, ["TEAM_MAINTENANCE", "BROKEN_CONFIRMED"]],
    ["may not work", mayNotWork, ["STATUS_UNKNOWN", "MAYBE_BROKEN", "REPORTED_BROKEN"]],
    [
      "has a problem (sorts first, never collapses)",
      hasProblem,
      [
        "TEAM_MAINTENANCE",
        "STATUS_UNKNOWN",
        "MAYBE_BROKEN",
        "STOPPED_WALKABLE",
        "BROKEN_CONFIRMED",
        "REPORTED_BROKEN",
        "PROBLEM_REPORTED",
      ],
    ],
  ] as const)("%s", (_, predicate, expected) => {
    expect(codes.filter(predicate)).toEqual(expected);
  });
});

describe("times, Kuala Lumpur clock", () => {
  it.each([
    ["2026-12-05T11:59:30", "just now"],
    ["2026-12-05T12:05:00", "just now"],
    ["2026-12-05T11:40:00", "20 min ago"],
    ["2026-12-04T18:00:00", "18 h ago"],
    ["2026-12-04T11:00:00", "1 day ago"],
    ["2026-12-02T08:00:00", "3 days ago"],
    ["garbage", "just now"],
  ])("ageText(%s) is %s", (value, expected) => {
    expect(ageText(value, NOW)).toBe(expected);
  });

  it.each([
    ["2026-12-01T09:00:00", "1 Dec"],
    ["2026-12-12", "12 Dec"],
    ["2025-11-03T10:00:00", "3 Nov 2025"],
    // 23:30 UTC on 30 Nov is 07:30 on 1 Dec in Kuala Lumpur.
    ["2026-11-30T23:30:00Z", "1 Dec"],
    ["nope", ""],
  ])("dayText(%s) is %s", (value, expected) => {
    expect(dayText(value, NOW)).toBe(expected);
  });

  it.each([
    ["2026-12-05T00:05:00", "00:05"],
    ["2026-12-04T23:59:00", "4 Dec 23:59"],
  ])("timeText(%s) is %s", (value, expected) => {
    expect(timeText(value, NOW)).toBe(expected);
  });
});

describe("the lines under the label", () => {
  it.each([
    [
      "an open issue",
      { openIssues: open({ lastEntryAt: "2026-12-05T11:40:00" }) },
      "Updated 20 min ago",
    ],
    ["a moderator alone", { openIssues: open({ riderCount: 0 }) }, "Marked by a moderator"],
    [
      "a recent close",
      {
        code: "RIDERS_SAY_WORKS" as const,
        lastClosed: { id: "i0", resolution: "RIDERS" as const, closedAt: "2026-12-05T09:00:00" },
      },
      "Updated 3 h ago",
    ],
    [
      "an old close behind no current reports",
      { lastClosed: { id: "i0", resolution: "RIDERS" as const, closedAt: "2026-11-01T09:00:00" } },
      null,
    ],
    ["nothing at all", {}, null],
  ])("updatedLine: %s", (_, overrides, expected) => {
    expect(updatedLine(unitStatus(overrides), NOW)).toBe(expected);
  });

  it.each([
    ["2026-12-12", "Expected back 12 Dec"],
    ["2026-12-05", "Expected back 5 Dec"],
    ["2026-12-04", "Was expected back 4 Dec"],
  ])("expectedBackLine(%s)", (expectedBackOn, expected) => {
    const unit = unitStatus({ code: "TEAM_MAINTENANCE", expectedBackOn });
    expect(expectedBackLine(unit, NOW)).toBe(expected);
  });

  it("shows no return date without a team mark", () => {
    expect(expectedBackLine(unitStatus({ expectedBackOn: "2026-12-12" }), NOW)).toBeNull();
  });

  it.each([
    [{ isVerified: true, source: "RIDER" as const }, null],
    [{ isVerified: false, source: "RIDER" as const }, "Added by a rider, not checked yet"],
    [{ isVerified: false, source: "OSM" as const }, "From OpenStreetMap, not checked yet"],
  ])("uncheckedLine(%o)", (overrides, expected) => {
    expect(uncheckedLine(faultAsset(overrides))).toBe(expected);
  });

  it.each([
    [
      "riders",
      { openIssues: open({ stillBrokenCount: 3, lastEntryAt: "2026-12-05T11:40:00" }) },
      "3 riders · updated 20 min ago",
    ],
    [
      "one rider",
      { openIssues: open({ stillBrokenCount: 1, lastEntryAt: "2026-12-05T11:40:00" }) },
      "1 rider · updated 20 min ago",
    ],
    [
      "a nil tally",
      { openIssues: open({ stillBrokenCount: 0, lastEntryAt: "2026-12-05T11:40:00" }) },
      "Updated 20 min ago",
    ],
    [
      "a team mark",
      { code: "TEAM_MAINTENANCE" as const, teamMarkedAt: "2026-12-01T09:00:00" },
      "Marked by the MLPTF team, 1 Dec",
    ],
    ["nothing", {}, null],
  ])("evidenceText: %s", (_, overrides, expected) => {
    expect(evidenceText(unitStatus(overrides), NOW)).toBe(expected);
  });
});

describe("twinIds: units that would otherwise share a name (spec 6.3)", () => {
  it("names both twins of a class, not a namesake of another class", () => {
    const unit = (id: string, assetType: string, shortDescription: string): UnitStatus =>
      unitStatus({ asset: faultAsset({ id, assetType, shortDescription }) });
    const ids = twinIds([
      unit("1", "LIFT", "Ticket level to platform 1"),
      unit("2", "LIFT", "Ticket level to platform 1"),
      unit("3", "ESCALATOR", "Ticket level to platform 1"),
      unit("4", "LIFT", "Street to ticket level"),
    ]);
    expect([...ids].sort()).toEqual(["1", "2"]);
  });
});

describe("names", () => {
  it("falls back from the description to the official id to the class", () => {
    expect(unitName(faultAsset())).toBe("KJ: Ticket level to platform 2");
    expect(unitName(faultAsset({ shortDescription: "", officialid: "KJ15-L1" }))).toBe("KJ15-L1");
    expect(unitName(faultAsset({ shortDescription: "", assetType: "ESCALATOR" }))).toBe(
      "Escalator",
    );
    expect(spokenUnit(faultAsset())).toBe("lift KJ: Ticket level to platform 2");
  });

  // The backend names a unit with no known floors after its class (operation/unit_names.py).
  it.each([
    ["LIFT", "Lift, entrance D", "", "Lift, entrance D", "Lift, entrance D"],
    ["LIFT", "KJ: Lift, entrance D", "", "KJ: Lift, entrance D", "KJ: Lift, entrance D"],
    ["ESCALATOR", "Escalator (2)", "", "Escalator (2)", "Escalator (2)"],
    ["LIFT", "", "", "Lift", "Lift"],
    ["LIFT", "KJ: Ticket level", "Lift", "Lift KJ: Ticket level", "lift KJ: Ticket level"],
    ["LIFT", "Lifts to platform", "Lift", "Lift Lifts to platform", "lift Lifts to platform"],
    ["ESCALATOR", "Lift lobby", "Escalator", "Escalator Lift lobby", "escalator Lift lobby"],
  ])("says the class of a %s named '%s' only once", (assetType, name, word, full, spoken) => {
    const asset = faultAsset({ assetType, shortDescription: name, officialid: "" });
    expect([classWord(asset), classedName(asset), spokenUnit(asset)]).toEqual([word, full, spoken]);
  });
});

describe("vote buttons", () => {
  it.each([
    ["BROKEN", 4, "Still broken · 4"],
    ["BROKEN", 0, "Still broken"],
    ["WORKS", 1, "It works now · 1"],
    ["WORKS", 0, "It works now"],
  ] as const)("voteText(%s, %i)", (side, count, expected) => {
    expect(voteText(side, count)).toBe(expected);
  });

  it.each([
    ["BROKEN", 4, false, "Still broken, 4 riders, lift KJ: Ticket level to platform 2"],
    ["BROKEN", 1, true, "Still broken, 1 rider, your vote, lift KJ: Ticket level to platform 2"],
    ["WORKS", 0, false, "It works now, lift KJ: Ticket level to platform 2"],
  ] as const)(
    "voteName(%s, %i, mine %s) starts with the visible text",
    (side, count, mine, name) => {
      expect(voteName(side, count, mine, faultAsset())).toBe(name);
    },
  );

  it("dates the viewer's own side from their latest claim, only when it is that side", () => {
    const at = "2026-12-05T09:00:00";
    expect(
      yourVoteLine(
        faultIssue({ mySide: "BROKEN", myLastEntry: { id: "v:1", kind: "BROKEN", at } }),
        NOW,
      ),
    ).toBe("Your vote, 3 h ago");
    expect(
      yourVoteLine(
        faultIssue({ mySide: null, myLastEntry: { id: "v:1", kind: "WORKS", at } }),
        NOW,
      ),
    ).toBeNull();
    expect(yourVoteLine(faultIssue({ mySide: "BROKEN", myLastEntry: null }), NOW)).toBeNull();
  });

  it("says when the viewer's 'works' is not counted", () => {
    const works = { id: "v:2", kind: "WORKS" as const, at: "2026-12-05T09:00:00" };
    expect(worksNotCounted(faultIssue({ mySide: null, myLastEntry: works }))).toBe(true);
    expect(worksNotCounted(faultIssue({ mySide: "WORKS", myLastEntry: works }))).toBe(false);
    expect(worksNotCounted(faultIssue({ mySide: null, myLastEntry: null }))).toBe(false);
  });
});

describe("worksNeededLine: what it takes, from the backend's numbers", () => {
  const rules = { ridersToClose: 2, quietCloseHours: 72 };
  it.each([
    ["no works standing", { worksCount: 0 }, rules, false, null],
    [
      "a confirmed issue",
      { worksCount: 1 },
      rules,
      false,
      "One more rider saying it works will mark it working.",
    ],
    [
      "a one-report issue",
      { worksCount: 1, confirmedAt: null },
      rules,
      false,
      "One more rider saying it works will mark it working. So will 72 hours with no 'Still broken'.",
    ],
    [
      "other numbers from the backend",
      { worksCount: 1, confirmedAt: null },
      { ridersToClose: 3, quietCloseHours: 48 },
      false,
      "2 more riders saying it works will mark it working. So will 48 hours with no 'Still broken'.",
    ],
    ["a team-marked unit", { worksCount: 1 }, rules, true, null],
    ["enough already", { worksCount: 2 }, rules, false, null],
  ])("%s", (_, issue, numbers, teamMarked, expected) => {
    expect(worksNeededLine(faultIssue(issue), numbers, teamMarked)).toBe(expected);
  });
});

describe("stillBrokenDue: the 'Still broken?' prompt, from the backend's numbers", () => {
  const rules = { nudgeDaysReported: 3, nudgeDaysConfirmed: 7 };
  // NOW is 12:00 on 5 Dec in Kuala Lumpur.
  it.each([
    [
      "one report, 3 days quiet",
      { confirmedAt: null, lastEntryAt: "2026-12-02T12:00:00" },
      rules,
      true,
    ],
    [
      "one report, a minute short of 3 days",
      { confirmedAt: null, lastEntryAt: "2026-12-02T12:01:00" },
      rules,
      false,
    ],
    ["confirmed, 6 days quiet", { lastEntryAt: "2026-11-29T12:00:00" }, rules, false],
    ["confirmed, 7 days quiet", { lastEntryAt: "2026-11-28T12:00:00" }, rules, true],
    [
      "other numbers from the backend",
      { confirmedAt: null, lastEntryAt: "2026-12-04T12:00:00" },
      { nudgeDaysReported: 1, nudgeDaysConfirmed: 2 },
      true,
    ],
    ["an unreadable time", { lastEntryAt: "soon" }, rules, false],
  ])("%s", (_, issue, numbers, expected) => {
    expect(stillBrokenDue(faultIssue(issue), numbers, NOW)).toBe(expected);
  });
});

describe("worksQuestion (spec 7.4, 7.10)", () => {
  it.each([
    ["LIFT", false, false, "Did you just use this lift, or see it working?"],
    ["ESCALATOR", false, false, "Did you just use this escalator, or see it running?"],
    ["LIFT", true, false, "Did you or the operator check it? Riders will see it as working."],
    [
      "LIFT",
      true,
      true,
      "Did you or the operator check it? The team mark stays, so riders still see 'Under maintenance'. Only the MLPTF team can clear it.",
    ],
  ] as const)("%s, moderator %s, team mark %s", (type, moderator, marked, expected) => {
    expect(worksQuestion(type, moderator, marked)).toBe(expected);
  });
});

describe("server answers (spec 9.3)", () => {
  const ctx = { earlierAt: "2026-12-05T09:00:00", now: NOW, rules: { minAccountAgeDays: 1 } };
  it.each([
    ["RECORDED", ctx, "Sent. Thank you."],
    [
      "RECORDED_NOT_COUNTED",
      ctx,
      "Recorded. New accounts cannot clear another rider's report for their first day.",
    ],
    // The number is the backend's `minAccountAgeDays` (acceptance 19).
    [
      "RECORDED_NOT_COUNTED",
      { ...ctx, rules: { minAccountAgeDays: 3 } },
      "Recorded. New accounts cannot clear another rider's report for their first 3 days.",
    ],
    [
      "RECORDED_NOT_COUNTED",
      { ...ctx, rules: null },
      "Recorded. New accounts cannot clear another rider's report at first.",
    ],
    ["ALREADY_SENT", ctx, "You already reported this 3 h ago. Nothing new was sent."],
    [
      "ALREADY_SENT",
      { earlierAt: null, now: NOW, rules: null },
      "You already reported this. Nothing new was sent.",
    ],
    [
      "SENT_TO_MODERATORS",
      ctx,
      "Moderators have been told. Only the MLPTF team can remove the mark.",
    ],
  ] as const)("%s", (outcome, context, expected) => {
    expect(outcomeText(outcome, context)).toBe(expected);
  });

  const base = { earlierAt: null, now: NOW, rules: { undoMinutes: 15 }, contactAddress: "" };
  it.each([
    ["LIMIT_REACHED", base, "You have reached the daily limit."],
    ["BLOCKED", base, "This account cannot report equipment."],
    [
      "BLOCKED",
      { ...base, contactAddress: "help@example.org" },
      "This account cannot report equipment. Questions: help@example.org.",
    ],
    ["DISABLED", base, FAULT_TEXT.paused],
    ["UNDO_EXPIRED", base, "Undo is only possible for 15 minutes."],
    ["UNDO_EXPIRED", { ...base, rules: null }, "Undo is no longer possible."],
    ["UNDO_REFUSED", base, "This unit already has a newer report."],
    ["UNIT_GONE", base, "That unit is no longer listed."],
    ["CHANGED", base, "This changed. Check again."],
    ["PROBLEM_REQUIRED", base, "Choose what is wrong first."],
    ["SIMILAR_UNIT", base, "A listed unit may be the same one. Check the list."],
    ["NOTE_REJECTED", base, "Notes cannot contain links, @names or long numbers."],
    [
      "NOTE_REJECTED",
      { ...base, rules: { undoMinutes: 15, notesEnabled: false } },
      "Notes are switched off. Send again without one.",
    ],
    // Nothing is waiting after a moderator's hide, so it does not say a moderator is looking.
    [
      "NOTE_HELD",
      base,
      "A note of yours was hidden, so you cannot add one for now. Send without a note.",
    ],
    [
      "ACCOUNT_TOO_NEW",
      { ...base, rules: { undoMinutes: 15, minAccountAgeDays: 1 } },
      "New accounts can flag after one day.",
    ],
    // The days are the backend's number; the address sentence is left out while it is empty.
    [
      "ACCOUNT_TOO_NEW",
      {
        ...base,
        rules: { undoMinutes: 15, minAccountAgeDays: 3 },
        contactAddress: "help@example.org",
      },
      "New accounts can flag after 3 days. To have a note removed now, write to help@example.org.",
    ],
    ["ACCOUNT_TOO_NEW", { ...base, rules: null }, "New accounts cannot flag yet."],
  ] as const)("%s", (error, context, expected) => {
    expect(errorText(error, context)).toBe(expected);
  });

  // Adding a note alone: there is nothing to send "without a note" instead.
  it.each([
    ["NOTE_HELD", base, "A note of yours was hidden, so you cannot add one for now."],
    ["NOTE_REJECTED", base, "Notes cannot contain links, @names or long numbers."],
    [
      "NOTE_REJECTED",
      { ...base, rules: { undoMinutes: 15, notesEnabled: false } },
      "Notes are switched off.",
    ],
    ["LIMIT_REACHED", base, "You have reached the daily limit."],
    ["CHANGED", base, "This changed. Check again."],
  ] as const)("adding a note: %s", (error, context, expected) => {
    expect(addNoteErrorText(error, context)).toBe(expected);
  });

  it.each<[string, boolean]>([
    ["", true],
    ["   ", true],
    ["\n\t", true],
    // Zero-width and other format characters only: the server counts it as no note.
    ["\u200b\u2060 \ufeff", true],
    ["a", false],
    [" ok ", false],
  ])("reads a note of %j as blank: %s", (text, blank) => {
    expect(isBlankNote(text)).toBe(blank);
  });

  it("words the paused state as spec 9.3 does", () => {
    expect(FAULT_TEXT.paused).toBe("Reporting is paused. These may be out of date.");
  });
});
