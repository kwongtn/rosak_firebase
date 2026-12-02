import { ComponentFixture, TestBed } from "@angular/core/testing";
import { LineDetailsPage } from "./line-details.page";
import { provideRouter } from "@angular/router";
import { provideZonelessChangeDetection } from "@angular/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SpottingFleetStore } from "../data/spotting-fleet.store";
import { SpottingLinesStore } from "../data/spotting-lines.store";
import { provideHttpClientTesting, HttpTestingController } from "@angular/common/http/testing";
import { mytInstant, SPEC_ZONES } from "../../../../testing/naive-myt";

const LINE = { id: "1", code: "L1", displayName: "Line 1", status: "ACTIVE" as const };
const VEHICLE_TYPE = {
  id: "t1",
  internalName: "T1",
  displayName: "Type One",
  vehicleStatusInServiceCount: 16,
  vehicleStatusNotSpottedCount: 0,
  vehicleStatusOutOfServiceCount: 0,
  vehicleStatusDecommissionedCount: 0,
  vehicleStatusMarriedCount: 0,
  vehicleStatusTestingCount: 0,
  vehicleStatusUnknownCount: 0,
  vehicleTotalCount: 16,
  vehicles: [],
};

function stubMatchMedia(matches: boolean): void {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
}

class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = [];
  readonly observed: Element[] = [];
  constructor(private readonly callback: IntersectionObserverCallback) {
    FakeIntersectionObserver.instances.push(this);
  }
  observe(el: Element): void {
    this.observed.push(el);
  }
  disconnect(): void {}
  unobserve(): void {}
  /** Test helper: fake an entry so the page's `_scrolled` signal flips. */
  emit(isIntersecting: boolean): void {
    this.callback(
      [
        {
          boundingClientRect: { width: 100, height: 30 },
          isIntersecting,
        } as IntersectionObserverEntry,
      ],
      this as unknown as IntersectionObserver,
    );
  }
}

function lastObserver(): FakeIntersectionObserver {
  const io = FakeIntersectionObserver.instances.at(-1);
  if (!io) throw new Error("page never created its IntersectionObserver");
  return io;
}

