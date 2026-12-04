import { describe, expect, it } from "vitest";

import { contrastRatio, over, parseColor, themeTokens, type Rgba } from "../../testing/contrast";
import { badgeVariants } from "./badge/badge";
import { buttonVariants } from "./button/button";

/** Node's fs, typed by hand: the runner is Node, but the spec type-check has no Node types. */
const fs = (
  globalThis as unknown as {
    process: { getBuiltinModule(id: "node:fs"): { readFileSync(p: string, enc: "utf8"): string } };
  }
).process.getBuiltinModule("node:fs");

const THEMES = themeTokens(fs.readFileSync("src/styles.css", "utf8"));
/** The surfaces text and controls sit on: the page, a card, and a popover or sheet panel. */
const SURFACES = ["background", "card", "popover"] as const;

function token(theme: Record<string, string>, name: string): Rgba {
  const value = theme[name];
  if (value === undefined) {
    throw new Error(`styles.css has no --${name}`);
  }
  return parseColor(value);
}

/** Every `(theme, surface)` pair, with the surface colour resolved. */
const PLACES = (["light", "dark"] as const).flatMap((theme) =>
  SURFACES.map((surface) => ({ theme, surface, tokens: THEMES[theme] })),
);

describe("contrast helper", () => {
  it("measures the WCAG extremes and converts oklch like the browser", () => {
    expect(contrastRatio(parseColor("#ffffff"), parseColor("#000000"))).toBeCloseTo(21, 5);
    // Tailwind's red-600, oklch(0.577 0.245 27.325), is #e7000b.
    const red = parseColor("oklch(0.577 0.245 27.325)");
    expect(Math.round(red.r * 255)).toBe(0xe7);
    expect(Math.round(red.g * 255)).toBeLessThanOrEqual(2);
    expect(Math.round(red.b * 255)).toBeLessThanOrEqual(0x0c);
    expect(contrastRatio(parseColor("#ee7104"), parseColor("#ffffff"))).toBeCloseTo(3.0, 1);
  });
});

/**
 * Text on a tinted fill (`bg-X/10 text-…`): the tint lowers the background's lightness, so the text
 * token has to be darker (light) or lighter (dark) than the accent. Audit F055 / F455: the
 * destructive badge and button tint measured 3.88:1 on the page and 3.98:1 on a card.
 */
describe.each([
  ["destructive badge", badgeVariants({ variant: "destructive" }), "destructive"],
  ["destructive button", buttonVariants({ variant: "destructive" }), "destructive"],
  ["warning badge", badgeVariants({ variant: "warning" }), "warning"],
  ["success badge", badgeVariants({ variant: "success" }), "success"],
  ["info badge", badgeVariants({ variant: "info" }), "info"],
])("%s text on its tint", (_name, classes, accent) => {
  // Every tint the variant can show: its own, the dark theme's and the hover one.
  const alphas = [...classes.matchAll(new RegExp(`bg-${accent}/(\\d+)`, "g"))].map(
    ([, percent]) => Number(percent) / 100,
  );

  it("uses the tint-text token, not the accent, for its text", () => {
    expect(classes.split(/\s+/)).toContain(`text-${accent}-foreground`);
    expect(alphas.length).toBeGreaterThan(0);
  });

  it.each(PLACES)("is at least 4.5:1 in $theme on the $surface", ({ tokens, surface }) => {
    const ground = token(tokens, surface);
    const text = token(tokens, `${accent}-foreground`);
    for (const alpha of alphas) {
      const tint = over(token(tokens, accent), ground, alpha);
      expect(contrastRatio(text, tint), `on the /${alpha * 100} tint`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe.each(PLACES)("theme tokens in $theme on the $surface", ({ tokens, surface }) => {
  const ground = () => token(tokens, surface);

  it("keeps destructive text (form errors) at least 4.5:1", () => {
    expect(contrastRatio(token(tokens, "destructive"), ground())).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps amber warning text at least 4.5:1", () => {
    expect(contrastRatio(token(tokens, "warning-foreground"), ground())).toBeGreaterThanOrEqual(
      4.5,
    );
  });

  // WCAG 1.4.11: an input's border is its only visible boundary (audit F455 measured 1.3:1).
  it("keeps form-control borders at least 3:1", () => {
    const border = over(token(tokens, "input"), ground());
    expect(contrastRatio(border, ground())).toBeGreaterThanOrEqual(3);
  });
});
