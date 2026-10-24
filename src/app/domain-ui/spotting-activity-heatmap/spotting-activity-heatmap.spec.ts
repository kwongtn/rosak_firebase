import { provideZonelessChangeDetection } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { mytInstant, SPEC_ZONES } from "../../../testing/naive-myt";
import {
  dateKeyOf,
  SpottingActivityHeatmap,
  type SpottingActivityPoint,
  spottingIntensityClass,
  toSpottingActivityPoints,
} from "./spotting-activity-heatmap";

describe("SpottingActivityHeatmap smoke", () => {
  beforeEach(() => {
    vi.stubGlobal("requestAnimationFrame", (_cb: FrameRequestCallback) => 0);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("creates and renders without throwing", async () => {
    await TestBed.configureTestingModule({
      imports: [SpottingActivityHeatmap],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    const fixture: ComponentFixture<SpottingActivityHeatmap> =
      TestBed.createComponent(SpottingActivityHeatmap);
    fixture.componentRef.setInput("data", []);
    fixture.componentRef.setInput("totalAllTime", 0);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.componentInstance).toBeTruthy();
  });
});

/** The same inputs in the SSR server's zone (UTC) and a Malaysian browser's. */
describe.each(SPEC_ZONES)("heatmap date helpers in TZ=%s", (zone) => {
  beforeAll(() => {
    vi.stubEnv("TZ", zone);
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  describe("dateKeyOf", () => {
    it("keys a date-only value to its own day", () => {
      expect(dateKeyOf(new Date("2026-10-01"))).toBe("2026-10-01");
      expect(dateKeyOf(new Date("2024-02-29"))).toBe("2024-02-29");
    });

    it("keys the UTC-midnight days the grids build to their own day", () => {
      expect(dateKeyOf(new Date(Date.UTC(2026, 9, 1)))).toBe("2026-10-01");
      // Day 0 of October is the last day of September.
      expect(dateKeyOf(new Date(Date.UTC(2026, 9, 0)))).toBe("2026-09-30");
    });
  });

  describe("toSpottingActivityPoints", () => {
    it("counts spottings per day and type, keyed by the API's date-only day", () => {
      const points = toSpottingActivityPoints([
        { spottingDate: "2026-09-30", type: "AT_STATION" },
        { spottingDate: "2026-10-01", type: "AT_STATION" },
        { spottingDate: "2026-10-01", type: "AT_STATION" },
        { spottingDate: "2026-10-01", type: "DEPOT" },
      ]);

      expect(points).toEqual([
        { dateKey: "2026-09-30", eventType: "AT_STATION", count: 1 },
        { dateKey: "2026-10-01", eventType: "AT_STATION", count: 2 },
        { dateKey: "2026-10-01", eventType: "DEPOT", count: 1 },
      ]);
    });

    it("keys each point to the same day the heatmap's own cells use", () => {
      const [point] = toSpottingActivityPoints([{ spottingDate: "2026-10-01", type: "DEPOT" }]);

      expect(point.dateKey).toBe(dateKeyOf(new Date(Date.UTC(2026, 9, 1))));
    });

    it("returns no points for no spottings", () => {
      expect(toSpottingActivityPoints([])).toEqual([]);
    });
  });
});

// The today ring and the preselected year are Kuala Lumpur's, the frame of the API's day keys, so
// the server-rendered grid and the hydrated one agree in every zone.
describe.each(SPEC_ZONES)("SpottingActivityHeatmap's today and year in TZ=%s", (zone) => {
  let fixture: ComponentFixture<SpottingActivityHeatmap>;

  beforeEach(async () => {
    vi.stubEnv("TZ", zone);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.stubGlobal("requestAnimationFrame", (_cb: FrameRequestCallback) => 0);
    await TestBed.configureTestingModule({
      imports: [SpottingActivityHeatmap],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  function render(data: SpottingActivityPoint[] = []): HTMLElement {
    fixture = TestBed.createComponent(SpottingActivityHeatmap);
    fixture.componentRef.setInput("data", data);
    fixture.componentRef.setInput("totalAllTime", 0);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  /** The days wearing the today ring, found by hovering each ringed cell for its tooltip. */
  function ringedDays(root: HTMLElement): string[] {
    return Array.from(root.querySelectorAll("span.animate-pulse")).map((ring) => {
      ring.parentElement?.dispatchEvent(new MouseEvent("mouseenter"));
      fixture.detectChanges();
      return (
        root.querySelector("app-spotting-count-tooltip")?.textContent?.trim().split(" ")[0] ?? ""
      );
    });
  }

  function yearPills(root: HTMLElement): { years: string[]; selected: string[] } {
    const pills = Array.from(root.querySelectorAll("button"));
    return {
      years: pills.map((pill) => pill.textContent?.trim() ?? ""),
      selected: pills
        .filter((pill) => pill.classList.contains("bg-primary"))
        .map((pill) => pill.textContent?.trim() ?? ""),
    };
  }

  it("runs in the zone it names", () => {
    // Guards the matrix itself: a stubbed TZ that never reached Date would test one zone twice.
    expect(new Date(Date.UTC(2026, 9, 1)).getTimezoneOffset()).toBe(zone === "UTC" ? 0 : -480);
  });

  it("rings the Kuala Lumpur day at 02:30, when UTC is still the day before", () => {
    vi.setSystemTime(mytInstant("2026-10-24", "02:30:00"));

    expect(ringedDays(render())).toEqual(["2026-10-24"]);
  });

  it("moves the ring at 00:00 Kuala Lumpur, not at 08:00", () => {
    vi.setSystemTime(mytInstant("2026-10-24", "23:59:59"));
    expect(ringedDays(render())).toEqual(["2026-10-24"]);
    fixture.destroy();

    vi.setSystemTime(mytInstant("2026-10-25", "00:00:00"));
    expect(ringedDays(render())).toEqual(["2026-10-25"]);
  });

  it("preselects the Kuala Lumpur year on New Year's morning and rings its first day", () => {
    vi.setSystemTime(mytInstant("2027-01-01", "03:00:00"));
    const root = render();

    expect(yearPills(root)).toEqual({ years: ["2027"], selected: ["2027"] });
    expect(ringedDays(root)).toEqual(["2027-01-01"]);
  });

  it("offers the Kuala Lumpur year beside the years that have data", () => {
    vi.setSystemTime(mytInstant("2027-01-01", "03:00:00"));
    const root = render([{ dateKey: "2025-06-01", count: 1, eventType: "DEPOT" }]);

    expect(yearPills(root)).toEqual({ years: ["2027", "2025"], selected: ["2027"] });
  });
});

describe("spottingIntensityClass", () => {
  it("is muted for an empty day and darkens by quarter of the busiest day", () => {
    expect(spottingIntensityClass(0, 8)).toBe("bg-muted");
    expect(spottingIntensityClass(2, 8)).toBe("bg-primary/25");
    expect(spottingIntensityClass(3, 8)).toBe("bg-primary/45");
    expect(spottingIntensityClass(5, 8)).toBe("bg-primary/70");
    expect(spottingIntensityClass(7, 8)).toBe("bg-primary");
  });

  it("treats a busiest day of 0 as 1, so a stray count never divides by zero", () => {
    expect(spottingIntensityClass(1, 0)).toBe("bg-primary");
  });
});
