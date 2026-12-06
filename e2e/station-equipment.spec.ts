/**
 * A station's lifts and escalators as a rider uses them (product spec 7 and 12, build notes 13):
 * report, vote, undo, add a unit, sign in then send, a send that fails, the banner, the board not
 * yet answering, and the feature switched off. The mock GraphQL server records every write, so each
 * test reads what the page actually sent.
 */
import type { Page, Route } from "@playwright/test";

import { loginAs, signInNow } from "./helpers/auth";
import { expectNoNewAxeViolations } from "./helpers/axe";
import {
  configureMock,
  expect,
  graphqlError,
  recordedCalls,
  routeGraphQLToMock,
  test,
} from "./helpers/mock-graphql";
import {
  board,
  brokenLift,
  klAgo,
  KJ_LIFT,
  openStation,
  openTimeline,
  quietLift,
  reportedLift,
  result,
  row,
  RULES,
  stationStubs,
  STREET_LIFT,
  unitPageStatus,
  unitStatus,
  unitStubs,
} from "./helpers/station";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const clientKey = expect.stringMatching(UUID);

const quietKjLift = () => unitStatus({ asset: KJ_LIFT });

/** The lift of {@link brokenLift} after the signed-in rider's **Still broken** counted. */
const votedLift = () => {
  const mine = { id: "v:1", kind: "BROKEN" as const, at: klAgo(0) };
  const [issue] = brokenLift().openIssues;
  return brokenLift({
    openIssues: [
      { ...issue, riderCount: 5, stillBrokenCount: 5, mySide: "BROKEN", myLastEntry: mine },
    ],
    myLastEntry: mine,
    viewerCanSayBroken: false,
  });
};

/** Every write the mock received, oldest first. */
async function writes() {
  return (await recordedCalls()).filter((call) =>
    /^(Report|Retract)Asset/.test(call.operationName),
  );
}

/**
 * Loses the connection for one mutation: the page's request never reaches the server. `tried` holds
 * the variables of each attempt; `restore` brings the connection back.
 */
async function loseConnection(page: Page, mutation: string) {
  const tried: Array<{ input: Record<string, unknown> }> = [];
  const handler = (route: Route) => {
    const body = route.request().postDataJSON() as {
      query: string;
      variables: { input: Record<string, unknown> };
    };
    if (!body.query.includes(`mutation ${mutation}`)) return route.fallback();
    tried.push(body.variables);
    return route.abort("internetdisconnected");
  };
  await page.route("**/graphql/", handler);
  return { tried, restore: () => page.unroute("**/graphql/", handler) };
}

test.beforeEach(async ({ page }) => {
  await routeGraphQLToMock(page);
});

