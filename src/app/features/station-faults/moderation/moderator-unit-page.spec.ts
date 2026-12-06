/**
 * Moderator controls on the unit page (product spec 7.10, 9.3, 9.4; contract: B1 moderation).
 * Real components and services; the spec answers every request by operation name.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { expectNoAxeViolations } from "../../../../testing/axe";
import {
  faultAsset,
  noteEntry,
  timelineIssue,
  unitPageStatus,
} from "../../../../testing/fault-fixtures";
import {
  RULES,
  createUnitPage,
  result,
  textOf,
  unitBoardData,
  unitPageData,
  type UnitPageHarness,
} from "../../../../testing/fault-harness";
import { mytInstant } from "../../../../testing/naive-myt";
import type { FaultAsset, FaultRules, TimelineIssue, UnitPageStatus } from "../data/fault.queries";

const NOW = mytInstant("2026-12-04", "12:10:00");
const SPOKEN = "lift KJ: Ticket level to platform 2";
const SEEN = "2026-12-03T18:10:00.123456";

const LIFT = faultAsset({
  id: "42",
  lineId: "4",
  shortDescription: "KJ: Ticket level to platform 2",
});
const RIDER_LIFT: FaultAsset = { ...LIFT, isVerified: false, source: "RIDER" };

const brokenLift = (over: Partial<UnitPageStatus> = {}): UnitPageStatus =>
  unitPageStatus({
    asset: LIFT,
    code: "BROKEN_CONFIRMED",
    openIssues: [timelineIssue()],
    viewerCanSayWorks: true,
    ...over,
  });

const quietLift = (over: Partial<UnitPageStatus> = {}): UnitPageStatus =>
  unitPageStatus({ asset: LIFT, ...over });

type Over = Parameters<typeof unitBoardData>[2];
const MOD: Over = { canModerateAssets: true };
const NOTES_ON: FaultRules = { ...RULES, notesEnabled: true };

/** The answer of a moderation mutation. */
const answer = (over: Record<string, unknown> = {}) => ({
  outcome: "RECORDED",
  error: null,
  entryId: null,
  assetId: "42",
  ...over,
});

let h: UnitPageHarness;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  localStorage.clear();
});

afterEach(() => {
  h?.http.verify();
  vi.useRealTimers();
});

async function open(
  units: UnitPageStatus[],
  history: TimelineIssue[] = [],
  over: Over = MOD,
): Promise<void> {
  h = await createUnitPage();
  await h.settle();
  h.expectOp("UnitPage").flush({ data: unitPageData() });
  await h.settle();
  await reread(units, history, over);
}

/** Answers the board read that is out (the first, or a re-read). */
async function reread(
  units: UnitPageStatus[],
  history: TimelineIssue[] = [],
  over: Over = MOD,
): Promise<void> {
  h.expectOp("UnitBoard").flush({ data: unitBoardData(units, history, over) });
  await h.settle();
}

const one = (id: string) => h.byTestId(id);
const click = (id: string) => h.click(one(id));
const statusLine = () => textOf(one("unit-status-line"));
const said = () => textOf(one("mod-answer"));
/** What a screen reader adds to the button's name: it tells alike buttons apart. */
const describedBy = (id: string) =>
  textOf(h.root().querySelector(`#${one(id)?.getAttribute("aria-describedby")}`));

/** The variables of the one request out for `name`, answered with `data`. */
async function answered(name: string, data: unknown): Promise<Record<string, unknown>> {
  const request = h.expectOp(name);
  request.flush({ data });
  await h.settle();
  return request.request.body.variables;
}

describe("a viewer who is not a moderator", () => {
  it("gets the rider's page: no moderator control", async () => {
    await open([brokenLift({ openIssues: [timelineIssue({ needsReview: null })] })], [], {
      canModerateAssets: false,
      assetRules: NOTES_ON,
    });

    expect(one("moderator-tools")).toBeNull();
    expect(one("mod-more")).toBeNull();
    expect(textOf(one("vote-broken"))).toBe("Still broken · 4");
    expect(h.root().textContent).not.toContain("Confirm broken");
  });
});

