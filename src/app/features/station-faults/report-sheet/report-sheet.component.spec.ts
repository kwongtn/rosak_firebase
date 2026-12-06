import { By } from "@angular/platform-browser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { expectNoAxeViolations } from "../../../../testing/axe";
import { faultAsset, faultIssue, unitStatus } from "../../../../testing/fault-fixtures";
import {
  board,
  createEquipment,
  fakeAuth,
  result,
  textOf,
  type Harness,
} from "../../../../testing/fault-harness";
import type { UnitStatus } from "../data/fault.queries";
import { ReportSheetComponent } from "./report-sheet.component";

const NOW = new Date("2026-12-04T19:00:00+08:00");

const brokenLift = unitStatus({
  asset: faultAsset({ id: "a1", lineId: "4", shortDescription: "KJ: Ticket level to platform 2" }),
  code: "BROKEN_CONFIRMED",
  openIssues: [faultIssue()],
  viewerCanSayWorks: true,
});
const quietLift = unitStatus({
  asset: faultAsset({ id: "a2", lineId: "9", shortDescription: "Ticket level to platform 1" }),
});
const quietEscalator = unitStatus({
  asset: faultAsset({
    id: "e1",
    assetType: "ESCALATOR",
    shortDescription: "Street to ticket level",
  }),
});
const UNITS = [quietEscalator, quietLift, brokenLift];

let h: Harness;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  localStorage.clear();
});

afterEach(() => {
  h?.http.verify();
  vi.useRealTimers();
});

async function openSheet(units: UnitStatus[] = UNITS, auth = fakeAuth()): Promise<void> {
  h = createEquipment({ auth });
  await h.settle();
  h.expectOp("StationBoard").flush({ data: board(units) });
  await h.settle();
  await h.click(h.byTestId(units.length > 0 ? "report-problem" : "report-broken-one"));
  await h.settle();
  // The sheet is a @defer block: the first open in a file can take more settles on a busy machine
  // (the full suite once failed here with "the sheet is not open").
  for (let i = 0; i < 20 && !h.byTestId("fault-sheet-title"); i++) await h.settle();
}

function title(): HTMLElement {
  const el = h.byTestId("fault-sheet-title");
  if (!el) throw new Error("the sheet is not open");
  return el;
}

function pick(assetId: string): Promise<void> {
  return h.click(
    h.root().querySelector<HTMLElement>(`[data-testid="sheet-pick-unit"][data-unit="${assetId}"]`),
  );
}

/** A keyboard user's tap: the button has focus when it is pressed. */
async function press(el: Element | null): Promise<void> {
  (el as HTMLElement | null)?.focus();
  await h.click(el as HTMLElement | null);
}

/** Answers the board read a write's refresh sends. */
async function refreshed(units: UnitStatus[] = UNITS): Promise<void> {
  h.expectOp("StationBoard").flush({ data: board(units) });
  await h.settle();
}

describe("ReportSheetComponent: Which one?", () => {
  it("opens on the station's list, heading focused, lifts first and Trapped on top", async () => {
    await openSheet();

    expect(textOf(title())).toBe("Report at Pasar Seni");
    expect(document.activeElement).toBe(title());
    const units = h.allByTestId("sheet-pick-unit").map(textOf);
    expect(units).toEqual([
      "Lift · KJ: Ticket level to platform 2 Broken, confirmed",
      "Lift · Ticket level to platform 1 No current reports",
      "Escalator · Street to ticket level No current reports",
    ]);
    expect(
      h
        .byTestId("sheet-pick")
        ?.closest("[hlmsheetbody]")
        ?.querySelector('[data-testid="trapped-toggle"]'),
    ).not.toBeNull();
    expect(h.byTestId("sheet-not-listed")).not.toBeNull();
    await expectNoAxeViolations(h.fixture);
  });
});

describe("ReportSheetComponent: a unit named after its class", () => {
  const named = unitStatus({
    asset: faultAsset({ id: "n1", shortDescription: "Lift, entrance D" }),
  });

  it("does not say 'Lift' twice in the list, or on 'Yes, this one'", async () => {
    await openSheet([named]);
    expect(h.allByTestId("sheet-pick-unit").map(textOf)).toEqual([
      "Lift, entrance D No current reports",
    ]);

    await h.click(h.byTestId("sheet-not-listed"));
    await h.click(
      [...h.allByTestId("add-kind")]
        .map((input) => input.closest("label")!)
        .find((label) => textOf(label) === "Lift")!,
    );
    await h.click(
      [...h.allByTestId("add-level")]
        .map((input) => input.closest("label")!)
        .find((label) => textOf(label) === "Not sure")!,
    );
    await h.click(h.byTestId("add-send"));
    h.expectOp("SimilarUnits").flush({ data: { similarAssets: [named] } });
    await h.settle();
    expect(textOf(h.allByTestId("sheet-similar-unit")[0])).toContain("Lift, entrance D");
    expect(textOf(h.allByTestId("sheet-similar-unit")[0])).not.toContain("Lift · Lift");
    expect(h.byTestId("sheet-similar-yes")!.getAttribute("aria-label")).toBe(
      "Yes, this one: Lift, entrance D",
    );
  });
});

