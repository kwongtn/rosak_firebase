import { HttpErrorResponse, HttpResponse } from "@angular/common/http";
import { CUSTOM_ELEMENTS_SCHEMA } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { of, throwError } from "rxjs";
import { beforeEach, describe, expect, it } from "vitest";

import { restDocument } from "../../../testing/firestore-rest";
import { renderOnServer, reparsedBody, sentBody } from "../../../testing/server-render";
import { AppFooterComponent } from "../../shell/app-footer/app-footer.component";
import { AppNavComponent } from "../../shell/app-nav/app-nav.component";
import { PublicGdprDocument } from "./data/gdpr.model";
import { GdprPage } from "./gdpr.page";

/**
 * The real /gdpr template through the real server path. The admin HTML holds block elements
 * (`<p>`), as the live document's `definition` does, so this is where a `[innerHTML]` host that
 * cannot hold them shows up: the server serializes `<p><p>…</p></p>` and the browser's parser
 * splits it, which fails hydration with NG0500. A jsdom `TestBed` spec never re-parses, so it
 * checks the template's shape only; this one compares the server's body with the browser's.
 */
const DOC: PublicGdprDocument = {
  definition: "<p>GDPR is the EU data law.</p><p>It covers personal data.</p>",
  intro: "<p>Where we stand.</p>",
  details: [
    {
      title: "Lawfulness",
      children: [
        {
          title: "Consent",
          adhered: true,
          details: "<p>We ask first.</p><p>Every time.</p>",
          notes: "<p>Reviewed in 2026.</p>",
        },
        { title: "Erasure", adhered: false, details: "<p>Not yet automated.</p>" },
      ],
    },
  ],
};

const FOUND = () => of(new HttpResponse({ status: 200, body: restDocument("gdpr", DOC) }));

describe("GdprPage (server render)", () => {
  beforeEach(async () => {
    // The shell pulls in live services; the page's own markup is what is rendered.
    TestBed.overrideComponent(GdprPage, {
      remove: { imports: [AppNavComponent, AppFooterComponent] },
      add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] },
    });
    await TestBed.configureTestingModule({ imports: [GdprPage] }).compileComponents();
  });

  it("puts the document's text in the HTML after one read, and hands the answer to the browser", async () => {
    const { html, requests, transferred, init } = await renderOnServer(GdprPage, FOUND);

    expect(requests.map((request) => request.url)).toEqual([
      expect.stringMatching(/\/documents\/public\/gdpr$/),
    ]);
    expect(html).toContain("<h1");
    for (const text of [
      "GDPR is the EU data law.",
      "Where we stand.",
      "Lawfulness",
      "Consent",
      "We ask first.",
      "Reviewed in 2026.",
      "Not adhered",
    ]) {
      expect(html, text).toContain(text);
    }
    // Without this entry the browser would ask again and flash the skeleton.
    expect(transferred).toEqual([requests[0].url]);
    expect(init.status).toBeUndefined();
  });

  it("serializes HTML a browser parses back into the same body, so hydration finds the DOM it expects (NG0500)", async () => {
    const { html } = await renderOnServer(GdprPage, FOUND);

    expect(reparsedBody(html)).toBe(sentBody(html));
  });

  it("renders the error state with a 503 and sends nothing to the browser when the read fails", async () => {
    const { html, transferred, init } = await renderOnServer(GdprPage, (request) =>
      throwError(() => new HttpErrorResponse({ status: 500, url: request.url })),
    );

    expect(html).toContain("Couldn't load the GDPR information");
    expect(init.status).toBe(503);
    expect(transferred).toEqual([]);
  });

  it("renders the empty message with a 200 when the document does not exist", async () => {
    const { html, init } = await renderOnServer(GdprPage, (request) =>
      throwError(() => new HttpErrorResponse({ status: 404, url: request.url })),
    );

    expect(html).toContain("No GDPR information has been published yet.");
    expect(init.status).toBeUndefined();
  });
});
