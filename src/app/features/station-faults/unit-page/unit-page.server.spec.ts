import { APP_BASE_HREF } from "@angular/common";
import { HttpErrorResponse, HttpResponse } from "@angular/common/http";
import { CUSTOM_ELEMENTS_SCHEMA, Component } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { delay, of, throwError } from "rxjs";
import { beforeEach, describe, expect, it } from "vitest";

import { fakeAuth, unitPageData } from "../../../../testing/fault-harness";
import {
  renderOnServer,
  reparsedBody,
  sentBody,
  type Answer,
} from "../../../../testing/server-render";
import { AuthService } from "../../../core/auth/auth.service";
import { AppFooterComponent } from "../../../shell/app-footer/app-footer.component";
import { AppNavComponent } from "../../../shell/app-nav/app-nav.component";
import { NotFoundPage } from "../../not-found/not-found.page";
import { UnitPage } from "./unit-page.component";

/**
 * The unit page through the real server path: the HTML the edge cache keeps and hands to the next
 * visitor, which the jsdom specs (a browser's first render and after) cannot show.
 */
@Component({
  selector: "app-unit-page-host",
  imports: [UnitPage],
  template: `<app-unit-page id="7" assetId="42" />`,
})
class Host {}

const DOWN: Answer = (request) =>
  throwError(() => new HttpErrorResponse({ status: 500, url: request.url }));

const isFlagRead = (body: unknown): boolean =>
  (body as { query: string }).query.includes("query AssetFlag");

/**
 * `ASSET_FAULTS` answers `flag` ("fails" for a failed read), then `unit` answers the unit's read.
 * Both answer a moment later, as the network does: the render must wait for the second of the two.
 */
const server =
  (flag: boolean | "fails", unit: Answer = () => data(unitPageData())): Answer =>
  (request) => {
    if (!isFlagRead(request.body)) return unit(request);
    return flag === "fails" ? DOWN(request) : data({ assetRules: { enabled: flag } });
  };

const data = (body: unknown) => of(new HttpResponse({ body: { data: body } })).pipe(delay(5));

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

describe("UnitPage (server render)", () => {
  beforeEach(async () => {
    TestBed.overrideComponent(UnitPage, {
      remove: { imports: [AppNavComponent, AppFooterComponent, NotFoundPage] },
      add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] },
    });
    await TestBed.configureTestingModule({ imports: [Host] }).compileComponents();
  });

  // Spec 7.13: the server's read failing leaves a 200 skeleton, which the edge keeps.
  it("sends the way back and Trapped in a lift? even when the unit's read fails", async () => {
    const { html, init } = await render(server(true, DOWN));

    const page = parse(html);
    expect(init.status).toBeUndefined();
    expect(page.querySelector('[data-testid="unit-back"]')?.getAttribute("href")).toBe(
      "/station/7",
    );
    expect(page.querySelector('[data-testid="trapped-toggle"]')).not.toBeNull();
    expect(page.querySelector('[data-testid="trapped-call"]')?.getAttribute("href")).toBe(
      "tel:999",
    );
    expect(reparsedBody(html)).toBe(sentBody(html));
  });

  // The edge cache serves this HTML to everyone: the operator's WhatsApp message is prefilled with
  // the time it was written.
  it("sends the unit's identity without the operator block", async () => {
    const { html } = await render(server(true));

    const page = parse(html);
    expect(page.querySelector('[data-testid="unit-title"]')).not.toBeNull();
    expect(page.querySelector('[data-testid="operator-contact"]')).toBeNull();
    expect(html).not.toContain("wa.me");
    expect(reparsedBody(html)).toBe(sentBody(html));
  });

  // Owner decision: while ASSET_FAULTS is off, station pages show nothing about equipment. This HTML
  // is cached for everyone, its transferred answers included.
  it.each([
    ["off", false, "This page is not available right now."],
    ["not known", "fails" as const, ""],
  ])("holds nothing of the unit while the flag is %s", async (_label, flag, note) => {
    const { html, requests, init } = await render(server(flag));

    const page = parse(html);
    expect(init.status).toBeUndefined();
    expect(requests.map((request) => isFlagRead(request.body))).toEqual([true]);
    expect(html).not.toContain("KJ:");
    expect(html).not.toContain("Pasar Seni");
    expect(html).not.toMatch(/\blifts?\b|escalator|tel:999/i);
    expect(page.querySelector('[data-testid="trapped-toggle"]')).toBeNull();
    expect(page.querySelector('[data-testid="unit-back"]')?.getAttribute("href")).toBe(
      "/station/7",
    );
    expect(page.querySelector('[data-testid="unit-off"]')?.textContent?.trim() ?? "").toBe(note);
    expect(reparsedBody(html)).toBe(sentBody(html));
  });
});
