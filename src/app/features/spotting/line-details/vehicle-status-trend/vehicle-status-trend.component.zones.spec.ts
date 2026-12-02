import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { provideZonelessChangeDetection } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mytInstant, SPEC_ZONES } from "../../../../../testing/naive-myt";
import { VehicleStatusTrendComponent } from "./vehicle-status-trend.component";

// The backend filters its snapshots by Kuala Lumpur date, so the range the chart asks for is a pair
// of Kuala Lumpur dates in every zone: UTC is the SSR server's, Kuala Lumpur the riders' browsers'.
describe.each(SPEC_ZONES)("VehicleStatusTrendComponent's date range in TZ=%s", (zone) => {
  beforeEach(() => {
    vi.stubEnv("TZ", zone);
    vi.useFakeTimers({ toFake: ["Date"] });
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  /** The `start/end` segments of the request the chart makes once a rider opens its panel. */
  function requestedRange(): string | undefined {
    const fixture = TestBed.createComponent(VehicleStatusTrendComponent);
    fixture.componentRef.setInput("lineId", "1");
    fixture.detectChanges();
    TestBed.tick();
    const details = (fixture.nativeElement as HTMLElement).querySelector("details");
    if (!details) {
      throw new Error("the trend has no <details>");
    }
    details.open = true;
    details.dispatchEvent(new Event("toggle"));
    fixture.detectChanges();
    TestBed.tick();

    const calls = TestBed.inject(HttpTestingController).match((request) =>
      request.url.includes("operation/line_vehicles_status_trend_count/1/"),
    );
    calls.forEach((call) => call.flush([]));
    return calls[0]?.request.url.match(/\/MLPTF\/(\d{4}-\d{2}-\d{2}\/\d{4}-\d{2}-\d{2})\/$/)?.[1];
  }

  it("runs in the zone it names", () => {
    // Guards the matrix itself: a stubbed TZ that never reached Date would test one zone twice.
    expect(new Date(Date.UTC(2026, 9, 1)).getTimezoneOffset()).toBe(zone === "UTC" ? 0 : -480);
  });

  it("ends on the Kuala Lumpur day at 02:30, when UTC is still the day before", () => {
    vi.setSystemTime(mytInstant("2026-10-24", "02:30:00"));

    // 180 days back from the 24th of October is the 27th of April.
    expect(requestedRange()).toBe("2026-04-27/2026-10-24");
  });

  it("turns the day over at 00:00 Kuala Lumpur, not at 08:00", () => {
    vi.setSystemTime(mytInstant("2026-11-01", "00:00:00"));

    expect(requestedRange()).toBe("2026-05-05/2026-11-01");
  });
});
