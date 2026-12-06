import { UrlSegment, UrlSegmentGroup } from "@angular/router";
import { buildSchema, isObjectType, parse, type OperationDefinitionNode } from "graphql";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { environment } from "../../../environments/environment";
import { routes } from "../../app.routes";
import { SAMPLE_THRESHOLDS } from "../../../testing/asset-thresholds";
import { mytInstant, SPEC_ZONES } from "../../../testing/naive-myt";
import { klDateKey } from "../time/kl-date";
import { assetRuleTokens } from "./asset-rule-tokens.util";
import { ASSET_RULES_QUERY } from "./asset-rules.queries";
import { METHODOLOGY_CONSTANTS } from "./methodology.constants";
import { METHODOLOGY_SECTIONS, METRIC_DOCS } from "./methodology.content";
import { methodologyTokenValues, renderMethodologyCopy } from "./methodology-render.util";
import { notesDisclaimer } from "./notes-disclaimer.util";

/** The frontend constants plus sample backend numbers: every token a page can resolve. */
const ALL_TOKENS = { ...methodologyTokenValues(), ...assetRuleTokens(SAMPLE_THRESHOLDS) };

/** Node's fs, typed by hand: the runner is Node, but the spec type-check has no Node types. */
const fs = (
  globalThis as unknown as {
    process: { getBuiltinModule(id: "node:fs"): { readFileSync(p: string, enc: "utf8"): string } };
  }
).process.getBuiltinModule("node:fs");

/** The thresholds the backend serves: every `AssetRules` field but the two switches. */
function servedThresholds(): string[] {
  const type = buildSchema(fs.readFileSync("src/app/core/graphql/schema.graphql", "utf8")).getType(
    "AssetRules",
  );
  if (!isObjectType(type)) throw new Error("no AssetRules type in schema.graphql");
  return Object.keys(type.getFields()).filter(
    (field) => field !== "enabled" && field !== "notesEnabled",
  );
}

/** The dependency-map spec filenames a `sourceSpec` may name (METHODOLOGY_DOCS.md map). */
const DEPENDENCY_SPECS = new Set([
  "MONTHLY_REVIEW.md",
  "INCIDENT_EPISODES.md",
  "NEXT_TRAIN_ARRIVALS.md",
  "DATA_PROVENANCE.md",
  "OFFICIAL_POST_INGESTION.md",
  "LINE_STATUS_DERIVE.md",
  "DATA_EXPORT.md",
  "PUSH_NOTIFICATIONS.md",
  "PLATFORM_HYGIENE.md",
  "METHODOLOGY_DOCS.md",
  "ASSET_FAULT_TRACKING.md",
]);

const ALL_ENTRIES = [...METHODOLOGY_SECTIONS, ...METRIC_DOCS];

/** A stamp after today's Kuala Lumpur date, the frame the registry is stamped in, so a date equal to
 * today is not "in the future" in any runner's zone. */
function isFutureDated(lastReviewed: string): boolean {
  return lastReviewed > klDateKey();
}

function segmentsFor(ownerRoute: string): UrlSegment[] {
  return ownerRoute
    .split("/")
    .filter((part) => part !== "")
    .map((path) => new UrlSegment(path, {}));
}

/**
 * A non-null `ownerRoute` must resolve in `app.routes.ts`: either a literal `path` entry
 * (e.g. `/tracker`, `/console`) or a matcher route (e.g. `/insiden`, `/gallery`, which declare
 * a matcher instead of a `path`).
 */
function ownerRouteResolves(ownerRoute: string): boolean {
  const segments = segmentsFor(ownerRoute);
  const literal = "/" + segments.map((segment) => segment.path).join("/");
  const group = new UrlSegmentGroup(segments, {});
  return routes.some((route) => {
    if (typeof route.path === "string") {
      return "/" + route.path === literal;
    }
    return route.matcher ? route.matcher(segments, group, route) !== null : false;
  });
}