describe("the unit's buttons for a moderator", () => {
  it("say Confirm broken and Fixed, checked, with the tally as a line read with both", async () => {
    await open([brokenLift()]);

    const broken = one("vote-broken")!;
    const works = one("vote-works")!;
    expect(textOf(broken)).toBe("Confirm broken");
    expect(broken.getAttribute("aria-label")).toBe(`Confirm broken, ${SPOKEN}`);
    expect(textOf(works)).toBe("Fixed, checked");
    expect(works.getAttribute("aria-label")).toBe(`Fixed, checked, ${SPOKEN}`);
    const tally = h.root().querySelector('[data-testid="tally"]')!;
    expect(textOf(tally)).toBe("Counted now: 4 riders say it is broken.");
    expect(broken.getAttribute("aria-describedby")).toContain(tally.id);
    expect(works.getAttribute("aria-describedby")).toContain(tally.id);
  });

  it("Confirm broken re-reads, then says it is confirmed and offers Undo", async () => {
    await open([brokenLift()]);
    await click("vote-broken");

    const sent = await answered("ReportAssetProblem", {
      reportAssetProblem: result({ joinedExisting: true, entryId: "r:mine" }),
    });
    expect(sent["input"]).toMatchObject({ assetId: "42", issueId: "i1" });
    // Worded only once the board is read again.
    expect(statusLine()).toBe("Sending");
    await reread([
      brokenLift({
        openIssues: [timelineIssue({ mySide: "BROKEN" })],
        myLastEntry: { id: "r:mine", kind: "BROKEN", at: "2026-12-04T12:09:00" },
      }),
    ]);

    expect(statusLine()).toBe("Confirmed broken.");
    expect(one("undo")!.getAttribute("aria-label")).toBe(`Undo your report on ${SPOKEN}`);
  });

  it("Fixed, checked asks first and sends the lastBrokenAt that was on screen when it asked", async () => {
    await open([brokenLift()]);
    await click("vote-works");
    expect(textOf(one("works-question"))).toBe(
      "Did you or the operator check it? Riders will see it as working.",
    );

    // A newer "broken" lands under the open question.
    document.dispatchEvent(new Event("visibilitychange"));
    await h.settle();
    await reread([
      brokenLift({ openIssues: [timelineIssue({ lastBrokenAt: "2026-12-04T12:05:00.000000" })] }),
    ]);
    await click("works-yes");

    const sent = await answered("ReportAssetWorking", {
      reportAssetWorking: result({ outcome: null, error: "CHANGED", entryId: null }),
    });
    expect(sent["input"]).toMatchObject({ assetId: "42", issueId: "i1", seenLastBrokenAt: SEEN });
    expect(statusLine()).toBe("Sending");
    await reread([brokenLift()]);
    expect(statusLine()).toBe("This changed. Check again.");
  });

  it("closes nothing it did not ask about: an issue that arrives under the question gets no lastBrokenAt", async () => {
    const marked = { code: "TEAM_MAINTENANCE", teamMarkedAt: "2026-12-01T10:00:00" } as const;
    await open([quietLift({ ...marked, viewerCanSayWorks: true })]);
    await click("vote-works");

    // A "broken" lands while the question is open: the moderator was never asked about it.
    document.dispatchEvent(new Event("visibilitychange"));
    await h.settle();
    await reread([brokenLift(marked)]);
    await click("works-yes");

    const sent = await answered("ReportAssetWorking", {
      reportAssetWorking: result({ outcome: null, error: "CHANGED", entryId: null }),
    });
    expect(sent["input"]).toMatchObject({ assetId: "42", issueId: "i1" });
    expect(sent["input"]).not.toHaveProperty("seenLastBrokenAt");
    await reread([brokenLift(marked)]);
    expect(statusLine()).toBe("This changed. Check again.");
  });

  it("says a checked fix is recorded, and its Undo names it", async () => {
    await open([brokenLift()]);
    await click("vote-works");
    await click("works-yes");
    await answered("ReportAssetWorking", {
      reportAssetWorking: result({ joinedExisting: true, entryId: "r:fix" }),
    });
    await reread([
      quietLift({
        code: "CHECKED_WORKING",
        myLastEntry: { id: "r:fix", kind: "WORKS", at: "2026-12-04T12:10:00" },
      }),
    ]);

    expect(statusLine()).toBe("Marked as fixed, checked.");
    expect(one("undo")!.getAttribute("aria-label")).toBe(`Undo your 'Fixed, checked' on ${SPOKEN}`);
  });

  it("reads Fixed, checked on a team mark with nothing open too, and says the mark stays", async () => {
    const marked = quietLift({
      code: "TEAM_MAINTENANCE",
      teamMarkedAt: "2026-12-01T09:00:00",
      viewerCanSayWorks: true,
    });
    await open([marked]);
    const works = one("vote-works")!;
    expect(textOf(works)).toBe("Fixed, checked");
    expect(works.getAttribute("aria-label")).toBe(`Fixed, checked, ${SPOKEN}`);

    await click("vote-works");
    expect(textOf(one("works-question"))).toContain("The team mark stays");
    await click("works-yes");
    const sent = await answered("ReportAssetWorking", {
      reportAssetWorking: result({ outcome: "SENT_TO_MODERATORS", entryId: "r:team" }),
    });
    expect(sent["input"]).not.toHaveProperty("issueId");
    await reread([
      { ...marked, myLastEntry: { id: "r:team", kind: "WORKS", at: "2026-12-04T12:10:00" } },
    ]);

    expect(one("undo")!.getAttribute("aria-label")).toBe(`Undo your 'Fixed, checked' on ${SPOKEN}`);
  });
});

