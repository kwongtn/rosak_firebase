import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import {
  Injector,
  PLATFORM_ID,
  RESPONSE_INIT,
  type StaticProvider,
  provideZonelessChangeDetection,
  runInInjectionContext,
} from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { afterEach, describe, expect, it } from "vitest";

import { ANONYMOUS } from "../http/auth.interceptor";
import { decodeFirestoreFields, publicDocResource } from "./public-doc";

describe("decodeFirestoreFields", () => {
  it("turns the REST API's typed JSON into plain values, nested maps and arrays included", () => {
    expect(
      decodeFirestoreFields({
        name: { stringValue: "Ann" },
        display: { booleanValue: false },
        order: { integerValue: "3" },
        ratio: { doubleValue: 0.5 },
        removed: { nullValue: null },
        socials: {
          arrayValue: {
            values: [{ mapValue: { fields: { link: { stringValue: "https://x.test" } } } }],
          },
        },
        empty: { arrayValue: {} },
        blank: { mapValue: {} },
      }),
    ).toEqual({
      name: "Ann",
      display: false,
      order: 3,
      ratio: 0.5,
      removed: null,
      socials: [{ link: "https://x.test" }],
      empty: [],
      blank: {},
    });
  });

  it("reads a document with no fields as an empty object", () => {
    expect(decodeFirestoreFields(undefined)).toEqual({});
  });
});

describe("publicDocResource", () => {
  let httpMock: HttpTestingController;

  /** Configures the test module (the test DOM is a browser platform) and creates the resource. */
  function create(...extra: StaticProvider[]) {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        ...extra,
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
    const doc = runInInjectionContext(TestBed.inject(Injector), () =>
      publicDocResource<{ title: string }>("about"),
    );
    TestBed.tick();
    const request = httpMock.expectOne((req) =>
      req.url.endsWith("/databases/(default)/documents/public/about"),
    );
    return { doc, request };
  }

  afterEach(() => {
    httpMock.verify();
  });

  it("GETs the document from the REST API without a token or key, and decodes it", async () => {
    const { doc, request } = create();
    expect(request.request.method).toBe("GET");
    expect(request.request.url).toMatch(/^https:\/\/firestore\.googleapis\.com\/v1\/projects\//);
    expect(request.request.url).not.toContain("key=");
    expect(request.request.headers.keys()).toEqual([]);
    // Public data: never signed, whatever the interceptor learns to sign later.
    expect(request.request.context.get(ANONYMOUS)).toBe(true);
    // A slow link gets time in the browser, but not forever: the HTTP backend aborts the read at
    // this limit, so the Retry button stays reachable.
    expect(request.request.timeout).toBe(20_000);
    expect(doc.isLoading()).toBe(true);

    request.flush({ name: "…/public/about", fields: { title: { stringValue: "Hello" } } });
    await settle();
    expect(doc.data()).toEqual({ title: "Hello" });
    expect(doc.isLoading()).toBe(false);
    expect(doc.isError()).toBe(false);
  });

  it("asks for a 5 s limit on the server, so a stalled read cannot hold the render", () => {
    const { request } = create({ provide: PLATFORM_ID, useValue: "server" });

    expect(request.request.timeout).toBe(5_000);
  });

  it("reads a missing document (404) as no document, not as an error", async () => {
    const { doc, request } = create();
    request.flush({ error: { code: 404 } }, { status: 404, statusText: "Not Found" });

    await settle();
    expect(doc.data()).toBeUndefined();
    expect(doc.isLoading()).toBe(false);
    expect(doc.isError()).toBe(false);
  });

  it("reports any other failure, and a retry shows the loading state until it answers", async () => {
    const { doc, request } = create();
    request.flush("boom", { status: 503, statusText: "Unavailable" });
    await settle();
    expect(doc.isError()).toBe(true);

    doc.retry();
    TestBed.tick();
    expect(doc.isError()).toBe(false);
    expect(doc.isLoading()).toBe(true);
    httpMock
      .expectOne((req) => req.url.endsWith("/public/about"))
      .flush({ fields: { title: { stringValue: "Back" } } });
    await settle();
    expect(doc.data()).toEqual({ title: "Back" });
  });

  it("shows a document set locally without reading it back", async () => {
    const { doc, request } = create();
    request.flush({ fields: { title: { stringValue: "Old" } } });
    await settle();

    doc.set({ title: "New" });
    expect(doc.data()).toEqual({ title: "New" });
    expect(doc.isLoading()).toBe(false);
  });

  describe("on the server", () => {
    /** The SSR engine's per-request response init; `status` stays unset for a 200. */
    function server() {
      const init: ResponseInit = {};
      return { init, provider: { provide: RESPONSE_INIT, useValue: init } };
    }

    it("answers 503 when the read fails, so an error page is neither cached nor indexed", async () => {
      const { init, provider } = server();
      const { request } = create(provider);
      expect(init.status).toBeUndefined();

      request.flush("boom", { status: 500, statusText: "Server Error" });
      await settle();

      expect(init.status).toBe(503);
    });

    it("keeps the 200 for a document that is there", async () => {
      const { init, provider } = server();
      const { request } = create(provider);

      request.flush({ fields: { title: { stringValue: "Hello" } } });
      await settle();

      expect(init.status).toBeUndefined();
    });

    it("keeps the 200 for a document that is missing", async () => {
      const { init, provider } = server();
      const { request } = create(provider);

      request.flush({ error: { code: 404 } }, { status: 404, statusText: "Not Found" });
      await settle();

      expect(init.status).toBeUndefined();
    });
  });
});

/** An `httpResource` settles its value a microtask after the response is flushed. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  TestBed.tick();
}
