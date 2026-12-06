/** "To review" at the top of `/station` (product spec 7.10; contract: `assetModerationQueue`). */
import { provideHttpClient, withInterceptors } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { PLATFORM_ID, provideZonelessChangeDetection } from "@angular/core";
import { TestBed, type ComponentFixture } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { expectNoAxeViolations } from "../../../../testing/axe";
import { noteEntry } from "../../../../testing/fault-fixtures";
import { fakeAuth, textOf, type FakeAuth } from "../../../../testing/fault-harness";
import { mytInstant } from "../../../../testing/naive-myt";
import { AuthService } from "../../../core/auth/auth.service";
import { authInterceptor } from "../../../core/http/auth.interceptor";
import { FaultActionsService } from "../data/fault-actions.service";
import type { ModerationItem, ModerationReason } from "./moderation.queries";
import { QUEUE_CAP } from "./moderation.util";
import { ToReviewComponent } from "./to-review.component";

const NOW = mytInstant("2026-12-04", "12:10:00");
const UNIT = "lift Concourse to platform 1 at Pasar Seni";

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
    issue: reason === "NEEDS_REVIEW" || reason === "STATUS_UNKNOWN" ? { id: "i1" } : null,
    entry: null,
    ...over,
  };
}

const flagged = (entry: Partial<Parameters<typeof noteEntry>[0]> = {}, issueId = "i1") =>
  item("FLAGGED_NOTE", {
    issue: issueId ? { id: issueId } : null,
    entry: noteEntry({
      id: "r:n1",
      at: "2026-12-04T09:10:00",
      flags: [{ reason: "PERSONAL_INFO", count: 1 }],
      noteState: "HIDDEN",
      note: "Ask for the man in red.",
      ...entry,
    }),
  });

const claim = item("TEAM_MARK_CLAIM", {
  entry: noteEntry({
    id: "r:claim",
    kind: "WORKS",
    at: "2026-12-04T09:10:00",
    note: "I rode it.",
    flags: [],
  }),
});

const GATE = {
  canModerateAssets: true,
  assetRules: { enabled: true, notesEnabled: true, teamMarkReviewDays: 14 },
};

let http: HttpTestingController;
let fixture: ComponentFixture<ToReviewComponent>;
let auth: FakeAuth;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  auth = fakeAuth();
  TestBed.configureTestingModule({
    imports: [ToReviewComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideHttpClient(withInterceptors([authInterceptor])),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: AuthService, useValue: auth },
      { provide: PLATFORM_ID, useValue: "browser" },
      // The finder provides it: nothing is bound, so it reads no board.
      FaultActionsService,
    ],
  });
  http = TestBed.inject(HttpTestingController);
});

afterEach(() => {
  http.verify();
  vi.useRealTimers();
});

async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    TestBed.tick();
  }
  fixture.detectChanges();
}

const op = (name: string) =>
  http.expectOne(
    (r) => new RegExp(`(query|mutation) ${name}\\b`).test((r.body as { query: string }).query),
    name,
  );

async function answered(name: string, data: unknown): Promise<Record<string, unknown>> {
  const request = op(name);
  request.flush({ data });
  await settle();
  return request.request.body.variables;
}

async function open(items: ModerationItem[], gate: unknown = GATE): Promise<void> {
  fixture = TestBed.createComponent(ToReviewComponent);
  fixture.detectChanges();
  await settle();
  await answered("ModeratorGate", gate);
  if ((gate as typeof GATE).canModerateAssets && (gate as typeof GATE).assetRules.enabled) {
    await answered("ToReview", { assetModerationQueue: items });
  }
}

const root = (): HTMLElement => fixture.nativeElement;
const all = (id: string) => [...root().querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)];
const one = (id: string) => all(id)[0] ?? null;
const click = async (el: HTMLElement | null) => {
  if (!el) throw new Error("nothing to click");
  el.click();
  await settle();
};
const said = () => textOf(one("to-review-status"));

describe("who sees it", () => {
  it("renders nothing, and reads no queue, for a signed-in rider", async () => {
    await open([], { ...GATE, canModerateAssets: false });

    expect(one("to-review")).toBeNull();
    expect(textOf(root())).toBe("");
  });

  it("renders nothing while reporting is switched off", async () => {
    await open([], { ...GATE, assetRules: { ...GATE.assetRules, enabled: false } });

    expect(one("to-review")).toBeNull();
    expect(textOf(root())).toBe("");
  });
});

