import { CUSTOM_ELEMENTS_SCHEMA, provideZonelessChangeDetection } from "@angular/core";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthService } from "../../core/auth/auth.service";
import { GraphQLClient } from "../../core/graphql/graphql-client";
import { AppFooterComponent } from "../../shell/app-footer/app-footer.component";
import { AppNavComponent } from "../../shell/app-nav/app-nav.component";
import { AdSlotComponent } from "../../ui/ad-slot/ad-slot.component";
import { ToastService } from "../../ui/toast/toast.service";
import { IncidentCalendarComponent } from "./calendar/calendar.component";
import {
  INSIDEN_INCIDENTS_QUERY,
  INSIDEN_MONTH_QUERY,
  type CalendarIncidentSummary,
} from "./data/insiden.queries";
import { IncidentCardComponent } from "./incident-card/incident-card.component";
import { IncidentHistoryComponent } from "./incident-history/incident-history.component";
import { InsidenPage } from "./insiden.page";
import { LinksSectionComponent } from "./links-section/links-section.component";

type Read = { body?: { query?: string; variables?: unknown } | null };
const filtersOf = (read: Read): { ongoing?: boolean; date?: unknown } | undefined =>
  (read.body?.variables as { filters?: { ongoing?: boolean; date?: unknown } } | undefined)
    ?.filters;
const isMonthRead = (read: Read): boolean => read.body?.query === INSIDEN_MONTH_QUERY;
const isOngoingRead = (read: Read): boolean =>
  read.body?.query === INSIDEN_INCIDENTS_QUERY && filtersOf(read)?.ongoing === true;
const isDayRead = (read: Read): boolean =>
  read.body?.query === INSIDEN_INCIDENTS_QUERY && filtersOf(read)?.date !== undefined;

function summary(id: string): CalendarIncidentSummary {
  return {
    id,
    startDatetime: "2024-02-10T08:00:00",
    endDatetime: "2024-02-10T09:00:00",
    severity: "MINOR",
    title: `Incident ${id}`,
    brief: "",
    longTerm: false,
    status: "LIVE",
    lines: [],
    stations: [],
  };
}

/**
 * The page's three reads fail one at a time: one retry banner stands in for the whole page, a month
 * the cache answers is not covered by another month's failure, and "Try Now" reads again only what
 * failed. The real RetryBannerComponent and the page's real template, with the heavy children inert.
 */
describe("InsidenPage failed reads", () => {
  let fixture: ComponentFixture<InsidenPage>;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [InsidenPage],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: AuthService,
          useValue: { isLoggedIn: () => false, isAdmin: () => false, user: () => null },
        },
        { provide: GraphQLClient, useValue: { request: vi.fn() } },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), info: vi.fn() } },
      ],
    })
      .overrideComponent(InsidenPage, {
        remove: {
          imports: [
            AppNavComponent,
            AppFooterComponent,
            AdSlotComponent,
            IncidentCardComponent,
            IncidentCalendarComponent,
            IncidentHistoryComponent,
            LinksSectionComponent,
          ],
        },
        add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] },
      })
      .compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const text = (): string => (root().textContent ?? "").replace(/\s+/g, " ");
  const calendar = (): Element | null => root().querySelector("app-incident-calendar");

  function answer(match: (read: Read) => boolean, incidents: unknown[] = []): void {
    httpMock.expectOne(match).flush({ data: { calendarIncidents: incidents } });
  }

  function fail(match: (read: Read) => boolean): void {
    httpMock
      .expectOne(match)
      .flush({ message: "boom" }, { status: 500, statusText: "Server Error" });
  }

  async function settle(): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
    TestBed.tick();
  }

  function goTo(date: string): void {
    fixture.componentRef.setInput("date", date);
    fixture.detectChanges();
    TestBed.tick();
  }

  function mount(date: string): void {
    fixture = TestBed.createComponent(InsidenPage);
    goTo(date);
  }

  function tryNow(): void {
    [...root().querySelectorAll("button")]
      .find((button) => button.textContent?.includes("Try Now"))
      ?.click();
    TestBed.tick();
  }

  it("replaces the page with a retry banner, and Try Now reads again only the failed read", async () => {
    mount("2024-02-29");
    answer(isMonthRead, [summary("feb")]);
    fail(isOngoingRead);
    answer(isDayRead);
    await settle();

    expect(text()).toContain("Couldn't load incidents.");
    expect(text()).toContain("Retrying in");
    expect(calendar()).toBeNull();

    tryNow();
    httpMock.expectNone(isMonthRead);
    httpMock.expectNone(isDayRead);
    answer(isOngoingRead);
    await settle();

    expect(text()).not.toContain("Couldn't load incidents.");
    expect(calendar()).not.toBeNull();
  });

  it("counts down to the soonest retry, and Try Now reads again every failed read", async () => {
    mount("2024-02-29");
    answer(isMonthRead);
    fail(isOngoingRead);
    answer(isDayRead);
    await settle();
    // The unresolved read has now failed twice, so its next retry is 10 seconds away...
    tryNow();
    fail(isOngoingRead);
    await settle();
    // ...and the day read fails once, 5 seconds away: that one is the countdown shown.
    goTo("2024-02-10");
    fail(isDayRead);
    await settle();
    expect(text()).toMatch(/Retrying in [1-5]s/);

    tryNow();
    httpMock.expectNone(isMonthRead);
    answer(isOngoingRead);
    answer(isDayRead);
    await settle();
    expect(text()).not.toContain("Couldn't load incidents.");
  });

  it("does not cover a month the cache answers with the failure of another month", async () => {
    mount("2024-02-29");
    answer(isMonthRead, [summary("feb")]);
    answer(isOngoingRead);
    answer(isDayRead);
    await settle();

    goTo("2024-03-10");
    fail(isMonthRead);
    answer(isDayRead);
    await settle();
    expect(text()).toContain("Couldn't load incidents.");

    // February was read already: no request, so March's failure says nothing about it.
    goTo("2024-02-29");
    httpMock.expectNone(isMonthRead);
    answer(isDayRead);
    await settle();

    expect(text()).not.toContain("Couldn't load incidents.");
    const incidents = Reflect.get(calendar() as Element, "incidents") as { id: string }[];
    expect(incidents.map((incident) => incident.id)).toEqual(["feb"]);
  });
});
