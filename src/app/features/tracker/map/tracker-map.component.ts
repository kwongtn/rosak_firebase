import {
  Component,
  Injector,
  OnDestroy,
  ViewEncapsulation,
  afterNextRender,
  effect,
  inject,
  output,
} from "@angular/core";
// Per package, not the `@antv/l7` barrel: the barrel re-exports every map adapter, so it bundled
// MapLibre GL next to the Mapbox GL this map uses.
import type { ILayer } from "@antv/l7-core";
import { LineLayer, PointLayer } from "@antv/l7-layers";
import { Mapbox } from "@antv/l7-maps/mapbox";
import { Scene } from "@antv/l7-scene";
import { environment } from "../../../../environments/environment";
import { ThemeService } from "../../../core/theme/theme.service";
import { ScrollLock } from "../../../ui/sheet/scroll-lock";
import { GeojsonStorageService } from "../data/geojson-storage.service";
import * as Sentry from "@sentry/angular";
import { GtfsRealtimeService } from "../data/gtfs-realtime.service";
import { GtfsStaticService, StaticSource } from "../data/gtfs-static.service";
import { LayerSelectionService } from "../data/layer-selection.service";
import { RtMarkerLayerController } from "./rt-marker-layer.controller";
import { iconModeForSourceKey } from "./vehicle-marker-icon";

/** L7's built-in Mapbox style presets (see @antv/l7-maps' MapTheme) — "normal" for light rather
 * than its own "light" preset, to keep the base map's look unchanged from before dark-mode
 * support was added. */
const MAP_STYLE_FOR_THEME: Record<"light" | "dark", string> = { light: "normal", dark: "dark" };

const RAIL_LINE_GS_URL = "gs://rosak-7223b.appspot.com/public/malaysia_railway.geo.zip";
const RAIL_LINE_FILE = "malaysia_railway.geo.json";

/**
 * Owns the @antv/l7 Scene: the always-fetched rail-line overlay (now actually gated by its
 * checkbox — see LayerSelectionService), realtime vehicle markers per active feed, and GTFS
 * stop markers per active static source (the old app parsed stops but never rendered them —
 * see Known Quirks in tracker.md; this fixes that dead end). Ported from map.component.ts.
 * The unused `PointLayer().shape("marker")` the old app declared but never fed data into has
 * been dropped rather than ported.
 */
@Component({
  selector: "app-tracker-map",
  template: '<div id="map" class="h-full w-full"></div>',
  // Global rules (no encapsulation), because L7 builds the popup and logo DOM itself, outside this
  // template. They ship with this lazy chunk rather than styles.css, so a route without a map never
  // downloads them. L7's own CSS is not imported anywhere: `@antv/l7-component` injects it into
  // <head> when its module loads (that sheet gives `.l7-marker` the `position: absolute` its
  // left/top coordinates need), and `@antv/l7-map`'s sheet styles only L7's own base map, which
  // this Mapbox-backed scene never creates.
  encapsulation: ViewEncapsulation.None,
  styles: `
    /* Overrides @antv/l7's own default popup chrome (see rt-marker-layer.controller.ts /
       vehicle-popup-content.ts) — its built-in .less styles hardcode a plain white box, a 3px
       radius and a tiny native-looking close button, which reads as an unstyled foreign widget
       dropped onto the map rather than part of this app. Only the "top" anchor variant is themed
       since that's the only one this app ever uses (see the new Popup({ anchor: "top" }) call).
       !important on every property here is deliberate, not sloppy: L7's own background: #fff
       on this exact compound selector (.l7-popup .l7-popup-content) sits in the <style> tag
       @antv/l7-component appends to <head> at runtime, with equal specificity, so which rule wins
       would otherwise depend on which of the two tags lands later. That is what once made the popup
       render a background frozen at white regardless of theme (only ever looking "fine" in light
       mode, where white already happened to look plausible), confirmed by walking
       document.styleSheets directly. !important is the one thing that reliably wins that
       fight without depending on the injection order, a detail this app has no control over and
       that could silently shift with an unrelated dependency bump. */
    .l7-popup .l7-popup-content {
      background: var(--popover) !important;
      color: var(--popover-foreground) !important;
      padding: 10px 12px !important;
      border-radius: calc(var(--radius) - 2px) !important;
      box-shadow:
        0 4px 16px -4px rgb(0 0 0 / 25%),
        0 0 0 1px var(--border) !important;
    }
    .l7-popup-close-button {
      color: var(--muted-foreground) !important;
      font-size: 16px !important;
    }
    .l7-popup-anchor-top .l7-popup-tip {
      border-bottom-color: var(--popover) !important;
    }

    /* AntV L7's own vanity logo (.l7-control-logo, inside .l7-control-container's bottom-left
       quadrant) — a raw DOM node the library injects itself (not something Angular templates here),
       by default parked bottom-left at z-index 999. This is NOT map-tile attribution: Mapbox's own
       required "© Mapbox © OpenStreetMap" control (.l7-control-attribution) is a separate element
       this rule never touches, so hiding this one carries no tile-license implication.
       On /tracker's mobile layout, the logo's default corner is the exact one
       MobileLayerSheetComponent's bottom sheet lives in, and 999 comfortably outranks the sheet's own
       z-30 — so it sat on top of, and blocked taps on, the sheet's header bar. An earlier revision
       tried repositioning it to the top-right corner instead (12px, matching the floating nav pill's
       own top-3/left-3 on the opposite corner) — confirmed still visibly wrong in a real mobile
       browser even after that (this repo's own headless test setup can't render the underlying WebGL
       map at all to debug further, and re-deriving the exact interaction across L7's several layers
       of vendored quadrant/margin CSS wasn't worth it for what's ultimately a AntV-branded watermark,
       not required attribution). Removing it outright below sm: is the reliable fix — nothing to
       mis-position if it's never rendered. */
    @media (max-width: 639px) {
      .l7-control-container .l7-control-logo {
        display: none !important;
      }
    }
  `,
})
export class TrackerMapComponent implements OnDestroy {
  /** Emits true once the L7 scene, Mapbox, and initial data fetches have started. */
  readonly mapReady = output<void>();
  private readonly injector = inject(Injector);
  private readonly geojsonStorage = inject(GeojsonStorageService);
  private readonly gtfsRealtime = inject(GtfsRealtimeService);
  private readonly gtfsStatic = inject(GtfsStaticService);
  private readonly layerSelection = inject(LayerSelectionService);
  private readonly theme = inject(ThemeService);
  private readonly scrollLock = inject(ScrollLock);