describe("More: dismiss", () => {
  it("is a disclosure named after the unit", async () => {
    await open([brokenLift()]);

    const more = one("mod-more")!;
    expect(textOf(more)).toBe("More");
    expect(more.getAttribute("aria-label")).toBe(`More moderator actions, ${SPOKEN}`);
    expect(more.getAttribute("aria-expanded")).toBe("false");
    await h.click(more);
    expect(one("mod-more")!.getAttribute("aria-expanded")).toBe("true");
    expect(textOf(one("mod-dismiss"))).toBe("Dismiss");
  });

  it("always asks which: wrong report or duplicate; Go back sends nothing", async () => {
    await open([brokenLift()]);
    await click("mod-more");
    await click("mod-dismiss");

    expect(textOf(one("mod-question"))).toBe("Why dismiss this report?");
    expect(document.activeElement).toBe(one("mod-question"));
    expect(textOf(one("mod-dismiss-invalid"))).toBe("Wrong report");
    expect(textOf(one("mod-dismiss-duplicate"))).toBe("Duplicate");
    await click("mod-back");
    expect(one("mod-question")).toBeNull();
    expect(document.activeElement).toBe(one("mod-dismiss"));
  });

  it("keeps Undo on screen after the unit goes with the dismissed issue", async () => {
    await open([brokenLift({ asset: RIDER_LIFT })]);
    await click("mod-more");
    await click("mod-dismiss");
    await click("mod-dismiss-invalid");

    expect(said()).toBe("Sending");
    const sent = await answered("ModerateIssue", {
      moderateAssetIssue: answer({ entryId: "r:dis" }),
    });
    expect(sent["input"]).toEqual({ issueId: "i1", dismiss: "INVALID", seenLastBrokenAt: SEEN });
    await reread([]);

    expect(one("unit-not-listed")).not.toBeNull();
    expect(said()).toBe("Dismissed as a wrong report. No list shows it now.");
    const undo = one("mod-undo")!;
    expect(undo.getAttribute("aria-label")).toBe(`Undo the dismissal, ${SPOKEN}`);
    expect(textOf(one("mod-show-again"))).toBe("Show again");

    await h.click(undo);
    const undone = await answered("RetractAssetEntry", { retractAssetEntry: result() });
    expect(undone).toEqual({ entryId: "r:dis" });
    await reread([brokenLift({ asset: RIDER_LIFT })]);
    expect(said()).toBe("Undone. The report is back.");
    expect(one("mod-undo")).toBeNull();
    expect(one("mod-show-again")).toBeNull();
    expect(one("unit-row")).not.toBeNull();
  });

  it("can dismiss as a duplicate", async () => {
    await open([brokenLift()]);
    await click("mod-more");
    await click("mod-dismiss");
    await click("mod-dismiss-duplicate");

    const sent = await answered("ModerateIssue", {
      moderateAssetIssue: answer({ entryId: "r:dis" }),
    });
    expect(sent["input"]).toMatchObject({ dismiss: "DUPLICATE" });
    await reread([quietLift()]);
    expect(said()).toBe("Dismissed as a duplicate. No list shows it now.");
    expect(one("mod-show-again")).toBeNull();
  });

  it("says it changed after a newer report, with nothing to undo", async () => {
    await open([brokenLift()]);
    await click("mod-more");
    await click("mod-dismiss");
    await click("mod-dismiss-invalid");
    await answered("ModerateIssue", {
      moderateAssetIssue: answer({ outcome: null, error: "CHANGED" }),
    });
    // Said only after the re-read.
    expect(said()).toBe("Sending");
    await reread([brokenLift()]);

    expect(said()).toBe("This changed. Check again.");
    expect(one("mod-undo")).toBeNull();
  });

  it("takes Undo away once the undo window is over", async () => {
    await open([brokenLift()]);
    await click("mod-more");
    await click("mod-dismiss");
    await click("mod-dismiss-invalid");
    await answered("ModerateIssue", { moderateAssetIssue: answer({ entryId: "r:dis" }) });
    await reread([quietLift()]);
    expect(one("mod-undo")).not.toBeNull();

    vi.setSystemTime(new Date(NOW.getTime() + 16 * 60_000));
    document.dispatchEvent(new Event("visibilitychange"));
    await h.settle();
    await reread([quietLift()]);

    expect(one("mod-undo")).toBeNull();
  });

  it("keeps Undo and says it when the undo is refused", async () => {
    await open([brokenLift()]);
    await click("mod-more");
    await click("mod-dismiss");
    await click("mod-dismiss-invalid");
    await answered("ModerateIssue", { moderateAssetIssue: answer({ entryId: "r:dis" }) });
    await reread([quietLift()]);

    await click("mod-undo");
    await answered("RetractAssetEntry", {
      retractAssetEntry: result({ outcome: null, error: "UNDO_REFUSED" }),
    });
    await reread([quietLift()]);
    expect(said()).toBe("This unit already has a newer report.");
  });
});

