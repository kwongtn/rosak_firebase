import {
  PLATFORM_ID,
  provideZonelessChangeDetection,
  signal,
  type WritableSignal,
} from "@angular/core";
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from "@angular/common/http/testing";
import {
  ComponentFixture,
  DeferBlockBehavior,
  DeferBlockState,
  TestBed,
} from "@angular/core/testing";
import { Router, provideRouter } from "@angular/router";
import { toastState } from "@spartan-ng/brain/sonner";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ImageUploadService } from "../../../core/upload/image-upload.service";
import { ToastService } from "../../../ui/toast/toast.service";
import {
  FLEET_MAX_AGE_MS,
  SpottingFleetStore,
  type LineFleetResource,
} from "../data/spotting-fleet.store";
import { SpottingLinesStore } from "../data/spotting-lines.store";
import type { Line, VehicleType } from "../data/spotting.queries";
import { LineOverviewPage } from "./line-overview.page";

const LINE: Line = { id: "4", code: "KJL", displayName: "Kelana Jaya Line", status: "ACTIVE" };

describe("LineOverviewPage", () => {
  let fixture: ComponentFixture<LineOverviewPage>;
  let httpMock: HttpTestingController;
  let navigate: ReturnType<typeof vi.spyOn>;
  let notFoundToast: ReturnType<typeof vi.spyOn>;

  /** The page's template is not under test, only its not-found effect and its URL-synced sort; the
   * real ToastService is used because the bug is a toast reading then rewriting the shared toast
   * list. `url` is navigated to (for real) before the page is created. `beforeCreate` runs just
   * before it, for a test that needs the shared fleet read in a state first. */
  async function render(
    lineId: string,
    platform: "browser" | "server" = "browser",
    url = "/",
    beforeCreate?: () => Promise<void>,
  ): Promise<void> {
    TestBed.overrideComponent(LineOverviewPage, { set: { template: "", imports: [] } });
    const lines = signal([LINE]);
    await TestBed.configureTestingModule({
      imports: [LineOverviewPage],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClientTesting(),
        // Matches every URL, so a sort write or a redirect really navigates.
        provideRouter([{ path: "**", children: [] }]),
        { provide: PLATFORM_ID, useValue: platform },
        {
          provide: SpottingLinesStore,
          useValue: {
            isLoading: signal(false),
            lines,
            firstLineId: signal(LINE.id),
            lineById: (id: string) => lines().find((line) => line.id === id),
          },
        },
      ],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    await TestBed.inject(Router).navigateByUrl(url);
    // Calls through: the sort round trip needs the URL to really change.
    navigate = vi.spyOn(TestBed.inject(Router), "navigate");
    // Without untracked() the effect re-raises this toast on every run, and render()'s tick loop
    // then never returns, so no test timeout can fire. Let one raise through and throw on the next,
    // before its toast write re-dirties the effect, so the lost wrap fails the test instead.
    const toast = TestBed.inject(ToastService);
    const raise = toast.error.bind(toast);
    notFoundToast = vi.spyOn(toast, "error").mockImplementation((title, description) => {
      if (notFoundToast.mock.calls.length > 1) {
        throw new Error("The not-found toast was raised again: the effect is re-running itself.");
      }
      raise(title, description);
    });
    await beforeCreate?.();
    fixture = TestBed.createComponent(LineOverviewPage);
    fixture.componentRef.setInput("lineId", lineId);
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      TestBed.tick();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  /** The not-found redirects, apart from any sort write (which navigates to `[]`). */
  function redirects(): unknown[][] {
    return navigate.mock.calls.filter(([commands]: [unknown[]]) => commands[0] === "/spotting");
  }

  afterEach(() => {
    vi.useRealTimers();
    fixture.destroy();
    httpMock.match(() => true);
    httpMock.verify();
    vi.clearAllMocks();
    toastState.reset();
  });

  it("raises the not-found toast once, instead of re-running its own effect forever", async () => {
    await render("99999");

    expect(notFoundToast).toHaveBeenCalledTimes(1);
    expect(toastState.toasts()).toHaveLength(1);
    expect(redirects()).toEqual([[["/spotting", "4"], { replaceUrl: true }]]);
  });

  it("neither toasts nor redirects for a known line", async () => {
    await render("4");

    expect(toastState.toasts()).toHaveLength(0);
    expect(redirects()).toEqual([]);
  });

  it("clears the status filter when the line changes, and keeps it while the line stays", async () => {
    await render("4");
    const { statusFilter } = fixture.componentInstance as unknown as {
      statusFilter: WritableSignal<string | null>;
    };

    statusFilter.set("OUT_OF_SERVICE");
    fixture.componentRef.setInput("lineId", "4");
    TestBed.tick();
    expect(statusFilter()).toBe("OUT_OF_SERVICE");

    // "5" is not in the store, so the not-found toast and redirect also run; only the filter is checked.
    fixture.componentRef.setInput("lineId", "5");
    TestBed.tick();
    expect(statusFilter()).toBeNull();
  });

  describe("sort query params", () => {
    type SortChange = { column: string; direction: "asc" | "desc" };
    function page(): {
      sortColumn(): string;
      sortDirection(): string;
      onSortChanged(change: SortChange): void;
    } {
      return fixture.componentInstance as unknown as ReturnType<typeof page>;
    }

    async function settle(): Promise<void> {
      await new Promise((resolve) => setTimeout(resolve, 0));
      TestBed.tick();
    }

    it("reads the sort from the URL, and falls back to the default for an unknown value", async () => {
      await render("4", "browser", "/?sort=status&dir=desc");
      expect([page().sortColumn(), page().sortDirection()]).toEqual(["status", "desc"]);

      await TestBed.inject(Router).navigateByUrl("/?sort=bogus&dir=sideways");
      await settle();
      expect([page().sortColumn(), page().sortDirection()]).toEqual(["identificationNo", "asc"]);
    });

    it("writes a sort change to the URL and reads it back, leaving the default out", async () => {
      await render("4");
      const router = TestBed.inject(Router);
      // Mounting writes nothing: only a sort change does.
      expect(navigate).not.toHaveBeenCalled();

      page().onSortChanged({ column: "wheelStatus", direction: "desc" });
      await settle();
      expect(router.url).toBe("/?sort=wheelStatus&dir=desc");
      expect([page().sortColumn(), page().sortDirection()]).toEqual(["wheelStatus", "desc"]);
      expect(navigate).toHaveBeenLastCalledWith([], expect.objectContaining({ replaceUrl: true }));

      page().onSortChanged({ column: "wheelStatus", direction: "asc" });
      await settle();
      expect(router.url).toBe("/?sort=wheelStatus");

      page().onSortChanged({ column: "identificationNo", direction: "asc" });
      await settle();
      expect(router.url).toBe("/");
      expect([page().sortColumn(), page().sortDirection()]).toEqual(["identificationNo", "asc"]);
    });

    it("keeps an unrelated query param when it writes the sort", async () => {
      await render("4", "browser", "/?tab=x");

      page().onSortChanged({ column: "status", direction: "asc" });
      await settle();

      expect(TestBed.inject(Router).url).toBe("/?tab=x&sort=status");
    });

    it("does not navigate during the server render", async () => {
      await render("4", "server", "/?sort=status");

      page().onSortChanged({ column: "wheelStatus", direction: "desc" });
      await settle();

      expect(navigate).not.toHaveBeenCalled();
      expect(page().sortColumn()).toBe("status");
    });
  });

  describe("fleet read", () => {
    /** The pending reads of the line's fleet table, taken off the mock. */
    function fleetRequests(lineId?: string): TestRequest[] {
      return httpMock.match(
        (r) =>
          r.method === "POST" &&
          r.body.query.includes("VehicleTypesByLine") &&
          (lineId === undefined || r.body.variables.lineId === lineId),
      );
    }

    /** Has another page load line 4's fleet read, as the details page would have. */
    async function loadLine4(): Promise<void> {
      TestBed.inject(SpottingFleetStore).forLine("4");
      TestBed.tick();
      fleetRequests("4")[0].flush({ data: { vehicleTypes: [] } });
      await new Promise((resolve) => setTimeout(resolve, 0));
      TestBed.tick();
    }

    it("shows a line another page already loaded without asking for it again", async () => {
      await render("4", "browser", "/", loadLine4);

      const shown = (
        fixture.componentInstance as unknown as { vehicleTypesResource(): LineFleetResource }
      ).vehicleTypesResource();
      expect(shown).toBe(TestBed.inject(SpottingFleetStore).forLine("4"));
      expect(shown.data()).toEqual({ vehicleTypes: [] });
      expect(shown.isLoading()).toBe(false);
      expect(fleetRequests()).toHaveLength(0);
    });

    it("asks for the fleet on the server too, once: the server HTML and TransferState carry it", async () => {
      await render("4", "server");

      expect(fleetRequests("4")).toHaveLength(1);
    });

    it("asks again behind the data when the line's read is more than a minute old", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      await render("4", "browser", "/", async () => {
        await loadLine4();
        vi.setSystemTime(Date.now() + FLEET_MAX_AGE_MS + 1_000);
      });

      expect(fleetRequests("4")).toHaveLength(1);
    });

    it("reads the new line when the router moves the page to another one in place", async () => {
      await render("4", "browser", "/", loadLine4);
      expect(fleetRequests()).toHaveLength(0);

      fixture.componentRef.setInput("lineId", "5");
      TestBed.tick();

      expect(fleetRequests("5")).toHaveLength(1);
    });
  });

  it("leaves the redirect to the browser, not the server render", async () => {
    await render("99999", "server");

    expect(toastState.toasts()).toHaveLength(0);
    expect(redirects()).toEqual([]);
  });
});

describe("LineOverviewPage (kept alive behind other pages)", () => {
  const LINE_SIX: Line = { id: "6", code: "AGL", displayName: "Ampang Line", status: "ACTIVE" };

  afterEach(() => {
    vi.useRealTimers();
    TestBed.inject(HttpTestingController).verify();
  });

  it("asks again for the fleet of only the line whose overview is shown again", async () => {
    // Only the clock, so a read can be "old" without waiting: both lines' reads are, below.
    vi.useFakeTimers({ toFake: ["Date"] });
    TestBed.overrideComponent(LineOverviewPage, { set: { template: "", imports: [] } });
    await TestBed.configureTestingModule({
      imports: [LineOverviewPage],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClientTesting(),
        provideRouter([{ path: "**", children: [] }]),
        {
          provide: SpottingLinesStore,
          useValue: {
            isLoading: signal(false),
            lines: signal([LINE, LINE_SIX]),
            firstLineId: signal(LINE.id),
            lineById: (id: string) => [LINE, LINE_SIX].find((line) => line.id === id),
          },
        },
      ],
    }).compileComponents();
    const httpMock = TestBed.inject(HttpTestingController);
    const router = TestBed.inject(Router);
    const fleetRequests = (lineId: string): TestRequest[] =>
      httpMock.match(
        (r) =>
          r.method === "POST" &&
          r.body.query.includes("VehicleTypesByLine") &&
          r.body.variables.lineId === lineId,
      );

    // Two overviews that the router keeps after navigation: both hear every navigation.
    for (const lineId of [LINE.id, LINE_SIX.id]) {
      const fixture = TestBed.createComponent(LineOverviewPage);
      fixture.componentRef.setInput("lineId", lineId);
      fixture.detectChanges();
    }
    TestBed.tick();
    for (const lineId of [LINE.id, LINE_SIX.id]) {
      fleetRequests(lineId)[0].flush({ data: { vehicleTypes: [] } });
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    TestBed.tick();
    // The first navigation each page sees is its own creation.
    await router.navigateByUrl("/spotting/4");
    await router.navigateByUrl("/elsewhere");

    vi.setSystemTime(Date.now() + FLEET_MAX_AGE_MS + 1_000);
    await router.navigateByUrl("/spotting/6");
    TestBed.tick();
    expect(fleetRequests("4")).toHaveLength(0);
    expect(fleetRequests("6")).toHaveLength(1);

    vi.setSystemTime(Date.now() + FLEET_MAX_AGE_MS + 1_000);
    await router.navigateByUrl("/spotting/4");
    TestBed.tick();
    expect(fleetRequests("6")).toHaveLength(0);
    expect(fleetRequests("4")).toHaveLength(1);
  });
});

describe("LineOverviewPage (vehicle types below the first)", () => {
  function vehicleType(id: string, vehicleIds: string[]): VehicleType {
    return {
      id,
      internalName: id,
      displayName: `Type ${id}`,
      vehicleStatusInServiceCount: vehicleIds.length,
      vehicleStatusNotSpottedCount: 0,
      vehicleStatusOutOfServiceCount: 0,
      vehicleStatusDecommissionedCount: 0,
      vehicleStatusMarriedCount: 0,
      vehicleStatusTestingCount: 0,
      vehicleStatusUnknownCount: 0,
      vehicleTotalCount: vehicleIds.length,
      vehicles: vehicleIds.map((vehicleId) => ({
        id: vehicleId,
        identificationNo: vehicleId,
        status: "IN_SERVICE" as const,
        nickname: null,
        lastSpottingDate: null,
        lastSpottedAt: null,
        inServiceSince: null,
        spottingCount: 0,
        notes: null,
        incidentCount: 0,
        wheelStatus: null,
      })),
    };
  }

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
  });

  it("renders the first roster at once and the rest only from their own trigger", async () => {
    // Manual: no trigger fires, which is what the server render and the hydration pass see.
    await TestBed.configureTestingModule({
      imports: [LineOverviewPage],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClientTesting(),
        provideRouter([{ path: "**", children: [] }]),
        {
          provide: SpottingLinesStore,
          useValue: {
            isLoading: signal(false),
            lines: signal([LINE]),
            firstLineId: signal(LINE.id),
            lineById: () => LINE,
          },
        },
        { provide: ImageUploadService, useValue: { pendingCount: signal(0) } },
      ],
      deferBlockBehavior: DeferBlockBehavior.Manual,
    }).compileComponents();
    const fixture = TestBed.createComponent(LineOverviewPage);
    fixture.componentRef.setInput("lineId", LINE.id);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne((request) => String(request.body?.query).includes("VehicleTypesByLine"))
      .flush({
        data: {
          vehicleTypes: [
            vehicleType("a", ["101", "102"]),
            vehicleType("b", ["201"]),
            vehicleType("c", ["301"]),
          ],
        },
      });
    await fixture.whenStable();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const lists = () =>
      Array.from(root.querySelectorAll("app-vehicle-list h3")).map((h) => h.textContent?.trim());

    expect(lists()).toEqual(["Type a"]);
    const deferred = await fixture.getDeferBlocks();
    expect(deferred).toHaveLength(2);

    await deferred[1].render(DeferBlockState.Complete);
    expect(lists()).toEqual(["Type a", "Type c"]);
  });
});
