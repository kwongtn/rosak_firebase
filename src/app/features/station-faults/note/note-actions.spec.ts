/**
 * Flag and **Remove my note** on the unit page's notes (product spec 7.7, 8.4, 9.3, 9.4): who gets
 * each, what is sent, every answer worded, also while reporting is paused.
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
  fakeAuth,
  issuePage,
  textOf,
  unitBoardData,
  unitPageData,
  type FakeAuth,
  type UnitPageHarness,
} from "../../../../testing/fault-harness";
import { mytInstant } from "../../../../testing/naive-myt";
import type { AssetReportResult, FaultRules, TimelineEntry } from "../data/fault.queries";

const NOW = mytInstant("2026-12-04", "12:10:00");
const ON: FaultRules = { ...RULES, notesEnabled: true };
const LIFT = faultAsset({ id: "42", shortDescription: "KJ: Ticket level to platform 2" });
const CLAIM = "A rider says it's broken, 2 days ago";

const theirs = noteEntry({ id: "r:theirs", note: "The door sticks." });
const mine = noteEntry({
  id: "r:mine",
  at: "2026-12-02T09:00:00",
  isMine: true,
  note: "My note.",
});

let h: UnitPageHarness;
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

const boardWith = (entries: TimelineEntry[]) => {
  const issue = timelineIssue({ entries, oldest: entries.slice(0, 1).map(({ id }) => ({ id })) });
  const unit = unitPageStatus({
    asset: LIFT,
    code: "BROKEN_CONFIRMED",
    openIssues: [issue],
    viewerCanSayWorks: true,
  });
  return unitBoardData([unit], [issue], { assetRules: rules });
};

async function open(entries: TimelineEntry[], auth: FakeAuth = fakeAuth()): Promise<void> {
  h = await createUnitPage({ auth });
  await h.settle();
  h.expectOp("UnitPage").flush({ data: unitPageData() });
  await h.settle();
  await board(entries);
  // A board that says the feature is off reads the flag again (as the page does).
  if (!rules.enabled) {
    h.expectOp("AssetFlag").flush({ data: { assetRules: { enabled: true } } });
    await h.settle();
  }
}

async function board(entries: TimelineEntry[]): Promise<void> {
  h.expectOp("UnitBoard").flush({ data: boardWith(entries) });
  await h.settle();
}

const notes = (): HTMLElement[] => h.allByTestId("timeline-note");
const inNote = (at: number, testId: string): HTMLElement | null =>
  notes()[at].querySelector<HTMLElement>(`[data-testid="${testId}"]`);
const status = (at: number): string => textOf(inNote(at, "note-answer"));

function variables(name: string): Record<string, unknown> {
  return (h.expectOp(name).request.body as { variables: Record<string, unknown> }).variables;
}

async function answer(op: string, over: Partial<AssetReportResult>): Promise<void> {
  const field = op === "FlagAssetNote" ? "flagAssetNote" : "removeMyAssetNote";
  h.expectOp(op).flush({
    data: {
      [field]: {
        outcome: "RECORDED",
        error: null,
        joinedExisting: false,
        entryId: null,
        assetId: "42",
        similarAssetIds: [],
        ...over,
      },
    },
  });
  await h.settle();
}

async function choose(at: number, label: string): Promise<void> {
  const option = [...notes()[at].querySelectorAll("label")].find((l) => textOf(l) === label)!;
  option.querySelector("input")!.click();
  await h.settle();
}

describe("Flag", () => {
  it("is offered on other riders' shown notes only, and names what it flags", async () => {
    await open([
      theirs,
      mine,
      noteEntry({ id: "r:hidden", at: "2026-12-02T09:10:00", noteState: "HIDDEN", note: null }),
      noteEntry({ id: "r:gone", at: "2026-12-02T09:20:00", noteState: "REMOVED", note: null }),
      noteEntry({ id: "r:done", at: "2026-12-02T09:30:00", flaggedByMe: true }),
    ]);
    expect(notes().map((note) => !!note.querySelector('[data-testid="flag-note"]'))).toEqual([
      true,
      false,
      false,
      false,
      false,
    ]);
    const flag = inNote(0, "flag-note")!;
    expect(textOf(flag)).toBe("Flag");
    expect(flag.getAttribute("aria-label")).toBe(`Flag the note: ${CLAIM}`);
    const described = document.getElementById(flag.getAttribute("aria-describedby")!);
    expect(textOf(described)).toBe("The door sticks.");
    expect(textOf(inNote(4, "note-flagged"))).toBe("You flagged this note.");
    await expectNoAxeViolations(h.fixture);
  });

  it("is not offered signed out", async () => {
    await open([theirs], fakeAuth(false));
    expect(h.byTestId("flag-note")).toBeNull();
  });

  it("stays while reporting is paused", async () => {
    rules = { ...ON, enabled: false };
    await open([theirs, mine]);
    expect(inNote(0, "flag-note")).not.toBeNull();
    expect(inNote(1, "remove-note")).not.toBeNull();
  });

  it("asks why with native radios, and sends the reason chosen", async () => {
    await open([theirs]);
    await h.click(inNote(0, "flag-note"));
    const form = inNote(0, "flag-form")!;
    expect(textOf(form.querySelector("legend"))).toBe("Why are you flagging this note?");
    expect([...form.querySelectorAll("label")].map(textOf)).toEqual([
      "Names or describes a person",
      "Abusive",
      "Spam",
      "Wrong",
    ]);
    const radios = [...form.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    expect(radios).toHaveLength(4);
    expect(document.activeElement).toBe(radios[0]);
    await expectNoAxeViolations(h.fixture);

    await h.click(inNote(0, "send-flag"));
    expect(textOf(inNote(0, "flag-error"))).toBe("Choose why first.");
    expect(form.querySelector("fieldset")!.getAttribute("aria-describedby")).toBe(
      inNote(0, "flag-error")!.id,
    );
    h.http.expectNone(() => true);

    await choose(0, "Spam");
    await h.click(inNote(0, "send-flag"));
    expect(variables("FlagAssetNote")).toEqual({ entryId: "r:theirs", reason: "SPAM" });
  });

  it("sends one flag for a second tap while the first is on its way", async () => {
    await open([theirs]);
    await h.click(inNote(0, "flag-note"));
    await choose(0, "Spam");
    await h.click(inNote(0, "send-flag"));
    await h.click(inNote(0, "send-flag"));

    // `expectOp` fails on a second request.
    expect(variables("FlagAssetNote")).toEqual({ entryId: "r:theirs", reason: "SPAM" });
  });

  it("words the answer, takes its button away and reads the board again", async () => {
    await open([theirs]);
    await h.click(inNote(0, "flag-note"));
    await choose(0, "Wrong");
    await h.click(inNote(0, "send-flag"));
    await answer("FlagAssetNote", {});
    expect(status(0)).toBe("Flag sent. A moderator will check the note.");
    // The answer says it: not twice.
    expect(inNote(0, "note-flagged")).toBeNull();
    expect(inNote(0, "flag-note")).toBeNull();
    expect(inNote(0, "flag-form")).toBeNull();
    // The button that had focus went: it is on the answer.
    expect(document.activeElement).toBe(inNote(0, "note-answer"));
    // A flag can hide the note at once.
    await board([{ ...theirs, noteState: "HIDDEN", note: null, flaggedByMe: true }]);
    expect(textOf(inNote(0, "note-text"))).toBe("Note hidden");
    expect(status(0)).toBe("Flag sent. A moderator will check the note.");
  });

  it.each<[Partial<AssetReportResult>, string]>([
    [{ outcome: "ALREADY_SENT" }, "You already flagged this note."],
    [{ outcome: null, error: "ACCOUNT_TOO_NEW" }, "New accounts can flag after one day."],
    [{ outcome: null, error: "LIMIT_REACHED" }, "You have reached the daily limit."],
    [{ outcome: null, error: "CHANGED" }, "This changed. Check again."],
    [{ outcome: null, error: "BLOCKED" }, "This account cannot report equipment."],
  ])("words %o", async (over, text) => {
    await open([theirs]);
    await h.click(inNote(0, "flag-note"));
    await choose(0, "Abusive");
    await h.click(inNote(0, "send-flag"));
    await answer("FlagAssetNote", over);
    expect(status(0)).toBe(text);
    expect(inNote(0, "flag-form")).toBeNull();
    await board([theirs]);
  });

  it("keeps the question and the choice when no answer comes", async () => {
    await open([theirs]);
    await h.click(inNote(0, "flag-note"));
    await choose(0, "Abusive");
    await h.click(inNote(0, "send-flag"));
    h.expectOp("FlagAssetNote").error(new ProgressEvent("error"));
    await h.settle();
    expect(status(0)).toBe("Not sent. Check your connection and try again.");
    const abusive = [...notes()[0].querySelectorAll("input")][1];
    expect(abusive.checked).toBe(true);

    await h.click(inNote(0, "send-flag"));
    expect(variables("FlagAssetNote")).toEqual({ entryId: "r:theirs", reason: "ABUSE" });
    expect(status(0)).toBe("");
  });

  it("gives focus back on Cancel", async () => {
    await open([theirs]);
    await h.click(inNote(0, "flag-note"));
    await h.click(inNote(0, "cancel-flag"));
    expect(inNote(0, "flag-form")).toBeNull();
    expect(document.activeElement).toBe(inNote(0, "flag-note"));
  });

  it("keeps nothing of one account's flag for the next", async () => {
    await open([theirs]);
    await h.click(inNote(0, "flag-note"));
    await choose(0, "Spam");
    await h.click(inNote(0, "send-flag"));
    await answer("FlagAssetNote", {});
    await board([{ ...theirs, flaggedByMe: true }]);

    h.auth.user.set({ uid: "u2" });
    await h.settle();
    await board([theirs]);
    expect(inNote(0, "note-flagged")).toBeNull();
    expect(status(0)).toBe("");
    expect(inNote(0, "flag-note")).not.toBeNull();
  });
});

describe("a flag still on its way at sign-out", () => {
  it("shows nothing of it to whoever looks next", async () => {
    await open([theirs]);
    await h.click(inNote(0, "flag-note"));
    await choose(0, "Spam");
    await h.click(inNote(0, "send-flag"));
    const pending = h.expectOp("FlagAssetNote");
    h.auth.isLoggedIn.set(false);
    h.auth.user.set(null);
    await h.settle();
    await board([theirs]);
    pending.flush({
      data: { flagAssetNote: { outcome: "RECORDED", error: null } },
    });
    await h.settle();
    expect(status(0)).toBe("");
    expect(inNote(0, "note-flagged")).toBeNull();
    expect(h.byTestId("flag-note")).toBeNull();
  });
});

describe("Remove my note", () => {
  it("is offered on the viewer's own note while shown or hidden", async () => {
    await open([
      mine,
      { ...mine, id: "r:mh", at: "2026-12-02T09:10:00", noteState: "HIDDEN", note: null },
      { ...mine, id: "r:mr", at: "2026-12-02T09:20:00", noteState: "REMOVED", note: null },
      { ...theirs, at: "2026-12-02T09:30:00" },
    ]);
    expect(notes().map((note) => !!note.querySelector('[data-testid="remove-note"]'))).toEqual([
      true,
      true,
      false,
      false,
    ]);
    const button = inNote(0, "remove-note")!;
    expect(textOf(button)).toBe("Remove my note");
    expect(button.getAttribute("aria-label")).toBe(`Remove my note: ${CLAIM}`);
  });

  it("asks first, then removes it and says so", async () => {
    await open([mine]);
    await h.click(inNote(0, "remove-note"));
    const question = inNote(0, "remove-question")!;
    expect(textOf(question)).toBe("Remove your note? You cannot undo this. Your report stays.");
    expect(document.activeElement).toBe(question);
    await expectNoAxeViolations(h.fixture);

    await h.click(inNote(0, "keep-note"));
    expect(inNote(0, "remove-question")).toBeNull();
    expect(document.activeElement).toBe(inNote(0, "remove-note"));

    await h.click(inNote(0, "remove-note"));
    await h.click(inNote(0, "confirm-remove"));
    expect(variables("RemoveMyAssetNote")).toEqual({ entryId: "r:mine" });
  });

  it("sends one removal for a second tap on 'Yes, remove it'", async () => {
    await open([mine]);
    await h.click(inNote(0, "remove-note"));
    await h.click(inNote(0, "confirm-remove"));
    await h.click(inNote(0, "confirm-remove"));

    expect(variables("RemoveMyAssetNote")).toEqual({ entryId: "r:mine" });
  });

  it("shows 'Note removed' as soon as the server has it", async () => {
    await open([mine]);
    await h.click(inNote(0, "remove-note"));
    await h.click(inNote(0, "confirm-remove"));
    await answer("RemoveMyAssetNote", {});
    expect(textOf(inNote(0, "note-text"))).toBe("Note removed");
    expect(status(0)).toBe("Your note is removed.");
    expect(inNote(0, "remove-note")).toBeNull();
    expect(document.activeElement).toBe(inNote(0, "note-answer"));
    await board([{ ...mine, noteState: "REMOVED", note: null }]);
    expect(textOf(inNote(0, "note-text"))).toBe("Note removed");
  });

  it("keeps the question when no answer comes", async () => {
    await open([mine]);
    await h.click(inNote(0, "remove-note"));
    await h.click(inNote(0, "confirm-remove"));
    h.expectOp("RemoveMyAssetNote").error(new ProgressEvent("error"));
    await h.settle();
    expect(status(0)).toBe("Not removed. Check your connection and try again.");
    expect(inNote(0, "confirm-remove")).not.toBeNull();
    expect(textOf(inNote(0, "note-text"))).toBe("My note.");
  });

  it("says when the server will not", async () => {
    await open([mine]);
    await h.click(inNote(0, "remove-note"));
    await h.click(inNote(0, "confirm-remove"));
    await answer("RemoveMyAssetNote", { outcome: null, error: "CHANGED" });
    expect(status(0)).toBe("This changed. Check again.");
    expect(textOf(inNote(0, "note-text"))).toBe("My note.");
    await board([mine]);
  });

  it("holds for a note read with Show older issues, which no re-read renews", async () => {
    const closed = (id: string, day: string, entries: TimelineEntry[] = []) =>
      timelineIssue({
        id,
        state: "RESOLVED",
        resolution: "RIDERS",
        openedAt: `2026-11-${day}T08:00:00`,
        closedAt: `2026-11-${day}T09:00:00`,
        entries,
      });
    const firstPage = () => {
      const open1 = timelineIssue();
      const unit = unitPageStatus({ asset: LIFT, code: "BROKEN_CONFIRMED", openIssues: [open1] });
      return unitBoardData([unit], [open1, closed("i2", "20")], {
        assetRules: rules,
        hasNextPage: true,
      });
    };
    h = await createUnitPage();
    await h.settle();
    h.expectOp("UnitPage").flush({ data: unitPageData() });
    await h.settle();
    h.expectOp("UnitBoard").flush({ data: firstPage() });
    await h.settle();
    await h.click(h.byTestId("earlier-issues-more"));
    const old = closed("i0", "01", [{ ...mine, at: "2026-11-01T08:00:00" }]);
    h.expectOp("UnitIssues").flush({ data: { assetIssues: issuePage([old]) } });
    await h.settle();

    await h.click(inNote(0, "remove-note"));
    await h.click(inNote(0, "confirm-remove"));
    await answer("RemoveMyAssetNote", {});
    h.expectOp("UnitBoard").flush({ data: firstPage() });
    await h.settle();
    expect(textOf(inNote(0, "note-text"))).toBe("Note removed");
    expect(status(0)).toBe("Your note is removed.");
  });
});
