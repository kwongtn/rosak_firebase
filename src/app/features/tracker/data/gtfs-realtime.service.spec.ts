import { transit_realtime } from "gtfs-realtime-bindings";
import { GtfsRealtimeService, RtSource } from "./gtfs-realtime.service";

const URL_A = "https://example.test/a.pb";
const INTERVAL_MS = 30_000;

/** A protobuf-encoded `FeedMessage` holding one vehicle per id, as a fresh `ArrayBuffer`. */
function feedBuffer(ids: string[]): ArrayBuffer {
  const bytes = transit_realtime.FeedMessage.encode({
    header: { gtfsRealtimeVersion: "2.0" },
    entity: ids.map((id) => ({ id: `e-${id}`, vehicle: { vehicle: { id } } })),
  }).finish();
  return new Uint8Array(bytes).buffer;
}

function okResponse(ids: string[]): Response {
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    arrayBuffer: () => Promise.resolve(feedBuffer(ids)),
  } as unknown as Response;
}

function failResponse(status = 503, statusText = "Service Unavailable"): Response {
  return { ok: false, status, statusText } as unknown as Response;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => (resolve = res));
  return { promise, resolve };
}

/** The document's visibility, driven by the tests: `document.hidden` is read through this. */
let documentHidden = false;

/** Shadows `document.hidden` on the instance; `removeDocumentHidden` takes the shadow away again. */
function installDocumentHidden(): void {
  documentHidden = false;
  Object.defineProperty(document, "hidden", { configurable: true, get: () => documentHidden });
}

function removeDocumentHidden(): void {
  Reflect.deleteProperty(document, "hidden");
}

/** Flips `document.hidden` and fires `visibilitychange`, the way a tab switch does. */
function setDocumentHidden(hidden: boolean): void {
  documentHidden = hidden;
  document.dispatchEvent(new Event("visibilitychange"));
}

