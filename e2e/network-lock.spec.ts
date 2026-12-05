/**
 * playwright.config.ts leaves Chromium unable to resolve any host but localhost, because routing
 * does not catch what a page sends as it unloads. 127.0.0.1 stands in for "any other host": it is
 * this machine either way, so a missing rule fails here without sending anything out.
 */
import { expect, test } from "./helpers/mock-graphql";

test("the browser resolves no host but localhost", async ({ page, baseURL }) => {
  const elsewhere = new URL(baseURL!);
  elsewhere.hostname = "127.0.0.1";

  await expect(page.goto(elsewhere.href)).rejects.toThrow("ERR_NAME_NOT_RESOLVED");
});
