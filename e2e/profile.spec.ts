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