describe("More: mark reviewed, verify and Show again", () => {
  it("offers Mark reviewed only on an issue marked for review", async () => {
    await open([brokenLift({ openIssues: [timelineIssue({ needsReview: false })] })]);
    await click("mod-more");
    expect(one("mod-review")).toBeNull();
  });

  it("marks the open issue reviewed", async () => {
    await open([brokenLift({ openIssues: [timelineIssue({ needsReview: true })] })]);
    await click("mod-more");
    expect(textOf(one("mod-review"))).toBe("Mark reviewed");
    await click("mod-review");

    const sent = await answered("ModerateIssue", { moderateAssetIssue: answer() });
    expect(sent["input"]).toEqual({ issueId: "i1", markReviewed: true });
    await reread([brokenLift({ openIssues: [timelineIssue({ needsReview: false })] })]);
    expect(said()).toBe("Marked reviewed.");
    expect(one("mod-review")).toBeNull();
  });

  it("names a closed issue marked for review by the day it opened", async () => {
    const closed = timelineIssue({
      id: "i9",
      state: "RESOLVED",
      closedAt: "2026-12-03T20:00:00",
      needsReview: true,
    });
    await open([quietLift()], [closed]);
    await click("mod-more");

    expect(textOf(one("mod-review"))).toBe("Mark reviewed (opened 2 Dec)");
    await click("mod-review");
    const sent = await answered("ModerateIssue", { moderateAssetIssue: answer() });
    expect(sent["input"]).toEqual({ issueId: "i9", markReviewed: true });
    await reread([quietLift()], [{ ...closed, needsReview: false }]);
  });

  it("verifies an unverified unit, and takes it back with Show again when that hides it", async () => {
    await open([brokenLift({ asset: RIDER_LIFT })]);
    await click("mod-more");
    expect(one("mod-unverify")).toBeNull();
    await click("mod-verify");
    let sent = await answered("ModerateUnit", { moderateAssetUnit: answer() });
    expect(sent["input"]).toEqual({ assetId: "42", verify: true });
    await reread([brokenLift({ asset: { ...RIDER_LIFT, isVerified: true } })]);
    expect(said()).toBe("Unit verified.");
    expect(one("mod-verify")).toBeNull();

    await click("mod-unverify");
    sent = await answered("ModerateUnit", { moderateAssetUnit: answer() });
    expect(sent["input"]).toEqual({ assetId: "42", verify: false });
    await reread([]);
    expect(said()).toBe("Unit is unverified again. It is hidden now.");

    await click("mod-show-again");
    sent = await answered("ModerateUnit", { moderateAssetUnit: answer() });
    expect(sent["input"]).toEqual({ assetId: "42", hide: false });
    await reread([quietLift({ asset: RIDER_LIFT })]);
    expect(said()).toBe("Shown again.");
    expect(one("mod-show-again")).toBeNull();
  });

  it("never offers to unverify, verify or merge a unit the team listed", async () => {
    await open([brokenLift()]);
    await click("mod-more");

    expect(one("mod-unverify")).toBeNull();
    expect(one("mod-verify")).toBeNull();
    expect(one("mod-merge")).toBeNull();
    expect(h.root().textContent).not.toMatch(/Hide (the )?unit/);
  });

  it("has no More when there is nothing in it", async () => {
    await open([quietLift()]);
    expect(one("moderator-tools")).not.toBeNull();
    expect(one("mod-more")).toBeNull();
  });

  it("says a rule the server refuses, and re-reads", async () => {
    await open([brokenLift({ asset: { ...LIFT, source: "OSM" } })]);
    await click("mod-more");
    await click("mod-unverify");
    h.expectOp("ModerateUnit").flush({
      errors: [{ message: "A unit the team listed stays verified." }],
    });
    await h.settle();
    await reread([brokenLift()]);

    expect(said()).toBe("A unit the team listed stays verified.");
    expect(one("mod-more")).not.toBeNull();
  });

  it("says a send that got no answer was not sent", async () => {
    await open([brokenLift({ asset: RIDER_LIFT })]);
    await click("mod-more");
    await click("mod-verify");
    h.expectOp("ModerateUnit").error(new ProgressEvent("error"));
    await h.settle();

    expect(said()).toBe("Not sent. Check your connection and try again.");
    expect(one("mod-verify")).not.toBeNull();
  });
});

