import { BrowserClient, defaultStackParser, eventFiltersIntegration } from "@sentry/angular";
import type { BrowserOptions, Event } from "@sentry/angular";
import { describe, expect, it, vi } from "vitest";

import { environment } from "./environments/environment";
import {
  sentryBrowserDataCollection,
  sentryBrowserFilters,
  sentryServerDataCollection,
  sentrySharedOptions,
} from "./sentry-options";

const OWN_CHUNK = "https://community.mlptf.org.my/chunk-D4DL31Z2.js";

/**
 * Node's fs, typed by hand: the runner is Node, but the spec type-check has no Node types.
 * `process.getBuiltinModule` needs Node 22.3+; `engines` and CI pin 24.
 */
const fs = (
  globalThis as unknown as {
    process: {
      getBuiltinModule(id: "node:fs"): { readFileSync(path: string, encoding: "utf8"): string };
    };
  }
).process.getBuiltinModule("node:fs");

/** The text of an entry point's top-level `Sentry.init({ ... });` call. */
function initCall(path: string): string {
  const call = /^Sentry\.init\(\{[\s\S]*?^\}\);/m.exec(fs.readFileSync(path, "utf8"));
  expect(call, `a Sentry.init call in ${path}`).not.toBeNull();
  return call?.[0] ?? "";
}

/** An error event; the last frame is the innermost one, where the error was thrown. */
function thrown(type: string, value: string, ...files: string[]): Event {
  return {
    exception: {
      values: [{ type, value, stacktrace: { frames: files.map((filename) => ({ filename })) } }],
    },
  };
}

type ProcessEvent = NonNullable<ReturnType<typeof eventFiltersIntegration>["processEvent"]>;

/** Whether Sentry's own inbound filters, given these options, would drop the event. */
function isDropped(event: Event): boolean {
  // The filter reads nothing from the client but its options.
  const client = {
    getOptions: () => sentryBrowserFilters,
  } as unknown as Parameters<ProcessEvent>[2];
  return eventFiltersIntegration().processEvent?.(event, {}, client) === null;
}

describe("sentryBrowserFilters", () => {
  it.each([
    ["Chrome's old wording", { message: "ResizeObserver loop limit exceeded" }],
    [
      "the current wording",
      { message: "ResizeObserver loop completed with undelivered notifications." },
    ],
    [
      "the same as an exception",
      thrown("Error", "ResizeObserver loop completed with undelivered notifications."),
    ],
    ["a fetch aborted by the page", thrown("AbortError", "The user aborted a request.")],
    ["an abort without a reason", thrown("AbortError", "signal is aborted without reason")],
    ["Safari's wording", thrown("AbortError", "Fetch is aborted")],
  ])("drops browser noise: %s", (_label, event) => {
    expect(isDropped(event)).toBe(true);
  });

  it.each([
    ["Chrome", "chrome-extension://abcdefghijklmnop/content.js"],
    ["Firefox", "moz-extension://1f2e3d4c-aaaa-bbbb-cccc-0123456789ab/inject.js"],
    ["Safari", "safari-extension://com.example.ext-ABCDE12345/content.js"],
    ["Safari web extensions", "safari-web-extension://ABCDE12345/content.js"],
  ])("drops what a %s extension threw, whatever the message", (_label, file) => {
    expect(isDropped(thrown("TypeError", "Failed to fetch", OWN_CHUNK, file))).toBe(true);
  });

  it.each([
    ["the AdSense loader", "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"],
    [
      "an AdSense frame script",
      "https://pagead2.googlesyndication.com/pagead/managed/js/adsense/1/show_ads_impl.js",
    ],
    ["the ad frames", "https://googleads.g.doubleclick.net/pagead/html/r2026/zrt_lookup.html"],
    ["the ad quality script", "https://ep2.adtrafficquality.google/sodar/sodar2.js"],
    ["gtag.js", "https://www.googletagmanager.com/gtag/js?id=G-QSNS80GX8D"],
    ["the analytics beacon", "https://www.google-analytics.com/g/collect"],
  ])("drops what %s threw", (_label, file) => {
    expect(isDropped(thrown("Error", "boom", file))).toBe(true);
  });

  it.each([
    ["a failed fetch from our own code", thrown("TypeError", "Failed to fetch", OWN_CHUNK)],
    ["a timeout", thrown("TimeoutError", "signal timed out", OWN_CHUNK)],
    [
      "a bug in our code",
      thrown("TypeError", "Cannot read properties of undefined (reading 'id')", OWN_CHUNK),
    ],
    [
      "our error that only names an ad host in its message",
      thrown("Error", "Could not load https://pagead2.googlesyndication.com", OWN_CHUNK),
    ],
    [
      "our error with an extension further out in the stack",
      thrown("Error", "boom", "chrome-extension://abcdefghijklmnop/content.js", OWN_CHUNK),
    ],
    ["an error with no stack", { message: "Something broke" }],
  ])("keeps %s", (_label, event) => {
    expect(isDropped(event)).toBe(false);
  });

  // `main.ts` bootstraps the app when it is imported, so a spec cannot call it: read the source.
  // Without this, deleting the spread leaves every other test here green and the filters off.
  it("is spread into the browser's Sentry.init in main.ts, and not into the server's", () => {
    expect(initCall("src/main.ts")).toContain("...sentryBrowserFilters");
    expect(initCall("src/server.ts")).not.toContain("sentryBrowserFilters");
  });

  it("is not part of the options the server SDK shares", () => {
    expect(sentrySharedOptions).not.toHaveProperty("ignoreErrors");
    expect(sentrySharedOptions).not.toHaveProperty("denyUrls");
  });
});