describe("ReportSheetComponent: telling twins apart", () => {
  it("shows 'how to find it' under units that would otherwise share a name", async () => {
    const twin = (id: string, hint: string): UnitStatus =>
      unitStatus({
        asset: faultAsset({
          id,
          shortDescription: "Ticket level to platform 1",
          longDescription: hint,
        }),
      });
    const unique = unitStatus({
      asset: faultAsset({
        id: "a7",
        shortDescription: "Street to ticket level",
        longDescription: "By the stairs",
      }),
    });
    await openSheet([
      twin("a5", "Beside the ticket machines"),
      twin("a6", "Near entrance B"),
      unique,
    ]);

    const hints = h
      .allByTestId("sheet-pick-unit")
      .map((button) => textOf(button.querySelector('[data-testid="sheet-pick-hint"]')));
    expect(hints).toEqual(["Beside the ticket machines", "Near entrance B", ""]);
  });
});

describe("ReportSheetComponent: a listed unit", () => {
  it("keeps Yes away from the thumb when It works now stands alone (spec 7.4)", async () => {
    const marked = unitStatus({
      asset: faultAsset({ id: "a3", lineId: "4", shortDescription: "Ticket level to platform 4" }),
      code: "TEAM_MAINTENANCE",
      teamMarkedAt: "2026-12-01T10:00:00",
      viewerCanSayWorks: true,
    });
    await openSheet([marked]);
    await pick("a3");
    const unit = h.byTestId("sheet-unit")!;

    await h.click(unit.querySelector<HTMLElement>('[data-testid="vote-works"]'));

    // The only button was on the left: "No" takes its place.
    const question = unit.querySelector('[data-testid="works-question"]')!;
    const answers = question.parentElement!.querySelectorAll("button");
    expect([...answers].map(textOf)).toEqual(["No, go back", "Yes, it works"]);
  });

  it("keeps the answers in place when a re-read opens a breakdown under the question", async () => {
    const marked = unitStatus({
      asset: faultAsset({ id: "a3", lineId: "4", shortDescription: "Ticket level to platform 4" }),
      code: "TEAM_MAINTENANCE",
      teamMarkedAt: "2026-12-01T10:00:00",
      viewerCanSayWorks: true,
    });
    await openSheet([marked]);
    await pick("a3");
    const unit = h.byTestId("sheet-unit")!;
    await h.click(unit.querySelector<HTMLElement>('[data-testid="vote-works"]'));

    // The rider switches apps and back; meanwhile someone reported this lift broken.
    document.dispatchEvent(new Event("visibilitychange"));
    await h.settle();
    h.expectOp("StationBoard").flush({
      data: board([{ ...marked, openIssues: [faultIssue()] }]),
    });
    await h.settle();

    // A tap meant as "No" must not land on "Yes".
    const question = unit.querySelector('[data-testid="works-question"]')!;
    const answers = question.parentElement!.querySelectorAll("button");
    expect([...answers].map(textOf)).toEqual(["No, go back", "Yes, it works"]);
  });

  it("reports a lift in two taps, then shows Sent with the operator and Undo", async () => {
    await openSheet();
    await pick("a2");

    expect(textOf(title())).toBe("Report this lift as not working");
    expect(document.activeElement).toBe(title());
    expect(textOf(h.byTestId("sheet-lift-only"))).toBe(
      "Faults that do not stop you using it cannot be reported yet.",
    );
    const send = h.byTestId("sheet-send")!;
    expect(textOf(send)).toBe("Send: not working");

    await h.click(send);
    const sent = h.expectOp("ReportAssetProblem");
    expect(sent.request.body.variables.input).toEqual({
      assetId: "a2",
      clientKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    sent.flush({ data: { reportAssetProblem: result({ assetId: "a2", entryId: "r:x" }) } });
    await h.settle();
    await refreshed();

    expect(textOf(title())).toBe("Sent");
    expect(document.activeElement).toBe(title());
    expect(textOf(h.byTestId("sheet-sent-text"))).toBe(
      "Sent. Your report is on the Pasar Seni page.",
    );
    const tell = h.byTestId("sheet-sent")!.querySelector('[data-testid="operator-contact"]');
    expect(textOf(tell)).toContain("This site does not send your report to the operator.");
    expect(textOf(tell)).toContain("Tell Rapid KL (6am to midnight daily):");
    // The hours are said once, and the number stays for a rider who cannot tap **Call**.
    expect(textOf(tell).match(/6am to midnight daily/g)).toHaveLength(1);
    expect(textOf(tell)).toContain("03-7885 2585");

    await press(h.byTestId("sheet-undo"));
    const undo = h.expectOp("RetractAssetEntry");
    expect(undo.request.body.variables).toEqual({ entryId: "r:x" });
    undo.flush({ data: { retractAssetEntry: result({ entryId: null }) } });
    await h.settle();
    await refreshed();
    expect(textOf(h.byTestId("sheet-sent-text"))).toBe("Undone. Your report was removed.");
    expect(h.byTestId("sheet-undo")).toBeNull();
    // Nothing was sent after all: neither the title nor "Tell Rapid KL" may say it was.
    expect(textOf(title())).toBe("Undone");
    expect(h.byTestId("sheet-sent")!.querySelector('[data-testid="operator-contact"]')).toBeNull();
    expect(document.activeElement).toBe(h.byTestId("sheet-done"));

    await h.click(h.byTestId("sheet-done"));
    expect(h.byTestId("fault-sheet")?.querySelector("[role='dialog']")).toBeNull();
  });

  it("keeps 'Sent' and the operator to tell when the Undo is refused", async () => {
    await openSheet();
    await pick("a2");
    await h.click(h.byTestId("sheet-send"));
    h.expectOp("ReportAssetProblem").flush({
      data: { reportAssetProblem: result({ assetId: "a2", entryId: "r:x" }) },
    });
    await h.settle();
    await refreshed();

    await h.click(h.byTestId("sheet-undo"));
    h.expectOp("RetractAssetEntry").flush({
      data: { retractAssetEntry: result({ outcome: null, error: "UNDO_EXPIRED" }) },
    });
    await h.settle();
    await refreshed();

    expect(textOf(title())).toBe("Sent");
    expect(textOf(h.byTestId("sheet-sent-text"))).toBe("Undo is only possible for 15 minutes.");
    expect(
      h.byTestId("sheet-sent")!.querySelector('[data-testid="operator-contact"]'),
    ).not.toBeNull();
  });

  it("asks an escalator's problem, and moves focus to the choice when it is missing", async () => {
    await openSheet();
    await pick("e1");

    expect(textOf(title())).toBe("Report this escalator");
    expect(
      h
        .byTestId("sheet-unit")
        ?.closest("[hlmsheetbody]")
        ?.querySelector('[data-testid="trapped-toggle"]'),
    ).toBeNull();
    const send = h.byTestId("sheet-send")!;
    expect(textOf(send)).toBe("Send report");

    await h.click(send);
    h.http.expectNone((r) => r.body?.query?.includes("mutation"));
    expect(textOf(h.root().querySelector("#fault-sheet-problem-error"))).toBe(
      "Choose what is wrong with it.",
    );
    const choices = h.allByTestId("sheet-problem") as HTMLInputElement[];
    expect(document.activeElement).toBe(choices[0]);
    expect(choices.map((choice) => textOf(choice.closest("label")))).toEqual([
      "Stopped, can be walked",
      "Closed off",
    ]);

    await h.click(choices[1]);
    await h.click(h.byTestId("sheet-send"));
    const sent = h.expectOp("ReportAssetProblem");
    expect(sent.request.body.variables.input).toMatchObject({
      assetId: "e1",
      problem: "CLOSED_OFF",
    });
    sent.flush({ data: { reportAssetProblem: result({ assetId: "e1" }) } });
    await h.settle();
    await refreshed();
    expect(textOf(title())).toBe("Sent");
  });

  it("shows the vote buttons for a unit with an open issue, and goes to Sent after 'Still broken'", async () => {
    await openSheet();
    await pick("a1");

    const sheetRow = h.byTestId("sheet-unit")!;
    expect(sheetRow.querySelector('[data-testid="sheet-send"]')).toBeNull();
    // History would leave the open sheet: only the page's rows have it.
    expect(sheetRow.querySelector('[data-testid="unit-history"]')).toBeNull();
    const broken = sheetRow.querySelector<HTMLElement>('[data-testid="vote-broken"]')!;
    expect(textOf(broken)).toBe("Still broken · 4");
    await h.click(broken);
    h.expectOp("ReportAssetProblem").flush({
      data: { reportAssetProblem: result({ joinedExisting: true }) },
    });
    await h.settle();
    await refreshed();
    expect(textOf(title())).toBe("Sent");
    expect(textOf(h.byTestId("sheet-sent-text"))).toBe("Sent. Your report is counted.");
  });

  describe("the plate number under More details (spec 6.3, 9.2)", () => {
    const LABEL = "Is there a number on a plate or sticker? Copy it exactly";
    const HINT =
      "It may be marked PMA. Look on or near the unit. Never get into a lift that is not working to look for it.";

    function typePlate(text: string): Promise<void> {
      const box = h.byTestId("plate-number") as HTMLInputElement;
      box.value = text;
      box.dispatchEvent(new Event("input"));
      return h.settle();
    }

    it("sends what the rider copied with the report, and again on Retry", async () => {
      await openSheet();
      await pick("a2");
      const toggle = h.byTestId("sheet-more-toggle")!;
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      await h.click(toggle);
      const box = h.byTestId("plate-number")!;
      const field = box.closest("div")!;
      expect(textOf(field.querySelector("label"))).toBe(LABEL);
      expect(textOf(field)).toContain(HINT);
      expect(textOf(field)).toContain("Only moderators see this.");
      expect(box.getAttribute("aria-describedby")?.split(" ")).toHaveLength(2);

      await typePlate(" PMA KL 1234 ");
      await h.click(h.byTestId("sheet-send"));
      const first = h.expectOp("ReportAssetProblem");
      expect(first.request.body.variables.input).toEqual({
        assetId: "a2",
        labelSeen: "PMA KL 1234",
        clientKey: expect.any(String),
      });
      first.error(new ProgressEvent("error"));
      await h.settle();

      await h.click(h.byTestId("sheet-unit")!.querySelector<HTMLElement>('[data-testid="retry"]'));
      const again = h.expectOp("ReportAssetProblem");
      expect(again.request.body.variables.input).toEqual(first.request.body.variables.input);
      again.flush({ data: { reportAssetProblem: result({ assetId: "a2" }) } });
      await h.settle();
      await refreshed();
    });

    it("is not offered for a unit that already shows a number", async () => {
      const numbered = unitStatus({
        asset: faultAsset({
          id: "a8",
          shortDescription: "Street to ticket level",
          officialid: "L2",
        }),
      });
      await openSheet([numbered]);
      await pick("a8");
      expect(h.byTestId("sheet-more-toggle")).toBeNull();
      expect(h.byTestId("plate-number")).toBeNull();
    });

    it("refuses more than 120 characters, naming the count, and focuses the box", async () => {
      await openSheet();
      await pick("a2");
      await h.click(h.byTestId("sheet-more-toggle"));
      await typePlate("x".repeat(121));
      await h.click(h.byTestId("sheet-send"));
      h.http.expectNone((r) => r.body?.query?.includes("mutation"));
      expect(textOf(h.byTestId("sheet-unit"))).toContain("Use at most 120 characters (121 now).");
      expect(document.activeElement).toBe(h.byTestId("plate-number"));
    });
  });

  it("reads 'Sign in and send' for a signed-out rider", async () => {
    await openSheet(UNITS, fakeAuth(false));
    await pick("a2");
    expect(textOf(h.byTestId("sheet-send"))).toBe("Sign in and send");
  });

  it("says the chosen unit is no longer listed once the server and the board drop it", async () => {
    await openSheet();
    await pick("a2");
    await press(h.byTestId("sheet-send"));
    h.expectOp("ReportAssetProblem").flush({
      data: { reportAssetProblem: result({ outcome: null, error: "UNIT_GONE", entryId: null }) },
    });
    await h.settle();
    await refreshed([quietEscalator, brokenLift]);

    expect(textOf(title())).toBe("Report a problem");
    const gone = h.byTestId("sheet-unit-gone")!;
    expect(textOf(gone)).toContain("That unit is no longer listed.");
    expect(textOf(document.activeElement)).toBe("That unit is no longer listed.");
    expect(h.byTestId("sheet-sent")).toBeNull();
    await h.click(gone.querySelector("button"));
    expect(textOf(title())).toBe("Report at Pasar Seni");
    expect(h.allByTestId("sheet-pick-unit")).toHaveLength(2);
  });
});

describe("ReportSheetComponent: Send's answer is brought into view (spec 9.4)", () => {
  // jsdom has no scrollIntoView: record what it would be asked to show.
  let shown: Array<[Element, unknown]>;
  beforeEach(() => {
    shown = [];
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      configurable: true,
      value(this: Element, options: unknown) {
        shown.push([this, options]);
      },
    });
  });
  afterEach(() => Reflect.deleteProperty(Element.prototype, "scrollIntoView"));

  const statusLine = (): Element =>
    h.byTestId("sheet-unit")!.querySelector('[data-testid="unit-status-line"]')!;

  async function refuse(): Promise<void> {
    h.expectOp("ReportAssetProblem").flush({
      data: { reportAssetProblem: result({ outcome: null, error: "BLOCKED", entryId: null }) },
    });
    await h.settle();
    await refreshed();
  }

  it("shows a refusal, which is on the unit's row above the button", async () => {
    await openSheet();
    await pick("a2");
    await press(h.byTestId("sheet-send"));
    shown = [];
    await refuse();

    expect(textOf(statusLine())).toContain("cannot report equipment");
    // Send stays, with focus: the page does not scroll to the answer by itself.
    expect(document.activeElement).toBe(h.byTestId("sheet-send"));
    expect(shown.at(-1)).toEqual([statusLine(), { block: "nearest" }]);
  });

  it("leaves the sheet where it is when the rider has moved elsewhere", async () => {
    await openSheet();
    await pick("a2");
    await press(h.byTestId("sheet-send"));
    h.byTestId("sheet-back")!.focus();
    shown = [];
    await refuse();

    expect(shown).toEqual([]);
  });
});

