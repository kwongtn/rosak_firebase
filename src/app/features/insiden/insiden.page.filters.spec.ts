import {
  CUSTOM_ELEMENTS_SCHEMA,
  Component,
  provideZonelessChangeDetection,
  signal,
  type WritableSignal,
} from "@angular/core";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { Router, provideRouter } from "@angular/router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthService } from "../../core/auth/auth.service";
import { GraphQLClient } from "../../core/graphql/graphql-client";
import { PreferencesService } from "../../core/preferences/preferences.service";
import { AppFooterComponent } from "../../shell/app-footer/app-footer.component";
import { AppNavComponent } from "../../shell/app-nav/app-nav.component";
import { AdSlotComponent } from "../../ui/ad-slot/ad-slot.component";
import { ToastService } from "../../ui/toast/toast.service";
import { IncidentCalendarComponent } from "./calendar/calendar.component";
import { CALENDAR_WINDOW_PAD_DAYS, incidentCoversDate } from "./data/calendar-date.util";
import {
  INSIDEN_INCIDENTS_QUERY,
  INSIDEN_MONTH_QUERY,
  type CalendarIncident,
} from "./data/insiden.queries";
import { INSIDEN_MONTHLY_HISTORY_QUERY } from "./data/insiden-history.queries";
import { IncidentCardComponent } from "./incident-card/incident-card.component";
import { InsidenPage } from "./insiden.page";
import { LinksSectionComponent } from "./links-section/links-section.component";

@Component({ selector: "app-route-stub", template: "" })
class RouteStub {}

const KJL = { id: "3", code: "KJL", displayName: "Kelana Jaya Line" };
const AG = { id: "1", code: "AG", displayName: "Ampang Line" };
const KGL = { id: "10", code: "KGL", displayName: "Kajang Line" };

function incident(
  id: string,
  severity: CalendarIncident["severity"],
  lines: CalendarIncident["lines"],
  startDatetime: string,
  endDatetime: string | null,
): CalendarIncident {
  return {
    id,
    severity,
    lines,
    startDatetime,
    endDatetime,
    status: "LIVE",
    title: `Incident ${id}`,
    brief: "",
    details: "",
    hasDetails: false,
    longTerm: false,
    vehicles: [],
    stations: [],
    categories: [],
    chronologies: [],
    medias: [],
  } as unknown as CalendarIncident;
}

/**
 * Four incidents covering 5 October, plus one ongoing incident that started AFTER the selected day:
 * an open-ended incident covers every day from its start, so only one that has not started yet falls
 * outside the day list and into the "Ongoing & Long-Running" section.
 */
const INCIDENTS: CalendarIncident[] = [
  incident("a", "MAJOR", [KJL], "2026-10-05T08:00:00", "2026-10-05T10:00:00"),
  incident("b", "MINOR", [KJL, AG], "2026-10-05T09:00:00", "2026-10-05T11:00:00"),
  incident("c", "MINOR", [KGL], "2026-10-05T07:00:00", "2026-10-05T08:00:00"),
  incident("e", "OTHERS", [], "2026-10-05T06:00:00", "2026-10-05T07:00:00"),
  incident("d", "MINOR", [AG], "2026-10-20T08:00:00", null),
];

