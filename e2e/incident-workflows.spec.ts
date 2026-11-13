import { loginAs } from "./helpers/auth";
import {
  configureMock,
  expect,
  recordedCalls,
  routeGraphQLToMock,
  test,
} from "./helpers/mock-graphql";

/**
 * End-to-end journeys over the real Angular app, served as a static CSR build.
 * Each test configures its stubs on the local mock GraphQL server
 * (e2e/mock-graphql.server.mjs) and reads back the recorded calls over HTTP;
 * `routeGraphQLToMock` bridges the build's dev-backend GraphQL URL to that mock
 * (see e2e/helpers/mock-graphql.ts). Firebase Auth is seeded through
 * IndexedDB (helpers/auth.ts) so guarded console routes render.
 */

const INCIDENT = {
  id: "101",
  startDatetime: "2026-08-01T08:00:00Z",
  endDatetime: null,
  severity: "MAJOR",
  title: "LRT line down at KL Sentral",
  brief: "Service suspended between KL Sentral and Pasar Seni.",
  details: "",
  hasDetails: false,
  impactFactor: 0,
  longTerm: false,
  inaccurate: false,
  lastUpdated: "2026-08-01T08:05:00Z",
  lines: [{ id: "1", code: "KJL", displayName: "Kelana Jaya Line" }],
  vehicles: [],
  stations: [],
  chronologies: [
    {
      order: 0,
      indicator: "RED",
      datetime: "2026-08-01T08:00:00Z",
      content: "Signal failure reported.",
      sourceUrl: null,
    },
  ],
  voteScore: 3,
  voteBreakdown: { upvotes: 5, downvotes: 2 },
  userVote: 0,
  medias: [],
};

/** The incident forms' pickers (and the console's edit panel) read this; empty is enough here. */
const REFERENCE_DATA = { lines: [], stations: [], calendarIncidentCategories: [] };

test.beforeEach(async ({ page }) => {
  await routeGraphQLToMock(page);
});

