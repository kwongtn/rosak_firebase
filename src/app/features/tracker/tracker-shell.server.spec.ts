import { provideZonelessChangeDetection, signal } from "@angular/core";
import {
  HttpBackend,
  HttpResponse,
  provideHttpClient,
  type HttpEvent,
  type HttpRequest,
} from "@angular/common/http";
import {
  bootstrapApplication,
  provideClientHydration,
  type BootstrapContext,
} from "@angular/platform-browser";
import { renderApplication, ɵENABLE_DOM_EMULATION } from "@angular/platform-server";
import { provideRouter } from "@angular/router";
import { Observable, of } from "rxjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AuthService } from "../../core/auth/auth.service";
import { TrackerShellPage } from "./tracker-shell.page";

/**
 * /tracker is server-rendered with its WebGL map in an `@defer` block. This runs the real server
 * render path (`renderApplication` + `provideClientHydration`, with DOM emulation off so it reuses
 * the shared jsdom document, as the link-sheet server spec does) to pin what a `TestBed` spec
 * cannot: the page chrome and the map skeleton are in the server HTML, the map is not, and the page
 * serialises for hydration without error.
 */
function serverHtml(requests: string[]): Promise<string> {
  const backend = {
    handle(request: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
      requests.push(`${request.method} ${request.url}`);
      return of(new HttpResponse({ status: 200, body: {} }));
    },
  };
  return renderApplication(
    (context: BootstrapContext) =>
      bootstrapApplication(
        TrackerShellPage,
        {
          providers: [
            provideZonelessChangeDetection(),
            provideRouter([]),
            provideHttpClient(),
            { provide: HttpBackend, useValue: backend },
            provideClientHydration(),
            {
              provide: AuthService,
              useValue: { isLoggedIn: signal(false), isAdmin: signal(false) },
            },
          ],
        },
        context,
      ),
    {
      document: "<app-tracker-shell></app-tracker-shell>",
      platformProviders: [{ provide: ɵENABLE_DOM_EMULATION, useValue: false }],
    },
  );
}

describe("TrackerShellPage (server render)", () => {
  beforeEach(() => {
    document.body.innerHTML = "<app-tracker-shell></app-tracker-shell>";
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("sends the nav, the layer card and the map skeleton, but not the map", async () => {
    const requests: string[] = [];

    const html = await serverHtml(requests);

    expect(html).toContain("<app-compact-nav");
    expect(html).toContain("<app-status-card");
    expect(html).toContain("<app-mobile-layer-sheet");
    expect(html).toContain("Loading map");
    // `<app-tracker-map-skeleton` shares the prefix, so match the map's own tag exactly.
    expect(html).not.toMatch(/<app-tracker-map[\s>]/);
    expect(requests).toEqual([]);
  });
});