test.describe("a signed-in rider", () => {
  let token: string;
  test.beforeEach(async ({ page }) => {
    token = await loginAs(page);
  });

  test("reports a listed lift in two taps", async ({ page }) => {
    await configureMock(
      stationStubs([quietKjLift()], { ReportAssetProblem: { reportAssetProblem: result() } }),
    );
    await openStation(page);

    await row(page, "42").getByTestId("report-broken").click(); // tap 1
    await expect(page.getByTestId("fault-sheet-title")).toHaveText(
      "Report this lift as not working",
    );
    await expect(page.getByTestId("sheet-send")).toHaveText("Send: not working");
    await page.getByTestId("sheet-send").click(); // tap 2

    await expect(page.getByTestId("sheet-sent-text")).toHaveText(
      "Sent. Your report is on the Pasar Seni page.",
    );
    await expect(page.getByTestId("sheet-sent")).toContainText(
      "This site does not send your report to the operator.",
    );
    await expect(page.getByTestId("sheet-undo")).toBeVisible();
    expect(await writes()).toEqual([
      {
        operationName: "ReportAssetProblem",
        variables: { input: { assetId: "42", clientKey } },
        authKey: token,
      },
    ]);
    await page.getByTestId("sheet-done").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("votes 'Still broken' in one tap, sees it as their vote, and undoes it", async ({
    page,
  }) => {
    await configureMock(stationStubs([brokenLift()]));
    await openStation(page);
    const lift = row(page, "42");
    const vote = lift.getByTestId("vote-broken");
    await expect(vote).toHaveText("Still broken · 4");
    // The live region is there, empty, before anything is said, so the answer is announced.
    const said = lift.getByTestId("unit-status-line");
    await expect(said).toHaveRole("status");
    await expect(said).toHaveText("");

    // From here the server holds the vote.
    await configureMock(
      stationStubs([votedLift()], {
        ReportAssetProblem: {
          reportAssetProblem: result({ joinedExisting: true, entryId: "v:1" }),
        },
      }),
    );
    await vote.click();

    await expect(lift.getByTestId("unit-status-line")).toHaveText("Sent. Your report is counted.");
    await expect(vote).toHaveText("Still broken · 5");
    await expect(vote).toHaveAttribute("aria-pressed", "true");
    await expect(vote).toHaveAccessibleName(/^Still broken, 5 riders, your vote, lift /);
    await expect(lift.getByTestId("your-vote")).toContainText("Your vote, ");
    // The line under the button is read out with it, and Undo says what it undoes.
    await expect(vote).toHaveAccessibleDescription(/Your vote, /);
    await expect(lift.getByTestId("undo")).toHaveAccessibleName(/^Undo your report on lift /);
    expect(await writes()).toEqual([
      {
        operationName: "ReportAssetProblem",
        variables: { input: { assetId: "42", issueId: "i1", clientKey } },
        authKey: token,
      },
    ]);

    await configureMock(
      stationStubs([brokenLift()], {
        RetractAssetEntry: { retractAssetEntry: result({ outcome: null, entryId: null }) },
      }),
    );
    await lift.getByTestId("undo").click();

    await expect(lift.getByTestId("unit-status-line")).toHaveText(
      "Undone. Your report was removed.",
    );
    await expect(vote).toHaveText("Still broken · 4");
    await expect(lift.getByTestId("undo")).toHaveCount(0);
    expect((await writes()).at(-1)).toEqual({
      operationName: "RetractAssetEntry",
      variables: { entryId: "v:1" },
      authKey: token,
    });
  });

  test("is asked before 'It works now', can go back, and sends only on 'Yes'", async ({ page }) => {
    await configureMock(
      stationStubs([brokenLift()], {
        ReportAssetWorking: { reportAssetWorking: result({ entryId: "v:2" }) },
      }),
    );
    await openStation(page);
    const lift = row(page, "42");
    const works = lift.getByTestId("vote-works");

    await works.click();
    const question = lift.getByTestId("works-question");
    await expect(question).toHaveText("Did you just use this lift, or see it working?");
    await expect(question).toBeFocused();
    await lift.getByTestId("works-no").click();
    await expect(works).toBeFocused();
    expect(await writes()).toEqual([]);

    await works.click();
    await lift.getByTestId("works-yes").click();

    await expect(lift.getByTestId("unit-status-line")).toHaveText("Sent. Thank you.");
    expect(await writes()).toEqual([
      {
        operationName: "ReportAssetWorking",
        variables: { input: { assetId: "42", issueId: "i1", clientKey } },
        authKey: token,
      },
    ]);
  });

  test("keeps a failed send until Retry or Discard, and never resends by itself", async ({
    page,
  }) => {
    await configureMock(
      stationStubs([brokenLift()], {
        ReportAssetProblem: { reportAssetProblem: result({ joinedExisting: true }) },
      }),
    );
    await openStation(page);
    const lift = row(page, "42");
    const line = await loseConnection(page, "ReportAssetProblem");
    const notSent = "Not sent: 'Broken' for lift KJ: Ticket level to platform 2.";

    await lift.getByTestId("vote-broken").click();
    await expect(lift.getByTestId("unit-status-line")).toHaveText(notSent);
    await expect(lift.getByTestId("retry")).toBeVisible();
    await expect(lift.getByTestId("discard")).toBeVisible();
    // Both say which send they act on.
    await expect(lift.getByTestId("retry")).toHaveAccessibleName(/^Retry: 'Broken' for lift /);
    await expect(lift.getByTestId("discard")).toHaveAccessibleName(/^Discard: 'Broken' for lift /);

    // Kept on the phone: still there after a reload, and nothing goes again without a tap, not
    // even to try (the connection is still down).
    await page.reload();
    await expect(lift.getByTestId("unit-status-line")).toHaveText(notSent);
    await page.waitForTimeout(2000);
    expect(line.tried).toHaveLength(1);
    await line.restore();
    expect(await writes()).toEqual([]);

    // Retry sends the same tap, with its key, so a send that did land is not doubled.
    await lift.getByTestId("retry").click();
    await expect(lift.getByTestId("unit-status-line")).toHaveText("Sent. Your report is counted.");
    expect((await writes()).map((call) => call.variables)).toEqual([line.tried[0]]);

    // Discard drops it for good.
    const again = await loseConnection(page, "ReportAssetProblem");
    await lift.getByTestId("vote-broken").click();
    await lift.getByTestId("discard").click();
    await expect(lift.getByTestId("retry")).toHaveCount(0);
    await again.restore();
    await page.reload();
    await expect(lift.getByTestId("vote-broken")).toBeVisible();
    await expect(lift.getByTestId("retry")).toHaveCount(0);
    expect(await writes()).toHaveLength(1);
  });

  test("is asked again before a failed 'It works now' goes", async ({ page }) => {
    await configureMock(
      stationStubs([brokenLift()], {
        ReportAssetWorking: { reportAssetWorking: result({ entryId: "v:3" }) },
      }),
    );
    await openStation(page);
    const lift = row(page, "42");
    const line = await loseConnection(page, "ReportAssetWorking");
    await lift.getByTestId("vote-works").click();
    await lift.getByTestId("works-yes").click();
    await expect(lift.getByTestId("retry")).toBeVisible();
    await line.restore();

    await lift.getByTestId("retry").click();
    await expect(lift.getByTestId("works-question")).toBeFocused();
    expect(await writes()).toEqual([]);
    await lift.getByTestId("works-yes").click();

    await expect(lift.getByTestId("unit-status-line")).toHaveText("Sent. Thank you.");
    expect((await writes()).map((call) => call.variables)).toEqual([line.tried[0]]);
  });

  test("adds a lift at a station with none listed, without typing", async ({ page }) => {
    await configureMock(
      stationStubs([], {
        SimilarUnits: { similarAssets: [] },
        ReportAssetProblem: {
          reportAssetProblem: result({ assetId: "99", entryId: "r:9" }),
        },
      }),
    );
    await openStation(page);
    await expect(page.getByTestId("equipment-none")).toContainText(
      "We have not listed this station's lifts and escalators yet",
    );

    await page.getByTestId("report-broken-one").click();
    const sheet = page.getByTestId("fault-sheet");
    await sheet.getByRole("radio", { name: "Lift", exact: true }).check();
    await sheet.getByRole("checkbox", { name: "Street", exact: true }).check();
    await sheet.getByRole("checkbox", { name: "Platform", exact: true }).check();
    await sheet.getByTestId("add-send").click();

    await expect(page.getByTestId("sheet-sent-text")).toHaveText(
      "Sent. Your report is on the Pasar Seni page. A moderator will check the new entry.",
    );
    expect((await writes()).map((call) => call.variables)).toEqual([
      {
        input: {
          newUnit: { stationId: "7", kind: "LIFT", levels: ["STREET", "PLATFORM"] },
          clientKey,
        },
      },
    ]);
  });

  /** Adds a lift from the street to the ticket level, which the station may already list. */
  async function addStreetLift(page: Page): Promise<void> {
    await configureMock(
      stationStubs([quietLift()], {
        SimilarUnits: { similarAssets: [quietLift()] },
        ReportAssetProblem: { reportAssetProblem: result({ assetId: "99" }) },
      }),
    );
    await openStation(page);
    await page.getByTestId("report-problem").click();
    await page.getByTestId("sheet-not-listed").click();
    const sheet = page.getByTestId("fault-sheet");
    await sheet.getByRole("radio", { name: "Lift", exact: true }).check();
    await sheet.getByRole("checkbox", { name: "Street", exact: true }).check();
    await sheet.getByRole("checkbox", { name: "Ticket level", exact: true }).check();
    await sheet.getByTestId("add-send").click();
    await expect(page.getByTestId("fault-sheet-title")).toHaveText("Is it this one?");
    await expect(page.getByTestId("fault-sheet-title")).toBeFocused();
    await expect(page.getByTestId("sheet-similar-unit")).toContainText(
      STREET_LIFT.shortDescription,
    );
    expect(await writes()).toEqual([]);
  }

  test("is asked 'Is it this one?' and can send theirs as a different unit", async ({ page }) => {
    await addStreetLift(page);

    await page.getByTestId("sheet-similar-no").click();

    await expect(page.getByTestId("sheet-sent")).toBeVisible();
    expect((await writes()).map((call) => call.variables)).toEqual([
      {
        input: {
          newUnit: {
            stationId: "7",
            kind: "LIFT",
            levels: ["STREET", "CONCOURSE"],
            isDifferentUnit: true,
          },
          clientKey,
        },
      },
    ]);
  });

  test("answers 'Yes, this one' and reports the listed unit instead", async ({ page }) => {
    await addStreetLift(page);

    await page.getByTestId("sheet-similar-yes").click();
    await expect(page.getByTestId("fault-sheet-title")).toHaveText(
      "Report this lift as not working",
    );
    await page.getByTestId("sheet-send").click();

    await expect(page.getByTestId("sheet-sent")).toBeVisible();
    expect((await writes()).map((call) => call.variables)).toEqual([
      { input: { assetId: STREET_LIFT.id, clientKey } },
    ]);
  });
});

test.describe("a rider whose sign-in cannot finish", () => {
  // No session: the sign-in popup cannot reach Google, as inside an in-app browser.

  test("keeps the tap: Try again, a link to open elsewhere, then sign in and send", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await configureMock(
      stationStubs([brokenLift()], {
        ReportAssetProblem: { reportAssetProblem: result({ joinedExisting: true }) },
      }),
    );
    await openStation(page);
    const lift = row(page, "42");
    const status = lift.getByTestId("unit-status-line");
    await expect(lift.getByTestId("signed-out-hint")).toHaveText(
      "Sign in with Google to vote. Other riders never see your name.",
    );

    await lift.getByTestId("vote-broken").click();

    await expect(status).toHaveText("Not sent: you are not signed in.");
    await expect(lift.getByTestId("try-again")).toBeVisible();
    await expect(lift).toContainText(
      "Inside Telegram or WhatsApp? Copy the link and open it in your browser.",
    );
    expect(await writes()).toEqual([]);

    // Some in-app browsers refuse the clipboard too.
    await page.evaluate(() => {
      navigator.clipboard.writeText = () => Promise.reject(new Error("refused"));
    });
    await lift.getByTestId("copy-link").click();
    await expect(status).toHaveText(
      "Not sent: you are not signed in. Couldn't copy the link. Copy it from the address bar.",
    );
    await page.evaluate(() => {
      delete (navigator.clipboard as { writeText?: unknown }).writeText;
    });
    await lift.getByTestId("copy-link").click();
    await expect(status).toHaveText(
      "Not sent: you are not signed in. Link copied. Open it in your browser.",
    );
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());

    const token = await signInNow(page);
    await expect(lift.getByTestId("signed-out-hint")).toHaveCount(0);
    await lift.getByTestId("try-again").click();

    await expect(status).toHaveText("Sent. Your report is counted.");
    expect(await writes()).toEqual([
      {
        operationName: "ReportAssetProblem",
        variables: { input: { assetId: "42", issueId: "i1", clientKey } },
        authKey: token,
      },
    ]);
  });

  test("is told so by the report sheet as well", async ({ page }) => {
    await configureMock(stationStubs([quietKjLift()]));
    await openStation(page);

    await row(page, "42").getByTestId("report-broken").click();
    await expect(page.getByTestId("sheet-send")).toHaveText("Sign in and send");
    await page.getByTestId("sheet-send").click();

    const sheet = page.getByTestId("fault-sheet");
    await expect(sheet.getByTestId("unit-status-line")).toHaveText(
      "Not sent: you are not signed in.",
    );
    await expect(sheet.getByTestId("try-again")).toBeVisible();
    await expect(sheet.getByTestId("copy-link")).toBeVisible();
    expect(await writes()).toEqual([]);
  });
});