  private scene: Scene | undefined;
  private lineLayer: ILayer | undefined;
  /** Whether init() took the scroll lock that HlmSheet shares, so destroy gives back only its own
   * hold. Saving the raw overflow style instead would save a sheet's "hidden" when the layer sheet
   * is open while the map chunk is still loading, and write it back on destroy for good. */
  private holdsScrollLock = false;

  private readonly rtControllers = new Map<string, RtMarkerLayerController>();
  private seenRtKeys = new Set<string>();

  private readonly stopsLayers = new Map<string, { layer: ILayer; stopEffect: () => void }>();
  private seenStopsKeys = new Set<string>();

  constructor() {
    afterNextRender(() => this.init());
  }

  private init(): void {
    this.scrollLock.acquire();
    this.holdsScrollLock = true;

    this.scene = new Scene({
      id: "map",
      map: new Mapbox({
        style: MAP_STYLE_FOR_THEME[this.theme.resolvedTheme()],
        center: [101.492, 4.5],
        zoom: 6.5,
        token: environment.mapbox.token,
      }),
    });

    // Scene created - map is now interactive, emit ready event so shell can swap skeleton
    queueMicrotask(() => this.mapReady.emit());

    // Self-hosted copy of the AntV demo arrow the rail line's texture used to load from an Alipay
    // CDN. Its name has no content hash and static files get a one-year max-age: rename the file
    // if its content changes.
    this.scene.addImage("arrow", "/rail-arrow.svg");

    // Skips the redundant first call (the constructor above already set the initial style) —
    // `effect()` always fires once immediately on creation, so without this the map would
    // briefly re-apply the style it was just constructed with.
    let isFirstStyleRun = true;
    effect(
      () => {
        const style = MAP_STYLE_FOR_THEME[this.theme.resolvedTheme()];
        if (isFirstStyleRun) {
          isFirstStyleRun = false;
          return;
        }
        this.scene?.setMapStyle(style);
      },
      { injector: this.injector },
    );

    this.initRailLineLayer();
    this.watchRealtimeSources();
    this.watchStopsSources();
  }

