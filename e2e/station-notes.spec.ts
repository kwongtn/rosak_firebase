/**
 * Public notes and flags in a real browser (product spec 7.3, 7.7, 8.4, 9.2, 9.4; phase 1b): a
 * note with a report and after a vote, the notes under their phases with the disclaimer, Flag and
 * Remove my note, and nothing of notes while `ASSET_NOTES` is off. axe on each.
 */
import { noteEntry } from "../src/testing/fault-fixtures";
import { loginAs } from "./helpers/auth";
import { expectNoNewAxeViolations } from "./helpers/axe";
import {
  configureMock,
  expect,
  recordedCalls,
  routeGraphQLToMock,
  test,
} from "./helpers/mock-graphql";
import {
  board,
  brokenLift,
  KJ_LIFT,
  klAgo,
  openStation,
  openTimeline,
  quietLift,
  result,
  row,
  RULES,
  stationStubs,
  unitPageStatus,
  unitStubs,
} from "./helpers/station";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const NOTES_ON = { ...RULES, notesEnabled: true };
// The app chrome's own two defects, as in e2e/station-a11y.spec.ts.
const KNOWN_AXE = ["region"];
const ACCOUNT_TRAY = "div[app-nav-icon-tray]";

/** The open issue of product spec 9.2 with a note of another rider, one of this one and a hidden. */
function notedIssue() {
  const entries = [
    noteEntry({ id: "r:1", at: klAgo(50 * 60), note: "The door does not close." }),
    noteEntry({ id: "r:2", at: klAgo(48 * 60), isMine: true, note: "Staff say a part is due." }),
    noteEntry({ id: "r:3", at: klAgo(47 * 60), noteState: "HIDDEN", note: null }),
  ];
  return { ...openTimeline(), entries, oldest: [{ id: "r:1" }] };
}

function unitWithNotes(rules = NOTES_ON, over: Record<string, unknown> = {}) {
  const issue = notedIssue();
  const unit = unitPageStatus({
    asset: KJ_LIFT,
    code: "BROKEN_CONFIRMED",
    openIssues: [issue],
    viewerCanSayWorks: true,
  });
  const stubs = unitStubs(unit, [issue], false, over);
  return { ...stubs, UnitBoard: { ...(stubs["UnitBoard"] as object), assetRules: rules } };
}

async function calls(name: string) {
  return (await recordedCalls()).filter((call) => call.operationName === name);
}

test.beforeEach(async ({ page }) => {
  await routeGraphQLToMock(page);
});

test("shows notes under their phase, with the disclaimer, to anyone", async ({ page }) => {
  await configureMock(unitWithNotes());
  await page.goto("/station/7/unit/42");

  const happened = page.getByTestId("unit-what-happened");
  await expect(
    happened.getByRole("heading", { name: "Notes are written by riders" }),
  ).toBeVisible();
  await happened.getByRole("button", { name: "About rider notes" }).click();
  await expect(page.getByTestId("notes-disclaimer")).toContainText(
    "Riders write these notes. We do not check them before they appear, and they may be wrong.",
  );

  const phases = happened.locator("ol > li");
  await expect(phases.nth(0).getByTestId("note-claim")).toHaveText(
    "A rider says it's broken, 2 days ago:",
  );
  await expect(phases.nth(0).getByTestId("note-text")).toHaveText("The door does not close.");
  await expect(phases.nth(1).getByTestId("note-text")).toHaveText([
    "Staff say a part is due.",
    "Note hidden",
  ]);
  // Signed out: nothing to flag or remove.
  await expect(page.getByTestId("flag-note")).toHaveCount(0);
  await expect(page.getByTestId("remove-note")).toHaveCount(0);
  await expectNoNewAxeViolations(page, "unit page with notes", KNOWN_AXE);
});

test("shows nothing of notes while ASSET_NOTES is off, signed in too", async ({ page }) => {
  await loginAs(page);
  await configureMock(unitWithNotes(RULES));
  await page.goto("/station/7/unit/42");

  await expect(page.getByTestId("unit-what-happened").locator("ol > li")).toHaveCount(4);
  await expect(page.getByTestId("vote-buttons")).toBeVisible();
  await expect(page.getByTestId("notes-heading")).toHaveCount(0);
  await expect(page.getByTestId("timeline-notes")).toHaveCount(0);
  await expect(page.getByTestId("flag-note")).toHaveCount(0);
  await expect(page.getByText("The door does not close.")).toHaveCount(0);
});

