import { Component, provideZonelessChangeDetection } from "@angular/core";
import { provideHttpClient } from "@angular/common/http";
import {
  bootstrapApplication,
  provideClientHydration,
  type BootstrapContext,
} from "@angular/platform-browser";
import { renderApplication, ɵENABLE_DOM_EMULATION } from "@angular/platform-server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MobileLayerSheetComponent } from "./mobile-layer-sheet.component";
import { StatusCardComponent } from "./status-card.component";

/**
 * /tracker is server-rendered and hydrated, and the server cannot know the viewport width. This
 * runs the real server render path (`renderApplication` + `provideClientHydration`, with DOM
 * emulation off so it reuses the shared jsdom document, as the other server specs do) to pin what
 * a `TestBed` spec cannot: both layer UI hosts serialise for hydration without error, the viewport
 * is never measured on the server, and no countdown ring is in the HTML (the server runs no feed,
 * so nothing time-dependent can differ from the first client render).
 */
@Component({
  selector: "app-server-layer-hosts",
  imports: [StatusCardComponent, MobileLayerSheetComponent],
  template: `
    <app-status-card />
    <app-mobile-layer-sheet />
  `,
})
class ServerLayerHosts {}

function serverHtml(): Promise<string> {
  return renderApplication(
    (context: BootstrapContext) =>
      bootstrapApplication(
        ServerLayerHosts,
        {
          providers: [
            provideZonelessChangeDetection(),
            provideHttpClient(),
            provideClientHydration(),
          ],
        },
        context,
      ),
    {
      document: "<app-server-layer-hosts></app-server-layer-hosts>",
      platformProviders: [{ provide: ɵENABLE_DOM_EMULATION, useValue: false }],
    },
  );
}

describe("tracker layer UI hosts (server render)", () => {
  beforeEach(() => {
    document.body.innerHTML = "<app-server-layer-hosts></app-server-layer-hosts>";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  it("builds both hosts, since the width is unknown, without measuring it", async () => {
    const matchMedia = vi.fn();
    vi.stubGlobal("matchMedia", matchMedia);

    const html = await serverHtml();

    // The desktop card's checklist, and the mobile sheet's collapsed bar.
    expect(html).toContain("Realtime layer");
    expect(html).toMatch(/<button[^>]*aria-expanded="false"/);
    expect(matchMedia).not.toHaveBeenCalled();
  });

  it("renders no countdown ring, since no feed runs on the server", async () => {
    const html = await serverHtml();

    expect(html).not.toContain("app-countdown-ring");
    expect(html).not.toContain("Refreshing in");
  });
});