describe("More: Same as…", () => {
  const units = {
    unitBoard: [
      { code: "NO_CURRENT_REPORTS", asset: RIDER_LIFT },
      {
        code: "NO_CURRENT_REPORTS",
        asset: faultAsset({ id: "50", assetType: "ESCALATOR", shortDescription: "Up to street" }),
      },
      {
        code: "BROKEN_CONFIRMED",
        asset: faultAsset({
          id: "43",
          shortDescription: "Concourse to platform 1",
          longDescription: "Beside the ticket machines",
          isVerified: false,
          source: "RIDER",
        }),
      },
    ],
  };

  async function pick(): Promise<void> {
    await open([brokenLift({ asset: RIDER_LIFT })]);
    await click("mod-more");
    await click("mod-merge");
    const sent = await answered("MergeTargets", units);
    expect(sent).toEqual({ stationId: "7" });
  }

  it("lists the station's other units of the same class", async () => {
    await pick();

    const targets = h.allByTestId("mod-merge-target");
    expect(targets.map((target) => textOf(target))).toEqual([
      "Lift Concourse to platform 1 Beside the ticket machines Added by a rider, not checked yet",
    ]);
  });

  it("says it cannot be undone and asks a second time before merging", async () => {
    await pick();
    await h.click(h.allByTestId("mod-merge-target")[0]);

    // Names alike are common: both questions say which unit is kept.
    expect(textOf(one("mod-question"))).toBe(
      "Keep Lift Concourse to platform 1 and remove this entry? Its reports move there. This cannot be undone. Beside the ticket machines Added by a rider, not checked yet",
    );
    await click("mod-merge-continue");
    expect(textOf(one("mod-question"))).toBe(
      "Are you sure you want to merge into Lift Concourse to platform 1? Merging cannot be undone.",
    );
    const answers = [...one("mod-question")!.parentElement!.querySelectorAll("button")];
    // "Yes" is not where "Merge" was.
    expect(answers.map((button) => textOf(button))).toEqual(["Go back", "Yes, merge them"]);
    await click("mod-merge-yes");

    const sent = await answered("ModerateUnit", {
      moderateAssetUnit: answer({ assetId: "43" }),
    });
    expect(sent["input"]).toEqual({ assetId: "42", mergeIntoAssetId: "43" });
    await reread([]);
    expect(said()).toBe("Merged into Lift Concourse to platform 1.");
    expect(one("mod-merged-link")!.getAttribute("href")).toBe("/station/7/unit/43");
    expect(one("mod-show-again")).toBeNull();
  });

  it("sends nothing when the moderator goes back from the second question", async () => {
    await pick();
    await h.click(h.allByTestId("mod-merge-target")[0]);
    await click("mod-merge-continue");
    await click("mod-back");

    expect(one("mod-question")).toBeNull();
  });

  it("says so when the station has no other unit of the class", async () => {
    await open([brokenLift({ asset: RIDER_LIFT })]);
    await click("mod-more");
    await click("mod-merge");
    await answered("MergeTargets", {
      unitBoard: [{ code: "NO_CURRENT_REPORTS", asset: RIDER_LIFT }],
    });

    expect(textOf(one("moderator-tools"))).toContain("No other lift at this station.");
  });

  it("is not offered for a verified or a team-marked unit", async () => {
    await open([
      unitPageStatus({ asset: RIDER_LIFT, code: "TEAM_MAINTENANCE", viewerCanSayWorks: true }),
    ]);
    // The team mark's claims are read when More opens.
    await click("mod-more");
    await answered("ToReview", { assetModerationQueue: [] });

    expect(one("mod-merge")).toBeNull();
  });

  describe("the OpenStreetMap credit", () => {
    const credits = () => h.allByTestId("osm-credit").length;

    async function pickAmong(source: FaultAsset["source"]): Promise<void> {
      const target = faultAsset({ id: "43", shortDescription: "Concourse to platform 1", source });
      await open([brokenLift({ asset: RIDER_LIFT })]);
      await click("mod-more");
      await click("mod-merge");
      await answered("MergeTargets", {
        unitBoard: [
          { code: "NO_CURRENT_REPORTS", asset: RIDER_LIFT },
          { code: "NO_CURRENT_REPORTS", asset: target },
        ],
      });
    }

    it("stays with an OpenStreetMap unit from the pick list to the link after merging", async () => {
      await pickAmong("OSM");
      expect(credits()).toBe(1);
      await h.click(h.allByTestId("mod-merge-target")[0]);
      expect(credits()).toBe(1);
      await click("mod-merge-continue");
      expect(credits()).toBe(1);
      await click("mod-merge-yes");
      await answered("ModerateUnit", { moderateAssetUnit: answer({ assetId: "43" }) });
      await reread([]);

      expect(one("mod-merged-link")).not.toBeNull();
      expect(credits()).toBe(1);
    });

    it("is not shown where no unit named there is from OpenStreetMap", async () => {
      await pickAmong("TEAM");
      expect(credits()).toBe(0);
      await h.click(h.allByTestId("mod-merge-target")[0]);
      await click("mod-merge-continue");
      await click("mod-merge-yes");
      await answered("ModerateUnit", { moderateAssetUnit: answer({ assetId: "43" }) });
      await reread([]);

      expect(credits()).toBe(0);
    });
  });
});

