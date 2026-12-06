import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import {
  CUSTOM_ELEMENTS_SCHEMA,
  Component,
  PLATFORM_ID,
  provideZonelessChangeDetection,
} from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { Meta, Title } from "@angular/platform-browser";
import { Router, provideRouter } from "@angular/router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { expectNoAxeViolations } from "../../../../testing/axe";
import { faultIssue } from "../../../../testing/fault-fixtures";
import { fakeAuth, textOf } from "../../../../testing/fault-harness";
import {
  AMPANG,
  KL_SENTRAL,
  PASAR_SENI,
  finderBoard,
  finderUnit,
} from "../../../../testing/finder-fixtures";
import { mytInstant } from "../../../../testing/naive-myt";
import { environment } from "../../../../environments/environment";
import { AuthService } from "../../../core/auth/auth.service";
import { AppFooterComponent } from "../../../shell/app-footer/app-footer.component";
import { AppNavComponent } from "../../../shell/app-nav/app-nav.component";
import type { FinderBoardQueryData, FinderUnit } from "./station-finder.queries";
import { RECENT_STATIONS_KEY } from "./station-finder.util";
import { StationIndexPage } from "./station-index.component";

const NOW = mytInstant("2026-12-05", "12:00:00").getTime();
const TITLE = "Find a station | MLPTF";

@Component({ template: "" })
class Blank {}

const isOp =
  (name: string) =>
  (r: { method: string; body: unknown }): boolean =>
    r.method === "POST" &&
    new RegExp(`query ${name}\\b`).test((r.body as { query?: string })?.query ?? "");

async function createPage(
  options: {
    flag?: boolean | "fails" | "unanswered";
    platform?: "browser" | "server";
    recent?: string;
    signedIn?: boolean;
  } = {},
) {
  localStorage.clear();
  const auth = fakeAuth(options.signedIn ?? false);
  if (options.recent !== undefined) localStorage.setItem(RECENT_STATIONS_KEY, options.recent);
  await TestBed.configureTestingModule({
    imports: [StationIndexPage],
    providers: [
      provideZonelessChangeDetection(),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([{ path: "**", component: Blank }]),
      { provide: AuthService, useValue: auth },
      { provide: PLATFORM_ID, useValue: options.platform ?? "browser" },
    ],
  })
    .overrideComponent(StationIndexPage, {
      remove: { imports: [AppNavComponent, AppFooterComponent] },
      add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] },
    })
    .compileComponents();
  const http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(StationIndexPage);
  fixture.detectChanges();
  TestBed.tick();
  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      TestBed.tick();
    }
    fixture.detectChanges();
  };
  const op = (name: string) => http.expectOne(isOp(name), name);
  const pending = (name: string) => http.match(isOp(name)).filter((r) => !r.cancelled);
  const page = {
    auth,
    fixture,
    http,
    root,
    settle,
    op,
    pending,
    byTestId: (id: string) => root().querySelector<HTMLElement>(`[data-testid="${id}"]`),
    allByTestId: (id: string) => [...root().querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)],
    // What is on screen: an ⓘ keeps its definition in a hidden span while closed.
    text: () => {
      const copy = root().cloneNode(true) as HTMLElement;
      copy.querySelectorAll("[hidden]").forEach((node) => node.remove());
      return textOf(copy);
    },
    answerFlag: async (enabled: boolean) => {
      op("AssetFlag").flush({ data: { assetRules: { enabled } } });
      await settle();
    },
    answerStations: async (stations = [PASAR_SENI, KL_SENTRAL, AMPANG]) => {
      op("FinderStations").flush({ data: { stations } });
      await settle();
    },
    answerBoard: async (data: FinderBoardQueryData) => {
      op("FinderBoard").flush({ data });
      await settle();
    },
    failFlag: async () => {
      op("AssetFlag").flush({ message: "boom" }, { status: 500, statusText: "Error" });
      await settle();
    },
    failStations: async () => {
      op("FinderStations").flush({ message: "boom" }, { status: 500, statusText: "Error" });
      await settle();
    },
    failBoard: async () => {
      op("FinderBoard").flush({ message: "boom" }, { status: 500, statusText: "Error" });
      await settle();
    },
  };
  const flag = options.flag ?? true;
  if (flag === "fails") await page.failFlag();
  else if (flag !== "unanswered") await page.answerFlag(flag);
  return page;
}

