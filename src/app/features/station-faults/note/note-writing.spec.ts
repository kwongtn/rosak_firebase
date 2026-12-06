/**
 * Writing notes (product spec 7.3, 7.7, 9.3; owner: every note control is absent while
 * `assetRules.notesEnabled` is false): with a report in the sheet or on the add-unit step, in the
 * team mark's "works" box, and added right after a vote from the row it was made on.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { expectNoAxeViolations } from "../../../../testing/axe";
import { faultAsset, faultIssue, unitStatus } from "../../../../testing/fault-fixtures";
import {
  RULES,
  board,
  createEquipment,
  result,
  textOf,
  type Harness,
} from "../../../../testing/fault-harness";
import type { FaultRules, UnitStatus } from "../data/fault.queries";
import { PENDING_SEND_KEY } from "../data/pending-send.util";

const NOW = new Date("2026-12-04T19:00:00+08:00");
const ON: FaultRules = { ...RULES, notesEnabled: true, noteMaxLength: 200 };

const MINE = { id: "r:mine", kind: "BROKEN" as const, at: "2026-12-04T18:59:00" };
const lift = faultAsset({ id: "a1", shortDescription: "KJ: Ticket level to platform 2" });
const brokenLift = unitStatus({
  asset: lift,
  code: "BROKEN_CONFIRMED",
  openIssues: [faultIssue()],
  viewerCanSayWorks: true,
});
/** The same lift once the rider's "Still broken" is on it and a note can go with it. */
const votedLift = unitStatus({
  ...brokenLift,
  myLastEntry: { ...MINE, viewerCanAddNote: true },
  viewerCanSayBroken: false,
  openIssues: [faultIssue({ mySide: "BROKEN", myLastEntry: { ...MINE, viewerCanAddNote: true } })],
});
const quietLift = unitStatus({
  asset: faultAsset({ id: "a2", shortDescription: "Ticket level to platform 1" }),
});
const markedLift = unitStatus({
  asset: faultAsset({ id: "a3", shortDescription: "Ticket level to platform 4" }),
  code: "TEAM_MAINTENANCE",
  teamMarkedAt: "2026-12-01T10:00:00",
  viewerCanSayWorks: true,
});
const UNITS = [brokenLift, quietLift, markedLift];

let h: Harness;
let rules: FaultRules;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  localStorage.clear();
  rules = ON;
});

afterEach(() => {
  h?.http.verify();
  vi.useRealTimers();
});

async function open(units: UnitStatus[] = UNITS): Promise<void> {
  h = createEquipment();
  await h.settle();
  await refreshed(units);
}

/** Answers a board read (the first, or the one after a write). */
async function refreshed(units: UnitStatus[] = UNITS, next = rules): Promise<void> {
  h.expectOp("StationBoard").flush({ data: board(units, { assetRules: next }) });
  await h.settle();
}

async function openSheetOn(assetId: string): Promise<void> {
  await h.click(h.byTestId("report-problem"));
  for (let i = 0; i < 20 && !h.byTestId("fault-sheet-title"); i++) await h.settle();
  await h.click(
    h.root().querySelector<HTMLElement>(`[data-testid="sheet-pick-unit"][data-unit="${assetId}"]`),
  );
}

const row = (id: string): HTMLElement =>
  h.root().querySelector<HTMLElement>(`[data-testid="unit-row"][data-unit="${id}"]`)!;
const inRow = (id: string, testId: string): HTMLElement | null =>
  row(id).querySelector<HTMLElement>(`[data-testid="${testId}"]`);
const sheetEl = (testId: string): HTMLElement | null =>
  h.byTestId("fault-sheet")!.querySelector<HTMLElement>(`[data-testid="${testId}"]`);

async function type(field: HTMLElement | null, text: string): Promise<void> {
  const area = field as HTMLTextAreaElement;
  area.value = text;
  area.dispatchEvent(new Event("input"));
  await h.settle();
}

function sent(name: string): Record<string, unknown> {
  return (h.expectOp(name).request.body as { variables: { input: Record<string, unknown> } })
    .variables.input;
}