describe("the list", () => {
  it("says what each entry is, why it is there, and links to its unit", async () => {
    await open([item("NEW_UNIT"), item("STATUS_UNKNOWN")]);

    expect(textOf(root().querySelector("h2"))).toBe("To review");
    expect([...root().querySelectorAll("h3")].map((h) => textOf(h))).toEqual([
      "Units added by riders (1)",
      "Status unknown (1)",
    ]);
    const [added] = all("review-item");
    const link = added.querySelector("a")!;
    expect(textOf(link)).toBe("Pasar Seni · Lift Concourse to platform 1");
    expect(link.getAttribute("href")).toBe("/station/7/unit/42");
    expect(textOf(added)).toContain("Added by a rider 2 days ago, not checked yet.");
    expect(one("review-cut")).toBeNull();
  });

  it("credits OpenStreetMap once under a list naming its units, and asks where each came from", async () => {
    const asset = item("NEW_UNIT").asset;
    fixture = TestBed.createComponent(ToReviewComponent);
    fixture.detectChanges();
    await settle();
    await answered("ModeratorGate", GATE);
    const request = op("ToReview");
    expect((request.request.body as { query: string }).query).toMatch(/asset \{[^{}]*\bsource\b/);
    request.flush({
      data: {
        assetModerationQueue: [
          item("NEW_UNIT", { asset: { ...asset, id: "1", source: "OSM" } }),
          item("STATUS_UNKNOWN", { asset: { ...asset, id: "2", source: "OSM" } }),
        ],
      },
    });
    await settle();

    expect(all("osm-credit")).toHaveLength(1);
  });

  it("credits nobody where no listed unit is from OpenStreetMap", async () => {
    await open([item("NEW_UNIT"), item("STATUS_UNKNOWN")]);

    expect(one("osm-credit")).toBeNull();
  });

  it("says a group is cut short at the backend's most per reason", async () => {
    const asset = item("NEW_UNIT").asset;
    await open(
      Array.from({ length: QUEUE_CAP }, (_, at) =>
        item("NEW_UNIT", { asset: { ...asset, id: `${at}` } }),
      ),
    );

    expect(textOf(root().querySelector("h3"))).toBe("Units added by riders (50+)");
    expect(textOf(one("review-cut"))).toBe("Only the 50 oldest are listed.");
  });

  it("says when there is nothing to review", async () => {
    await open([]);

    expect(textOf(one("to-review"))).toContain("Nothing to review.");
  });

  it("says it could not load, with a retry", async () => {
    fixture = TestBed.createComponent(ToReviewComponent);
    fixture.detectChanges();
    await settle();
    await answered("ModeratorGate", GATE);
    op("ToReview").error(new ProgressEvent("error"));
    await settle();

    expect(textOf(one("to-review"))).toContain("Couldn't load To review.");
  });

  it("says an old team mark is cleared only by the team, and offers no action", async () => {
    await open([item("OLD_TEAM_MARK")]);

    expect(textOf(all("review-item")[0])).toContain("Only the MLPTF team can clear it.");
    expect(all("review-item")[0].querySelector("button")).toBeNull();
  });

  it("reads the gate and the list again when the tab comes back", async () => {
    await open([item("NEW_UNIT")]);
    document.dispatchEvent(new Event("visibilitychange"));
    await settle();

    await answered("ModeratorGate", GATE);
    await answered("ToReview", { assetModerationQueue: [] });
    expect(textOf(one("to-review"))).toContain("Nothing to review.");
  });
});

describe("a flagged note's row", () => {
  it("shows the note, its flag counts and claim, and Hide and Keep", async () => {
    await open([flagged()]);

    const row = all("review-item")[0];
    expect(textOf(row)).toContain("Note flagged 2 days ago.");
    expect(textOf(row)).toContain("A rider says it's broken, 3 h ago");
    expect(textOf(one("mod-hidden-text"))).toBe(
      "Riders cannot see this note: Ask for the man in red.",
    );
    expect(textOf(one("mod-flags"))).toBe("Flagged: names or describes a person (1).");
    expect(one("mod-hide-note")!.getAttribute("aria-label")).toBe(
      `Hide note: A rider says it's broken, 3 h ago, ${UNIT}`,
    );
    expect(textOf(one("mod-keep-note"))).toBe("Keep note");
  });

  it("tells alike rows apart by the note each button is about", async () => {
    await open([flagged(), flagged({ id: "r:n2", note: "Call this number." }, "i2")]);

    const hides = all("mod-hide-note");
    expect(new Set(hides.map((button) => button.getAttribute("aria-label"))).size).toBe(1);
    expect(
      hides.map((button) =>
        textOf(root().querySelector(`#${button.getAttribute("aria-describedby")}`)),
      ),
    ).toEqual([
      "Riders cannot see this note: Ask for the man in red.",
      "Riders cannot see this note: Call this number.",
    ]);
  });

  it("works without an issue, and links nowhere: the unit may be hidden", async () => {
    await open([flagged({}, "")]);

    expect(all("review-item")[0].querySelector("a")).toBeNull();
    expect(textOf(all("review-item")[0])).toContain("Pasar Seni · Lift Concourse to platform 1");
    await click(one("mod-keep-note"));
    const sent = await answered("ModerateEntry", {
      moderateAssetEntry: { outcome: "RECORDED", error: null },
    });
    expect(sent["input"]).toEqual({ entryId: "r:n1", hideNote: false });
    await answered("ToReview", { assetModerationQueue: [] });
    expect(said()).toBe("Note kept.");
  });

  it("says a withdrawn note's text is in Django admin, and does not offer Keep", async () => {
    await open([flagged({ noteState: "REMOVED", note: null })]);

    expect(textOf(one("mod-withdrawn"))).toBe(
      "This note was withdrawn. Its text is in Django admin. Hide note takes it off this list; to keep it, use Django admin.",
    );
    expect(one("mod-keep-note")).toBeNull();
    await click(one("mod-hide-note"));
    const sent = await answered("ModerateEntry", {
      moderateAssetEntry: { outcome: "RECORDED", error: null },
    });
    expect(sent["input"]).toEqual({ entryId: "r:n1", hideNote: true });
    await answered("ToReview", { assetModerationQueue: [] });
    expect(said()).toBe("Note hidden from riders.");
  });

  it("is left out while notes are switched off", async () => {
    await open([flagged()], { ...GATE, assetRules: { ...GATE.assetRules, notesEnabled: false } });

    expect(all("review-item")).toHaveLength(0);
    expect(textOf(root())).not.toContain("Ask for the man in red.");
  });
});

describe("a team claim's row", () => {
  it("is marked seen without a decision about its note", async () => {
    await open([claim]);

    expect(textOf(all("review-item")[0])).toContain(
      "A rider says it works, 3 h ago. The team mark stays.",
    );
    expect(textOf(one("mod-hidden-text"))).toBe("Only moderators see this note: I rode it.");
    await click(one("mod-mark-seen"));
    const sent = await answered("ModerateEntry", {
      moderateAssetEntry: { outcome: "RECORDED", error: null },
    });
    expect(sent["input"]).toEqual({ entryId: "r:claim" });
    await answered("ToReview", { assetModerationQueue: [] });
    expect(said()).toBe("Marked seen.");
  });

  it("shows no note while notes are off", async () => {
    await open([claim], { ...GATE, assetRules: { ...GATE.assetRules, notesEnabled: false } });

    expect(textOf(root())).not.toContain("I rode it.");
    expect(one("mod-hide-note")).toBeNull();
    expect(one("mod-mark-seen")).not.toBeNull();
  });
});

describe("refusals and changes", () => {
  it("says a changed entry changed, and reads again", async () => {
    await open([claim]);
    await click(one("mod-mark-seen"));
    await answered("ModerateEntry", { moderateAssetEntry: { outcome: null, error: "CHANGED" } });
    await answered("ToReview", { assetModerationQueue: [] });

    expect(said()).toBe("This changed. Check again.");
  });

  it("says a refusal plainly, and every control goes", async () => {
    await open([claim]);
    await click(one("mod-mark-seen"));
    await answered("ModerateEntry", { moderateAssetEntry: { outcome: null, error: "BLOCKED" } });

    expect(said()).toBe("This account cannot report equipment.");
    expect(one("to-review")).toBeNull();
  });

  it("goes when the list itself is refused", async () => {
    fixture = TestBed.createComponent(ToReviewComponent);
    fixture.detectChanges();
    await settle();
    await answered("ModeratorGate", GATE);
    op("ToReview").flush({ errors: [{ message: "Moderators only." }] });
    await settle();

    expect(one("to-review")).toBeNull();
    expect(said()).toBe("Nothing was changed. This account is not a moderator now.");
  });
});

describe("accessibility", () => {
  it("has no axe violations", async () => {
    await open([flagged(), claim, item("NEW_UNIT")]);

    await expectNoAxeViolations(fixture);
  });
});
