import { describe, expect, it } from "vitest";

import { noteEntry } from "../../../../testing/fault-fixtures";
import { mytInstant } from "../../../../testing/naive-myt";
import { tallyLine, voteName } from "../data/status-labels.util";
import type { ModerationItem, ModerationReason } from "./moderation.queries";
import { QUEUE_CAP, flagsText, queueGroups, reasonLine } from "./moderation.util";

const NOW = mytInstant("2026-12-04", "12:10:00").getTime();

function item(reason: ModerationReason, over: Partial<ModerationItem> = {}): ModerationItem {
  return {
    reason,
    since: "2026-12-02T12:10:00",
    asset: {
      id: "42",
      assetType: "LIFT",
      shortDescription: "Concourse to platform 1",
      officialid: null,
      source: "RIDER",
      station: { id: "7", displayName: "Pasar Seni" },
    },
    issue: null,
    entry: null,
    ...over,
  };
}

describe("tallyLine: a moderator's tally, where the buttons say what they do", () => {
  it.each([
    [4, 0, "Counted now: 4 riders say it is broken."],
    [1, 1, "Counted now: 1 rider says it is broken, 1 says it works."],
    [3, 2, "Counted now: 3 riders say it is broken, 2 say it works."],
    [0, 2, "Counted now: 2 riders say it works."],
    [0, 0, null],
  ] as const)("%s broken, %s working", (stillBrokenCount, worksCount, expected) => {
    expect(tallyLine({ stillBrokenCount, worksCount })).toBe(expected);
  });
});

describe("voteName with a moderator's words", () => {
  it("starts with the visible text and names the unit", () => {
    const asset = item("NEW_UNIT").asset;
    expect(voteName("BROKEN", 0, false, { ...asset } as never, "Confirm broken")).toBe(
      "Confirm broken, lift Concourse to platform 1",
    );
  });
});

describe("flagsText", () => {
  it("counts the flags by reason and never names who flagged", () => {
    expect(
      flagsText([
        { reason: "PERSONAL_INFO", count: 1 },
        { reason: "ABUSE", count: 2 },
      ]),
    ).toBe("Flagged: names or describes a person (1), abusive (2).");
  });

  it.each([null, []])("says nothing for %s", (flags) => {
    expect(flagsText(flags)).toBeNull();
  });
});

describe("queueGroups", () => {
  it("groups by reason in the order served, with the headings of spec 7.10", () => {
    const groups = queueGroups(
      [item("FLAGGED_NOTE"), item("NEEDS_REVIEW"), item("NEW_UNIT"), item("NEW_UNIT")],
      true,
    );
    expect(groups.map((group) => [group.heading, group.items.length, group.cut])).toEqual([
      ["Flagged notes", 1, false],
      ["Marked for review", 1, false],
      ["Units added by riders", 2, false],
    ]);
  });

  it("heads every reason the backend serves", () => {
    const all: ModerationReason[] = [
      "FLAGGED_NOTE",
      "TEAM_MARK_CLAIM",
      "NEEDS_REVIEW",
      "STATUS_UNKNOWN",
      "NEW_UNIT",
      "OLD_TEAM_MARK",
    ];
    expect(
      queueGroups(
        all.map((reason) => item(reason)),
        true,
      ).map((group) => group.heading),
    ).toEqual([
      "Flagged notes",
      "'It works now' on team-marked units",
      "Marked for review",
      "Status unknown",
      "Units added by riders",
      "Old team marks",
    ]);
  });

  it("leaves flagged notes out while notes are switched off (no note control or text)", () => {
    const groups = queueGroups([item("FLAGGED_NOTE"), item("NEW_UNIT")], false);
    expect(groups.map((group) => group.reason)).toEqual(["NEW_UNIT"]);
  });

  it("says a group may be cut short once it holds the backend's most per reason", () => {
    const full = Array.from({ length: QUEUE_CAP }, () => item("NEW_UNIT"));
    expect(queueGroups(full, true)[0].cut).toBe(true);
    expect(queueGroups(full.slice(1), true)[0].cut).toBe(false);
  });
});

describe("reasonLine: why an entry is there", () => {
  const rules = { teamMarkReviewDays: 14 };

  it.each([
    ["FLAGGED_NOTE", "Note flagged 2 days ago."],
    ["NEEDS_REVIEW", "Marked for review. Last news 2 days ago."],
    ["STATUS_UNKNOWN", "Status unknown. Last news 2 days ago."],
    ["NEW_UNIT", "Added by a rider 2 days ago, not checked yet."],
  ] as const)("%s", (reason, expected) => {
    expect(reasonLine(item(reason), rules, NOW)).toBe(expected);
  });

  it("says who claimed a team-marked unit works, and that the mark stays", () => {
    const entry = noteEntry({ kind: "WORKS", at: "2026-12-04T09:10:00", byModerator: false });
    expect(reasonLine(item("TEAM_MARK_CLAIM", { entry }), rules, NOW)).toBe(
      "A rider says it works, 3 h ago. The team mark stays.",
    );
    expect(
      reasonLine(item("TEAM_MARK_CLAIM", { entry: { ...entry, byModerator: true } }), rules, NOW),
    ).toBe("A moderator says it works, 3 h ago. The team mark stays.");
  });

  it("takes the review age of an old team mark from the backend, and shows no date", () => {
    expect(reasonLine(item("OLD_TEAM_MARK"), { teamMarkReviewDays: 21 }, NOW)).toBe(
      "This team mark is over 21 days old, has no date, or is past its expected date. Only the MLPTF team can clear it.",
    );
  });
});
