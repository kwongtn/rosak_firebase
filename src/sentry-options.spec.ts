import { inboundFiltersIntegration } from "@sentry/angular";
import type { Event } from "@sentry/angular";
import { describe, expect, it } from "vitest";

import { sentryBrowserFilters, sentrySharedOptions } from "./sentry-options";

const OWN_CHUNK = "https://community.mlptf.org.my/chunk-D4DL31Z2.js";

/** An error event; the last frame is the innermost one, where the error was thrown. */
function thrown(type: string, value: string, ...files: string[]): Event {
  return {
    exception: {
      values: [{ type, value, stacktrace: { frames: files.map((filename) => ({ filename })) } }],
    },
  };
}

type ProcessEvent = NonNullable<ReturnType<typeof inboundFiltersIntegration>["processEvent"]>;

/** Whether Sentry's own inbound filters, given these options, would drop the event. */
function isDropped(event: Event): boolean {
  // The filter reads nothing from the client but its options.
  const client = {
    getOptions: () => sentryBrowserFilters,
  } as unknown as Parameters<ProcessEvent>[2];
  return inboundFiltersIntegration().processEvent?.(event, {}, client) === null;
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

  it("is not part of the options the server SDK shares", () => {
    expect(sentrySharedOptions).not.toHaveProperty("ignoreErrors");
    expect(sentrySharedOptions).not.toHaveProperty("denyUrls");
  });
});