describe("RtSource", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let source: RtSource;

  /** Lets pending promise continuations (and zero-delay timers) run without moving the clock on. */
  const flush = () => vi.advanceTimersByTimeAsync(0);

  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    source?.pause();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  describe("success", () => {
    it("fetches once on resume, publishes the vehicles and clears the loading flags", async () => {
      fetchMock.mockResolvedValue(okResponse(["v1", "v2"]));
      source = new RtSource({ sourceUrl: URL_A });

      source.resume();
      expect(source.isLoading()).toBe(true);
      expect(source.hasLoadedOnce()).toBe(false);
      await flush();

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith(URL_A);
      expect(Object.keys(source.feedEntities()).sort()).toEqual(["v1", "v2"]);
      expect(source.isLoading()).toBe(false);
      expect(source.hasLoadedOnce()).toBe(true);
      expect(source.hasError()).toBe(false);
      expect(source.lastErrorMessage()).toBeNull();
    });

    it("polls again after the configured interval, not before", async () => {
      fetchMock.mockImplementation(() => Promise.resolve(okResponse(["v1"])));
      source = new RtSource({ sourceUrl: URL_A, intervalMs: INTERVAL_MS });
      source.resume();
      await flush();

      await vi.advanceTimersByTimeAsync(INTERVAL_MS - 1);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("defaults the cadence to 30 seconds", async () => {
      fetchMock.mockImplementation(() => Promise.resolve(okResponse(["v1"])));
      source = new RtSource({ sourceUrl: URL_A });
      source.resume();
      await flush();

      await vi.advanceTimersByTimeAsync(29_999);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("merges vehicles across polls and ignores entities without a vehicle id", async () => {
      fetchMock
        .mockResolvedValueOnce(okResponse(["v1"]))
        .mockResolvedValueOnce(okResponse(["v2", ""]));
      source = new RtSource({ sourceUrl: URL_A, intervalMs: 1000 });
      source.resume();
      await flush();
      const first = source.feedEntities();

      await vi.advanceTimersByTimeAsync(1000);

      expect(Object.keys(source.feedEntities()).sort()).toEqual(["v1", "v2"]);
      // A new object every poll: the info panel's isStale compares by reference.
      expect(source.feedEntities()).not.toBe(first);
    });

    it("ticks the countdown down towards the next poll", async () => {
      fetchMock.mockImplementation(() => Promise.resolve(okResponse(["v1"])));
      source = new RtSource({ sourceUrl: URL_A, intervalMs: INTERVAL_MS });
      source.resume();
      await flush();

      await vi.advanceTimersByTimeAsync(15_000);

      expect(source.secondsRemaining()).toBeCloseTo(15, 0);
      expect(source.percentRemaining()).toBeCloseTo(50, 0);
    });
  });

  describe("failure and backoff", () => {
    it("records an HTTP error status without touching the data it already holds", async () => {
      fetchMock
        .mockResolvedValueOnce(okResponse(["v1"]))
        .mockResolvedValueOnce(failResponse(503, "Service Unavailable"));
      source = new RtSource({ sourceUrl: URL_A, intervalMs: 1000 });
      source.resume();
      await flush();
      await vi.advanceTimersByTimeAsync(1000);

      expect(source.hasError()).toBe(true);
      expect(source.lastErrorMessage()).toBe("503 Service Unavailable");
      expect(source.isLoading()).toBe(false);
      expect(Object.keys(source.feedEntities())).toEqual(["v1"]);
    });

    it("records a network rejection, an Error by message and anything else as a string", async () => {
      fetchMock.mockRejectedValueOnce(new Error("network down"));
      source = new RtSource({ sourceUrl: URL_A });
      source.resume();
      await flush();
      expect(source.lastErrorMessage()).toBe("network down");

      fetchMock.mockRejectedValueOnce("plain string");
      source.retryNow();
      await flush();
      expect(source.lastErrorMessage()).toBe("plain string");
    });

    it("doubles the wait from 5 s and caps it at 5 minutes", async () => {
      fetchMock.mockImplementation(() => Promise.resolve(failResponse()));
      source = new RtSource({ sourceUrl: URL_A });
      source.resume();
      await flush();

      const waits = [5, 10, 20, 40, 80, 160, 300, 300].map((s) => s * 1000);
      let calls = 1;
      for (const wait of waits) {
        expect(fetchMock).toHaveBeenCalledTimes(calls);
        await vi.advanceTimersByTimeAsync(wait - 1);
        expect(fetchMock).toHaveBeenCalledTimes(calls);
        await vi.advanceTimersByTimeAsync(1);
        calls += 1;
        expect(fetchMock).toHaveBeenCalledTimes(calls);
      }
    });

    it("backs off independently of the normal cadence", async () => {
      fetchMock.mockImplementation(() => Promise.resolve(failResponse()));
      source = new RtSource({ sourceUrl: URL_A, intervalMs: 3_600_000 });
      source.resume();
      await flush();

      await vi.advanceTimersByTimeAsync(5000);

      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("starts over at 5 s after a success", async () => {
      fetchMock
        .mockResolvedValueOnce(failResponse())
        .mockResolvedValueOnce(failResponse())
        .mockResolvedValueOnce(okResponse(["v1"]))
        .mockResolvedValue(failResponse());
      source = new RtSource({ sourceUrl: URL_A, intervalMs: 1000 });
      source.resume();
      await flush();
      await vi.advanceTimersByTimeAsync(5000);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(source.hasError()).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(3);

      await vi.advanceTimersByTimeAsync(1000);
      expect(fetchMock).toHaveBeenCalledTimes(4);
      expect(source.hasError()).toBe(true);
      await vi.advanceTimersByTimeAsync(4999);
      expect(fetchMock).toHaveBeenCalledTimes(4);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(5);
    });

    it("clears the error flags on the next success", async () => {
      fetchMock.mockResolvedValueOnce(failResponse()).mockResolvedValue(okResponse(["v1"]));
      source = new RtSource({ sourceUrl: URL_A });
      source.resume();
      await flush();
      expect(source.hasError()).toBe(true);

      await vi.advanceTimersByTimeAsync(5000);

      expect(source.hasError()).toBe(false);
      expect(source.lastErrorMessage()).toBeNull();
    });

    it("retryNow skips what is left of the backoff wait", async () => {
      fetchMock.mockResolvedValueOnce(failResponse()).mockResolvedValue(okResponse(["v1"]));
      source = new RtSource({ sourceUrl: URL_A });
      source.resume();
      await flush();

      source.retryNow();
      await flush();

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(source.hasError()).toBe(false);
      // The abandoned 5 s timer must not fire a third request.
      await vi.advanceTimersByTimeAsync(5000);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  describe("pause and resume", () => {
    it("pause stops the next poll and keeps the data", async () => {
      fetchMock.mockImplementation(() => Promise.resolve(okResponse(["v1"])));
      source = new RtSource({ sourceUrl: URL_A, intervalMs: 1000 });
      source.resume();
      await flush();

      source.pause();
      await vi.advanceTimersByTimeAsync(10_000);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(Object.keys(source.feedEntities())).toEqual(["v1"]);
    });

    it("resume fetches immediately instead of waiting out the old delay", async () => {
      fetchMock.mockImplementation(() => Promise.resolve(okResponse(["v1"])));
      source = new RtSource({ sourceUrl: URL_A, intervalMs: INTERVAL_MS });
      source.resume();
      await flush();
      source.pause();

      source.resume();
      await flush();

      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("resume restarts the countdown ticker that pause stopped", async () => {
      fetchMock.mockImplementation(() => Promise.resolve(okResponse(["v1"])));
      source = new RtSource({ sourceUrl: URL_A, intervalMs: INTERVAL_MS });
      source.resume();
      await flush();
      source.pause();
      source.resume();
      await flush();

      await vi.advanceTimersByTimeAsync(10_000);

      expect(source.secondsRemaining()).toBeCloseTo(20, 0);
    });

    it("keeps the backoff attempt count across a pause", async () => {
      fetchMock.mockImplementation(() => Promise.resolve(failResponse()));
      source = new RtSource({ sourceUrl: URL_A });
      source.resume();
      await flush();
      await vi.advanceTimersByTimeAsync(5000);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      source.pause();

      // The resume fetch is the third failure, so the next wait is 20 s (attempt 3), not 5 s.
      source.resume();
      await flush();
      expect(fetchMock).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(19_999);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(4);
    });

    // F148 (data-reliability audit): pause() only clears timers, so a fetch that is still in
    // flight re-arms the poll timer when it lands and the feed polls on in the background.
    // `it.fails` pins that: when F148 is fixed this starts to pass, which fails the suite as a
    // reminder to turn it into a plain `it`. The body has no precondition assertion on purpose:
    // any throw would keep an `it.fails` green, and "isLoading is true while a fetch is in
    // flight" is covered by a plain `it` above.
    it.fails("does not poll again when paused while a fetch is in flight (F148)", async () => {
      const pending = deferred<Response>();
      fetchMock.mockReturnValueOnce(pending.promise).mockResolvedValue(okResponse(["v1"]));
      source = new RtSource({ sourceUrl: URL_A, intervalMs: 1000 });
      source.resume();
      await flush();

      source.pause();
      pending.resolve(okResponse(["v1"]));
      await flush();
      await vi.advanceTimersByTimeAsync(10_000);

      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  describe("document visibility", () => {
    beforeEach(installDocumentHidden);
    afterEach(removeDocumentHidden);

    /** A source that has fetched once and now waits out `intervalMs`. */
    async function startPolling(intervalMs: number | null = INTERVAL_MS): Promise<void> {
      fetchMock.mockImplementation(() => Promise.resolve(okResponse(["v1"])));
      source = new RtSource({ sourceUrl: URL_A, intervalMs });
      source.resume();
      await flush();
    }

    it("pauses while the tab is hidden: no fetch and no timer however long it stays hidden", async () => {
      await startPolling();
      await vi.advanceTimersByTimeAsync(10_000);
      const frozen = source.secondsRemaining();

      setDocumentHidden(true);
      await vi.advanceTimersByTimeAsync(10 * 60_000);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
      expect(source.secondsRemaining()).toBe(frozen);
    });

    it("fetches once on becoming visible when the deadline passed while hidden", async () => {
      await startPolling();
      await vi.advanceTimersByTimeAsync(10_000);
      setDocumentHidden(true);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      setDocumentHidden(false);
      await flush();

      expect(fetchMock).toHaveBeenCalledTimes(2);
      // The cadence restarts from that fetch, not from the old deadline.
      await vi.advanceTimersByTimeAsync(INTERVAL_MS - 1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it("reads an empty countdown, not the frozen one, while the catch-up fetch is in flight", async () => {
      await startPolling();
      await vi.advanceTimersByTimeAsync(10_000);
      setDocumentHidden(true);
      await vi.advanceTimersByTimeAsync(60_000);
      const pending = deferred<Response>();
      fetchMock.mockReturnValueOnce(pending.promise);

      setDocumentHidden(false);

      expect(source.isLoading()).toBe(true);
      expect(source.secondsRemaining()).toBe(0);
      expect(source.percentRemaining()).toBe(0);
    });

    it("re-arms for the time that remained when the tab returns before the deadline", async () => {
      await startPolling();
      await vi.advanceTimersByTimeAsync(10_000);
      setDocumentHidden(true);
      await vi.advanceTimersByTimeAsync(5_000);

      setDocumentHidden(false);
      await flush();

      // The 30 s deadline was set at t=0 and it is now t=15 s, so 15 s remain, on the same scale.
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(source.secondsRemaining()).toBeCloseTo(15, 0);
      expect(source.percentRemaining()).toBeCloseTo(50, 0);
      await vi.advanceTimersByTimeAsync(14_999);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("does not re-arm the poll when a fetch that was in flight lands while hidden", async () => {
      const pending = deferred<Response>();
      fetchMock.mockReturnValueOnce(pending.promise).mockResolvedValue(okResponse(["v1"]));
      source = new RtSource({ sourceUrl: URL_A, intervalMs: 1000 });
      source.resume();
      await flush();

      setDocumentHidden(true);
      pending.resolve(okResponse(["v1"]));
      await flush();
      await vi.advanceTimersByTimeAsync(60_000);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
      expect(Object.keys(source.feedEntities())).toEqual(["v1"]);
      // The deadline it set was kept, and it passed while hidden: one catch-up fetch.
      setDocumentHidden(false);
      await flush();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("does not start a second fetch when the tab returns while one is still in flight", async () => {
      const pending = deferred<Response>();
      fetchMock.mockReturnValueOnce(pending.promise);
      source = new RtSource({ sourceUrl: URL_A });
      source.resume();
      await flush();

      setDocumentHidden(true);
      setDocumentHidden(false);
      await flush();

      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("waits for the tab to become visible when it is started while hidden", async () => {
      documentHidden = true;
      fetchMock.mockImplementation(() => Promise.resolve(okResponse(["v1"])));
      source = new RtSource({ sourceUrl: URL_A });

      source.resume();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);

      setDocumentHidden(false);
      await flush();

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(Object.keys(source.feedEntities())).toEqual(["v1"]);
    });

    it("retries a failed feed on becoming visible when its backoff wait ended while hidden", async () => {
      fetchMock.mockResolvedValueOnce(failResponse()).mockResolvedValue(okResponse(["v1"]));
      source = new RtSource({ sourceUrl: URL_A });
      source.resume();
      await flush();
      expect(source.hasError()).toBe(true);

      await vi.advanceTimersByTimeAsync(1000);
      setDocumentHidden(true);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      setDocumentHidden(false);
      await flush();

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(source.hasError()).toBe(false);
    });

    it("leaves a 'Do not refresh' source quiet through a hide and a show", async () => {
      await startPolling(null);

      setDocumentHidden(true);
      setDocumentHidden(false);
      await vi.advanceTimersByTimeAsync(3_600_000);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
      expect(source.secondsRemaining()).toBe(0);
    });

    it("stops following the tab once paused", async () => {
      await startPolling();
      source.pause();
      await vi.advanceTimersByTimeAsync(60_000);

      setDocumentHidden(true);
      setDocumentHidden(false);
      await flush();

      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  describe("countdown ticker", () => {
    async function startPolling(intervalMs: number | null = INTERVAL_MS): Promise<void> {
      fetchMock.mockImplementation(() => Promise.resolve(okResponse(["v1"])));
      source = new RtSource({ sourceUrl: URL_A, intervalMs });
      source.resume();
      await flush();
    }

    it("is full the moment a poll is scheduled, without waiting for a tick", async () => {
      await startPolling();

      expect(source.secondsRemaining()).toBe(30);
      expect(source.percentRemaining()).toBe(100);
    });

    it("ticks once a second, not ten times", async () => {
      await startPolling();

      await vi.advanceTimersByTimeAsync(999);
      expect(source.secondsRemaining()).toBe(30);
      await vi.advanceTimersByTimeAsync(1);
      expect(source.secondsRemaining()).toBe(29);
      await vi.advanceTimersByTimeAsync(1000);
      expect(source.secondsRemaining()).toBe(28);
    });

    it("runs no timer at all once a 'Do not refresh' source has fetched", async () => {
      await startPolling(null);

      expect(vi.getTimerCount()).toBe(0);
    });

    it("stops ticking when the interval is switched to 'Do not refresh'", async () => {
      await startPolling();
      expect(vi.getTimerCount()).toBeGreaterThan(0);

      source.setRefreshInterval(null);

      expect(vi.getTimerCount()).toBe(0);
      expect(source.secondsRemaining()).toBe(0);
      expect(source.percentRemaining()).toBe(0);
    });

    it("still counts a backoff wait down for a 'Do not refresh' source", async () => {
      fetchMock.mockImplementation(() => Promise.resolve(failResponse()));
      source = new RtSource({ sourceUrl: URL_A, intervalMs: null });
      source.resume();
      await flush();
      expect(source.secondsRemaining()).toBe(5);

      await vi.advanceTimersByTimeAsync(2000);

      expect(source.secondsRemaining()).toBe(3);
    });

    it("stops with pause()", async () => {
      await startPolling();

      source.pause();

      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe("setRefreshInterval", () => {
    it("null stops polling after the current success and 'Do not refresh' stays quiet", async () => {
      fetchMock.mockImplementation(() => Promise.resolve(okResponse(["v1"])));
      source = new RtSource({ sourceUrl: URL_A, intervalMs: INTERVAL_MS });
      source.resume();
      await flush();

      source.setRefreshInterval(null);
      await vi.advanceTimersByTimeAsync(3_600_000);

      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("a source created with intervalMs null fetches once and never again", async () => {
      fetchMock.mockImplementation(() => Promise.resolve(okResponse(["v1"])));
      source = new RtSource({ sourceUrl: URL_A, intervalMs: null });
      source.resume();
      await flush();

      await vi.advanceTimersByTimeAsync(3_600_000);

      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("keeps the countdown at a finite 0 when the interval is null", async () => {
      fetchMock.mockImplementation(() => Promise.resolve(okResponse(["v1"])));
      source = new RtSource({ sourceUrl: URL_A, intervalMs: INTERVAL_MS });
      source.resume();
      await flush();
      await vi.advanceTimersByTimeAsync(1000);
      expect(source.secondsRemaining()).toBeGreaterThan(0);

      source.setRefreshInterval(null);
      await vi.advanceTimersByTimeAsync(1000);

      expect(source.secondsRemaining()).toBe(0);
      expect(source.percentRemaining()).toBe(0);
    });

    it("a number after null starts polling again on the new cadence", async () => {
      fetchMock.mockImplementation(() => Promise.resolve(okResponse(["v1"])));
      source = new RtSource({ sourceUrl: URL_A, intervalMs: null });
      source.resume();
      await flush();

      source.setRefreshInterval(5000);
      await vi.advanceTimersByTimeAsync(5000);

      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("re-times the pending poll when the cadence changes", async () => {
      fetchMock.mockImplementation(() => Promise.resolve(okResponse(["v1"])));
      source = new RtSource({ sourceUrl: URL_A, intervalMs: INTERVAL_MS });
      source.resume();
      await flush();

      source.setRefreshInterval(2000);
      await vi.advanceTimersByTimeAsync(1999);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("leaves a committed backoff wait alone and uses the new cadence once it succeeds", async () => {
      fetchMock.mockResolvedValueOnce(failResponse()).mockResolvedValue(okResponse(["v1"]));
      source = new RtSource({ sourceUrl: URL_A, intervalMs: INTERVAL_MS });
      source.resume();
      await flush();

      source.setRefreshInterval(1000);
      await vi.advanceTimersByTimeAsync(4999);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1000);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });
  });
});

describe("GtfsRealtimeService", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let service: GtfsRealtimeService;

  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock = vi.fn(() => Promise.resolve(okResponse(["v1"])));
    vi.stubGlobal("fetch", fetchMock);
    service = new GtfsRealtimeService();
  });

  afterEach(() => {
    service.pauseAll();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("starts a new source on its first upsert and keeps an existing one", async () => {
    service.upsertSources({ a: { sourceUrl: URL_A } });
    await vi.advanceTimersByTimeAsync(0);
    const first = service.sources()["a"];

    service.upsertSources({
      a: { sourceUrl: URL_A },
      b: { sourceUrl: "https://example.test/b.pb" },
    });
    await vi.advanceTimersByTimeAsync(0);

    expect(service.sources()["a"]).toBe(first);
    expect(Object.keys(service.sources()).sort()).toEqual(["a", "b"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("pauses and drops a source that is no longer selected", async () => {
    service.upsertSources({ a: { sourceUrl: URL_A }, b: { sourceUrl: URL_A } });
    await vi.advanceTimersByTimeAsync(0);
    fetchMock.mockClear();

    service.upsertSources({ a: { sourceUrl: URL_A } });
    await vi.advanceTimersByTimeAsync(INTERVAL_MS);

    expect(Object.keys(service.sources())).toEqual(["a"]);
    // Only the kept source polls again.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("pauseAll stops every source and resumeAll refetches straight away", async () => {
    service.upsertSources({ a: { sourceUrl: URL_A }, b: { sourceUrl: URL_A } });
    await vi.advanceTimersByTimeAsync(0);
    fetchMock.mockClear();

    service.pauseAll();
    await vi.advanceTimersByTimeAsync(INTERVAL_MS * 2);
    expect(fetchMock).not.toHaveBeenCalled();

    service.resumeAll();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("setRefreshInterval applies to running sources and to ones added later", async () => {
    service.upsertSources({ a: { sourceUrl: URL_A } });
    await vi.advanceTimersByTimeAsync(0);

    service.setRefreshInterval(2000);
    expect(service.refreshIntervalMs()).toBe(2000);
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    service.upsertSources({ a: { sourceUrl: URL_A }, b: { sourceUrl: URL_A } });
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it("a source added after 'Do not refresh' fetches once and stays quiet", async () => {
    service.setRefreshInterval(null);

    service.upsertSources({ a: { sourceUrl: URL_A } });
    await vi.advanceTimersByTimeAsync(3_600_000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("setRefreshInterval(null) stops every source from polling", async () => {
    service.upsertSources({ a: { sourceUrl: URL_A } });
    await vi.advanceTimersByTimeAsync(0);

    service.setRefreshInterval(null);
    await vi.advanceTimersByTimeAsync(3_600_000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  describe("document visibility", () => {
    beforeEach(installDocumentHidden);
    afterEach(removeDocumentHidden);

    it("pauses every source while the tab is hidden and refetches each one once on return", async () => {
      service.upsertSources({ a: { sourceUrl: URL_A }, b: { sourceUrl: URL_A } });
      await vi.advanceTimersByTimeAsync(0);
      fetchMock.mockClear();

      setDocumentHidden(true);
      await vi.advanceTimersByTimeAsync(10 * INTERVAL_MS);
      expect(fetchMock).not.toHaveBeenCalled();

      setDocumentHidden(false);
      await vi.advanceTimersByTimeAsync(0);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("leaves sources paused by pauseAll paused through a hide and a show", async () => {
      service.upsertSources({ a: { sourceUrl: URL_A }, b: { sourceUrl: URL_A } });
      await vi.advanceTimersByTimeAsync(0);
      fetchMock.mockClear();

      service.pauseAll();
      await vi.advanceTimersByTimeAsync(2 * INTERVAL_MS);
      setDocumentHidden(true);
      setDocumentHidden(false);
      await vi.advanceTimersByTimeAsync(0);

      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("leaves a source that was dropped paused through a hide and a show", async () => {
      service.upsertSources({ a: { sourceUrl: URL_A }, b: { sourceUrl: URL_A } });
      await vi.advanceTimersByTimeAsync(0);
      service.upsertSources({ a: { sourceUrl: URL_A } });
      fetchMock.mockClear();

      setDocumentHidden(true);
      await vi.advanceTimersByTimeAsync(2 * INTERVAL_MS);
      setDocumentHidden(false);
      await vi.advanceTimersByTimeAsync(0);

      // Only the kept source catches up: the dropped one stopped listening with its pause().
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("resumeAll in a hidden tab fetches when the tab becomes visible, not before", async () => {
      service.upsertSources({ a: { sourceUrl: URL_A } });
      await vi.advanceTimersByTimeAsync(0);
      service.pauseAll();
      fetchMock.mockClear();

      documentHidden = true;
      service.resumeAll();
      await vi.advanceTimersByTimeAsync(INTERVAL_MS);
      expect(fetchMock).not.toHaveBeenCalled();

      setDocumentHidden(false);
      await vi.advanceTimersByTimeAsync(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });
});