/** A client with these options that keeps its envelopes instead of sending them. */
function offlineClient(dataCollection: BrowserOptions["dataCollection"]) {
  const sent: unknown[] = [];
  const client = new BrowserClient({
    ...sentrySharedOptions,
    // The specs run on the development environment, which turns the SDK off.
    enabled: true,
    dsn: "https://key@localhost:9/1",
    dataCollection,
    integrations: [],
    stackParser: defaultStackParser,
    transport: () => ({
      send: (envelope) => {
        sent.push(envelope);
        return Promise.resolve({});
      },
      flush: () => Promise.resolve(true),
    }),
  });
  return { client, sent };
}

/** Every category the SDK resolves, so that one a later version adds (and turns on) fails here. */
const COLLECTED = {
  userInfo: false,
  cookies: false,
  httpBodies: [],
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  graphQL: { document: false, variables: false },
  // The SDK's own defaults: query strings (credential-like names filtered), as v10 sent them, and
  // what surrounds a stack frame.
  urlQueryParams: true,
  stackFrameVariables: true,
  frameContextLines: 5,
};

describe("Sentry data collection", () => {
  const personal = { deny: ["forwarded", "-ip", "remote-", "via", "-user"] };

  it.each([
    [
      "the browser",
      sentryBrowserDataCollection,
      { request: { allow: ["user-agent", "referer"] }, response: false },
    ],
    ["the SSR server", sentryServerDataCollection, { request: personal, response: personal }],
  ])("limits what %s may attach to what v10 sent", (_label, options, httpHeaders) => {
    expect(offlineClient(options).client.getDataCollectionOptions()).toEqual({
      ...COLLECTED,
      httpHeaders,
    });
  });

  it("tells Sentry not to infer the visitor's IP address", async () => {
    const { client, sent } = offlineClient(sentryBrowserDataCollection);

    client.captureException(new Error("boom"));
    await client.flush(1000);

    expect(JSON.stringify(sent)).toContain('"infer_ip":"never"');
  });

  it("is passed to each entry point's Sentry.init", () => {
    expect(initCall("src/main.ts")).toContain("dataCollection: sentryBrowserDataCollection");
    expect(initCall("src/server.ts")).toContain("dataCollection: sentryServerDataCollection");
  });
});

describe("Sentry behaviour kept from v10", () => {
  it("sends whole transactions, adds no synthetic stacks and counts a session per route", () => {
    expect(sentrySharedOptions).toMatchObject({
      traceLifecycle: "static",
      attachStacktrace: false,
    });
    expect(initCall("src/main.ts")).toContain('browserSessionIntegration({ lifecycle: "route" })');
  });
});

describe("development builds", () => {
  it("send nothing, in the browser or from the server render", async () => {
    const send = vi.fn(() => Promise.resolve({}));
    const client = new BrowserClient({
      ...sentrySharedOptions,
      integrations: [],
      stackParser: defaultStackParser,
      transport: () => ({ send, flush: () => Promise.resolve(true) }),
    });
    client.init();

    client.captureException(new Error("boom"));
    await client.flush(1000);

    expect(send).not.toHaveBeenCalled();
    // `enabled`, not only the missing DSN: the server SDK falls back to a SENTRY_DSN variable.
    expect(sentrySharedOptions.enabled).toBe(false);
    expect(environment.sentry).toEqual({ dsn: undefined, tunnel: undefined });
  });

  it("while production and staging builds keep reporting", () => {
    // `environment.ts` is replaced by the development file here, so read it.
    const production = fs.readFileSync("src/environments/environment.ts", "utf8");
    expect(production).toMatch(/dsn: "https:\/\/[^"]+@o1331817\.ingest\.sentry\.io\/6596136"/);
    expect(production).toContain("tunnel: `${runtimeConfig.backendUrl}sentry/`");
  });
});