describe("ReportSheetComponent: focus when a button goes (spec 9.4)", () => {
  const statusLine = (): Element | null =>
    h.byTestId("sheet-unit")!.querySelector('[data-testid="unit-status-line"]');

  it("goes to 'Not sent' when no answer takes the form away, and to the unit after Discard", async () => {
    await openSheet();
    await pick("a2");
    await press(h.byTestId("sheet-send"));
    h.expectOp("ReportAssetProblem").error(new ProgressEvent("error"));
    await h.settle();

    expect(h.byTestId("sheet-send")).toBeNull();
    expect(document.activeElement).toBe(statusLine());

    await press(h.byTestId("sheet-unit")!.querySelector('[data-testid="discard"]'));
    expect(textOf(document.activeElement)).toBe("Lift · Ticket level to platform 1");
  });

  it("goes to 'not signed in' when sign-in ends without a user", async () => {
    const auth = fakeAuth(false);
    auth.login.mockResolvedValue(undefined);
    await openSheet(UNITS, auth);
    await pick("a2");
    await press(h.byTestId("sheet-send"));

    expect(textOf(statusLine())).toBe("Not sent: you are not signed in.");
    expect(document.activeElement).toBe(statusLine());
  });

  it("throws nothing when the page is left while the Sent step's Undo is out", async () => {
    await openSheet();
    await pick("a2");
    await h.click(h.byTestId("sheet-send"));
    h.expectOp("ReportAssetProblem").flush({
      data: { reportAssetProblem: result({ assetId: "a2", entryId: "r:x" }) },
    });
    await h.settle();
    await refreshed();
    await h.click(h.byTestId("sheet-undo"));
    const undo = h.expectOp("RetractAssetEntry");

    h.fixture.destroy();
    undo.flush({ data: { retractAssetEntry: result({ entryId: null }) } });
    // Not `h.settle()`: there is no fixture left to render.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  it("stays on the add step's status through its Retry, and goes to the heading on Discard", async () => {
    await openSheet([]);
    for (const [testId, label] of [
      ["add-kind", "Lift"],
      ["add-level", "Street"],
    ]) {
      await h.click(
        h.allByTestId(testId).find((input) => textOf(input.closest("label")) === label)!,
      );
    }
    await press(h.byTestId("add-send"));
    h.expectOp("SimilarUnits").flush({ data: { similarAssets: [] } });
    await h.settle();
    h.expectOp("ReportAssetProblem").error(new ProgressEvent("error"));
    await h.settle();

    // The form goes while its report waits: Retry sends what was typed, and nothing else on screen.
    expect(h.byTestId("add-unit")).toBeNull();
    expect(document.activeElement).toBe(h.byTestId("send-status-line"));

    await press(h.byTestId("send-status-retry"));
    expect(document.activeElement).toBe(h.byTestId("send-status-line"));
    h.expectOp("ReportAssetProblem").error(new ProgressEvent("error"));
    await h.settle();
    await press(h.byTestId("send-status-discard"));
    expect(document.activeElement).toBe(title());
    // Discarded: the form is back, with the choices still made.
    expect(
      (h.allByTestId("add-level") as HTMLInputElement[]).filter((i) => i.checked),
    ).toHaveLength(1);
  });
});