type Page = Awaited<ReturnType<typeof createPage>>;

/** The page with the flag on, every station read and `units` on the board. */
async function showing(units: FinderUnit[], options: Parameters<typeof createPage>[0] = {}) {
  const page = await createPage(options);
  await page.answerStations();
  await page.answerBoard(finderBoard(units));
  return page;
}

const rowsOf = (section: HTMLElement | null): string[] =>
  [...(section?.querySelectorAll<HTMLElement>('[data-testid="finder-row"]') ?? [])].map(
    (row) => row.dataset["unit"] ?? "",
  );

function type(page: Page, value: string): void {
  const input = page.root().querySelector<HTMLInputElement>('input[role="combobox"]');
  if (!input) throw new Error("no picker");
  input.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  page.fixture.detectChanges();
}

const BROKEN = finderUnit(PASAR_SENI, {
  code: "BROKEN_CONFIRMED",
  openIssues: [faultIssue({ stillBrokenCount: 4, lastEntryAt: "2026-12-04T18:00:00" })],
  asset: { id: "l1" },
});
const UNKNOWN = finderUnit(KL_SENTRAL, {
  code: "STATUS_UNKNOWN",
  openIssues: [
    faultIssue({
      stillBrokenCount: 1,
      lastBrokenAt: "2026-11-03T08:00:00",
      lastEntryAt: "2026-11-03T08:00:00",
    }),
  ],
  asset: { id: "l2", shortDescription: "Street to ticket level" },
});
const ESCALATOR = finderUnit(AMPANG, {
  code: "STOPPED_WALKABLE",
  openIssues: [faultIssue({ stillBrokenCount: 2, lastEntryAt: "2026-12-05T11:00:00" })],
  asset: { id: "e1", assetType: "ESCALATOR", shortDescription: "Platform to concourse" },
});
const FIXED = finderUnit(PASAR_SENI, {
  code: "RIDERS_SAY_WORKS",
  lastClosed: { id: "c1", resolution: "RIDERS", closedAt: "2026-12-05T09:00:00" },
  asset: { id: "l3", shortDescription: "Entrance B" },
});

