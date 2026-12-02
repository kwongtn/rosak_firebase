import { Injector, effect } from "@angular/core";
import { Marker, MarkerLayer, Popup } from "@antv/l7-component";
import type { IMarker } from "@antv/l7-core";
import type { Scene } from "@antv/l7-scene";
import { anchorType } from "@antv/l7-utils";
import { RtSource } from "../data/gtfs-realtime.service";
import { IFeedEntity } from "../data/types";
import { buildVehiclePopupElement } from "./vehicle-popup-content";
import { VehicleIconMode, createVehicleMarkerElement } from "./vehicle-marker-icon";
import * as Sentry from "@sentry/angular";

/**
 * Renders one realtime feed's vehicles as markers with popups, redrawing on every feed refresh.
 * Ported from the `RtLayer` class in the old map.component.ts, reactive to a signal instead of
 * an RxJS BehaviorSubject.
 *
 * A popup's content is built when the popup opens, from the newest data, not for every vehicle on
 * every refresh: a feed of N vehicles used to build N popup trees per poll that nobody looked at.
 */
export class RtMarkerLayerController {
  private readonly markerLayer = new MarkerLayer();
  private readonly markers = new Map<string, IMarker>();
  private readonly popups = new Map<string, Popup>();
  /** The feed last drawn; a popup reads its vehicle from here when it opens. */
  private entities: IFeedEntity = {};
  private readonly stopEffect: () => void;

  constructor(
    private readonly scene: Scene,
    source: RtSource,
    injector: Injector,
    private readonly iconMode: VehicleIconMode,
  ) {
    this.scene.addMarkerLayer(this.markerLayer);
    const ref = effect(
      () => {
        this.redraw(source.feedEntities());
      },
      { injector },
    );
    this.stopEffect = () => ref.destroy();
  }

  private redraw(entities: IFeedEntity): void {
    this.entities = entities;
    // The popups a reader has open, and has not hidden with the close button, open again below:
    // clear() closes every popup, and they should stay up across a poll with its data.
    const openIds = new Set<string>();
    for (const [vehicleId, popup] of this.popups) {
      if (popup.isOpen() && popup.getIsShow()) {
        openIds.add(vehicleId);
      }
    }
    // `clear()` (not remove/re-add of the whole layer): `MarkerLayer.addMarker` has no
    // de-dup check, so without clearing first, every poll re-pushed every already-seen
    // vehicle's Marker onto the layer's internal array again — duplicates piling up forever
    // since `feedEntities` itself only ever grows (RtSource merges into its existing map).
    this.markerLayer.clear();

    for (const [vehicleId, vehicle] of Object.entries(entities)) {
      const position = vehicle?.position;
      if (!position) {
        continue;
      }
      const lngLat = { lng: position.longitude!, lat: position.latitude! };

      let marker = this.markers.get(vehicleId);
      if (!marker) {
        marker = new Marker({
          element: createVehicleMarkerElement(this.iconMode),
          anchor: anchorType.CENTER,
        }).setLnglat(lngLat);
        marker.setPopup(this.createPopup(vehicleId));
        this.markers.set(vehicleId, marker);
      }
      marker.setLnglat(lngLat);

      this.markerLayer.addMarker(marker);
      if (openIds.has(vehicleId)) {
        marker.openPopup();
      }
    }
  }

  /** An empty popup that fills itself on every open (a tap on its marker, or the reopen after a
   * poll), from the vehicle's newest data. */
  private createPopup(vehicleId: string): Popup {
    const popup = new Popup({ anchor: "top" });
    // No separate `title` option — folding everything into `html` gives full control
    // over the layout instead of fighting L7's own bolded-title default styling for
    // just the one line.
    popup.on("open", () => popup.setHTML(buildVehiclePopupElement(this.entities[vehicleId])));
    this.popups.set(vehicleId, popup);
    return popup;
  }

  tearDown(): void {
    this.stopEffect();
    try {
      this.scene.removeMarkerLayer(this.markerLayer);
    } catch (err) {
      // L7's MarkerLayer.destroy() unconditionally calls `mapsService.off(...)` — if the
      // layer was never actually attached (e.g. WebGL failed to initialize, which happens
      // for real users on old devices/browsers, not just in this dev sandbox), mapsService
      // was never set and that throws. Not fatal to us either way: the layer never had
      // markers rendered in that case, so there's nothing left to clean up.
      Sentry.captureException(err);
    }
  }
}
