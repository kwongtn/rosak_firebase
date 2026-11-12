import { Component, RESPONSE_INIT, provideZonelessChangeDetection } from "@angular/core";
import {
  HttpBackend,
  HttpErrorResponse,
  HttpResponse,
  provideHttpClient,
  type HttpEvent,
  type HttpRequest,
} from "@angular/common/http";
import {
  bootstrapApplication,
  provideClientHydration,
  withHttpTransferCacheOptions,
  type BootstrapContext,
} from "@angular/platform-browser";
import {
  provideServerRendering,
  renderApplication,
  ɵENABLE_DOM_EMULATION,
} from "@angular/platform-server";
import { Observable, of, throwError } from "rxjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { publicDocResource } from "./public-doc";

/**
 * /about and /gdpr are server-rendered from one `publicDocResource` read. The jsdom `TestBed` specs
 * cannot show what the real server render does with it, so this runs `renderApplication` with
 * `provideClientHydration`, as the app does (DOM emulation off, so it reuses the shared jsdom
 * document, like the other server specs). It pins what the page's speed rests on: the server reads
 * the document once, its text is in the HTML, and the answer sits in TransferState, so the browser
 * makes no second request. A header, an auth token or `transferCache: false` on the request would
 * break the last part while every jsdom spec stayed green.
 */
@Component({
  selector: "app-server-doc-host",
  template: `
    <h1>{{ doc.data()?.title }}</h1>
    @if (doc.isError()) {
      <p>Could not load</p>
    }
  `,
})
class ServerDocHost {
  protected readonly doc = publicDocResource<{ title: string }>("about");
}

type Answer = (request: HttpRequest<unknown>) => Observable<HttpEvent<unknown>>;

const FOUND: Answer = () =>
  of(new HttpResponse({ status: 200, body: { fields: { title: { stringValue: "Hello" } } } }));

async function serverRender(answer: Answer, init: ResponseInit = {}) {
  const requests: HttpRequest<unknown>[] = [];
  // A recording backend instead of the network: the REST read lands here.
  const backend = {
    handle(request: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
      requests.push(request);
      return answer(request);
    },
  };
  const html = await renderApplication(
    (context: BootstrapContext) =>
      bootstrapApplication(
        ServerDocHost,
        {
          providers: [
            provideZonelessChangeDetection(),
            // The app's `provideServerRendering()` is what writes TransferState into the HTML.
            provideServerRendering(),
            provideHttpClient(),
            { provide: HttpBackend, useValue: backend },
            provideClientHydration(withHttpTransferCacheOptions({ includePostRequests: true })),
            { provide: RESPONSE_INIT, useValue: init },
          ],
        },
        context,
      ),
    {
      document: "<app-server-doc-host></app-server-doc-host>",
      platformProviders: [{ provide: ɵENABLE_DOM_EMULATION, useValue: false }],
    },
  );
  // TransferState in the HTML: the URLs of the HTTP answers the browser will not ask for again.
  const stateJson = html.match(/<script id="ng-state"[^>]*>([\s\S]*?)<\/script>/)?.[1] ?? "{}";
  const transferred = Object.values(JSON.parse(stateJson) as Record<string, { u?: string }>)
    .map((entry) => entry.u)
    .filter((url): url is string => typeof url === "string");
  return { html, requests, transferred, init };
}

describe("publicDocResource (server render)", () => {
  beforeEach(() => {
    document.body.innerHTML = "<app-server-doc-host></app-server-doc-host>";
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("reads the document once, renders its text and hands the answer to the browser", async () => {
    const { html, requests, transferred, init } = await serverRender(FOUND);

    expect(requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      expect.stringMatching(
        /^GET https:\/\/firestore\.googleapis\.com\/.*\/documents\/public\/about$/,
      ),
    ]);
    // The server gives up on a stalled read, so it cannot hold the render.
    expect(requests[0].timeout).toBe(5_000);
    expect(html).toContain("<h1>Hello</h1>");
    // Without this entry the browser would ask again and flash the skeleton.
    expect(transferred).toEqual([requests[0].url]);
    expect(init.status).toBeUndefined();
  });

  it("answers 503 and sends nothing to the browser when the read fails", async () => {
    const { html, requests, transferred, init } = await serverRender((request) =>
      throwError(() => new HttpErrorResponse({ status: 500, url: request.url })),
    );

    expect(requests).toHaveLength(1);
    expect(html).toContain("Could not load");
    expect(init.status).toBe(503);
    // Errors are not transferred: the browser reads again on its own.
    expect(transferred).toEqual([]);
  });

  it("keeps the 200 when the document does not exist", async () => {
    const { html, init } = await serverRender((request) =>
      throwError(() => new HttpErrorResponse({ status: 404, url: request.url })),
    );

    expect(html).not.toContain("Could not load");
    expect(init.status).toBeUndefined();
  });
});
