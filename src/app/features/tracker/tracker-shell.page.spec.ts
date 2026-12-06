import {
  CUSTOM_ELEMENTS_SCHEMA,
  ErrorHandler,
  provideZonelessChangeDetection,
  signal,
} from "@angular/core";
import {
  ComponentFixture,
  DeferBlockBehavior,
  DeferBlockState,
  TestBed,
} from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { NewVersionService } from "../../core/version/new-version.service";
import { CompactNavComponent } from "../../shell/compact-nav/compact-nav.component";
import { GtfsRealtimeService } from "./data/gtfs-realtime.service";
import { GtfsStaticService } from "./data/gtfs-static.service";
import { MobileLayerSheetComponent } from "./status-card/mobile-layer-sheet.component";
import { StatusCardComponent } from "./status-card/status-card.component";
import { TrackerShellPage } from "./tracker-shell.page";

/**
 * The map sits in an `@defer` block, so its chunk can fail to load on its own (a dropped
 * connection, or a tab left open across a deploy). The page chrome and the data services are not
 * under test: they are removed or stubbed, and the block stays unloaded until a test renders a state.
 */
describe("TrackerShellPage map load", () => {
  const reloadForNewVersion = vi.fn();
  const handleError = vi.fn();
  /** The applied stops layers, by key. */
  const stopsLayers = signal<Record<string, unknown>>({});
  /** The applied realtime layers, by key. */
  const realtimeLayers = signal<Record<string, unknown>>({});
  let fixture: ComponentFixture<TrackerShellPage>;

  const skeleton = () => fixture.debugElement.query(By.css("app-tracker-map-skeleton"));
  const errorBox = () => fixture.debugElement.query(By.css("app-error-box"));
  const dataGovCredit = () => fixture.debugElement.query(By.css('[data-testid="data-gov-credit"]'));

  async function renderChunkFailure(): Promise<void> {
    const [block] = await fixture.getDeferBlocks();
    await block.render(DeferBlockState.Error);
    await fixture.whenStable();
    fixture.detectChanges();
  }

  // overrideComponent compiles the page with the JIT compiler, and the first compile in a worker loads
  // it: about 10 s alone on a busy machine, more than the 30 s hook limit when the gate runs next to
  // other builds. Later tests in the file take under 100 ms.
  beforeEach(async () => {
    reloadForNewVersion.mockClear();
    handleError.mockClear();
    stopsLayers.set({});
    realtimeLayers.set({});
    await TestBed.configureTestingModule({
      imports: [TrackerShellPage],
      providers: [
        provideZonelessChangeDetection(),
        {
          provide: GtfsRealtimeService,
          useValue: { resumeAll: vi.fn(), pauseAll: vi.fn(), sources: realtimeLayers },
        },
        { provide: GtfsStaticService, useValue: { sources: stopsLayers } },
        { provide: NewVersionService, useValue: { reloadForNewVersion } },
        { provide: ErrorHandler, useValue: { handleError } },
      ],
      deferBlockBehavior: DeferBlockBehavior.Manual,
    })
      .overrideComponent(TrackerShellPage, {
        remove: { imports: [CompactNavComponent, StatusCardComponent, MobileLayerSheetComponent] },
        add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] },
      })
      .compileComponents();
    fixture = TestBed.createComponent(TrackerShellPage);
    fixture.detectChanges();
  }, 90_000);

  it.each([
    ["stops", stopsLayers],
    ["realtime", realtimeLayers],
  ])("credits data.gov.my while a %s layer is on, and only then", async (_, layers) => {
    expect(dataGovCredit()).toBeNull();

    layers.set({ "rapid-rail-kl": {} });
    await fixture.whenStable();
    expect(dataGovCredit().nativeElement.textContent.replace(/\s+/g, " ")).toContain(
      "Transit data: data.gov.my",
    );
    expect(
      dataGovCredit()
        .queryAll(By.css("a"))
        .map((link) => link.nativeElement.getAttribute("href")),
    ).toEqual([
      "https://developer.data.gov.my/realtime-api/gtfs-static",
      "https://creativecommons.org/licenses/by/4.0/",
    ]);

    layers.set({});
    await fixture.whenStable();
    expect(dataGovCredit()).toBeNull();
  });

  it("credits data.gov.my once in the credits box while stops and realtime layers are both on", async () => {
    stopsLayers.set({ ktmb: {} });
    realtimeLayers.set({ ktmb: {} });
    await fixture.whenStable();

    // The box is placed twice: in the desktop corner and in the layer sheet's slot.
    const boxes = fixture.debugElement.queryAll(By.css('[data-testid="map-credits"]'));
    expect(
      boxes.map((box) => box.queryAll(By.css('[data-testid="data-gov-credit"]')).length),
    ).toEqual([1, 1]);
  });

  it("credits OpenStreetMap on the map, whose data it draws, and not where the map failed", async () => {
    const credit = () => fixture.debugElement.query(By.css('[data-testid="osm-credit"]'));
    expect(credit().nativeElement.getAttribute("href")).toBe(
      "https://www.openstreetmap.org/copyright",
    );

    await renderChunkFailure();
    expect(credit()).toBeNull();
  });

  it("shows the skeleton, and no error, while the map chunk loads", () => {
    fixture.detectChanges();

    expect(skeleton()).not.toBeNull();
    expect(errorBox()).toBeNull();
    expect(handleError).not.toHaveBeenCalled();
  });

  it("replaces the skeleton with an error when the chunk fails to load", async () => {
    await renderChunkFailure();

    expect(errorBox().nativeElement.textContent).toContain("The map didn't load");
    expect(skeleton()).toBeNull();
  });

  it("reports the failure to the error handler once, since the error block hides it from Angular", async () => {
    await renderChunkFailure();
    fixture.detectChanges();

    expect(handleError).toHaveBeenCalledTimes(1);
    expect(handleError.mock.calls[0][0]).toEqual(new Error("The tracker map chunk failed to load"));
  });

  it("reloads from the error's Retry button, as the update prompt does", async () => {
    await renderChunkFailure();

    (errorBox().query(By.css("button")).nativeElement as HTMLButtonElement).click();

    expect(reloadForNewVersion).toHaveBeenCalledTimes(1);
  });
});
