import { provideHttpClient } from "@angular/common/http";
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from "@angular/common/http/testing";
import { TestBed, type ComponentFixture } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthService } from "../../core/auth/auth.service";
import { klDateKey } from "../../core/time/kl-date";
import {
  INSIDEN_INCIDENTS_QUERY,
  INSIDEN_MONTH_QUERY,
  type CalendarIncidentSummary,
} from "./data/insiden.queries";
import { calendarMonthRange } from "./data/calendar-date.util";
import { IncidentSheetService } from "./data/incident-sheet.service";
import { InsidenPage } from "./insiden.page";

describe("InsidenPage incident reads", () => {
  let fixture: ComponentFixture<InsidenPage>;

  beforeEach(async () => {
    // `compileComponents()` is required now that the page's template holds a `@defer` block (the
    // incident form waits for its sheet to open): TestBed cannot compile such a component
    // synchronously, even though the override below swaps the template out.
    await TestBed.configureTestingModule({
      imports: [InsidenPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthService, useValue: {} },
      ],
    })
      .overrideComponent(InsidenPage, { set: { template: "", imports: [] } })
      .compileComponents();
  });

  afterEach(() => {
    vi.useRealTimers();
    TestBed.inject(HttpTestingController).verify();
  });

  const http = (): HttpTestingController => TestBed.inject(HttpTestingController);

  /** Lets the answers land and the page react to them (the month cache is filled on that pass). Every
   * open read must be answered first: `whenStable()` waits for them. */
  async function settle(): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
    TestBed.tick();
  }

  /** An incident of the lean month read, starting on `day` of 2024-02 or 2024-03. */
  function summary(id: string, day: string): CalendarIncidentSummary {
    return {
      id,
      startDatetime: `${day}T08:00:00`,
      endDatetime: `${day}T09:00:00`,
      severity: "MINOR",
      title: `Incident ${id}`,
      brief: "",
      longTerm: false,
      status: "LIVE",
      lines: [],
      stations: [],
    };
  }

  /** The lean month read, which must ask for the window `start`..`end` OR unresolved. */
  function monthRead(start: string, end: string): TestRequest {
    const request = http().expectOne((req) => req.body.query === INSIDEN_MONTH_QUERY);
    expect(request.request.body.variables).toEqual({
      filters: { date: { range: { start, end } }, OR: { ongoing: true } },
    });
    expect(request.request.body.query).toContain("calendarIncidents(filters: $filters)");
    return request;
  }

  /** Answers the lean month read with `incidents`. */
  function expectMonth(
    start: string,
    end: string,
    incidents: CalendarIncidentSummary[] = [],
  ): void {
    monthRead(start, end).flush({ data: { calendarIncidents: incidents } });
  }

  /** Answers the full read of the CLOSED incidents covering `date`. */
  function expectDay(date: string): void {
    const request = http().expectOne(
      (req) => req.body.query === INSIDEN_INCIDENTS_QUERY && req.body.variables.filters.date,
    );
    expect(request.request.body.variables).toEqual({
      filters: { date: { exact: date }, ongoing: false },
    });
    request.flush({ data: { calendarIncidents: [] } });
  }

  /** Answers the full read of the unresolved incidents (the pinned section's cards). */
  function expectOngoing(): void {
    const request = http().expectOne(
      (req) =>
        req.body.query === INSIDEN_INCIDENTS_QUERY && req.body.variables.filters.ongoing === true,
    );
    expect(request.request.body.variables).toEqual({ filters: { ongoing: true } });
    request.flush({ data: { calendarIncidents: [] } });
  }

  /** The ids of the month incidents the page holds for the calendar, chips and export. */
  function monthIds(): string[] {
    return (fixture.componentInstance as unknown as { allIncidents(): { id: string }[] })
      .allIncidents()
      .map((incident) => incident.id);
  }

  function expectNoMonthRead(): void {
    http().expectNone((req) => req.body.query === INSIDEN_MONTH_QUERY);
  }

  function boot(date?: string): void {
    fixture = TestBed.createComponent(InsidenPage);
    if (date) {
      fixture.componentRef.setInput("date", date);
    }
    fixture.detectChanges();
    TestBed.tick();
  }

  function goTo(date: string): void {
    fixture.componentRef.setInput("date", date);
    fixture.detectChanges();
    TestBed.tick();
  }

  function reloadIncidents(): void {
    (fixture.componentInstance as unknown as { reloadIncidents(): void }).reloadIncidents();
    fixture.detectChanges();
    TestBed.tick();
  }

  it("reads the current month's padded window, the unresolved incidents and today on the bare route", async () => {
    boot();
    const today = klDateKey();
    const range = calendarMonthRange(today.slice(0, 7));
    expectMonth(range.start, range.end);
    expectOngoing();
    expectDay(today);
    await settle();
  });

  it("defaults the bare route to the Kuala Lumpur day, not the UTC day", async () => {
    // 01:00 MYT on 1 Oct: UTC is still 30 Sep, so a UTC "today" would open (and fetch) September.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-30T17:00:00Z"));
    boot();

    expect(
      (fixture.componentInstance as unknown as { selectedDate(): string }).selectedDate(),
    ).toBe("2026-10-01");
    expectMonth("2026-09-17", "2026-11-14");
    expectOngoing();
    expectDay("2026-10-01");
    await settle();
  });

  /** Boots on `date` and answers its three reads. */
  async function bootAnswered(
    date: string,
    monthStart: string,
    monthEnd: string,
    monthIncidents: CalendarIncidentSummary[] = [],
  ): Promise<void> {
    boot(date);
    expectMonth(monthStart, monthEnd, monthIncidents);
    expectOngoing();
    expectDay(date);
    await settle();
  }

  it("reads only the day's cards for another day of the same month", async () => {
    await bootAnswered("2024-02-29", "2024-01-18", "2024-03-14");

    goTo("2024-02-10");
    expectNoMonthRead();
    expectDay("2024-02-10");
    await settle();
  });

  it("reads a new month once, and answers Prev and Next back to it from the cache", async () => {
    await bootAnswered("2024-02-29", "2024-01-18", "2024-03-14", [summary("feb", "2024-02-10")]);
    expect(monthIds()).toEqual(["feb"]);

    goTo("2024-03-10");
    expectMonth("2024-02-16", "2024-04-14", [summary("mar", "2024-03-05")]);
    expectDay("2024-03-10");
    await settle();
    expect(monthIds()).toEqual(["mar"]);

    // Back to February, then forward to March again: both months are cached, only the days are
    // read, and each month shows its OWN answer (not the other's, and not an empty list).
    goTo("2024-02-29");
    expectNoMonthRead();
    expect(monthIds()).toEqual(["feb"]);
    expectDay("2024-02-29");
    await settle();

    goTo("2024-03-10");
    expectNoMonthRead();
    expect(monthIds()).toEqual(["mar"]);
    expectDay("2024-03-10");
    await settle();
  });

  it("does not read anything again when the sheet closes without a save", async () => {
    // A cancelled report changed nothing; the reload after a save is the form's `saved` output,
    // covered in insiden.page.sheets.spec.ts.
    await bootAnswered("2026-09-17", "2026-08-18", "2026-10-14");

    const sheet = TestBed.inject(IncidentSheetService);
    sheet.open();
    fixture.detectChanges();
    TestBed.tick();
    sheet.close();
    fixture.detectChanges();
    TestBed.tick();
    http().expectNone(
      (req) => req.body.query === INSIDEN_MONTH_QUERY || req.body.query === INSIDEN_INCIDENTS_QUERY,
    );
  });

  it("reads every incident read again after a save", async () => {
    await bootAnswered("2024-02-29", "2024-01-18", "2024-03-14");

    reloadIncidents();
    expectMonth("2024-01-18", "2024-03-14");
    expectOngoing();
    expectDay("2024-02-29");
    await settle();
  });

  it("reads the month again after a save even when the cache had answered it", async () => {
    await bootAnswered("2024-02-29", "2024-01-18", "2024-03-14", [summary("feb", "2024-02-10")]);
    goTo("2024-03-10");
    expectMonth("2024-02-16", "2024-04-14", [summary("mar", "2024-03-05")]);
    expectDay("2024-03-10");
    await settle();
    goTo("2024-02-29");
    expectDay("2024-02-29");
    await settle();

    // February is on screen from the cache, so its read is switched off: a save must switch it on,
    // and the calendar keeps February's incidents on screen until the new answer lands.
    reloadIncidents();
    const reread = monthRead("2024-01-18", "2024-03-14");
    expectOngoing();
    expectDay("2024-02-29");
    expect(monthIds()).toEqual(["feb"]);
    expect((fixture.componentInstance as unknown as { hasLoaded(): boolean }).hasLoaded()).toBe(
      true,
    );
    reread.flush({
      data: { calendarIncidents: [summary("feb", "2024-02-10"), summary("feb2", "2024-02-12")] },
    });
    await settle();
    expect(monthIds()).toEqual(["feb", "feb2"]);

    // The save left March's entry from before it, so March is read again when it is next shown, and
    // meanwhile still shows what it had.
    goTo("2024-03-10");
    const march = monthRead("2024-02-16", "2024-04-14");
    expectDay("2024-03-10");
    expect(monthIds()).toEqual(["mar"]);
    march.flush({ data: { calendarIncidents: [summary("mar", "2024-03-05")] } });
    await settle();
  });

  it("keeps a month cached after a save whose answer is the same as before", async () => {
    await bootAnswered("2024-02-29", "2024-01-18", "2024-03-14", [summary("feb", "2024-02-10")]);

    reloadIncidents();
    expectMonth("2024-01-18", "2024-03-14", [summary("feb", "2024-02-10")]);
    expectOngoing();
    expectDay("2024-02-29");
    await settle();

    // Away and back: the repeated answer was filed as current, so February needs no third read.
    goTo("2024-03-10");
    expectMonth("2024-02-16", "2024-04-14");
    expectDay("2024-03-10");
    await settle();
    goTo("2024-02-29");
    expectNoMonthRead();
    expectDay("2024-02-29");
    await settle();
  });
});