describe("ReportSheetComponent: Not in this list", () => {
  async function addStep(units: UnitStatus[] = UNITS, auth = fakeAuth()): Promise<void> {
    await openSheet(units, auth);
    if (units.length > 0) await h.click(h.byTestId("sheet-not-listed"));
  }

  const choose = (testId: string, label: string): Promise<void> =>
    h.click(
      h
        .allByTestId(testId)
        .find((input) => textOf(input.closest("label")) === label) as HTMLElement,
    );

  it("checks the form, names the first problem and focuses it", async () => {
    await addStep();
    expect(textOf(title())).toBe("Not in this list");
    expect(document.activeElement).toBe(title());

    await h.click(h.byTestId("add-send"));
    expect(textOf(h.byTestId("add-unit"))).toContain("Choose lift or escalator.");
    expect(textOf(h.byTestId("add-unit"))).toContain("Choose the floors it connects, or Not sure.");
    expect(document.activeElement).toBe(h.allByTestId("add-kind")[0]);
    h.http.expectNone(() => true);
  });

  it("says the unit details are published as open data", async () => {
    await addStep();

    expect(textOf(h.byTestId("add-unit"))).toContain(
      "These unit details are published as open data.",
    );
    expect(textOf(h.byTestId("add-unit"))).not.toContain("will be published");
  });

  it("lets 'Not sure' clear the other floors", async () => {
    await addStep();
    await choose("add-level", "Street");
    await choose("add-level", "Platform");
    await choose("add-level", "Not sure");
    const ticked = (h.allByTestId("add-level") as HTMLInputElement[])
      .filter((input) => input.checked)
      .map((input) => textOf(input.closest("label")));
    expect(ticked).toEqual(["Not sure"]);
  });

  it("offers the platforms and entrances already listed at the station, plus Other and Not sure", async () => {
    const withPlaces = [
      unitStatus({ asset: faultAsset({ id: "a2", platforms: ["2"], entrance: "" }) }),
      unitStatus({ asset: faultAsset({ id: "a3", platforms: ["10", "1A", "2"], entrance: "B" }) }),
      unitStatus({ asset: faultAsset({ id: "a4", platforms: [], entrance: "A" }) }),
    ];
    await addStep(withPlaces);
    const labels = (testId: string): string[] =>
      h.allByTestId(testId).map((input) => textOf(input.closest("label")));
    expect(labels("add-platform")).toEqual(["1A", "2", "10", "Other", "Not sure"]);
    expect(labels("add-entrance")).toEqual(["A", "B", "Other", "Not sure"]);
  });

  it("offers only Other and Not sure where nothing is listed yet", async () => {
    await addStep([]);
    const labels = (testId: string): string[] =>
      h.allByTestId(testId).map((input) => textOf(input.closest("label")));
    expect(labels("add-platform")).toEqual(["Other", "Not sure"]);
    expect(labels("add-entrance")).toEqual(["Other", "Not sure"]);
  });

  it("asks the line only at a station with more than one", async () => {
    await addStep();
    expect(h.allByTestId("add-line").map((input) => textOf(input.closest("label")))).toEqual([
      "LRT Kelana Jaya Line",
      "MRT Kajang Line",
      "Not sure",
    ]);
  });

  it("asks 'Is it this one?' when a listed unit may match, then sends a different one", async () => {
    await addStep();
    await choose("add-kind", "Lift");
    expect(textOf(h.byTestId("add-lift-only"))).toBe(
      "Faults that do not stop you using it cannot be reported yet.",
    );
    expect(textOf(h.byTestId("add-send"))).toBe("Send: not working");
    await choose("add-level", "Street");
    await choose("add-line", "LRT Kelana Jaya Line");
    await h.click(h.byTestId("add-send"));

    const similar = h.expectOp("SimilarUnits");
    expect(similar.request.body.variables).toEqual({
      input: { stationId: "7", kind: "LIFT", levels: ["STREET"], lineId: "4" },
    });
    similar.flush({ data: { similarAssets: [quietLift] } });
    await h.settle();

    expect(textOf(title())).toBe("Is it this one?");
    expect(document.activeElement).toBe(title());
    expect(h.allByTestId("sheet-similar-unit").map(textOf)[0]).toContain(
      "Lift · Ticket level to platform 1",
    );

    await h.click(h.byTestId("sheet-similar-no"));
    const sent = h.expectOp("ReportAssetProblem");
    expect(sent.request.body.variables.input).toEqual({
      newUnit: {
        stationId: "7",
        kind: "LIFT",
        levels: ["STREET"],
        lineId: "4",
        isDifferentUnit: true,
      },
      clientKey: expect.any(String),
    });
    sent.flush({ data: { reportAssetProblem: result({ assetId: "a9" }) } });
    await h.settle();
    await refreshed();
    expect(textOf(title())).toBe("Sent");
    expect(textOf(h.byTestId("sheet-sent-text"))).toBe(
      "Sent. Your report is on the Pasar Seni page. A moderator will check the new entry.",
    );
  });

  it("'Yes, this one' goes to that unit", async () => {
    await addStep();
    await choose("add-kind", "Lift");
    await choose("add-level", "Street");
    await h.click(h.byTestId("add-send"));
    h.expectOp("SimilarUnits").flush({ data: { similarAssets: [quietLift] } });
    await h.settle();

    await h.click(h.byTestId("sheet-similar-yes"));
    expect(textOf(title())).toBe("Report this lift as not working");
    expect(h.byTestId("sheet-unit")?.querySelector('[data-unit="a2"]')).not.toBeNull();
  });

  it("sends straight away when nothing listed matches, at a station with no units", async () => {
    await addStep([]);
    expect(textOf(title())).toBe("Not in this list");
    expect(h.byTestId("trapped-toggle")).not.toBeNull();

    await choose("add-kind", "Escalator");
    await choose("add-level", "Not sure");
    await choose("add-problem", "Stopped, can be walked");
    await h.click(h.byTestId("add-send"));
    h.expectOp("SimilarUnits").flush({ data: { similarAssets: [] } });
    await h.settle();
    const sent = h.expectOp("ReportAssetProblem");
    expect(sent.request.body.variables.input).toEqual({
      newUnit: { stationId: "7", kind: "ESCALATOR", levels: [] },
      problem: "STOPPED",
      clientKey: expect.any(String),
    });
    sent.flush({ data: { reportAssetProblem: result({ assetId: "a9" }) } });
    await h.settle();
    await refreshed([]);
    expect(textOf(title())).toBe("Sent");
  });

  it("names the added unit by its new public name in the message to the operator", async () => {
    await addStep();
    await choose("add-kind", "Lift");
    await choose("add-level", "Street");
    await choose("add-line", "LRT Kelana Jaya Line");
    await h.click(h.byTestId("add-send"));
    h.expectOp("SimilarUnits").flush({ data: { similarAssets: [] } });
    await h.settle();
    h.expectOp("ReportAssetProblem").flush({
      data: { reportAssetProblem: result({ assetId: "a9", entryId: "r:new" }) },
    });
    await h.settle();
    const added = unitStatus({
      asset: faultAsset({
        id: "a9",
        lineId: "4",
        shortDescription: "KJ: Street to ticket level",
        isVerified: false,
        source: "RIDER",
      }),
      code: "REPORTED_BROKEN",
      openIssues: [faultIssue({ state: "REPORTED", stillBrokenCount: 1 })],
    });
    await refreshed([...UNITS, added]);

    expect(textOf(title())).toBe("Sent");
    const whatsapp = h.byTestId("sheet-sent")!.querySelector('[data-testid="operator-whatsapp"]');
    const message = decodeURIComponent(whatsapp?.getAttribute("href") ?? "");
    expect(message).toContain("lift KJ: Street to ticket level");
    expect(message).not.toContain("new lift");
    expect(h.byTestId("sheet-undo")?.getAttribute("aria-label")).toBe(
      "Undo your report on lift KJ: Street to ticket level",
    );
  });

  it("starts a reopened 'Not in this list' without the last unit's 'Sent.'", async () => {
    await addStep([]);
    await choose("add-kind", "Lift");
    await choose("add-level", "Street");
    await h.click(h.byTestId("add-send"));
    h.expectOp("SimilarUnits").flush({ data: { similarAssets: [] } });
    await h.settle();
    h.expectOp("ReportAssetProblem").flush({
      data: { reportAssetProblem: result({ assetId: "a9" }) },
    });
    await h.settle();
    await refreshed([]);
    expect(textOf(title())).toBe("Sent");
    await h.click(h.byTestId("sheet-done"));

    await h.click(h.byTestId("report-broken-one"));
    expect(textOf(title())).toBe("Not in this list");
    expect(textOf(h.byTestId("send-status-line"))).toBe("");
  });

  it("says 'not signed in' with Try again when sign-in ends without a user", async () => {
    const auth = fakeAuth(false);
    auth.login.mockResolvedValue(undefined);
    await addStep(UNITS, auth);
    expect(textOf(h.byTestId("add-send"))).toBe("Sign in and send");
    await choose("add-kind", "Lift");
    await choose("add-level", "Street");

    h.byTestId("add-send")!.focus();
    h.byTestId("add-send")!.click();
    expect(auth.login).toHaveBeenCalledTimes(1);
    await h.settle();
    h.expectOp("SimilarUnits").flush({ data: { similarAssets: [] } });
    await h.settle();

    expect(textOf(h.byTestId("send-status-line"))).toBe("Not sent: you are not signed in.");
    expect(h.byTestId("send-status-try-again")).not.toBeNull();
    expect(h.byTestId("send-status-copy-link")).not.toBeNull();
    h.http.expectNone((r) => r.body?.query?.includes("mutation"));
    // Try again sends what was typed, so there is no form to change meanwhile.
    expect(h.byTestId("add-unit")).toBeNull();
    expect(document.activeElement).toBe(h.byTestId("send-status-line"));
  });

  it("sends the typed unit once a signed-out rider's sign-in succeeds", async () => {
    const auth = fakeAuth(false);
    auth.login.mockImplementation(async () => {
      auth.isLoggedIn.set(true);
      auth.user.set({ uid: "u1" });
      return { uid: "u1" };
    });
    await addStep(UNITS, auth);
    await choose("add-kind", "Escalator");
    await choose("add-level", "Street");
    await choose("add-problem", "Closed off");
    expect(textOf(h.byTestId("add-send"))).toBe("Sign in and send");

    await h.click(h.byTestId("add-send"));
    expect(auth.login).toHaveBeenCalledTimes(1);
    await refreshed(); // the board, read again with the account's token
    h.expectOp("SimilarUnits").flush({ data: { similarAssets: [] } });
    await h.settle();

    const sent = h.expectOp("ReportAssetProblem");
    expect(sent.request.body.variables.input).toMatchObject({
      newUnit: { kind: "ESCALATOR", levels: ["STREET"] },
      problem: "CLOSED_OFF",
    });
    sent.flush({ data: { reportAssetProblem: result({ assetId: "a9" }) } });
    await h.settle();
    await refreshed();
    expect(textOf(title())).toBe("Sent");
  });

  it("still asks 'Is it this one?' when Try again's send meets a listed unit", async () => {
    const auth = fakeAuth(false);
    auth.login.mockResolvedValueOnce(undefined);
    await addStep(UNITS, auth);
    await choose("add-kind", "Escalator");
    await choose("add-level", "Street");
    await choose("add-problem", "Closed off");
    await h.click(h.byTestId("add-send"));
    h.expectOp("SimilarUnits").flush({ data: { similarAssets: [] } });
    await h.settle();
    expect(h.byTestId("send-status-try-again")).not.toBeNull();

    auth.login.mockImplementationOnce(async () => {
      auth.isLoggedIn.set(true);
      auth.user.set({ uid: "u1" });
      return { uid: "u1" };
    });
    await h.click(h.byTestId("send-status-try-again"));
    h.expectOp("StationBoard").flush({ data: board(UNITS) });
    await h.settle();
    const sent = h.expectOp("ReportAssetProblem");
    expect(sent.request.body.variables.input.newUnit.isDifferentUnit).toBeUndefined();
    sent.flush({
      data: {
        reportAssetProblem: result({
          outcome: null,
          error: "SIMILAR_UNIT",
          entryId: null,
          assetId: null,
          similarAssetIds: ["e1"],
        }),
      },
    });
    await h.settle();
    await refreshed();

    expect(textOf(title())).toBe("Is it this one?");
    expect(h.allByTestId("sheet-similar-unit").map(textOf)[0]).toContain(
      "Escalator · Street to ticket level",
    );
    await h.click(h.byTestId("sheet-similar-no"));
    const different = h.expectOp("ReportAssetProblem");
    expect(different.request.body.variables.input).toMatchObject({
      newUnit: { kind: "ESCALATOR", levels: ["STREET"], isDifferentUnit: true },
      problem: "CLOSED_OFF",
    });
    different.flush({ data: { reportAssetProblem: result({ assetId: "e9" }) } });
    await h.settle();
    await refreshed();
  });

  it("sends the plate number with a new unit, also after 'No, a different one'", async () => {
    await addStep();
    await choose("add-kind", "Lift");
    await choose("add-level", "Street");
    await h.click(h.byTestId("add-more-toggle"));
    const more = h.byTestId("add-more")!;
    expect(textOf(more)).toContain("Is there a number on a plate or sticker? Copy it exactly");
    const box = more.querySelector<HTMLInputElement>('[data-testid="plate-number"]')!;
    box.value = "PMA 99";
    box.dispatchEvent(new Event("input"));
    await h.settle();
    await h.click(h.byTestId("add-send"));
    const similar = h.expectOp("SimilarUnits");
    expect(similar.request.body.variables.input).not.toHaveProperty("labelSeen");
    similar.flush({ data: { similarAssets: [quietLift] } });
    await h.settle();

    await h.click(h.byTestId("sheet-similar-no"));
    const sent = h.expectOp("ReportAssetProblem");
    expect(sent.request.body.variables.input).toMatchObject({
      newUnit: { isDifferentUnit: true },
      labelSeen: "PMA 99",
    });
    sent.flush({ data: { reportAssetProblem: result({ assetId: "a9" }) } });
    await h.settle();
    await refreshed();
  });

  it("opens More details on an error inside it", async () => {
    await addStep();
    await choose("add-kind", "Lift");
    await choose("add-level", "Street");
    await h.click(h.byTestId("add-more-toggle"));
    const labels = h.byTestId("add-floor-labels") as HTMLInputElement;
    labels.value = "LOBBY";
    labels.dispatchEvent(new Event("input"));
    await h.click(h.byTestId("add-more-toggle"));
    expect(h.byTestId("add-more")?.hidden).toBe(true);

    await h.click(h.byTestId("add-send"));
    expect(h.byTestId("add-more")?.hidden).toBe(false);
    expect(document.activeElement).toBe(labels);
    expect(textOf(h.byTestId("add-more"))).toContain("Only moderators see this.");
    h.http.expectNone(() => true);
  });
});