describe("More, while an action is on its way", () => {
  it("sends it once for a second tap, and opens no other question", async () => {
    await open([
      brokenLift({ asset: RIDER_LIFT, openIssues: [timelineIssue({ needsReview: true })] }),
    ]);
    await click("mod-more");
    await click("mod-verify");

    await click("mod-verify");
    await click("mod-review");
    await click("mod-dismiss");
    expect(one("mod-question")).toBeNull();
    await click("mod-merge");
    expect(one("mod-question")).toBeNull();

    // `expectOp` fails on a second request, and `verify` after each test on any other.
    expect(h.expectOp("ModerateUnit").request.body.variables.input).toEqual({
      assetId: "42",
      verify: true,
    });
  });
});

describe("refusals: said plainly, and the controls go", () => {
  async function dismiss(): Promise<void> {
    await open([brokenLift()]);
    await click("mod-more");
    await click("mod-dismiss");
    await click("mod-dismiss-invalid");
  }

  it.each([
    [
      "a blocked account",
      { data: { moderateAssetIssue: answer({ outcome: null, error: "BLOCKED" }) } },
      "This account cannot report equipment.",
    ],
    [
      "an account that is not a moderator any more",
      { errors: [{ message: "Moderators only." }] },
      "Nothing was changed. This account is not a moderator now.",
    ],
    [
      "a rider while reporting is paused",
      { data: { moderateAssetIssue: answer({ outcome: null, error: "DISABLED" }) } },
      "Nothing was changed. This account is not a moderator now.",
    ],
  ])("for %s", async (_who, body, words) => {
    await dismiss();
    h.expectOp("ModerateIssue").flush(body);
    await h.settle();

    expect(textOf(one("mod-refusal"))).toBe(words);
    expect(one("moderator-tools")).toBeNull();
    expect(textOf(one("vote-broken"))).toBe("Still broken · 4");
    // Even if the re-read still calls this account a moderator.
    await reread([brokenLift()]);
    expect(one("moderator-tools")).toBeNull();
  });

  it("a blocked Confirm broken says so on the row and drops the moderator's controls", async () => {
    await open([brokenLift()]);
    await click("vote-broken");
    await answered("ReportAssetProblem", {
      reportAssetProblem: result({ outcome: null, error: "BLOCKED", entryId: null }),
    });
    await reread([brokenLift()]);

    expect(statusLine()).toBe("This account cannot report equipment.");
    expect(one("moderator-tools")).toBeNull();
    expect(textOf(one("vote-broken"))).toBe("Still broken · 4");
  });

  it("drops every moderator control at sign-out, before the re-read answers", async () => {
    await open([brokenLift({ openIssues: [timelineIssue({ needsReview: true })] })]);
    await click("mod-more");
    h.auth.isLoggedIn.set(false);
    h.auth.user.set(null);
    await h.settle();

    expect(one("moderator-tools")).toBeNull();
    expect(textOf(one("vote-broken"))).toBe("Still broken · 4");
    await reread([brokenLift()], [], { canModerateAssets: false });
  });
});

