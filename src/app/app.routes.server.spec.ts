import { RenderMode } from "@angular/ssr";
import { describe, expect, it } from "vitest";

import { routes } from "./app.routes";
import { serverRoutes } from "./app.routes.server";

describe("serverRoutes", () => {
  // The shell defers its WebGL map, so the server can send the nav, the layer card and the map
  // skeleton; as a client-only route /tracker would be a blank page until 4 MB of scripts arrive.
  it("server-renders /tracker", () => {
    expect(serverRoutes.find((route) => route.path === "tracker/**")?.renderMode).toBe(
      RenderMode.Server,
    );
  });

  // The finder's server HTML holds no report: server-cache-control.ts caches it like a station.
  it("server-renders the station finder", () => {
    expect(serverRoutes.find((route) => route.path === "station")?.renderMode).toBe(
      RenderMode.Server,
    );
  });

  // A shared or Telegram link to one lift opens here (product spec 7.1): its server HTML carries
  // the unit's name and share tags, and no state (server-cache-control.ts caches it).
  it("server-renders the unit page, a lazy route of its own", () => {
    const path = "station/:id/unit/:assetId";
    expect(serverRoutes.find((route) => route.path === path)?.renderMode).toBe(RenderMode.Server);
    const route = routes.find((candidate) => candidate.path === path);
    expect(route?.loadComponent).toBeTypeOf("function");
    expect(route?.component).toBeUndefined();
  });
});
