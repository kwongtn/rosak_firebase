import { APP_BASE_HREF } from "@angular/common";
import { HttpErrorResponse, HttpResponse } from "@angular/common/http";
import { CUSTOM_ELEMENTS_SCHEMA, Component } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { delay, of, throwError } from "rxjs";
import { beforeEach, describe, expect, it } from "vitest";

import { fakeAuth } from "../../../../testing/fault-harness";
import {
  renderOnServer,
  reparsedBody,
  sentBody,
  type Answer,
} from "../../../../testing/server-render";
import { AuthService } from "../../../core/auth/auth.service";
import { AppFooterComponent } from "../../../shell/app-footer/app-footer.component";
import { AppNavComponent } from "../../../shell/app-nav/app-nav.component";
import { StationIndexPage } from "./station-index.component";

/** The finder through the real server path: the HTML the edge keeps and hands to the next rider. */
@Component({
  selector: "app-station-index-host",
  imports: [StationIndexPage],
  template: `<app-station-index />`,
})
class Host {}

/** `ASSET_FAULTS` answers `flag` a moment later, as the network does, or fails to answer. */
const server =
  (flag: boolean | "fails"): Answer =>
  (request) =>
    flag === "fails"
      ? throwError(() => new HttpErrorResponse({ status: 500, url: request.url }))
      : of(new HttpResponse({ body: { data: { assetRules: { enabled: flag } } } })).pipe(delay(5));

const render = (answer: Answer) =>
  renderOnServer(Host, answer, {
    providers: [
      provideRouter([]),
      // index.html's `<base href="/">`, which the test document lacks.
      { provide: APP_BASE_HREF, useValue: "/" },
      { provide: AuthService, useValue: fakeAuth(false) },
    ],
  });

const parse = (html: string): Document => new DOMParser().parseFromString(html, "text/html");

const operations = (requests: Array<{ body: unknown }>): string[] =>
  requests.map((request) => /query (\w+)/.exec((request.body as { query: string }).query)![1]);

describe("StationIndexPage (server render)", () => {
  beforeEach(async () => {
    TestBed.overrideComponent(StationIndexPage, {
      remove: { imports: [AppNavComponent, AppFooterComponent] },
      add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] },
    });
    await TestBed.configureTestingModule({ imports: [Host] }).compileComponents();
  });

  // Spec 9.3: the server HTML is cached, so it never says what any lift is doing.
  it("says Checking rider reports…, titles the page and reads no report", async () => {
    const { html, requests } = await render(server(true));

    const page = parse(html);
    expect(operations(requests)).toEqual(["AssetFlag"]);
    expect(page.title).toBe("Find a station | MLPTF");
    expect(page.querySelector('meta[name="description"]')?.getAttribute("content")).toContain(
      "lifts and escalators",
    );
    expect(sentBody(html)).toContain("Checking rider reports…");
    expect(sentBody(html)).toContain("A lift with no reports may still be broken.");
    expect(sentBody(html)).not.toMatch(/No current reports|problems reported|with problems/);
    expect(reparsedBody(html)).toBe(sentBody(html));
  });

  it("sends only the note and the way home while ASSET_FAULTS is off", async () => {
    const { html, requests } = await render(server(false));

    const page = parse(html);
    expect(operations(requests)).toEqual(["AssetFlag"]);
    expect(page.querySelector('[data-testid="finder-off"]')?.textContent?.trim()).toBe(
      "This page is not available right now.",
    );
    expect(page.querySelector('[data-testid="finder-home"]')?.getAttribute("href")).toBe("/");
    expect(page.title).not.toBe("Find a station | MLPTF");
    expect(page.querySelector('meta[name="description"]')).toBeNull();
    expect(page.querySelector('meta[property="og:title"]')).toBeNull();
    expect(sentBody(html)).not.toMatch(/lift|escalator|Find a station/i);
    expect(reparsedBody(html)).toBe(sentBody(html));
  });

  // As on the station page: the cached HTML holds nothing on a guess, and the browser reads again
  // and then behaves as on (station-index.component.spec.ts).
  it("leaves the finder to the browser when the server cannot read the flag", async () => {
    const { html } = await render(server("fails"));

    expect(parse(html).title).not.toBe("Find a station | MLPTF");
    expect(sentBody(html)).not.toMatch(/lift|escalator|Find a station|not available/i);
    expect(reparsedBody(html)).toBe(sentBody(html));
  });
});
