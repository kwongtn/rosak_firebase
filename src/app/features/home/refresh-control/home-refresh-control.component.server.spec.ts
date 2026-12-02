import { HttpErrorResponse, HttpResponse } from "@angular/common/http";
import { signal } from "@angular/core";
import { of, throwError } from "rxjs";
import { describe, expect, it, vi } from "vitest";

import {
  renderOnServer,
  reparsedBody,
  sentBody,
  type Answer,
} from "../../../../testing/server-render";
import { AuthService } from "../../../core/auth/auth.service";
import { GraphQLClient } from "../../../core/graphql/graphql-client";
import { ToastService } from "../../../ui/toast/toast.service";
import { HOME_SERVER_FETCHED_AT, HomeStore } from "../data/home.store";
import { HomeRefreshControlComponent } from "./home-refresh-control.component";

/**
 * The refresh control with the REAL `HomeStore` through the real server path (`renderOnServer`):
 * the HTML a browser or curl receives, and the TransferState written beside it. The jsdom `TestBed`
 * specs show the control after the browser's first render; only this one shows what the server itself
 * serializes: a countdown that never claims "0s" (its `PollingSource` never starts there), and the
 * time the server fetched the page's data, which the browser stamps "Last updated" from.
 */
const EMPTY_FEED = {
  publicSocialMediaLinks: {
    edges: [],
    pageInfo: { hasNextPage: false, endCursor: null },
    totalCount: 0,
  },
};

const answer: Answer = (request) => {
  const query = (request.body as { query: string }).query;
  const data = query.includes("FrontPageLines") ? { lines: [] } : EMPTY_FEED;
  return of(new HttpResponse({ status: 200, body: { data } }));
};

const providers = [
  HomeStore,
  {
    provide: AuthService,
    useValue: { isLoggedIn: signal(false), isAdmin: () => false, whenReady: Promise.resolve() },
  },
  { provide: GraphQLClient, useValue: { request: vi.fn().mockResolvedValue({}) } },
  { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), info: vi.fn() } },
];

/** The TransferState the server serialized: what the browser's `TransferState` starts from. */
function transferState(html: string): Record<string, unknown> {
  const json = html.match(/<script id="ng-state"[^>]*>([\s\S]*?)<\/script>/)?.[1] ?? "{}";
  return JSON.parse(json) as Record<string, unknown>;
}

describe("HomeRefreshControlComponent (server render)", () => {
  it("serializes a countdown that is hidden rather than '0s', and no ring", async () => {
    const { html } = await renderOnServer(HomeRefreshControlComponent, answer, { providers });

    const page = new DOMParser().parseFromString(html, "text/html");
    // The label is laid out (the hero's headline beside it does not re-wrap when the browser reveals
    // it) but `visibility: hidden`, and it prints the whole interval, never the server's unseeded 0.
    const label = page.querySelector("span.text-xs.text-muted-foreground");
    expect(label?.classList.contains("invisible")).toBe(true);
    expect(label?.textContent?.replace(/\s+/g, " ").trim()).toBe("Refreshing in 30s");
    expect(html).not.toMatch(/Refreshing in 0s/);
    // An empty ring would read as a stalled refresh until the page hydrates.
    expect(page.querySelector('[data-testid="line-refresh-ring"]')).toBeNull();
    // The glyph slot is fixed-size, so the ring the browser draws later moves nothing.
    expect(page.querySelector("span.inline-flex.size-7")).not.toBeNull();
    // The browser's parser rebuilds the same DOM, so hydration has nothing to reconcile.
    expect(reparsedBody(html)).toBe(sentBody(html));
  });

  it("writes the time the server fetched the data into the TransferState it serializes", async () => {
    const before = Date.now();
    const { html, requests } = await renderOnServer(HomeRefreshControlComponent, answer, {
      providers,
    });
    const after = Date.now();

    // The two page-critical reads are what the stamp describes, and the render made nothing else.
    const queries = requests.map((request) => (request.body as { query: string }).query);
    expect(queries).toHaveLength(2);
    expect(queries.some((query) => query.includes("FrontPageLines"))).toBe(true);
    expect(queries.some((query) => query.includes("query Feed"))).toBe(true);
    const stamp = transferState(html)[HOME_SERVER_FETCHED_AT];
    expect(stamp).toEqual(expect.any(Number));
    expect(stamp as number).toBeGreaterThanOrEqual(before);
    expect(stamp as number).toBeLessThanOrEqual(after);
  });

  it("writes no time for a render whose reads failed", async () => {
    const failing: Answer = (request) =>
      throwError(
        () => new HttpErrorResponse({ status: 500, statusText: "Server Error", url: request.url }),
      );
    const { html } = await renderOnServer(HomeRefreshControlComponent, failing, { providers });

    expect(transferState(html)).not.toHaveProperty(HOME_SERVER_FETCHED_AT);
    // A failed render still never claims a countdown.
    expect(html).not.toMatch(/Refreshing in 0s/);
  });
});
