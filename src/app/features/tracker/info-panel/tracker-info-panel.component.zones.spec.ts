import { provideHttpClient } from "@angular/common/http";
import { provideZonelessChangeDetection } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mytInstant, SPEC_ZONES } from "../../../../testing/naive-myt";
import { TrackerInfoPanelComponent } from "./tracker-info-panel.component";

/** The SSR server (UTC), a Malaysian browser, and a rider abroad in a zone with DST. */
const ZONES = [...SPEC_ZONES, "America/New_York"] as const;

type PanelInternals = { formatCell(col: string, value: string | number): string };

// A GTFS-realtime timestamp is an instant, shown on the Kuala Lumpur clock like every other time in
// the app: a rider in London or New York reads the same text as one in Kuala Lumpur.
describe.each(ZONES)("TrackerInfoPanelComponent's timestamp column in TZ=%s", (zone) => {
  let panel: PanelInternals;

  beforeEach(() => {
    vi.stubEnv("TZ", zone);
    TestBed.configureTestingModule({
      imports: [TrackerInfoPanelComponent],
      providers: [provideZonelessChangeDetection(), provideHttpClient()],
    });
    panel = TestBed.createComponent(TrackerInfoPanelComponent)
      .componentInstance as unknown as PanelInternals;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const seconds = (day: string, time: string) => mytInstant(day, time).getTime() / 1000;

  it("prints an instant on the Kuala Lumpur clock", () => {
    // 18:30 UTC on the 23rd, still the 23rd in London and 14:30 in New York.
    expect(panel.formatCell("timestamp", seconds("2026-10-24", "02:30:00"))).toBe(
      "24/10/2026, 02:30:00",
    );
  });

  it("starts a Kuala Lumpur day at 00:00:00", () => {
    expect(panel.formatCell("timestamp", seconds("2026-10-24", "00:00:00"))).toBe(
      "24/10/2026, 00:00:00",
    );
  });

  it("prints the same text across the hours New York's clocks skip and repeat", () => {
    expect(panel.formatCell("timestamp", seconds("2026-03-08", "15:30:00"))).toBe(
      "08/03/2026, 15:30:00",
    );
    expect(panel.formatCell("timestamp", seconds("2026-11-01", "14:30:00"))).toBe(
      "01/11/2026, 14:30:00",
    );
  });

  it("leaves a value that is not a usable timestamp as it came", () => {
    expect(panel.formatCell("timestamp", 0)).toBe("0");
    expect(panel.formatCell("timestamp", "soon")).toBe("soon");
    expect(panel.formatCell("timestamp", 1e18)).toBe("1000000000000000000");
    expect(panel.formatCell("label", "Train 1")).toBe("Train 1");
  });
});