test.describe("incident workflows", () => {
  test("USER: submit an incident from the report sheet", async ({ page }) => {
    await configureMock({
      // The page reads the month (lean) and its cards (full) with two documents.
      InsidenMonthIncidents: { calendarIncidents: [INCIDENT] },
      CalendarIncidents: { calendarIncidents: [INCIDENT] },
      InsidenReferenceData: REFERENCE_DATA,
      CreateCalendarIncident: { createCalendarIncident: { ok: true, id: 555 } },
      SubmitCalendarIncident: { submitCalendarIncident: { ok: true } },
    });

    await loginAs(page);
    await page.goto("/insiden");

    await expect(page.getByRole("heading", { name: "Insiden" })).toBeVisible();
    await expect(page.getByText(INCIDENT.title)).toBeVisible();

    await page.getByTestId("new-incident").click();
    await expect(page.getByRole("heading", { name: "Report an Incident" })).toBeVisible();

    await page.getByPlaceholder(/KL Sentral/).fill("Flooded platform at TBS");
    await page.getByPlaceholder(/One or two sentences/).fill("Water above ankle level.");
    await page.locator("select").first().selectOption("MAJOR");
    await page.locator('input[type="datetime-local"]').first().fill("2026-08-22T09:30");

    await page.getByRole("button", { name: "Submit", exact: true }).click();

    await expect(page.getByText("Incident submitted")).toBeVisible();
    await expect
      .poll(async () => (await recordedCalls()).map((c) => c.operationName))
      .toContain("CreateCalendarIncident");
    await expect
      .poll(async () => (await recordedCalls()).map((c) => c.operationName))
      .toContain("SubmitCalendarIncident");

    const calls = await recordedCalls();
    const submitCall = calls.find((c) => c.operationName === "SubmitCalendarIncident");
    expect(submitCall?.variables).toEqual({ calendarIncidentId: "555" });
  });

  test("USER: upvote an incident from its card", async ({ page }) => {
    await configureMock({
      // The page reads the month (lean) and its cards (full) with two documents.
      InsidenMonthIncidents: { calendarIncidents: [INCIDENT] },
      CalendarIncidents: { calendarIncidents: [INCIDENT] },
      Upvote: { upvote: { ok: true } },
    });

    await loginAs(page);
    await page.goto("/insiden");

    const card = page.locator("app-incident-card").filter({ hasText: INCIDENT.title });
    await expect(card.getByLabel("Vote on this incident")).toBeVisible();
    await expect(card.getByText("+3")).toBeVisible();

    await card.getByLabel("Upvote").click();
    await expect(card.getByText("+4")).toBeVisible();
    await expect
      .poll(async () => (await recordedCalls()).map((c) => c.operationName))
      .toContain("Upvote");
  });

  test("ADMIN: approve a pending incident from the console queue", async ({ page }) => {
    await configureMock({
      PendingIncidents: {
        pendingCalendarIncidents: [
          {
            ...INCIDENT,
            id: "900",
            title: "Monorail door fault",
            created: "2026-08-20T02:00:00Z",
          },
        ],
      },
      ApproveIncident: { approveCalendarIncident: { ok: true } },
      ConsoleCategories: { calendarIncidentCategories: [] },
      InsidenReferenceData: REFERENCE_DATA,
    });

    await loginAs(page, { admin: true });
    await page.goto("/console/insiden/pending");

    const row = page.locator("tr").filter({ hasText: "Monorail door fault" });
    await expect(row).toBeVisible();

    await row.getByRole("button", { name: "Approve" }).click();
    await expect(page.getByText('"Monorail door fault" is now live.')).toBeVisible();
    await expect
      .poll(async () => (await recordedCalls()).map((c) => c.operationName))
      .toContain("ApproveIncident");
  });

  test("ADMIN: reject a pending incident with a reason from the console queue", async ({
    page,
  }) => {
    await configureMock({
      PendingIncidents: {
        pendingCalendarIncidents: [
          {
            ...INCIDENT,
            id: "901",
            title: "Duplicate platform report",
            created: "2026-08-20T03:00:00Z",
          },
        ],
      },
      RejectIncident: { rejectCalendarIncident: { ok: true } },
      ConsoleCategories: { calendarIncidentCategories: [] },
      InsidenReferenceData: REFERENCE_DATA,
    });

    const token = await loginAs(page, { admin: true });
    await page.goto("/console/insiden/pending");

    const row = page.locator("tr").filter({ hasText: "Duplicate platform report" });
    await row.getByRole("button", { name: "Reject" }).click();

    // The reason is required: Submit stays off until the admin has typed one.
    const confirm = page.getByRole("button", { name: "Reject incident" });
    await expect(confirm).toBeDisabled();
    await page.getByLabel(/Rejection reason/).fill("Duplicate of an existing incident");
    await confirm.click();

    await expect(page.getByText("Incident rejected")).toBeVisible();
    await expect(row).toHaveCount(0);
    const rejectCall = (await recordedCalls()).find((c) => c.operationName === "RejectIncident");
    expect(rejectCall?.variables).toEqual({
      incidentId: "901",
      reason: "Duplicate of an existing incident",
    });
    expect(rejectCall?.authKey).toBe(token);
  });

  test("ADMIN: a console session reads the reference data once, and only after a row opens", async ({
    page,
  }) => {
    await configureMock({
      PendingIncidents: {
        pendingCalendarIncidents: [
          { ...INCIDENT, id: "902", title: "Escalator fault", categories: [] },
          { ...INCIDENT, id: "903", title: "Gate jam", categories: [] },
        ],
      },
      ConsoleSocialMediaLinks: { socialMediaLinks: [] },
      InsidenReferenceData: REFERENCE_DATA,
    });
    const referenceReads = async () =>
      (await recordedCalls()).filter((call) => call.operationName === "InsidenReferenceData")
        .length;

    await loginAs(page, { admin: true });
    await page.goto("/console/insiden/pending");

    const escalator = page.locator("tr").filter({ hasText: "Escalator fault" });
    await expect(escalator).toBeVisible();
    // Only the queue is on screen: nothing needs the lines, vehicles and stations yet.
    await page.waitForLoadState("networkidle");
    expect(await referenceReads()).toBe(0);

    await escalator.getByText("Escalator fault").click();
    await expect.poll(referenceReads).toBe(1);

    // Another console page and another row find the read answered: no second request. Escape
    // closes the sheet, whose backdrop would otherwise cover the console nav.
    await page.keyboard.press("Escape");
    const consoleNav = page.getByRole("navigation", { name: "Console sections" });
    await consoleNav.getByRole("link", { name: "Social Media Links" }).click();
    await expect(page).toHaveURL(/\/console\/links$/);
    await expect
      .poll(async () => (await recordedCalls()).map((c) => c.operationName))
      .toContain("ConsoleSocialMediaLinks");
    await consoleNav.getByRole("link", { name: "Incident Approval" }).click();
    await page.locator("tr").filter({ hasText: "Gate jam" }).getByText("Gate jam").click();
    await page.waitForLoadState("networkidle");
    expect(await referenceReads()).toBe(1);
  });

  test("ADMIN: mark a social media link completed from the triage page", async ({ page }) => {
    await configureMock({
      ConsoleSocialMediaLinks: {
        socialMediaLinks: [
          {
            id: "77",
            url: "https://x.com/prasarana/status/123",
            title: "Service alert",
            created: "2026-08-21T10:00:00Z",
            completed: false,
            completedAt: null,
            user: { nickname: "e2e", shortId: "e2e1" },
            categories: [],
          },
        ],
      },
      MarkLinkCompleted: { markSocialMediaLinkCompleted: { ok: true } },
      ConsoleCategories: { calendarIncidentCategories: [] },
      InsidenReferenceData: REFERENCE_DATA,
    });

    await loginAs(page, { admin: true });
    await page.goto("/console/links");

    const row = page.locator("tr").filter({ hasText: "prasarana" });
    await expect(row).toBeVisible();

    await row.getByRole("button", { name: "Mark completed" }).click();
    await expect(page.getByText("Link marked completed")).toBeVisible();
    await expect
      .poll(async () => (await recordedCalls()).map((c) => c.operationName))
      .toContain("MarkLinkCompleted");
  });
});
