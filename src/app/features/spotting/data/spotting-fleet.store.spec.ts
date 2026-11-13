import { PLATFORM_ID, computed, effect, provideZonelessChangeDetection } from "@angular/core";
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from "@angular/common/http/testing";
import { TestBed } from "@angular/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FLEET_MAX_AGE_MS, SpottingFleetStore } from "./spotting-fleet.store";
import { VEHICLE_TYPES_QUERY, type VehicleTypesQueryData } from "./spotting.queries";

const ANSWER: VehicleTypesQueryData = {
  vehicleTypes: [
    {
      id: "t1",
      internalName: "T1",
      displayName: "Type One",
      vehicleStatusInServiceCount: 1,
      vehicleStatusNotSpottedCount: 0,
      vehicleStatusOutOfServiceCount: 0,
      vehicleStatusDecommissionedCount: 0,
      vehicleStatusMarriedCount: 0,
      vehicleStatusTestingCount: 0,
      vehicleStatusUnknownCount: 0,
      vehicleTotalCount: 1,
      vehicles: [],
    },
  ],
};

describe("SpottingFleetStore", () => {
  let store: SpottingFleetStore;
  let httpMock: HttpTestingController;

  /** The pending fleet reads, optionally of one line, taken off the mock. */
  function fleetRequests(lineId?: string): TestRequest[] {
    return httpMock.match(
      (r) =>
        r.method === "POST" &&
        r.body.query === VEHICLE_TYPES_QUERY &&
        (lineId === undefined || r.body.variables.lineId === lineId),
    );
  }

  /** Lets a flushed response reach the signal graph: a resource settles a microtask later. */
  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
    TestBed.tick();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClientTesting()],
    });
    store = TestBed.inject(SpottingFleetStore);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.useRealTimers();
    httpMock.verify();
  });

  it("hands every reader of a line the same read, and another line its own", () => {
    expect(store.forLine("4")).toBe(store.forLine("4"));
    expect(store.forLine("6")).not.toBe(store.forLine("4"));
  });

  it("sends the request each page used to send, so the server's answer still rides TransferState", () => {
    store.forLine("4");
    TestBed.tick();

    const [request] = fleetRequests("4");
    // The transfer cache keys on method, URL and body: the body must stay exactly this.
    expect(request.request.body).toEqual({
      query: VEHICLE_TYPES_QUERY,
      variables: { lineId: "4" },
    });
    request.flush({ data: ANSWER });
  });

  it("reads on the server like in the browser, which is what lets SSR wait for it and ship it", async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClientTesting(),
        { provide: PLATFORM_ID, useValue: "server" },
      ],
    });
    store = TestBed.inject(SpottingFleetStore);
    httpMock = TestBed.inject(HttpTestingController);

    store.forLine("4");
    TestBed.tick();
    fleetRequests("4")[0].flush({ data: ANSWER });
    await settle();

    expect(store.forLine("4").data()).toEqual(ANSWER);
  });

  it("sends no request for a line id that is not a number, which the API only answers with an error", () => {
    const fleet = store.forLine("abc");
    store.refreshIfStale("abc");
    TestBed.tick();

    expect(fleetRequests()).toHaveLength(0);
    expect(fleet.isLoading()).toBe(false);
    expect(fleet.hasError()).toBe(false);
    expect(fleet.data()).toBeUndefined();
  });

  it("asks once per line however many pages read it, and again only for another line", () => {
    store.forLine("4");
    store.forLine("4");
    store.forLine("6");
    store.forLine("4");
    TestBed.tick();

    expect(fleetRequests("4")).toHaveLength(1);
    expect(fleetRequests("6")).toHaveLength(1);
    TestBed.tick();
    expect(fleetRequests()).toHaveLength(0);
  });

  it("gives a later reader the answer an earlier one loaded, with no request of its own", async () => {
    store.forLine("4");
    TestBed.tick();
    fleetRequests("4")[0].flush({ data: ANSWER });
    await settle();

    expect(store.forLine("4").data()).toEqual(ANSWER);
    expect(store.forLine("4").isLoading()).toBe(false);
    TestBed.tick();
    expect(fleetRequests()).toHaveLength(0);
    // The other line has not loaded: one line's answer is never shown under another's.
    expect(store.forLine("6").data()).toBeUndefined();
    TestBed.tick();
    fleetRequests("6")[0].flush({ data: { vehicleTypes: [] } });
  });

  it("keeps a failing read retrying like any graphqlResource, for every page showing it", async () => {
    vi.useFakeTimers();
    store.forLine("4");
    TestBed.tick();
    fleetRequests("4")[0].flush({ errors: [{ message: "boom" }] });
    await vi.advanceTimersByTimeAsync(0);
    TestBed.tick();

    expect(store.forLine("4").hasError()).toBe(true);
    expect(store.forLine("4").retryCountdownSec()).toBe(5);
    await vi.advanceTimersByTimeAsync(5_000);
    TestBed.tick();
    fleetRequests("4")[0].flush({ data: ANSWER });
    await vi.advanceTimersByTimeAsync(0);
    TestBed.tick();

    expect(store.forLine("4").hasError()).toBe(false);
    expect(store.forLine("4").data()).toEqual(ANSWER);
  });

  it("can be read from inside a computed or an effect, where a resource may not be created", () => {
    const fromComputed = TestBed.runInInjectionContext(() => computed(() => store.forLine("5")));
    expect(fromComputed()).toBe(store.forLine("5"));

    TestBed.runInInjectionContext(() => {
      effect(() => {
        store.refreshIfStale("4");
      });
    });
    TestBed.tick();

    // Neither creation threw, and both reads are running.
    expect(fleetRequests("4")).toHaveLength(1);
    expect(fleetRequests("5")).toHaveLength(1);
  });

  describe("refreshIfStale", () => {
    beforeEach(() => {
      // Only the clock: the resource and the test scheduler keep their real timers.
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-10-24T10:00:00Z"));
    });

    async function load(lineId: string): Promise<void> {
      store.forLine(lineId);
      TestBed.tick();
      fleetRequests(lineId)[0].flush({ data: ANSWER });
      await settle();
    }

    it("does not ask again within the minute", async () => {
      await load("4");

      store.refreshIfStale("4");
      vi.setSystemTime(Date.now() + FLEET_MAX_AGE_MS - 1_000);
      store.refreshIfStale("4");
      TestBed.tick();

      expect(fleetRequests("4")).toHaveLength(0);
    });

    it("asks again, once, when the read is older than a minute, and keeps the data meanwhile", async () => {
      await load("4");
      vi.setSystemTime(Date.now() + FLEET_MAX_AGE_MS + 1_000);

      store.refreshIfStale("4");
      TestBed.tick();
      const refresh = fleetRequests("4");
      expect(refresh).toHaveLength(1);
      expect(store.forLine("4").data()).toEqual(ANSWER);
      expect(store.forLine("4").isLoading()).toBe(false);

      // Asking again at once does not stack a request: the minute starts over.
      store.refreshIfStale("4");
      TestBed.tick();
      expect(fleetRequests("4")).toHaveLength(0);
      refresh[0].flush({ data: ANSWER });
    });

    it("judges each line on its own clock", async () => {
      await load("4");
      vi.setSystemTime(Date.now() + FLEET_MAX_AGE_MS + 1_000);
      await load("6");

      store.refreshIfStale("6");
      store.refreshIfStale("4");
      TestBed.tick();

      expect(fleetRequests("6")).toHaveLength(0);
      expect(fleetRequests("4")).toHaveLength(1);
    });

    it("starts the read of a line nobody has opened yet, which is not stale", () => {
      store.refreshIfStale("9");
      TestBed.tick();

      const requests = fleetRequests("9");
      expect(requests).toHaveLength(1);
      requests[0].flush({ data: ANSWER });
    });
  });
});