test.describe("what a rider reads", () => {
  test("the banner names the lift that is out and the one that may not work, and whom to ask", async ({
    page,
  }) => {
    await configureMock(stationStubs([brokenLift(), reportedLift()]));
    await openStation(page);

    const banner = page.getByTestId("lift-banner");
    await expect(banner).toHaveAttribute("data-tone", "out");
    await expect(banner.getByTestId("lift-banner-text")).toHaveText(
      "Lift out of service: KJ: Ticket level to platform 2. " +
        "May also not be working: Street to ticket level. You may need to use stairs.",
    );
    await expect(banner).toContainText(
      "Ask Rapid KL before you travel. At the station now? Ask staff for help.",
    );
    await expect(banner.getByTestId("operator-call")).toHaveAttribute("href", "tel:+60378852585");
  });

  test("while the reports are on their way it says so, and never 'No current reports'", async ({
    page,
  }) => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await routeGraphQLToMock(page, async (body) => {
      if (body.includes("query StationBoard")) await held;
    });
    await configureMock(stationStubs([quietLift()]));

    await page.goto("/station/7");
    await expect(page.getByTestId("equipment-checking")).toHaveText("Checking rider reports…");
    await expect(page.getByText("No current reports")).toHaveCount(0);

    release();
    await expect(row(page, STREET_LIFT.id)).toContainText("No current reports");
  });

  test("a unit from OpenStreetMap is credited under the list and in the report sheet", async ({
    page,
  }) => {
    const mapped = quietLift({
      asset: { ...STREET_LIFT, source: "OSM" as const, isVerified: false },
    });
    await configureMock(stationStubs([brokenLift(), mapped]));
    await openStation(page);

    const credit = page.getByTestId("station-equipment").getByTestId("osm-credit");
    await expect(credit).toHaveText("© OpenStreetMap contributors (opens in new tab)");
    await expect(credit).toHaveAttribute("href", "https://www.openstreetmap.org/copyright");

    await page.getByTestId("report-problem").click();
    await expect(page.getByRole("dialog").getByTestId("osm-credit")).toBeVisible();
    await expectNoNewAxeViolations(page, "report sheet with the OpenStreetMap credit", ["region"]);
  });

  test("with no unit from OpenStreetMap there is no credit", async ({ page }) => {
    await configureMock(stationStubs([brokenLift(), quietLift()]));
    await openStation(page);

    await expect(row(page, STREET_LIFT.id)).toBeVisible();
    await expect(page.getByTestId("osm-credit")).toHaveCount(0);
  });

  test("a board that cannot be read says so, claims no state, and keeps the trapped help", async ({
    page,
  }) => {
    await configureMock(stationStubs([], { StationBoard: graphqlError("boom") }));

    await page.goto("/station/7");

    await expect(page.getByText("Couldn't load reports.")).toBeVisible();
    await expect(page.getByTestId("trapped-toggle")).toBeVisible();
    await expect(page.getByText("No current reports")).toHaveCount(0);
  });
});