describe("ReportSheetComponent: every step starts at the top (spec 7.13)", () => {
  const body = (): HTMLElement =>
    h.byTestId("fault-sheet")!.querySelector<HTMLElement>("[hlmsheetbody]")!;
  /** Scrolls the body as a rider would, then takes `tap` to the next step. */
  async function scrolledThen(tap: () => Promise<void>): Promise<void> {
    body().scrollTop = 120;
    await tap();
    expect(body().scrollTop).toBe(0);
  }

  it("opens each step, and each reopen, at the top of the body", async () => {
    await openSheet();
    await scrolledThen(() => h.click(h.byTestId("sheet-not-listed")));

    await h.click(h.allByTestId("add-kind").find((i) => textOf(i.closest("label")) === "Lift")!);
    await h.click(h.allByTestId("add-level").find((i) => textOf(i.closest("label")) === "Street")!);
    await scrolledThen(async () => {
      await h.click(h.byTestId("add-send"));
      h.expectOp("SimilarUnits").flush({ data: { similarAssets: [quietLift] } });
      await h.settle();
    });
    expect(textOf(title())).toBe("Is it this one?");

    await scrolledThen(() => h.click(h.byTestId("sheet-similar-yes")));
    expect(textOf(title())).toBe("Report this lift as not working");
    await scrolledThen(() => h.click(h.byTestId("sheet-back")));

    await h.click(h.root().querySelector<HTMLElement>('[aria-label="Close"]'));
    await scrolledThen(() => h.click(h.byTestId("report-problem")));
    expect(textOf(title())).toBe("Report at Pasar Seni");
  });
});