describe("StationIndexPage", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    TestBed.inject(Title).setTitle("");
    TestBed.inject(Meta).removeTag('name="description"');
  });

  describe("while ASSET_FAULTS is off or not yet known (spec 1.1a)", () => {
    it("shows nothing of the finder, and reads no reports, until the flag is known", async () => {
      const page = await createPage({ flag: "unanswered" });

      expect(page.byTestId("finder-title")).toBeNull();
      expect(page.root().querySelector("input")).toBeNull();
      expect(page.text()).not.toMatch(/lift|escalator|station|report/i);
      page.http.expectNone(isOp("FinderStations"));
      page.http.expectNone(isOp("FinderBoard"));
      expect(TestBed.inject(Title).getTitle()).not.toBe(TITLE);
    });

    it("says only that the page is not available while off, with a way home", async () => {
      const page = await createPage({ flag: false });

      // Off from the start: the heading says it, once.
      expect(textOf(page.byTestId("finder-status"))).toBe("");
      expect(textOf(page.byTestId("finder-off"))).toBe("This page is not available right now.");
      expect(page.byTestId("finder-home")?.getAttribute("href")).toBe("/");
      expect(page.root().querySelector("input")).toBeNull();
      expect(page.text()).not.toMatch(/lift|escalator/i);
      page.http.expectNone(isOp("FinderStations"));
      page.http.expectNone(isOp("FinderBoard"));
      expect(TestBed.inject(Title).getTitle()).not.toBe(TITLE);
      expect(TestBed.inject(Meta).getTag('name="description"')).toBeNull();
    });

    it("behaves as on when the flag cannot be read", async () => {
      const page = await createPage({ flag: "fails" });

      expect(page.byTestId("finder-off")).toBeNull();
      expect(textOf(page.byTestId("finder-title"))).toBe("Find a station");
      await page.answerStations();
      await page.answerBoard(finderBoard([]));
    });

    // A cached page after a switch-off: the board is the newer answer.
    it("says it is off, not the lists, when the board says reporting is off", async () => {
      const page = await createPage();
      await page.answerStations();
      await page.answerBoard(finderBoard([BROKEN], { enabled: false }));

      expect(textOf(page.byTestId("finder-off"))).toBe("This page is not available right now.");
      expect(page.byTestId("finder-home")?.getAttribute("href")).toBe("/");
      expect(page.root().querySelector("input")).toBeNull();
      expect(page.byTestId("finder-lifts")).toBeNull();
      expect(page.allByTestId("finder-row")).toEqual([]);
      expect(page.text()).not.toMatch(/Reporting is paused|Lifts with problems/);
      expect(TestBed.inject(Title).getTitle()).not.toBe(TITLE);

      // The flag is read again.
      await page.answerFlag(false);
      expect(page.byTestId("finder-off")).not.toBeNull();
      expect(page.allByTestId("finder-row")).toEqual([]);
    });

    it("stays off when the flag cannot be read again", async () => {
      const page = await createPage();
      await page.answerStations();
      await page.answerBoard(finderBoard([BROKEN], { enabled: false }));
      await page.failFlag();

      expect(page.byTestId("finder-off")).not.toBeNull();
      expect(page.allByTestId("finder-row")).toEqual([]);
    });

    it("shows the lists again once a later board says reporting is on", async () => {
      const page = await createPage();
      await page.answerStations();
      await page.answerBoard(finderBoard([BROKEN], { enabled: false }));
      await page.answerFlag(true);
      expect(page.byTestId("finder-off")).not.toBeNull();

      document.dispatchEvent(new Event("visibilitychange"));
      await page.settle();
      await page.answerBoard(finderBoard([BROKEN]));

      expect(page.byTestId("finder-off")).toBeNull();
      expect(rowsOf(page.byTestId("finder-lifts"))).toEqual(["l1"]);
    });
  });

  it("titles and describes the page only while on, and puts the title back after", async () => {
    document.title = "MLPTF | Station"; // the route's own title
    const page = await createPage();

    expect(TestBed.inject(Title).getTitle()).toBe(TITLE);
    expect(TestBed.inject(Meta).getTag('name="description"')?.content).toContain(
      "lifts and escalators",
    );
    expect(TestBed.inject(Meta).getTag('property="og:title"')?.content).toBe(TITLE);

    page.fixture.destroy();
    expect(TestBed.inject(Title).getTitle()).toBe("MLPTF | Station");
    expect(TestBed.inject(Meta).getTag('property="og:title"')).toBeNull();
  });

  describe("the report lists", () => {
    it("says Checking rider reports… while loading, and nothing about any lift", async () => {
      const page = await createPage();

      const checking = page.byTestId("finder-status");
      expect(textOf(checking)).toBe("Checking rider reports…");
      expect(checking?.getAttribute("role")).toBe("status");
      expect(checking?.classList).not.toContain("sr-only");
      expect(page.byTestId("finder-lifts")).toBeNull();
      expect(page.text()).not.toMatch(/No (lift|escalator) problems|No current reports/);
    });

    it("reads no reports on the server, so its HTML holds no live state", async () => {
      const page = await createPage({ platform: "server", recent: '["7"]' });

      page.http.expectNone(isOp("FinderStations"));
      page.http.expectNone(isOp("FinderBoard"));
      expect(textOf(page.byTestId("finder-status"))).toBe("Checking rider reports…");
      expect(page.byTestId("finder-recent")).toBeNull();
    });

    it("says Couldn't load reports with a retry, never that nothing is reported", async () => {
      const page = await createPage();
      await page.answerStations();
      await page.failBoard();

      expect(page.text()).toContain("Couldn't load reports.");
      expect(page.byTestId("finder-lifts")).toBeNull();
      expect(textOf(page.byTestId("finder-status"))).toBe("Couldn't load reports.");
      expect(page.text()).not.toMatch(/No (lift|escalator) problems|No current reports/);

      const retry = [...page.root().querySelectorAll("button")].find((button) =>
        button.textContent?.includes("Try Now"),
      );
      retry?.click();
      await page.settle();
      await page.answerBoard(finderBoard([BROKEN]));
      expect(page.text()).not.toContain("Couldn't load reports.");
      expect(rowsOf(page.byTestId("finder-lifts"))).toEqual(["l1"]);
    });

    it("lists problems with their counts, each row linking to its station", async () => {
      const page = await showing([UNKNOWN, ESCALATOR, BROKEN]);

      expect(textOf(page.byTestId("finder-lifts")?.querySelector("h2"))).toBe(
        "Lifts with problems (2)",
      );
      expect(textOf(page.byTestId("finder-escalators")?.querySelector("h2"))).toBe(
        "Escalators with problems (1)",
      );
      // Fresh problems come before "Status unknown" ones (spec 9.2).
      expect(rowsOf(page.byTestId("finder-lifts"))).toEqual(["l1", "l2"]);
      expect(rowsOf(page.byTestId("finder-escalators"))).toEqual(["e1"]);

      const [broken, unknown] = page.byTestId("finder-lifts")!.querySelectorAll("a");
      expect(broken.getAttribute("href")).toBe("/station/7");
      expect(textOf(broken)).toContain("Pasar Seni");
      expect(textOf(broken)).toContain("KJ: Ticket level to platform 2");
      expect(textOf(broken)).toContain("Broken, confirmed");
      expect(textOf(broken)).toContain("4 riders · updated 18 h ago");
      expect(unknown.getAttribute("href")).toBe("/station/17");
      expect(textOf(unknown)).toContain("Status unknown, last reported broken 3 Nov");
    });

    // No vote buttons on the finder (spec 9.1): the numbers are text.
    it("offers no vote or report buttons", async () => {
      const page = await showing([BROKEN, ESCALATOR, FIXED]);

      expect(page.text()).not.toMatch(/Still broken|It works now|Report broken/);
      expect(page.byTestId("finder-lifts")?.querySelectorAll("li button")).toHaveLength(0);
    });

    it("says no lift problems reported does not mean all lifts work", async () => {
      const page = await showing([]);

      expect(textOf(page.byTestId("finder-lifts"))).toContain("Lifts with problems (0)");
      expect(textOf(page.byTestId("finder-lifts"))).toContain(
        "No lift problems reported. This does not mean all lifts work.",
      );
      expect(textOf(page.byTestId("finder-escalators"))).toContain(
        "No escalator problems reported. This does not mean all escalators work.",
      );
      expect(page.byTestId("finder-fixed")).toBeNull();
      expect(page.text()).not.toContain("No current reports");
    });

    it("lists what was fixed, for as long as the backend says it shows", async () => {
      const page = await createPage();
      await page.answerStations();
      await page.answerBoard(finderBoard([FIXED, BROKEN], { closedShownHours: 48 }));

      const fixed = page.byTestId("finder-fixed");
      expect(textOf(fixed?.querySelector("h2"))).toBe("Fixed in the last 48 hours (1)");
      expect(rowsOf(fixed)).toEqual(["l3"]);
      expect(textOf(fixed)).toContain("Lift · Entrance B");
      expect(textOf(fixed)).toContain("Riders say it works again");
      expect(textOf(fixed)).toContain("Updated 3 h ago");
    });

    it("ends with the disclaimer, even with nothing reported", async () => {
      const page = await showing([]);

      expect(textOf(page.byTestId("finder-disclaimer"))).toBe(
        "Only what riders have reported. A lift with no reports may still be broken.",
      );
    });

    it("links the open-data download, its licence and one OpenStreetMap credit under the lists", async () => {
      const page = await showing([
        finderUnit(PASAR_SENI, {
          code: "BROKEN_CONFIRMED",
          openIssues: [faultIssue()],
          asset: { id: "o1", source: "OSM" },
        }),
      ]);

      const download = page.byTestId("open-data-download");
      expect(download?.querySelector('[data-testid="open-data-link"]')?.getAttribute("href")).toBe(
        `${environment.backendUrl}operation/equipment.csv`,
      );
      expect(download?.querySelector('[data-testid="odbl-link"]')).not.toBeNull();
      expect(page.allByTestId("osm-credit")).toHaveLength(1);
      await expectNoAxeViolations(page.fixture);
    });

    it("offers no download until a board has said reporting is on", async () => {
      const page = await createPage();
      await page.answerStations();
      expect(page.byTestId("open-data-download")).toBeNull();

      await page.failBoard();
      expect(page.byTestId("finder-disclaimer")).not.toBeNull();
      expect(page.byTestId("open-data-download")).toBeNull();
    });

    it("offers no download when the board says reporting is off", async () => {
      const page = await createPage();
      await page.answerStations();
      await page.answerBoard(finderBoard([BROKEN], { enabled: false }));
      await page.answerFlag(false);

      expect(page.byTestId("open-data-download")).toBeNull();
    });

    it("explains the states and the fixed list, with a link to the method", async () => {
      const page = await showing([BROKEN, FIXED]);

      expect(page.allByTestId("finder-states-info")).toHaveLength(1);
      expect(page.allByTestId("finder-fixed-info")).toHaveLength(1);
    });

    it("reads again when the tab comes back, keeping the lists if that read fails", async () => {
      const page = await showing([BROKEN]);

      document.dispatchEvent(new Event("visibilitychange"));
      await page.settle();
      await page.failBoard();

      expect(rowsOf(page.byTestId("finder-lifts"))).toEqual(["l1"]);
      expect(page.text()).toContain("Couldn't refresh reports. These may be out of date.");
    });

    // The quiet twin of a broken lift is not on the `problemsOnly` board, so no row can tell that
    // its name is shared: every unit that says how to find it shows it.
    it("shows how to find a unit on every row that says it", async () => {
      const page = await showing([
        {
          ...BROKEN,
          asset: { ...BROKEN.asset, longDescription: "Left lift as you face the doors" },
        },
        { ...FIXED, asset: { ...FIXED.asset, longDescription: "Beside the ticket machines" } },
      ]);

      expect(textOf(page.byTestId("finder-lifts"))).toContain("Left lift as you face the doors");
      expect(textOf(page.byTestId("finder-fixed"))).toContain("Beside the ticket machines");
    });
  });

  // WCAG 4.1.3 and spec 9.4: the answer is announced, and focus is never left on <body>.
  describe("with a screen reader or the keyboard", () => {
    const status = (page: Page) => page.byTestId("finder-status")!;
    const retryButtons = (page: Page) =>
      [...page.root().querySelectorAll("button")].filter((button) =>
        button.textContent?.includes("Try Now"),
      );
    const liftsHeading = (page: Page) => page.byTestId("finder-lifts")?.querySelector("h2");

    /** Presses a Try Now as the keyboard does: focus first. */
    async function press(page: Page, button: HTMLButtonElement) {
      button.focus();
      button.click();
      await page.settle();
    }

    it("keeps one status line that says the reports are loading, then loaded", async () => {
      const page = await createPage();
      const line = status(page);
      await page.answerStations();
      await page.answerBoard(finderBoard([BROKEN]));

      // The same node: a screen reader announces a change in it, not a new one.
      expect(status(page)).toBe(line);
      expect(textOf(line)).toBe("Rider reports loaded.");
      expect(line.classList).toContain("sr-only");
    });

    it("says on that line that the reports could not be read, and what Try Now brought", async () => {
      const page = await createPage();
      const line = status(page);
      await page.answerStations();
      await page.failBoard();
      expect(textOf(line)).toBe("Couldn't load reports.");
      // The banner under it says so to the eye.
      expect(line.classList).toContain("sr-only");

      await press(page, retryButtons(page)[0]);
      expect(textOf(line)).toBe("Checking rider reports…");
      await page.failBoard();
      expect(textOf(line)).toBe("Couldn't load reports.");

      await press(page, retryButtons(page)[0]);
      await page.answerBoard(finderBoard([BROKEN]));
      expect(status(page)).toBe(line);
      expect(textOf(line)).toBe("Rider reports loaded.");
    });

    it("says on that line that a re-read failed", async () => {
      const page = await showing([BROKEN]);

      document.dispatchEvent(new Event("visibilitychange"));
      await page.settle();
      await page.failBoard();
      expect(textOf(status(page))).toBe("Couldn't refresh reports. These may be out of date.");

      await press(page, retryButtons(page)[0]);
      await page.answerBoard(finderBoard([BROKEN]));
      expect(textOf(status(page))).toBe("Rider reports loaded.");
    });

    it("says on that line that the page is not available when the board says so", async () => {
      const page = await createPage();
      const line = status(page);
      await page.answerStations();
      await page.answerBoard(finderBoard([BROKEN], { enabled: false }));

      expect(status(page)).toBe(line);
      expect(textOf(line)).toBe("This page is not available right now.");
      expect(line.classList).toContain("sr-only");
      await page.answerFlag(false);
      expect(status(page)).toBe(line);
      expect(textOf(line)).toBe("This page is not available right now.");
    });

    it("moves focus to the lists when Try Now brings them", async () => {
      const page = await createPage();
      await page.answerStations();
      await page.failBoard();
      const button = retryButtons(page)[0];

      await press(page, button);
      await page.answerBoard(finderBoard([BROKEN]));

      expect(button.isConnected).toBe(false);
      expect(document.activeElement).toBe(liftsHeading(page));
    });

    it("moves it there too when the reports come by themselves from under the button", async () => {
      const page = await showing([BROKEN]);
      document.dispatchEvent(new Event("visibilitychange"));
      await page.settle();
      await page.failBoard();

      retryButtons(page)[0].focus();
      document.dispatchEvent(new Event("visibilitychange"));
      await page.settle();
      await page.answerBoard(finderBoard([BROKEN]));

      expect(document.activeElement).toBe(liftsHeading(page));
    });

    it("leaves focus on Try Now while it keeps failing, and where the rider moved it", async () => {
      const page = await createPage();
      await page.answerStations();
      await page.failBoard();
      const button = retryButtons(page)[0];

      await press(page, button);
      await page.failBoard();
      expect(document.activeElement).toBe(button);

      await press(page, button);
      const picker = page.root().querySelector("input")!;
      picker.focus();
      await page.answerBoard(finderBoard([BROKEN]));
      expect(document.activeElement).toBe(picker);
    });

    it("moves focus to the 'not available' heading when Try Now finds reporting off", async () => {
      const page = await createPage();
      await page.answerStations();
      await page.failBoard();

      await press(page, retryButtons(page)[0]);
      await page.answerBoard(finderBoard([BROKEN], { enabled: false }));

      expect(document.activeElement).toBe(page.byTestId("finder-off"));
    });

    it("moves focus there when a re-read turns the page off under the rider", async () => {
      const page = await showing([BROKEN]);
      page.root().querySelector("input")!.focus();

      document.dispatchEvent(new Event("visibilitychange"));
      await page.settle();
      await page.answerBoard(finderBoard([BROKEN], { enabled: false }));

      expect(document.activeElement).toBe(page.byTestId("finder-off"));
    });

    it("takes no focus when the page is off before the rider is on it", async () => {
      const page = await createPage();
      await page.answerStations();
      await page.answerBoard(finderBoard([BROKEN], { enabled: false }));

      expect(document.activeElement).toBe(document.body);
    });

    it("moves focus to the picker when Try Now brings the station list", async () => {
      const page = await createPage();
      await page.failStations();
      await page.answerBoard(finderBoard([BROKEN]));

      await press(page, retryButtons(page)[0]);
      await page.answerStations();

      expect(document.activeElement).toBe(page.root().querySelector("input"));
    });

    it("names each Try Now for what it reads", async () => {
      const page = await createPage();
      await page.failStations();
      await page.failBoard();

      expect(retryButtons(page).map((button) => button.getAttribute("aria-label"))).toEqual([
        "Try Now: station list",
        "Try Now: reports",
      ]);
      await expectNoAxeViolations(page.fixture);
    });
  });

  describe("the station picker", () => {
    const options = (page: Page) =>
      [...page.root().querySelectorAll('[role="option"]')].map((option) => textOf(option));

    it("offers every station by name, in alphabetical order", async () => {
      const page = await createPage();
      await page.answerStations();
      type(page, "");

      expect(options(page)).toEqual(["Ampang", "KL Sentral", "Pasar Seni"]);
      expect(page.root().querySelector("input")?.getAttribute("aria-label")).toBe("Find a station");
    });

    it("says no station matches what was typed", async () => {
      const page = await createPage();
      await page.answerStations();
      type(page, "xyz");

      expect(page.text()).toContain("No station matches 'xyz'.");
    });

    it("says the stations are still loading, then that they could not be read", async () => {
      const page = await createPage();
      type(page, "pas");
      expect(page.text()).toContain("Loading stations…");
      expect(page.text()).not.toContain("No station matches");

      await page.failStations();
      expect(page.text()).toContain("Couldn't load the station list.");
      expect(page.byTestId("finder-stations-failed")).not.toBeNull();
    });

    it("opens the station picked and remembers it", async () => {
      const page = await createPage({ recent: '["17"]' });
      await page.answerStations();
      const navigate = vi.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);

      type(page, "pasar");
      page
        .root()
        .querySelector("input")!
        .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      await page.settle();

      expect(navigate).toHaveBeenCalledWith(["/station", "7"]);
      expect(JSON.parse(localStorage.getItem(RECENT_STATIONS_KEY) ?? "[]")).toEqual(["7", "17"]);
    });
  });

  describe("recent stations", () => {
    const recent = (page: Page) =>
      [...(page.byTestId("finder-recent")?.querySelectorAll("a") ?? [])].map((link) => [
        textOf(link),
        link.getAttribute("href"),
      ]);

    it("shows the ones kept on the device by name, newest first", async () => {
      const page = await createPage({ recent: '["17", "999", "7"]' });
      await page.answerStations();

      expect(recent(page)).toEqual([
        ["KL Sentral", "/station/17"],
        ["Pasar Seni", "/station/7"],
      ]);
    });

    it("shows no line when none are kept, or the storage holds something else", async () => {
      const page = await createPage({ recent: "not json" });
      await page.answerStations();

      expect(page.byTestId("finder-recent")).toBeNull();
    });

    it("remembers the station of a row the rider opens", async () => {
      const page = await showing([ESCALATOR], { recent: '["7"]' });

      page.byTestId("finder-escalators")!.querySelector("a")!.click();
      await page.settle();

      expect(JSON.parse(localStorage.getItem(RECENT_STATIONS_KEY) ?? "[]")).toEqual(["3", "7"]);
    });
  });

  it("has no structural accessibility violations", async () => {
    const page = await showing([BROKEN, UNKNOWN, ESCALATOR, FIXED], { recent: '["7"]' });

    await expectNoAxeViolations(page.fixture);
  });

  describe("moderators' To review (spec 7.10)", () => {
    const gate = (canModerateAssets: boolean) => ({
      data: {
        canModerateAssets,
        assetRules: { enabled: true, notesEnabled: false, teamMarkReviewDays: 14 },
      },
    });

    it("asks nothing about moderation for a signed-out visitor", async () => {
      const page = await showing([]);

      expect(page.pending("ModeratorGate")).toHaveLength(0);
    });

    it("asks once signed in, and shows a rider nothing", async () => {
      const page = await showing([], { signedIn: true });
      page.op("ModeratorGate").flush(gate(false));
      await page.settle();

      expect(page.byTestId("to-review")).toBeNull();
      expect(page.pending("ToReview")).toHaveLength(0);
    });

    it("puts To review first for a moderator, and drops it at sign-out", async () => {
      const page = await showing([], { signedIn: true });
      page.op("ModeratorGate").flush(gate(true));
      await page.settle();
      page.op("ToReview").flush({ data: { assetModerationQueue: [] } });
      await page.settle();

      const headings = [...page.byTestId("station-finder")!.querySelectorAll("h1, h2")];
      expect(headings.map((heading) => textOf(heading)).slice(0, 2)).toEqual([
        "To review",
        "Find a station",
      ]);

      page.auth.isLoggedIn.set(false);
      page.auth.user.set(null);
      await page.settle();
      expect(page.byTestId("to-review")).toBeNull();
    });

    it("asks nothing while the finder is off", async () => {
      const page = await createPage({ flag: false, signedIn: true });

      expect(page.pending("ModeratorGate")).toHaveLength(0);
      expect(page.byTestId("to-review")).toBeNull();
    });
  });
});
