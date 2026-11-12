import { E2E_UID, loginAs } from "./helpers/auth";
import {
  configureMock,
  expect,
  recordedCalls,
  routeGraphQLToMock,
  test,
} from "./helpers/mock-graphql";

/**
 * /profile has no page of its own: its guard waits for the Firebase session and redirects to the
 * signed-in user's /profile/:uid, whose owner read is the one that carries the token.
 */

const OWNER_PROFILE = {
  nickname: "Night Spotter",
  spottingsCount: 3,
  mediaCount: 1,
  spottingDataPublic: true,
  spottingTrends: [],
  withMostEntriesMonth: null,
  withMostEntriesDay: null,
  favouriteVehicles: [],
};

const NO_LINKS = {
  publicSocialMediaLinks: { edges: [], pageInfo: { hasNextPage: false, endCursor: null } },
};

/** A history row as the public and own event reads return it, with a vehicle number of its own. */
function historyRow(id: number): Record<string, unknown> {
  return {
    id: String(id),
    spottingDate: "2026-09-18",
    notes: null,
    created: "2026-09-18T08:00:00",
    status: "IN_SERVICE",
    type: "AT_STATION",
    runNumber: null,
    mediaCount: 0,
    vehicle: {
      id: String(id),
      identificationNo: `SCS ${id}`,
      vehicleType: { internalName: "SCS" },
      lines: [{ id: "2", code: "KJL" }],
    },
  };
}

test("USER: /profile redirects to the own profile and reads the owner's data with the token", async ({
  page,
}) => {
  await routeGraphQLToMock(page);
  await configureMock({
    GetUserData: { user: OWNER_PROFILE, myVotesCast: 7 },
    GetMyEvents: { events: [] },
    GetFleetProgress: { user: { favouriteVehicles: [] } },
    PublicSocialMediaLinks: NO_LINKS,
  });
  const token = await loginAs(page);

  await page.goto("/profile");

  await expect(page).toHaveURL(new RegExp(`/profile/${E2E_UID}$`));
  await expect(page.getByText("Night Spotter").first()).toBeVisible();
  // The votes cast arrive with the profile read: there is no read of their own.
  await expect(page.getByText("Votes Cast")).toBeVisible();
  const calls = await recordedCalls();
  const ownerRead = calls.find((c) => c.operationName === "GetUserData");
  expect(ownerRead?.authKey).toBe(token);
  expect(calls.map((c) => c.operationName)).not.toContain("GetMyVotesCast");
});

test("USER: the history and the links are asked for while the profile read is still unanswered", async ({
  page,
}) => {
  // The profile answer is held until both lists have been requested. A page that waited for the
  // profile before mounting them would never ask, and the hold would time out.
  const called = async () => (await recordedCalls()).map((call) => call.operationName);
  await routeGraphQLToMock(page, async (body) => {
    if (body.includes("query GetUserData")) {
      await expect.poll(called).toContain("GetMyEvents");
      await expect.poll(called).toContain("PublicSocialMediaLinks");
    }
  });
  await configureMock({
    GetUserData: { user: OWNER_PROFILE, myVotesCast: 7 },
    GetMyEvents: { events: [historyRow(1)] },
    GetFleetProgress: { user: { favouriteVehicles: [] } },
    PublicSocialMediaLinks: NO_LINKS,
  });
  await loginAs(page);

  await page.goto(`/profile/${E2E_UID}`);

  await expect(page.getByText("Night Spotter").first()).toBeVisible();
  await expect(page.getByTestId("history-vehicle-link")).toHaveCount(1);
});

test("VISITOR: a shared history is read 30 rows at a time", async ({ page }) => {
  await routeGraphQLToMock(page);
  const firstPage = Array.from({ length: 30 }, (_, index) => historyRow(index + 1));
  const stubs = {
    GetPublicUser: { publicUser: OWNER_PROFILE },
    GetPublicSpottings: { publicUser: { spottings: firstPage } },
  };
  await configureMock(stubs);

  await page.goto("/profile/someone-else");

  await expect(page.getByTestId("history-vehicle-link")).toHaveCount(30);
  const loadMore = page.getByRole("button", { name: "Load more" });
  await expect(loadMore).toBeVisible();

  await configureMock({
    ...stubs,
    GetPublicSpottings: {
      publicUser: { spottings: [31, 32, 33, 34, 35].map((id) => historyRow(id)) },
    },
  });
  await loadMore.click();

  await expect(page.getByTestId("history-vehicle-link")).toHaveCount(35);
  await expect(loadMore).toBeHidden();
  const pages = (await recordedCalls()).filter((c) => c.operationName === "GetPublicSpottings");
  expect(pages.map((c) => c.variables)).toEqual([
    { id: "someone-else", limit: 30, offset: 0 },
    { id: "someone-else", limit: 30, offset: 30 },
  ]);
});

test("VISITOR: a private history is not asked for at all", async ({ page }) => {
  await routeGraphQLToMock(page);
  await configureMock({
    GetPublicUser: { publicUser: { ...OWNER_PROFILE, spottingDataPublic: false } },
  });

  await page.goto("/profile/someone-else");

  await expect(page.getByText("Private Spotting History")).toBeVisible();
  expect((await recordedCalls()).map((c) => c.operationName)).not.toContain("GetPublicSpottings");
});