describe("ReportSheetComponent: leaving while it looks for listed units", () => {
  /** Fills Not in this list, taps Send and leaves the page before the lookup answers; `done` is
   *  the tap's own promise. */
  async function sendThenLeave(similarAssets: UnitStatus[]): Promise<{ done: Promise<void> }> {
    await openSheet();
    await h.click(h.byTestId("sheet-not-listed"));
    await h.click(h.allByTestId("add-kind").find((i) => textOf(i.closest("label")) === "Lift")!);
    await h.click(h.allByTestId("add-level").find((i) => textOf(i.closest("label")) === "Street")!);
    const sheet: unknown = h.fixture.debugElement.query(
      By.directive(ReportSheetComponent),
    ).componentInstance;
    const submit = vi.spyOn(sheet as { submitNewUnit: () => Promise<void> }, "submitNewUnit");
    await h.click(h.byTestId("add-send"));
    const similar = h.expectOp("SimilarUnits");
    h.fixture.destroy();
    similar.flush({ data: { similarAssets } });
    return { done: submit.mock.results[0]!.value as Promise<void> };
  }

  it("touches nothing of the gone sheet when a listed unit may be the same one", async () => {
    const { done } = await sendThenLeave([quietLift]);

    await expect(done).resolves.toBeUndefined();
    h.http.expectNone(() => true);
  });

  it("still sends the rider's report when none is", async () => {
    const { done } = await sendThenLeave([]);
    // Not `h.settle()`: there is no fixture left to render.
    await new Promise((resolve) => setTimeout(resolve, 0));

    h.expectOp("ReportAssetProblem").flush({ data: { reportAssetProblem: result() } });

    await expect(done).resolves.toBeUndefined();
  });
});