  private initRailLineLayer(): void {
    this.geojsonStorage
      .getData(RAIL_LINE_GS_URL, RAIL_LINE_FILE)
      .then((data) => {
        const lineLayer = new LineLayer({})
          .source(data)
          .size(3)
          .shape("line")
          .texture("arrow")
          .color("rgb(22,119,255)")
          .style({
            opacity: 0.6,
            lineTexture: true,
            iconStep: 10,
            borderWidth: 0.4,
            borderColor: "#fff",
          });
        // The moving arrows keep L7 rendering every frame while the map is open, so a reader who
        // asks for reduced motion gets them standing still.
        if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          lineLayer.animate({ interval: 1, duration: 1, trailLength: 2 });
        }
        this.lineLayer = lineLayer;

        effect(
          () => {
            if (!this.scene || !this.lineLayer) {
              return;
            }
            if (this.layerSelection.appliedRailway()) {
              this.scene.addLayer(this.lineLayer);
            } else {
              this.scene.removeLayer(this.lineLayer);
            }
          },
          { injector: this.injector },
        );
      })
      .catch((err) => Sentry.captureException(err));
  }

  private watchRealtimeSources(): void {
    effect(
      () => {
        const sources = this.gtfsRealtime.sources();
        const currentKeys = new Set(Object.keys(sources));

        for (const key of currentKeys) {
          if (!this.seenRtKeys.has(key) && this.scene) {
            const scene = this.scene;
            const source = sources[key];
            // RtMarkerLayerController's constructor creates its own effect() —
            // Angular disallows creating an effect synchronously from inside another
            // effect's run (NG0602), so this defers to a microtask, just outside the
            // current reactive frame, before wiring it up.
            queueMicrotask(() => {
              if (this.seenRtKeys.has(key)) {
                this.rtControllers.set(
                  key,
                  new RtMarkerLayerController(
                    scene,
                    source,
                    this.injector,
                    iconModeForSourceKey(key),
                  ),
                );
              }
            });
          }
        }
        for (const key of this.seenRtKeys) {
          if (!currentKeys.has(key)) {
            this.rtControllers.get(key)?.tearDown();
            this.rtControllers.delete(key);
          }
        }
        this.seenRtKeys = currentKeys;
      },
      { injector: this.injector },
    );
  }

  private watchStopsSources(): void {
    effect(
      () => {
        const sources = this.gtfsStatic.sources();
        const currentKeys = new Set(Object.keys(sources));

        for (const key of currentKeys) {
          if (!this.seenStopsKeys.has(key) && this.scene) {
            // Same NG0602 deferral as watchRealtimeSources() above: addStopsLayer()
            // creates its own effect() to react to this source's stops() signal, and
            // Angular disallows creating an effect synchronously from inside another
            // effect's run. Without this, every stops source silently failed to ever
            // apply its data — the effect's own creation threw before `layer.source(...)`
            // ever ran once, leaving the PointLayer permanently empty.
            const key_ = key;
            const source = sources[key];
            queueMicrotask(() => {
              if (this.seenStopsKeys.has(key_)) {
                this.addStopsLayer(key_, source);
              }
            });
          }
        }
        for (const key of this.seenStopsKeys) {
          if (!currentKeys.has(key)) {
            const entry = this.stopsLayers.get(key);
            if (entry) {
              entry.stopEffect();
              this.scene?.removeLayer(entry.layer);
            }
            this.stopsLayers.delete(key);
          }
        }
        this.seenStopsKeys = currentKeys;
      },
      { injector: this.injector },
    );
  }

  private addStopsLayer(key: string, source: StaticSource): void {
    // `.source(...)` here is load-bearing, not just initial data: BaseLayer#setData() always
    // calls straight through to `this.layerSource.setData(...)`, and `layerSource` is *only*
    // ever assigned by `.source(...)` — a layer that skips it and goes straight to `setData()`
    // (as this one previously did) throws reading `.setData` off an undefined `layerSource`
    // the moment the effect below first runs, which is why stops silently never rendered even
    // once the underlying fetch succeeded. Seeding with whatever `source.stops()` holds right
    // now (the empty FeatureCollection before the fetch resolves, same as every other case)
    // gives the layer a real source to update via `setData` once real data arrives.
    const layer = new PointLayer({})
      .source(source.stops())
      .shape("circle")
      .size(4)
      .color("#f59e0b")
      .style({ opacity: 0.8 });
    this.scene?.addLayer(layer);

    const ref = effect(
      () => {
        layer.setData(source.stops());
      },
      { injector: this.injector },
    );
    this.stopsLayers.set(key, { layer, stopEffect: () => ref.destroy() });
  }

  ngOnDestroy(): void {
    if (this.holdsScrollLock) {
      this.scrollLock.release();
    }
    for (const controller of this.rtControllers.values()) {
      controller.tearDown();
    }
    for (const entry of this.stopsLayers.values()) {
      entry.stopEffect();
    }
    // Disposes the Mapbox map (which loses its own WebGL context), the render loop and the layers.
    // L7's renderer never releases its context, so the canvas is read first and its context is
    // lost by hand: a detached canvas keeps the context alive until a GC that may never come.
    const canvas = this.scene?.getServiceContainer().rendererService.getCanvas();
    // destroy() leaves the rail's animation loop (requestAnimationFrame) running: stop it first.
    this.scene?.stopAnimate();
    this.scene?.destroy();
    this.scene = undefined;
    const gl = canvas?.getContext("webgl2") ?? canvas?.getContext("webgl");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
