import { describe, expect, it } from "vitest";
import { NAV_LINKS } from "../nav-config";
import {
  avatarButtonClassFor,
  avatarCueFor,
  avatarLabelText,
  moduleLabelFor,
  newVersionButtonClassFor,
  routeSegmentOf,
  welcomeLabelText,
} from "./app-nav.util";

describe("moduleLabelFor", () => {
  it("names each module link from its segment", () => {
    expect(moduleLabelFor("")).toBe("Home");
    expect(moduleLabelFor("spotting")).toBe("TranSPOT");
    expect(moduleLabelFor("tracker")).toBe("Tracker");
    expect(moduleLabelFor("gallery")).toBe("Gallery");
    expect(moduleLabelFor("insiden")).toBe("Insiden");
    expect(moduleLabelFor("about")).toBe("About");
  });

  it("names the two non-nav routes that still have a label", () => {
    expect(moduleLabelFor("profile")).toBe("Profile");
    expect(moduleLabelFor("console")).toBe("Console");
  });

  it("falls back to Menu for an unknown segment", () => {
    expect(moduleLabelFor("nonexistent")).toBe("Menu");
  });

  it("keeps every NAV_LINKS path represented", () => {
    for (const link of NAV_LINKS) {
      expect(moduleLabelFor(link.path.slice(1))).toBe(link.label);
    }
  });
});

describe("routeSegmentOf", () => {
  it("reads the first path segment with query and fragment stripped", () => {
    expect(routeSegmentOf("/")).toBe("");
    expect(routeSegmentOf("/tracker")).toBe("tracker");
    expect(routeSegmentOf("/spotting?line=3")).toBe("spotting");
    expect(routeSegmentOf("/gallery#top")).toBe("gallery");
  });

  it("keeps Home labelled Home when the URL carries a query", () => {
    expect(moduleLabelFor(routeSegmentOf("/?view=pro"))).toBe("Home");
    expect(moduleLabelFor(routeSegmentOf("/?view=pro&line=3"))).toBe("Home");
  });
});

describe("class helpers", () => {
  it("newVersionButtonClassFor picks the expanded vs square width", () => {
    expect(newVersionButtonClassFor(true)).toBe("w-44 px-3");
    expect(newVersionButtonClassFor(false)).toBe("w-8 px-0 justify-center");
  });

  it("avatarButtonClassFor is empty unless expanded", () => {
    expect(avatarButtonClassFor(false)).toBe("");
    expect(avatarButtonClassFor(true)).toBe("border-primary text-primary");
  });
});

describe("avatar labels", () => {
  it("welcomeLabelText wraps the name", () => {
    expect(welcomeLabelText("Aisyah")).toBe("Welcome back, Aisyah");
  });

  it("avatarCueFor expands the pill only when the tray is not hovered", () => {
    expect(avatarCueFor({ anyHovered: false, isLoggedIn: false })).toBe("expand");
    expect(avatarCueFor({ anyHovered: false, isLoggedIn: true })).toBe("expand");
  });

  it("avatarCueFor keeps the cue inside the icon while hovered", () => {
    expect(avatarCueFor({ anyHovered: true, isLoggedIn: false })).toBe("pulse");
    expect(avatarCueFor({ anyHovered: true, isLoggedIn: true })).toBe("none");
  });

  it("avatarLabelText is Log In logged out", () => {
    expect(
      avatarLabelText({ isLoggedIn: false, showHint: true, welcomeLabel: "x", name: "Aisyah" }),
    ).toBe("Log In");
  });

  it("avatarLabelText greets while the hint shows, else the bare name", () => {
    const base = { isLoggedIn: true, welcomeLabel: "Welcome back, Aisyah", name: "Aisyah" };
    expect(avatarLabelText({ ...base, showHint: true })).toBe("Welcome back, Aisyah");
    expect(avatarLabelText({ ...base, showHint: false })).toBe("Aisyah");
  });
});
