import { provideHttpClient } from "@angular/common/http";
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from "@angular/common/http/testing";
import { provideZonelessChangeDetection } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { afterEach, describe, expect, it } from "vitest";

import { ANONYMOUS } from "../../../../core/http/auth.interceptor";
import { VehicleStatusTrendComponent } from "./vehicle-status-trend.component";

describe("VehicleStatusTrendComponent", () => {
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
  });

  function render(): ComponentFixture<VehicleStatusTrendComponent> {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });
    const fixture = TestBed.createComponent(VehicleStatusTrendComponent);
    fixture.componentRef.setInput("lineId", "1");
    fixture.detectChanges();
    TestBed.tick();
    return fixture;
  }

  function trendRequests(): TestRequest[] {
    return TestBed.inject(HttpTestingController).match((request) =>
      request.url.includes("operation/line_vehicles_status_trend_count/1/"),
    );
  }

  function toggle(fixture: ComponentFixture<VehicleStatusTrendComponent>, open: boolean): void {
    const details = (fixture.nativeElement as HTMLElement).querySelector("details");
    if (!details) {
      throw new Error("the trend has no <details>");
    }
    details.open = open;
    details.dispatchEvent(new Event("toggle"));
    fixture.detectChanges();
    TestBed.tick();
  }

  it("reads nothing while the panel stays closed, so SSR embeds no history", () => {
    const fixture = render();

    expect(trendRequests()).toEqual([]);
    expect(
      (fixture.nativeElement as HTMLElement).querySelector("[hlmSkeleton], .animate-pulse"),
    ).not.toBeNull();
  });

  it("asks for the public counts without the viewer's token once the panel first opens", () => {
    const fixture = render();
    toggle(fixture, true);

    const [call, ...rest] = trendRequests();
    expect(rest).toEqual([]);
    expect(call.request.context.get(ANONYMOUS)).toBe(true);
    call.flush([]);

    // Closing and reopening keeps the read it already made.
    toggle(fixture, false);
    toggle(fixture, true);
    expect(trendRequests()).toEqual([]);
  });
});