describe("methodology registry drift", () => {
  it("has unique section ids", () => {
    const ids = METHODOLOGY_SECTIONS.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("has unique metric ids", () => {
    const ids = METRIC_DOCS.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("points every metric at an existing section", () => {
    const sectionIds = new Set(METHODOLOGY_SECTIONS.map((entry) => entry.id));
    for (const metric of METRIC_DOCS) {
      expect(sectionIds.has(metric.sectionId), metric.id).toBe(true);
    }
  });

  it("resolves every non-null ownerRoute against app.routes.ts", () => {
    for (const entry of ALL_ENTRIES) {
      if (entry.ownerRoute !== null) {
        expect(ownerRouteResolves(entry.ownerRoute), `${entry.id} → ${entry.ownerRoute}`).toBe(
          true,
        );
      }
    }
  });

  it("names only dependency-map specs, each ending in .md", () => {
    for (const entry of ALL_ENTRIES) {
      expect(entry.sourceSpec.endsWith(".md"), entry.id).toBe(true);
      expect(DEPENDENCY_SPECS.has(entry.sourceSpec), `${entry.id} → ${entry.sourceSpec}`).toBe(
        true,
      );
    }
  });

  it("has a parseable, non-future lastReviewed on every entry", () => {
    for (const entry of ALL_ENTRIES) {
      expect(entry.lastReviewed, entry.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isNaN(new Date(entry.lastReviewed).getTime()), entry.id).toBe(false);
      expect(isFutureDated(entry.lastReviewed), `${entry.id} lastReviewed is in the future`).toBe(
        false,
      );
    }
  });

  it("keeps every section non-empty: inProgress, or owning at least one metric", () => {
    for (const section of METHODOLOGY_SECTIONS) {
      const owned = METRIC_DOCS.filter((metric) => metric.sectionId === section.id);
      expect(section.inProgress || owned.length > 0, section.id).toBe(true);
    }
  });

  it("ships nine sections; only the lift and escalator one has landed", () => {
    expect(METHODOLOGY_SECTIONS.map((entry) => entry.id)).toEqual([
      "sources",
      "reliability",
      "episodes",
      "line-status",
      "sightings",
      "equipment",
      "arrivals",
      "moderation",
      "limitations",
    ]);
    for (const section of METHODOLOGY_SECTIONS) {
      expect(section.inProgress, section.id).toBe(section.id !== "equipment");
      expect(section.backendValues === true, section.id).toBe(section.id === "equipment");
    }
  });

  it("documents the two metric groups that exist today", () => {
    expect(METRIC_DOCS.length).toBeGreaterThan(0);
    expect(
      METRIC_DOCS.filter((metric) => metric.sectionId === "line-status").length,
    ).toBeGreaterThan(0);
    expect(METRIC_DOCS.filter((metric) => metric.sectionId === "sightings").length).toBeGreaterThan(
      0,
    );
  });

  it("renders every section body with no unresolved token", () => {
    for (const section of METHODOLOGY_SECTIONS) {
      expect(renderMethodologyCopy(section.body, ALL_TOKENS), section.id).not.toContain("{{");
    }
  });

  it("renders every metric definition with no unresolved token", () => {
    for (const metric of METRIC_DOCS) {
      expect(renderMethodologyCopy(metric.definition, ALL_TOKENS), metric.id).not.toContain("{{");
    }
  });

  it("keeps every optional summary free of unresolved tokens and strictly shorter than its definition", () => {
    // The two-tier rule: `definition` is the full text /methodology shows, `summary` is the
    // tooltip-sized tier. A summary that rendered a raw `{{` (or wasn't actually shorter) would
    // defeat the point, so the registry enforces both here rather than trusting the author.
    for (const metric of METRIC_DOCS) {
      if (metric.summary === undefined) {
        continue;
      }
      expect(renderMethodologyCopy(metric.summary, ALL_TOKENS), metric.id).not.toContain("{{");
      expect(metric.summary.length, metric.id).toBeLessThan(metric.definition.length);
    }
  });

  it("lists every threshold the backend serves, and asks the backend for each (acceptance 19)", () => {
    const equipment = METRIC_DOCS.filter((metric) => metric.sectionId === "equipment")
      .map((metric) => metric.definition)
      .join(" ");
    const operation = parse(ASSET_RULES_QUERY).definitions[0] as OperationDefinitionNode;
    const root = operation.selectionSet.selections[0];
    const selected =
      root.kind === "Field" && root.name.value === "assetRules"
        ? (root.selectionSet?.selections ?? []).flatMap((field) =>
            field.kind === "Field" ? [field.name.value] : [],
          )
        : [];

    // `enabled` is no threshold: the page reads it to offer the open-data download.
    expect(selected).toContain("enabled");
    expect(selected.filter((field) => field !== "enabled").sort()).toEqual(
      servedThresholds().sort(),
    );
    expect(Object.keys(SAMPLE_THRESHOLDS).sort()).toEqual(servedThresholds().sort());
    for (const field of servedThresholds()) {
      expect(equipment, field).toContain(`{{assetRules.${field}}}`);
    }
  });

  it("types no number into the lift and escalator copy, and keeps none as a frontend constant", () => {
    const section = METHODOLOGY_SECTIONS.find((entry) => entry.id === "equipment")!;
    const copy = [
      section.title,
      section.body,
      ...METRIC_DOCS.filter((metric) => metric.sectionId === "equipment").flatMap((metric) => [
        metric.title,
        metric.definition,
        metric.summary ?? "",
      ]),
    ];

    for (const text of copy) {
      expect(text.replace(/\{\{[^{}]+\}\}/g, ""), text).not.toMatch(/\d/);
    }
    expect(
      Object.keys(METHODOLOGY_CONSTANTS).filter((key) => key.startsWith("assetRules")),
    ).toEqual([]);
  });

  it("states the team mark's repeat and review rules as the backend applies them", () => {
    const definition = (id: string) => METRIC_DOCS.find((m) => m.id === id)?.definition;
    // reporting/services/faults.py `_team_claim`: only with no breakdown open.
    expect(definition("equipment.repeats")).toContain("with no breakdown open");
    // The review list reads when the mark was set; the expected return date is a separate rule.
    expect(definition("equipment.review")).toContain("no date is recorded for when it was set");
  });

  it("says which closes the station finder lists as fixed", () => {
    // The finder keeps moderator, reporter and rider closes, never the unconfirmed ones.
    const metric = METRIC_DOCS.find((entry) => entry.id === "equipment.closed-shown")!;
    for (const text of [metric.definition, metric.summary ?? ""]) {
      expect(text).toContain("station finder");
      expect(text).toContain("not confirmed");
    }
  });

  it("states the note rules with the disclaimer of spec 8.4, and puts it behind the ⓘ", () => {
    const metric = METRIC_DOCS.find((entry) => entry.id === "equipment.notes")!;
    // The popover over the notes shows exactly the disclaimer.
    expect(metric.summary).toBe(notesDisclaimer(environment.assetFaults.contactAddress));
    expect(metric.definition).toContain(metric.summary);
    // What a note is not: it counts in nothing, and some are never public.
    expect(metric.definition).toContain("counts in nothing");
    expect(metric.definition).toContain("for moderators only");
    expect(metric.definition).toContain("stays hidden while the breakdown is open");
    expect(METRIC_DOCS.find((entry) => entry.id === "equipment.limits")?.definition).toContain(
      "A note added later counts as one of them.",
    );
  });

  it("says what the open-data download holds, and what it leaves out", () => {
    const metric = METRIC_DOCS.find((entry) => entry.id === "equipment.open-data");
    expect(metric?.sectionId).toBe("equipment");
    expect(metric?.definition).toContain("CSV");
    expect(metric?.definition).toContain("units riders added included");
    expect(metric?.definition).toContain("no descriptions, notes, photos, reports or accounts");
  });

  it("keeps the station popovers' copy free of backend tokens", () => {
    // `metricTooltip()` resolves the frontend constants only, so the entries a popover reads on the
    // station, unit and finder pages must not need a backend number.
    for (const id of [
      "equipment.states",
      "equipment.tally",
      "equipment.closed-shown",
      "equipment.notes",
    ]) {
      const metric = METRIC_DOCS.find((entry) => entry.id === id)!;
      expect(metric.summary, id).toBeDefined();
      expect(metric.summary, id).not.toContain("{{assetRules");
    }
  });

  it("never carries a license or attribution string in the registry", () => {
    const serialized = JSON.stringify({ sections: METHODOLOGY_SECTIONS, metrics: METRIC_DOCS });
    expect(serialized).not.toMatch(/CC[- ]?BY|ODbL|OpenStreetMap|data\.gov\.my/i);
  });
});

describe.each(SPEC_ZONES)(
  "methodology registry drift: a lastReviewed stamped with the Kuala Lumpur date, in TZ=%s",
  (tz) => {
    beforeEach(() => {
      vi.stubEnv("TZ", tz);
      vi.useFakeTimers({ toFake: ["Date"] });
      // 00:30 MYT on 22 October, which is still the 21st (16:30) in UTC.
      vi.setSystemTime(mytInstant("2026-10-22", "00:30:00"));
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllEnvs();
    });

    it("runs in the zone it names", () => {
      // Guards the matrix itself: a stubbed TZ that never reached Date would test one zone twice.
      expect(new Date(Date.UTC(2026, 9, 1)).getTimezoneOffset()).toBe(tz === "UTC" ? 0 : -480);
    });

    it("accepts the Kuala Lumpur date before 08:00 MYT and refuses the day after", () => {
      expect(new Date().toISOString().slice(0, 10)).toBe("2026-10-21");

      expect(isFutureDated("2026-10-22")).toBe(false);
      expect(isFutureDated("2026-10-21")).toBe(false);
      expect(isFutureDated("2026-10-23")).toBe(true);
    });
  },
);