describe("a note on the timeline", () => {
  const noted = (entry: Partial<Parameters<typeof noteEntry>[0]> = {}) => {
    const note = noteEntry({ id: "r:n1", flags: [{ reason: "ABUSE", count: 1 }], ...entry });
    return timelineIssue({ entries: [note], oldest: [{ id: note.id }] });
  };
  const withNotes: Over = { ...MOD, assetRules: NOTES_ON };

  async function openNoted(issue = noted(), over: Over = withNotes): Promise<void> {
    await open([brokenLift({ openIssues: [issue] })], [issue], over);
  }

  it("shows the flag counts and offers Hide note and Keep note", async () => {
    await openNoted();

    expect(textOf(one("mod-flags"))).toBe("Flagged: abusive (1).");
    const hide = one("mod-hide-note")!;
    expect(textOf(hide)).toBe("Hide note");
    expect(hide.getAttribute("aria-label")).toBe("Hide note: A rider says it's broken, 2 days ago");
    expect(one("mod-keep-note")!.getAttribute("aria-label")).toBe(
      "Keep note: A rider says it's broken, 2 days ago",
    );
    // The words already on screen, which the buttons act on.
    expect(describedBy("mod-hide-note")).toBe("The door does not close.");
    expect(describedBy("mod-keep-note")).toBe("The door does not close.");
  });

  it("sends one decision for a second tap while the first is on its way", async () => {
    await openNoted();
    await click("mod-hide-note");
    await click("mod-hide-note");

    // `expectOp` fails on a second request.
    expect(h.expectOp("ModerateEntry").request.body.variables.input).toEqual({
      entryId: "r:n1",
      hideNote: true,
    });
  });

  it("hides a note", async () => {
    await openNoted();
    await click("mod-hide-note");
    const sent = await answered("ModerateEntry", { moderateAssetEntry: answer() });
    expect(sent["input"]).toEqual({ entryId: "r:n1", hideNote: true });
    const hidden = noted({ noteState: "HIDDEN" });
    await reread([brokenLift({ openIssues: [hidden] })], [hidden], withNotes);

    expect(textOf(one("note-answer"))).toBe("Note hidden from riders.");
  });

  it("shows a moderator a hidden note's text, and Keep restores it", async () => {
    await openNoted(noted({ noteState: "HIDDEN", flags: [] }));

    expect(textOf(one("note-text"))).toBe("Note hidden");
    expect(textOf(one("mod-hidden-text"))).toBe(
      "Riders cannot see this note: The door does not close.",
    );
    expect(one("mod-hide-note")).toBeNull();
    expect(describedBy("mod-keep-note")).toBe(
      "Riders cannot see this note: The door does not close.",
    );
    await click("mod-keep-note");
    const sent = await answered("ModerateEntry", { moderateAssetEntry: answer() });
    expect(sent["input"]).toEqual({ entryId: "r:n1", hideNote: false });
    const shown = noted({ flags: [] });
    await reread([brokenLift({ openIssues: [shown] })], [shown], withNotes);
    expect(textOf(one("note-answer"))).toBe("Note kept.");
  });

  it("shows a rider no moderator control", async () => {
    await openNoted(noted({ flags: null }), { canModerateAssets: false, assetRules: NOTES_ON });

    expect(one("timeline-note")).not.toBeNull();
    expect(one("mod-note")).toBeNull();
  });

  it("shows nothing about notes, moderators included, while notes are off", async () => {
    await openNoted(noted(), MOD);

    expect(one("timeline-note")).toBeNull();
    expect(one("mod-note")).toBeNull();
    expect(h.root().textContent).not.toContain("The door does not close.");
  });
});

