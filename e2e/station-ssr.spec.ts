/**
 * The server-rendered HTML of the station finder, station and unit pages (product spec 9.3,
 * acceptance 2). Their HTML is cached for every visitor, so before the browser has read the board
 * it must say "Checking rider reports…" and never "No current reports". Runs the built SSR server
 * (`dist/web/server`, which `ng build --configuration development` writes) with its backend
 * redirected to the mock and every other connection refused (helpers/ssr-preload.cjs).
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";

import { SAMPLE_THRESHOLDS } from "../src/testing/asset-thresholds";
import {
  configureMock,
  expect,
  MOCK_GRAPHQL_URL,
  recordedCalls,
  routeGraphQLToMock,
  test,
} from "./helpers/mock-graphql";
import {
  board,
  brokenLift,
  FLAG_ON,
  RULES,
  STATION,
  stationStubs,
  unitPageStatus,
  unitStubs,
} from "./helpers/station";

// Playwright compiles specs to CommonJS here, so `__dirname` and not `import.meta`.
const SERVER = join(__dirname, "../dist/web/server/server.mjs");
const PRELOAD = join(__dirname, "helpers/ssr-preload.cjs");

/** A free local port, so the run cannot collide with another checkout's servers. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() =>
        typeof address === "object" && address
          ? resolve(address.port)
          : reject(new Error("no port")),
      );
    });
  });
}

let ssr: ChildProcess;
let origin: string;

test.describe("the server render says nothing it has not read", () => {
  // One server and no browser: the second project would only repeat it.
  test.skip(({ isMobile }) => isMobile, "server HTML does not depend on the device");

  test.beforeAll(async () => {
    expect(existsSync(SERVER), `${SERVER} is missing: build the development bundle first`).toBe(
      true,
    );
    const port = await freePort();
    origin = `http://localhost:${port}`;
    ssr = spawn(process.execPath, ["--require", PRELOAD, SERVER], {
      env: {
        ...process.env,
        PORT: String(port),
        NG_ALLOWED_HOSTS: "localhost",
        SSR_MOCK_PORT: new URL(MOCK_GRAPHQL_URL).port,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`SSR server did not start:\n${output}`)),
        30_000,
      );
      const read = (chunk: Buffer): void => {
        output += chunk.toString();
        if (output.includes("listening on")) {
          clearTimeout(timer);
          resolve();
        }
      };
      ssr.stdout?.on("data", read);
      ssr.stderr?.on("data", read);
      ssr.once("exit", (code) => reject(new Error(`SSR server exited ${code}:\n${output}`)));
    });
  });

  test.afterAll(() => {
    ssr?.kill();
  });

  async function html(path: string): Promise<string> {
    const response = await fetch(`${origin}${path}`);
    expect(response.status, path).toBe(200);
    return await response.text();
  }

  const asked = async (): Promise<string[]> =>
    (await recordedCalls()).map((call) => call.operationName);

  const EQUIPMENT = /\blifts?\b|escalator|trapped|checking rider reports/i;
  /** The page without its inline CSS: the toast styles name `--lift` variables. */
  const unstyled = (body: string): string => body.replace(/<style[\s\S]*?<\/style>/g, "");

  test("the station page's HTML says it is checking, and asks no state", async () => {
    await configureMock(stationStubs([brokenLift()]));

    const body = await html(`/station/${STATION.id}`);

    expect(body).toContain("Pasar Seni");
    expect(unstyled(body)).toMatch(EQUIPMENT);
    expect(body).toContain("Checking rider reports…");
    expect(body).not.toContain("No current reports");
    expect(body).not.toContain("Broken, confirmed");
    expect(await asked()).toContain("StationPage");
    expect(await asked()).not.toContain("StationBoard");
  });

  test("the unit page's HTML names the lift and says it is checking, with no state", async () => {
    await configureMock(unitStubs(unitPageStatus({ code: "BROKEN_CONFIRMED" })));

    const body = await html(`/station/${STATION.id}/unit/42`);

    expect(body).toContain("KJ: Ticket level to platform 2");
    expect(body).toContain("Checking rider reports…");
    expect(body).not.toContain("No current reports");
    expect(body).not.toContain("Broken, confirmed");
    expect(await asked()).not.toContain("UnitBoard");
    expect(body).not.toContain("openstreetmap.org/copyright");
  });

  test("the HTML of a unit from OpenStreetMap carries the credit", async () => {
    const unit = unitPageStatus();
    await configureMock(unitStubs({ ...unit, asset: { ...unit.asset, source: "OSM" } }));

    const body = await html(`/station/${STATION.id}/unit/42`);

    expect(body).toContain('href="https://www.openstreetmap.org/copyright"');
  });

  test("the finder's HTML says it is checking, and lists no unit", async () => {
    await configureMock({ AssetFlag: FLAG_ON });

    const response = await fetch(`${origin}/station`);
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(
      "public, s-maxage=30, stale-while-revalidate=300",
    );
    expect(body).toContain("<title>Find a station | MLPTF</title>");
    expect(body).toContain("Checking rider reports…");
    expect(body).toContain("A lift with no reports may still be broken.");
    expect(body).not.toContain("No current reports");
    expect(unstyled(body)).not.toMatch(/with problems|problems reported/);
    expect(await asked()).toEqual(["AssetFlag"]);
  });

  // Owner decision: while ASSET_FAULTS is off, station pages show nothing about equipment. This
  // HTML is cached for everyone, its transferred answers included.
  const OFF = { AssetFlag: { assetRules: { enabled: false } } };
  const UNKNOWN = { AssetFlag: { __error: "boom" } };

  for (const [label, flag] of [
    ["off", OFF],
    ["unreadable", UNKNOWN],
  ] as const) {
    test(`the station page's HTML has nothing about equipment while the flag is ${label}`, async () => {
      await configureMock(stationStubs([brokenLift()], flag));

      const body = await html(`/station/${STATION.id}`);

      expect(body).toContain("Pasar Seni");
      expect(unstyled(body)).not.toMatch(EQUIPMENT);
      expect(await asked()).toContain("AssetFlag");
      expect(await asked()).not.toContain("StationBoard");
    });

    test(`the unit page's HTML holds nothing of the unit while the flag is ${label}`, async () => {
      await configureMock({ ...unitStubs(unitPageStatus({ code: "BROKEN_CONFIRMED" })), ...flag });

      const body = await html(`/station/${STATION.id}/unit/42`);

      expect(body).not.toContain("KJ:");
      expect(body).not.toContain("Pasar Seni");
      expect(unstyled(body)).not.toMatch(EQUIPMENT);
      expect(body).toContain("<title>MLPTF | Station</title>");
      expect(await asked()).not.toContain("UnitPage");
    });
  }

  for (const [label, flag] of [
    ["off", OFF],
    ["unreadable", UNKNOWN],
  ] as const) {
    test(`the finder's HTML has nothing about equipment while the flag is ${label}`, async () => {
      await configureMock(flag);

      const body = await html("/station");

      expect(unstyled(body)).not.toMatch(EQUIPMENT);
      expect(body).toContain("<title>MLPTF | Station</title>");
      expect(body.includes("This page is not available right now.")).toBe(label === "off");
      expect(await asked()).toEqual(["AssetFlag"]);
    });
  }

  // Cached HTML from before a switch-off hydrates with its transferred "on" while other reads are
  // still out: the re-read must not be answered by that same transferred answer.
  test("HTML from before a switch-off loses the section in the browser", async ({ page }) => {
    await configureMock(stationStubs([brokenLift()]));
    await routeGraphQLToMock(page, async (body) => {
      // Keeps the app unstable while the board answers.
      if (body.includes("query StationReports")) {
        await new Promise((resolve) => setTimeout(resolve, 3_000));
      }
    });
    // Runs before the route above: the flag goes off once the server has rendered.
    let switched: Promise<void> | undefined;
    await page.route("**/graphql/", async (route) => {
      switched ??= configureMock(
        stationStubs([], {
          AssetFlag: { assetRules: { enabled: false } },
          StationBoard: board([brokenLift()], { assetRules: { ...RULES, enabled: false } }),
        }),
      );
      await switched;
      await route.fallback();
    });

    await page.goto(`${origin}/station/${STATION.id}`);

    // The server's read of the flag, then the browser's own.
    await expect
      .poll(async () => (await asked()).filter((name) => name === "AssetFlag").length)
      .toBe(2);
    await expect(page.getByTestId("station-equipment")).toHaveCount(0);
  });

  test("/methodology's HTML lists the backend's own numbers", async () => {
    await configureMock({ AssetRules: { assetRules: { ...SAMPLE_THRESHOLDS, enabled: true } } });

    const body = await html("/methodology");

    expect(body).toContain("Lifts and escalators");
    expect(body).toContain("after reports from 3 riders");
    expect(body).toContain("17 days");
    expect(body).not.toContain("{{");
    expect(body).toContain('href="http://localhost:8000/operation/equipment.csv"');
    expect(body).toContain("Open Database Licence (ODbL) 1.0");
  });

  test("/methodology offers no download while reporting is switched off", async () => {
    await configureMock({ AssetRules: { assetRules: { ...SAMPLE_THRESHOLDS, enabled: false } } });

    const body = await html("/methodology");

    expect(body).toContain("after reports from 3 riders");
    expect(body).not.toContain("equipment.csv");
    expect(body).not.toContain("openstreetmap.org/copyright");
  });
});
