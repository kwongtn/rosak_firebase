import { provideZonelessChangeDetection, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OnlineService } from "../../core/network/online.service";
import { LOAD_TRACKER, TrackerPreloadService } from "./tracker-preload.service";

describe("TrackerPreloadService", () => {
  const load = vi.fn<() => Promise<unknown>>();
  const isOnline = signal(true);

  function boot(): TrackerPreloadService {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: LOAD_TRACKER, useValue: load },
        { provide: OnlineService, useValue: { isOnline } },
      ],
    });
    return TestBed.inject(TrackerPreloadService);
  }

  /** What `navigator.connection` reports; jsdom has none, so it is added and removed here. */
  function setSaveData(saveData: boolean): void {
    Object.defineProperty(navigator, "connection", { configurable: true, value: { saveData } });
  }

  beforeEach(() => {
    load.mockReset();
    load.mockResolvedValue({});
    isOnline.set(true);
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, "connection");
  });

  it("fetches the tracker chunk on the first call and only then", () => {
    const service = boot();

    service.preload();
    service.preload();
    service.preload();

    expect(load).toHaveBeenCalledOnce();
  });

  it("fetches when the browser reports no connection information", () => {
    expect("connection" in navigator).toBe(false);

    boot().preload();

    expect(load).toHaveBeenCalledOnce();
  });

  it("fetches when Data Saver is off", () => {
    setSaveData(false);

    boot().preload();

    expect(load).toHaveBeenCalledOnce();
  });

  it("fetches nothing while Data Saver is on, and does not use up the one shot", () => {
    setSaveData(true);
    const service = boot();

    service.preload();
    service.preload();
    expect(load).not.toHaveBeenCalled();

    setSaveData(false);
    service.preload();
    service.preload();
    expect(load).toHaveBeenCalledOnce();
  });

  it("fetches nothing while offline, and does not use up the one shot", () => {
    isOnline.set(false);
    const service = boot();

    service.preload();
    service.preload();
    expect(load).not.toHaveBeenCalled();

    isOnline.set(true);
    service.preload();
    service.preload();
    expect(load).toHaveBeenCalledOnce();
  });

  it("starts each page load with a fresh one shot", () => {
    boot().preload();
    boot().preload();

    expect(load).toHaveBeenCalledTimes(2);
  });
});