describe("ReportSheetComponent: the OpenStreetMap credit", () => {
  /** A unit from OpenStreetMap, with the platform a moderator's edit left on it. */
  const mapped = (platforms: string[] = []): UnitStatus =>
    unitStatus({
      asset: faultAsset({ id: "o1", source: "OSM", isVerified: false, platforms, entrance: "" }),
    });
  /** The sheet's own credit: the station page behind it has one of its own. */
  const credit = () =>
    h.root().querySelector('[data-testid="fault-sheet"] [data-testid="osm-credit"]');

  const choose = (testId: string, label: string): Promise<void> =>
    h.click(h.allByTestId(testId).find((input) => textOf(input.closest("label")) === label)!);

  async function similarTo(candidate: UnitStatus): Promise<void> {
    await openSheet([quietLift]);
    await h.click(h.byTestId("sheet-not-listed"));
    await choose("add-kind", "Lift");
    await choose("add-level", "Street");
    await choose("add-line", "LRT Kelana Jaya Line");
    await h.click(h.byTestId("add-send"));
    h.expectOp("SimilarUnits").flush({ data: { similarAssets: [candidate] } });
    await h.settle();
    expect(textOf(title())).toBe("Is it this one?");
  }

  it("is under the list of units when one of them is from OpenStreetMap", async () => {
    await openSheet([quietLift, mapped()]);

    expect(credit()).not.toBeNull();
  });

  it("is not in a sheet that lists no unit from OpenStreetMap", async () => {
    await openSheet();

    expect(credit()).toBeNull();
  });

  it("follows the chosen unit: there for OpenStreetMap's, not for another", async () => {
    await openSheet([quietLift, mapped()]);
    await pick("o1");
    expect(credit()).not.toBeNull();

    await h.click(h.byTestId("sheet-back"));
    await pick("a2");
    expect(credit()).toBeNull();
  });

  it("is with the add form while it offers a platform taken from an OpenStreetMap unit", async () => {
    await openSheet([quietLift, mapped(["3"])]);
    await h.click(h.byTestId("sheet-not-listed"));

    expect(credit()).not.toBeNull();
  });

  it("is not with the add form when no choice there came from an OpenStreetMap unit", async () => {
    await openSheet([quietLift, mapped()]);
    await h.click(h.byTestId("sheet-not-listed"));

    expect(credit()).toBeNull();
  });

  it("is with 'Is it this one?' when a match is from OpenStreetMap", async () => {
    await similarTo(mapped());

    expect(credit()).not.toBeNull();
  });

  it("is not with 'Is it this one?' when no match is from OpenStreetMap", async () => {
    await similarTo(quietLift);

    expect(credit()).toBeNull();
  });
});