describe("LineDetailsPage (mobile activity bar)", () => {
  let fixture: ComponentFixture<LineDetailsPage>;
  let component: LineDetailsPage;
  let httpMock: HttpTestingController;
  /** What the yearly `LineSpottingBounds` read answers, and the query text it was asked with. */
  let boundsRows: Array<{ dateKey: string }> = [];
  let boundsQueries: string[] = [];
  /** How many fleet reads the page's own requests added, which `drain` answers. */
  let fleetRequestsAnswered: number;

  async function drain(): Promise<void> {
    for (let i = 0; i < 10; i++) {
      TestBed.tick();
      const pending = httpMock.match(() => true);
      if (pending.length === 0) break;
      pending.forEach((r) => {
        const q = String(r.request.body?.query ?? "");
        if (r.request.method === "GET") {
          r.flush([]);
          return;
        }
        if (q.includes("VehicleTypesByLine")) {
          fleetRequestsAnswered++;
          r.flush({ data: { vehicleTypes: [VEHICLE_TYPE] } });
          return;
        }
        if (q.includes("LineSpottingBounds")) {
          boundsQueries.push(q);
          r.flush({ data: { lines: [{ id: "1", vehicleSpottingTrends: boundsRows }] } });
          return;
        }
        if (q.includes("LineSpottingGrid")) {
          r.flush({ data: { lines: [{ id: "1", vehicleSpottingTrends: [] }] } });
          return;
        }
        r.flush({ data: {} });
      });
      fixture.detectChanges();
      TestBed.tick();
    }
  }

  /** `fleetLoaded` has another page (the overview) load line 1's fleet read before this one opens. */
  async function render(mobile: boolean, fleetLoaded = false): Promise<void> {
    fleetRequestsAnswered = 0;
    FakeIntersectionObserver.instances = [];
    vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
    stubMatchMedia(!mobile);

    await TestBed.configureTestingModule({
      imports: [LineDetailsPage],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: SpottingLinesStore, useValue: { lineById: () => LINE } },
      ],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    if (fleetLoaded) {
      TestBed.inject(SpottingFleetStore).forLine("1");
      TestBed.tick();
      httpMock
        .expectOne((r) => String(r.body?.query).includes("VehicleTypesByLine"))
        .flush({ data: { vehicleTypes: [VEHICLE_TYPE] } });
      await new Promise((resolve) => setTimeout(resolve, 0));
      TestBed.tick();
    }
    fixture = TestBed.createComponent(LineDetailsPage);
    component = fixture.componentInstance;
    fixture.componentRef.setInput("lineId", "1");
    fixture.detectChanges();
    TestBed.tick();
    await drain();
    fixture.detectChanges();
  }

  afterEach(() => {
    httpMock
      .match(() => true)
      .forEach((r) => {
        r.flush(r.request.method === "GET" ? [] : { data: {} });
      });
    httpMock.verify();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
    FakeIntersectionObserver.instances = [];
    boundsRows = [];
    boundsQueries = [];
  });

  describe("month navigation bounds", () => {
    /** «« 3mo, « 1mo, 1mo », 3mo »» in display order. */
    function monthButtons(): HTMLButtonElement[] {
      const host = fixture.nativeElement as HTMLElement;
      return Array.from(
        host.querySelectorAll<HTMLButtonElement>('[data-testid="details-month-nav"] button'),
      );
    }

    beforeEach(() => {
      // Only Date: the window ends at "today", March 2026, so it shows January to March.
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(Date.UTC(2026, 2, 15)) });
    });

    it("asks for the line's history by year, not one row per vehicle per month", async () => {
      await render(false);

      expect(boundsQueries).toHaveLength(1);
      expect(boundsQueries[0]).toContain("dateGroup: YEAR");
    });

    it("stops going back at January of the earliest year with data", async () => {
      // The window shows February to April 2025: one month back reaches January 2025, three do not.
      // A later boundary month (say June) would disable the one-month button too.
      vi.setSystemTime(new Date(Date.UTC(2025, 3, 15)));
      boundsRows = [{ dateKey: "2025" }];
      await render(false);

      expect(monthButtons().map((b) => b.disabled)).toEqual([true, false, true, true]);
    });

    it("reads the minimum year whatever the row order", async () => {
      boundsRows = [{ dateKey: "2026" }, { dateKey: "2025" }, { dateKey: "2026" }];
      await render(false);

      expect(monthButtons().map((b) => b.disabled)).toEqual([false, false, true, true]);
    });
  });

  it("hides enriched content when not pinned, shows when pinned", async () => {
    await render(true);

    const host = fixture.nativeElement as HTMLElement;
    const codeSpan = host.querySelector(
      '[data-testid="details-activity-line-code"]',
    ) as HTMLElement;
    const identity = host.querySelector('[data-testid="details-activity-identity"]') as HTMLElement;
    const titleBar = host.querySelector('[data-testid="details-title-bar"]') as HTMLElement;
    expect(codeSpan?.classList.contains("hidden")).toBe(true);
    expect(identity?.classList.contains("hidden")).toBe(true);
    const backChevron = host.querySelector('[data-testid="details-back-chevron"]') as HTMLElement;
    expect(backChevron).toBeTruthy();
    expect(backChevron.classList.contains("w-0")).toBe(true);
    expect(backChevron.classList.contains("w-7")).toBe(false);
    expect(backChevron.classList.contains("opacity-0")).toBe(true);
    expect(backChevron.getAttribute("inert")).toBe("");

    lastObserver().emit(false);
    fixture.detectChanges();

    expect(codeSpan?.classList.contains("hidden")).toBe(false);
    expect(identity?.classList.contains("hidden")).toBe(false);
    expect(titleBar?.classList.contains("-translate-y-full")).toBe(true);
    expect(backChevron.classList.contains("w-7")).toBe(true);
    expect(backChevron.classList.contains("w-0")).toBe(false);
    expect(backChevron.classList.contains("opacity-0")).toBe(false);
    expect(backChevron.getAttribute("inert")).toBeNull();

    lastObserver().emit(true);
    fixture.detectChanges();

    expect(codeSpan?.classList.contains("hidden")).toBe(true);
    expect(identity?.classList.contains("hidden")).toBe(true);
    expect(titleBar?.classList.contains("-translate-y-full")).toBe(false);
    expect(backChevron.classList.contains("w-0")).toBe(true);
    expect(backChevron.classList.contains("opacity-0")).toBe(true);
  });

  it("asks for the line's fleet once when nothing has loaded it", async () => {
    await render(true);

    expect(fleetRequestsAnswered).toBe(1);
  });

  it("shows the fleet another page already loaded at once, without a skeleton or a request", async () => {
    await render(true, true);

    expect(fleetRequestsAnswered).toBe(0);
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector("app-fleet-summary")).not.toBeNull();
    expect(host.querySelector("app-retry-banner")).toBeNull();
  });

  it("shows chip text when pinned", async () => {
    await render(true);

    lastObserver().emit(false);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const identity = host.querySelector('[data-testid="details-activity-identity"]');
    expect(identity?.textContent).toContain("16/16 In Service");
  });

  it("desktop: does not blank the plain title when pinned state flips", async () => {
    await render(false);

    const host = fixture.nativeElement as HTMLElement;
    const plain = host.querySelector('[data-testid="details-activity-title-plain"]') as HTMLElement;
    expect(plain?.classList.contains("hidden")).toBe(false);

    lastObserver().emit(false);
    fixture.detectChanges();
    expect(plain?.classList.contains("hidden")).toBe(false);
    expect(plain?.textContent).toContain("Spotting Activity");
    const backChevron = host.querySelector('[data-testid="details-back-chevron"]') as HTMLElement;
    expect(backChevron?.classList.contains("opacity-0")).toBe(true);
  });

  // The default window ends at the current month, which is a Kuala Lumpur month: the SSR server
  // (UTC) and a Malaysian browser must open the same window.
  describe.each(SPEC_ZONES)("the window's last month in TZ=%s", (zone) => {
    beforeEach(() => {
      vi.stubEnv("TZ", zone);
      vi.useFakeTimers({ toFake: ["Date"] });
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllEnvs();
    });

    function windowLabel(): string | undefined {
      const nav = (fixture.nativeElement as HTMLElement).querySelector(
        '[data-testid="details-month-nav"]',
      );
      return nav?.querySelector("span")?.textContent?.trim();
    }

    it("ends in the Kuala Lumpur month at 03:00 on the 1st, when UTC is still the month before", async () => {
      vi.setSystemTime(mytInstant("2026-11-01", "03:00:00"));
      await render(false);

      expect(windowLabel()).toBe("September – November 2026");
    });

    it("turns the month over at 00:00 Kuala Lumpur, not at 08:00", async () => {
      vi.setSystemTime(mytInstant("2026-11-01", "00:00:00"));
      await render(false);

      expect(windowLabel()).toBe("September – November 2026");
    });

    it("keeps the month until its last second in Kuala Lumpur", async () => {
      vi.setSystemTime(mytInstant("2026-10-31", "23:59:59"));
      await render(false);

      expect(windowLabel()).toBe("August – October 2026");
    });

    it("turns the year over with Kuala Lumpur", async () => {
      vi.setSystemTime(mytInstant("2027-01-01", "03:00:00"));
      await render(false);

      expect(windowLabel()).toBe("November 2026 – January 2027");
    });
  });
});