// Owner decision: while ASSET_FAULTS is off, station pages show nothing about equipment, to anyone.
test.describe("with ASSET_FAULTS off", () => {
  const off = { AssetFlag: { assetRules: { enabled: false } } };
  const equipment = [
    "station-equipment",
    "lift-banner",
    "operator-contact",
    "trapped-toggle",
    "report-bar",
    "equipment-paused",
  ];
  const asked = async () => (await recordedCalls()).map((call) => call.operationName);

  test("the station page shows nothing about equipment, signed in too", async ({ page }) => {
    await loginAs(page);
    await configureMock(stationStubs([brokenLift()], off));

    await page.goto("/station/7");

    await expect(page.getByTestId("station-history")).toBeVisible();
    for (const testId of equipment) await expect(page.getByTestId(testId), testId).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText(/lift|escalator|trapped/i);
    expect(await asked()).not.toContain("StationBoard");
  });

  test("the unit page says only that it is not available, with the way back", async ({ page }) => {
    await loginAs(page);
    await configureMock({
      ...stationStubs([]),
      ...unitStubs(unitPageStatus({ code: "BROKEN_CONFIRMED" })),
      ...off,
    });

    await page.goto("/station/7/unit/42");

    await expect(page.getByTestId("unit-off")).toHaveText("This page is not available right now.");
    await expect(page.getByTestId("unit-page")).toHaveText(
      /^\s*Back to the station\s*This page is not available right now\.\s*$/,
    );
    await expect(page).toHaveTitle("MLPTF | Station");
    expect(await asked()).not.toContain("UnitPage");
    expect(await asked()).not.toContain("UnitBoard");

    await page.getByTestId("unit-back").click();
    await expect(page.getByTestId("station-name")).toHaveText("Pasar Seni");
    await expect(page.getByTestId("station-equipment")).toHaveCount(0);
  });

  // Cached HTML, or a flag switched off while the page is open.
  test("the section goes once the board says reporting is off", async ({ page }) => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await routeGraphQLToMock(page, async (body) => {
      if (body.includes("query StationBoard")) await held;
    });
    const stubs = stationStubs([brokenLift()], {
      StationBoard: board([brokenLift()], { assetRules: { ...RULES, enabled: false } }),
    });
    await configureMock(stubs);
    await page.goto("/station/7");
    await expect(page.getByTestId("equipment-checking")).toBeVisible();

    await configureMock({ ...stubs, ...off });
    release();

    await expect(page.getByTestId("station-equipment")).toHaveCount(0);
    await expect(page.getByTestId("station-history")).toBeVisible();
  });
});

test("a flag that cannot be read shows the section, with its own states", async ({ page }) => {
  await configureMock(stationStubs([quietLift()], { AssetFlag: graphqlError("boom") }));

  await page.goto("/station/7");

  await expect(row(page, STREET_LIFT.id)).toContainText("No current reports");
  await expect(page.getByTestId("trapped-toggle").first()).toBeVisible();
});

// A weak signal can leave a request neither answered nor failed.
test("a flag read that stalls is given up, and the section shows", async ({ page }) => {
  await routeGraphQLToMock(page, async (body) => {
    if (body.includes("query AssetFlag")) await new Promise(() => {});
  });
  await configureMock(stationStubs([quietLift()]));

  await page.goto("/station/7");

  await expect(page.getByTestId("station-name")).toHaveText("Pasar Seni");
  await expect(page.getByTestId("trapped-toggle")).toHaveCount(0);
  await expect(page.getByTestId("trapped-toggle").first()).toBeVisible({ timeout: 15_000 });
});