test.describe("a signed-in rider", () => {
  let token: string;
  test.beforeEach(async ({ page }) => {
    token = await loginAs(page);
  });

  test("flags another rider's note and removes their own", async ({ page }) => {
    await configureMock(
      unitWithNotes(NOTES_ON, {
        FlagAssetNote: { flagAssetNote: result({ entryId: "r:1" }) },
        RemoveMyAssetNote: { removeMyAssetNote: result({ entryId: "r:2" }) },
      }),
    );
    await page.goto("/station/7/unit/42");

    const notes = page.getByTestId("timeline-note");
    const theirs = notes.nth(0);
    await theirs.getByRole("button", { name: /^Flag the note: A rider says it's broken/ }).click();
    await expect(theirs.getByRole("radio", { name: "Names or describes a person" })).toBeFocused();
    await expectNoNewAxeViolations(page, "the flag question", KNOWN_AXE, ACCOUNT_TRAY);
    await theirs.getByRole("radio", { name: "Spam" }).check();
    await theirs.getByRole("button", { name: "Send flag" }).click();
    await expect(theirs.getByTestId("note-answer")).toHaveText(
      "Flag sent. A moderator will check the note.",
    );
    await expect(theirs.getByTestId("flag-note")).toHaveCount(0);
    expect((await calls("FlagAssetNote")).map((c) => [c.variables, c.authKey])).toEqual([
      [{ entryId: "r:1", reason: "SPAM" }, token],
    ]);

    const mine = notes.nth(1);
    await mine.getByRole("button", { name: /^Remove my note: / }).click();
    await expect(mine.getByTestId("remove-question")).toBeFocused();
    await expectNoNewAxeViolations(page, "the remove question", KNOWN_AXE, ACCOUNT_TRAY);
    await mine.getByRole("button", { name: "Yes, remove it" }).click();
    await expect(mine.getByTestId("note-text")).toHaveText("Note removed");
    await expect(mine.getByTestId("note-answer")).toHaveText("Your note is removed.");
    expect((await calls("RemoveMyAssetNote")).map((c) => [c.variables, c.authKey])).toEqual([
      [{ entryId: "r:2" }, token],
    ]);
  });

  test("sends a note with a report, and adds one after a vote", async ({ page }) => {
    const mine = { id: "v:1", kind: "BROKEN" as const, at: klAgo(1), viewerCanAddNote: true };
    const [issue] = brokenLift().openIssues;
    const voted = brokenLift({
      openIssues: [{ ...issue, mySide: "BROKEN", myLastEntry: mine }],
      myLastEntry: mine,
      viewerCanSayBroken: false,
    });
    const units = [voted, quietLift()];
    await configureMock(
      stationStubs(units, {
        StationBoard: board(units, { assetRules: NOTES_ON }),
        ReportAssetProblem: { reportAssetProblem: result() },
        AddMyAssetNote: { addMyAssetNote: result({ entryId: "n:1" }) },
      }),
    );
    await openStation(page);

    await row(page, "43").getByTestId("report-broken").click();
    const sheet = page.getByRole("dialog");
    await sheet.getByLabel("Add a note (optional)").fill("The doors stay shut.");
    await expect(
      sheet.getByText("Everyone can read this. No names or phone numbers."),
    ).toBeVisible();
    await expect(sheet.getByText("20 of 280 characters")).toBeVisible();
    await expectNoNewAxeViolations(page, "the report sheet with its note", KNOWN_AXE, ACCOUNT_TRAY);
    await sheet.getByTestId("sheet-send").click();
    await expect(sheet.getByTestId("sheet-sent")).toBeVisible();
    expect((await calls("ReportAssetProblem")).map((c) => c.variables)).toEqual([
      {
        input: {
          assetId: "43",
          note: "The doors stay shut.",
          clientKey: expect.stringMatching(UUID),
        },
      },
    ]);
    await sheet.getByTestId("sheet-done").click();

    const lift = row(page, "42");
    await lift.getByRole("button", { name: /^Add a note, / }).click();
    await expect(lift.getByLabel("Your note")).toBeFocused();
    await lift.getByLabel("Your note").fill("Out since this morning.");
    await expectNoNewAxeViolations(page, "adding a note after a vote", KNOWN_AXE, ACCOUNT_TRAY);
    await lift.getByRole("button", { name: /^Send note, / }).click();
    await expect(lift.getByTestId("unit-status-line")).toHaveText("Your note is added.");
    expect((await calls("AddMyAssetNote")).map((c) => [c.variables, c.authKey])).toEqual([
      [
        {
          entryId: "v:1",
          note: "Out since this morning.",
          clientKey: expect.stringMatching(UUID),
        },
        token,
      ],
    ]);
  });
});