describe("InsidenPage incident filters", () => {
  let fixture: ComponentFixture<InsidenPage>;
  let httpMock: HttpTestingController;
  let router: Router;
  let pins: WritableSignal<string[]>;
  let hydrated: WritableSignal<boolean>;

  beforeEach(async () => {
    pins = signal<string[]>([]);
    hydrated = signal(true);
    await TestBed.configureTestingModule({
      imports: [InsidenPage],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClientTesting(),
        provideRouter([{ path: "**", component: RouteStub }]),
        {
          provide: PreferencesService,
          useValue: { pinnedLineIds: pins.asReadonly(), hydrated: hydrated.asReadonly() },
        },
        {
          provide: AuthService,
          useValue: { isLoggedIn: () => false, isAdmin: () => false, user: () => null },
        },
        { provide: GraphQLClient, useValue: { request: vi.fn() } },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), info: vi.fn() } },
      ],
    })
      .overrideComponent(InsidenPage, {
        // Chrome, ads and the children pull in live services; the page's own filtering is what is
        // under test, so the children are inert elements whose bound inputs the spec reads back.
        remove: {
          imports: [
            AppNavComponent,
            AppFooterComponent,
            AdSlotComponent,
            IncidentCardComponent,
            IncidentCalendarComponent,
            LinksSectionComponent,
          ],
        },
        add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] },
      })
      .compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    httpMock.verify();
  });

  type ReadMatcher = (request: {
    body?: { query?: string; variables?: unknown } | null;
  }) => boolean;
  const isMonthRead: ReadMatcher = (request) => request.body?.query === INSIDEN_MONTH_QUERY;
  /** The full read for one kind of card: `"ongoing"` (the unresolved incidents) or `"date"` (the
   * CLOSED incidents covering the selected day; the day read also carries `ongoing: false`). */
  const isCardRead =
    (kind: "ongoing" | "date"): ReadMatcher =>
    (request) => {
      const filters = (
        request.body?.variables as { filters?: { ongoing?: boolean; date?: unknown } } | undefined
      )?.filters;
      return (
        request.body?.query === INSIDEN_INCIDENTS_QUERY &&
        (kind === "ongoing" ? filters?.ongoing === true : filters?.date !== undefined)
      );
    };

  /** Answers the page's reads the way the API would from `incidents` (all in the month's window):
   * the month read with all of them, the unresolved read with the open-ended ones and the day read
   * with the CLOSED ones covering `day`. `ongoing: false` skips that read, which a new day does not
   * repeat. */
  function answerReads(
    incidents: CalendarIncident[],
    day: string,
    { ongoing = true, month = true } = {},
  ): void {
    if (month) {
      httpMock.expectOne(isMonthRead).flush({ data: { calendarIncidents: incidents } });
    }
    if (ongoing) {
      httpMock.expectOne(isCardRead("ongoing")).flush({
        data: { calendarIncidents: incidents.filter((entry) => entry.endDatetime === null) },
      });
    }
    httpMock.expectOne(isCardRead("date")).flush({
      data: {
        calendarIncidents: incidents.filter(
          (entry) => entry.endDatetime !== null && incidentCoversDate(entry, day),
        ),
      },
    });
  }

  /** Boots the page on `url` (query string included) with the incidents reads answered. */
  async function boot(url = "/", incidents: CalendarIncident[] = INCIDENTS): Promise<void> {
    await router.navigateByUrl(url);
    fixture = TestBed.createComponent(InsidenPage);
    fixture.componentRef.setInput("date", "2026-10-05");
    fixture.detectChanges();
    TestBed.tick();
    answerReads(incidents, "2026-10-05");
    await fixture.whenStable();
    fixture.detectChanges();
  }

  /** Lets a click's router write land and the page re-render from the new URL. */
  async function settle(): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;

  function byTestId(id: string): HTMLElement {
    const el = root().querySelector<HTMLElement>(`[data-testid="${id}"]`);
    if (!el) {
      throw new Error(`no [data-testid="${id}"]`);
    }
    return el;
  }

  /** The cards in the section headed `heading`. */
  function cardsIn(heading: string): Element[] {
    const section = [...root().querySelectorAll("section")].find((candidate) =>
      candidate.querySelector("h2")?.textContent?.includes(heading),
    );
    return [...(section?.querySelectorAll("app-incident-card") ?? [])];
  }

  /** The `incident` each card in the section headed `heading` was handed, by id. */
  function cardIdsIn(heading: string): string[] {
    return cardsIn(heading).map((card) => (Reflect.get(card, "incident") as CalendarIncident).id);
  }

  function calendarIncidentIds(): string[] {
    const calendar = root().querySelector("app-incident-calendar");
    return (Reflect.get(calendar as Element, "incidents") as CalendarIncident[]).map(
      (entry) => entry.id,
    );
  }

  const dayIds = (): string[] => cardIdsIn("October 5, 2026").sort();
  const pinnedIds = (): string[] => cardIdsIn("Ongoing").sort();

  function chipCodes(): string[] {
    return [...root().querySelectorAll<HTMLElement>('[data-testid^="filter-line-"]')].map(
      (chip) => chip.textContent?.trim() ?? "",
    );
  }

  function pressed(id: string): boolean {
    return byTestId(id).getAttribute("aria-pressed") === "true";
  }

  async function chooseSeverity(value: string): Promise<void> {
    byTestId(`filter-severity-${value}`).click();
    await settle();
  }

  describe("without a filter", () => {
    it("shows every loaded incident and offers a chip for each line they reference", async () => {
      await boot();

      expect(dayIds()).toEqual(["a", "b", "c", "e"]);
      expect(pinnedIds()).toEqual(["d"]);
      // Sorted by code, none pinned.
      expect(chipCodes()).toEqual(["AG", "KGL", "KJL"]);
      expect(root().querySelector('[data-testid="filter-clear"]')).toBeNull();
      // The live region is always in the DOM (a region created together with its text is not
      // announced), and empty until a filter gives it something to say.
      expect(byTestId("filter-count").getAttribute("aria-live")).toBe("polite");
      expect(byTestId("filter-count").textContent?.trim()).toBe("");
    });

    it("says the filters apply to the shown month's loaded window, not all history", async () => {
      await boot();

      const note = byTestId("filter-scope").textContent ?? "";
      expect(note).toContain("October 2026");
      // Interpolated from the read's own constant, so the copy cannot drift from the window.
      expect(note).toContain(`${CALENDAR_WINDOW_PAD_DAYS} days either side`);
      expect(note).toContain("ongoing");
      expect(note).toContain("not to all history");
    });

    it("lists an unresolved incident that had started by the day with the day's, not pinned", async () => {
      // The day read returns closed incidents only; an open-ended one covers every day from its start,
      // so it comes from the unresolved read and joins the day list.
      await boot("/", [...INCIDENTS, incident("f", "MINOR", [AG], "2026-10-01T08:00:00", null)]);

      expect(dayIds()).toEqual(["a", "b", "c", "e", "f"]);
      expect(pinnedIds()).toEqual(["d"]);
    });

    it("shows an incident once when the unresolved read and the day read both hold it", async () => {
      // The two reads are not simultaneous: an incident closed between them is open-ended in one
      // answer and closed in the other, and the later (day) answer is the one on screen.
      const open = incident("f", "MINOR", [AG], "2026-10-01T08:00:00", null);
      const closed = { ...open, endDatetime: "2026-10-06T08:00:00" };
      await router.navigateByUrl("/");
      fixture = TestBed.createComponent(InsidenPage);
      fixture.componentRef.setInput("date", "2026-10-05");
      fixture.detectChanges();
      TestBed.tick();
      httpMock.expectOne(isMonthRead).flush({ data: { calendarIncidents: [closed] } });
      httpMock.expectOne(isCardRead("ongoing")).flush({ data: { calendarIncidents: [open] } });
      httpMock.expectOne(isCardRead("date")).flush({ data: { calendarIncidents: [closed] } });
      await fixture.whenStable();
      fixture.detectChanges();

      expect(dayIds()).toEqual(["f"]);
      expect(pinnedIds()).toEqual([]);
      const card = cardsIn("October 5, 2026")[0];
      expect((Reflect.get(card, "incident") as CalendarIncident).endDatetime).toBe(
        "2026-10-06T08:00:00",
      );
    });

    it("hands the calendar the same incidents it would have had before filters existed", async () => {
      await boot();

      expect(calendarIncidentIds().sort()).toEqual(["a", "b", "c", "d", "e"]);
    });

    it("leads the chips with the reader's pinned lines", async () => {
      pins.set(["10"]);
      await boot();

      expect(chipCodes()).toEqual(["KGL", "AG", "KJL"]);
    });
  });

  describe("line filter", () => {
    it("narrows the day list, the pinned section and the calendar to the chosen line", async () => {
      await boot();

      byTestId("filter-line-3").click();
      await settle();

      expect(router.url).toBe("/?lines=3");
      expect(dayIds()).toEqual(["a", "b"]);
      expect(pinnedIds()).toEqual([]);
      expect(calendarIncidentIds().sort()).toEqual(["a", "b"]);
      expect(pressed("filter-line-3")).toBe(true);
      expect(pressed("filter-line-1")).toBe(false);
    });

    it("keeps every chip while narrowed, so another line can still be added", async () => {
      await boot();

      byTestId("filter-line-3").click();
      await settle();

      expect(chipCodes()).toEqual(["AG", "KGL", "KJL"]);
    });

    it("widens to the union when a second line is added, and back when one is removed", async () => {
      await boot();

      byTestId("filter-line-3").click();
      await settle();
      byTestId("filter-line-10").click();
      await settle();
      expect(router.url).toBe("/?lines=3,10");
      expect(dayIds()).toEqual(["a", "b", "c"]);

      byTestId("filter-line-3").click();
      await settle();
      expect(router.url).toBe("/?lines=10");
      expect(dayIds()).toEqual(["c"]);
    });

    it("removes the param entirely when the last line is deselected", async () => {
      await boot("/?lines=3");

      byTestId("filter-line-3").click();
      await settle();

      expect(router.url).toBe("/");
      expect(dayIds()).toEqual(["a", "b", "c", "e"]);
    });

    it("renders a deep link filtered on the very first render", async () => {
      await boot("/?lines=3,10");

      expect(dayIds()).toEqual(["a", "b", "c"]);
      expect(pressed("filter-line-3")).toBe(true);
      expect(pressed("filter-line-10")).toBe(true);
      expect(pressed("filter-line-1")).toBe(false);
    });

    it("ignores junk in ?lines= instead of breaking", async () => {
      await boot("/?lines=3,%3Cscript%3E,,zzz%20zzz");

      expect(dayIds()).toEqual(["a", "b"]);
    });
  });

  describe("severity filter", () => {
    it("narrows to one severity and writes it to the URL", async () => {
      await boot();

      await chooseSeverity("major");

      expect(router.url).toBe("/?severity=major");
      expect(dayIds()).toEqual(["a"]);
      expect(pinnedIds()).toEqual([]);
    });

    it("reads ?severity= on load and shows that chip as pressed", async () => {
      await boot("/?severity=minor");

      expect(dayIds()).toEqual(["b", "c"]);
      expect(pressed("filter-severity-minor")).toBe(true);
      expect(pressed("filter-severity-major")).toBe(false);
      expect(pressed("filter-severity-all")).toBe(false);
    });

    it("presses All by default and offers no native select (the report form owns the first one)", async () => {
      await boot();

      expect(pressed("filter-severity-all")).toBe(true);
      expect(root().querySelector("select")).toBeNull();
      expect(byTestId("filter-severity").getAttribute("role")).toBe("group");
      expect(byTestId("filter-severity").getAttribute("aria-label")).toBe("Severity");
    });

    it("combines with a line filter", async () => {
      await boot("/?lines=3&severity=minor");

      expect(dayIds()).toEqual(["b"]);
    });

    it("returns to all and drops the param when All is pressed", async () => {
      await boot("/?severity=major");

      await chooseSeverity("all");

      expect(router.url).toBe("/");
      expect(dayIds()).toEqual(["a", "b", "c", "e"]);
    });

    it("treats an unknown ?severity= as no filter", async () => {
      await boot("/?severity=catastrophic");

      expect(dayIds()).toEqual(["a", "b", "c", "e"]);
    });
  });

  describe("My lines", () => {
    it("seeds the line selection from the pinned lines and writes mine=1", async () => {
      pins.set(["3"]);
      await boot();

      byTestId("filter-mine").click();
      await settle();

      expect(router.url).toBe("/?mine=1");
      expect(pressed("filter-mine")).toBe(true);
      expect(dayIds()).toEqual(["a", "b"]);
      // The pinned line's chip reads as selected too: the selection IS the pins.
      expect(pressed("filter-line-3")).toBe(true);
    });

    it("shows how many lines are pinned", async () => {
      pins.set(["3", "1"]);
      await boot();

      expect(byTestId("filter-mine").textContent?.replace(/\s+/g, " ").trim()).toBe("My lines (2)");
    });

    it("turns off, and clears the line selection, when pressed again", async () => {
      pins.set(["3"]);
      await boot("/?mine=1");

      byTestId("filter-mine").click();
      await settle();

      expect(router.url).toBe("/");
      expect(pressed("filter-mine")).toBe(false);
      expect(dayIds()).toEqual(["a", "b", "c", "e"]);
    });

    it("edits a COPY of the pins when a chip is pressed, and stops being 'mine'", async () => {
      pins.set(["3", "1"]);
      await boot("/?mine=1");
      expect(dayIds()).toEqual(["a", "b"]);

      byTestId("filter-line-3").click();
      await settle();

      // Pins were KJL + AG; removing KJL leaves AG as an explicit selection.
      expect(router.url).toBe("/?lines=1");
      expect(pressed("filter-mine")).toBe(false);
      expect(dayIds()).toEqual(["b"]);
    });

    it("tracks the reader's pins live, so a deep link resolves per reader", async () => {
      await boot("/?mine=1");
      // Nothing pinned yet (the server render and the first client render both see this).
      expect(dayIds()).toEqual(["a", "b", "c", "e"]);

      pins.set(["10"]);
      await settle();

      expect(dayIds()).toEqual(["c"]);
    });

    it("explains an empty pin list instead of showing an empty page", async () => {
      await boot("/?mine=1");

      expect(byTestId("filter-no-pins").textContent).toContain("not pinned any lines");
      expect(dayIds()).toEqual(["a", "b", "c", "e"]);
    });

    it("waits for the pins to be read back before saying there are none", async () => {
      hydrated.set(false);
      await boot("/?mine=1");
      expect(root().querySelector('[data-testid="filter-no-pins"]')).toBeNull();

      // localStorage read, and the rider really has none.
      hydrated.set(true);
      await settle();
      expect(byTestId("filter-no-pins").textContent).toContain("not pinned any lines");
    });

    it("never shows it to a rider whose pins arrive with the read-back", async () => {
      hydrated.set(false);
      await boot("/?mine=1");

      pins.set(["3"]);
      hydrated.set(true);
      await settle();

      expect(root().querySelector('[data-testid="filter-no-pins"]')).toBeNull();
      expect(dayIds()).toEqual(["a", "b"]);
    });

    it("lets an explicit ?lines= win over mine=1", async () => {
      pins.set(["10"]);
      await boot("/?mine=1&lines=3");

      expect(dayIds()).toEqual(["a", "b"]);
      expect(pressed("filter-mine")).toBe(false);
    });
  });

  describe("state around the filter", () => {
    it("counts what matches out of what was loaded", async () => {
      await boot("/?lines=3");

      expect(byTestId("filter-count").textContent?.replace(/\s+/g, " ").trim()).toBe(
        "Showing 2 of 5.",
      );
    });

    it("fills the live region when a filter turns on, so the count is announced", async () => {
      await boot();
      const region = byTestId("filter-count");
      expect(region.textContent?.trim()).toBe("");

      byTestId("filter-line-3").click();
      await settle();

      // The SAME element, now with text: a screen reader announces a change, not a new node.
      expect(byTestId("filter-count")).toBe(region);
      expect(region.textContent?.replace(/\s+/g, " ").trim()).toBe("Showing 2 of 5.");
    });

    it("moves keyboard focus to My lines when Clear filters removes itself", async () => {
      await boot("/?lines=3");
      const clear = byTestId("filter-clear");
      clear.focus();
      expect(document.activeElement).toBe(clear);

      clear.click();
      await settle();

      expect(root().querySelector('[data-testid="filter-clear"]')).toBeNull();
      expect(document.activeElement).toBe(byTestId("filter-mine"));
    });

    it("clears everything with one button and removes every param", async () => {
      pins.set(["3"]);
      await boot("/?lines=3&severity=major");
      expect(router.url).toBe("/?lines=3&severity=major");

      byTestId("filter-clear").click();
      await settle();

      expect(router.url).toBe("/");
      expect(dayIds()).toEqual(["a", "b", "c", "e"]);
    });

    it("says so when the filter leaves the selected day empty", async () => {
      await boot("/?lines=10&severity=major");

      expect(byTestId("day-empty").textContent?.trim()).toBe(
        "No incidents match the filters on this day.",
      );
    });

    it("keeps the plain empty message when no filter is active", async () => {
      await boot("/", []);

      expect(byTestId("day-empty").textContent?.trim()).toBe("No incidents on this day.");
    });

    it("surfaces a selected line that has no chip, so the filter is never invisible", async () => {
      await boot("/?lines=3,999");

      expect(byTestId("filter-unlisted").textContent?.replace(/\s+/g, " ")).toContain(
        "1 selected line has no incident in this window.",
      );
    });

    describe("while the next month loads", () => {
      /** Moves the page to November and leaves its month read in flight (the day's is answered). */
      function startNextMonth(): ReturnType<HttpTestingController["expectOne"]> {
        fixture.componentRef.setInput("date", "2026-11-03");
        fixture.detectChanges();
        TestBed.tick();
        const read = httpMock.expectOne(isMonthRead);
        answerReads([], "2026-11-03", { ongoing: false, month: false });
        fixture.detectChanges();
        return read;
      }

      it("keeps the filter bar and its line chips instead of blinking them out", async () => {
        await boot("/?lines=3");
        const bar = byTestId("incident-filters");
        const chip = byTestId("filter-line-3");

        const read = startNextMonth();

        // `data()` is dropped the moment the month changes; the strip and the very same chip stay.
        expect(byTestId("incident-filters")).toBe(bar);
        expect(byTestId("filter-line-3")).toBe(chip);
        expect(chipCodes()).toEqual(["AG", "KGL", "KJL"]);
        read.flush({ data: { calendarIncidents: [] } });
        await settle();
      });

      it("does not announce a count or a missing line for data it does not have yet", async () => {
        await boot("/?lines=3");
        expect(byTestId("filter-count").textContent?.replace(/\s+/g, " ").trim()).toBe(
          "Showing 2 of 5.",
        );

        const read = startNextMonth();

        // No "Showing 0 of 0." and no "1 selected line has no incident in this window." for the
        // length of the request: both would be claims about a month that has not arrived.
        expect(byTestId("filter-count").textContent?.trim()).toBe("");
        expect(root().querySelector('[data-testid="filter-unlisted"]')).toBeNull();

        read.flush({ data: { calendarIncidents: [] } });
        await settle();
        expect(byTestId("filter-count").textContent?.replace(/\s+/g, " ").trim()).toBe(
          "Showing 0 of 0.",
        );
        expect(byTestId("filter-unlisted").textContent).toContain("1 selected line has");
        expect(chipCodes()).toEqual([]);
      });
    });

    describe("while a picked day's cards load", () => {
      it("holds the day list's place and leaves the pinned section and the month alone", async () => {
        await boot();
        const pinnedCard = cardsIn("Ongoing")[0];

        fixture.componentRef.setInput("date", "2026-10-06");
        fixture.detectChanges();
        TestBed.tick();
        // Only the day's cards are read: the month is the same, and the unresolved read is per page.
        const read = httpMock.expectOne(isCardRead("date"));
        httpMock.expectNone(isMonthRead);
        httpMock.expectNone(isCardRead("ongoing"));
        fixture.detectChanges();

        expect(root().querySelector('[data-testid="day-loading"]')).not.toBeNull();
        expect(root().querySelector('[data-testid="day-empty"]')).toBeNull();
        expect(cardsIn("Ongoing")[0]).toBe(pinnedCard);
        expect(calendarIncidentIds().sort()).toEqual(["a", "b", "c", "d", "e"]);

        read.flush({ data: { calendarIncidents: [] } });
        await settle();
        expect(root().querySelector('[data-testid="day-loading"]')).toBeNull();
        expect(byTestId("day-empty").textContent?.trim()).toBe("No incidents on this day.");
        expect(cardsIn("Ongoing")[0]).toBe(pinnedCard);
      });
    });

    it("keeps the filters in the URL when a day is picked", async () => {
      await boot("/?lines=3&severity=major");
      const navigate = vi.spyOn(router, "navigate").mockResolvedValue(true);

      (
        fixture.componentInstance as unknown as { onDaySelected(dateKey: string): void }
      ).onDaySelected("2026-10-06");

      expect(navigate).toHaveBeenCalledWith(["/insiden", "2026-10-06"], {
        queryParamsHandling: "preserve",
      });
    });
  });

  describe("Export month", () => {
    /** The `download` attribute and Blob of every anchor click, in click order. */
    const downloads: { filename: string; blob: Blob }[] = [];
    const urlStatics = URL as unknown as { createObjectURL?: unknown; revokeObjectURL?: unknown };
    const originalStatics = {
      create: urlStatics.createObjectURL,
      revoke: urlStatics.revokeObjectURL,
    };
    let lastBlob: Blob;

    /** Began in September and ran into October: loaded (the window pads the month) but not
     * "started in October". */
    const SPANNING = incident("s", "MINOR", [AG], "2026-09-28T08:00:00", "2026-10-06T08:00:00");

    function readBlobText(blob: Blob): Promise<string> {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(blob);
      });
    }

    function exportMonth(format: "csv" | "ics"): void {
      (
        fixture.componentInstance as unknown as { onExportMonth(format: "csv" | "ics"): void }
      ).onExportMonth(format);
    }

    function calendarExportCount(): number {
      return Reflect.get(root().querySelector("app-incident-calendar") as Element, "exportCount");
    }

    beforeEach(() => {
      downloads.length = 0;
      urlStatics.createObjectURL = vi.fn((blob: Blob) => {
        lastBlob = blob;
        return "blob:fake";
      });
      urlStatics.revokeObjectURL = vi.fn();
      vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: {
        getAttribute(name: string): string | null;
      }) {
        downloads.push({ filename: this.getAttribute("download") ?? "", blob: lastBlob });
      });
    });

    afterEach(() => {
      urlStatics.createObjectURL = originalStatics.create;
      urlStatics.revokeObjectURL = originalStatics.revoke;
      vi.restoreAllMocks();
    });

    it("tells the calendar how many incidents started in the shown month", async () => {
      await boot("/", [...INCIDENTS, SPANNING]);

      // a, b, c, e and d started in October; the spanning one started in September.
      expect(calendarExportCount()).toBe(5);
    });

    it("counts only what survives the filter", async () => {
      await boot("/?lines=3", [...INCIDENTS, SPANNING]);

      expect(calendarExportCount()).toBe(2);
    });

    it("writes the filtered month as a CSV, oldest first, named for the month and the filter", async () => {
      await boot("/?lines=3", [...INCIDENTS, SPANNING]);

      exportMonth("csv");

      expect(downloads).toHaveLength(1);
      // A filtered file says so: a CSV of one line's incidents must not pass for the whole month.
      expect(downloads[0]?.filename).toBe("insiden-2026-10-kjl.csv");
      expect(downloads[0]?.blob.type).toBe("text/csv;charset=utf-8;");
      const rows = (await readBlobText(downloads[0]?.blob as Blob))
        .split("\r\n")
        .filter((line) => line !== "");
      expect(rows[0]).toBe("date,title,severity,lines,stations,status,url");
      // a (08:00) and b (09:00), both on KJL: oldest first, nothing else.
      expect(rows).toHaveLength(3);
      expect(rows[1]).toBe(
        "2026-10-05,Incident a,MAJOR,KJL,,LIVE,https://community.mlptf.org.my/insiden/2026-10-05",
      );
      expect(rows[2]).toContain("Incident b,MINOR,KJL; AG");
    });

    it("writes the same month as an iCalendar with one event per incident", async () => {
      await boot("/?lines=3", [...INCIDENTS, SPANNING]);

      exportMonth("ics");

      expect(downloads).toHaveLength(1);
      expect(downloads[0]?.filename).toBe("insiden-2026-10-kjl.ics");
      expect(downloads[0]?.blob.type).toBe("text/calendar;charset=utf-8");
      const ics = await readBlobText(downloads[0]?.blob as Blob);
      expect(ics.match(/^BEGIN:VEVENT/gm)).toHaveLength(2);
      expect(ics).toContain("UID:incident-a@community.mlptf.org.my");
      expect(ics).toContain("UID:incident-b@community.mlptf.org.my");
      expect(ics).not.toContain("UID:incident-c@");
      expect(ics).toContain("DTSTART;TZID=Asia/Kuala_Lumpur:20261005T080000");
    });

    it("adds each filter word to the filename: lines in order, then the severity", async () => {
      await boot("/?lines=3,1&severity=minor", [...INCIDENTS, SPANNING]);

      exportMonth("csv");
      exportMonth("ics");

      expect(downloads.map((download) => download.filename)).toEqual([
        "insiden-2026-10-kjl-ag-minor.csv",
        "insiden-2026-10-kjl-ag-minor.ics",
      ]);
    });

    it("names a severity-only filter by the severity alone", async () => {
      await boot("/?severity=major", [...INCIDENTS, SPANNING]);

      exportMonth("csv");

      expect(downloads[0]?.filename).toBe("insiden-2026-10-major.csv");
    });

    it("names a selected line that no chip covers by its id", async () => {
      // Line 99 has no incident in the window, so there is no chip and no code to name it by; the
      // KJL incidents still export.
      await boot("/?lines=3,99", [...INCIDENTS, SPANNING]);

      exportMonth("csv");

      expect(downloads[0]?.filename).toBe("insiden-2026-10-kjl-line99.csv");
    });

    it("leaves unapproved reports out of the count and out of both files", async () => {
      const unapproved = (
        id: string,
        status: CalendarIncident["status"],
        start: string,
      ): CalendarIncident => ({
        ...incident(id, "MAJOR", [KJL], start, null),
        status,
      });
      await boot("/", [
        ...INCIDENTS,
        unapproved("x1", "DRAFT", "2026-10-06T08:00:00"),
        unapproved("x2", "PENDING_APPROVAL", "2026-10-07T08:00:00"),
        unapproved("x3", "REJECTED", "2026-10-08T08:00:00"),
      ]);

      // Five approved incidents started in October; the three reports nobody vetted are not counted.
      expect(calendarExportCount()).toBe(5);
      exportMonth("csv");
      exportMonth("ics");

      const csv = await readBlobText(downloads[0]?.blob as Blob);
      const rows = csv.split("\r\n").filter((line) => line !== "");
      expect(rows).toHaveLength(6);
      expect(rows.every((row, index) => index === 0 || row.includes(",LIVE,"))).toBe(true);
      expect(csv).not.toMatch(/Incident x\d/);
      const ics = await readBlobText(downloads[1]?.blob as Blob);
      expect(ics.match(/^BEGIN:VEVENT/gm)).toHaveLength(5);
      expect(ics).not.toContain("incident-x");
      expect(ics).not.toContain("STATUS:CANCELLED");
      expect(ics).not.toContain("STATUS:TENTATIVE");
    });

    it("downloads nothing when only unapproved reports started in the month", async () => {
      const draft: CalendarIncident = {
        ...incident("x1", "MAJOR", [KJL], "2026-10-06T08:00:00", null),
        status: "DRAFT",
      };
      await boot("/", [draft]);

      exportMonth("csv");

      expect(calendarExportCount()).toBe(0);
      expect(downloads).toEqual([]);
    });

    it("exports the whole month when no filter is active", async () => {
      await boot("/", [...INCIDENTS, SPANNING]);

      exportMonth("csv");

      const rows = (await readBlobText(downloads[0]?.blob as Blob))
        .split("\r\n")
        .filter((line) => line !== "");
      // Header + a, b, c, e (5 Oct) + d (20 Oct); the September starter is not in October's file.
      expect(rows).toHaveLength(6);
      expect(rows.join("\n")).not.toContain("Incident s");
    });

    it("downloads nothing when the filtered month is empty", async () => {
      await boot("/?lines=10&severity=major", [...INCIDENTS, SPANNING]);

      exportMonth("csv");
      exportMonth("ics");

      expect(calendarExportCount()).toBe(0);
      expect(downloads).toEqual([]);
    });
  });

  describe("Last 12 months section", () => {
    const isHistoryRead = (request: { body?: { query?: string } | null }): boolean =>
      request.body?.query === INSIDEN_MONTHLY_HISTORY_QUERY;

    const historyToggle = (): HTMLElement => byTestId("incident-history-toggle");

    it("is mounted on the incidents tab, collapsed, with no read of its own", async () => {
      await boot();

      expect(root().querySelector('[data-testid="incident-history"]')).not.toBeNull();
      expect(historyToggle().getAttribute("aria-expanded")).toBe("false");
      expect(httpMock.match(isHistoryRead)).toHaveLength(0);
    });

    it("reads the 12 months ending at the selected month once it is opened", async () => {
      await boot();

      historyToggle().click();
      fixture.detectChanges();

      // 5 October 2026 -> November 2025 .. October 2026 -> calendar years 2025 and 2026, read whole
      // (month edges on both bounds, so no month is counted partially).
      const request = httpMock.expectOne(isHistoryRead);
      expect(request.request.body.variables).toEqual({
        startDate: "2025-01-01",
        endDate: "2026-12-31",
      });
      request.flush({ data: { calendarIncidentsBySeverityCount: [] } });
      await settle();
    });

    it("follows the month when the route moves to another year pair", async () => {
      await boot();
      historyToggle().click();
      fixture.detectChanges();
      httpMock.expectOne(isHistoryRead).flush({ data: { calendarIncidentsBySeverityCount: [] } });
      await settle();

      fixture.componentRef.setInput("date", "2027-01-10");
      fixture.detectChanges();
      TestBed.tick();
      answerReads([], "2027-01-10", { ongoing: false });
      const history = httpMock.expectOne(isHistoryRead);

      expect(history.request.body.variables).toEqual({
        startDate: "2026-01-01",
        endDate: "2027-12-31",
      });
      history.flush({ data: { calendarIncidentsBySeverityCount: [] } });
      await settle();
    });

    it("does not read the history again when the route moves within the same pair of years", async () => {
      await boot();
      historyToggle().click();
      fixture.detectChanges();
      httpMock.expectOne(isHistoryRead).flush({ data: { calendarIncidentsBySeverityCount: [] } });
      await settle();

      // October 2026 -> March 2026: the incidents window changes (a new month), the history's does not.
      fixture.componentRef.setInput("date", "2026-03-10");
      fixture.detectChanges();
      TestBed.tick();
      answerReads([], "2026-03-10", { ongoing: false });
      await settle();

      expect(httpMock.match(isHistoryRead)).toHaveLength(0);
    });

    it("is not rendered on the Submitted Links tab", async () => {
      await boot();
      const tabs = [...root().querySelectorAll<HTMLButtonElement>("nav button")];
      tabs.find((tab) => tab.textContent?.includes("Submitted Links"))?.click();
      fixture.detectChanges();

      expect(root().querySelector('[data-testid="incident-history"]')).toBeNull();
    });
  });
});
