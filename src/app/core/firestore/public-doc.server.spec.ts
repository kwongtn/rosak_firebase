import { Component } from "@angular/core";
import { HttpErrorResponse, HttpResponse } from "@angular/common/http";
import { of, throwError } from "rxjs";
import { describe, expect, it } from "vitest";

import { renderOnServer, type Answer } from "../../../testing/server-render";
import { publicDocResource } from "./public-doc";

/**
 * /about and /gdpr are server-rendered from one `publicDocResource` read. The jsdom `TestBed` specs
 * cannot show what the real server render does with it, so this runs the real server path
 * (`renderOnServer`: `renderApplication` with `provideClientHydration`, as the app does). It pins
 * what the page's speed rests on: the server reads the document once, its text is in the HTML, and
 * the answer sits in TransferState, so the browser makes no second request. A header, an auth token
 * or `transferCache: false` on the request would break the last part while every jsdom spec stayed
 * green. The pages' own server specs (`about.page.server.spec.ts`, `gdpr.page.server.spec.ts`) pin
 * the same flow through the real templates.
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

const FOUND: Answer = () =>
  of(new HttpResponse({ status: 200, body: { fields: { title: { stringValue: "Hello" } } } }));

describe("publicDocResource (server render)", () => {
  it("reads the document once, renders its text and hands the answer to the browser", async () => {
    const { html, requests, transferred, init } = await renderOnServer(ServerDocHost, FOUND);

    expect(requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      expect.stringMatching(
        /^GET https:\/\/firestore\.googleapis\.com\/.*\/documents\/public\/about$/,
      ),
    ]);
    // The request carries the limit that makes the HTTP backend abort a stalled read.
    expect(requests[0].timeout).toBe(5_000);
    expect(html).toContain("<h1>Hello</h1>");
    // Without this entry the browser would ask again and flash the skeleton.
    expect(transferred).toEqual([requests[0].url]);
    expect(init.status).toBeUndefined();
  });

  it("answers 503 and sends nothing to the browser when the read fails", async () => {
    const { html, requests, transferred, init } = await renderOnServer(ServerDocHost, (request) =>
      throwError(() => new HttpErrorResponse({ status: 500, url: request.url })),
    );

    expect(requests).toHaveLength(1);
    expect(html).toContain("Could not load");
    expect(init.status).toBe(503);
    // Errors are not transferred: the browser reads again on its own.
    expect(transferred).toEqual([]);
  });

  it("keeps the 200 when the document does not exist", async () => {
    const { html, init } = await renderOnServer(ServerDocHost, (request) =>
      throwError(() => new HttpErrorResponse({ status: 404, url: request.url })),
    );

    expect(html).not.toContain("Could not load");
    expect(init.status).toBeUndefined();
  });
});
