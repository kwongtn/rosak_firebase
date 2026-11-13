import { RenderMode } from "@angular/ssr";
import { describe, expect, it } from "vitest";

import { serverRoutes } from "./app.routes.server";

describe("serverRoutes", () => {
  // The shell defers its WebGL map, so the server can send the nav, the layer card and the map
  // skeleton; as a client-only route /tracker would be a blank page until 4 MB of scripts arrive.
  it("server-renders /tracker", () => {
    expect(serverRoutes.find((route) => route.path === "tracker/**")?.renderMode).toBe(
      RenderMode.Server,
    );
  });
});