describe("while ASSET_NOTES is off", () => {
  it("shows no note control anywhere, whatever the claim says", async () => {
    rules = { ...ON, notesEnabled: false };
    await open([votedLift, quietLift, markedLift]);
    expect(h.byTestId("add-note")).toBeNull();

    await h.click(inRow("a3", "vote-works"));
    expect(row("a3").querySelector('[data-testid="note-input"]')).toBeNull();

    await openSheetOn("a2");
    expect(sheetEl("note-input")).toBeNull();
    await h.click(sheetEl("sheet-back"));
    await h.click(sheetEl("sheet-not-listed"));
    expect(sheetEl("add-unit")).not.toBeNull();
    expect(sheetEl("note-input")).toBeNull();
  });

  it("shows no note control while reporting is paused", async () => {
    rules = { ...ON, enabled: false };
    await open([votedLift]);
    expect(h.byTestId("add-note")).toBeNull();
  });
});

describe("a note with a report (the report sheet)", () => {
  it("offers the box above Send, with its limit and who reads it", async () => {
    await open();
    await openSheetOn("a2");
    const field = sheetEl("note-input") as HTMLTextAreaElement;
    expect(textOf(field.labels![0])).toBe("Add a note (optional)");
    expect(textOf(sheetEl("sheet-unit"))).toContain(
      "Everyone can read this. No names or phone numbers.",
    );
    expect(field.getAttribute("maxlength")).toBe("200");
    expect(textOf(sheetEl("sheet-unit"))).toContain("0 of 200 characters");
    expect(
      field.compareDocumentPosition(sheetEl("sheet-send")!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await expectNoAxeViolations(h.fixture);
  });

  it("sends the note with the report", async () => {
    await open();
    await openSheetOn("a2");
    await type(sheetEl("note-input"), "Doors stay shut");
    await h.click(sheetEl("sheet-send"));
    expect(sent("ReportAssetProblem")).toEqual({
      assetId: "a2",
      note: "Doors stay shut",
      clientKey: expect.any(String),
    });
  });

  it("starts a new report without what was typed but never sent", async () => {
    await open();
    await openSheetOn("a2");
    await type(sheetEl("note-input"), "Doors stay shut");
    await h.click(h.byTestId("fault-sheet")!.querySelector<HTMLElement>('[aria-label="Close"]'));
    await openSheetOn("a2");
    expect((sheetEl("note-input") as HTMLTextAreaElement).value).toBe("");
  });

  it("sends no note that is only spaces or invisible characters", async () => {
    await open();
    await openSheetOn("a2");
    await type(sheetEl("note-input"), " ​ ");
    await h.click(sheetEl("sheet-send"));
    expect(sent("ReportAssetProblem")).not.toHaveProperty("note");
  });

  it("keeps a held note and offers to send without it", async () => {
    await open();
    await openSheetOn("a2");
    await type(sheetEl("note-input"), "Doors stay shut");
    await h.click(sheetEl("sheet-send"));
    h.expectOp("ReportAssetProblem").flush({
      data: { reportAssetProblem: result({ outcome: null, error: "NOTE_HELD", entryId: null }) },
    });
    await h.settle();
    await refreshed();

    expect(textOf(sheetEl("unit-status-line"))).toBe(
      "A note of yours was hidden, so you cannot add one for now. Send without a note.",
    );
    expect((sheetEl("note-input") as HTMLTextAreaElement).value).toBe("Doors stay shut");

    // Closing and opening again keeps what the server did not take.
    await h.click(sheetEl("sheet-back"));
    await h.click(h.byTestId("fault-sheet")!.querySelector<HTMLElement>('[aria-label="Close"]'));
    await openSheetOn("a2");
    expect((sheetEl("note-input") as HTMLTextAreaElement).value).toBe("Doors stay shut");

    await h.click(sheetEl("sheet-send-without-note"));
    expect(sent("ReportAssetProblem")).not.toHaveProperty("note");
  });

  it("says notes are switched off when a note is refused for that, and drops the box", async () => {
    await open();
    await openSheetOn("a2");
    await type(sheetEl("note-input"), "Doors stay shut");
    await h.click(sheetEl("sheet-send"));
    h.expectOp("ReportAssetProblem").flush({
      data: {
        reportAssetProblem: result({ outcome: null, error: "NOTE_REJECTED", entryId: null }),
      },
    });
    await h.settle();
    // Read again before the words: notes are now off.
    await refreshed(UNITS, { ...ON, notesEnabled: false });
    expect(textOf(sheetEl("unit-status-line"))).toBe(
      "Notes are switched off. Send again without one.",
    );
    expect(sheetEl("note-input")).toBeNull();
    await h.click(sheetEl("sheet-send"));
    expect(sent("ReportAssetProblem")).not.toHaveProperty("note");
  });

  it("offers a repeat's note on the claim the unit already has", async () => {
    await open();
    await openSheetOn("a2");
    await type(sheetEl("note-input"), "Doors stay shut");
    await h.click(sheetEl("sheet-send"));
    h.expectOp("ReportAssetProblem").flush({
      data: { reportAssetProblem: result({ outcome: "ALREADY_SENT", entryId: null }) },
    });
    await h.settle();
    // The unit holds the rider's earlier claim, and an open issue now.
    const claimed = unitStatus({
      ...quietLift,
      code: "REPORTED_BROKEN",
      myLastEntry: { ...MINE, viewerCanAddNote: true },
      openIssues: [
        faultIssue({ mySide: "BROKEN", myLastEntry: { ...MINE, viewerCanAddNote: true } }),
      ],
    });
    await refreshed([brokenLift, claimed, markedLift]);

    const form = sheetEl("add-note-form")!;
    expect(textOf(form)).toContain("Your note was not saved.");
    expect(form.querySelector("textarea")!.value).toBe("Doors stay shut");
    // The send's answer comes first, then the note it did not save.
    expect(
      sheetEl("unit-status-line")!.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

describe("a note added on the sheet's Sent step", () => {
  it("is offered for the report just sent, and answered there", async () => {
    await open();
    await openSheetOn("a2");
    await h.click(sheetEl("sheet-send"));
    h.expectOp("ReportAssetProblem").flush({
      data: { reportAssetProblem: result({ assetId: "a2", entryId: "r:mine" }) },
    });
    await h.settle();
    const claim = (canAdd: boolean): UnitStatus => {
      const mine = { ...MINE, viewerCanAddNote: canAdd };
      return unitStatus({
        ...quietLift,
        code: "REPORTED_BROKEN",
        myLastEntry: mine,
        openIssues: [faultIssue({ mySide: "BROKEN", myLastEntry: mine })],
      });
    };
    await refreshed([brokenLift, claim(true), markedLift]);

    await h.click(sheetEl("add-note"));
    await type(sheetEl("note-input"), "Doors stay shut");
    await h.click(sheetEl("send-note"));
    const write = h.expectOp("AddMyAssetNote");
    expect((write.request.body as { variables: unknown }).variables).toMatchObject({
      entryId: "r:mine",
      note: "Doors stay shut",
    });
    write.flush({ data: { addMyAssetNote: result({ entryId: "n:1" }) } });
    await h.settle();
    await refreshed([brokenLift, claim(false), markedLift]);

    expect(textOf(sheetEl("sheet-sent-text"))).toBe("Your note is added.");
    expect(sheetEl("add-note")).toBeNull();
    // The form had focus and is gone: Done takes it.
    expect(document.activeElement).toBe(sheetEl("sheet-done"));
  });
});

describe("a note added after a vote, from the row voted on", () => {
  it("is offered at once, and sent for that claim", async () => {
    await open([brokenLift]);
    expect(inRow("a1", "add-note")).toBeNull();
    await h.click(inRow("a1", "vote-broken"));
    h.expectOp("ReportAssetProblem").flush({
      data: { reportAssetProblem: result({ assetId: "a1", entryId: "r:mine" }) },
    });
    await h.settle();
    await refreshed([votedLift]);

    const button = inRow("a1", "add-note")!;
    expect(textOf(button)).toBe("Add a note");
    expect(button.getAttribute("aria-label")).toBe(
      "Add a note, lift KJ: Ticket level to platform 2",
    );
    await h.click(button);
    const field = inRow("a1", "note-input") as HTMLTextAreaElement;
    expect(document.activeElement).toBe(field);
    expect(textOf(inRow("a1", "add-note-form"))).toContain(
      "Everyone can read this. No names or phone numbers.",
    );
    await expectNoAxeViolations(h.fixture);

    await h.click(inRow("a1", "send-note"));
    expect(textOf(inRow("a1", "add-note-form"))).toContain("Write a note first.");
    expect(document.activeElement).toBe(field);

    await type(field, "Stuck at platform level");
    await h.click(inRow("a1", "send-note"));
    const write = h.expectOp("AddMyAssetNote");
    expect(write.request.body.variables).toEqual({
      entryId: "r:mine",
      note: "Stuck at platform level",
      clientKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    write.flush({ data: { addMyAssetNote: result() } });
    await h.settle();
    await refreshed([unitStatus({ ...votedLift, myLastEntry: MINE, openIssues: [faultIssue()] })]);

    expect(textOf(inRow("a1", "unit-status-line"))).toBe("Your note is added.");
    expect(inRow("a1", "add-note-form")).toBeNull();
    expect(inRow("a1", "add-note")).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
  });

  it("goes back to its button on Cancel", async () => {
    await open([votedLift]);
    await h.click(inRow("a1", "add-note"));
    await h.click(inRow("a1", "cancel-note"));
    expect(inRow("a1", "add-note-form")).toBeNull();
    expect(document.activeElement).toBe(inRow("a1", "add-note"));
  });

  it("drops the typed text and closes for the next account", async () => {
    await open([votedLift]);
    await h.click(inRow("a1", "add-note"));
    await type(inRow("a1", "note-input"), "mine");

    h.auth.user.set({ uid: "u2" });
    await h.settle();
    await refreshed([brokenLift]);
    expect(inRow("a1", "add-note-form")).toBeNull();

    // Even where the new account may add a note, nothing of the last one is in the box.
    document.dispatchEvent(new Event("visibilitychange"));
    await h.settle();
    await refreshed([votedLift]);
    await h.click(inRow("a1", "add-note"));
    expect((inRow("a1", "note-input") as HTMLTextAreaElement).value).toBe("");
  });
});

describe("a note on a team-marked unit's 'It works now'", () => {
  async function ask(): Promise<void> {
    await open();
    await h.click(inRow("a3", "vote-works"));
  }

  it("says only moderators see it, and goes with the claim", async () => {
    await ask();
    expect(textOf(row("a3"))).toContain("Only moderators see this note.");
    expect(textOf(row("a3"))).not.toContain("Everyone can read this");
    await type(inRow("a3", "note-input"), "Saw it running");
    await h.click(inRow("a3", "works-yes"));
    expect(sent("ReportAssetWorking")).toMatchObject({ assetId: "a3", note: "Saw it running" });
  });

  it("asks again with the text when the note is held, with a send without it", async () => {
    await ask();
    await type(inRow("a3", "note-input"), "Saw it running");
    await h.click(inRow("a3", "works-yes"));
    h.expectOp("ReportAssetWorking").flush({
      data: { reportAssetWorking: result({ outcome: null, error: "NOTE_HELD", entryId: null }) },
    });
    await h.settle();
    await refreshed();

    expect((inRow("a3", "note-input") as HTMLTextAreaElement).value).toBe("Saw it running");
    expect(textOf(inRow("a3", "unit-status-line"))).toContain("Send without a note.");
    await h.click(inRow("a3", "works-without-note"));
    expect(sent("ReportAssetWorking")).not.toHaveProperty("note");
  });
});

describe("a note for moderators that the claim can no longer take", () => {
  const NOT_SENT = "This changed. Check again. Your note was not sent.";
  /** A "broken" has landed on the team-marked lift: a "works" now is a vote on that issue. */
  const markedAndBroken = unitStatus({
    ...markedLift,
    openIssues: [faultIssue({ id: "i3" })],
    viewerCanSayBroken: true,
  });
  const answered = (error: "CHANGED" | "NOTE_HELD") => ({
    data: { reportAssetWorking: result({ outcome: null, error, entryId: null }) },
  });

  async function typed(): Promise<void> {
    await open();
    await h.click(inRow("a3", "vote-works"));
    await type(inRow("a3", "note-input"), "Saw it running");
  }

  async function reread(a3: UnitStatus, next = rules): Promise<void> {
    document.dispatchEvent(new Event("visibilitychange"));
    await h.settle();
    await refreshed([brokenLift, quietLift, a3], next);
  }

  /** The text, shown as not sent, with no box that everyone would read it from. */
  function expectKept(): void {
    const kept = textOf(inRow("a3", "note-unsaved"));
    expect(kept).toContain("Your note to the moderators has not been sent.");
    expect(kept).toContain("Saw it running");
    expect(inRow("a3", "note-input")).toBeNull();
  }

  it("is shown as not sent when the server refuses the claim: an issue had opened", async () => {
    await typed();
    await h.click(inRow("a3", "works-yes"));
    const write = h.expectOp("ReportAssetWorking");
    expect(write.request.body.variables.input).not.toHaveProperty("issueId");
    write.flush(answered("CHANGED"));
    await h.settle();
    // The rider has an earlier claim on that issue, which can take a note for everyone.
    const mine = { ...MINE, viewerCanAddNote: true };
    await refreshed([
      brokenLift,
      quietLift,
      unitStatus({
        ...markedAndBroken,
        myLastEntry: mine,
        openIssues: [faultIssue({ id: "i3", mySide: "BROKEN", myLastEntry: mine })],
      }),
    ]);

    expect(textOf(inRow("a3", "unit-status-line"))).toBe(NOT_SENT);
    expectKept();
    await expectNoAxeViolations(h.fixture);

    // The box for everyone opens empty, and the words for moderators stay apart from it.
    await h.click(inRow("a3", "add-note"));
    expect((inRow("a3", "note-input") as HTMLTextAreaElement).value).toBe("");
    expect(textOf(inRow("a3", "note-unsaved"))).toContain("Saw it running");

    const discard = inRow("a3", "discard-note")!;
    discard.focus();
    await h.click(discard);
    expect(inRow("a3", "note-unsaved")).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
  });

  it("is shown as not sent when a kept 'Not sent' claim is refused on Retry", async () => {
    const pending = {
      kind: "WORKS",
      stationId: "7",
      unitKey: "a3",
      unitText: "lift Ticket level to platform 4",
      assetType: "LIFT",
      tappedAt: NOW.getTime() - 600_000,
      input: {
        assetId: "a3",
        note: "Saw it running",
        clientKey: "11111111-1111-4111-8111-111111111111",
      },
    };
    localStorage.setItem(PENDING_SEND_KEY, JSON.stringify({ u1: { "7/a3": pending } }));
    await open([markedAndBroken]);
    await h.click(inRow("a3", "retry"));
    await h.click(inRow("a3", "works-yes"));
    const write = h.expectOp("ReportAssetWorking");
    expect(write.request.body.variables.input).toEqual(pending.input);
    write.flush(answered("CHANGED"));
    await h.settle();
    await refreshed([markedAndBroken]);

    expect(textOf(inRow("a3", "unit-status-line"))).toBe(NOT_SENT);
    expectKept();
    expect(localStorage.getItem(PENDING_SEND_KEY)).toBeNull();
  });

  it.each([
    ["an issue opens", markedAndBroken],
    ["the team mark is cleared", unitStatus({ asset: markedLift.asset })],
  ])("is not left out of the claim: nothing is sent when %s before 'Yes'", async (_, a3) => {
    await typed();
    await reread(a3);
    // Not pulled from under the typing.
    expect((inRow("a3", "note-input") as HTMLTextAreaElement).value).toBe("Saw it running");

    await h.click(inRow("a3", "works-yes"));
    h.http.expectNone(() => true);
    expect(inRow("a3", "works-question")).toBeNull();
    expect(textOf(inRow("a3", "unit-status-line"))).toBe(NOT_SENT);
    expectKept();
    expect(document.activeElement).not.toBe(document.body);
  });

  it("is not sent, and is not shown, when notes are switched off before 'Yes'", async () => {
    await typed();
    await reread(markedLift, { ...ON, notesEnabled: false });
    expect(inRow("a3", "note-input")).toBeNull();
    await h.click(inRow("a3", "works-yes"));

    h.http.expectNone(() => true);
    expect(textOf(inRow("a3", "unit-status-line"))).toBe(NOT_SENT);
    expect(textOf(row("a3"))).not.toContain("Saw it running");
  });

  it("is still shown after 'No, go back' once the box would not come back", async () => {
    await typed();
    await reread(markedAndBroken);
    await h.click(inRow("a3", "works-no"));

    expectKept();
    h.http.expectNone(() => true);
  });

  it("is still shown on the unit's row when the sheet leaves the question unanswered", async () => {
    await open();
    await openSheetOn("a3");
    const inSheet = (testId: string): HTMLElement | null =>
      sheetEl("sheet-unit")!.querySelector(`[data-testid="unit-row"] [data-testid="${testId}"]`);
    await h.click(inSheet("vote-works"));
    await type(inSheet("note-input"), "Saw it running");
    await reread(markedAndBroken);
    await h.click(sheetEl("sheet-back"));

    expectKept();
  });

  it("does not hold back a claim with nothing typed", async () => {
    await open();
    await h.click(inRow("a3", "vote-works"));
    await reread(markedAndBroken);
    await h.click(inRow("a3", "works-yes"));

    const input = sent("ReportAssetWorking");
    expect(input).toMatchObject({ assetId: "a3", issueId: "i3" });
    expect(input).not.toHaveProperty("note");
  });

  it("is not asked about again once refused with an issue open: it is shown instead", async () => {
    await typed();
    await h.click(inRow("a3", "works-yes"));
    h.expectOp("ReportAssetWorking").flush(answered("NOTE_HELD"));
    await h.settle();
    await refreshed([brokenLift, quietLift, markedAndBroken]);

    expect(inRow("a3", "works-question")).toBeNull();
    expectKept();
  });
});

describe("a note on the add-unit step", () => {
  const choose = (testId: string, label: string): Promise<void> =>
    h.click(
      h
        .allByTestId(testId)
        .find((input) => textOf(input.closest("label")) === label) as HTMLElement,
    );

  async function filled(note: string): Promise<void> {
    await open();
    await h.click(h.byTestId("report-problem"));
    for (let i = 0; i < 20 && !h.byTestId("fault-sheet-title"); i++) await h.settle();
    await h.click(sheetEl("sheet-not-listed"));
    await choose("add-kind", "Lift");
    await choose("add-level", "Street");
    await type(sheetEl("note-input"), note);
    await h.click(sheetEl("add-send"));
  }

  it("goes with the new unit, also as a different one", async () => {
    await filled("By the surau");
    h.expectOp("SimilarUnits").flush({ data: { similarAssets: [quietLift] } });
    await h.settle();
    await h.click(sheetEl("sheet-similar-no"));
    expect(sent("ReportAssetProblem")).toMatchObject({ note: "By the surau" });
  });

  it("moves to the listed unit's report on 'Yes, this one'", async () => {
    await filled("By the surau");
    h.expectOp("SimilarUnits").flush({ data: { similarAssets: [quietLift] } });
    await h.settle();
    await h.click(sheetEl("sheet-similar-yes"));
    expect((sheetEl("note-input") as HTMLTextAreaElement).value).toBe("By the surau");
  });

  // Retry sends the kept report, so a box edited meanwhile would show words that are not sent.
  it("has no note box while the report waits for Retry, and gives it back on Discard", async () => {
    await filled("By the surau");
    h.expectOp("SimilarUnits").flush({ data: { similarAssets: [] } });
    await h.settle();
    h.expectOp("ReportAssetProblem").error(new ProgressEvent("error"));
    await h.settle();
    expect(sheetEl("note-input")).toBeNull();

    await h.click(sheetEl("send-status-discard"));
    expect((sheetEl("note-input") as HTMLTextAreaElement).value).toBe("By the surau");
  });
});
