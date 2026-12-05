import {
  HttpBackend,
  provideHttpClient,
  type HttpEvent,
  type HttpRequest,
} from "@angular/common/http";
import {
  RESPONSE_INIT,
  provideZonelessChangeDetection,
  reflectComponentType,
  type EnvironmentProviders,
  type Provider,
  type Type,
} from "@angular/core";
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
import type { Observable } from "rxjs";

/** How the fake backend answers one HTTP request. */
export type Answer = (request: HttpRequest<unknown>) => Observable<HttpEvent<unknown>>;

/**
 * Renders `component` through the real server path (`renderApplication` with `provideClientHydration`,
 * as the app does) against a recording backend instead of the network, and returns what the browser
 * would receive: the HTML, every request the server made, the URLs whose answers sit in
 * TransferState (the browser will not ask for those again) and the response `init` the page wrote
 * its status into.
 *
 * DOM emulation is off, so the render reuses the shared jsdom document like the other server specs
 * (Domino's `makeCurrent()` would overwrite the global DOM constructors for every later file). The
 * render starts from an empty head, so the HTML holds no title, meta tag or CSS that an earlier spec
 * of the worker left there. It writes into that document, so the head and body are put back
 * afterwards: a `<meta>` a page sets would otherwise outlive the spec and break a later one that
 * expects no such tag.
 */
export async function renderOnServer(
  component: Type<unknown>,
  answer: Answer,
  options: { init?: ResponseInit; providers?: Array<Provider | EnvironmentProviders> } = {},
) {
  const init = options.init ?? {};
  const selector = reflectComponentType(component)?.selector;
  if (!selector) {
    throw new Error(`${component.name} is not a component`);
  }
  const host = `<${selector}></${selector}>`;
  const requests: HttpRequest<unknown>[] = [];
  const backend = {
    handle(request: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
      requests.push(request);
      return answer(request);
    },
  };
  const head = document.head.innerHTML;
  document.head.innerHTML = "";
  // A non-empty string makes platform-server reuse the ambient document (the content is ignored
  // when DOM emulation is off); the host element is seeded here.
  document.body.innerHTML = host;
  try {
    const html = await renderApplication(
      (context: BootstrapContext) =>
        bootstrapApplication(
          component,
          {
            providers: [
              provideZonelessChangeDetection(),
              // The app's `provideServerRendering()` is what writes TransferState into the HTML.
              provideServerRendering(),
              provideHttpClient(),
              { provide: HttpBackend, useValue: backend },
              provideClientHydration(withHttpTransferCacheOptions({ includePostRequests: true })),
              { provide: RESPONSE_INIT, useValue: init },
              ...(options.providers ?? []),
            ],
          },
          context,
        ),
      {
        document: host,
        platformProviders: [{ provide: ɵENABLE_DOM_EMULATION, useValue: false }],
      },
    );
    const stateJson = html.match(/<script id="ng-state"[^>]*>([\s\S]*?)<\/script>/)?.[1] ?? "{}";
    const transferred = Object.values(JSON.parse(stateJson) as Record<string, { u?: string }>)
      .map((entry) => entry.u)
      .filter((url): url is string => typeof url === "string");
    return { html, requests, transferred, init };
  } finally {
    document.head.innerHTML = head;
    document.body.innerHTML = "";
  }
}

/** The `<body>` markup exactly as the server serialized it. */
export function sentBody(html: string): string {
  return /<body[^>]*>([\s\S]*)<\/body>/.exec(html)?.[1] ?? "";
}

/**
 * The `<body>` markup a browser's parser rebuilds from the server HTML. Hydration walks the DOM the
 * browser built, so it must match the DOM the template made (NG0500 when it does not): `reparsedBody`
 * equals `sentBody` only when every element sits where HTML allows it. A `<p>` inside a `<p>`, a
 * `<div>` inside a `<p>` and a `<table>` row without a `<tbody>` all come back changed. A DOM built
 * by setting `innerHTML` (what `[innerHTML]` does) keeps such nesting and a browser re-parse does not.
 */
export function reparsedBody(html: string): string {
  return new DOMParser().parseFromString(html, "text/html").body.innerHTML;
}