describe("a team claim, in More on a team-marked unit", () => {
  const marked = unitPageStatus({
    asset: LIFT,
    code: "TEAM_MAINTENANCE",
    teamMarkedAt: "2026-12-01T09:00:00",
    viewerCanSayWorks: true,
  });
  const claim = noteEntry({
    id: "r:claim",
    kind: "WORKS",
    at: "2026-12-04T09:10:00",
    note: "I rode it just now.",
    flags: [],
  });
  const queue = {
    assetModerationQueue: [
      {
        reason: "TEAM_MARK_CLAIM",
        since: claim.at,
        asset: { id: "42" },
        issue: null,
        entry: claim,
      },
      {
        reason: "TEAM_MARK_CLAIM",
        since: claim.at,
        asset: { id: "99" },
        issue: null,
        entry: claim,
      },
    ],
  };
  const withNotes: Over = { ...MOD, assetRules: NOTES_ON };

  async function openClaims(over: Over = withNotes): Promise<void> {
    await open([marked], [], over);
    await click("mod-more");
    await answered("ToReview", queue);
  }

  it("lists this unit's claims, and Mark seen settles one", async () => {
    await openClaims();

    const claims = h.allByTestId("mod-claim");
    expect(claims).toHaveLength(1);
    expect(textOf(claims[0])).toContain("A rider says it works, 3 h ago");
    expect(textOf(claims[0])).toContain("Only moderators see this note: I rode it just now.");
    expect(describedBy("mod-mark-seen")).toBe("Only moderators see this note: I rode it just now.");
    expect(describedBy("mod-hide-note")).toBe("Only moderators see this note: I rode it just now.");
    await click("mod-mark-seen");
    const sent = await answered("ModerateEntry", { moderateAssetEntry: answer() });
    expect(sent["input"]).toEqual({ entryId: "r:claim" });
    await reread([marked], [], withNotes);
    await answered("ToReview", { assetModerationQueue: [] });
    expect(said()).toBe("Marked seen.");
    expect(h.allByTestId("mod-claim")).toHaveLength(0);
  });

  it("can hide the claim's note, which settles it too", async () => {
    await openClaims();
    await click("mod-hide-note");
    const sent = await answered("ModerateEntry", { moderateAssetEntry: answer() });
    expect(sent["input"]).toEqual({ entryId: "r:claim", hideNote: true });
    await reread([marked], [], withNotes);
    await answered("ToReview", { assetModerationQueue: [] });
  });

  it("shows no note text while notes are off", async () => {
    await openClaims(MOD);

    expect(h.root().textContent).not.toContain("I rode it just now.");
    expect(one("mod-hide-note")).toBeNull();
    expect(one("mod-mark-seen")).not.toBeNull();
  });
});

describe("accessibility", () => {
  it("has no axe violations with More open", async () => {
    await open([brokenLift({ openIssues: [timelineIssue({ needsReview: true })] })]);
    await click("mod-more");

    await expectNoAxeViolations(h.fixture);
  });
});
